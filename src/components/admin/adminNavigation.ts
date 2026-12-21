import type { LucideIcon } from "lucide-react";
import {
  Activity, BarChart3, Cog, DollarSign, Gift, GitBranch, Globe2,
  Megaphone, RefreshCw, Scale, Settings, ShoppingCart, Terminal, Trophy, Users,
  Wallet, Zap,
} from "lucide-react";

export type AdminTab =
  | "overview" | "analytics"
  | "orders" | "subscriptions" | "pricing"
  | "agents" | "users"
  | "integrations" | "withdrawals" | "commission_audit" | "payments"
  | "broadcast" | "marketing" | "coupons" | "tournaments"
  | "audit" | "settings";

/** Live counters that can be attached to a navigation item as a badge. */
export type AdminAttentionCounter = "pendingOrders" | "pendingWithdrawals";

export interface AdminNavigationItem {
  value: AdminTab;
  label: string;
  description: string;
  icon: LucideIcon;
  /** Extra words the command palette matches against. */
  searchKeywords?: string[];
  attentionCounter?: AdminAttentionCounter;
}

export interface AdminNavigationSection {
  sectionTitle: string;
  items: AdminNavigationItem[];
}

export const ADMIN_NAVIGATION_SECTIONS: AdminNavigationSection[] = [
  {
    sectionTitle: "Command Center",
    items: [
      {
        value: "overview",
        label: "Overview",
        description: "Today's pulse: revenue, orders, delivery health and what needs your attention.",
        icon: Activity,
        searchKeywords: ["home", "dashboard", "summary"],
      },
      {
        value: "analytics",
        label: "Profit & Telemetry",
        description: "Margins, cost of goods and sales trends across every network.",
        icon: BarChart3,
        searchKeywords: ["profit", "margin", "charts", "reports"],
      },
    ],
  },
  {
    sectionTitle: "Operations",
    items: [
      {
        value: "orders",
        label: "Orders",
        description: "Search, retry, refund and batch-sync every data and airtime order.",
        icon: ShoppingCart,
        searchKeywords: ["batch", "sync", "retry", "refund"],
        attentionCounter: "pendingOrders",
      },
      {
        value: "subscriptions",
        label: "MoMo Subscriptions",
        description: "Recurring mobile money bundle subscriptions and their renewal state.",
        icon: RefreshCw,
        searchKeywords: ["momo", "recurring", "renewal"],
      },
      {
        value: "pricing",
        label: "Carrier Bundles",
        description: "Bundle catalogue, cost prices and selling prices per network and tier.",
        icon: Cog,
        searchKeywords: ["price", "bundles", "mtn", "telecel", "airteltigo"],
      },
    ],
  },
  {
    sectionTitle: "People",
    items: [
      {
        value: "agents",
        label: "Agent Network",
        description: "Agent downline tree, parent links and sub-agent hierarchy.",
        icon: GitBranch,
        searchKeywords: ["downline", "tree", "sub-agent"],
      },
      {
        value: "users",
        label: "User Directory",
        description: "Every account on the platform, their roles, wallets and status.",
        icon: Users,
        searchKeywords: ["accounts", "customers", "roles", "wallet"],
      },
    ],
  },
  {
    sectionTitle: "Finance",
    items: [
      {
        value: "withdrawals",
        label: "Agent Payouts",
        description: "Approve or reject agent MoMo withdrawal requests.",
        icon: Wallet,
        searchKeywords: ["withdrawals", "payout", "momo"],
        attentionCounter: "pendingWithdrawals",
      },
      {
        value: "commission_audit",
        label: "Commission Audit",
        description: "Ledger audit of agent profits and commission credits.",
        icon: Scale,
        searchKeywords: ["ledger", "profit", "commission"],
      },
      {
        value: "payments",
        label: "Payment Gateways",
        description: "Incoming payments, gateway status and reconciliation.",
        icon: DollarSign,
        searchKeywords: ["paystack", "gateway", "transactions"],
      },
      {
        value: "integrations",
        label: "Provider Switchboard",
        description: "Data provider routing, API keys, balances and failover.",
        icon: Globe2,
        searchKeywords: ["datahub", "swiftdata", "provider", "api", "failover"],
      },
    ],
  },
  {
    sectionTitle: "Growth",
    items: [
      {
        value: "broadcast",
        label: "Broadcast Studio",
        description: "Send SMS and in-app announcements to users and agents.",
        icon: Megaphone,
        searchKeywords: ["sms", "announcement", "notify"],
      },
      {
        value: "marketing",
        label: "Store Campaigns",
        description: "Storefront campaigns and promotional placements.",
        icon: Zap,
        searchKeywords: ["campaign", "promo", "store"],
      },
      {
        value: "coupons",
        label: "Promo Coupons",
        description: "Create and manage discount coupon codes.",
        icon: Gift,
        searchKeywords: ["discount", "code", "voucher"],
      },
      {
        value: "tournaments",
        label: "Spar Tournaments",
        description: "Spar game tournaments, challenges and win levels.",
        icon: Trophy,
        searchKeywords: ["spar", "game", "leaderboard"],
      },
    ],
  },
  {
    sectionTitle: "System",
    items: [
      {
        value: "audit",
        label: "Webhook Audit",
        description: "Stream of incoming webhooks and system events.",
        icon: Terminal,
        searchKeywords: ["logs", "webhook", "events"],
      },
      {
        value: "settings",
        label: "Platform Settings",
        description: "Global platform configuration, notices and support contacts.",
        icon: Settings,
        searchKeywords: ["config", "notice", "support"],
      },
    ],
  },
];

export const ALL_ADMIN_NAVIGATION_ITEMS: AdminNavigationItem[] =
  ADMIN_NAVIGATION_SECTIONS.flatMap((section) => section.items);

export function isAdminTab(candidateValue: string | null): candidateValue is AdminTab {
  return ALL_ADMIN_NAVIGATION_ITEMS.some((item) => item.value === candidateValue);
}

export function findAdminNavigationItem(tabValue: AdminTab): AdminNavigationItem {
  return ALL_ADMIN_NAVIGATION_ITEMS.find((item) => item.value === tabValue) ?? ALL_ADMIN_NAVIGATION_ITEMS[0];
}

export function findAdminNavigationSection(tabValue: AdminTab): AdminNavigationSection {
  return (
    ADMIN_NAVIGATION_SECTIONS.find((section) => section.items.some((item) => item.value === tabValue)) ??
    ADMIN_NAVIGATION_SECTIONS[0]
  );
}

export function adminTabHref(tabValue: AdminTab): string {
  return tabValue === "overview" ? "/admin" : `/admin?tab=${tabValue}`;
}
