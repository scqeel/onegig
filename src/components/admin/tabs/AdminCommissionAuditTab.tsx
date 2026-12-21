import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  FileText,
  Loader2,
  RefreshCw,
  Scale,
  ShieldAlert,
  ShieldCheck,
  Undo2,
  Wallet,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";
import { useToast } from "@/hooks/use-toast";
import { formatGHS } from "@/lib/format";
import { cn } from "@/lib/utils";
import {
  buildAgentStatementCsv,
  buildCommissionAuditCsv,
  type AgentCommissionAuditRow,
  type AgentStatementReport,
  type CommissionAuditReport,
} from "@/lib/commissionAudit";
import {
  AdminBadge,
  AdminEmptyState,
  AdminListSkeleton,
  AdminPanel,
  AdminSearchInput,
  AdminSegmentedControl,
  AdminStatTile,
  adminTable,
} from "@/components/admin/ui/AdminUi";

type AuditFilterMode = "all" | "recovery" | "discrepancy" | "reversed" | "negative";

/** Variances within a few pesewas are rounding noise, not a real ledger mismatch. */
const VARIANCE_TOLERANCE_GHS = 0.05;

function formatSignedGHS(amount: number | string) {
  return `${Number(amount) > 0 ? "+" : ""}${formatGHS(amount)}`;
}

