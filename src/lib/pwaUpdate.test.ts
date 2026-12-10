import { beforeEach, describe, expect, it, vi } from "vitest";
import { checkForAppUpdate, shouldReloadForBuild } from "./pwaUpdate";

describe("shouldReloadForBuild", () => {
  it("triggers reload when remote build differs from current build", () => {
    expect(shouldReloadForBuild("abc123", "def456", null)).toBe(true);
  });

  it("does not reload when builds match or in dev mode", () => {
    expect(shouldReloadForBuild("abc123", "abc123", null)).toBe(false);
    expect(shouldReloadForBuild("dev", "def456", null)).toBe(false);
    expect(shouldReloadForBuild("abc123", "", null)).toBe(false);
  });

  it("prevents reload loops if this session already reloaded for the remote build", () => {
    expect(shouldReloadForBuild("abc123", "def456", "def456")).toBe(false);
  });
});

describe("checkForAppUpdate", () => {
  beforeEach(() => {
    window.sessionStorage.clear();
  });

  it("reloads once when /version.json returns a newer buildId and skips duplicate checks", async () => {
    const onUpdateDetected = vi.fn();
    const fetchImpl = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ buildId: "new-build-999" }),
    }) as unknown as typeof fetch;

    const first = await checkForAppUpdate({
      fetchImpl,
      currentBuildId: "old-build-111",
      onUpdateDetected,
    });
    expect(first).toBe(true);
    expect(onUpdateDetected).toHaveBeenCalledTimes(1);

    // Calling again for the same remote build in the same session must NOT reload again.
    const second = await checkForAppUpdate({
      fetchImpl,
      currentBuildId: "old-build-111",
      onUpdateDetected,
    });
    expect(second).toBe(false);
    expect(onUpdateDetected).toHaveBeenCalledTimes(1);
  });

  it("returns false gracefully when /version.json fails or matches", async () => {
    const onUpdateDetected = vi.fn();
    const sameFetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ buildId: "same-1" }),
    }) as unknown as typeof fetch;

    expect(await checkForAppUpdate({ fetchImpl: sameFetch, currentBuildId: "same-1", onUpdateDetected })).toBe(false);

    const errFetch = vi.fn().mockRejectedValue(new Error("offline")) as unknown as typeof fetch;
    expect(await checkForAppUpdate({ fetchImpl: errFetch, currentBuildId: "same-1", onUpdateDetected })).toBe(false);
    expect(onUpdateDetected).not.toHaveBeenCalled();
  });
});
