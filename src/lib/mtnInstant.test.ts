import { describe, expect, it } from "vitest";
import { bundleSizeInGb, isMtnInstantBundle, mtnInstantCapacityGb } from "./mtnInstant";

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
