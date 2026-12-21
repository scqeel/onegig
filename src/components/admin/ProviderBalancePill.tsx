import { RefreshCw } from "lucide-react";
import { formatGHS } from "@/lib/format";
import { cn } from "@/lib/utils";
import {
  LOW_PROVIDER_BALANCE_THRESHOLD,
  useProviderBalances,
  type ProviderBalanceSnapshot,
} from "@/hooks/useAdminTelemetry";

function describeBalance(providerSnapshot: ProviderBalanceSnapshot, isInitialLoad: boolean): string {
  if (isInitialLoad) return "Checking…";
  if (providerSnapshot.balance === null) return "Offline";
  return formatGHS(providerSnapshot.balance);
}

function balanceTone(providerSnapshot: ProviderBalanceSnapshot): "healthy" | "low" | "offline" {
  if (providerSnapshot.balance === null) return "offline";
  return providerSnapshot.balance < LOW_PROVIDER_BALANCE_THRESHOLD ? "low" : "healthy";
}

const BALANCE_TONE_DOT: Record<ReturnType<typeof balanceTone>, string> = {
  healthy: "bg-emerald-500",
  low: "bg-rose-500 animate-pulse",
  offline: "bg-muted-foreground/40",
};

/**
 * Upstream provider wallet balances.
 * `layout="inline"` fits the top bar; `layout="stacked"` fits the sidebar footer.
 */
export function ProviderBalancePill({ layout = "inline" }: { layout?: "inline" | "stacked" }) {
  const { data: providerSnapshots = [], isLoading, isFetching, refetch } = useProviderBalances();

  const placeholderSnapshots: ProviderBalanceSnapshot[] = [
    { providerKey: "datahub", providerLabel: "DataHub", balance: null, isActive: false },
    { providerKey: "swiftdata", providerLabel: "SwiftData", balance: null, isActive: false },
  ];
  const visibleSnapshots = providerSnapshots.length > 0 ? providerSnapshots : placeholderSnapshots;

  const refreshButton = (
    <button
      type="button"
      onClick={() => refetch()}
      disabled={isFetching}
      aria-label="Refresh provider balances"
      title="Refresh provider balances"
      className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-accent hover:text-foreground disabled:opacity-50"
    >
      <RefreshCw className={cn("h-3.5 w-3.5", isFetching && "animate-spin text-primary")} />
    </button>
  );

  if (layout === "stacked") {
    return (
      <div className="rounded-xl border border-border bg-secondary/40 p-3">
        <div className="mb-2 flex items-center justify-between">
          <span className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">Provider wallets</span>
          {refreshButton}
        </div>
        <ul className="space-y-1.5">
          {visibleSnapshots.map((providerSnapshot) => (
            <li key={providerSnapshot.providerKey} className="flex items-center justify-between gap-2 text-xs">
              <span className="flex min-w-0 items-center gap-2">
                <span className={cn("h-1.5 w-1.5 shrink-0 rounded-full", BALANCE_TONE_DOT[balanceTone(providerSnapshot)])} />
                <span className="truncate font-medium text-foreground">{providerSnapshot.providerLabel}</span>
                {providerSnapshot.isActive && (
                  <span className="rounded bg-primary/15 px-1 py-px text-[9px] font-bold uppercase text-primary">Live</span>
                )}
              </span>
              <span
                className={cn(
                  "shrink-0 font-semibold tabular-nums",
                  balanceTone(providerSnapshot) === "low" ? "text-rose-500" : "text-muted-foreground",
                )}
              >
                {describeBalance(providerSnapshot, isLoading)}
              </span>
            </li>
          ))}
        </ul>
      </div>
    );
  }

  return (
    <div className="flex items-center gap-1 rounded-xl border border-border bg-card p-1 pl-1.5">
      {visibleSnapshots.map((providerSnapshot) => (
        <div
          key={providerSnapshot.providerKey}
          className={cn(
            "flex items-center gap-1.5 rounded-lg px-2 py-1 text-xs",
            providerSnapshot.isActive && "bg-secondary",
          )}
          title={providerSnapshot.isActive ? `${providerSnapshot.providerLabel} is routing orders` : undefined}
        >
          <span className={cn("h-1.5 w-1.5 rounded-full", BALANCE_TONE_DOT[balanceTone(providerSnapshot)])} />
          <span className="font-medium text-muted-foreground">{providerSnapshot.providerLabel}</span>
          <span
            className={cn(
              "font-semibold tabular-nums",
              balanceTone(providerSnapshot) === "low" ? "text-rose-500" : "text-foreground",
            )}
          >
            {describeBalance(providerSnapshot, isLoading)}
          </span>
        </div>
      ))}
      {refreshButton}
    </div>
  );
}
