import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, Clock, Loader2, Package, RefreshCw, RotateCcw, ShoppingCart, TrendingUp, XCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";
import { useToast } from "@/hooks/use-toast";
import { formatGHS, timeAgo } from "@/lib/format";
import { cn } from "@/lib/utils";
import {
  AdminBadge,
  AdminEmptyState,
  AdminListSkeleton,
  AdminPanel,
  AdminSearchInput,
  AdminSegmentedControl,
  AdminStatTile,
  AdminStatusBadge,
  adminInputClassName,
  adminTable,
} from "@/components/admin/ui/AdminUi";

type Profile = {
  id: string;
  full_name: string;
  username: string | null;
  email: string | null;
  phone: string | null;
};

type OrderStatusFilter = "all" | "delivered" | "in_progress" | "failed";
type OrderDateFilter = "today" | "7d" | "30d" | "all";

const PROFILE_LOOKUP_CHUNK_SIZE = 50;
const BATCH_SYNC_LOOKBACK_DAYS = 30;
const BATCH_SYNC_CHUNK_SIZE = 30;
const ORDER_FETCH_LIMIT = 800;
const ORDERS_PAGE_SIZE = 50;
const IN_PROGRESS_STATUSES = ["pending", "processing"] as const;
const IN_PROGRESS_STATUS_SET = new Set<string>(IN_PROGRESS_STATUSES);
const ACTIONABLE_STATUS_SET = new Set<string>(["failed", "processing", "pending"]);

const orderDateTimeFormatter = new Intl.DateTimeFormat("en-GH", {
  day: "numeric",
  month: "short",
  hour: "numeric",
  minute: "2-digit",
  hour12: true,
});

function orderTitle(order: any) {
  return order.bundle?.size_label ?? order.notes?.split(" - ")[0] ?? "Order";
}

function orderSubtitle(order: any) {
  return order.network?.name ?? (order.notes?.includes("Utility") ? "Utility payment" : "System");
}

function orderEmoji(order: any) {
  if (order.bundle) return order.network?.logo_emoji ?? "📦";
  return order.notes?.includes("Utility") ? "⚡" : "📱";
}

