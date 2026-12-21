import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";

const SALES_LOOKBACK_DAYS = 30;
const STOREFRONT_LOOKBACK_DAYS = 7;
const PROFIT_EARNING_STATUSES = new Set(["delivered", "processing"]);

export interface AgentSalesOrder {
  id: string;
  recipient_phone: string | null;
  status: string;
  sell_price: number | null;
  agent_profit: number | null;
  created_at: string;
  bundle: { size_label: string | null } | null;
  network: { name: string | null; logo_emoji: string | null } | null;
}

export interface AgentDailySalesPoint {
  dayKey: string;
  dayLabel: string;
  sales: number;
  profit: number;
  orders: number;
}

export interface AgentSalesSummary {
  recentOrders: AgentSalesOrder[];
  dailySeries: AgentDailySalesPoint[];
  todaySales: number;
  todayProfit: number;
  todayOrders: number;
  yesterdaySales: number;
  periodSales: number;
  periodProfit: number;
  periodOrders: number;
  inProgressCount: number;
  failedCount: number;
  salesByNetwork: { networkName: string; sales: number }[];
}

function startOfLocalDay(referenceDate: Date) {
  const dayStart = new Date(referenceDate);
  dayStart.setHours(0, 0, 0, 0);
  return dayStart;
}

function localDayKey(timestamp: Date) {
  return `${timestamp.getFullYear()}-${timestamp.getMonth() + 1}-${timestamp.getDate()}`;
}

/** Live wallet balance, shared by the shell footer and the overview. */
export function useAgentWalletBalance(userId: string | undefined) {
  return useQuery({
    queryKey: ["agent-wallet-balance", userId],
    enabled: !!userId,
    refetchInterval: 30_000,
    queryFn: async () => {
      const { data: walletBalance, error } = await supabase.rpc("get_wallet_balance", { _user_id: userId! });
      if (error) throw error;
      return Number(walletBalance ?? 0);
    },
  });
}

/** Last 30 days of store orders, rolled up for the overview. Failed and refunded orders never count as sales. */
export function useAgentSalesSummary(agentId: string | undefined) {
  return useQuery({
    queryKey: ["agent-sales-summary", agentId],
    enabled: !!agentId,
    refetchInterval: 30_000,
    queryFn: async (): Promise<AgentSalesSummary> => {
      const now = new Date();
      const todayStart = startOfLocalDay(now);
      const periodStart = new Date(todayStart);
      periodStart.setDate(periodStart.getDate() - (SALES_LOOKBACK_DAYS - 1));
      const yesterdayStart = new Date(todayStart);
      yesterdayStart.setDate(yesterdayStart.getDate() - 1);

      const { data: orderRows, error } = await supabase
        .from("orders")
        .select("id, recipient_phone, status, sell_price, agent_profit, created_at, bundle:bundles(size_label), network:networks(name, logo_emoji)")
        .eq("agent_id", agentId!)
        .gte("created_at", periodStart.toISOString())
        .order("created_at", { ascending: false })
        .limit(2000);
      if (error) throw error;

      const periodOrders = (orderRows ?? []) as unknown as AgentSalesOrder[];

      const dailySeries: AgentDailySalesPoint[] = [];
      const dailyPointByKey = new Map<string, AgentDailySalesPoint>();
      for (let dayOffset = SALES_LOOKBACK_DAYS - 1; dayOffset >= 0; dayOffset--) {
        const seriesDay = new Date(todayStart);
        seriesDay.setDate(seriesDay.getDate() - dayOffset);
        const dailyPoint: AgentDailySalesPoint = {
          dayKey: localDayKey(seriesDay),
          dayLabel: seriesDay.toLocaleDateString("en-GH", { day: "numeric", month: "short" }),
          sales: 0,
          profit: 0,
          orders: 0,
        };
        dailySeries.push(dailyPoint);
        dailyPointByKey.set(dailyPoint.dayKey, dailyPoint);
      }

      let todaySales = 0;
      let todayProfit = 0;
      let todayOrders = 0;
      let yesterdaySales = 0;
      let periodSales = 0;
      let periodProfit = 0;
      let countedOrders = 0;
      let inProgressCount = 0;
      let failedCount = 0;
      const salesByNetworkName = new Map<string, number>();

      for (const order of periodOrders) {
        if (order.status === "pending" || order.status === "processing") inProgressCount++;
        if (order.status === "failed") failedCount++;
        if (!PROFIT_EARNING_STATUSES.has(order.status)) continue;

        const orderCreatedAt = new Date(order.created_at);
        const orderSale = Number(order.sell_price ?? 0);
        const orderProfit = Number(order.agent_profit ?? 0);

        periodSales += orderSale;
        periodProfit += orderProfit;
        countedOrders++;

        const dailyPoint = dailyPointByKey.get(localDayKey(orderCreatedAt));
        if (dailyPoint) {
          dailyPoint.sales += orderSale;
          dailyPoint.profit += orderProfit;
          dailyPoint.orders++;
        }

        if (orderCreatedAt >= todayStart) {
          todaySales += orderSale;
          todayProfit += orderProfit;
          todayOrders++;
        } else if (orderCreatedAt >= yesterdayStart) {
          yesterdaySales += orderSale;
        }

        const networkName = order.network?.name ?? "Other";
        salesByNetworkName.set(networkName, (salesByNetworkName.get(networkName) ?? 0) + orderSale);
      }

      return {
        recentOrders: periodOrders.slice(0, 8),
        dailySeries,
        todaySales,
        todayProfit,
        todayOrders,
        yesterdaySales,
        periodSales,
        periodProfit,
        periodOrders: countedOrders,
        inProgressCount,
        failedCount,
        salesByNetwork: [...salesByNetworkName.entries()]
          .map(([networkName, sales]) => ({ networkName, sales }))
          .sort((firstNetwork, secondNetwork) => secondNetwork.sales - firstNetwork.sales),
      };
    },
  });
}

/** Storefront visits and checkouts over the last week. */
export function useAgentStorefrontTraffic(agentId: string | undefined) {
  return useQuery({
    queryKey: ["agent-storefront-traffic", agentId],
    enabled: !!agentId,
    refetchInterval: 60_000,
    queryFn: async () => {
      const windowStart = new Date();
      windowStart.setDate(windowStart.getDate() - STOREFRONT_LOOKBACK_DAYS);
      const { data: analyticsEvents, error } = await supabase
        .from("storefront_analytics")
        .select("event_type, session_token")
        .eq("agent_id", agentId!)
        .gte("created_at", windowStart.toISOString())
        .limit(5000);
      if (error) return { pageViews: 0, uniqueVisitors: 0, checkouts: 0, purchases: 0 };

      const trafficEvents = analyticsEvents ?? [];
      return {
        pageViews: trafficEvents.filter((analyticsEvent) => analyticsEvent.event_type === "page_view").length,
        uniqueVisitors: new Set(trafficEvents.map((analyticsEvent) => analyticsEvent.session_token)).size,
        checkouts: trafficEvents.filter((analyticsEvent) => analyticsEvent.event_type === "checkout_initiated").length,
        purchases: trafficEvents.filter((analyticsEvent) => analyticsEvent.event_type === "payment_success").length,
      };
    },
  });
}
