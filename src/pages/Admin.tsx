import { ComponentType, LazyExoticComponent, Suspense, lazy } from "react";
import { useSearchParams } from "react-router-dom";
import { AdminShell } from "@/components/admin/AdminShell";
import { ErrorBoundary } from "@/components/ErrorBoundary";
import {
  findAdminNavigationItem,
  findAdminNavigationSection,
  isAdminTab,
  type AdminTab,
} from "@/components/admin/adminNavigation";

// Tabs are split into their own chunks so the console only downloads the page being viewed.
function lazyNamedTab<ModuleShape>(
  importTabModule: () => Promise<ModuleShape>,
  exportName: keyof ModuleShape,
): LazyExoticComponent<ComponentType> {
  return lazy(async () => {
    const tabModule = await importTabModule();
    return { default: tabModule[exportName] as unknown as ComponentType };
  });
}

const ADMIN_TAB_COMPONENTS: Record<AdminTab, LazyExoticComponent<ComponentType>> = {
  overview: lazyNamedTab(() => import("@/components/admin/tabs/AdminOverviewTab"), "AdminOverviewTab"),
  analytics: lazyNamedTab(() => import("@/components/admin/tabs/AdminAnalyticsTab"), "AdminAnalyticsTab"),
  orders: lazyNamedTab(() => import("@/components/admin/tabs/AdminOrdersTab"), "AdminOrdersTab"),
  subscriptions: lazyNamedTab(() => import("@/components/admin/tabs/AdminSubscriptionsTab"), "AdminSubscriptionsTab"),
  pricing: lazyNamedTab(() => import("@/components/admin/tabs/AdminPricingTab"), "AdminPricingTab"),
  agents: lazyNamedTab(() => import("@/components/admin/tabs/AdminAgentTreeTab"), "AdminAgentTreeTab"),
  users: lazyNamedTab(() => import("@/components/admin/tabs/AdminUsersTab"), "AdminUsersTab"),
  integrations: lazyNamedTab(() => import("@/components/admin/tabs/AdminIntegrationsTab"), "AdminIntegrationsTab"),
  withdrawals: lazyNamedTab(() => import("@/components/admin/tabs/AdminWithdrawalsTab"), "AdminWithdrawalsTab"),
  commission_audit: lazyNamedTab(() => import("@/components/admin/tabs/AdminCommissionAuditTab"), "AdminCommissionAuditTab"),
  payments: lazyNamedTab(() => import("@/components/admin/tabs/AdminPaymentsTab"), "AdminPaymentsTab"),
  broadcast: lazyNamedTab(() => import("@/components/admin/tabs/AdminBroadcastTab"), "AdminBroadcastTab"),
  marketing: lazyNamedTab(() => import("@/components/admin/tabs/AdminMarketingTab"), "AdminMarketingTab"),
  coupons: lazyNamedTab(() => import("@/components/admin/tabs/AdminCouponsTab"), "AdminCouponsTab"),
  tournaments: lazyNamedTab(() => import("@/components/admin/tabs/AdminTournamentsTab"), "AdminTournamentsTab"),
  audit: lazyNamedTab(() => import("@/components/admin/tabs/AdminAuditLogsTab"), "AdminAuditLogsTab"),
  settings: lazyNamedTab(() => import("@/components/admin/tabs/AdminSettingsTab"), "AdminSettingsTab"),
};

function AdminTabLoadingPlaceholder() {
  return (
    <div className="space-y-4" aria-busy="true" aria-label="Loading page">
      <div className="grid grid-cols-2 gap-4 xl:grid-cols-4">
        {Array.from({ length: 4 }).map((_, placeholderIndex) => (
          <div key={placeholderIndex} className="h-28 animate-pulse rounded-xl bg-border/40" />
        ))}
      </div>
      <div className="h-80 animate-pulse rounded-xl bg-border/40" />
    </div>
  );
}

export default function AdminPage() {
  const [searchParams] = useSearchParams();
  const requestedTab = searchParams.get("tab");
  const activeTab: AdminTab = isAdminTab(requestedTab) ? requestedTab : "overview";

  const activeNavigationItem = findAdminNavigationItem(activeTab);
  const activeNavigationSection = findAdminNavigationSection(activeTab);
  const ActiveTabComponent = ADMIN_TAB_COMPONENTS[activeTab];

  return (
    <AdminShell
      sectionTitle={activeNavigationSection.sectionTitle}
      pageTitle={activeNavigationItem.label}
      pageDescription={activeNavigationItem.description}
    >
      {/* Keyed by tab so an error in one page resets when the admin moves to another. */}
      <ErrorBoundary key={activeTab}>
        <Suspense fallback={<AdminTabLoadingPlaceholder />}>
          <div className="animate-in fade-in duration-200">
            <ActiveTabComponent />
          </div>
        </Suspense>
      </ErrorBoundary>
    </AdminShell>
  );
}
