import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  Ban,
  Check,
  Copy,
  DollarSign,
  Loader2,
  RotateCcw,
  Search,
  Send,
  ShieldAlert,
  ShieldCheck,
  Wallet,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { supabase } from "@/integrations/supabase/client";
import { useToast } from "@/hooks/use-toast";
import { formatGHS, timeAgo } from "@/lib/format";
import { cn } from "@/lib/utils";
import { assessWithdrawalSafety, type AgentCommissionAuditRow, type CommissionAuditReport } from "@/lib/commissionAudit";
import {
  canPerformWithdrawalAction,
  getWithdrawalStatusStyle,
  type WithdrawalStatus,
} from "@/lib/withdrawalRules";

type Profile = {
  id: string;
  full_name: string;
  username: string | null;
  email: string | null;
  phone: string | null;
};

type WithdrawalRow = {
  id: string;
  user_id: string;
  amount: number;
  momo_name: string;
  momo_number: string;
  momo_network: string;
  status: string;
  admin_note: string | null;
  processed_at: string | null;
  created_at: string;
  profile: Profile | null;
  balance: number;
  audit: AgentCommissionAuditRow | null;
};

type ActionModalState =
  | { mode: "single"; action: "reject" | "reverse"; withdrawal: WithdrawalRow }
  | { mode: "bulk_reverse" }
  | null;

const STATUS_FILTERS: { label: string; value: "all" | WithdrawalStatus }[] = [
  { label: "All", value: "all" },
  { label: "Pending", value: "pending" },
  { label: "Approved", value: "approved" },
  { label: "Paid", value: "paid" },
  { label: "Rejected", value: "rejected" },
  { label: "Reversed", value: "reversed" },
];

function Skeleton({ className }: { className?: string }) {
  return <div className={`animate-pulse rounded-2xl bg-border/40 ${className}`} />;
}

async function extractFunctionError(data: any, error: any): Promise<string> {
  if (data?.error) return String(data.error);
  if (error) {
    try {
      const body = await error?.context?.json?.();
      if (body?.error) return String(body.error);
    } catch {
      // fall through
    }
    return error.message || "Request failed";
  }
  return "Request failed";
}

