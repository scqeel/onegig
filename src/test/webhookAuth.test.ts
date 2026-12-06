import { describe, it, expect } from "vitest";
import { createHmac } from "node:crypto";
import {
  hmacHex,
  timingSafeEqual,
  verifyHmacSignature,
  verifySharedToken,
  verifyStandardWebhook,
} from "../../supabase/functions/_shared/webhookAuth";

describe("timingSafeEqual", () => {
  it("accepts identical strings", () => {
    expect(timingSafeEqual("abc123", "abc123")).toBe(true);
  });

  it("rejects different strings of the same length", () => {
    expect(timingSafeEqual("abc123", "abc124")).toBe(false);
  });

  it("rejects strings of different lengths", () => {
    expect(timingSafeEqual("abc", "abcd")).toBe(false);
  });
});

describe("hmacHex", () => {
  it("matches a known SHA-256 HMAC", async () => {
    expect(await hmacHex("SHA-256", "key", "body")).toBe(createHmac("sha256", "key").update("body").digest("hex"));
  });

  it("matches a known SHA-512 HMAC", async () => {
    expect(await hmacHex("SHA-512", "key", "body")).toBe(createHmac("sha512", "key").update("body").digest("hex"));
  });
});

describe("verifyHmacSignature", () => {
  const good = createHmac("sha256", "secret").update("payload").digest("hex");

  it("accepts a correct signature", async () => {
    expect(await verifyHmacSignature("SHA-256", "secret", "payload", good)).toBe(true);
  });

  it("rejects a request with no signature", async () => {
    expect(await verifyHmacSignature("SHA-256", "secret", "payload", "")).toBe(false);
  });

  it("rejects a tampered body", async () => {
    expect(await verifyHmacSignature("SHA-256", "secret", "other", good)).toBe(false);
  });

  it("fails closed when no secret is configured", async () => {
    expect(await verifyHmacSignature("SHA-256", "", "payload", good)).toBe(false);
  });
});

describe("verifySharedToken", () => {
  it("accepts the configured token", () => {
    expect(verifySharedToken("s3cret", "s3cret")).toBe(true);
  });

  it("rejects a wrong token", () => {
    expect(verifySharedToken("s3cret", "guess")).toBe(false);
  });

  it("fails closed when no token is configured, even for an empty guess", () => {
    expect(verifySharedToken(undefined, "")).toBe(false);
    expect(verifySharedToken("", "")).toBe(false);
  });
});

describe("verifyStandardWebhook", () => {
  const rawKey = Buffer.from("super-secret-signing-key");
  const secret = `v1,whsec_${rawKey.toString("base64")}`;
  const now = 1_800_000_000;
  const sign = (id: string, ts: number, body: string) =>
    `v1,${createHmac("sha256", rawKey).update(`${id}.${ts}.${body}`).digest("base64")}`;
  const base = { secret, id: "msg_1", timestamp: String(now), body: '{"a":1}', nowSeconds: now };

  it("accepts a correctly signed request", async () => {
    expect(await verifyStandardWebhook({ ...base, signatureHeader: sign("msg_1", now, '{"a":1}') })).toBe(true);
  });

  it("accepts when one of several signatures matches", async () => {
    const header = `v1,bm90LXJpZ2h0 ${sign("msg_1", now, '{"a":1}')}`;
    expect(await verifyStandardWebhook({ ...base, signatureHeader: header })).toBe(true);
  });

  it("rejects a tampered body", async () => {
    expect(await verifyStandardWebhook({ ...base, body: '{"a":2}', signatureHeader: sign("msg_1", now, '{"a":1}') })).toBe(false);
  });

  it("rejects a replayed request outside the time window", async () => {
    const old = now - 3600;
    expect(await verifyStandardWebhook({ ...base, timestamp: String(old), signatureHeader: sign("msg_1", old, '{"a":1}') })).toBe(false);
  });

  it("rejects a request with missing headers", async () => {
    expect(await verifyStandardWebhook({ ...base, id: "", signatureHeader: "" })).toBe(false);
  });
});
