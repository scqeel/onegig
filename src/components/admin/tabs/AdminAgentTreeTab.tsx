import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ChevronRight, ExternalLink, GitBranch, Network, Store, Users } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { formatGHS, timeAgo } from "@/lib/format";
import { cn } from "@/lib/utils";
import {
  AdminBadge,
  AdminEmptyState,
  AdminListSkeleton,
  AdminPanel,
  AdminSearchInput,
  AdminStatGrid,
  AdminStatTile,
} from "@/components/admin/ui/AdminUi";

interface AgentSalesMetrics {
  grossSales: number;
  directProfit: number;
  downlineOverrides: number;
  orderCount: number;
}

interface AgentNode {
  id: string;
  user_id: string;
  store_name: string;
  store_slug: string;
  support_phone: string | null;
  parent_agent_id: string | null;
  created_at: string;
  ownerName?: string;
  metrics: AgentSalesMetrics;
}

interface MasterAgentNode extends AgentNode {
  subAgents: AgentNode[];
}

const EMPTY_SALES_METRICS: AgentSalesMetrics = { grossSales: 0, directProfit: 0, downlineOverrides: 0, orderCount: 0 };

function agentMatchesSearch(agentNode: AgentNode, normalizedSearch: string) {
  return [agentNode.store_name, agentNode.store_slug, agentNode.support_phone, agentNode.ownerName].some((fieldValue) =>
    String(fieldValue ?? "").toLowerCase().includes(normalizedSearch),
  );
}

function StoreLink({ storeSlug }: { storeSlug: string }) {
  return (
    <a
      href={`/store/${storeSlug}`}
      target="_blank"
      rel="noreferrer"
      className="inline-flex items-center gap-1 font-mono text-xs text-primary hover:underline"
    >
      /store/{storeSlug}
      <ExternalLink className="h-3 w-3 opacity-60" />
    </a>
  );
}

function MetricColumn({ label, value, className }: { label: string; value: string; className?: string }) {
  return (
    <div className="min-w-[88px] text-right">
      <span className="block text-[11px] text-muted-foreground">{label}</span>
      <span className={cn("block text-sm font-semibold tabular-nums text-foreground", className)}>{value}</span>
    </div>
  );
}

