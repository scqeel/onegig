import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { DollarSign, Download, HelpCircle, Percent, RefreshCw, TrendingUp, Users } from "lucide-react";
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";
import { formatGHS } from "@/lib/format";
import { cn } from "@/lib/utils";
import {
  AdminEmptyState,
  AdminPanel,
  AdminSegmentedControl,
  AdminSkeleton,
  AdminStatGrid,
  AdminStatTile,
} from "@/components/admin/ui/AdminUi";

type AnalyticsTimeframe = "7d" | "30d" | "all";
type TrendMeasure = "revenue" | "platformShare" | "orders";

interface DailyFinancials {
  dayKey: string;
  dayLabel: string;
  revenue: number;
  platformShare: number;
  orders: number;
}

const TIMEFRAME_DAY_COUNTS: Record<Exclude<AnalyticsTimeframe, "all">, number> = { "7d": 7, "30d": 30 };

const TIMEFRAME_LABELS: Record<AnalyticsTimeframe, string> = {
  "7d": "last 7 days",
  "30d": "last 30 days",
  all: "all time",
};

const TREND_MEASURE_LABELS: Record<TrendMeasure, string> = {
  revenue: "Gross sales",
  platformShare: "Platform share",
  orders: "Orders",
};

function carrierNameFor(networkName: string) {
  const lowerNetworkName = networkName.toLowerCase();
  if (lowerNetworkName.includes("mtn")) return "MTN";
  if (lowerNetworkName.includes("telecel") || lowerNetworkName.includes("vodafone")) return "Telecel";
  if (lowerNetworkName.includes("airtel") || lowerNetworkName.includes("at")) return "AirtelTigo";
  return "Other";
}

function localDayKey(dateValue: Date) {
  return `${dateValue.getFullYear()}-${String(dateValue.getMonth() + 1).padStart(2, "0")}-${String(dateValue.getDate()).padStart(2, "0")}`;
}

function dayLabelFor(dateValue: Date) {
  return dateValue.toLocaleDateString("en-GB", { day: "numeric", month: "short" });
}

