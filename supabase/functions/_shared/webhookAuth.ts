// Shared checks that decide whether an inbound webhook really came from its sender.
// Every check fails closed: a missing secret or signature is always a rejection.

const encoder = new TextEncoder();

/** Compares in time independent of where the strings differ, so a signature can't be guessed byte by byte. */
export function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

async function hmacBytes(hash: "SHA-256" | "SHA-512", key: Uint8Array, message: string): Promise<Uint8Array> {
  const cryptoKey = await crypto.subtle.importKey("raw", key as BufferSource, { name: "HMAC", hash }, false, ["sign"]);
  return new Uint8Array(await crypto.subtle.sign("HMAC", cryptoKey, encoder.encode(message)));
}

export async function hmacHex(hash: "SHA-256" | "SHA-512", secret: string, message: string): Promise<string> {
  const bytes = await hmacBytes(hash, encoder.encode(secret), message);
  return Array.from(bytes).map((b) => b.toString(16).padStart(2, "0")).join("");
}

export async function verifyHmacSignature(
  hash: "SHA-256" | "SHA-512",
  secret: string | null | undefined,
  body: string,
  signature: string | null | undefined,
): Promise<boolean> {
  if (!secret || !signature) return false;
  return timingSafeEqual(signature, await hmacHex(hash, secret, body));
}

/** For senders that can't sign requests: compares a secret token carried in the webhook URL. */
export function verifySharedToken(expected: string | null | undefined, provided: string | null | undefined): boolean {
  if (!expected || !provided) return false;
  return timingSafeEqual(provided, expected);
}

/**
 * Verifies the Standard Webhooks signature used by Supabase Auth hooks.
 * The secret looks like "v1,whsec_<base64>" and a request may carry several space-separated signatures.
 */
export async function verifyStandardWebhook({
  secret,
  id,
  timestamp,
  signatureHeader,
  body,
  nowSeconds = Math.floor(Date.now() / 1000),
  toleranceSeconds = 300,
}: {
  secret: string | null | undefined;
  id: string | null | undefined;
  timestamp: string | null | undefined;
  signatureHeader: string | null | undefined;
  body: string;
  nowSeconds?: number;
  toleranceSeconds?: number;
}): Promise<boolean> {
  if (!secret || !id || !timestamp || !signatureHeader) return false;

  const sentAt = Number(timestamp);
  if (!Number.isFinite(sentAt) || Math.abs(nowSeconds - sentAt) > toleranceSeconds) return false;

  const encoded = secret.replace(/^v1,/, "").replace(/^whsec_/, "");
  let key: Uint8Array;
  try {
    key = Uint8Array.from(atob(encoded), (c) => c.charCodeAt(0));
  } catch {
    return false;
  }

  const expected = btoa(String.fromCharCode(...(await hmacBytes("SHA-256", key, `${id}.${timestamp}.${body}`))));
  return signatureHeader
    .split(" ")
    .some((part) => part.startsWith("v1,") && timingSafeEqual(part.slice(3), expected));
}