export function AdminAgentTreeTab() {
  const [searchText, setSearchText] = useState("");
  const [expandedMasterIds, setExpandedMasterIds] = useState<Record<string, boolean>>({});

  const toggleMasterExpanded = (masterAgentId: string) => {
    setExpandedMasterIds((previousState) => ({ ...previousState, [masterAgentId]: !previousState[masterAgentId] }));
  };

  const { data: agentNetwork, isLoading } = useQuery({
    queryKey: ["admin-agent-tree"],
    queryFn: async () => {
      const { data: agentRows, error } = await supabase
        .from("agent_profiles")
        .select("id, user_id, store_name, store_slug, support_phone, parent_agent_id, created_at")
        .order("created_at", { ascending: false });

      if (error) throw error;

      const ownerIds = [...new Set((agentRows ?? []).map((agentRow) => agentRow.user_id).filter(Boolean))];
      const ownerNameById: Record<string, string> = {};
      if (ownerIds.length > 0) {
        const { data: ownerProfiles } = await supabase.from("profiles").select("id, full_name").in("id", ownerIds);
        (ownerProfiles ?? []).forEach((ownerProfile) => {
          ownerNameById[ownerProfile.id] = ownerProfile.full_name;
        });
      }

      const { data: completedOrders } = await supabase
        .from("orders")
        .select("agent_id, sell_price, agent_profit, parent_agent_profit, status")
        .in("status", ["delivered", "processing"]);

      const salesByAgentId: Record<string, AgentSalesMetrics> = {};
      (completedOrders ?? []).forEach((orderRow: any) => {
        if (!orderRow.agent_id) return;
        const agentMetrics = (salesByAgentId[orderRow.agent_id] ??= { ...EMPTY_SALES_METRICS });
        agentMetrics.grossSales += Number(orderRow.sell_price || 0);
        agentMetrics.directProfit += Number(orderRow.agent_profit || 0);
        agentMetrics.downlineOverrides += Number(orderRow.parent_agent_profit || 0);
        agentMetrics.orderCount += 1;
      });

      const allAgentNodes: AgentNode[] = (agentRows ?? []).map((agentRow) => ({
        ...agentRow,
        ownerName: ownerNameById[agentRow.user_id],
        metrics: salesByAgentId[agentRow.id] ?? EMPTY_SALES_METRICS,
      }));

      const masterAgents = allAgentNodes.filter((agentNode) => !agentNode.parent_agent_id);
      const subAgents = allAgentNodes.filter((agentNode) => !!agentNode.parent_agent_id);
      const masterTree: MasterAgentNode[] = masterAgents.map((masterAgent) => ({
        ...masterAgent,
        subAgents: subAgents.filter((subAgent) => subAgent.parent_agent_id === masterAgent.id),
      }));

      return {
        masterTree,
        totalAgentCount: allAgentNodes.length,
        masterAgentCount: masterAgents.length,
        subAgentCount: subAgents.length,
      };
    },
  });

  if (isLoading) return <AdminListSkeleton rowCount={6} />;

  const normalizedSearch = searchText.trim().toLowerCase();
  const visibleMasters = (agentNetwork?.masterTree ?? []).filter(
    (masterAgent) =>
      !normalizedSearch ||
      agentMatchesSearch(masterAgent, normalizedSearch) ||
      masterAgent.subAgents.some((subAgent) => agentMatchesSearch(subAgent, normalizedSearch)),
  );
  const averageSubAgentsPerMaster = agentNetwork?.masterAgentCount
    ? (agentNetwork.subAgentCount / agentNetwork.masterAgentCount).toFixed(1)
    : "0.0";

  return (
    <div className="space-y-4 md:space-y-5">
      <AdminStatGrid>
        <AdminStatTile label="All agents" value={(agentNetwork?.totalAgentCount ?? 0).toLocaleString()} icon={Users} />
        <AdminStatTile label="Master stores" value={(agentNetwork?.masterAgentCount ?? 0).toLocaleString()} icon={Store} tone="primary" hint="Top-level agents" />
        <AdminStatTile label="Sub-agents" value={(agentNetwork?.subAgentCount ?? 0).toLocaleString()} icon={GitBranch} tone="info" hint="Recruited by a master" />
        <AdminStatTile label="Sub-agents per master" value={`${averageSubAgentsPerMaster}×`} icon={Network} tone="success" hint="Average downline size" />
      </AdminStatGrid>

      <AdminPanel
        divided
        title="Agent hierarchy"
        description="Expand a master store to see its sub-agents and their sales."
        actions={<AdminSearchInput value={searchText} onChange={setSearchText} placeholder="Store, slug, owner, phone…" />}
      >
        {visibleMasters.length === 0 ? (
          <AdminEmptyState icon={GitBranch} title={searchText ? "No agents match your search" : "No agents yet"} />
        ) : (
          <ul className="divide-y divide-border">
            {visibleMasters.map((masterAgent) => {
              const isExpanded = !!expandedMasterIds[masterAgent.id];
              const hasSubAgents = masterAgent.subAgents.length > 0;

              return (
                <li key={masterAgent.id}>
                  <div className="flex flex-col gap-3 px-5 py-4 lg:flex-row lg:items-center lg:justify-between">
                    <div className="flex min-w-0 items-center gap-3">
                      <button
                        type="button"
                        onClick={() => toggleMasterExpanded(masterAgent.id)}
                        disabled={!hasSubAgents}
                        aria-expanded={isExpanded}
                        aria-label={isExpanded ? "Hide sub-agents" : "Show sub-agents"}
                        className={cn(
                          "flex h-7 w-7 shrink-0 items-center justify-center rounded-md transition-colors",
                          hasSubAgents ? "text-foreground hover:bg-secondary" : "cursor-default text-muted-foreground/30",
                        )}
                      >
                        <ChevronRight className={cn("h-4 w-4 transition-transform", isExpanded && "rotate-90")} />
                      </button>
                      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
                        <Store className="h-4 w-4" />
                      </span>
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="truncate text-sm font-semibold text-foreground">{masterAgent.store_name || "Unnamed store"}</span>
                          <StoreLink storeSlug={masterAgent.store_slug} />
                        </div>
                        <p className="mt-0.5 text-xs text-muted-foreground">
                          {masterAgent.ownerName || masterAgent.support_phone || "Unknown owner"} · joined {timeAgo(masterAgent.created_at)}
                        </p>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-x-6 gap-y-2 pl-[76px] lg:pl-0">
                      <MetricColumn label="Sales" value={formatGHS(masterAgent.metrics.grossSales)} />
                      <MetricColumn label="Direct profit" value={formatGHS(masterAgent.metrics.directProfit)} className="text-emerald-600 dark:text-emerald-400" />
                      <MetricColumn label="Downline bonus" value={formatGHS(masterAgent.metrics.downlineOverrides)} />
                      <AdminBadge tone={hasSubAgents ? "info" : "neutral"}>
                        <GitBranch className="h-3 w-3" />
                        {masterAgent.subAgents.length} sub-agent{masterAgent.subAgents.length === 1 ? "" : "s"}
                      </AdminBadge>
                    </div>
                  </div>

                  {isExpanded && hasSubAgents && (
                    <ul className="border-t border-border bg-secondary/30 py-2 pl-[88px] pr-5">
                      {masterAgent.subAgents.map((subAgent) => (
                        <li key={subAgent.id} className="flex items-center justify-between gap-4 border-l-2 border-border py-2 pl-4">
                          <div className="min-w-0">
                            <p className="truncate text-sm font-medium text-foreground">{subAgent.store_name}</p>
                            <p className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                              <StoreLink storeSlug={subAgent.store_slug} />
                              {subAgent.support_phone && <span className="font-mono">{subAgent.support_phone}</span>}
                            </p>
                          </div>
                          <div className="shrink-0 text-right">
                            <span className="block text-sm font-semibold tabular-nums text-foreground">{formatGHS(subAgent.metrics.grossSales)}</span>
                            <span className="block text-xs text-muted-foreground">{subAgent.metrics.orderCount} sales</span>
                          </div>
                        </li>
                      ))}
                    </ul>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </AdminPanel>
    </div>
  );
}
