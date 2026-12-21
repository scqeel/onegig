import { ComponentType, LazyExoticComponent, Suspense, lazy, useEffect } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { Loader2, Store } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ErrorBoundary } from "@/components/ErrorBoundary";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { useStoreBranding } from "@/hooks/useStoreBranding";
import { AgentShell } from "./AgentShell";
import { resolveAgentTab, type AgentTab } from "./agentNavigation";

export type AgentConsoleVariant = "agent" | "sub_agent";

export interface AgentTabProps {
  agentProfile: any;
  userId: string;
  basePath: string;
}

const AGENT_BASE_PATH = "/agent";
const SUB_AGENT_BASE_PATH = "/sub-agent";

// Each tab is its own chunk; the adapter maps the shared props onto the tab's existing props.
function lazyAgentTab<ModuleShape>(
  importTabModule: () => Promise<ModuleShape>,
  renderTab: (tabModule: ModuleShape, tabProps: AgentTabProps) => JSX.Element,
): LazyExoticComponent<ComponentType<AgentTabProps>> {
  return lazy(async () => {
    const tabModule = await importTabModule();
    return { default: (tabProps: AgentTabProps) => renderTab(tabModule, tabProps) };
  });
}

const AGENT_TAB_COMPONENTS: Record<AgentTab, LazyExoticComponent<ComponentType<AgentTabProps>>> = {
  overview: lazyAgentTab(() => import("./tabs/AgentOverviewTab"), (tabModule, tabProps) => (
    <tabModule.AgentOverviewTab agentProfile={tabProps.agentProfile} basePath={tabProps.basePath} />
  )),
  sell: lazyAgentTab(() => import("./tabs/AgentPosTab"), (tabModule, tabProps) => (
    <tabModule.AgentPosTab agentProfile={tabProps.agentProfile} />
  )),
  store: lazyAgentTab(() => import("./tabs/AgentStoreTab"), (tabModule, tabProps) => (
    <tabModule.AgentStoreTab agentProfile={tabProps.agentProfile} userId={tabProps.userId} />
  )),
  pricing: lazyAgentTab(() => import("./tabs/AgentPricingTab"), (tabModule, tabProps) => (
    <tabModule.AgentPricingTab agentProfile={tabProps.agentProfile} userId={tabProps.userId} />
  )),
  settings: lazyAgentTab(() => import("./tabs/AgentSettingsTab"), (tabModule, tabProps) => (
    <tabModule.AgentSettingsTab agentProfile={tabProps.agentProfile} />
  )),
  sales: lazyAgentTab(() => import("./tabs/AgentTransactionsTab"), (tabModule, tabProps) => (
    <tabModule.AgentTransactionsTab agentId={tabProps.agentProfile.id} />
  )),
  customers: lazyAgentTab(() => import("./CustomerCRM"), (tabModule) => <tabModule.CustomerCRM />),
  wallet: lazyAgentTab(() => import("./tabs/AgentWalletTab"), (tabModule, tabProps) => (
    <tabModule.AgentWalletTab userId={tabProps.userId} />
  )),
  sub_agents: lazyAgentTab(() => import("./tabs/AgentSubAgentsTab"), (tabModule, tabProps) => (
    <tabModule.AgentSubAgentsTab agentProfile={tabProps.agentProfile} />
  )),
  marketing: lazyAgentTab(() => import("./tabs/AgentMarketingTab"), (tabModule, tabProps) => (
    <tabModule.AgentMarketingTab agentProfile={tabProps.agentProfile} />
  )),
  leaderboard: lazyAgentTab(() => import("./tabs/AgentLeaderboardTab"), (tabModule, tabProps) => (
    <tabModule.AgentLeaderboardTab agentProfile={tabProps.agentProfile} />
  )),
};

function FullPageSpinner() {
  return (
    <div className="flex min-h-dvh items-center justify-center bg-background">
      <Loader2 className="h-6 w-6 animate-spin text-primary" />
    </div>
  );
}

