import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { CheckCircle2, Clock, Package, PiggyBank, ReceiptText, Wallet, XCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";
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
  adminTable,
} from "@/components/admin/ui/AdminUi";

type SalesStatusFilter = "all" | "delivered" | "in_progress" | "failed" | "refunded";

const SALES_FETCH_LIMIT = 500;
const SALES_PAGE_SIZE = 50;
const SALES_REFRESH_INTERVAL_MS = 15_000;
const IN_PROGRESS_STATUSES = new Set(["pending", "processing"]);
const REFUNDED_STATUSES = new Set(["refunded", "refund_requested"]);
const WALLET_PAYMENT_REFERENCE_PREFIX = "WP-";

/** Kept for existing importers; renders the shared console status badge. */
export function StatusBadge({ status }: { status: string }) {
  if (status === "reversed") {
    return (
      <AdminBadge className="bg-purple-500/10 text-purple-600 dark:text-purple-400">
        Reversed
      </AdminBadge>
    );
  }
  return <AdminStatusBadge status={status} />;
}

function matchesStatusFilter(orderStatus: string, statusFilter: SalesStatusFilter) {
  if (statusFilter === "all") return true;
  if (statusFilter === "in_progress") return IN_PROGRESS_STATUSES.has(orderStatus);
  if (statusFilter === "refunded") return REFUNDED_STATUSES.has(orderStatus);
  return orderStatus === statusFilter;
}

function ProfitAmount({ agentProfit }: { agentProfit: number | null }) {
  if (!(Number(agentProfit) > 0)) return <span className="text-xs text-muted-foreground">—</span>;
  return <span className="font-semibold tabular-nums text-emerald-600 dark:text-emerald-400">+{formatGHS(agentProfit)}</span>;
}

function WalletPaymentBadge({ paymentReference }: { paymentReference: string | null }) {
  if (!paymentReference?.startsWith(WALLET_PAYMENT_REFERENCE_PREFIX)) return null;
  return (
    <AdminBadge tone="primary">
      <Wallet className="h-3 w-3" /> Wallet
    </AdminBadge>
  );
}

