import { useState } from "react";
import { Link } from "react-router-dom";
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import {
  ArrowDownRight, ArrowRight, ArrowUpRight, Check, CheckCircle2, Circle, Copy, Eye, Megaphone, MessageCircle,
  PiggyBank, Receipt, Signal, TrendingUp, Wallet,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/contexts/AuthContext";
import { useAgentSalesSummary, useAgentStorefrontTraffic, useAgentWalletBalance } from "@/hooks/useAgentTelemetry";
import { formatGHS, timeAgo } from "@/lib/format";
import { cn } from "@/lib/utils";
import {
  AdminEmptyState,
  AdminPanel,
  AdminSegmentedControl,
  AdminSkeleton,
  AdminStatTile,
  AdminStatusBadge,
} from "@/components/admin/ui/AdminUi";
import { agentTabHref } from "@/components/agent/agentNavigation";
import { storefrontUrl } from "@/components/agent/AgentShell";

type TrendMeasure = "sales" | "profit";

interface AgentOverviewTabProps {
  agentProfile: any;
  basePath: string;
}

function percentChange(currentValue: number, previousValue: number) {
  if (previousValue <= 0) return null;
  return ((currentValue - previousValue) / previousValue) * 100;
}

function ChangeHint({ changePercent }: { changePercent: number | null }) {
  if (changePercent === null) return <span>No sales yesterday</span>;
  const isUp = changePercent >= 0;
  const ChangeIcon = isUp ? ArrowUpRight : ArrowDownRight;
  return (
    <span className="inline-flex items-center gap-1">
      <span className={cn("inline-flex items-center font-semibold", isUp ? "text-emerald-600 dark:text-emerald-400" : "text-rose-600 dark:text-rose-400")}>
        <ChangeIcon className="h-3.5 w-3.5" />
        {Math.abs(changePercent).toFixed(0)}%
      </span>
      vs yesterday
    </span>
  );
}

function StoreSetupChecklist({ agentProfile, basePath }: AgentOverviewTabProps) {
  const setupSteps = [
    { label: "Add a store tagline", isDone: !!agentProfile.store_tagline },
    { label: "Add a WhatsApp support number", isDone: !!agentProfile.support_whatsapp },
    { label: "Upload your store logo", isDone: !!agentProfile.store_logo_url },
  ];
  const completedStepCount = setupSteps.filter((setupStep) => setupStep.isDone).length;
  if (completedStepCount === setupSteps.length) return null;

  return (
    <section className="rounded-xl border border-amber-500/30 bg-amber-500/[0.06] p-5">
      <div className="flex flex-col gap-4 md:flex-row md:items-center md:justify-between">
        <div className="min-w-0">
          <p className="text-sm font-semibold text-foreground">
            Finish setting up your store
            <span className="ml-2 text-xs font-medium text-muted-foreground">
              {completedStepCount} of {setupSteps.length} done
            </span>
          </p>
          <ul className="mt-2.5 flex flex-col gap-1.5 sm:flex-row sm:flex-wrap sm:gap-x-5">
            {setupSteps.map((setupStep) => (
              <li key={setupStep.label} className="flex items-center gap-1.5 text-xs">
                {setupStep.isDone ? (
                  <CheckCircle2 className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                ) : (
                  <Circle className="h-4 w-4 text-muted-foreground/60" />
                )}
                <span className={setupStep.isDone ? "text-muted-foreground line-through" : "text-foreground"}>{setupStep.label}</span>
              </li>
            ))}
          </ul>
        </div>
        <Button asChild size="sm" className="h-9 shrink-0 rounded-lg">
          <Link to={agentTabHref(basePath, "settings")}>
            Open store settings <ArrowRight className="ml-1.5 h-3.5 w-3.5" />
          </Link>
        </Button>
      </div>
    </section>
  );
}

function QuickActions({ agentProfile, basePath }: AgentOverviewTabProps) {
  const [hasCopiedLink, setHasCopiedLink] = useState(false);
  const storeLink = storefrontUrl(agentProfile.store_slug);
  const whatsappShareText = encodeURIComponent(`Buy cheap data and airtime from ${agentProfile.store_name}: ${storeLink}`);

  const copyStoreLink = async () => {
    try {
      await navigator.clipboard.writeText(storeLink);
      setHasCopiedLink(true);
      setTimeout(() => setHasCopiedLink(false), 2000);
    } catch {
      setHasCopiedLink(false);
    }
  };

  const actionClassName =
    "flex min-w-0 flex-col items-start gap-2.5 rounded-xl border border-border bg-card p-3.5 text-left transition-colors hover:bg-accent sm:flex-row sm:items-center sm:gap-3 sm:px-4 sm:py-3";

  return (
    <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
      <Link to={agentTabHref(basePath, "sell")} className={cn(actionClassName, "border-primary/30 bg-primary/[0.06] hover:bg-primary/10")}>
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-primary text-primary-foreground">
          <Signal className="h-4 w-4" />
        </span>
        <span className="min-w-0">
          <span className="block truncate text-sm font-semibold text-foreground">Sell now</span>
          <span className="hidden truncate text-xs text-muted-foreground sm:block">Data, airtime, bills</span>
        </span>
      </Link>
      <button type="button" onClick={copyStoreLink} className={actionClassName}>
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-secondary text-foreground">
          {hasCopiedLink ? <Check className="h-4 w-4 text-emerald-600" /> : <Copy className="h-4 w-4" />}
        </span>
        <span className="min-w-0">
          <span className="block truncate text-sm font-semibold text-foreground">{hasCopiedLink ? "Link copied" : "Copy store link"}</span>
          <span className="hidden truncate text-xs text-muted-foreground sm:block">/store/{agentProfile.store_slug}</span>
        </span>
      </button>
      <a href={`https://wa.me/?text=${whatsappShareText}`} target="_blank" rel="noopener noreferrer" className={actionClassName}>
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-secondary text-foreground">
          <MessageCircle className="h-4 w-4" />
        </span>
        <span className="min-w-0">
          <span className="block truncate text-sm font-semibold text-foreground">Share on WhatsApp</span>
          <span className="hidden truncate text-xs text-muted-foreground sm:block">Send your store link</span>
        </span>
      </a>
      <Link to={agentTabHref(basePath, "marketing")} className={actionClassName}>
        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-secondary text-foreground">
          <Megaphone className="h-4 w-4" />
        </span>
        <span className="min-w-0">
          <span className="block truncate text-sm font-semibold text-foreground">Marketing kit</span>
          <span className="hidden truncate text-xs text-muted-foreground sm:block">Flyers and price lists</span>
        </span>
      </Link>
    </div>
  );
}

export function AgentOverviewTab({ agentProfile, basePath }: AgentOverviewTabProps) {
  const { user } = useAuth();
  const [selectedMeasure, setSelectedMeasure] = useState<TrendMeasure>("sales");
  const { data: salesSummary, isLoading: isLoadingSales } = useAgentSalesSummary(agentProfile.id);
  const { data: walletBalance, isLoading: isLoadingWallet } = useAgentWalletBalance(user?.id);
  const { data: storefrontTraffic } = useAgentStorefrontTraffic(agentProfile.id);

  const formatMeasureValue = (measureValue: number) => formatGHS(measureValue);
  const highestNetworkSales = Math.max(1, ...(salesSummary?.salesByNetwork ?? []).map((networkSales) => networkSales.sales));

  return (
    <div className="space-y-4 md:space-y-5">
      <StoreSetupChecklist agentProfile={agentProfile} basePath={basePath} />

      <div className="grid grid-cols-2 gap-3 md:gap-4 xl:grid-cols-4">
        <AdminStatTile
          label="Today's sales"
          value={isLoadingSales ? "…" : formatGHS(salesSummary?.todaySales ?? 0)}
          icon={TrendingUp}
          tone="primary"
          hint={salesSummary ? <ChangeHint changePercent={percentChange(salesSummary.todaySales, salesSummary.yesterdaySales)} /> : undefined}
        />
        <AdminStatTile
          label="Today's profit"
          value={isLoadingSales ? "…" : formatGHS(salesSummary?.todayProfit ?? 0)}
          icon={PiggyBank}
          tone="success"
          hint={salesSummary ? `${salesSummary.todayOrders.toLocaleString()} orders today` : undefined}
        />
        <AdminStatTile
          label="Wallet balance"
          value={isLoadingWallet ? "…" : formatGHS(walletBalance ?? 0)}
          icon={Wallet}
          hint={
            <Link to={agentTabHref(basePath, "wallet")} className="font-semibold text-primary hover:underline">
              Cash out
            </Link>
          }
        />
        <AdminStatTile
          label="Store visitors · 7 days"
          value={(storefrontTraffic?.uniqueVisitors ?? 0).toLocaleString()}
          icon={Eye}
          hint={`${(storefrontTraffic?.purchases ?? 0).toLocaleString()} purchases from ${(storefrontTraffic?.checkouts ?? 0).toLocaleString()} checkouts`}
        />
      </div>

      <QuickActions agentProfile={agentProfile} basePath={basePath} />

      <div className="grid gap-4 md:gap-5 lg:grid-cols-3">
        <AdminPanel
          className="lg:col-span-2"
          title="Last 30 days"
          description={
            salesSummary
              ? `${formatGHS(salesSummary.periodSales)} in sales · ${formatGHS(salesSummary.periodProfit)} profit · failed orders excluded`
              : "Loading…"
          }
          actions={
            <AdminSegmentedControl
              ariaLabel="Chart measure"
              value={selectedMeasure}
              onChange={setSelectedMeasure}
              options={[
                { value: "sales", label: "Sales" },
                { value: "profit", label: "Profit" },
              ]}
            />
          }
        >
          {isLoadingSales ? (
            <div className="px-5 pb-5">
              <AdminSkeleton className="h-64" />
            </div>
          ) : (
            <div className="h-64 px-2 pb-4 md:h-72">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={salesSummary?.dailySeries ?? []} margin={{ top: 8, right: 16, left: 0, bottom: 0 }}>
                  <defs>
                    <linearGradient id="agentTrendFill" x1="0" y1="0" x2="0" y2="1">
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
                    width={52}
                    tick={{ fontSize: 11, fill: "hsl(var(--muted-foreground))" }}
                    tickFormatter={(tickValue: number) => `₵${tickValue.toLocaleString()}`}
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
                    formatter={(measureValue: number) => [formatMeasureValue(measureValue), selectedMeasure === "sales" ? "Sales" : "Profit"]}
                  />
                  <Area
                    type="monotone"
                    dataKey={selectedMeasure}
                    stroke="hsl(var(--primary))"
                    strokeWidth={2}
                    fill="url(#agentTrendFill)"
                    activeDot={{ r: 5, strokeWidth: 2, stroke: "hsl(var(--card))", fill: "hsl(var(--primary))" }}
                  />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          )}
        </AdminPanel>

        <AdminPanel title="Sales by network" description="Last 30 days">
          <div className="space-y-3.5 px-5 pb-5">
            {(salesSummary?.salesByNetwork ?? []).length === 0 ? (
              <p className="py-6 text-center text-xs text-muted-foreground">No sales yet in this period.</p>
            ) : (
              salesSummary!.salesByNetwork.map((networkSales) => (
                <div key={networkSales.networkName}>
                  <div className="mb-1.5 flex items-center justify-between text-xs">
                    <span className="font-medium text-foreground">{networkSales.networkName}</span>
                    <span className="tabular-nums text-muted-foreground">{formatGHS(networkSales.sales)}</span>
                  </div>
                  <div className="h-2 overflow-hidden rounded-full bg-secondary">
                    <div
                      className="h-full rounded-full bg-primary"
                      style={{ width: `${Math.max(2, (networkSales.sales / highestNetworkSales) * 100)}%` }}
                    />
                  </div>
                </div>
              ))
            )}
            {salesSummary && (salesSummary.inProgressCount > 0 || salesSummary.failedCount > 0) && (
              <div className="flex gap-4 border-t border-border pt-3.5 text-xs text-muted-foreground">
                <span>
                  <span className="font-semibold text-foreground">{salesSummary.inProgressCount}</span> in progress
                </span>
                <span>
                  <span className="font-semibold text-foreground">{salesSummary.failedCount}</span> failed
                </span>
              </div>
            )}
          </div>
        </AdminPanel>
      </div>

      <AdminPanel
        divided
        title="Latest orders"
        actions={
          <Button asChild variant="ghost" size="sm" className="h-8 rounded-lg text-xs">
            <Link to={agentTabHref(basePath, "sales")}>
              All sales <ArrowRight className="ml-1.5 h-3.5 w-3.5" />
            </Link>
          </Button>
        }
      >
        {isLoadingSales ? (
          <div className="space-y-2 p-5">
            {Array.from({ length: 4 }).map((_, placeholderIndex) => (
              <AdminSkeleton key={placeholderIndex} className="h-10" />
            ))}
          </div>
        ) : (salesSummary?.recentOrders ?? []).length === 0 ? (
          <AdminEmptyState
            icon={Receipt}
            title="No orders yet"
            description="Share your store link or sell directly to start earning."
            action={
              <Button asChild size="sm" className="h-9 rounded-lg">
                <Link to={agentTabHref(basePath, "sell")}>Make a sale</Link>
              </Button>
            }
          />
        ) : (
          <ul className="divide-y divide-border">
            {salesSummary!.recentOrders.map((recentOrder) => (
              <li key={recentOrder.id} className="flex items-center gap-3 px-5 py-3">
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-secondary text-base leading-none">
                  {recentOrder.network?.logo_emoji ?? "📦"}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium text-foreground">
                    {recentOrder.bundle?.size_label ?? "Order"}{" "}
                    <span className="font-normal text-muted-foreground">· {recentOrder.network?.name ?? "—"}</span>
                  </span>
                  <span className="block font-mono text-xs text-muted-foreground">{recentOrder.recipient_phone}</span>
                </span>
                <span className="hidden sm:block">
                  <AdminStatusBadge status={recentOrder.status} />
                </span>
                <span className="w-24 shrink-0 text-right">
                  <span className="block text-sm font-semibold tabular-nums text-foreground">{formatGHS(recentOrder.sell_price)}</span>
                  <span className="block text-xs text-muted-foreground">{timeAgo(recentOrder.created_at)}</span>
                </span>
              </li>
            ))}
          </ul>
        )}
      </AdminPanel>
    </div>
  );
}
