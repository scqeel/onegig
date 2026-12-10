import { describe, expect, it } from "vitest";
import {
  bundleSizeInGb,
  isMtnInstantBundle,
  matchesSizeBucket,
  mtnInstantCapacityGb,
  parseBundleDisplay,
  splitMtnBundles,
} from "./mtnInstant";

describe("isMtnInstantBundle", () => {
  it("recognises MTN bundles labelled Instant, in any case", () => {
    expect(isMtnInstantBundle("MTN", "5GB Instant")).toBe(true);
    expect(isMtnInstantBundle("mtn", "10GB INSTANT")).toBe(true);
  });

  it("ignores other networks and words that only contain 'instant'", () => {
    expect(isMtnInstantBundle("TELECEL", "5GB Instant")).toBe(false);
    expect(isMtnInstantBundle("MTN", "5GB Non-Expiry")).toBe(false);
    expect(isMtnInstantBundle("MTN", "Instantly delivered 5GB")).toBe(false);
    expect(isMtnInstantBundle(undefined, "5GB Instant")).toBe(false);
  });
});

describe("bundleSizeInGb", () => {
  it("reads the size from the label, falling back to megabytes", () => {
    expect(bundleSizeInGb("2.5GB Instant", 0)).toBe(2.5);
    expect(bundleSizeInGb("Instant bundle", 5000)).toBe(5);
  });
});

describe("mtnInstantCapacityGb", () => {
  it("returns the size only for MTN Instant bundles", () => {
    expect(mtnInstantCapacityGb("MTN", { size_label: "8GB Instant", size_mb: 8000 })).toBe(8);
    expect(mtnInstantCapacityGb("MTN", { size_label: "8GB Non-Expiry", size_mb: 8000 })).toBeNull();
    expect(mtnInstantCapacityGb("MTN", null)).toBeNull();
  });
});

describe("parseBundleDisplay", () => {
  it("formats raw MTN Non-Expiry labels cleanly with unit price", () => {
    const parsed = parseBundleDisplay("MTN", "10GB Non-Expiry (MTN)", 10000, 45);
    expect(parsed.volumeLabel).toBe("10GB");
    expect(parsed.tierLabel).toBe("Non-Expiry");
    expect(parsed.isInstant).toBe(false);
    expect(parsed.isNonExpiry).toBe(true);
    expect(parsed.pricePerGb).toBe("GHS 4.50/GB");
  });

  it("formats MTN Instant bundles with Instant Express tier", () => {
    const parsed = parseBundleDisplay("MTN", "5GB Instant", 5000, 26);
    expect(parsed.volumeLabel).toBe("5GB");
    expect(parsed.tierLabel).toBe("Instant Express");
    expect(parsed.isInstant).toBe(true);
    expect(parsed.pricePerGb).toBe("GHS 5.20/GB");
  });

  it("handles sub-GB labels without a per-GB rate", () => {
    const parsed = parseBundleDisplay("MTN", "500MB Regular", 500, 3);
    expect(parsed.volumeLabel).toBe("500MB");
    expect(parsed.pricePerGb).toBeNull();
  });
});

describe("splitMtnBundles", () => {
  it("separates regular and instant MTN bundles sorted by size", () => {
    const { regular, instant } = splitMtnBundles([
      { id: "a", size_label: "10GB Non-Expiry (MTN)", size_mb: 10000 },
      { id: "b", size_label: "5GB Instant", size_mb: 5000 },
      { id: "c", size_label: "1GB Non-Expiry (MTN)", size_mb: 1000 },
      { id: "d", size_label: "2GB Instant", size_mb: 2000 },
    ]);
    expect(regular.map((b) => b.id)).toEqual(["c", "a"]);
    expect(instant.map((b) => b.id)).toEqual(["d", "b"]);
  });
});

describe("matchesSizeBucket", () => {
  it("filters bundle sizes into everyday, heavy, and mega buckets", () => {
    expect(matchesSizeBucket(1, "everyday")).toBe(true);
    expect(matchesSizeBucket(5, "everyday")).toBe(true);
    expect(matchesSizeBucket(6, "everyday")).toBe(false);
    expect(matchesSizeBucket(10, "heavy")).toBe(true);
    expect(matchesSizeBucket(20, "heavy")).toBe(true);
    expect(matchesSizeBucket(25, "mega")).toBe(true);
    expect(matchesSizeBucket(50, "all")).toBe(true);
  });
});
