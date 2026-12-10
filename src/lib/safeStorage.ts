/**
 * Storage and clipboard helpers that never throw in restricted WebViews,
 * private browsing modes, or non-HTTPS environments.
 */

export function safeLocalStorageGet(key: string): string | null {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

export function safeLocalStorageSet(key: string, value: string): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // Ignore quota or SecurityError in restricted environments.
  }
}

export function safeLocalStorageRemove(key: string): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(key);
  } catch {
    // Ignore storage access errors.
  }
}

export function safeSessionStorageGet(key: string): string | null {
  if (typeof window === "undefined") return null;
  try {
    return window.sessionStorage.getItem(key);
  } catch {
    return null;
  }
}

export function safeSessionStorageSet(key: string, value: string): void {
  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.setItem(key, value);
  } catch {
    // Ignore storage access errors.
  }
}

/**
 * Storage adapter compatible with Supabase Auth (`getItem`/`setItem`/`removeItem`)
 * that falls back to an in-memory Map when `localStorage` is blocked (e.g. strict WebViews).
 */
export function createSafeStorageAdapter() {
  const memory = new Map<string, string>();
  return {
    getItem(key: string): string | null {
      if (typeof window !== "undefined") {
        try {
          return window.localStorage.getItem(key);
        } catch {
          // Fall back to memory
        }
      }
      return memory.get(key) ?? null;
    },
    setItem(key: string, value: string): void {
      memory.set(key, value);
      if (typeof window !== "undefined") {
        try {
          window.localStorage.setItem(key, value);
        } catch {
          // Ignore blocked storage
        }
      }
    },
    removeItem(key: string): void {
      memory.delete(key);
      if (typeof window !== "undefined") {
        try {
          window.localStorage.removeItem(key);
        } catch {
          // Ignore blocked storage
        }
      }
    },
  };
}

export async function safeCopyToClipboard(text: string): Promise<boolean> {
  if (typeof window === "undefined" || !text) return false;
  try {
    if (navigator?.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fall through to legacy textarea copy fallback.
  }

  try {
    const textarea = document.createElement("textarea");
    textarea.value = text;
    textarea.setAttribute("readonly", "");
    textarea.style.position = "fixed";
    textarea.style.opacity = "0";
    textarea.style.pointerEvents = "none";
    document.body.appendChild(textarea);
    textarea.select();
    const ok = document.execCommand("copy");
    document.body.removeChild(textarea);
    return ok;
  } catch {
    return false;
  }
}
