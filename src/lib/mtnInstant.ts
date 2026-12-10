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

export type MtnSizeBucket = "all" | "everyday" | "heavy" | "mega";

export interface BundleDisplayMeta {
  volumeLabel: string;
  tierLabel: string;
  isInstant: boolean;
  isNonExpiry: boolean;
  sizeGb: number;
  pricePerGb: string | null;
}

/**
 * Turns raw database bundle labels like "10GB Non-Expiry (MTN)" or "5GB Instant"
 * into crisp card display fields (hero volume, tier badge label, and per-GB rate).
 */
export function parseBundleDisplay(
  networkCode: string | null | undefined,
  sizeLabel: string,
  sizeMb?: number | null,
  price?: number | null,
): BundleDisplayMeta {
  const raw = String(sizeLabel || "").trim();
  const isInstant = isMtnInstantBundle(networkCode, raw);
  const lower = raw.toLowerCase();
  const isNonExpiry = lower.includes("non-expiry") || lower.includes("no-expiry") || lower.includes("ishare");

  const volMatch = raw.match(/(\d+(?:\.\d+)?)\s*(gb|mb)/i);
  let volumeLabel = raw;
  if (volMatch) {
    const num = volMatch[1];
    const unit = volMatch[2].toUpperCase();
    volumeLabel = `${num}${unit}`;
  } else if (sizeMb && sizeMb > 0) {
    const gb = sizeMb / 1000;
    volumeLabel = Number.isInteger(gb) ? `${gb}GB` : `${gb.toFixed(1).replace(/\.0$/, "")}GB`;
  }

  let tierLabel = "Standard Data";
  if (isInstant) {
    tierLabel = "Instant Express";
  } else if (lower.includes("ishare")) {
    tierLabel = "iShare · Non-Expiry";
  } else if (lower.includes("bigtime") || lower.includes("big time")) {
    tierLabel = "BigTime";
  } else if (isNonExpiry) {
    tierLabel = "Non-Expiry";
  } else if (lower.includes("express") || lower.includes("xpress")) {
    tierLabel = "Express";
  }

  const sizeGb = bundleSizeInGb(raw, sizeMb);
  const numericPrice = typeof price === "number" ? price : Number(price);
  const pricePerGb =
    Number.isFinite(numericPrice) && numericPrice > 0 && Number.isFinite(sizeGb) && sizeGb >= 1
      ? `GHS ${(numericPrice / sizeGb).toFixed(2)}/GB`
      : null;

  return {
    volumeLabel,
    tierLabel,
    isInstant,
    isNonExpiry,
    sizeGb,
    pricePerGb,
  };
}

/** Splits MTN bundles into regular (Non-Expiry / standard) and MTN Instant lists, sorted by size. */
export function splitMtnBundles<T extends { size_label: string; size_mb: number }>(
  bundles: T[],
): { regular: T[]; instant: T[] } {
  const sorted = [...bundles].sort((a, b) => Number(a.size_mb || 0) - Number(b.size_mb || 0));
  const regular: T[] = [];
  const instant: T[] = [];
  for (const b of sorted) {
    if (isMtnInstantBundle("MTN", b.size_label)) {
      instant.push(b);
    } else {
      regular.push(b);
    }
  }
  return { regular, instant };
}

/** Matches a bundle's GB size against quick-filter size buckets. */
export function matchesSizeBucket(sizeGb: number, bucket: MtnSizeBucket): boolean {
  if (bucket === "all") return true;
  if (bucket === "everyday") return sizeGb <= 5;
  if (bucket === "heavy") return sizeGb > 5 && sizeGb <= 20;
  if (bucket === "mega") return sizeGb > 20;
  return true;
}
