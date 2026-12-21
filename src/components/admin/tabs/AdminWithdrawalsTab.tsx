import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  Ban,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Loader2,
  RotateCcw,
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
import { assessWithdrawalSafety, type AgentCommissionAuditRow, type CommissionAuditReport } from "@/lib/commissionAudit";
import { canPerformWithdrawalAction, type WithdrawalStatus } from "@/lib/withdrawalRules";
import {
  AdminBadge,
  AdminEmptyState,
  AdminListSkeleton,
  AdminPanel,
  AdminSearchInput,
  AdminSegmentedControl,
  AdminStatGrid,
  AdminStatTile,
  AdminStatusBadge,
  type AdminTone,
} from "@/components/admin/ui/AdminUi";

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

type WithdrawalStatusFilter = "all" | WithdrawalStatus;

type ActionModalState =
  | { mode: "single"; action: "reject" | "reverse"; withdrawal: WithdrawalRow }
  | { mode: "bulk_reverse" }
  | null;

const SAFETY_LEVEL_TONES: Record<string, AdminTone> = {
  safe: "success",
  high_risk: "danger",
};

function momoNetworkTone(momoNetwork: string): AdminTone {
  const upperNetwork = momoNetwork.toUpperCase();
  if (upperNetwork.includes("MTN") || upperNetwork.includes("YELLO")) return "warning";
  if (upperNetwork.includes("TELECEL") || upperNetwork.includes("VODAFONE")) return "danger";
  if (upperNetwork.includes("AT") || upperNetwork.includes("AIRTEL")) return "info";
  return "neutral";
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
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const [busyWithdrawalId, setBusyWithdrawalId] = useState<string | null>(null);
  const [bulkBusy, setBulkBusy] = useState(false);
  const [verifyingWithdrawalId, setVerifyingWithdrawalId] = useState<string | null>(null);
  const [verifiedMomoNames, setVerifiedMomoNames] = useState<Record<string, string>>({});
  const [copiedWithdrawalId, setCopiedWithdrawalId] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState<WithdrawalStatusFilter>("all");
  const [search, setSearch] = useState("");
  const [modal, setModal] = useState<ActionModalState>(null);
  const [reasonNote, setReasonNote] = useState("");

  const copyToClipboard = (withdrawalId: string, textToCopy: string) => {
    navigator.clipboard.writeText(textToCopy);
    setCopiedWithdrawalId(withdrawalId);
    toast({ title: "Copied to Clipboard", description: textToCopy });
    setTimeout(() => setCopiedWithdrawalId(null), 2000);
  };

  const verifyMomoAccount = async (withdrawalId: string, momoNumber: string, momoNetwork: string) => {
    setVerifyingWithdrawalId(withdrawalId);
    let localNumber = momoNumber.replace(/\D/g, "");
    if (localNumber.startsWith("233")) localNumber = "0" + localNumber.substring(3);
    try {
      const { data: resolveResult } = await supabase.functions.invoke("paystack-resolve", {
        body: { momo_number: localNumber, momo_network: momoNetwork },
      });
      if (resolveResult?.ok && resolveResult?.account_name) {
        setVerifiedMomoNames((previousNames) => ({ ...previousNames, [withdrawalId]: resolveResult.account_name }));
        toast({ title: "Account Verified Successfully", description: `Registered Name: ${resolveResult.account_name}` });
      } else {
        setVerifiedMomoNames((previousNames) => ({ ...previousNames, [withdrawalId]: "Not Found" }));
        toast({ title: "Verification Failed", description: resolveResult?.error || "Could not resolve name", variant: "destructive" });
      }
    } catch (verificationError: any) {
      setVerifiedMomoNames((previousNames) => ({ ...previousNames, [withdrawalId]: "Error" }));
      toast({ title: "Verification Error", description: verificationError.message, variant: "destructive" });
    } finally {
      setVerifyingWithdrawalId(null);
    }
  };

  const { data: withdrawalRequests, isLoading, isError, error: loadError, refetch } = useQuery<WithdrawalRow[]>({
    queryKey: ["admin-withdrawals"],
    queryFn: async () => {
      const { data: withdrawals, error: withdrawalsError } = await supabase
        .from("withdrawals")
        .select("id, user_id, amount, momo_name, momo_number, momo_network, status, admin_note, processed_at, created_at")
        .order("created_at", { ascending: false })
        .limit(200);

      if (withdrawalsError) {
        throw new Error(withdrawalsError.message || "Failed to load withdrawal requests");
      }

      const requesterIds = [...new Set((withdrawals ?? []).map((withdrawal: any) => withdrawal.user_id).filter(Boolean))] as string[];
      let requesterProfiles: Profile[] = [];
      if (requesterIds.length) {
        const { data: profileRows } = await supabase
          .from("profiles")
          .select("id, full_name, username, email, phone")
          .in("id", requesterIds);
        requesterProfiles = (profileRows ?? []) as Profile[];
      }
      const profileById = new Map(requesterProfiles.map((requesterProfile) => [requesterProfile.id, requesterProfile]));

      const [walletBalances, auditResponse] = await Promise.all([
        Promise.all(
          requesterIds.map(async (requesterId) => {
            try {
              const { data: walletBalance } = await supabase.rpc("get_wallet_balance", { _user_id: requesterId });
              return [requesterId, Number(walletBalance ?? 0)] as const;
            } catch {
              return [requesterId, 0] as const;
            }
          }),
        ),
        (async () => {
          try {
            const res = await (supabase.rpc as any)("admin_get_commission_audit");
            return res?.error ? { data: null } : res;
          } catch {
            return { data: null };
          }
        })(),
      ]);
      const walletBalanceById = new Map(walletBalances);
      const auditReport = (auditResponse?.data as CommissionAuditReport | null) ?? null;
      const auditRowByUserId = new Map<string, AgentCommissionAuditRow>(
        (auditReport?.agents ?? []).map((auditRow) => [auditRow.user_id, auditRow]),
      );

      return (withdrawals ?? []).map((withdrawal: any) => ({
        ...withdrawal,
        amount: Number(withdrawal.amount ?? 0),
        admin_note: withdrawal.admin_note ?? null,
        processed_at: withdrawal.processed_at ?? null,
        profile: profileById.get(withdrawal.user_id) ?? null,
        balance: walletBalanceById.get(withdrawal.user_id) ?? 0,
        audit: auditRowByUserId.get(withdrawal.user_id) ?? null,
      }));
    },
  });

  const invalidateAll = () => {
    queryClient.invalidateQueries({ queryKey: ["admin-withdrawals"] });
    queryClient.invalidateQueries({ queryKey: ["admin-commission-audit"] });
    queryClient.invalidateQueries({ queryKey: ["admin-attention-counts"] });
  };

  const confirmWithdrawal = async (withdrawalId: string) => {
    if (!confirm("Mark this withdrawal as paid? Confirm you have already transferred the MoMo funds.")) return;
    setBusyWithdrawalId(withdrawalId);
    const { data: resData, error } = await supabase.functions.invoke("process-withdrawal", {
      body: { withdrawal_id: withdrawalId, action: "mark_paid" },
    });
    setBusyWithdrawalId(null);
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
    setBusyWithdrawalId(withdrawal.id);
    const { data: resData, error } = await supabase.functions.invoke("process-withdrawal", {
      body: {
        withdrawal_id: withdrawal.id,
        action,
        note: cleanNote || undefined,
      },
    });
    setBusyWithdrawalId(null);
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

  if (isLoading) return <AdminListSkeleton rowCount={4} />;

  if (isError) {
    return (
      <AdminPanel title="Withdrawal requests">
        <AdminEmptyState
          icon={AlertTriangle}
          title="Could not load withdrawal requests"
          description={loadError instanceof Error ? loadError.message : "An unexpected error occurred."}
          action={
            <Button type="button" size="sm" variant="outline" onClick={() => refetch()}>
              Try again
            </Button>
          }
        />
      </AdminPanel>
    );
  }

  const allRequests = withdrawalRequests ?? [];
  const unpaidRequests = allRequests.filter((w) => w.status === "pending" || w.status === "approved");
  const pendingRequests = allRequests.filter((w) => w.status === "pending");
  const approvedRequests = allRequests.filter((w) => w.status === "approved");
  const paidRequests = allRequests.filter((w) => w.status === "paid");
  const rejectedRequests = allRequests.filter((w) => w.status === "rejected");
  const reversedRequests = allRequests.filter((w) => w.status === "reversed");

  const unpaidTotal = unpaidRequests.reduce((runningTotal, w) => runningTotal + Number(w.amount ?? 0), 0);
  const paidTotal = paidRequests.reduce((runningTotal, w) => runningTotal + Number(w.amount ?? 0), 0);
  const riskyPendingCount = unpaidRequests.filter(
    (w) => assessWithdrawalSafety(Number(w.amount || 0), w.audit).level === "high_risk",
  ).length;

  const q = search.trim().toLowerCase();
  const visibleRequests = allRequests.filter((w) => {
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
    <div className="space-y-4 md:space-y-5">
      <AdminStatGrid>
        <AdminStatTile
          label="Awaiting payout"
          value={unpaidRequests.length.toLocaleString()}
          icon={Clock}
          tone={unpaidRequests.length > 0 ? "warning" : "neutral"}
        />
        <AdminStatTile label="Pending amount" value={formatGHS(unpaidTotal)} icon={Wallet} tone="primary" />
        <AdminStatTile
          label="High-risk requests"
          value={riskyPendingCount.toLocaleString()}
          icon={ShieldAlert}
          tone={riskyPendingCount > 0 ? "danger" : "neutral"}
          hint="Flagged by the commission audit"
        />
        <AdminStatTile label="Paid out (last 200)" value={formatGHS(paidTotal)} icon={CheckCircle2} tone="success" />
      </AdminStatGrid>

      <AdminPanel
        divided
        title="Withdrawal requests"
        description="Send the MoMo transfer before marking paid, or reject/reverse to return funds to agent wallets."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {unpaidRequests.length > 0 && (
              <Button
                type="button"
                size="sm"
                variant="destructive"
                className="h-9 gap-1.5"
                disabled={bulkBusy}
                onClick={openBulkReverseModal}
              >
                {bulkBusy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RotateCcw className="h-3.5 w-3.5" />}
                Reverse All Pending ({unpaidRequests.length})
              </Button>
            )}
            <AdminSearchInput
              value={search}
              onChange={setSearch}
              placeholder="Search agent, MoMo…"
              className="sm:w-56"
            />
            <AdminSegmentedControl
              ariaLabel="Filter by status"
              value={statusFilter}
              onChange={setStatusFilter}
              options={[
                { value: "all", label: "All", count: allRequests.length },
                { value: "pending", label: "Pending", count: pendingRequests.length },
                ...(approvedRequests.length > 0 ? [{ value: "approved" as const, label: "Approved", count: approvedRequests.length }] : []),
                { value: "paid", label: "Paid", count: paidRequests.length },
                { value: "rejected", label: "Rejected", count: rejectedRequests.length },
                { value: "reversed", label: "Reversed", count: reversedRequests.length },
              ]}
            />
          </div>
        }
      >
        {visibleRequests.length === 0 ? (
          <AdminEmptyState
            icon={Wallet}
            title={statusFilter === "pending" ? "No payouts waiting" : "No withdrawal requests"}
            description={
              search
                ? "Try clearing your search query or switching status filters."
                : statusFilter === "pending"
                  ? "New agent requests will appear here."
                  : undefined
            }
          />
        ) : (
          <ul className="divide-y divide-border">
            {visibleRequests.map((withdrawal) => {
              const payoutSafety = assessWithdrawalSafety(Number(withdrawal.amount || 0), withdrawal.audit);
              const SafetyIcon =
                payoutSafety.level === "safe"
                  ? ShieldCheck
                  : payoutSafety.level === "high_risk"
                    ? ShieldAlert
                    : AlertTriangle;
              const verifiedMomoName = verifiedMomoNames[withdrawal.id];
              const momoLookupFailed = verifiedMomoName === "Not Found" || verifiedMomoName === "Error";
              const canMarkPaid = canPerformWithdrawalAction(withdrawal.status, "mark_paid");
              const canReject = canPerformWithdrawalAction(withdrawal.status, "reject");
              const canReverse = canPerformWithdrawalAction(withdrawal.status, "reverse");
              const isRowBusy = busyWithdrawalId === withdrawal.id;

              return (
                <li
                  key={withdrawal.id}
                  className="grid gap-4 px-5 py-4 transition-colors hover:bg-accent/40 lg:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)_auto] lg:items-center"
                >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="truncate text-sm font-semibold text-foreground">
                        {withdrawal.profile?.full_name || withdrawal.profile?.email || "Unknown agent"}
                      </p>
                      {withdrawal.status === "reversed" ? (
                        <AdminBadge className="bg-purple-500/10 text-purple-600 dark:text-purple-400">
                          Reversed
                        </AdminBadge>
                      ) : (
                        <AdminStatusBadge status={withdrawal.status} />
                      )}
                    </div>
                    <p className="mt-1 text-xs text-muted-foreground">
                      Wallet balance <span className="font-semibold text-foreground">{formatGHS(withdrawal.balance)}</span>
                      {" · "}requested {timeAgo(withdrawal.created_at)}
                      {withdrawal.processed_at && <>{" · "}updated {timeAgo(withdrawal.processed_at)}</>}
                    </p>
                    <AdminBadge tone={SAFETY_LEVEL_TONES[payoutSafety.level] ?? "warning"} className="mt-2 whitespace-normal">
                      <SafetyIcon className="h-3 w-3 shrink-0" />
                      {payoutSafety.reason}
                    </AdminBadge>
                    {withdrawal.admin_note && (
                      <p className="mt-2 rounded-lg border border-border bg-secondary/40 px-2.5 py-1.5 text-xs text-muted-foreground">
                        <span className="font-semibold text-foreground">Note: </span>
                        {withdrawal.admin_note}
                      </p>
                    )}
                  </div>

                  <div className="min-w-0 space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <AdminBadge tone={momoNetworkTone(String(withdrawal.momo_network || ""))} className="uppercase">
                        {withdrawal.momo_network}
                      </AdminBadge>
                      <button
                        type="button"
                        onClick={() => copyToClipboard(withdrawal.id, withdrawal.momo_number)}
                        className="inline-flex items-center gap-1.5 rounded-md px-1.5 py-0.5 font-mono text-xs text-foreground transition-colors hover:bg-secondary"
                        title="Copy MoMo number"
                      >
                        {withdrawal.momo_number}
                        {copiedWithdrawalId === withdrawal.id ? (
                          <Check className="h-3 w-3 text-emerald-500" />
                        ) : (
                          <Copy className="h-3 w-3 text-muted-foreground" />
                        )}
                      </button>
                    </div>
                    <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                      <span className="truncate">{withdrawal.momo_name}</span>
                      {verifyingWithdrawalId === withdrawal.id ? (
                        <span className="flex items-center gap-1 text-primary">
                          <Loader2 className="h-3 w-3 animate-spin" /> Verifying…
                        </span>
                      ) : verifiedMomoName ? (
                        <AdminBadge tone={momoLookupFailed ? "danger" : "success"}>
                          {momoLookupFailed ? `MoMo name: ${verifiedMomoName}` : `Verified: ${verifiedMomoName}`}
                        </AdminBadge>
                      ) : (
                        <button
                          type="button"
                          onClick={() => verifyMomoAccount(withdrawal.id, withdrawal.momo_number, withdrawal.momo_network)}
                          className="font-medium text-primary hover:underline"
                        >
                          Verify MoMo name
                        </button>
                      )}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border pt-3 lg:justify-end lg:border-0 lg:pt-0">
                    <p className="font-display text-lg font-bold tabular-nums text-foreground">
                      {formatGHS(withdrawal.amount)}
                    </p>
                    <div className="flex flex-wrap items-center gap-1.5">
                      {canMarkPaid && (
                        <Button
                          type="button"
                          size="sm"
                          className="gap-1.5"
                          disabled={isRowBusy}
                          onClick={() => confirmWithdrawal(withdrawal.id)}
                        >
                          {isRowBusy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Send className="h-3.5 w-3.5" />}
                          Mark paid
                        </Button>
                      )}
                      {canReject && (
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          className="gap-1.5 border-rose-500/30 text-rose-600 hover:bg-rose-500/10 hover:text-rose-600 dark:text-rose-400"
                          disabled={isRowBusy}
                          onClick={() => openSingleModal("reject", withdrawal)}
                        >
                          <Ban className="h-3.5 w-3.5" />
                          Reject
                        </Button>
                      )}
                      {canReverse && (
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          className="gap-1.5 border-purple-500/30 text-purple-600 hover:bg-purple-500/10 hover:text-purple-600 dark:text-purple-400"
                          disabled={isRowBusy}
                          onClick={() => openSingleModal("reverse", withdrawal)}
                        >
                          <RotateCcw className="h-3.5 w-3.5" />
                          Reverse
                        </Button>
                      )}
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </AdminPanel>

      {/* Reject / Reverse / Bulk Reverse confirmation dialog */}
      <Dialog open={modal !== null} onOpenChange={(open) => !open && setModal(null)}>
        <DialogContent className="sm:max-w-md rounded-xl">
          <DialogHeader>
            <DialogTitle>
              {modal?.mode === "bulk_reverse"
                ? `Reverse All ${unpaidRequests.length} Pending Withdrawals?`
                : modal?.action === "reject"
                  ? "Reject Withdrawal Request"
                  : "Reverse Withdrawal"}
            </DialogTitle>
            <DialogDescription>
              {modal?.mode === "bulk_reverse" ? (
                <>
                  This will reverse all <strong>{unpaidRequests.length}</strong> pending/approved withdrawals totaling{" "}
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
            <div className="flex items-start gap-2.5 rounded-lg border border-rose-500/35 bg-rose-500/10 p-3 text-xs text-rose-600 dark:text-rose-400">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <p>
                <strong>Warning:</strong> This withdrawal is already marked <strong>Paid</strong>. Reversing it will
                re-credit <strong>{formatGHS(modal.withdrawal.amount)}</strong> back into the agent&apos;s wallet. Only
                continue if the MoMo transfer failed or was not sent.
              </p>
            </div>
          )}

          <div className="space-y-2">
            <label className="text-xs font-medium text-foreground">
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
              className="rounded-lg"
            />
          </div>

          <DialogFooter className="gap-2 sm:gap-0">
            <Button type="button" variant="outline" onClick={() => setModal(null)}>
              Cancel
            </Button>
            <Button
              type="button"
              variant={modal?.mode === "bulk_reverse" || modal?.action === "reject" ? "destructive" : "default"}
              disabled={bulkBusy || (modal?.mode === "single" && busyWithdrawalId === modal.withdrawal.id)}
              onClick={submitModalAction}
            >
              {bulkBusy || (modal?.mode === "single" && busyWithdrawalId === modal.withdrawal.id) ? (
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