export function AgentTransactionsTab({ agentId }: { agentId: string }) {
  const [statusFilter, setStatusFilter] = useState<SalesStatusFilter>("all");
  const [searchText, setSearchText] = useState("");
  const [visibleOrderLimit, setVisibleOrderLimit] = useState(SALES_PAGE_SIZE);

  const { data: storeOrders, isLoading } = useQuery({
    queryKey: ["agent-transactions", agentId],
    refetchInterval: SALES_REFRESH_INTERVAL_MS,
    queryFn: async () => {
      const { data: orderRows } = await supabase
        .from("orders")
        .select("id, recipient_phone, status, sell_price, agent_profit, created_at, payment_reference, bundle:bundles(size_label, size_mb), network:networks(name, logo_emoji)")
        .eq("agent_id", agentId)
        .order("created_at", { ascending: false })
        .limit(SALES_FETCH_LIMIT);
      return (orderRows ?? []) as any[];
    },
  });

  if (isLoading) return <AdminListSkeleton rowCount={8} />;

  const allOrders = storeOrders ?? [];
  const deliveredCount = allOrders.filter((order) => order.status === "delivered").length;
  const inProgressCount = allOrders.filter((order) => IN_PROGRESS_STATUSES.has(order.status)).length;
  const failedCount = allOrders.filter((order) => order.status === "failed").length;
  const refundedCount = allOrders.filter((order) => REFUNDED_STATUSES.has(order.status)).length;
  const confirmedProfit = allOrders
    .filter((order) => order.status === "delivered")
    .reduce((runningTotal, order) => runningTotal + Number(order.agent_profit ?? 0), 0);
  const pendingProfit = allOrders
    .filter((order) => order.status === "processing")
    .reduce((runningTotal, order) => runningTotal + Number(order.agent_profit ?? 0), 0);

  const normalizedSearch = searchText.trim().toLowerCase();
  const visibleOrders = allOrders.filter(
    (order) =>
      matchesStatusFilter(order.status, statusFilter) &&
      (!normalizedSearch ||
        (order.recipient_phone ?? "").includes(normalizedSearch) ||
        (order.network?.name ?? "").toLowerCase().includes(normalizedSearch) ||
        (order.bundle?.size_label ?? "").toLowerCase().includes(normalizedSearch)),
  );
  const renderedOrders = visibleOrders.slice(0, visibleOrderLimit);
  const hiddenOrderCount = visibleOrders.length - renderedOrders.length;

  const resetPaging = () => setVisibleOrderLimit(SALES_PAGE_SIZE);

  return (
    <div className="space-y-4 md:space-y-5">
      <div className="grid grid-cols-2 gap-3 md:gap-4 lg:grid-cols-3 xl:grid-cols-6">
        <AdminStatTile label="Orders" value={allOrders.length.toLocaleString()} icon={ReceiptText} />
        <AdminStatTile label="Delivered" value={deliveredCount.toLocaleString()} icon={CheckCircle2} tone="success" />
        <AdminStatTile label="In progress" value={inProgressCount.toLocaleString()} icon={Clock} tone={inProgressCount > 0 ? "warning" : "neutral"} />
        <AdminStatTile label="Failed" value={failedCount.toLocaleString()} icon={XCircle} tone={failedCount > 0 ? "danger" : "neutral"} />
        <AdminStatTile label="Pending profit" value={formatGHS(pendingProfit)} icon={Clock} tone="info" hint="Unlocks on delivery" />
        <AdminStatTile label="Confirmed profit" value={formatGHS(confirmedProfit)} icon={PiggyBank} tone="success" />
      </div>

      <AdminPanel
        divided
        title="Store orders"
        description={`${visibleOrders.length.toLocaleString()} shown${allOrders.length >= SALES_FETCH_LIMIT ? ` · newest ${SALES_FETCH_LIMIT} loaded` : ""}`}
        actions={
          <AdminSearchInput
            value={searchText}
            onChange={(nextSearchText) => {
              setSearchText(nextSearchText);
              resetPaging();
            }}
            placeholder="Phone, network, bundle…"
          />
        }
      >
        <div className="border-b border-border px-5 py-2.5">
          <AdminSegmentedControl
            ariaLabel="Filter by status"
            value={statusFilter}
            onChange={(nextStatusFilter) => {
              setStatusFilter(nextStatusFilter);
              resetPaging();
            }}
            options={[
              { value: "all", label: "All", count: allOrders.length },
              { value: "delivered", label: "Delivered", count: deliveredCount },
              { value: "in_progress", label: "In progress", count: inProgressCount },
              { value: "failed", label: "Failed", count: failedCount },
              { value: "refunded", label: "Refunded", count: refundedCount },
            ]}
          />
        </div>

        {visibleOrders.length === 0 ? (
          <AdminEmptyState
            icon={Package}
            title={allOrders.length === 0 ? "No sales yet" : "No orders match"}
            description={allOrders.length === 0 ? "Share your store link to start receiving orders." : "Try another search or status."}
          />
        ) : (
          <>
            <div className={cn(adminTable.wrapper, "hidden md:block")}>
              <table className={`${adminTable.table} min-w-[760px]`}>
                <thead>
                  <tr className={adminTable.headRow}>
                    <th className={adminTable.headCell}>Bundle</th>
                    <th className={adminTable.headCell}>Recipient</th>
                    <th className={`${adminTable.headCell} text-right`}>Amount</th>
                    <th className={`${adminTable.headCell} text-right`}>Profit</th>
                    <th className={adminTable.headCell}>Status</th>
                    <th className={`${adminTable.headCell} text-right`}>When</th>
                  </tr>
                </thead>
                <tbody className={adminTable.body}>
                  {renderedOrders.map((order) => (
                    <tr key={order.id} className={adminTable.row}>
                      <td className={adminTable.cell}>
                        <span className="flex items-center gap-2.5">
                          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-secondary text-base leading-none">
                            {order.network?.logo_emoji ?? "📦"}
                          </span>
                          <span>
                            <span className="block font-medium text-foreground">{order.bundle?.size_label ?? "Order"}</span>
                            <span className="block text-xs text-muted-foreground">{order.network?.name ?? "—"}</span>
                          </span>
                        </span>
                      </td>
                      <td className={`${adminTable.cell} font-mono text-xs text-foreground`}>{order.recipient_phone}</td>
                      <td className={`${adminTable.cell} text-right`}>
                        <span className="block font-semibold tabular-nums text-foreground">{formatGHS(order.sell_price)}</span>
                        <WalletPaymentBadge paymentReference={order.payment_reference} />
                      </td>
                      <td className={`${adminTable.cell} text-right`}>
                        <ProfitAmount agentProfit={order.agent_profit} />
                      </td>
                      <td className={adminTable.cell}>
                        <AdminStatusBadge status={order.status} />
                      </td>
                      <td className={`${adminTable.cell} whitespace-nowrap text-right text-xs text-muted-foreground`}>{timeAgo(order.created_at)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <ul className="divide-y divide-border md:hidden">
              {renderedOrders.map((order) => (
                <li key={order.id} className="flex items-start gap-3 px-4 py-3.5">
                  <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-secondary text-base leading-none">
                    {order.network?.logo_emoji ?? "📦"}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-medium text-foreground">
                      {order.bundle?.size_label ?? "Order"} <span className="font-normal text-muted-foreground">· {order.network?.name ?? "—"}</span>
                    </span>
                    <span className="block font-mono text-xs text-muted-foreground">{order.recipient_phone}</span>
                    <span className="mt-1.5 flex flex-wrap items-center gap-1.5">
                      <AdminStatusBadge status={order.status} />
                      <WalletPaymentBadge paymentReference={order.payment_reference} />
                    </span>
                  </span>
                  <span className="shrink-0 text-right text-sm">
                    <span className="block font-semibold tabular-nums text-foreground">{formatGHS(order.sell_price)}</span>
                    <span className="block text-xs">
                      <ProfitAmount agentProfit={order.agent_profit} />
                    </span>
                    <span className="block text-xs text-muted-foreground">{timeAgo(order.created_at)}</span>
                  </span>
                </li>
              ))}
            </ul>

            <div className="flex items-center justify-between gap-3 border-t border-border px-5 py-3 text-xs text-muted-foreground">
              <span>
                Showing {renderedOrders.length.toLocaleString()} of {visibleOrders.length.toLocaleString()}
              </span>
              {hiddenOrderCount > 0 && (
                <Button
                  size="sm"
                  variant="outline"
                  className="h-8 rounded-lg text-xs font-medium"
                  onClick={() => setVisibleOrderLimit((currentLimit) => currentLimit + SALES_PAGE_SIZE)}
                >
                  Show {Math.min(SALES_PAGE_SIZE, hiddenOrderCount)} more
                </Button>
              )}
            </div>
          </>
        )}
      </AdminPanel>
    </div>
  );
}
