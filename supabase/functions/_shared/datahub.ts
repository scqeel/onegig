import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";
import { DATAHUB_DEFAULT_BASE_URL, isMtnInstantBundle, normalizePhone } from "./deliver.ts";

export const MTN_NETWORK_ID = "ee41ae80-e124-4cf7-8007-ef26c99e6be7";
const BUNDLE_SIZE_MATCH_TOLERANCE_GB = 0.05;

export interface BundleRecord {
  id: string;
  network_id: string;
  size_label: string;
  size_mb: number;
  base_price: number;
  user_price: number | null;
  active: boolean;
}

export function extractGb(label: string): number | null {
  const match = String(label).match(/(\d+(?:\.\d+)?)\s*(gb)/i);
  if (match) return Number(match[1]);
  const matchMb = String(label).match(/(\d+(?:\.\d+)?)\s*(mb)/i);
  if (matchMb) return Number(matchMb[1]) / 1024;
  return null;
}

function bundleSizeGb(bundle: Pick<BundleRecord, "size_label" | "size_mb">): number {
  return extractGb(bundle.size_label) ?? Number(bundle.size_mb) / 1000;
}

export function isSameBundleSize(firstSizeGb: number, secondSizeGb: number): boolean {
  return Math.abs(firstSizeGb - secondSizeGb) <= BUNDLE_SIZE_MATCH_TOLERANCE_GB;
}

export interface DataHubCredentials {
  apiKey: string;
  baseUrl: string;
}

export type MtnInstantSizesResult =
  | { ok: true; available: true; sizesGb: number[] }
  | { ok: true; available: false; message: string }
  | { ok: false; error: string };

/** DataHub credentials from the admin provider settings, falling back to the DATAHUB_API_KEY secret. */
export function resolveDataHubCredentials(dataProvidersConfig: any): DataHubCredentials {
  const datahubProviderConfig = dataProvidersConfig?.providers?.datahub ?? {};
  return {
    apiKey: datahubProviderConfig.api_key || Deno.env.get("DATAHUB_API_KEY") || "",
    baseUrl: String(datahubProviderConfig.base_url || DATAHUB_DEFAULT_BASE_URL).replace(/\/$/, ""),
  };
}

function dataHubHeaders(credentials: DataHubCredentials): Record<string, string> {
  return {
    "X-API-Key": credentials.apiKey,
    "Content-Type": "application/json",
    "Accept": "application/json",
  };
}

const MTN_INSTANT_SIZE_PROBE_CAPACITY_GB = 9999;
const MTN_INSTANT_SIZE_PROBE_PHONE = "0240000000";

/**
 * DataHub has no endpoint that lists packages. Its MTN Instant eligibility check,
 * asked about a bundle size that cannot exist, answers 404 with
 * "No bundle found for 9999GB on MTN(INSTANT). Available sizes: 1.0GB, 2.0GB, …".
 * The size is rejected before any number is judged, so nothing is submitted for approval.
 */
export async function fetchMtnInstantSizes(credentials: DataHubCredentials): Promise<MtnInstantSizesResult> {
  if (!credentials.apiKey) return { ok: false, error: "DataHub API key is not configured." };

  let probeResponse: Response;
  try {
    probeResponse = await fetch(`${credentials.baseUrl}/purchases/instant-eligibility`, {
      method: "POST",
      headers: dataHubHeaders(credentials),
      body: JSON.stringify({ phone: MTN_INSTANT_SIZE_PROBE_PHONE, capacity: MTN_INSTANT_SIZE_PROBE_CAPACITY_GB }),
      signal: AbortSignal.timeout(15000),
    });
  } catch (networkError: any) {
    return { ok: false, error: `Could not reach DataHub: ${networkError?.message || networkError}` };
  }

  const probeBody = await probeResponse.json().catch(() => null);
  const probeMessage = String(probeBody?.error || probeBody?.message || "");

  const availableSizesMatch = probeMessage.match(/Available sizes:\s*(.+)$/i);
  if (availableSizesMatch) {
    const sizesGb = [...availableSizesMatch[1].matchAll(/(\d+(?:\.\d+)?)\s*GB/gi)]
      .map((sizeMatch) => Number(sizeMatch[1]))
      .filter((sizeGb) => Number.isFinite(sizeGb) && sizeGb > 0);
    const uniqueSortedSizesGb = [...new Set(sizesGb)].sort((first, second) => first - second);
    return { ok: true, available: true, sizesGb: uniqueSortedSizesGb };
  }

  if (probeResponse.status === 404 && /not available/i.test(probeMessage)) {
    return { ok: true, available: false, message: probeMessage };
  }

  return {
    ok: false,
    error: `Unexpected DataHub response (HTTP ${probeResponse.status}): ${probeMessage || "no message"}`,
  };
}

/**
 * Asks DataHub whether a number can receive a given MTN Instant bundle.
 * DataHub submits an ineligible number for beneficiary approval on its own.
 */
