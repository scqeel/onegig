import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowUpRight, Banknote, Clock, Loader2, RotateCcw, TrendingUp, Wallet } from "lucide-react";
import { Button } from "@/components/ui/button";
import { WalletManager } from "@/components/agent/WalletManager";
import {
  AdminBadge,
  AdminEmptyState,
  AdminFieldLabel,
  AdminPanel,
  AdminStatTile,
  AdminStatusBadge,
  adminInputClassName,
} from "@/components/admin/ui/AdminUi";
import { supabase } from "@/integrations/supabase/client";
import { useToast } from "@/hooks/use-toast";
import { formatGHS, timeAgo } from "@/lib/format";
import { cn } from "@/lib/utils";

const MOMO_NETWORKS = ["MTN", "Telecel", "AirtelTigo"] as const;
const MINIMUM_WITHDRAWAL_GHS = 50;
const LEDGER_ROW_LIMIT = 40;
const OVERRIDE_DESCRIPTION_PATTERN = /override|network|recruiter|sub-agent|downline/i;

export function AgentWalletTab({ userId }: { userId: string }) {
  const { toast } = useToast();
  const qc = useQueryClient();
  const [amount, setAmount] = useState("");
  const [momoNumber, setMomoNumber] = useState("");
  const [momoName, setMomoName] = useState("");
  const [momoNetwork, setMomoNetwork] = useState("");
  const [busy, setBusy] = useState(false);

  const { data: walletData, isLoading } = useQuery({
    queryKey: ["agent-wallet", userId],
    queryFn: async () => {
      const [balRes, earningsRes, withdrawalsRes, agentRes] = await Promise.all([
        supabase.rpc("get_wallet_balance", { _user_id: userId }),
        supabase
          .from("wallet_transactions")
          .select("id, amount, status, description, related_order_id, created_at")
          .eq("user_id", userId)
          .eq("type", "earning")
          .order("created_at", { ascending: false })
          .limit(200),
        supabase
          .from("withdrawals")
          .select("id, amount, momo_number, momo_name, momo_network, status, admin_note, created_at")
          .eq("user_id", userId)
          .order("created_at", { ascending: false })
          .limit(500),
        supabase.from("agent_profiles").select("id").eq("user_id", userId).maybeSingle(),
      ]);

      let pendingProfit = 0;
      let pendingOrdersCount = 0;
      if (agentRes.data?.id) {
        const { data: procOrders } = await supabase
          .from("orders")
          .select("agent_profit")
          .eq("agent_id", agentRes.data.id)
          .eq("payment_status", "paid")
          .eq("status", "processing");
        pendingOrdersCount = (procOrders ?? []).length;
        pendingProfit = (procOrders ?? []).reduce((s: number, o: any) => s + Number(o.agent_profit ?? 0), 0);
      }

      const balance = Number(balRes.data ?? 0);
      const earningRows = (earningsRes.data ?? []) as any[];
      const confirmedEarnings = earningRows
        .filter((r) => r.status === "completed")
        .reduce((s, r) => s + Math.abs(Number(r.amount || 0)), 0);
      const withdrawals = (withdrawalsRes.data ?? []) as any[];
      const totalWithdrawn = withdrawals
        .filter((w) => w.status === "paid" || w.status === "pending" || w.status === "approved")
        .reduce((s, w) => s + Math.abs(Number(w.amount || 0)), 0);

      return {
        balance,
        confirmedEarnings,
        pendingProfit,
        pendingOrdersCount,
        totalWithdrawn,
        earningRows,
        withdrawals,
      };
    },
  });

  const requestWithdrawal = async () => {
    const amt = Number(amount);
    const available = Number(walletData?.balance ?? 0);
    
    if (!amt || isNaN(amt) || amt <= 0) { 
      toast({ title: "Enter a valid amount", variant: "destructive" }); 
      return; 
    }
    if (amt < MINIMUM_WITHDRAWAL_GHS) { 
      toast({ title: "Minimum withdrawal is GH₵ 50.00", description: "You need at least GH₵ 50.00 to request a payout.", variant: "destructive" }); 
      return; 
    }
    if (amt > available) { 
      toast({ 
        title: "Insufficient Balance", 
        description: `You requested GH₵ ${amt.toFixed(2)}, but your available balance is ${formatGHS(available)}.`, 
        variant: "destructive" 
      }); 
      return; 
    }
    if (!momoNumber || !momoName || !momoNetwork) { 
      toast({ title: "Fill in all MoMo details", description: "Please provide your MoMo network, number, and registered name.", variant: "destructive" }); 
      return; 
    }

    setBusy(true);
    try {
      const { data, error } = await supabase.functions.invoke("request-withdrawal", { 
        body: { amount: amt, momo_number: momoNumber, momo_name: momoName, momo_network: momoNetwork } 
      });

      if (error || !data?.ok) {
        let errorMsg = data?.error;
        if (!errorMsg && error) {
          try {
            const errorBody = await (error as any)?.context?.json?.();
            errorMsg = errorBody?.error || error.message;
          } catch {
            errorMsg = error.message;
          }
        }
        toast({ title: "Withdrawal failed", description: errorMsg || "Could not process withdrawal request.", variant: "destructive" }); 
        return; 
      }

      toast({ title: "Withdrawal requested! 🎉", description: `GH₵ ${amt.toFixed(2)} will be sent to ${momoNetwork} ${momoNumber} within 24 hours.` });
      setAmount(""); setMomoNumber(""); setMomoName(""); setMomoNetwork("");
      qc.invalidateQueries({ queryKey: ["agent-wallet"] });
      qc.invalidateQueries({ queryKey: ["agent-wallet-balance"] });
    } catch (err: any) {
      toast({ title: "Withdrawal failed", description: err.message, variant: "destructive" });
    } finally {
      setBusy(false);
    }
  };

  const availableBalance = Number(walletData?.balance ?? 0);

  return (
    <div className="space-y-4 md:space-y-5">
      <div className="grid grid-cols-2 gap-3 md:gap-4 xl:grid-cols-4">
        <AdminStatTile
          label="Available balance"
          value={isLoading ? "…" : formatGHS(availableBalance)}
          icon={Wallet}
          tone={availableBalance < 0 ? "danger" : "primary"}
          hint="Ready to withdraw"
        />
        <AdminStatTile
          label="Pending profit"
          value={isLoading ? "…" : formatGHS(walletData?.pendingProfit ?? 0)}
          icon={Clock}
          tone="info"
          hint={
            walletData?.pendingOrdersCount
              ? `${walletData.pendingOrdersCount} processing · unlocks on delivery`
              : "Unlocks automatically on delivery"
          }
        />
        <AdminStatTile
          label="Confirmed profit"
          value={isLoading ? "…" : formatGHS(walletData?.confirmedEarnings ?? 0)}
          icon={TrendingUp}
          tone="success"
          hint="Earned on delivered orders"
        />
        <AdminStatTile
          label="Total withdrawn"
          value={isLoading ? "…" : formatGHS(walletData?.totalWithdrawn ?? 0)}
          icon={ArrowUpRight}
          hint="Paid and pending cashouts"
        />
      </div>

      <div className="grid gap-4 md:gap-5 xl:grid-cols-2">
        <AdminPanel divided title="Cash out to MoMo" description={`Minimum ${formatGHS(MINIMUM_WITHDRAWAL_GHS)} · paid within 24 hours`} icon={Banknote}>
          <div className="grid gap-4 p-5 sm:grid-cols-2">
            <div>
              <div className="mb-1.5 flex items-center justify-between">
                <AdminFieldLabel htmlFor="withdrawal-amount">Amount (GHS)</AdminFieldLabel>
                {availableBalance > 0 && (
                  <button
                    type="button"
                    onClick={() => setAmount(String(availableBalance))}
                    className="mb-1.5 text-xs font-semibold text-primary hover:underline"
                  >
                    Max {formatGHS(availableBalance)}
                  </button>
                )}
              </div>
              <input
                id="withdrawal-amount"
                type="number"
                min={MINIMUM_WITHDRAWAL_GHS}
                inputMode="decimal"
                placeholder="e.g. 100"
                value={amount}
                onChange={(changeEvent) => setAmount(changeEvent.target.value)}
                className={adminInputClassName}
              />
            </div>
            <div>
              <AdminFieldLabel htmlFor="withdrawal-network">MoMo network</AdminFieldLabel>
              <select
                id="withdrawal-network"
                value={momoNetwork}
                onChange={(changeEvent) => setMomoNetwork(changeEvent.target.value)}
                className={adminInputClassName}
              >
                <option value="">Select network</option>
                {MOMO_NETWORKS.map((momoNetworkName) => (
                  <option key={momoNetworkName} value={momoNetworkName}>
                    {momoNetworkName}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <AdminFieldLabel htmlFor="withdrawal-number">MoMo number</AdminFieldLabel>
              <input
                id="withdrawal-number"
                type="tel"
                inputMode="tel"
                placeholder="024 000 0000"
                value={momoNumber}
                onChange={(changeEvent) => setMomoNumber(changeEvent.target.value)}
                className={adminInputClassName}
              />
            </div>
            <div>
              <AdminFieldLabel htmlFor="withdrawal-name">Account name</AdminFieldLabel>
              <input
                id="withdrawal-name"
                placeholder="Name on the MoMo account"
                value={momoName}
                onChange={(changeEvent) => setMomoName(changeEvent.target.value)}
                className={adminInputClassName}
              />
            </div>
            <Button type="button" className="h-10 rounded-lg font-semibold sm:col-span-2" disabled={busy} onClick={requestWithdrawal}>
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : "Request withdrawal"}
            </Button>
          </div>
        </AdminPanel>

        <AdminPanel divided title="Withdrawal history" icon={ArrowUpRight}>
          {(walletData?.withdrawals?.length ?? 0) === 0 ? (
            <AdminEmptyState icon={Banknote} title="No withdrawals yet" description="Your cashouts will show here." />
          ) : (
            <ul className="max-h-[360px] divide-y divide-border overflow-y-auto">
              {(walletData?.withdrawals as any[]).map((withdrawal) => {
                const isReturned = withdrawal.status === "reversed" || withdrawal.status === "rejected";
                return (
                  <li key={withdrawal.id} className="space-y-2 px-5 py-3">
                    <div className="flex items-center justify-between gap-3">
                      <span className="min-w-0">
                        <span className="block font-semibold tabular-nums text-foreground">{formatGHS(withdrawal.amount)}</span>
                        <span className="block truncate text-xs text-muted-foreground">
                          {withdrawal.momo_network} · {withdrawal.momo_number} · {withdrawal.momo_name}
                        </span>
                      </span>
                      <span className="shrink-0 text-right">
                        {withdrawal.status === "reversed" ? (
                          <AdminBadge className="bg-purple-500/10 text-purple-600 dark:text-purple-400">
                            Reversed
                          </AdminBadge>
                        ) : (
                          <AdminStatusBadge status={withdrawal.status} />
                        )}
                        <span className="mt-1 block text-xs text-muted-foreground">{timeAgo(withdrawal.created_at)}</span>
                      </span>
                    </div>
                    {(isReturned || withdrawal.admin_note) && (
                      <div className="rounded-lg border border-border bg-secondary/40 px-3 py-1.5 text-xs text-muted-foreground">
                        <span className="font-semibold text-foreground">
                          {isReturned ? "Returned to wallet" : "Admin note"}
                          {withdrawal.admin_note ? ": " : ""}
                        </span>
                        {withdrawal.admin_note
                          ? withdrawal.admin_note
                          : "The locked funds have been restored to your available wallet balance."}
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </AdminPanel>
      </div>

      <WalletManager />

      {(walletData?.earningRows?.length ?? 0) > 0 && (
        <AdminPanel divided title="Profit ledger" description="One credit per delivered order. Overrides come from your sub-agents' sales." icon={TrendingUp}>
          <ul className="max-h-[420px] divide-y divide-border overflow-y-auto">
            {(walletData?.earningRows ?? []).slice(0, LEDGER_ROW_LIMIT).map((ledgerEntry: any) => {
              const isReversed = ledgerEntry.status === "reversed" || ledgerEntry.status === "failed";
              const isOverride = OVERRIDE_DESCRIPTION_PATTERN.test(String(ledgerEntry.description || ""));
              return (
                <li key={ledgerEntry.id} className={cn("flex items-center justify-between gap-3 px-5 py-3", isReversed && "opacity-60")}>
                  <span className="min-w-0">
                    <span className="flex flex-wrap items-center gap-1.5">
                      <span className={cn("text-sm font-medium", isReversed ? "text-muted-foreground line-through" : "text-foreground")}>
                        {ledgerEntry.description || "Order profit"}
                      </span>
                      <AdminBadge tone={isOverride ? "info" : "success"}>{isOverride ? "Override" : "Direct"}</AdminBadge>
                      {isReversed && (
                        <AdminBadge tone="danger">
                          <RotateCcw className="h-3 w-3" /> Reversed
                        </AdminBadge>
                      )}
                    </span>
                    <span className="mt-0.5 block text-xs text-muted-foreground">{timeAgo(ledgerEntry.created_at)}</span>
                  </span>
                  <span
                    className={cn(
                      "shrink-0 text-sm font-semibold tabular-nums",
                      isReversed ? "text-muted-foreground line-through" : "text-emerald-600 dark:text-emerald-400",
                    )}
                  >
                    +{formatGHS(Math.abs(Number(ledgerEntry.amount || 0)))}
                  </span>
                </li>
              );
            })}
          </ul>
        </AdminPanel>
      )}
    </div>
  );
}
