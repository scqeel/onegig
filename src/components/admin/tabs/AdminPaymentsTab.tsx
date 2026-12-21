import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, CheckCircle2, CreditCard, Loader2, ShieldCheck, Store, User, XCircle, Zap } from "lucide-react";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";
import { useToast } from "@/hooks/use-toast";
import { formatGHS, timeAgo } from "@/lib/format";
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
} from "@/components/admin/ui/AdminUi";

type PaymentStatusFilter = "all" | "paid" | "failed" | "initialized";

export function AdminPaymentsTab() {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const [busyPaymentId, setBusyPaymentId] = useState<string | null>(null);
  const [searchText, setSearchText] = useState("");
  const [statusFilter, setStatusFilter] = useState<PaymentStatusFilter>("all");

  const { data: gatewayPayments, isLoading } = useQuery({
    queryKey: ["admin-payments"],
    queryFn: async () => {
      const { data: paymentRows, error } = await supabase
        .from("payments")
        .select("id, reference, purpose, amount, currency, status, payload, created_at, user_id, order_id")
        .order("created_at", { ascending: false })
        .limit(200);

      if (error) throw error;

      const payerIds = [...new Set((paymentRows ?? []).map((paymentRow: any) => paymentRow.user_id).filter(Boolean))] as string[];
      let payerProfiles: any[] = [];

      if (payerIds.length > 0) {
        const { data: profileRows } = await supabase.from("profiles").select("id, full_name, email, phone, wallet_balance").in("id", payerIds);
        payerProfiles = profileRows ?? [];
      }
      const profileById = new Map(payerProfiles.map((payerProfile) => [payerProfile.id, payerProfile]));

      return (paymentRows ?? []).map((paymentRow: any) => ({
        ...paymentRow,
        customer: paymentRow.user_id ? profileById.get(paymentRow.user_id) : null,
      }));
    },
  });

  const refreshPaymentQueries = () => {
    queryClient.invalidateQueries({ queryKey: ["admin-payments"] });
    queryClient.invalidateQueries({ queryKey: ["admin-orders"] });
  };

  const verifyWithGateway = async (payment: any) => {
    setBusyPaymentId(payment.id);
    toast({ title: "Checking gateway...", description: `Verifying ${payment.reference} on Paystack/theTeller` });
    try {
      const isTheTellerReference = payment.reference?.startsWith("TT-") || payment.reference?.startsWith("TEL-");
      const verifyFunctionName = isTheTellerReference ? "theteller-verify" : "paystack-verify";

      const { data: verifyResult, error: verifyError } = await supabase.functions.invoke(verifyFunctionName, {
        body: { reference: payment.reference },
      });

      if (verifyError || !verifyResult?.ok) {
        throw new Error(verifyResult?.error || verifyError?.message || "Gateway verification reported status: " + (verifyResult?.status || "unpaid"));
      }

      toast({
        title: "Payment Confirmed & Fulfilled! 🎉",
        description: `Status: ${verifyResult.status || "success"}. Purpose: ${verifyResult.purpose || payment.purpose}`,
      });
      refreshPaymentQueries();
    } catch (verificationError: any) {
      toast({
        title: "Verification result",
        description: verificationError.message || "Payment is not marked as paid on gateway.",
        variant: "destructive",
      });
    } finally {
      setBusyPaymentId(null);
    }
  };

  const forceResolve = async (payment: any) => {
    if (!confirm("Are you sure you want to mark this payment as PAID and fulfill the associated order/deposit?")) return;
    setBusyPaymentId(payment.id);

    try {
      const { error: resolveError } = await supabase.functions.invoke("admin-resolve-payment", {
        body: { payment_id: payment.id },
      });

      if (resolveError) throw new Error(resolveError.message);

      if (payment.purpose === "order" && (payment.payload?.bundle_id || payment.payload?.type)) {
        const { error: fulfillError } = await supabase.functions.invoke("place-order", {
          body: {
            recipient_phone: payment.payload?.recipient_phone,
            bundle_id: payment.payload?.bundle_id,
            agent_slug: payment.payload?.agent_slug,
            manual_fulfill: true,
          },
        });
        if (fulfillError) {
          toast({ title: "Payment resolved, but auto-delivery note", description: fulfillError.message });
        }
      }

      toast({ title: "Payment successfully resolved!" });
      refreshPaymentQueries();
    } catch (resolveFailure: any) {
      toast({ title: "Failed to resolve payment", description: resolveFailure.message, variant: "destructive" });
    } finally {
      setBusyPaymentId(null);
    }
  };

  const manualFulfillOrder = async (payment: any) => {
    const recipientPhone = payment.payload?.recipient_phone || payment.customer?.phone;
    if (!recipientPhone) {
      toast({ title: "No recipient phone found", variant: "destructive" });
      return;
    }
    if (!confirm(`Mark data bundle as manually delivered to ${recipientPhone}?`)) return;

    setBusyPaymentId(payment.id);
    try {
      await supabase.from("payments").update({ status: "paid" }).eq("id", payment.id);

      if (payment.order_id) {
        await supabase.from("orders").update({ status: "delivered", notes: "Manually fulfilled by Admin" }).eq("id", payment.order_id);
      } else {
        // No linked order: fall back to the newest order sent to the same recipient.
        const { data: matchedOrder } = await supabase
          .from("orders")
          .select("id")
          .eq("recipient_phone", recipientPhone)
          .order("created_at", { ascending: false })
          .limit(1)
          .maybeSingle();

        if (matchedOrder?.id) {
          await supabase.from("orders").update({ status: "delivered", notes: "Manually fulfilled by Admin" }).eq("id", matchedOrder.id);
        }
      }

      toast({ title: "Marked as Manually Fulfilled! ✅" });
      refreshPaymentQueries();
    } catch (fulfillFailure: any) {
      toast({ title: "Failed to fulfill", description: fulfillFailure.message, variant: "destructive" });
    } finally {
      setBusyPaymentId(null);
    }
  };

  if (isLoading) return <AdminListSkeleton rowCount={6} />;

  const allPayments = gatewayPayments ?? [];
  const countByStatus = (statusName: string) => allPayments.filter((payment: any) => payment.status === statusName).length;
  const paidVolume = allPayments
    .filter((payment: any) => payment.status === "paid")
    .reduce((runningTotal, payment: any) => runningTotal + Number(payment.amount ?? 0), 0);

  const normalizedSearch = searchText.toLowerCase();
  const visiblePayments = allPayments.filter((payment: any) => {
    if (statusFilter !== "all" && payment.status !== statusFilter) return false;
    if (!normalizedSearch) return true;
    const searchableFields = [
      payment.customer?.full_name,
      payment.customer?.phone || payment.payload?.recipient_phone,
      payment.reference,
      payment.payload?.agent_slug,
      payment.payload?.error_message,
      payment.purpose,
      String(payment.amount || ""),
    ];
    return searchableFields.some((fieldValue) => String(fieldValue ?? "").toLowerCase().includes(normalizedSearch));
  });

  return (
    <div className="space-y-4 md:space-y-5">
      <AdminStatGrid>
        <AdminStatTile label="Paid volume (last 200)" value={formatGHS(paidVolume)} icon={CreditCard} tone="primary" />
        <AdminStatTile label="Paid" value={countByStatus("paid").toLocaleString()} icon={CheckCircle2} tone="success" />
        <AdminStatTile label="Initialized, not paid" value={countByStatus("initialized").toLocaleString()} icon={AlertTriangle} tone="warning" />
        <AdminStatTile label="Failed" value={countByStatus("failed").toLocaleString()} icon={XCircle} tone="danger" />
      </AdminStatGrid>

      <AdminPanel
        divided
        title="Gateway transactions"
        description="Verify a payment live with Paystack or theTeller, or resolve it by hand."
        actions={
          <>
            <AdminSegmentedControl
              ariaLabel="Filter by status"
              value={statusFilter}
              onChange={setStatusFilter}
              options={[
                { value: "all", label: "All", count: allPayments.length },
                { value: "paid", label: "Paid", count: countByStatus("paid") },
                { value: "failed", label: "Failed", count: countByStatus("failed") },
                { value: "initialized", label: "Initialized", count: countByStatus("initialized") },
              ]}
            />
            <AdminSearchInput value={searchText} onChange={setSearchText} placeholder="Reference, phone, agent…" />
          </>
        }
      >
        {visiblePayments.length === 0 ? (
          <AdminEmptyState icon={CreditCard} title="No transactions match these filters" />
        ) : (
          <ul className="divide-y divide-border">
            {visiblePayments.map((payment: any) => {
              const isGuestPayment = !payment.user_id;
              const recipientPhone = payment.payload?.recipient_phone || payment.customer?.phone;
              const agentSlug = payment.payload?.agent_slug;
              const isUnresolved = payment.status !== "paid";
              const isThisPaymentBusy = busyPaymentId === payment.id;

              return (
                <li key={payment.id} className="flex flex-col gap-3 px-5 py-4 transition-colors hover:bg-accent/40 lg:flex-row lg:items-center lg:justify-between">
                  <div className="min-w-0 space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-display text-base font-bold tabular-nums text-foreground">{formatGHS(payment.amount)}</span>
                      <AdminStatusBadge status={payment.status} />
                      <AdminBadge tone="primary" className="capitalize">{payment.purpose}</AdminBadge>
                      <AdminBadge tone={isGuestPayment ? "warning" : "info"}>
                        {isGuestPayment ? <Store className="h-3 w-3" /> : <User className="h-3 w-3" />}
                        {isGuestPayment ? "Guest storefront" : "Registered user"}
                      </AdminBadge>
                      {agentSlug && <AdminBadge>@{agentSlug}</AdminBadge>}
                    </div>
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
                      <span className="font-mono">{payment.reference}</span>
                      <span>{payment.customer?.full_name || "Guest"}</span>
                      <span>
                        To <span className="font-mono text-foreground">{recipientPhone || "N/A"}</span>
                      </span>
                      <span>{timeAgo(payment.created_at)}</span>
                    </div>
                    {payment.payload?.error_message && (
                      <p className="flex items-start gap-1.5 rounded-lg bg-rose-500/10 px-3 py-2 text-xs text-rose-600 dark:text-rose-400">
                        <AlertTriangle className="mt-px h-3.5 w-3.5 shrink-0" />
                        {payment.payload.error_message}
                      </p>
                    )}
                  </div>

                  <div className="flex shrink-0 flex-wrap gap-2">
                    <Button
                      variant="outline"
                      size="sm"
                      className="h-8 rounded-lg text-xs font-medium"
                      disabled={!!busyPaymentId}
                      onClick={() => verifyWithGateway(payment)}
                      title="Ask Paystack/theTeller whether the money arrived; fulfils automatically if it did"
                    >
                      {isThisPaymentBusy ? <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" /> : <ShieldCheck className="mr-1.5 h-3.5 w-3.5" />}
                      Verify gateway
                    </Button>
                    {isUnresolved && (
                      <Button
                        variant="outline"
                        size="sm"
                        className="h-8 rounded-lg text-xs font-medium text-emerald-600 hover:text-emerald-700 dark:text-emerald-400"
                        disabled={!!busyPaymentId}
                        onClick={() => forceResolve(payment)}
                        title="Mark as paid and deliver the order or credit the wallet"
                      >
                        <Zap className="mr-1.5 h-3.5 w-3.5" />
                        Force resolve
                      </Button>
                    )}
                    <Button
                      variant="ghost"
                      size="sm"
                      className="h-8 rounded-lg text-xs font-medium"
                      disabled={!!busyPaymentId}
                      onClick={() => manualFulfillOrder(payment)}
                      title="Mark the order delivered if it was sent by hand via USSD/SIM"
                    >
                      <CheckCircle2 className="mr-1.5 h-3.5 w-3.5" />
                      Manual fulfil
                    </Button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </AdminPanel>
    </div>
  );
}
