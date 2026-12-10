const RELOADED_BUILD_KEY = "onegig:reloaded-build";
const SW_RELOAD_AT_KEY = "onegig:sw-reload-at";
const CHUNK_RECOVERY_AT_KEY = "onegig:chunk-recovery-at";
const VERSION_CHECK_INTERVAL_MS = 5 * 60 * 1000;
const MIN_RELOAD_COOLDOWN_MS = 30_000;

export function getCurrentBuildId(): string {
  return typeof __APP_BUILD_ID__ !== "undefined" && __APP_BUILD_ID__ ? __APP_BUILD_ID__ : "dev";
}

/**
 * Pure loop-safe check deciding whether a newly deployed build warrants a refresh.
 */
export function shouldReloadForBuild(
  currentBuildId: string | null | undefined,
  remoteBuildId: string | null | undefined,
  lastReloadedBuildId: string | null | undefined,
): boolean {
  const current = String(currentBuildId || "").trim();
  const remote = String(remoteBuildId || "").trim();
  if (!current || current === "dev" || !remote) return false;
  if (current === remote) return false;
  if (lastReloadedBuildId && lastReloadedBuildId === remote) return false;
  return true;
}

export async function purgeAllCaches(): Promise<void> {
  if (typeof window === "undefined" || !("caches" in window)) return;
  try {
    const names = await window.caches.keys();
    await Promise.all(names.map((name) => window.caches.delete(name)));
  } catch {
    // Ignore storage access errors in private browsing modes.
  }
}

function readSession(key: string): string | null {
  try {
    return window.sessionStorage.getItem(key);
  } catch {
    return null;
  }
}

function writeSession(key: string, value: string): void {
  try {
    window.sessionStorage.setItem(key, value);
  } catch {
    // Ignore storage errors in restricted contexts.
  }
}

function reloadOnceWithCooldown(storageKey: string): void {
  const lastAt = Number(readSession(storageKey) || "0");
  if (Date.now() - lastAt < MIN_RELOAD_COOLDOWN_MS) return;
  writeSession(storageKey, String(Date.now()));
  window.location.reload();
}

export async function checkForAppUpdate(
  options: {
    fetchImpl?: typeof fetch;
    currentBuildId?: string;
    onUpdateDetected?: () => Promise<void> | void;
  } = {},
): Promise<boolean> {
  if (typeof window === "undefined") return false;
  const currentBuildId = options.currentBuildId ?? getCurrentBuildId();
  if (currentBuildId === "dev") return false;

  const fetchFn = options.fetchImpl ?? window.fetch.bind(window);
  try {
    const response = await fetchFn(`/version.json?t=${Date.now()}`, {
      cache: "no-store",
      headers: { "Cache-Control": "no-cache" },
    });
    if (!response.ok) return false;

    const payload = await response.json().catch(() => null);
    const remoteBuildId = typeof payload?.buildId === "string" ? payload.buildId : "";
    const lastReloaded = readSession(RELOADED_BUILD_KEY);

    if (!shouldReloadForBuild(currentBuildId, remoteBuildId, lastReloaded)) {
      return false;
    }

    writeSession(RELOADED_BUILD_KEY, remoteBuildId);
    await purgeAllCaches();

    if ("serviceWorker" in navigator) {
      const regs = await navigator.serviceWorker.getRegistrations().catch(() => []);
      await Promise.all(regs.map((reg) => reg.update().catch(() => {})));
    }

    if (options.onUpdateDetected) {
      await options.onUpdateDetected();
    } else {
      window.location.reload();
    }
    return true;
  } catch {
    return false;
  }
}

/**
 * Keeps installed standalone PWAs (iOS, Android, Desktop) up to date automatically:
 * 1. Registers the network-only service worker (/sw.js) with updateViaCache: "none"
 *    so legacy cached SWs (onegig-v1) are upgraded & caches purged while Push stays working.
 * 2. Checks /version.json on boot, resume from background, bfcache restore, and periodically.
 * 3. Recovers cleanly from Vite dynamic-import preload errors after fresh deploys.
 */
export function initPwaAutoUpdate(): () => void {
  if (typeof window === "undefined") return () => {};

  let isChecking = false;
  const runCheck = () => {
    if (isChecking) return;
    isChecking = true;
    checkForAppUpdate().finally(() => {
      isChecking = false;
    });
  };

  let onControllerChange: (() => void) | null = null;
  if ("serviceWorker" in navigator && import.meta.env.PROD) {
    const hadController = Boolean(navigator.serviceWorker.controller);

    onControllerChange = () => {
      // Only reload when replacing an existing controller (e.g. upgrading installed users from old SW).
      if (!hadController) return;
      purgeAllCaches().finally(() => {
        reloadOnceWithCooldown(SW_RELOAD_AT_KEY);
      });
    };
    navigator.serviceWorker.addEventListener("controllerchange", onControllerChange);

    navigator.serviceWorker
      .register("/sw.js", { updateViaCache: "none" })
      .then((registration) => {
        registration.update().catch(() => {});
        if (registration.waiting) {
          registration.waiting.postMessage({ type: "SKIP_WAITING" });
        }
      })
      .catch(() => {});
  }

  const onVisibilityChange = () => {
    if (document.visibilityState === "visible") {
      runCheck();
    }
  };

  const onPageShow = (event: PageTransitionEvent) => {
    if (event.persisted) {
      runCheck();
    }
  };

  const onPreloadError = (event: Event) => {
    event.preventDefault();
    purgeAllCaches().finally(() => {
      reloadOnceWithCooldown(CHUNK_RECOVERY_AT_KEY);
    });
  };

  document.addEventListener("visibilitychange", onVisibilityChange);
  window.addEventListener("pageshow", onPageShow);
  window.addEventListener("vite:preloadError", onPreloadError);

  // Initial check shortly after mount, plus periodic polling for long-lived installed PWAs.
  const initialTimer = window.setTimeout(runCheck, 1500);
  const pollInterval = window.setInterval(runCheck, VERSION_CHECK_INTERVAL_MS);

  return () => {
    window.clearTimeout(initialTimer);
    window.clearInterval(pollInterval);
    document.removeEventListener("visibilitychange", onVisibilityChange);
    window.removeEventListener("pageshow", onPageShow);
    window.removeEventListener("vite:preloadError", onPreloadError);
    if (onControllerChange && "serviceWorker" in navigator) {
      navigator.serviceWorker.removeEventListener("controllerchange", onControllerChange);
    }
  };
}
