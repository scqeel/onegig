import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowUpRight, CheckCircle2, Clock, Loader2, RotateCcw, TrendingUp, Wallet } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { WalletManager } from "@/components/agent/WalletManager";
import { StatusBadge } from "@/components/agent/tabs/AgentTransactionsTab";
import { supabase } from "@/integrations/supabase/client";
import { useToast } from "@/hooks/use-toast";
import { formatGHS, timeAgo } from "@/lib/format";
import { cn } from "@/lib/utils";

const MOMO_NETWORKS = ["MTN", "Telecel", "AirtelTigo"] as const;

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
    if (amt < 50) { 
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
    } catch (err: any) {
      toast({ title: "Withdrawal failed", description: err.message, variant: "destructive" });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-4 animate-in fade-in duration-300">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div className="relative overflow-hidden rounded-3xl border border-border/60 bg-card p-5 shadow-soft">
          <div className="flex items-center gap-2 text-[11px] font-bold uppercase tracking-widest text-muted-foreground">
            <Wallet className="h-3.5 w-3.5 text-primary" /> Available Balance
          </div>
          <p className={cn("mt-2.5 text-3xl font-bold tabular-nums", (walletData?.balance ?? 0) < 0 ? "text-rose-500" : "text-foreground")}>
            {isLoading ? "…" : formatGHS(walletData?.balance ?? 0)}
          </p>
          <p className="mt-1 text-xs text-muted-foreground">Ready to withdraw</p>
        </div>

        <div className="relative overflow-hidden rounded-3xl border border-sky-500/25 bg-card p-5 shadow-soft">
          <div className="flex items-center gap-2 text-[11px] font-bold uppercase tracking-widest text-sky-600 dark:text-sky-400">
            <Clock className="h-3.5 w-3.5" /> Pending Profit
          </div>
          <p className="mt-2.5 text-3xl font-bold tabular-nums text-foreground">
            {isLoading ? "…" : formatGHS(walletData?.pendingProfit ?? 0)}
          </p>
          <p className="mt-1 text-xs text-muted-foreground">
            {walletData?.pendingOrdersCount
              ? `${walletData.pendingOrdersCount} processing · unlocks on delivery`
              : "Unlocks automatically on delivery"}
          </p>
        </div>

        <div className="relative overflow-hidden rounded-3xl border border-emerald-500/25 bg-card p-5 shadow-soft">
          <div className="flex items-center gap-2 text-[11px] font-bold uppercase tracking-widest text-emerald-600 dark:text-emerald-400">
            <TrendingUp className="h-3.5 w-3.5" /> Confirmed Profit
          </div>
          <p className="mt-2.5 text-3xl font-bold tabular-nums text-foreground">
            {isLoading ? "…" : formatGHS(walletData?.confirmedEarnings ?? 0)}
          </p>
          <p className="mt-1 text-xs text-muted-foreground">Verified delivered earnings</p>
        </div>

        <div className="relative overflow-hidden rounded-3xl border border-border/60 bg-card p-5 shadow-soft">
          <div className="flex items-center gap-2 text-[11px] font-bold uppercase tracking-widest text-muted-foreground">
            <ArrowUpRight className="h-3.5 w-3.5 text-amber-500" /> Total Withdrawn
          </div>
          <p className="mt-2.5 text-3xl font-bold tabular-nums text-foreground">
            {isLoading ? "…" : formatGHS(walletData?.totalWithdrawn ?? 0)}
          </p>
          <p className="mt-1 text-xs text-muted-foreground">Paid &amp; pending cashouts</p>
        </div>
      </div>

      <WalletManager />

      <div className="overflow-hidden rounded-3xl border border-border/60 bg-card shadow-soft">
        <div className="border-b border-border/60 bg-secondary/30 px-5 py-4 md:px-6">
          <h2 className="text-base font-bold text-foreground">Request Withdrawal</h2>
          <p className="mt-0.5 text-xs text-muted-foreground">Minimum GHS 50 · Processed within 24 hours.</p>
        </div>
        <div className="p-5 md:p-6">
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <label className="text-xs font-semibold text-foreground">Amount (GHS)</label>
                {walletData?.balance != null && walletData.balance > 0 && (
                  <button
                    type="button"
                    onClick={() => setAmount(String(walletData.balance))}
                    className="text-[11px] font-bold text-primary hover:underline cursor-pointer"
                  >
                    Max ({formatGHS(walletData.balance)})
                  </button>
                )}
              </div>
              <Input type="number" min="50" className="h-11 rounded-xl" placeholder="e.g. 100" value={amount} onChange={(e) => setAmount(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-foreground">MoMo Network</label>
              <select
                aria-label="MoMo Network"
                value={momoNetwork}
                onChange={(e) => setMomoNetwork(e.target.value)}
                className="h-11 w-full rounded-xl border border-input bg-background px-3 text-sm text-foreground outline-none focus:ring-2 focus:ring-ring"
              >
                <option value="">Select network</option>
                {MOMO_NETWORKS.map((n) => <option key={n} value={n}>{n}</option>)}
              </select>
            </div>
            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-foreground">MoMo Number</label>
              <Input type="tel" inputMode="tel" className="h-11 rounded-xl" placeholder="024 000 0000" value={momoNumber} onChange={(e) => setMomoNumber(e.target.value)} />
            </div>
            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-foreground">Account Name</label>
              <Input className="h-11 rounded-xl" placeholder="Name on MoMo account" value={momoName} onChange={(e) => setMomoName(e.target.value)} />
            </div>
          </div>
          <Button type="button" className="mt-5 h-11 rounded-xl px-8 font-bold bg-primary text-primary-foreground shadow-float" disabled={busy} onClick={requestWithdrawal}>
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : "Request Withdrawal"}
          </Button>
        </div>
      </div>

      {(walletData?.earningRows?.length ?? 0) > 0 && (
        <div className="overflow-hidden rounded-3xl border border-border/60 bg-card shadow-soft">
          <div className="border-b border-border/60 bg-secondary/30 px-5 py-4 md:px-6">
            <h3 className="text-base font-bold text-foreground">Profit Ledger Breakdown</h3>
            <p className="mt-0.5 text-xs text-muted-foreground">
              Every verified order commission (credited once per delivered order).
            </p>
          </div>
          <div className="max-h-80 space-y-2 overflow-y-auto p-5 md:p-6">
            {(walletData?.earningRows ?? []).slice(0, 40).map((tx: any) => {
              const isReversed = tx.status === "reversed" || tx.status === "failed";
              const isOverride = /override|network|recruiter|sub-agent|downline/i.test(String(tx.description || ""));
              return (
                <div
                  key={tx.id}
                  className={cn(
                    "flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3.5 py-2.5 text-xs",
                    isReversed
                      ? "border-border/50 bg-secondary/20 opacity-65"
                      : "border-border/60 bg-background",
                  )}
                >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className={cn("font-bold", isReversed ? "line-through text-muted-foreground" : "text-foreground")}>
                        {tx.description || "Order profit"}
                      </span>
                      <span
                        className={cn(
                          "rounded-full px-2 py-0.5 text-[9px] font-bold uppercase",
                          isOverride
                            ? "bg-violet-500/15 text-violet-600 dark:text-violet-300"
                            : "bg-emerald-500/15 text-emerald-600 dark:text-emerald-300",
                        )}
                      >
                        {isOverride ? "Override" : "Direct"}
                      </span>
                    </div>
                    <p className="mt-0.5 text-[11px] text-muted-foreground">{timeAgo(tx.created_at)}</p>
                  </div>
                  <div className="flex items-center gap-2.5">
                    <span
                      className={cn(
                        "inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold uppercase",
                        isReversed
                          ? "bg-rose-500/15 text-rose-500"
                          : "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400",
                      )}
                    >
                      {isReversed ? <RotateCcw className="h-2.5 w-2.5" /> : <CheckCircle2 className="h-2.5 w-2.5" />}
                      {isReversed ? "Reversed" : "Confirmed"}
                    </span>
                    <span
                      className={cn(
                        "font-mono text-sm font-extrabold tabular-nums",
                        isReversed ? "line-through text-muted-foreground" : "text-emerald-600 dark:text-emerald-400",
                      )}
                    >
                      +{formatGHS(Math.abs(Number(tx.amount || 0)))}
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {(walletData?.withdrawals?.length ?? 0) > 0 && (
        <div className="overflow-hidden rounded-3xl border border-border/60 bg-card shadow-soft">
          <div className="border-b border-border/60 bg-secondary/30 px-5 py-4 md:px-6">
            <h3 className="text-base font-bold text-foreground">Withdrawal History</h3>
          </div>
          <div className="space-y-2 p-5 md:p-6">
            {(walletData?.withdrawals as any[]).map((w) => {
              const isReturned = w.status === "reversed" || w.status === "rejected";
              return (
                <div
                  key={w.id}
                  className={cn(
                    "flex flex-col gap-2 rounded-xl border p-4 transition-colors",
                    isReturned
                      ? "border-purple-500/25 bg-purple-500/[0.04]"
                      : "border-border/60 bg-secondary/20 hover:bg-secondary/40",
                  )}
                >
                  <div className="flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <p className="font-bold text-foreground">{formatGHS(w.amount)}</p>
                      <p className="text-xs text-muted-foreground">
                        {w.momo_network} · {w.momo_number} · {w.momo_name}
                      </p>
                    </div>
                    <div className="shrink-0 text-right">
                      <StatusBadge status={w.status} />
                      <p className="mt-1.5 text-xs text-muted-foreground">{timeAgo(w.created_at)}</p>
                    </div>
                  </div>
                  {(isReturned || w.admin_note) && (
                    <div className="rounded-lg border border-border/50 bg-background/70 px-3 py-2 text-xs text-muted-foreground">
                      <span className="font-semibold text-foreground">
                        {isReturned ? "Returned to wallet" : "Admin note"}
                        {w.admin_note ? ": " : ""}
                      </span>
                      {w.admin_note
                        ? w.admin_note
                        : "The locked funds have been restored to your available wallet balance."}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