export function AdminAnalyticsTab() {
  const [timeframe, setTimeframe] = useState<AnalyticsTimeframe>("30d");
  const [trendMeasure, setTrendMeasure] = useState<TrendMeasure>("revenue");

  const { data: financials, isLoading, isFetching, refetch } = useQuery({
    queryKey: ["admin-analytics-metrics", timeframe],
    queryFn: async () => {
      // Orders carry no provider (wholesale) cost, so the figures below stop at the platform's share before that cost.
      let ordersQuery = supabase
        .from("orders")
        .select(`
          id, sell_price, agent_profit, parent_agent_profit,
          status, payment_status, created_at,
          network:networks(name)
        `)
        .order("created_at", { ascending: true });

      const windowStart = new Date();
      windowStart.setHours(0, 0, 0, 0);
      if (timeframe !== "all") {
        windowStart.setDate(windowStart.getDate() - (TIMEFRAME_DAY_COUNTS[timeframe] - 1));
        ordersQuery = ordersQuery.gte("created_at", windowStart.toISOString());
      }

      const { data: orderRows, error } = await ordersQuery;
      if (error) throw error;

      const fulfilledOrders = (orderRows ?? []).filter(
        (orderRow: any) => orderRow.payment_status === "paid" || orderRow.status === "delivered",
      );

      // For a fixed window, pre-fill every day so quiet days show as zero instead of disappearing.
      const dailyFinancialsByKey = new Map<string, DailyFinancials>();
      if (timeframe !== "all") {
        for (let dayOffset = 0; dayOffset < TIMEFRAME_DAY_COUNTS[timeframe]; dayOffset++) {
          const windowDay = new Date(windowStart);
          windowDay.setDate(windowDay.getDate() + dayOffset);
          dailyFinancialsByKey.set(localDayKey(windowDay), {
            dayKey: localDayKey(windowDay),
            dayLabel: dayLabelFor(windowDay),
            revenue: 0,
            platformShare: 0,
            orders: 0,
          });
        }
      }

      let grossRevenue = 0;
      let totalAgentProfits = 0;
      let totalParentProfits = 0;
      const salesByCarrier = new Map<string, { carrierName: string; revenue: number; orderCount: number }>();

      for (const fulfilledOrder of fulfilledOrders as any[]) {
        const sellPrice = Number(fulfilledOrder.sell_price || 0);
        const agentProfit = Number(fulfilledOrder.agent_profit || 0);
        const parentProfit = Number(fulfilledOrder.parent_agent_profit || 0);

        grossRevenue += sellPrice;
        totalAgentProfits += agentProfit;
        totalParentProfits += parentProfit;

        const carrierName = carrierNameFor(String(fulfilledOrder.network?.name || ""));
        const carrierSales = salesByCarrier.get(carrierName) ?? { carrierName, revenue: 0, orderCount: 0 };
        carrierSales.revenue += sellPrice;
        carrierSales.orderCount += 1;
        salesByCarrier.set(carrierName, carrierSales);

        const orderDate = new Date(fulfilledOrder.created_at);
        const orderDayKey = localDayKey(orderDate);
        const dayFinancials =
          dailyFinancialsByKey.get(orderDayKey) ??
          { dayKey: orderDayKey, dayLabel: dayLabelFor(orderDate), revenue: 0, platformShare: 0, orders: 0 };
        dayFinancials.revenue += sellPrice;
        dayFinancials.platformShare += Math.max(0, sellPrice - agentProfit - parentProfit);
        dayFinancials.orders += 1;
        dailyFinancialsByKey.set(orderDayKey, dayFinancials);
      }

      const platformShare = grossRevenue - totalAgentProfits - totalParentProfits;

      return {
        grossRevenue,
        totalAgentProfits,
        totalParentProfits,
        platformShare,
        platformSharePercent: grossRevenue > 0 ? (platformShare / grossRevenue) * 100 : 0,
        orderCount: fulfilledOrders.length,
        dailyTrend: Array.from(dailyFinancialsByKey.values()).sort((firstDay, secondDay) => firstDay.dayKey.localeCompare(secondDay.dayKey)),
        carrierBreakdown: Array.from(salesByCarrier.values()).sort((firstCarrier, secondCarrier) => secondCarrier.revenue - firstCarrier.revenue),
      };
    },
  });

  const exportFinancialStatement = () => {
    if (!financials) return;
    const statementRows = [
      ["Metric", "Value (GHS)"],
      ["Gross sales", financials.grossRevenue.toFixed(2)],
      ["Agent direct commissions", financials.totalAgentProfits.toFixed(2)],
      ["Sub-agent override commissions", financials.totalParentProfits.toFixed(2)],
      ["Platform share before provider cost", financials.platformShare.toFixed(2)],
      ["Platform share %", `${financials.platformSharePercent.toFixed(1)}%`],
      ["Fulfilled orders", String(financials.orderCount)],
    ];
    const csvContent = "data:text/csv;charset=utf-8," + statementRows.map((statementRow) => statementRow.join(",")).join("\n");
    const downloadLink = document.createElement("a");
    downloadLink.setAttribute("href", encodeURI(csvContent));
    downloadLink.setAttribute("download", `onegig-financial-statement-${timeframe}.csv`);
    document.body.appendChild(downloadLink);
    downloadLink.click();
    document.body.removeChild(downloadLink);
  };

  const formatTrendValue = (trendValue: number) => (trendMeasure === "orders" ? `${trendValue} orders` : formatGHS(trendValue));
  const largestCarrierRevenue = Math.max(...(financials?.carrierBreakdown ?? []).map((carrierSales) => carrierSales.revenue), 1);

  return (
    <div className="space-y-4 md:space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <AdminSegmentedControl
          ariaLabel="Timeframe"
          value={timeframe}
          onChange={setTimeframe}
          options={[
            { value: "7d", label: "7 days" },
            { value: "30d", label: "30 days" },
            { value: "all", label: "All time" },
          ]}
        />
        <div className="flex gap-2">
          <Button size="sm" variant="outline" onClick={exportFinancialStatement} disabled={!financials} className="h-9 rounded-lg text-xs font-medium">
            <Download className="mr-1.5 h-3.5 w-3.5" /> Export CSV
          </Button>
          <Button size="sm" variant="outline" onClick={() => refetch()} aria-label="Refresh" className="h-9 w-9 rounded-lg p-0">
            <RefreshCw className={cn("h-3.5 w-3.5", isFetching && "animate-spin")} />
          </Button>
        </div>
      </div>

      {isLoading || !financials ? (
        <div className="space-y-4">
          <div className="grid grid-cols-2 gap-4 xl:grid-cols-4">
            {Array.from({ length: 4 }).map((_, placeholderIndex) => <AdminSkeleton key={placeholderIndex} className="h-[106px] rounded-xl" />)}
          </div>
          <AdminSkeleton className="h-[380px] rounded-xl" />
        </div>
      ) : (
        <>
          <AdminStatGrid>
            <AdminStatTile label="Gross sales" value={formatGHS(financials.grossRevenue)} icon={DollarSign} tone="primary" hint={`${financials.orderCount.toLocaleString()} fulfilled orders`} />
            <AdminStatTile
              label="Agent commissions"
              value={formatGHS(financials.totalAgentProfits + financials.totalParentProfits)}
              icon={Users}
              tone="info"
              hint={`${formatGHS(financials.totalParentProfits)} of it sub-agent overrides`}
            />
            <AdminStatTile
              label="Platform share"
              value={formatGHS(financials.platformShare)}
              icon={TrendingUp}
              tone="success"
              hint="Sales minus agent commissions"
            />
            <AdminStatTile
              label="Share of sales"
              value={`${financials.platformSharePercent.toFixed(1)}%`}
              icon={Percent}
              hint={
                <span className="inline-flex items-center gap-1" title="Orders don't record what DataHub or SwiftData charged, so this is before provider cost.">
                  Before provider cost <HelpCircle className="h-3 w-3" />
                </span>
              }
            />
          </AdminStatGrid>

          <div className="grid gap-4 md:gap-5 lg:grid-cols-3">
            <AdminPanel
              title={TREND_MEASURE_LABELS[trendMeasure]}
              description={`Per day, ${TIMEFRAME_LABELS[timeframe]}`}
              className="lg:col-span-2"
              actions={
                <AdminSegmentedControl
                  ariaLabel="Chart measure"
                  value={trendMeasure}
                  onChange={setTrendMeasure}
                  options={[
                    { value: "revenue", label: "Sales" },
                    { value: "platformShare", label: "Platform share" },
                    { value: "orders", label: "Orders" },
                  ]}
                />
              }
            >
              {financials.dailyTrend.length === 0 ? (
                <AdminEmptyState icon={TrendingUp} title="No fulfilled orders in this period" />
              ) : (
                <div className="h-80 px-2 pb-4">
                  <ResponsiveContainer width="100%" height="100%">
                    <AreaChart data={financials.dailyTrend} margin={{ top: 8, right: 16, left: 0, bottom: 0 }}>
                      <defs>
                        <linearGradient id="analyticsTrendFill" x1="0" y1="0" x2="0" y2="1">
                          <stop offset="0%" stopColor="hsl(var(--primary))" stopOpacity={0.2} />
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
                        minTickGap={28}
                        dy={8}
                      />
                      <YAxis
                        axisLine={false}
                        tickLine={false}
                        width={60}
                        allowDecimals={trendMeasure !== "orders"}
                        tick={{ fontSize: 11, fill: "hsl(var(--muted-foreground))" }}
                        tickFormatter={(tickValue: number) => (trendMeasure === "orders" ? String(tickValue) : `₵${tickValue.toLocaleString()}`)}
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
                        formatter={(trendValue: number) => [formatTrendValue(trendValue), TREND_MEASURE_LABELS[trendMeasure]]}
                      />
                      <Area
                        type="monotone"
                        dataKey={trendMeasure}
                        stroke="hsl(var(--primary))"
                        strokeWidth={2}
                        fill="url(#analyticsTrendFill)"
                        activeDot={{ r: 5, strokeWidth: 2, stroke: "hsl(var(--card))", fill: "hsl(var(--primary))" }}
                      />
                    </AreaChart>
                  </ResponsiveContainer>
                </div>
              )}
            </AdminPanel>

            <AdminPanel title="Sales by carrier" description={`Gross sales, ${TIMEFRAME_LABELS[timeframe]}`}>
              {financials.carrierBreakdown.length === 0 ? (
                <AdminEmptyState title="No sales yet" />
              ) : (
                <ul className="space-y-4 px-5 pb-5 pt-1">
                  {financials.carrierBreakdown.map((carrierSales) => (
                    <li key={carrierSales.carrierName}>
                      <div className="mb-1.5 flex items-baseline justify-between gap-2 text-sm">
                        <span className="font-medium text-foreground">{carrierSales.carrierName}</span>
                        <span className="tabular-nums text-muted-foreground">
                          <span className="font-semibold text-foreground">{formatGHS(carrierSales.revenue)}</span>
                          {" · "}
                          {carrierSales.orderCount.toLocaleString()} orders
                        </span>
                      </div>
                      <div className="h-2 overflow-hidden rounded-full bg-secondary">
                        <div
                          className="h-full rounded-full bg-primary"
                          style={{ width: `${Math.max((carrierSales.revenue / largestCarrierRevenue) * 100, 2)}%` }}
                        />
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </AdminPanel>
          </div>
        </>
      )}
    </div>
  );
}