export function AdminCommissionAuditTab() {
  const { toast } = useToast();
  const [searchText, setSearchText] = useState("");
  const [filterMode, setFilterMode] = useState<AuditFilterMode>("all");
  const [downloadingUserId, setDownloadingUserId] = useState<string | null>(null);

  const { data: auditReport, isLoading, error: auditError, refetch, isFetching } = useQuery<CommissionAuditReport>({
    queryKey: ["admin-commission-audit"],
    queryFn: async () => {
      const { data: reportData, error: rpcError } = await (supabase.rpc as any)("admin_get_commission_audit");
      if (rpcError) throw rpcError;
      return reportData as CommissionAuditReport;
    },
  });

  const visibleAgents = useMemo(() => {
    const auditedAgents = auditReport?.agents ?? [];
    const normalizedSearch = searchText.trim().toLowerCase();
    return auditedAgents.filter((auditedAgent) => {
      if (filterMode === "recovery" && Number(auditedAgent.recovery_balance ?? 0) <= 0) return false;
      if (filterMode === "discrepancy" && Math.abs(Number(auditedAgent.variance_ghs)) <= VARIANCE_TOLERANCE_GHS) return false;
      if (filterMode === "reversed" && Number(auditedAgent.reversed_order_earnings) <= 0) return false;
      if (filterMode === "negative" && Number(auditedAgent.current_balance) >= 0) return false;
      if (!normalizedSearch) return true;
      return (
        auditedAgent.store_name.toLowerCase().includes(normalizedSearch) ||
        auditedAgent.full_name.toLowerCase().includes(normalizedSearch) ||
        auditedAgent.phone.toLowerCase().includes(normalizedSearch)
      );
    });
  }, [filterMode, auditReport?.agents, searchText]);

  const exportVisibleAgentsAsCsv = () => {
    if (!visibleAgents.length) return;
    const csvContent = buildCommissionAuditCsv(visibleAgents);
    const csvBlob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
    const downloadUrl = URL.createObjectURL(csvBlob);
    const downloadLink = document.createElement("a");
    downloadLink.href = downloadUrl;
    downloadLink.download = `onegig-commission-audit-${new Date().toISOString().slice(0, 10)}.csv`;
    downloadLink.click();
    URL.revokeObjectURL(downloadUrl);
  };

  const downloadAgentStatement = async (agent: AgentCommissionAuditRow) => {
    setDownloadingUserId(agent.user_id);
    try {
      const { data: stmtData, error: stmtErr } = await (supabase.rpc as any)("get_agent_statement", {
        p_target_user_id: agent.user_id,
      });
      if (stmtErr || !stmtData) {
        throw new Error(stmtErr?.message || "Failed to generate agent statement");
      }
      const csv = buildAgentStatementCsv(stmtData as AgentStatementReport);
      const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      const safeSlug = (agent.store_name || agent.full_name || "agent").replace(/[^a-z0-9]+/gi, "-").toLowerCase();
      link.href = url;
      link.download = `onegig-statement-${safeSlug}-${new Date().toISOString().slice(0, 10)}.csv`;
      link.click();
      URL.revokeObjectURL(url);
      toast({
        title: "Statement downloaded",
        description: `Ready to share with ${agent.full_name || agent.store_name}.`,
      });
    } catch (err: any) {
      toast({ title: "Could not download statement", description: err.message, variant: "destructive" });
    } finally {
      setDownloadingUserId(null);
    }
  };

  const auditSummary = auditReport?.summary;
  const isLedgerHealthy =
    auditSummary &&
    Number(auditSummary.active_duplicate_groups) === 0 &&
    Math.abs(Number(auditSummary.total_variance_ghs)) <= VARIANCE_TOLERANCE_GHS;

  const healthHeadline = isLoading
    ? "Running the commission ledger audit…"
    : auditError
      ? "The audit function isn't available"
      : isLedgerHealthy
        ? "Ledger balanced: no active duplicates"
        : "Discrepancy found: review before paying out";

  return (
    <div className="space-y-4 md:space-y-5">
      <div
        className={cn(
          "flex flex-col gap-4 rounded-xl border p-4 sm:flex-row sm:items-center sm:justify-between",
          isLoading || auditError
            ? "border-border bg-card"
            : isLedgerHealthy
              ? "border-emerald-500/30 bg-emerald-500/5"
              : "border-rose-500/30 bg-rose-500/5",
        )}
      >
        <div className="flex items-start gap-3">
          <span
            className={cn(
              "flex h-9 w-9 shrink-0 items-center justify-center rounded-lg",
              isLedgerHealthy ? "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400" : "bg-rose-500/15 text-rose-600 dark:text-rose-400",
              (isLoading || auditError) && "bg-secondary text-muted-foreground",
            )}
          >
            {isLedgerHealthy ? <ShieldCheck className="h-5 w-5" /> : <ShieldAlert className="h-5 w-5" />}
          </span>
          <div>
            <p className="text-sm font-semibold text-foreground">{healthHeadline}</p>
            <p className="mt-0.5 text-xs text-muted-foreground">
              Compares each agent's profit on delivered orders (direct, parent and grandparent) with the earnings credited to their wallet.
            </p>
          </div>
        </div>
        <div className="flex shrink-0 gap-2">
          <Button type="button" variant="outline" size="sm" disabled={isFetching} onClick={() => void refetch()} className="h-9 rounded-lg text-xs font-medium">
            <RefreshCw className={cn("mr-1.5 h-3.5 w-3.5", isFetching && "animate-spin")} /> Re-run audit
          </Button>
          <Button type="button" size="sm" disabled={!visibleAgents.length} onClick={exportVisibleAgentsAsCsv} className="h-9 rounded-lg text-xs font-semibold">
            <Download className="mr-1.5 h-3.5 w-3.5" /> Export CSV
          </Button>
        </div>
      </div>

      {auditError && (
        <div className="rounded-xl border border-amber-500/30 bg-amber-500/5 p-4 text-xs text-amber-700 dark:text-amber-300">
          <p className="font-semibold">A database migration is needed</p>
          <p className="mt-1">
            Apply <code className="rounded bg-background/60 px-1.5 py-0.5 font-mono">supabase/migrations/20261221150000_fix_double_agent_profits_and_ledger.sql</code> to
            enable live reconciliation and duplicate protection. ({(auditError as Error).message})
          </p>
        </div>
      )}

      {auditSummary && (
        <div className="grid grid-cols-2 gap-3 md:gap-4 lg:grid-cols-5">
          <AdminStatTile
            label="Expected delivered profit"
            value={formatGHS(auditSummary.total_expected_delivered_profit)}
            icon={Scale}
            hint={`Across ${auditSummary.total_agents_audited} agents`}
          />
          <AdminStatTile
            label="Credited to wallets"
            value={formatGHS(auditSummary.total_credited_order_earnings)}
            icon={Wallet}
            tone="primary"
            hint={`${auditSummary.active_duplicate_groups} active duplicates`}
          />
          <AdminStatTile
            label="Net variance"
            value={formatSignedGHS(auditSummary.total_variance_ghs)}
            icon={Math.abs(Number(auditSummary.total_variance_ghs)) <= VARIANCE_TOLERANCE_GHS ? CheckCircle2 : AlertTriangle}
            tone={Math.abs(Number(auditSummary.total_variance_ghs)) <= VARIANCE_TOLERANCE_GHS ? "success" : "danger"}
            hint="Target: GH₵0.00"
          />
          <AdminStatTile
            label="Reversed over-credits"
            value={formatGHS(auditSummary.total_reversed_order_earnings)}
            icon={Undo2}
            tone="warning"
            hint={`${auditSummary.total_reversed_duplicate_rows} duplicate rows voided`}
          />
          <AdminStatTile
            label="Gradual recovery plan"
            value={formatGHS(auditSummary.total_recovery_balance_ghs ?? 0)}
            icon={ShieldCheck}
            tone={(auditSummary.agents_on_recovery_plan ?? 0) > 0 ? "info" : "success"}
            hint={`${auditSummary.agents_on_recovery_plan ?? 0} agents on 20% split · ${auditSummary.negative_balance_agents} negative`}
            className="col-span-2 lg:col-span-1"
          />
        </div>
      )}

      {isLoading ? (
        <AdminListSkeleton rowCount={6} />
      ) : (
        <AdminPanel
          divided
          title="Per-agent reconciliation"
          description={`${visibleAgents.length} agents shown`}
          actions={
            <>
              <AdminSegmentedControl
                ariaLabel="Filter agents"
                value={filterMode}
                onChange={setFilterMode}
                options={[
                  { value: "all", label: "All" },
                  { value: "recovery", label: "Recovery Plan" },
                  { value: "discrepancy", label: "Discrepancies" },
                  { value: "reversed", label: "Reversed" },
                  { value: "negative", label: "Negative" },
                ]}
              />
              <AdminSearchInput value={searchText} onChange={setSearchText} placeholder="Store, agent, phone…" />
            </>
          }
        >
          {visibleAgents.length === 0 ? (
            <AdminEmptyState icon={Scale} title="No agents match this filter" />
          ) : (
            <div className={adminTable.wrapper}>
              <table className={`${adminTable.table} min-w-[920px]`}>
                <thead>
                  <tr className={adminTable.headRow}>
                    <th className={adminTable.headCell}>Agent</th>
                    <th className={`${adminTable.headCell} text-right`}>Delivered profit</th>
                    <th className={`${adminTable.headCell} text-right`}>Credited</th>
                    <th className={`${adminTable.headCell} text-right`}>Variance</th>
                    <th className={`${adminTable.headCell} text-right`}>Processing</th>
                    <th className={`${adminTable.headCell} text-right`}>Reversed</th>
                    <th className={`${adminTable.headCell} text-right`}>Withdrawn</th>
                    <th className={`${adminTable.headCell} text-right`}>Recovery</th>
                    <th className={`${adminTable.headCell} text-right`}>Balance</th>
                    <th className={`${adminTable.headCell} text-right`}>Statement</th>
                  </tr>
                </thead>
                <tbody className={adminTable.body}>
                  {visibleAgents.map((auditedAgent: AgentCommissionAuditRow) => {
                    const hasVariance = Math.abs(Number(auditedAgent.variance_ghs)) > VARIANCE_TOLERANCE_GHS;
                    const hasNegativeBalance = Number(auditedAgent.current_balance) < 0;
                    const recBalance = Number(auditedAgent.recovery_balance ?? 0);
                    return (
                      <tr key={auditedAgent.agent_id} className={adminTable.row}>
                        <td className={adminTable.cell}>
                          <p className="font-medium text-foreground">{auditedAgent.store_name}</p>
                          <p className="text-xs text-muted-foreground">
                            {auditedAgent.full_name}
                            {auditedAgent.phone ? ` · ${auditedAgent.phone}` : ""}
                          </p>
                        </td>
                        <td className={`${adminTable.cell} text-right tabular-nums`}>{formatGHS(auditedAgent.expected_delivered_profit)}</td>
                        <td className={`${adminTable.cell} text-right tabular-nums`}>{formatGHS(auditedAgent.credited_order_earnings)}</td>
                        <td className={`${adminTable.cell} text-right`}>
                          <AdminBadge tone={hasVariance ? "danger" : "success"} className="tabular-nums">
                            {hasVariance ? <AlertTriangle className="h-3 w-3" /> : <CheckCircle2 className="h-3 w-3" />}
                            {formatSignedGHS(auditedAgent.variance_ghs)}
                          </AdminBadge>
                        </td>
                        <td className={`${adminTable.cell} text-right tabular-nums text-muted-foreground`}>{formatGHS(auditedAgent.pending_processing_profit)}</td>
                        <td className={`${adminTable.cell} text-right tabular-nums`}>
                          {auditedAgent.reversed_duplicate_count > 0 ? (
                            <span className="text-amber-600 dark:text-amber-400">
                              {formatGHS(auditedAgent.reversed_order_earnings)}{" "}
                              <span className="text-muted-foreground">({auditedAgent.reversed_duplicate_count})</span>
                            </span>
                          ) : (
                            <span className="text-muted-foreground">—</span>
                          )}
                        </td>
                        <td className={`${adminTable.cell} text-right tabular-nums text-muted-foreground`}>{formatGHS(auditedAgent.total_withdrawn)}</td>
                        <td className={`${adminTable.cell} text-right tabular-nums`}>
                          {recBalance > 0 ? (
                            <AdminBadge tone="info" className="tabular-nums">
                              {formatGHS(recBalance)}
                            </AdminBadge>
                          ) : (
                            <span className="text-muted-foreground">—</span>
                          )}
                        </td>
                        <td className={cn(adminTable.cell, "text-right font-semibold tabular-nums", hasNegativeBalance ? "text-rose-600 dark:text-rose-400" : "text-foreground")}>
                          {formatGHS(auditedAgent.current_balance)}
                        </td>
                        <td className={`${adminTable.cell} text-right`}>
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            disabled={downloadingUserId === auditedAgent.user_id}
                            onClick={() => void downloadAgentStatement(auditedAgent)}
                            className="h-8 gap-1 rounded-lg px-2.5 text-xs font-medium"
                            title="Download order-by-order statement for this agent"
                          >
                            {downloadingUserId === auditedAgent.user_id ? (
                              <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            ) : (
                              <FileText className="h-3.5 w-3.5" />
                            )}
                            CSV
                          </Button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </AdminPanel>
      )}
    </div>
  );
}