export async function checkMtnInstantEligibility(
  credentials: DataHubCredentials,
  recipientPhone: string,
  capacityGb: number,
): Promise<{ httpStatus: number; body: any }> {
  if (!credentials.apiKey) {
    return { httpStatus: 503, body: { success: false, error: "MTN Instant is not configured." } };
  }

  try {
    const eligibilityResponse = await fetch(`${credentials.baseUrl}/purchases/instant-eligibility`, {
      method: "POST",
      headers: dataHubHeaders(credentials),
      body: JSON.stringify({ phone: normalizePhone(recipientPhone), capacity: capacityGb, is_ported_number: true }),
      signal: AbortSignal.timeout(15000),
    });
    const eligibilityBody = await eligibilityResponse.json().catch(() => ({ success: false, error: "Failed to parse DataHub response" }));
    return { httpStatus: eligibilityResponse.status, body: eligibilityBody };
  } catch (networkError: any) {
    return { httpStatus: 503, body: { success: false, error: `Could not reach DataHub: ${networkError?.message || networkError}` } };
  }
}

/**
 * Makes the MTN Instant bundles match DataHub's live list of sizes:
 * - a size DataHub offers that has no bundle yet is created inactive and unpriced, for an admin to price and switch on;
 * - an active MTN Instant bundle whose size DataHub no longer offers is switched off.
 * Prices and the active flag of offered bundles are left to the admin.
 */
export async function syncMtnInstantBundles(
  admin: SupabaseClient<any, "public", any>,
  datahubCredentials: DataHubCredentials,
) {
  if (!datahubCredentials.apiKey) {
    return { ok: false, error: "DataHub API key is not configured, so MTN Instant was not synced." };
  }

  const sizesResult = await fetchMtnInstantSizes(datahubCredentials);
  if (!sizesResult.ok) return { ok: false, error: sizesResult.error };
  if (!sizesResult.available) {
    return { ok: false, error: `MTN Instant is switched off at DataHub (${sizesResult.message}). No bundles were changed.` };
  }

  const { data: mtnBundles, error: mtnBundlesError } = await admin
    .from("bundles")
    .select("id, network_id, size_label, size_mb, base_price, user_price, active")
    .eq("network_id", MTN_NETWORK_ID);
  if (mtnBundlesError || !mtnBundles) return { ok: false, error: "Failed to load MTN bundles from the database." };

  const existingInstantBundles = (mtnBundles as BundleRecord[]).filter((bundle) => isMtnInstantBundle("MTN", bundle.size_label));
  const offeredInstantBundleIds = new Set<string>();
  const instantBundlesToCreate: Omit<BundleRecord, "id">[] = [];
  const bundleLabelsNeedingPrices: string[] = [];

  for (const offeredSizeGb of sizesResult.sizesGb) {
    const existingBundle = existingInstantBundles.find((bundle) => isSameBundleSize(bundleSizeGb(bundle), offeredSizeGb));
    if (existingBundle) {
      offeredInstantBundleIds.add(existingBundle.id);
      if (Number(existingBundle.base_price) <= 0 || Number(existingBundle.user_price) <= 0) {
        bundleLabelsNeedingPrices.push(existingBundle.size_label);
      }
      continue;
    }

    const newBundleLabel = `${offeredSizeGb}GB Instant`;
    instantBundlesToCreate.push({
      network_id: MTN_NETWORK_ID,
      size_label: newBundleLabel,
      size_mb: Math.round(offeredSizeGb * 1000),
      base_price: 0,
      user_price: 0,
      active: false,
    });
    bundleLabelsNeedingPrices.push(newBundleLabel);
  }

  if (instantBundlesToCreate.length > 0) {
    const { error: createError } = await admin
      .from("bundles")
      .insert(instantBundlesToCreate.map((bundle) => ({ ...bundle, sort_order: 10 })));
    if (createError) return { ok: false, error: `Failed to create MTN Instant bundles: ${createError.message}` };
  }

  const withdrawnInstantBundles = existingInstantBundles.filter(
    (bundle) => bundle.active && !offeredInstantBundleIds.has(bundle.id),
  );
  if (withdrawnInstantBundles.length > 0) {
    const { error: deactivateError } = await admin
      .from("bundles")
      .update({ active: false })
      .in("id", withdrawnInstantBundles.map((bundle) => bundle.id));
    if (deactivateError) return { ok: false, error: `Failed to switch off withdrawn MTN Instant bundles: ${deactivateError.message}` };
  }

  return {
    ok: true,
    available_sizes_gb: sizesResult.sizesGb,
    created: instantBundlesToCreate.map((bundle) => bundle.size_label),
    deactivated: withdrawnInstantBundles.map((bundle) => bundle.size_label),
    needs_pricing: bundleLabelsNeedingPrices,
  };
}