export function AdminOrdersTab() {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const [syncingOrderId, setSyncingOrderId] = useState<string | null>(null);
  const [retryingOrderId, setRetryingOrderId] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState<OrderStatusFilter>("all");
  const [searchText, setSearchText] = useState("");
  const [dateFilter, setDateFilter] = useState<OrderDateFilter>("30d");
  const [isBatchSyncing, setIsBatchSyncing] = useState(false);
  const [visibleOrderLimit, setVisibleOrderLimit] = useState(ORDERS_PAGE_SIZE);
  const [batchSyncProgress, setBatchSyncProgress] = useState<{ current: number; total: number } | null>(null);

  const refreshOrderQueries = () => {
    queryClient.invalidateQueries({ queryKey: ["admin-orders"] });
    queryClient.invalidateQueries({ queryKey: ["admin-attention-counts"] });
    queryClient.invalidateQueries({ queryKey: ["admin-overview"] });
  };

  const { data: adminOrders, isLoading } = useQuery({
    queryKey: ["admin-orders", dateFilter],
    queryFn: async () => {
      let ordersQuery = supabase
        .from("orders")
        .select("id, reference, bundle_id, source, status, sell_price, created_at, customer_user_id, recipient_phone, notes, bundle:bundles(size_label, size_mb), network:networks(name, code, logo_emoji)")
        .order("created_at", { ascending: false });

      const windowStart = new Date();
      if (dateFilter === "today") {
        windowStart.setHours(0, 0, 0, 0);
        ordersQuery = ordersQuery.gte("created_at", windowStart.toISOString());
      } else if (dateFilter === "7d" || dateFilter === "30d") {
        windowStart.setDate(windowStart.getDate() - (dateFilter === "7d" ? 7 : 30));
        ordersQuery = ordersQuery.gte("created_at", windowStart.toISOString());
      }

      const { data: orderRows, error } = await ordersQuery.limit(ORDER_FETCH_LIMIT);
      if (error) {
        console.error("Orders query error:", error);
        throw error;
      }

      const customerIds = [...new Set((orderRows ?? []).map((orderRow: any) => orderRow.customer_user_id).filter(Boolean))] as string[];
      let customerProfiles: Profile[] = [];
      // Chunked so the `in` filter stays within URL length limits.
      for (let chunkStart = 0; chunkStart < customerIds.length; chunkStart += PROFILE_LOOKUP_CHUNK_SIZE) {
        const customerIdChunk = customerIds.slice(chunkStart, chunkStart + PROFILE_LOOKUP_CHUNK_SIZE);
        const { data: profileRows, error: profileError } = await supabase
          .from("profiles")
          .select("id, full_name, username, email, phone")
          .in("id", customerIdChunk);
        if (!profileError && profileRows) customerProfiles = [...customerProfiles, ...(profileRows as Profile[])];
      }

      const profileById = new Map(customerProfiles.map((customerProfile) => [customerProfile.id, customerProfile]));
      return (orderRows ?? []).map((orderRow: any) => ({
        ...orderRow,
        customer: orderRow.customer_user_id ? profileById.get(orderRow.customer_user_id) ?? null : null,
      }));
    },
  });

  const syncOrderStatus = async (order: any) => {
    setSyncingOrderId(order.id);
    try {
      toast({ title: "Syncing Provider Status...", description: `Checking live status with DataHub GH for order ref ${order.reference || order.id}...` });
      const { data: syncResult, error } = await supabase.functions.invoke("admin-provider-action", {
        body: { action: "check_order_status", order_id: order.id, reference: order.reference || order.id },
      });

      if (error) {
        toast({ title: "Sync Failed", description: error.message, variant: "destructive" });
      } else if (syncResult?.success) {
        const syncedStatus = syncResult.status || "processing";
        toast({
          title: `Order Status Synced: ${syncedStatus.toUpperCase()} 🔄`,
          description: `Provider status (${syncResult.provider_status || "ok"}) mapped to ${syncedStatus}. Order tracker updated!`,
        });
        refreshOrderQueries();
      } else {
        toast({ title: "Sync Response", description: syncResult?.error || "Could not resolve order status from provider." });
      }
    } catch (syncError: any) {
      toast({ title: "Sync Failed", description: syncError.message, variant: "destructive" });
    } finally {
      setSyncingOrderId(null);
    }
  };

  const syncAllPendingOrders = async () => {
    setIsBatchSyncing(true);
    setBatchSyncProgress(null);
    try {
      toast({
        title: "Starting Batch Sync…",
        description: `Checking paid processing orders from the last ${BATCH_SYNC_LOOKBACK_DAYS} days with live gateways…`,
      });

      let totalChecked = 0;
      let deliveredCount = 0;
      let failedCount = 0;
      let stillInProgressCount = 0;
      let offset = 0;

      // Sweep up to 5 chunks (150 orders) in fast parallel server-side batches
      for (let round = 0; round < 5; round++) {
        setBatchSyncProgress({ current: round + 1, total: 5 });
        const { data: batchRes, error: batchErr } = await supabase.functions.invoke("admin-provider-action", {
          body: {
            action: "batch_sync_processing",
            limit: BATCH_SYNC_CHUNK_SIZE,
            lookback_days: BATCH_SYNC_LOOKBACK_DAYS,
            offset,
          },
        });
        if (batchErr || !batchRes?.success) {
          throw new Error(batchRes?.error || batchErr?.message || "Batch sync failed");
        }
        const checked = Number(batchRes.checked ?? 0);
        const deliv = Number(batchRes.delivered ?? 0);
        const fail = Number(batchRes.failed ?? 0);
        const still = Number(batchRes.still_processing ?? 0);
        totalChecked += checked;
        deliveredCount += deliv;
        failedCount += fail;
        stillInProgressCount += still;

        if (!batchRes.has_more || checked === 0) break;
        // Orders that transitioned drop out of the processing query; advance offset only by remaining ones
        offset += still;
      }

      refreshOrderQueries();
      queryClient.invalidateQueries({ queryKey: ["admin-commission-audit"] });
      queryClient.invalidateQueries({ queryKey: ["admin-audit-logs"] });

      if (totalChecked === 0) {
        toast({
          title: "All Caught Up!",
          description: `No processing orders from the last ${BATCH_SYNC_LOOKBACK_DAYS} days need syncing.`,
        });
      } else {
        toast({
          title: "Batch Sync Completed",
          description: `Checked ${totalChecked} orders: ${deliveredCount} delivered, ${failedCount} failed, ${stillInProgressCount} still processing. Auto-sync also runs every 10 min.`,
        });
      }
    } catch (batchError: any) {
      toast({ title: "Batch Sync Error", description: batchError.message || "Failed to reconcile pending orders.", variant: "destructive" });
    } finally {
      setIsBatchSyncing(false);
      setBatchSyncProgress(null);
    }
  };

  const retryOrder = async (order: any, shouldMarkDeliveredManually = false) => {
    if (!order.recipient_phone) return;
    setRetryingOrderId(order.id);
    try {
      if (shouldMarkDeliveredManually) {
        const { error: updateError } = await supabase
          .from("orders")
          .update({
            status: "delivered",
            notes: `${order.notes ? order.notes + " - " : ""}Manually marked as delivered by Admin`,
          })
          .eq("id", order.id);
        if (updateError) throw updateError;

        toast({ title: "Marked as Delivered 🟢", description: `Order ${order.reference || order.id} marked as delivered.` });
        refreshOrderQueries();
        return;
      }

      toast({ title: "Retrying Delivery...", description: `Submitting order ref ${order.reference || order.id} to active fulfillment gateway...` });

      // Retries run only through the Edge Function, so provider API keys never reach the browser.
      const { data: retryResult, error } = await supabase.functions.invoke("admin-provider-action", {
        body: { action: "retry_order", order_id: order.id, manual_fulfill: false },
      });

      const providerError = String(retryResult?.data?.error || "");
      if (error || !retryResult?.success || retryResult?.status === "failed" || providerError.includes("Action") || providerError.includes("Invalid networkKey")) {
        throw new Error(providerError || retryResult?.error || error?.message || "The fulfillment gateway did not accept this retry.");
      }

      const providerReferenceText = retryResult?.provider_ref ? `Ref: ${retryResult.provider_ref}` : "";
      toast({
        title: "Order Retried & Submitted 🔄",
        description: providerReferenceText ? `Dispatched (${providerReferenceText}). Status updated!` : "Provider request executed. Status updated!",
      });
      refreshOrderQueries();
    } catch (retryError: any) {
      toast({ title: "Retry Failed", description: retryError.message, variant: "destructive" });
    } finally {
      setRetryingOrderId(null);
    }
  };

  if (isLoading) return <AdminListSkeleton rowCount={8} />;

  const allOrders = adminOrders ?? [];
  const deliveredCount = allOrders.filter((order: any) => order.status === "delivered").length;
  const inProgressCount = allOrders.filter((order: any) => IN_PROGRESS_STATUS_SET.has(order.status)).length;
  const failedCount = allOrders.filter((order: any) => order.status === "failed").length;
  const windowRevenue = allOrders
    .filter((order: any) => order.status !== "failed")
    .reduce((runningTotal: number, order: any) => runningTotal + Number(order.sell_price ?? 0), 0);

  const normalizedSearch = searchText.trim().toLowerCase();
  const visibleOrders = allOrders.filter((order: any) => {
    const matchesStatus =
      statusFilter === "all" ||
      (statusFilter === "in_progress" ? IN_PROGRESS_STATUS_SET.has(order.status) : order.status === statusFilter);
    const matchesSearch =
      !normalizedSearch ||
      (order.recipient_phone ?? "").includes(normalizedSearch) ||
      (order.customer?.full_name ?? "").toLowerCase().includes(normalizedSearch) ||
      (order.customer?.email ?? "").toLowerCase().includes(normalizedSearch) ||
      (order.reference ?? "").toLowerCase().includes(normalizedSearch) ||
      (order.network?.name ?? "").toLowerCase().includes(normalizedSearch);
    return matchesStatus && matchesSearch;
  });
  const renderedOrders = visibleOrders.slice(0, visibleOrderLimit);
  const hiddenOrderCount = visibleOrders.length - renderedOrders.length;

  const renderOrderActions = (order: any) => {
    const isSyncing = syncingOrderId === order.id;
    const isRetrying = retryingOrderId === order.id;
    return (
      <div className="flex flex-wrap justify-end gap-1.5">
        <Button
          size="sm"
          variant="outline"
          disabled={isSyncing}
          onClick={() => syncOrderStatus(order)}
          className="h-8 rounded-lg px-2.5 text-xs font-medium"
          title="Fetch the live provider status and update the order"
        >
          {isSyncing ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <><RefreshCw className="mr-1.5 h-3.5 w-3.5" />Sync</>}
        </Button>
        {ACTIONABLE_STATUS_SET.has(order.status) && (
          <>
            <Button
              size="sm"
              variant="outline"
              disabled={isRetrying}
              onClick={() => retryOrder(order, false)}
              className="h-8 rounded-lg px-2.5 text-xs font-medium"
              title="Send the order to the active provider again"
            >
              {isRetrying ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <><RotateCcw className="mr-1.5 h-3.5 w-3.5" />Retry</>}
            </Button>
            <Button
              size="sm"
              variant="ghost"
              disabled={isRetrying}
              onClick={() => retryOrder(order, true)}
              className="h-8 rounded-lg px-2.5 text-xs font-medium text-emerald-600 hover:bg-emerald-500/10 hover:text-emerald-700 dark:text-emerald-400"
              title="Mark delivered if it was sent by hand"
            >
              <CheckCircle2 className="mr-1.5 h-3.5 w-3.5" />Delivered
            </Button>
          </>
        )}
      </div>
    );
  };

  return (
    <div className="space-y-4 md:space-y-5">
      <div className="grid grid-cols-2 gap-3 md:gap-4 lg:grid-cols-5">
        <AdminStatTile label="Orders" value={allOrders.length.toLocaleString()} icon={ShoppingCart} />
        <AdminStatTile label="Delivered" value={deliveredCount.toLocaleString()} icon={CheckCircle2} tone="success" />
        <AdminStatTile label="In progress" value={inProgressCount.toLocaleString()} icon={Clock} tone={inProgressCount > 0 ? "warning" : "neutral"} />
        <AdminStatTile label="Failed" value={failedCount.toLocaleString()} icon={XCircle} tone={failedCount > 0 ? "danger" : "neutral"} />
        <AdminStatTile label="Sales" value={formatGHS(windowRevenue)} icon={TrendingUp} tone="primary" hint="Failed orders excluded" className="col-span-2 lg:col-span-1" />
      </div>

      <AdminPanel
        divided
        title="All orders"
        description={`${visibleOrders.length.toLocaleString()} shown${allOrders.length >= ORDER_FETCH_LIMIT ? ` (newest ${ORDER_FETCH_LIMIT} loaded)` : ""}`}
        actions={
          <>
            <select
              value={dateFilter}
              onChange={(changeEvent) => setDateFilter(changeEvent.target.value as OrderDateFilter)}
              aria-label="Date range"
              className={cn(adminInputClassName, "w-auto")}
            >
              <option value="today">Today</option>
              <option value="7d">Last 7 days</option>
              <option value="30d">Last 30 days</option>
              <option value="all">All time</option>
            </select>
            <AdminSearchInput
              value={searchText}
              onChange={(nextSearchText) => {
                setSearchText(nextSearchText);
                setVisibleOrderLimit(ORDERS_PAGE_SIZE);
              }} placeholder="Phone, name, reference…" />
            <Button size="sm" onClick={syncAllPendingOrders} disabled={isBatchSyncing} className="h-9 rounded-lg text-xs font-semibold">
              <RefreshCw className={cn("mr-1.5 h-3.5 w-3.5", isBatchSyncing && "animate-spin")} />
              {isBatchSyncing
                ? batchSyncProgress
                  ? `Syncing ${batchSyncProgress.current}/${batchSyncProgress.total}`
                  : "Syncing…"
                : "Sync pending (48h)"}
            </Button>
          </>
        }
      >
        <div className="border-b border-border px-5 py-2.5">
          <AdminSegmentedControl
            ariaLabel="Filter by status"
            value={statusFilter}
            onChange={(nextStatusFilter) => {
              setStatusFilter(nextStatusFilter);
              setVisibleOrderLimit(ORDERS_PAGE_SIZE);
            }}
            options={[
              { value: "all", label: "All", count: allOrders.length },
              { value: "delivered", label: "Delivered", count: deliveredCount },
              { value: "in_progress", label: "In progress", count: inProgressCount },
              { value: "failed", label: "Failed", count: failedCount },
            ]}
          />
        </div>

        {visibleOrders.length === 0 ? (
          <AdminEmptyState icon={Package} title="No orders found" description="Try another search, status or date range." />
        ) : (
          <>
            <div className={cn(adminTable.wrapper, "hidden md:block")}>
              <table className={`${adminTable.table} min-w-[900px]`}>
                <thead>
                  <tr className={adminTable.headRow}>
                    <th className={adminTable.headCell}>Bundle</th>
                    <th className={adminTable.headCell}>Recipient</th>
                    <th className={adminTable.headCell}>Customer</th>
                    <th className={`${adminTable.headCell} text-right`}>Amount</th>
                    <th className={adminTable.headCell}>Status</th>
                    <th className={adminTable.headCell}>Placed</th>
                    <th className={`${adminTable.headCell} text-right`}>Actions</th>
                  </tr>
                </thead>
                <tbody className={adminTable.body}>
                  {renderedOrders.map((order: any) => (
                    <tr key={order.id} className={adminTable.row}>
                      <td className={adminTable.cell}>
                        <span className="flex items-center gap-2.5">
                          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-secondary text-base leading-none">{orderEmoji(order)}</span>
                          <span className="min-w-0">
                            <span className="block font-medium text-foreground">{orderTitle(order)}</span>
                            <span className="block text-xs text-muted-foreground">{orderSubtitle(order)}</span>
                          </span>
                        </span>
                      </td>
                      <td className={`${adminTable.cell} font-mono text-xs text-foreground`}>{order.recipient_phone}</td>
                      <td className={adminTable.cell}>
                        <span className="block max-w-[180px] truncate text-foreground">
                          {order.customer?.full_name || order.customer?.email || <span className="text-muted-foreground">Guest</span>}
                        </span>
                        {order.source && (
                          <span className="block text-xs capitalize text-muted-foreground">{String(order.source).replace(/_/g, " ")}</span>
                        )}
                      </td>
                      <td className={`${adminTable.cell} text-right font-semibold tabular-nums text-foreground`}>{formatGHS(order.sell_price)}</td>
                      <td className={adminTable.cell}>
                        <AdminStatusBadge status={order.status} />
                        {order.status === "failed" && order.notes && (
                          <span className="mt-1 block max-w-[180px] truncate text-xs text-rose-600 dark:text-rose-400" title={order.notes}>
                            {order.notes}
                          </span>
                        )}
                      </td>
                      <td className={`${adminTable.cell} whitespace-nowrap`}>
                        <span className="block text-xs text-foreground">{orderDateTimeFormatter.format(new Date(order.created_at))}</span>
                        <span className="block text-xs text-muted-foreground">{timeAgo(order.created_at)}</span>
                      </td>
                      <td className={adminTable.cell}>{renderOrderActions(order)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <ul className="divide-y divide-border md:hidden">
              {renderedOrders.map((order: any) => (
                <li key={order.id} className="space-y-3 px-4 py-3.5">
                  <div className="flex items-start justify-between gap-3">
                    <span className="flex min-w-0 items-center gap-2.5">
                      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-secondary text-base leading-none">{orderEmoji(order)}</span>
                      <span className="min-w-0">
                        <span className="block truncate text-sm font-medium text-foreground">
                          {orderTitle(order)} <span className="font-normal text-muted-foreground">· {orderSubtitle(order)}</span>
                        </span>
                        <span className="block font-mono text-xs text-muted-foreground">{order.recipient_phone}</span>
                      </span>
                    </span>
                    <span className="shrink-0 text-right">
                      <span className="block text-sm font-semibold tabular-nums text-foreground">{formatGHS(order.sell_price)}</span>
                      <span className="block text-xs text-muted-foreground">{timeAgo(order.created_at)}</span>
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="flex items-center gap-1.5">
                      <AdminStatusBadge status={order.status} />
                      {order.customer?.full_name && <AdminBadge>{order.customer.full_name}</AdminBadge>}
                    </span>
                    {renderOrderActions(order)}
                  </div>
                  {order.status === "failed" && order.notes && (
                    <p className="text-xs text-rose-600 dark:text-rose-400">{order.notes}</p>
                  )}
                </li>
              ))}
            </ul>

            {hiddenOrderCount > 0 && (
              <div className="flex items-center justify-between gap-3 border-t border-border px-5 py-3 text-xs text-muted-foreground">
                <span>
                  Showing {renderedOrders.length.toLocaleString()} of {visibleOrders.length.toLocaleString()}
                </span>
                <Button
                  size="sm"
                  variant="outline"
                  className="h-8 rounded-lg text-xs font-medium"
                  onClick={() => setVisibleOrderLimit((currentLimit) => currentLimit + ORDERS_PAGE_SIZE)}
                >
                  Show {Math.min(ORDERS_PAGE_SIZE, hiddenOrderCount)} more
                </Button>
              </div>
            )}
          </>
        )}
      </AdminPanel>
    </div>
  );
}
