import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  Loader2,
  RefreshCw,
  Search,
  ShieldAlert,
  ShieldCheck,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { supabase } from "@/integrations/supabase/client";
import { formatGHS } from "@/lib/format";
import { cn } from "@/lib/utils";
import {
  buildCommissionAuditCsv,
  type AgentCommissionAuditRow,
  type CommissionAuditReport,
} from "@/lib/commissionAudit";

export function AdminCommissionAuditTab() {
  const [search, setSearch] = useState("");
  const [filterMode, setFilterMode] = useState<"all" | "discrepancy" | "reversed" | "negative">("all");

  const { data: report, isLoading, error, refetch, isFetching } = useQuery<CommissionAuditReport>({
    queryKey: ["admin-commission-audit"],
    queryFn: async () => {
      const { data, error: rpcErr } = await (supabase.rpc as any)("admin_get_commission_audit");
      if (rpcErr) throw rpcErr;
      return data as CommissionAuditReport;
    },
  });

  const filteredAgents = useMemo(() => {
    const list = report?.agents ?? [];
    const q = search.trim().toLowerCase();
    return list.filter((a) => {
      if (filterMode === "discrepancy" && Math.abs(Number(a.variance_ghs)) <= 0.05) return false;
      if (filterMode === "reversed" && Number(a.reversed_order_earnings) <= 0) return false;
      if (filterMode === "negative" && Number(a.current_balance) >= 0) return false;
      if (!q) return true;
      return (
        a.store_name.toLowerCase().includes(q) ||
        a.full_name.toLowerCase().includes(q) ||
        a.phone.toLowerCase().includes(q)
      );
    });
  }, [filterMode, report?.agents, search]);

  const handleExportCsv = () => {
    if (!filteredAgents.length) return;
    const csv = buildCommissionAuditCsv(filteredAgents);
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `onegig-commission-audit-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const summary = report?.summary;
  const isHealthy =
    summary &&
    Number(summary.active_duplicate_groups) === 0 &&
    Math.abs(Number(summary.total_variance_ghs)) <= 0.05;

  return (
    <div className="space-y-6 animate-in fade-in duration-300">
      {/* Health Banner */}
      <div
        className={cn(
          "flex flex-col gap-4 rounded-2xl border p-5 sm:flex-row sm:items-center sm:justify-between",
          isHealthy
            ? "border-emerald-500/30 bg-emerald-500/10"
            : "border-rose-500/30 bg-rose-500/10",
        )}
      >
        <div className="flex items-start gap-3.5">
          <div
            className={cn(
              "flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl",
              isHealthy ? "bg-emerald-500/20 text-emerald-600 dark:text-emerald-400" : "bg-rose-500/20 text-rose-500",
            )}
          >
            {isHealthy ? <ShieldCheck className="h-6 w-6" /> : <ShieldAlert className="h-6 w-6" />}
          </div>
          <div>
            <h2 className="text-base font-extrabold text-foreground">
              {isLoading
                ? "Running Commission Ledger Audit…"
                : error
                  ? "Audit RPC Unavailable"
                  : isHealthy
                    ? "Commission Ledger Balanced (0 Active Duplicates)"
                    : "Commission Discrepancy Detected — Review Before Payouts"}
            </h2>
            <p className="mt-0.5 text-xs text-muted-foreground">
              Compares every agent&apos;s verified <strong>Delivered Orders Profit</strong> (Direct + Parent + Grandparent) against their completed <strong>Wallet Earnings</strong>.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={isFetching}
            onClick={() => void refetch()}
            className="h-9 rounded-xl text-xs font-bold"
          >
            <RefreshCw className={cn("mr-1.5 h-3.5 w-3.5", isFetching && "animate-spin")} /> Re-Audit
          </Button>
          <Button
            type="button"
            size="sm"
            disabled={!filteredAgents.length}
            onClick={handleExportCsv}
            className="h-9 rounded-xl text-xs font-bold"
          >
            <Download className="mr-1.5 h-3.5 w-3.5" /> Export CSV
          </Button>
        </div>
      </div>

      {error && (
        <div className="rounded-2xl border border-amber-500/30 bg-amber-500/10 p-4 text-xs text-amber-700 dark:text-amber-300">
          <p className="font-bold">Migration required on live database</p>
          <p className="mt-1">
            Apply <code className="rounded bg-background/60 px-1.5 py-0.5 font-mono">supabase/migrations/20261221150000_fix_double_agent_profits_and_ledger.sql</code> to enable live reconciliation &amp; hard duplicate protection. ({(error as Error).message})
          </p>
        </div>
      )}

      {/* Summary KPI Cards */}
      {summary && (
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-5">
          <div className="rounded-2xl border border-border bg-card p-4 shadow-soft">
            <p className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">Expected Delivered Profit</p>
            <p className="mt-1.5 text-xl font-black tabular-nums text-foreground">
              {formatGHS(summary.total_expected_delivered_profit)}
            </p>
            <p className="mt-0.5 text-[11px] text-muted-foreground">Across {summary.total_agents_audited} agents</p>
          </div>
          <div className="rounded-2xl border border-border bg-card p-4 shadow-soft">
            <p className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">Credited Order Earnings</p>
            <p className="mt-1.5 text-xl font-black tabular-nums text-foreground">
              {formatGHS(summary.total_credited_order_earnings)}
            </p>
            <p className="mt-0.5 text-[11px] text-muted-foreground">
              Active duplicates: <strong>{summary.active_duplicate_groups}</strong>
            </p>
          </div>
          <div className="rounded-2xl border border-border bg-card p-4 shadow-soft">
            <p className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">Net Ledger Variance</p>
            <p
              className={cn(
                "mt-1.5 text-xl font-black tabular-nums",
                Math.abs(Number(summary.total_variance_ghs)) <= 0.05 ? "text-emerald-600 dark:text-emerald-400" : "text-rose-500",
              )}
            >
              {Number(summary.total_variance_ghs) > 0 ? "+" : ""}
              {formatGHS(summary.total_variance_ghs)}
            </p>
            <p className="mt-0.5 text-[11px] text-muted-foreground">Target: GH₵ 0.00</p>
          </div>
          <div className="rounded-2xl border border-border bg-card p-4 shadow-soft">
            <p className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">Reversed Over-Credits</p>
            <p className="mt-1.5 text-xl font-black tabular-nums text-amber-600 dark:text-amber-400">
              {formatGHS(summary.total_reversed_order_earnings)}
            </p>
            <p className="mt-0.5 text-[11px] text-muted-foreground">
              {summary.total_reversed_duplicate_rows} duplicate rows voided
            </p>
          </div>
          <div className="rounded-2xl border border-border bg-card p-4 shadow-soft col-span-2 lg:col-span-1">
            <p className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">Negative Balances</p>
            <p
              className={cn(
                "mt-1.5 text-xl font-black tabular-nums",
                summary.negative_balance_agents > 0 ? "text-rose-500" : "text-emerald-600 dark:text-emerald-400",
              )}
            >
              {summary.negative_balance_agents}
            </p>
            <p className="mt-0.5 text-[11px] text-muted-foreground">Already over-withdrawn</p>
          </div>
        </div>
      )}

      {/* Search & Filters */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="relative w-full sm:w-72">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search store, agent, phone…"
            className="h-10 rounded-xl pl-9 text-xs"
          />
        </div>
        <div className="flex flex-wrap gap-1.5">
          {(
            [
              { id: "all", label: "All Agents" },
              { id: "discrepancy", label: "Discrepancies" },
              { id: "reversed", label: "Had Duplicates Reversed" },
              { id: "negative", label: "Negative Balance" },
            ] as const
          ).map((f) => (
            <button
              key={f.id}
              type="button"
              onClick={() => setFilterMode(f.id)}
              className={cn(
                "rounded-xl border px-3 py-1.5 text-xs font-bold transition-colors",
                filterMode === f.id
                  ? "border-primary bg-primary text-primary-foreground"
                  : "border-border bg-card text-muted-foreground hover:text-foreground",
              )}
            >
              {f.label}
            </button>
          ))}
        </div>
      </div>

      {/* Per-Agent Reconciliation Table */}
      <div className="overflow-hidden rounded-2xl border border-border bg-card shadow-soft">
        {isLoading ? (
          <div className="flex items-center justify-center gap-2 py-16 text-xs text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" /> Auditing agent ledgers…
          </div>
        ) : filteredAgents.length === 0 ? (
          <div className="py-14 text-center text-xs text-muted-foreground">
            No agent records match this filter.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[780px] text-left text-xs">
              <thead className="border-b border-border bg-secondary/40 text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                <tr>
                  <th className="px-4 py-3">Agent / Store</th>
                  <th className="px-3 py-3 text-right">Delivered Profit</th>
                  <th className="px-3 py-3 text-right">Wallet Credited</th>
                  <th className="px-3 py-3 text-right">Variance</th>
                  <th className="px-3 py-3 text-right">Pending (Proc.)</th>
                  <th className="px-3 py-3 text-right">Reversed Dups</th>
                  <th className="px-3 py-3 text-right">Withdrawn</th>
                  <th className="px-4 py-3 text-right">Current Balance</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/60">
                {filteredAgents.map((a: AgentCommissionAuditRow) => {
                  const hasVar = Math.abs(Number(a.variance_ghs)) > 0.05;
                  const isNeg = Number(a.current_balance) < 0;
                  return (
                    <tr key={a.agent_id} className="hover:bg-accent/40">
                      <td className="px-4 py-3">
                        <p className="font-bold text-foreground">{a.store_name}</p>
                        <p className="text-[11px] text-muted-foreground">
                          {a.full_name} {a.phone ? `· ${a.phone}` : ""}
                        </p>
                      </td>
                      <td className="px-3 py-3 text-right font-mono font-semibold tabular-nums">
                        {formatGHS(a.expected_delivered_profit)}
                      </td>
                      <td className="px-3 py-3 text-right font-mono font-semibold tabular-nums">
                        {formatGHS(a.credited_order_earnings)}
                      </td>
                      <td className="px-3 py-3 text-right font-mono font-bold tabular-nums">
                        <span
                          className={cn(
                            "inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px]",
                            hasVar
                              ? "bg-rose-500/15 text-rose-600 dark:text-rose-400"
                              : "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400",
                          )}
                        >
                          {hasVar ? <AlertTriangle className="h-3 w-3" /> : <CheckCircle2 className="h-3 w-3" />}
                          {Number(a.variance_ghs) > 0 ? "+" : ""}
                          {formatGHS(a.variance_ghs)}
                        </span>
                      </td>
                      <td className="px-3 py-3 text-right font-mono tabular-nums text-sky-600 dark:text-sky-400">
                        {formatGHS(a.pending_processing_profit)}
                      </td>
                      <td className="px-3 py-3 text-right font-mono tabular-nums text-amber-600 dark:text-amber-400">
                        {a.reversed_duplicate_count > 0
                          ? `${formatGHS(a.reversed_order_earnings)} (${a.reversed_duplicate_count})`
                          : "—"}
                      </td>
                      <td className="px-3 py-3 text-right font-mono tabular-nums text-muted-foreground">
                        {formatGHS(a.total_withdrawn)}
                      </td>
                      <td className="px-4 py-3 text-right font-mono font-extrabold tabular-nums">
                        <span className={cn(isNeg ? "text-rose-500" : "text-foreground")}>
                          {formatGHS(a.current_balance)}
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
