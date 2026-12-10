/**
 * MTN Instant bundles are MTN-network bundles whose label contains the word "Instant"
 * (e.g. "5GB Instant"). They are delivered only by DataHub, which first checks that the
 * recipient number is eligible. Mirrors isMtnInstantBundle in supabase/functions/_shared/deliver.ts.
 */
export function isMtnInstantBundle(networkCode: string | null | undefined, sizeLabel: string | null | undefined): boolean {
  return String(networkCode || "").toUpperCase() === "MTN" && /\binstant\b/i.test(String(sizeLabel || ""));
}

export function bundleSizeInGb(sizeLabel: string | null | undefined, sizeMb: number | null | undefined): number {
  const gigabyteMatch = String(sizeLabel || "").match(/(\d+(?:\.\d+)?)\s*gb/i);
  if (gigabyteMatch) return Number(gigabyteMatch[1]);
  return Number(sizeMb || 0) / 1000;
}

/** The capacity to ask DataHub about when this bundle is MTN Instant, otherwise null. */
export function mtnInstantCapacityGb(
  networkCode: string | null | undefined,
  bundle: { size_label: string; size_mb: number } | null | undefined,
): number | null {
  if (!bundle || !isMtnInstantBundle(networkCode, bundle.size_label)) return null;
  return bundleSizeInGb(bundle.size_label, bundle.size_mb);
}