function TabLoadingPlaceholder() {
  return (
    <div className="space-y-4" aria-busy="true" aria-label="Loading page">
      <div className="grid grid-cols-2 gap-3 md:gap-4 xl:grid-cols-4">
        {Array.from({ length: 4 }).map((_, placeholderIndex) => (
          <div key={placeholderIndex} className="h-28 animate-pulse rounded-xl bg-border/40" />
        ))}
      </div>
      <div className="h-72 animate-pulse rounded-xl bg-border/40" />
    </div>
  );
}

function MissingAgentProfile() {
  return (
    <div className="flex min-h-dvh flex-col items-center justify-center gap-3 bg-background px-6 text-center">
      <span className="flex h-12 w-12 items-center justify-center rounded-xl bg-secondary text-muted-foreground">
        <Store className="h-6 w-6" />
      </span>
      <p className="font-display text-lg font-bold text-foreground">No agent store yet</p>
      <p className="max-w-sm text-sm text-muted-foreground">Your agent account may not be activated yet. Activate it to open your store.</p>
      <Button asChild className="mt-2 rounded-lg">
        <Link to="/dashboard/agent">Activate agent account</Link>
      </Button>
    </div>
  );
}

export function AgentConsole({ variant }: { variant: AgentConsoleVariant }) {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const activeTab = resolveAgentTab(searchParams.get("tab"));
  const basePath = variant === "agent" ? AGENT_BASE_PATH : SUB_AGENT_BASE_PATH;

  const { data: agentProfile, isLoading } = useQuery({
    queryKey: ["my-agent-profile", user?.id],
    enabled: !!user?.id,
    queryFn: async () => {
      const { data: agentProfileRow } = await supabase
        .from("agent_profiles")
        .select("*")
        .eq("user_id", user!.id)
        .maybeSingle();
      return agentProfileRow as any;
    },
  });

  const isSubAgent = !!agentProfile?.parent_agent_id;
  const isOnWrongConsole = !!agentProfile && (variant === "agent" ? isSubAgent : !isSubAgent);

  const { data: parentAgent } = useQuery({
    queryKey: ["parent-agent-profile", agentProfile?.parent_agent_id],
    enabled: variant === "sub_agent" && isSubAgent,
    queryFn: async () => {
      const { data: parentAgentRow } = await supabase
        .from("agent_profiles")
        .select("store_name, store_slug, store_logo_url, store_brand_color")
        .eq("id", agentProfile!.parent_agent_id)
        .maybeSingle();
      return parentAgentRow as any;
    },
  });

  // Sub-agents work under their parent agent's brand colour.
  useStoreBranding({ brandColor: variant === "sub_agent" ? parentAgent?.store_brand_color : null });

  useEffect(() => {
    if (!isOnWrongConsole) return;
    const correctBasePath = isSubAgent ? SUB_AGENT_BASE_PATH : AGENT_BASE_PATH;
    navigate(`${correctBasePath}${window.location.search}`, { replace: true });
  }, [isOnWrongConsole, isSubAgent, navigate]);

  if (isLoading || isOnWrongConsole) return <FullPageSpinner />;
  if (!agentProfile) return <MissingAgentProfile />;

  const ActiveTabComponent = AGENT_TAB_COMPONENTS[activeTab];
  const roleLabel = variant === "sub_agent" ? `Sub-agent · ${parentAgent?.store_name ?? "…"}` : "Agent store";

  return (
    <AgentShell
      store={{ storeName: agentProfile.store_name, storeSlug: agentProfile.store_slug, storeLogoUrl: agentProfile.store_logo_url }}
      basePath={basePath}
      roleLabel={roleLabel}
      activeTab={activeTab}
    >
      <ErrorBoundary key={activeTab}>
        <Suspense fallback={<TabLoadingPlaceholder />}>
          <ActiveTabComponent agentProfile={agentProfile} userId={user!.id} basePath={basePath} />
        </Suspense>
      </ErrorBoundary>
    </AgentShell>
  );
}