export function AdminWithdrawalsTab() {
  const qc = useQueryClient();
  const { toast } = useToast();
  const [busyId, setBusyId] = useState<string | null>(null);
  const [bulkBusy, setBulkBusy] = useState(false);
  const [verifyingId, setVerifyingId] = useState<string | null>(null);
  const [verifiedNames, setVerifiedNames] = useState<Record<string, string>>({});
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState<"all" | WithdrawalStatus>("all");
  const [search, setSearch] = useState("");
  const [modal, setModal] = useState<ActionModalState>(null);
  const [reasonNote, setReasonNote] = useState("");

  const copyToClipboard = (id: string, text: string) => {
    navigator.clipboard.writeText(text);
    setCopiedId(id);
    toast({ title: "Copied to Clipboard", description: text });
    setTimeout(() => setCopiedId(null), 2000);
  };

  const verifyMomoAccount = async (withdrawalId: string, momoNumber: string, momoNetwork: string) => {
    setVerifyingId(withdrawalId);
    let num = momoNumber.replace(/\D/g, "");
    if (num.startsWith("233")) {
      num = "0" + num.substring(3);
    }
    try {
      const { data } = await supabase.functions.invoke("paystack-resolve", {
        body: { momo_number: num, momo_network: momoNetwork },
      });
      if (data?.ok && data?.account_name) {
        setVerifiedNames((prev) => ({ ...prev, [withdrawalId]: data.account_name }));
        toast({ title: "Account Verified Successfully", description: `Registered Name: ${data.account_name}` });
      } else {
        setVerifiedNames((prev) => ({ ...prev, [withdrawalId]: "Not Found" }));
        toast({ title: "Verification Failed", description: data?.error || "Could not resolve name", variant: "destructive" });
      }
    } catch (err: any) {
      setVerifiedNames((prev) => ({ ...prev, [withdrawalId]: "Error" }));
      toast({ title: "Verification Error", description: err.message, variant: "destructive" });
    } finally {
      setVerifyingId(null);
    }
  };

  const { data, isLoading } = useQuery<WithdrawalRow[]>({
    queryKey: ["admin-withdrawals"],
    queryFn: async () => {
      const { data: withdrawals } = await supabase
        .from("withdrawals")
        .select("id, user_id, amount, momo_name, momo_number, momo_network, status, admin_note, processed_at, created_at")
        .order("created_at", { ascending: false })
        .limit(200);

      const userIds = [...new Set((withdrawals ?? []).map((w: any) => w.user_id).filter(Boolean))] as string[];
      let profiles: Profile[] = [];
      if (userIds.length) {
        const { data: p } = await supabase
          .from("profiles")
          .select("id, full_name, username, email, phone")
          .in("id", userIds);
        profiles = (p ?? []) as Profile[];
      }
      const profileMap = new Map(profiles.map((p) => [p.id, p]));

      const [balances, auditRes] = await Promise.all([
        Promise.all(
          userIds.map(async (uid) => {
            const { data: bal } = await supabase.rpc("get_wallet_balance", { _user_id: uid });
            return [uid, Number(bal ?? 0)] as const;
          }),
        ),
        (supabase.rpc as any)("admin_get_commission_audit").catch(() => ({ data: null })),
      ]);
      const balMap = new Map(balances);
      const auditReport = (auditRes?.data as CommissionAuditReport | null) ?? null;
      const auditMap = new Map<string, AgentCommissionAuditRow>(
        (auditReport?.agents ?? []).map((a) => [a.user_id, a]),
      );

      return (withdrawals ?? []).map((w: any) => ({
        ...w,
        amount: Number(w.amount ?? 0),
        admin_note: w.admin_note ?? null,
        processed_at: w.processed_at ?? null,
        profile: profileMap.get(w.user_id) ?? null,
        balance: balMap.get(w.user_id) ?? 0,
        audit: auditMap.get(w.user_id) ?? null,
      }));
    },
  });

  const invalidateAll = () => {
    qc.invalidateQueries({ queryKey: ["admin-withdrawals"] });
    qc.invalidateQueries({ queryKey: ["admin-commission-audit"] });
  };

  const confirmWithdrawal = async (withdrawalId: string) => {
    if (!confirm("Mark this withdrawal as paid? Confirm you have already transferred the MoMo funds.")) return;
    setBusyId(withdrawalId);
    const { data: resData, error } = await supabase.functions.invoke("process-withdrawal", {
      body: { withdrawal_id: withdrawalId, action: "mark_paid" },
    });
    setBusyId(null);
    if (error || !resData?.ok) {
      const msg = await extractFunctionError(resData, error);
      toast({ title: "Confirmation failed", description: msg, variant: "destructive" });
      return;
    }
    toast({ title: "Withdrawal marked as paid" });
    invalidateAll();
  };

  const openSingleModal = (action: "reject" | "reverse", withdrawal: WithdrawalRow) => {
    setReasonNote("");
    setModal({ mode: "single", action, withdrawal });
  };

  const openBulkReverseModal = () => {
    setReasonNote("Reversed by Admin for wallet ledger audit — please check your updated balance and re-submit if needed.");
    setModal({ mode: "bulk_reverse" });
  };

  const submitModalAction = async () => {
    if (!modal) return;
    const cleanNote = reasonNote.trim();

    if (modal.mode === "bulk_reverse") {
      setBulkBusy(true);
      const { data: resData, error } = await supabase.functions.invoke("process-withdrawal", {
        body: { action: "reverse_all_pending", note: cleanNote || undefined },
      });
      setBulkBusy(false);
      if (error || !resData?.ok) {
        const msg = await extractFunctionError(resData, error);
        toast({ title: "Bulk reversal failed", description: msg, variant: "destructive" });
        return;
      }
      const count = Number(resData.reversed_count ?? 0);
      const total = Number(resData.reversed_total_ghs ?? 0);
      toast({
        title: count > 0 ? `Reversed ${count} withdrawal${count > 1 ? "s" : ""}` : "No pending withdrawals to reverse",
        description: count > 0 ? `${formatGHS(total)} restored to agent wallets.` : undefined,
      });
      setModal(null);
      setReasonNote("");
      invalidateAll();
      return;
    }

    const { action, withdrawal } = modal;
    setBusyId(withdrawal.id);
    const { data: resData, error } = await supabase.functions.invoke("process-withdrawal", {
      body: {
        withdrawal_id: withdrawal.id,
        action,
        note: cleanNote || undefined,
      },
    });
    setBusyId(null);
    if (error || !resData?.ok) {
      const msg = await extractFunctionError(resData, error);
      toast({
        title: action === "reject" ? "Reject failed" : "Reversal failed",
        description: msg,
        variant: "destructive",
      });
      return;
    }
    toast({
      title: action === "reject" ? "Withdrawal rejected" : "Withdrawal reversed",
      description: `${formatGHS(withdrawal.amount)} returned to ${withdrawal.profile?.full_name || "agent"}'s wallet.`,
    });
    setModal(null);
    setReasonNote("");
    invalidateAll();
  };

  if (isLoading) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-20 w-full" />
        <div className="overflow-hidden rounded-2xl border border-border bg-card">
          <div className="border-b border-border p-6">
            <Skeleton className="mb-2 h-6 w-40" />
            <Skeleton className="h-4 w-56" />
          </div>
          <div className="divide-y divide-border">
            {[...Array(3)].map((_, i) => (
              <div key={i} className="flex items-center gap-4 p-6">
                <Skeleton className="h-12 w-12 shrink-0" />
                <div className="flex-1 space-y-2">
                  <Skeleton className="h-4 w-40" />
                  <Skeleton className="h-3 w-56" />
                </div>
                <Skeleton className="h-10 w-28" />
              </div>
            ))}
          </div>
        </div>
      </div>
    );
  }

  const allRows = data ?? [];
  const unpaidActive = allRows.filter((w) => w.status === "pending" || w.status === "approved");
  const unpaidTotal = unpaidActive.reduce((s, w) => s + Number(w.amount ?? 0), 0);

  const countByStatus = (status: "all" | WithdrawalStatus) =>
    status === "all" ? allRows.length : allRows.filter((w) => w.status === status).length;

  const q = search.trim().toLowerCase();
  const filteredRows = allRows.filter((w) => {
    if (statusFilter !== "all" && w.status !== statusFilter) return false;
    if (!q) return true;
    return (
      (w.profile?.full_name ?? "").toLowerCase().includes(q) ||
      (w.profile?.email ?? "").toLowerCase().includes(q) ||
      (w.profile?.phone ?? "").toLowerCase().includes(q) ||
      (w.momo_number ?? "").toLowerCase().includes(q) ||
      (w.momo_name ?? "").toLowerCase().includes(q) ||
      (w.momo_network ?? "").toLowerCase().includes(q)
    );
  });

  return (
    <div className="space-y-6 animate-in fade-in duration-300">
      {/* Active unpaid banner + Reverse All Pending */}
      {unpaidActive.length > 0 && (
        <div className="flex flex-col gap-4 rounded-2xl border border-amber-500/25 bg-amber-500/10 px-6 py-5 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex items-center gap-4">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl border border-amber-500/20 bg-amber-500/15">
              <Wallet className="h-5 w-5 animate-pulse text-amber-500" />
            </div>
            <div>
              <p className="text-sm font-semibold text-amber-600 dark:text-amber-400">
                {unpaidActive.length} unpaid withdrawal{unpaidActive.length > 1 ? "s" : ""} awaiting payout
              </p>
              <p className="mt-0.5 text-xs font-semibold text-amber-500/80">
                Mark each as paid once transferred, or reject/reverse to return funds to agent wallets.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-4 lg:justify-end">
            <div className="text-left lg:text-right">
              <p className="text-[10px] font-semibold uppercase tracking-widest text-amber-500/80">Total Unpaid</p>
              <p className="mt-0.5 text-2xl font-bold tabular-nums text-amber-600 dark:text-amber-400">
                {formatGHS(unpaidTotal)}
              </p>
            </div>
            <Button
              type="button"
              variant="destructive"
              className="h-10 gap-1.5 rounded-xl px-4 text-xs font-bold shadow-soft"
              disabled={bulkBusy}
              onClick={openBulkReverseModal}
            >
              {bulkBusy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RotateCcw className="h-3.5 w-3.5" />}
              Reverse All Pending ({unpaidActive.length})
            </Button>
          </div>
        </div>
      )}

      {/* Search + Status filter pills */}
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="relative w-full lg:w-72">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
          <input
            type="text"
            placeholder="Search agent, phone, MoMo…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="h-10 w-full rounded-xl border border-border/60 bg-card pl-9 pr-3 text-sm text-foreground placeholder:text-muted-foreground/60 outline-none focus:ring-2 focus:ring-primary/30"
          />
        </div>

        <div className="flex max-w-full shrink-0 gap-1 overflow-x-auto rounded-xl border border-border/60 bg-secondary/40 p-1">
          {STATUS_FILTERS.map(({ label, value }) => {
            const count = countByStatus(value);
            return (
              <button
                key={value}
                type="button"
                onClick={() => setStatusFilter(value)}
                className={cn(
                  "flex items-center gap-1.5 whitespace-nowrap rounded-lg px-3 py-1.5 text-xs font-semibold transition-all",
                  statusFilter === value
                    ? "bg-primary text-primary-foreground shadow-sm"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                {label}
                {count > 0 && (
                  <span
                    className={cn(
                      "rounded-full px-1.5 py-0.5 text-[10px] font-bold tabular-nums",
                      statusFilter === value ? "bg-white/20 text-white" : "bg-secondary text-muted-foreground",
                    )}
                  >
                    {count}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </div>

      <div className="overflow-hidden rounded-2xl border border-border bg-card shadow-soft">
        <div className="border-b border-border bg-card p-6">
          <h2 className="text-xl font-bold tracking-tight text-foreground">Withdrawal Requests</h2>
          <p className="mt-0.5 text-xs text-muted-foreground">
            Process, reject, or reverse agent MoMo payout requests safely.
          </p>
        </div>

        <div className="divide-y divide-border">
          {filteredRows.map((w) => {
            const statusStyle = getWithdrawalStatusStyle(w.status);
            const canMarkPaid = canPerformWithdrawalAction(w.status, "mark_paid");
            const canReject = canPerformWithdrawalAction(w.status, "reject");
            const canReverse = canPerformWithdrawalAction(w.status, "reverse");
            const isRowBusy = busyId === w.id;

            return (
              <div key={w.id} className="group p-6 transition-all hover:bg-accent/40">
                <div className="flex flex-col gap-5 lg:flex-row lg:items-center lg:justify-between">
                  <div className="flex items-start gap-4">
                    <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl border border-amber-500/20 bg-amber-500/10 text-amber-500 transition-transform duration-300 group-hover:scale-105">
                      <DollarSign className="h-5 w-5" />
                    </div>
                    <div className="min-w-0">
                      <p className="text-base font-bold leading-tight text-foreground transition-colors group-hover:text-primary">
                        {w.profile?.full_name || w.profile?.email || "Unknown Agent"}
                      </p>
                      <p className="mt-1.5 text-xs font-semibold text-muted-foreground/80">
                        Available: <span className="font-bold text-foreground">{formatGHS(w.balance)}</span> · Requested:{" "}
                        <span className="font-medium text-foreground/90">{timeAgo(w.created_at)}</span>
                        {w.processed_at && (
                          <>
                            {" "}
                            · Updated: <span className="font-medium text-foreground/90">{timeAgo(w.processed_at)}</span>
                          </>
                        )}
                      </p>

                      {(() => {
                        const safety = assessWithdrawalSafety(Number(w.amount || 0), w.audit);
                        return (
                          <div
                            className={cn(
                              "mt-2 inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[10px] font-bold",
                              safety.level === "safe"
                                ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400"
                                : safety.level === "high_risk"
                                  ? "border-rose-500/35 bg-rose-500/10 text-rose-600 dark:text-rose-400"
                                  : "border-amber-500/30 bg-amber-500/10 text-amber-600 dark:text-amber-400",
                            )}
                          >
                            {safety.level === "safe" ? (
                              <ShieldCheck className="h-3 w-3 shrink-0" />
                            ) : safety.level === "high_risk" ? (
                              <ShieldAlert className="h-3 w-3 shrink-0" />
                            ) : (
                              <AlertTriangle className="h-3 w-3 shrink-0" />
                            )}
                            <span>{safety.reason}</span>
                          </div>
                        );
                      })()}

                      {w.admin_note && (
                        <p className="mt-2 max-w-xl rounded-lg border border-border/60 bg-secondary/40 px-3 py-1.5 text-xs text-muted-foreground">
                          <span className="font-bold text-foreground">Note: </span>
                          {w.admin_note}
                        </p>
                      )}
                    </div>
                  </div>

                  <div className="flex flex-col items-start gap-1.5 lg:items-end">
                    <p className="text-2xl font-bold tracking-tighter tabular-nums text-foreground">
                      {formatGHS(w.amount)}
                    </p>
                    <div className="flex flex-wrap items-center gap-2 text-[10px] font-bold uppercase tracking-widest text-muted-foreground/80">
                      {(() => {
                        const net = String(w.momo_network || "").toUpperCase();
                        let badgeColor = "bg-secondary/80 border-border/40 text-foreground";
                        if (net.includes("MTN") || net.includes("YELLO"))
                          badgeColor = "bg-amber-500/15 border-amber-500/30 text-amber-500";
                        else if (net.includes("TELECEL") || net.includes("VODAFONE"))
                          badgeColor = "bg-rose-500/15 border-rose-500/30 text-rose-500";
                        else if (net.includes("AT") || net.includes("AIRTEL"))
                          badgeColor = "bg-sky-500/15 border-sky-500/30 text-sky-500";

                        return (
                          <span className={cn("rounded-md border px-2 py-0.5 font-bold", badgeColor)}>
                            {w.momo_network}
                          </span>
                        );
                      })()}

                      <button
                        type="button"
                        onClick={() => copyToClipboard(w.id, w.momo_number)}
                        className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 font-mono transition-all hover:bg-secondary/80 hover:text-foreground"
                        title="Click to copy MoMo number"
                      >
                        {w.momo_number}
                        {copiedId === w.id ? (
                          <Check className="h-3 w-3 text-emerald-500" />
                        ) : (
                          <Copy className="h-3 w-3 text-muted-foreground/60" />
                        )}
                      </button>

                      <span className="hidden opacity-30 md:inline">|</span>
                      <span className="max-w-[140px] truncate">{w.momo_name}</span>
                      <span className="hidden opacity-30 md:inline">|</span>
                      {verifyingId === w.id ? (
                        <span className="flex items-center gap-1 text-[9px] lowercase tracking-normal text-primary">
                          <Loader2 className="h-3 w-3 animate-spin" /> verifying...
                        </span>
                      ) : verifiedNames[w.id] ? (
                        <span
                          className={cn(
                            "rounded-full border px-2 py-0.5 text-[9px] font-bold leading-none",
                            verifiedNames[w.id] === "Not Found" || verifiedNames[w.id] === "Error"
                              ? "border-rose-500/20 bg-rose-500/10 text-rose-500"
                              : "border-emerald-500/20 bg-emerald-500/10 text-emerald-500",
                          )}
                        >
                          {verifiedNames[w.id] === "Not Found" || verifiedNames[w.id] === "Error"
                            ? `MoMo Name: ${verifiedNames[w.id]}`
                            : `Verified: ${verifiedNames[w.id]}`}
                        </span>
                      ) : (
                        <button
                          type="button"
                          onClick={() => verifyMomoAccount(w.id, w.momo_number, w.momo_network)}
                          className="text-[10px] font-bold lowercase tracking-normal text-primary transition-colors hover:text-primary/80 hover:underline"
                        >
                          verify momo name
                        </button>
                      )}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border/30 pt-4 lg:w-auto lg:justify-end lg:border-0 lg:pt-0">
                    <span
                      className={cn(
                        "rounded-xl border px-3 py-1.5 text-[10px] font-bold uppercase tracking-widest",
                        statusStyle.className,
                      )}
                    >
                      {statusStyle.label}
                    </span>

                    <div className="flex flex-wrap items-center gap-2">
                      {canMarkPaid && (
                        <Button
                          type="button"
                          className="h-9 gap-1.5 rounded-xl bg-primary px-4 text-xs font-bold shadow-soft transition-all active:scale-95"
                          disabled={isRowBusy}
                          onClick={() => confirmWithdrawal(w.id)}
                        >
                          {isRowBusy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Send className="h-3.5 w-3.5" />}
                          Mark Paid
                        </Button>
                      )}

                      {canReject && (
                        <Button
                          type="button"
                          variant="outline"
                          className="h-9 gap-1.5 rounded-xl border-rose-500/30 px-3.5 text-xs font-bold text-rose-600 hover:bg-rose-500/10 hover:text-rose-600 dark:text-rose-400"
                          disabled={isRowBusy}
                          onClick={() => openSingleModal("reject", w)}
                        >
                          <Ban className="h-3.5 w-3.5" />
                          Reject
                        </Button>
                      )}

                      {canReverse && (
                        <Button
                          type="button"
                          variant="outline"
                          className="h-9 gap-1.5 rounded-xl border-purple-500/30 px-3.5 text-xs font-bold text-purple-600 hover:bg-purple-500/10 hover:text-purple-600 dark:text-purple-400"
                          disabled={isRowBusy}
                          onClick={() => openSingleModal("reverse", w)}
                        >
                          <RotateCcw className="h-3.5 w-3.5" />
                          Reverse
                        </Button>
                      )}

                    </div>
                  </div>
                </div>
              </div>
            );
          })}
        </div>

        {filteredRows.length === 0 && (
          <div className="flex flex-col items-center justify-center py-16 text-center">
            <div className="mb-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-secondary/50">
              <Wallet className="h-6 w-6 text-muted-foreground/30" />
            </div>
            <p className="text-sm font-bold text-muted-foreground">
              {allRows.length === 0 ? "No withdrawal requests yet." : "No withdrawals match your filter."}
            </p>
          </div>
        )}
      </div>

      {/* Reject / Reverse / Bulk Reverse confirmation dialog */}
      <Dialog open={modal !== null} onOpenChange={(open) => !open && setModal(null)}>
        <DialogContent className="sm:max-w-md rounded-2xl">
          <DialogHeader>
            <DialogTitle>
              {modal?.mode === "bulk_reverse"
                ? `Reverse All ${unpaidActive.length} Pending Withdrawals?`
                : modal?.action === "reject"
                  ? "Reject Withdrawal Request"
                  : "Reverse Withdrawal"}
            </DialogTitle>
            <DialogDescription>
              {modal?.mode === "bulk_reverse" ? (
                <>
                  This will reverse all <strong>{unpaidActive.length}</strong> pending/approved withdrawals totaling{" "}
                  <strong>{formatGHS(unpaidTotal)}</strong>, restore every agent&apos;s wallet balance, and notify each
                  affected agent.
                </>
              ) : modal?.mode === "single" ? (
                <>
                  {modal.action === "reject"
                    ? "Rejecting returns the locked funds to the agent's wallet immediately."
                    : "Reversing restores the withdrawal amount back into the agent's wallet."}
                  <span className="mt-2 block font-semibold text-foreground">
                    {modal.withdrawal.profile?.full_name || "Agent"} · {formatGHS(modal.withdrawal.amount)} (
                    {modal.withdrawal.momo_network} {modal.withdrawal.momo_number})
                  </span>
                </>
              ) : null}
            </DialogDescription>
          </DialogHeader>

          {modal?.mode === "single" && modal.withdrawal.status === "paid" && (
            <div className="flex items-start gap-2.5 rounded-xl border border-rose-500/35 bg-rose-500/10 p-3 text-xs text-rose-600 dark:text-rose-400">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <p>
                <strong>Warning:</strong> This withdrawal is already marked <strong>Paid</strong>. Reversing it will
                re-credit <strong>{formatGHS(modal.withdrawal.amount)}</strong> back into the agent&apos;s wallet. Only
                continue if the MoMo transfer failed or was not sent.
              </p>
            </div>
          )}

          <div className="space-y-2">
            <label className="text-xs font-semibold text-foreground">
              Reason / Note shown to agent {modal?.mode === "single" ? "(optional)" : ""}
            </label>
            <Textarea
              value={reasonNote}
              onChange={(e) => setReasonNote(e.target.value)}
              placeholder={
                modal?.mode === "single" && modal.action === "reject"
                  ? "e.g. Incorrect MoMo number or wallet balance under audit"
                  : "e.g. Reversed back to wallet pending balance reconciliation"
              }
              rows={3}
              className="rounded-xl"
            />
          </div>

          <DialogFooter className="gap-2 sm:gap-0">
            <Button type="button" variant="outline" className="rounded-xl" onClick={() => setModal(null)}>
              Cancel
            </Button>
            <Button
              type="button"
              variant={modal?.mode === "bulk_reverse" || modal?.action === "reject" ? "destructive" : "default"}
              className="rounded-xl font-bold"
              disabled={bulkBusy || (modal?.mode === "single" && busyId === modal.withdrawal.id)}
              onClick={submitModalAction}
            >
              {bulkBusy || (modal?.mode === "single" && busyId === modal.withdrawal.id) ? (
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              ) : null}
              {modal?.mode === "bulk_reverse"
                ? "Confirm Reverse All"
                : modal?.action === "reject"
                  ? "Confirm Reject"
                  : "Confirm Reverse"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
