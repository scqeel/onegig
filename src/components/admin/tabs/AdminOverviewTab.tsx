import { ReactNode, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import {
  AlertTriangle, ArrowDownRight, ArrowRight, ArrowUpRight, CheckCircle2, Clock, DollarSign,
  RotateCcw, ShoppingCart, Users, Wallet,
} from "lucide-react";
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { supabase } from "@/integrations/supabase/client";
import { formatGHS, timeAgo } from "@/lib/format";
import { cn } from "@/lib/utils";
import { adminTabHref } from "@/components/admin/adminNavigation";
import {
  LOW_PROVIDER_BALANCE_THRESHOLD,
  useAdminAttentionCounts,
  useProviderBalances,
} from "@/hooks/useAdminTelemetry";

const TREND_WINDOW_DAYS = 14;
const SUCCESS_RATE_WINDOW_DAYS = 30;

interface OverviewOrderRow {
  id: string;
  sell_price: number | string | null;
  created_at: string;
  status: string;
  network: { name: string } | null;
}

interface DailyTrendPoint {
  dayKey: string;
  dayLabel: string;
  revenue: number;
  orderCount: number;
}

function startOfDay(dateValue: Date): Date {
  const dayStart = new Date(dateValue);
  dayStart.setHours(0, 0, 0, 0);
  return dayStart;
}

function localDayKey(dateValue: Date): string {
  return `${dateValue.getFullYear()}-${dateValue.getMonth()}-${dateValue.getDate()}`;
}

function sumRevenue(orderRows: OverviewOrderRow[]): number {
  return orderRows.reduce((runningTotal, orderRow) => runningTotal + Number(orderRow.sell_price ?? 0), 0);
}

/** Percentage change, or null when there is no baseline to compare against. */
function percentChange(currentValue: number, previousValue: number): number | null {
  if (previousValue === 0) return null;
  return ((currentValue - previousValue) / previousValue) * 100;
}

function useOverviewMetrics() {
  return useQuery({
    queryKey: ["admin-overview"],
    queryFn: async () => {
      const [profilesResponse, agentsResponse, ordersResponse, recentOrdersResponse] = await Promise.all([
        supabase.from("profiles").select("id", { count: "exact", head: true }),
        supabase.from("user_roles").select("id", { count: "exact", head: true }).eq("role", "agent"),
        supabase.from("orders").select("id, sell_price, created_at, status, network:networks(name)"),
        supabase
          .from("orders")
          .select("id, recipient_phone, status, sell_price, created_at, bundle:bundles(size_label), network:networks(name, logo_emoji)")
          .order("created_at", { ascending: false })
          .limit(8),
      ]);

      const allOrders = (ordersResponse.data ?? []) as unknown as OverviewOrderRow[];
      const billableOrders = allOrders.filter((orderRow) => orderRow.status !== "failed");

      const todayStart = startOfDay(new Date());
      const yesterdayStart = new Date(todayStart);
      yesterdayStart.setDate(yesterdayStart.getDate() - 1);
      const successWindowStart = new Date(todayStart);
      successWindowStart.setDate(successWindowStart.getDate() - SUCCESS_RATE_WINDOW_DAYS);

      const todaysOrders = billableOrders.filter((orderRow) => new Date(orderRow.created_at) >= todayStart);
      const yesterdaysOrders = billableOrders.filter((orderRow) => {
        const createdAt = new Date(orderRow.created_at);
        return createdAt >= yesterdayStart && createdAt < todayStart;
      });

      const recentWindowOrders = allOrders.filter((orderRow) => new Date(orderRow.created_at) >= successWindowStart);
      const recentDeliveredCount = recentWindowOrders.filter((orderRow) => orderRow.status === "delivered").length;
      const recentFailedCount = recentWindowOrders.filter((orderRow) => orderRow.status === "failed").length;
      const resolvedRecentCount = recentDeliveredCount + recentFailedCount;

      const failedTodayCount = allOrders.filter(
        (orderRow) => orderRow.status === "failed" && new Date(orderRow.created_at) >= todayStart,
      ).length;

      // Pre-fill every day in the window so days with no sales still appear on the chart.
      const dailyTrendByKey = new Map<string, DailyTrendPoint>();
      for (let daysAgo = TREND_WINDOW_DAYS - 1; daysAgo >= 0; daysAgo--) {
        const trendDay = new Date(todayStart);
        trendDay.setDate(trendDay.getDate() - daysAgo);
        dailyTrendByKey.set(localDayKey(trendDay), {
          dayKey: localDayKey(trendDay),
          dayLabel: trendDay.toLocaleDateString("en-GB", { day: "numeric", month: "short" }),
          revenue: 0,
          orderCount: 0,
        });
      }

      const ordersPerNetwork = new Map<string, number>();
      billableOrders.forEach((orderRow) => {
        const trendPoint = dailyTrendByKey.get(localDayKey(new Date(orderRow.created_at)));
        if (trendPoint) {
          trendPoint.revenue += Number(orderRow.sell_price ?? 0);
          trendPoint.orderCount += 1;
        }
        const networkName = orderRow.network?.name ?? "Other";
        ordersPerNetwork.set(networkName, (ordersPerNetwork.get(networkName) ?? 0) + 1);
      });

      const networkShare = Array.from(ordersPerNetwork.entries())
        .map(([networkName, orderCount]) => ({
          networkName,
          orderCount,
          shareOfOrders: billableOrders.length > 0 ? orderCount / billableOrders.length : 0,
        }))
        .sort((firstNetwork, secondNetwork) => secondNetwork.orderCount - firstNetwork.orderCount)
        .slice(0, 5);

      const dailyTrend = Array.from(dailyTrendByKey.values());

      return {
        totalUsers: profilesResponse.count ?? 0,
        totalAgents: agentsResponse.count ?? 0,
        lifetimeOrderCount: allOrders.length,
        lifetimeRevenue: sumRevenue(billableOrders),
        trendWindowRevenue: dailyTrend.reduce((runningTotal, trendPoint) => runningTotal + trendPoint.revenue, 0),
        todayRevenue: sumRevenue(todaysOrders),
        yesterdayRevenue: sumRevenue(yesterdaysOrders),
        todayOrderCount: todaysOrders.length,
        yesterdayOrderCount: yesterdaysOrders.length,
        deliverySuccessRate: resolvedRecentCount > 0 ? (recentDeliveredCount / resolvedRecentCount) * 100 : null,
        recentFailedCount,
        failedTodayCount,
        dailyTrend,
        networkShare,
        recentOrders: (recentOrdersResponse.data ?? []) as any[],
      };
    },
    refetchInterval: 60_000,
  });
}

function Panel({
  title,
  description,
  action,
  children,
  className,
}: {
  title: string;
  description?: string;
  action?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section className={cn("flex min-w-0 flex-col rounded-xl border border-border bg-card", className)}>
      <header className="flex items-start justify-between gap-3 px-5 pb-3 pt-4">
        <div>
          <h2 className="text-sm font-semibold text-foreground">{title}</h2>
          {description && <p className="mt-0.5 text-xs text-muted-foreground">{description}</p>}
        </div>
        {action}
      </header>
      <div className="flex-1">{children}</div>
    </section>
  );
}

function ChangeIndicator({ changePercent, comparisonLabel }: { changePercent: number | null; comparisonLabel: string }) {
  if (changePercent === null) {
    return <span className="text-xs text-muted-foreground">No data {comparisonLabel}</span>;
  }
  const isIncrease = changePercent >= 0;
  const ChangeIcon = isIncrease ? ArrowUpRight : ArrowDownRight;
  return (
    <span className="flex items-center gap-1 text-xs">
      <span
        className={cn(
          "inline-flex items-center gap-0.5 rounded-md px-1.5 py-0.5 font-semibold tabular-nums",
          isIncrease ? "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400" : "bg-rose-500/10 text-rose-600 dark:text-rose-400",
        )}
      >
        <ChangeIcon className="h-3 w-3" />
        {Math.abs(changePercent).toFixed(0)}%
      </span>
      <span className="text-muted-foreground">{comparisonLabel}</span>
    </span>
  );
}

function KpiTile({
  label,
  value,
  icon,
  footer,
}: {
  label: string;
  value: string;
  icon: ReactNode;
  footer: ReactNode;
}) {
  return (
    <div className="rounded-xl border border-border bg-card p-5">
      <div className="flex items-center justify-between">
        <span className="text-xs font-medium text-muted-foreground">{label}</span>
        <span className="text-muted-foreground/70">{icon}</span>
      </div>
      <p className="mt-3 font-display text-2xl font-bold tracking-tight text-foreground tabular-nums md:text-[28px]">{value}</p>
      <div className="mt-2">{footer}</div>
    </div>
  );
}

interface AttentionQueueItem {
  label: string;
  detail: string;
  count: number | null;
  href: string;
  icon: ReactNode;
  severity: "clear" | "warning" | "critical";
}

const ATTENTION_SEVERITY_STYLES: Record<AttentionQueueItem["severity"], string> = {
  clear: "bg-secondary text-muted-foreground",
  warning: "bg-amber-500/10 text-amber-600 dark:text-amber-400",
  critical: "bg-rose-500/10 text-rose-600 dark:text-rose-400",
};

function AttentionQueue() {
  const { data: attentionCounts } = useAdminAttentionCounts();
  const { data: overviewMetrics } = useOverviewMetrics();
  const { data: providerSnapshots = [] } = useProviderBalances();

  const lowBalanceProviders = providerSnapshots.filter(
    (providerSnapshot) => providerSnapshot.balance !== null && providerSnapshot.balance < LOW_PROVIDER_BALANCE_THRESHOLD,
  );
  const pendingOrderCount = attentionCounts?.pendingOrders ?? 0;
  const pendingPayoutCount = attentionCounts?.pendingWithdrawals ?? 0;
  const failedTodayCount = overviewMetrics?.failedTodayCount ?? 0;

  const attentionItems: AttentionQueueItem[] = [
    {
      label: "Orders in progress",
      detail: pendingOrderCount > 0 ? "Pending or processing with a provider" : "Nothing waiting on a provider",
      count: pendingOrderCount,
      href: adminTabHref("orders"),
      icon: <Clock className="h-4 w-4" />,
      severity: pendingOrderCount > 0 ? "warning" : "clear",
    },
    {
      label: "Payouts to approve",
      detail: pendingPayoutCount > 0 ? "Agents waiting on MoMo withdrawals" : "No withdrawal requests waiting",
      count: pendingPayoutCount,
      href: adminTabHref("withdrawals"),
      icon: <Wallet className="h-4 w-4" />,
      severity: pendingPayoutCount > 0 ? "warning" : "clear",
    },
    {
      label: "Failed today",
      detail: failedTodayCount > 0 ? "Refund or retry from the Refund Center" : "No failed deliveries today",
      count: failedTodayCount,
      href: "/admin/refunds",
      icon: <RotateCcw className="h-4 w-4" />,
      severity: failedTodayCount > 0 ? "critical" : "clear",
    },
    {
      label: "Provider wallets",
      detail:
        lowBalanceProviders.length > 0
          ? `${lowBalanceProviders.map((providerSnapshot) => providerSnapshot.providerLabel).join(", ")} below ${formatGHS(LOW_PROVIDER_BALANCE_THRESHOLD)}`
          : "All configured wallets funded",
      count: lowBalanceProviders.length > 0 ? lowBalanceProviders.length : null,
      href: adminTabHref("integrations"),
      icon: <AlertTriangle className="h-4 w-4" />,
      severity: lowBalanceProviders.length > 0 ? "critical" : "clear",
    },
  ];

  const openItemCount = attentionItems.filter((attentionItem) => attentionItem.severity !== "clear").length;

  return (
    <Panel
      title="Needs attention"
      description={openItemCount > 0 ? `${openItemCount} queue${openItemCount === 1 ? "" : "s"} need action` : "Everything is clear"}
    >
      <ul className="divide-y divide-border border-t border-border">
        {attentionItems.map((attentionItem) => (
          <li key={attentionItem.label}>
            <Link
              to={attentionItem.href}
              className="group flex items-center gap-3 px-5 py-3.5 transition-colors hover:bg-accent/60"
            >
              <span className={cn("flex h-8 w-8 shrink-0 items-center justify-center rounded-lg", ATTENTION_SEVERITY_STYLES[attentionItem.severity])}>
                {attentionItem.severity === "clear" ? <CheckCircle2 className="h-4 w-4" /> : attentionItem.icon}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-medium text-foreground">{attentionItem.label}</span>
                <span className="block truncate text-xs text-muted-foreground">{attentionItem.detail}</span>
              </span>
              {attentionItem.count !== null && attentionItem.count > 0 && (
                <span className="font-display text-lg font-bold tabular-nums text-foreground">{attentionItem.count}</span>
              )}
              <ArrowRight className="h-4 w-4 shrink-0 text-muted-foreground/50 transition-transform group-hover:translate-x-0.5 group-hover:text-foreground" />
            </Link>
          </li>
        ))}
      </ul>
    </Panel>
  );
}

type TrendMeasure = "revenue" | "orderCount";

function RevenueTrendPanel({ dailyTrend, trendWindowRevenue }: { dailyTrend: DailyTrendPoint[]; trendWindowRevenue: number }) {
  const [selectedMeasure, setSelectedMeasure] = useState<TrendMeasure>("revenue");
  const formatMeasureValue = (measureValue: number) =>
    selectedMeasure === "revenue" ? formatGHS(measureValue) : `${measureValue} orders`;

  return (
    <Panel
      title={`Last ${TREND_WINDOW_DAYS} days`}
      description={`${formatGHS(trendWindowRevenue)} in sales, failed orders excluded`}
      className="lg:col-span-2"
      action={
        <div className="flex rounded-lg border border-border bg-secondary/50 p-0.5" role="group" aria-label="Chart measure">
          {(["revenue", "orderCount"] as TrendMeasure[]).map((measureOption) => (
            <button
              key={measureOption}
              type="button"
              aria-pressed={selectedMeasure === measureOption}
              onClick={() => setSelectedMeasure(measureOption)}
              className={cn(
                "rounded-md px-2.5 py-1 text-xs font-medium transition-colors",
                selectedMeasure === measureOption ? "bg-card text-foreground shadow-sm" : "text-muted-foreground hover:text-foreground",
              )}
            >
              {measureOption === "revenue" ? "Revenue" : "Orders"}
            </button>
          ))}
        </div>
      }
    >
      <div className="h-72 px-2 pb-4">
        <ResponsiveContainer width="100%" height="100%">
          <AreaChart data={dailyTrend} margin={{ top: 8, right: 16, left: 0, bottom: 0 }}>
            <defs>
              <linearGradient id="overviewTrendFill" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="hsl(var(--primary))" stopOpacity={0.22} />
                <stop offset="100%" stopColor="hsl(var(--primary))" stopOpacity={0} />
              </linearGradient>
            </defs>
            <CartesianGrid vertical={false} stroke="hsl(var(--border))" strokeOpacity={0.6} />
            <XAxis
              dataKey="dayLabel"
              axisLine={false}
              tickLine={false}
              tick={{ fontSize: 11, fill: "hsl(var(--muted-foreground))" }}
              interval="preserveStartEnd"
              minTickGap={24}
              dy={8}
            />
            <YAxis
              axisLine={false}
              tickLine={false}
              width={56}
              allowDecimals={selectedMeasure === "revenue"}
              tick={{ fontSize: 11, fill: "hsl(var(--muted-foreground))" }}
              tickFormatter={(tickValue: number) => (selectedMeasure === "revenue" ? `₵${tickValue.toLocaleString()}` : String(tickValue))}
            />
            <Tooltip
              cursor={{ stroke: "hsl(var(--muted-foreground))", strokeDasharray: "3 3" }}
              contentStyle={{
                borderRadius: 10,
                border: "1px solid hsl(var(--border))",
                backgroundColor: "hsl(var(--card))",
                color: "hsl(var(--foreground))",
                fontSize: 12,
                padding: "8px 12px",
              }}
              labelStyle={{ color: "hsl(var(--muted-foreground))", marginBottom: 2 }}
              itemStyle={{ color: "hsl(var(--foreground))", fontWeight: 600 }}
              formatter={(measureValue: number) => [formatMeasureValue(measureValue), selectedMeasure === "revenue" ? "Revenue" : "Orders"]}
            />
            <Area
              type="monotone"
              dataKey={selectedMeasure}
              stroke="hsl(var(--primary))"
              strokeWidth={2}
              fill="url(#overviewTrendFill)"
              activeDot={{ r: 5, strokeWidth: 2, stroke: "hsl(var(--card))", fill: "hsl(var(--primary))" }}
            />
          </AreaChart>
        </ResponsiveContainer>
      </div>
    </Panel>
  );
}

const ORDER_STATUS_STYLES: Record<string, { label: string; className: string }> = {
  delivered: { label: "Delivered", className: "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400" },
  paid: { label: "Paid", className: "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400" },
  processing: { label: "Processing", className: "bg-sky-500/10 text-sky-600 dark:text-sky-400" },
  pending: { label: "Pending", className: "bg-amber-500/10 text-amber-600 dark:text-amber-400" },
  failed: { label: "Failed", className: "bg-rose-500/10 text-rose-600 dark:text-rose-400" },
  refunded: { label: "Refunded", className: "bg-secondary text-muted-foreground" },
};

function OrderStatusPill({ orderStatus }: { orderStatus: string }) {
  const statusStyle = ORDER_STATUS_STYLES[orderStatus] ?? { label: orderStatus, className: "bg-secondary text-muted-foreground" };
  return (
    <span className={cn("inline-flex rounded-md px-2 py-0.5 text-[11px] font-semibold capitalize", statusStyle.className)}>
      {statusStyle.label}
    </span>
  );
}

function RecentOrdersPanel({ recentOrders }: { recentOrders: any[] }) {
  return (
    <Panel
      title="Latest orders"
      description="The most recent purchases across every channel"
      className="lg:col-span-2"
      action={
        <Link to={adminTabHref("orders")} className="flex items-center gap-1 text-xs font-semibold text-primary hover:underline">
          View all <ArrowRight className="h-3 w-3" />
        </Link>
      }
    >
      {recentOrders.length === 0 ? (
        <p className="border-t border-border px-5 py-12 text-center text-sm text-muted-foreground">No orders yet.</p>
      ) : (
        <div className="overflow-x-auto border-t border-border">
          <table className="w-full min-w-[560px] text-sm">
            <thead>
              <tr className="text-left text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                <th className="px-5 py-2.5 font-semibold">Bundle</th>
                <th className="px-3 py-2.5 font-semibold">Recipient</th>
                <th className="px-3 py-2.5 font-semibold">Status</th>
                <th className="px-3 py-2.5 text-right font-semibold">Amount</th>
                <th className="px-5 py-2.5 text-right font-semibold">When</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {recentOrders.map((recentOrder) => (
                <tr key={recentOrder.id} className="transition-colors hover:bg-accent/50">
                  <td className="px-5 py-3">
                    <span className="flex items-center gap-2.5">
                      <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-secondary text-sm leading-none">
                        {recentOrder.network?.logo_emoji ?? "📦"}
                      </span>
                      <span className="min-w-0">
                        <span className="block truncate font-medium text-foreground">{recentOrder.bundle?.size_label ?? "—"}</span>
                        <span className="block truncate text-xs text-muted-foreground">{recentOrder.network?.name ?? "Unknown network"}</span>
                      </span>
                    </span>
                  </td>
                  <td className="px-3 py-3 font-mono text-xs text-muted-foreground">{recentOrder.recipient_phone}</td>
                  <td className="px-3 py-3"><OrderStatusPill orderStatus={recentOrder.status} /></td>
                  <td className="px-3 py-3 text-right font-semibold tabular-nums text-foreground">{formatGHS(recentOrder.sell_price)}</td>
                  <td className="whitespace-nowrap px-5 py-3 text-right text-xs text-muted-foreground">{timeAgo(recentOrder.created_at)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Panel>
  );
}

function NetworkSharePanel({ networkShare }: { networkShare: { networkName: string; orderCount: number; shareOfOrders: number }[] }) {
  return (
    <Panel title="Orders by network" description="Share of all successful orders">
      {networkShare.length === 0 ? (
        <p className="px-5 py-12 text-center text-sm text-muted-foreground">No orders yet.</p>
      ) : (
        <ul className="space-y-4 px-5 pb-5 pt-1">
          {networkShare.map((networkEntry) => (
            <li key={networkEntry.networkName}>
              <div className="mb-1.5 flex items-baseline justify-between gap-2 text-sm">
                <span className="truncate font-medium text-foreground">{networkEntry.networkName}</span>
                <span className="shrink-0 tabular-nums text-muted-foreground">
                  <span className="font-semibold text-foreground">{Math.round(networkEntry.shareOfOrders * 100)}%</span>
                  {" · "}
                  {networkEntry.orderCount.toLocaleString()}
                </span>
              </div>
              <div className="h-2 overflow-hidden rounded-full bg-secondary">
                <div
                  className="h-full rounded-full bg-primary"
                  style={{ width: `${Math.max(networkEntry.shareOfOrders * 100, 2)}%` }}
                />
              </div>
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}

function OverviewLoadingPlaceholder() {
  return (
    <div className="space-y-4" aria-busy="true">
      <div className="grid grid-cols-2 gap-4 xl:grid-cols-4">
        {Array.from({ length: 4 }).map((_, placeholderIndex) => (
          <div key={placeholderIndex} className="h-[132px] animate-pulse rounded-xl bg-border/40" />
        ))}
      </div>
      <div className="grid gap-4 lg:grid-cols-3">
        <div className="h-[360px] animate-pulse rounded-xl bg-border/40 lg:col-span-2" />
        <div className="h-[360px] animate-pulse rounded-xl bg-border/40" />
      </div>
    </div>
  );
}

export function AdminOverviewTab() {
  const { data: overviewMetrics, isLoading } = useOverviewMetrics();

  if (isLoading || !overviewMetrics) return <OverviewLoadingPlaceholder />;

  const successRate = overviewMetrics.deliverySuccessRate;

  return (
    <div className="space-y-4 md:space-y-5">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <KpiTile
          label="Revenue today"
          value={formatGHS(overviewMetrics.todayRevenue)}
          icon={<DollarSign className="h-4 w-4" />}
          footer={
            <ChangeIndicator
              changePercent={percentChange(overviewMetrics.todayRevenue, overviewMetrics.yesterdayRevenue)}
              comparisonLabel="vs yesterday"
            />
          }
        />
        <KpiTile
          label="Orders today"
          value={overviewMetrics.todayOrderCount.toLocaleString()}
          icon={<ShoppingCart className="h-4 w-4" />}
          footer={
            <ChangeIndicator
              changePercent={percentChange(overviewMetrics.todayOrderCount, overviewMetrics.yesterdayOrderCount)}
              comparisonLabel="vs yesterday"
            />
          }
        />
        <KpiTile
          label={`Delivery success · ${SUCCESS_RATE_WINDOW_DAYS}d`}
          value={successRate === null ? "—" : `${successRate.toFixed(1)}%`}
          icon={<CheckCircle2 className="h-4 w-4" />}
          footer={
            <span className="text-xs text-muted-foreground">
              {overviewMetrics.recentFailedCount > 0 ? (
                <Link to="/admin/refunds" className="font-medium text-rose-600 hover:underline dark:text-rose-400">
                  {overviewMetrics.recentFailedCount} failed
                </Link>
              ) : (
                "No failures"
              )}{" "}
              in the last {SUCCESS_RATE_WINDOW_DAYS} days
            </span>
          }
        />
        <KpiTile
          label="Users"
          value={overviewMetrics.totalUsers.toLocaleString()}
          icon={<Users className="h-4 w-4" />}
          footer={
            <Link to={adminTabHref("agents")} className="text-xs text-muted-foreground hover:text-foreground">
              <span className="font-semibold text-foreground">{overviewMetrics.totalAgents.toLocaleString()}</span> are agents
            </Link>
          }
        />
      </div>

      <div className="grid gap-4 md:gap-5 lg:grid-cols-3">
        <RevenueTrendPanel dailyTrend={overviewMetrics.dailyTrend} trendWindowRevenue={overviewMetrics.trendWindowRevenue} />
        <AttentionQueue />
      </div>

      <div className="grid gap-4 md:gap-5 lg:grid-cols-3">
        <RecentOrdersPanel recentOrders={overviewMetrics.recentOrders} />
        <NetworkSharePanel networkShare={overviewMetrics.networkShare} />
      </div>

      <div className="grid grid-cols-1 divide-y divide-border rounded-xl border border-border bg-card sm:grid-cols-3 sm:divide-x sm:divide-y-0">
        {[
          { lifetimeLabel: "Lifetime revenue", lifetimeValue: formatGHS(overviewMetrics.lifetimeRevenue) },
          { lifetimeLabel: "Lifetime orders", lifetimeValue: overviewMetrics.lifetimeOrderCount.toLocaleString() },
          { lifetimeLabel: "Active agents", lifetimeValue: overviewMetrics.totalAgents.toLocaleString() },
        ].map(({ lifetimeLabel, lifetimeValue }) => (
          <div key={lifetimeLabel} className="px-5 py-4">
            <p className="text-xs text-muted-foreground">{lifetimeLabel}</p>
            <p className="mt-1 font-display text-lg font-bold tabular-nums text-foreground">{lifetimeValue}</p>
          </div>
        ))}
      </div>
    </div>
  );
}
