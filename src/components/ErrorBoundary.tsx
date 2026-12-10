import { Component, ErrorInfo, ReactNode } from "react";
import { AlertTriangle, Home, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { purgeAllCaches } from "@/lib/pwaUpdate";
import { safeSessionStorageGet, safeSessionStorageSet } from "@/lib/safeStorage";

const CHUNK_ERR_RELOAD_KEY = "onegig:eb-chunk-reload-at";
const RELOAD_COOLDOWN_MS = 30_000;

function isChunkOrModuleError(error: Error | null): boolean {
  const msg = String(error?.message ?? error?.name ?? "");
  return /ChunkLoadError|Loading chunk|Failed to fetch dynamically imported module|Importing a module script failed/i.test(
    msg,
  );
}

interface ErrorBoundaryProps {
  children: ReactNode;
  resetKey?: string;
}

interface ErrorBoundaryState {
  hasError: boolean;
  error: Error | null;
}

/**
 * Prevents any unhandled React render/lifecycle error from turning the app
 * into a blank white screen, and auto-recovers once from stale deployed chunks.
 */
export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = { hasError: false, error: null };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { hasError: true, error };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error("[ErrorBoundary] Caught unhandled UI error:", error, info.componentStack);

    if (isChunkOrModuleError(error)) {
      const lastAt = Number(safeSessionStorageGet(CHUNK_ERR_RELOAD_KEY) || "0");
      if (Date.now() - lastAt >= RELOAD_COOLDOWN_MS) {
        safeSessionStorageSet(CHUNK_ERR_RELOAD_KEY, String(Date.now()));
        void purgeAllCaches().finally(() => {
          window.location.reload();
        });
      }
    }
  }

  componentDidUpdate(prevProps: ErrorBoundaryProps): void {
    if (this.state.hasError && prevProps.resetKey !== this.props.resetKey) {
      this.setState({ hasError: false, error: null });
    }
  }

  private handleReload = () => {
    void purgeAllCaches().finally(() => {
      window.location.reload();
    });
  };

  private handleRetry = () => {
    this.setState({ hasError: false, error: null });
  };

  private handleGoHome = () => {
    window.location.assign("/");
  };

  render(): ReactNode {
    if (!this.state.hasError) {
      return this.props.children;
    }

    return (
      <div className="flex min-h-dvh w-full items-center justify-center bg-background p-4 text-foreground">
        <div className="w-full max-w-md rounded-2xl border border-border bg-card p-6 text-center shadow-soft sm:p-8">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl border border-amber-500/25 bg-amber-500/10 text-amber-500">
            <AlertTriangle className="h-7 w-7" />
          </div>

          <h1 className="mt-4 text-xl font-bold text-foreground">Something went wrong</h1>
          <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
            This page hit an unexpected error or an outdated app version. Reload to get the latest version right away.
          </p>

          <div className="mt-6 flex flex-col gap-2.5">
            <Button type="button" onClick={this.handleReload} className="h-11 w-full rounded-xl font-bold">
              <RefreshCw className="mr-2 h-4 w-4" /> Reload Page
            </Button>
            <div className="grid grid-cols-2 gap-2.5">
              <Button type="button" variant="outline" onClick={this.handleRetry} className="h-10 rounded-xl text-xs font-semibold">
                Try Again
              </Button>
              <Button type="button" variant="outline" onClick={this.handleGoHome} className="h-10 rounded-xl text-xs font-semibold">
                <Home className="mr-1.5 h-3.5 w-3.5" /> Go Home
              </Button>
            </div>
          </div>
        </div>
      </div>
    );
  }
}
