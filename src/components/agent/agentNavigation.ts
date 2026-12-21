import type { LucideIcon } from "lucide-react";
import {
  LayoutDashboard, Megaphone, Network, Palette, Receipt, Settings2, Signal, Tag, Trophy, Users, Wallet,
} from "lucide-react";

export type AgentTab =
  | "overview"
  | "sell"
  | "store"
  | "pricing"
  | "settings"
  | "sales"
  | "customers"
  | "wallet"
  | "sub_agents"
  | "marketing"
  | "leaderboard";

export interface AgentNavigationItem {
  value: AgentTab;
  label: string;
  /** Label for the phone bottom bar, when the item is pinned there. */
  shortLabel?: string;
  description: string;
  icon: LucideIcon;
  searchKeywords?: string[];
}

export interface AgentNavigationSection {
  sectionTitle: string;
  items: AgentNavigationItem[];
}

export const AGENT_NAVIGATION_SECTIONS: AgentNavigationSection[] = [
  {
    sectionTitle: "Home",
    items: [
      { value: "overview", label: "Overview", shortLabel: "Home", description: "Today's sales, profit and wallet at a glance", icon: LayoutDashboard, searchKeywords: ["home", "dashboard", "summary"] },
      { value: "sell", label: "Sell", shortLabel: "Sell", description: "Sell data, airtime and bills to a customer", icon: Signal, searchKeywords: ["pos", "buy", "data", "airtime", "bills"] },
    ],
  },
  {
    sectionTitle: "Store",
    items: [
      { value: "store", label: "My Store", shortLabel: "Store", description: "Storefront link, visits, bundles and coupons", icon: Palette, searchKeywords: ["storefront", "coupons", "link", "share"] },
      { value: "pricing", label: "Pricing & Profit", description: "Your selling price and profit per bundle", icon: Tag, searchKeywords: ["prices", "margin", "markup"] },
      { value: "settings", label: "Store Settings", description: "Name, branding, support contacts and theme", icon: Settings2, searchKeywords: ["logo", "colour", "whatsapp", "tagline"] },
    ],
  },
  {
    sectionTitle: "Business",
    items: [
      { value: "sales", label: "Sales", shortLabel: "Sales", description: "Every order placed through your store", icon: Receipt, searchKeywords: ["transactions", "orders", "history"] },
      { value: "customers", label: "Customers", description: "Your buyers, their spend and messages", icon: Users, searchKeywords: ["crm", "buyers", "contacts"] },
      { value: "wallet", label: "Wallet & Cashout", shortLabel: "Wallet", description: "Balance, earnings and MoMo withdrawals", icon: Wallet, searchKeywords: ["withdraw", "momo", "balance", "earnings"] },
      { value: "sub_agents", label: "Sub-Agents", description: "Agents under you and their wholesale prices", icon: Network, searchKeywords: ["team", "downline", "resellers"] },
    ],
  },
  {
    sectionTitle: "Grow",
    items: [
      { value: "marketing", label: "Marketing Kit", description: "Flyers, captions and price lists to share", icon: Megaphone, searchKeywords: ["flyer", "whatsapp", "status", "promo"] },
      { value: "leaderboard", label: "Leaderboard", description: "Top agents this period", icon: Trophy, searchKeywords: ["ranking", "top"] },
    ],
  },
];

export const ALL_AGENT_NAVIGATION_ITEMS = AGENT_NAVIGATION_SECTIONS.flatMap((navigationSection) => navigationSection.items);

/** Tabs pinned to the phone bottom bar, in order. Everything else lives behind "More". */
export const AGENT_BOTTOM_BAR_TABS: AgentTab[] = ["overview", "sell", "sales", "wallet"];

/** Old tab names from links and bookmarks made before the redesign. */
const LEGACY_AGENT_TAB_ALIASES: Record<string, AgentTab> = {
  buy: "sell",
  transactions: "sales",
  withdrawals: "wallet",
};

export function resolveAgentTab(requestedTab: string | null | undefined): AgentTab {
  if (!requestedTab) return "overview";
  if (ALL_AGENT_NAVIGATION_ITEMS.some((navigationItem) => navigationItem.value === requestedTab)) {
    return requestedTab as AgentTab;
  }
  return LEGACY_AGENT_TAB_ALIASES[requestedTab] ?? "overview";
}

export function findAgentNavigationItem(tab: AgentTab) {
  return ALL_AGENT_NAVIGATION_ITEMS.find((navigationItem) => navigationItem.value === tab);
}

export function findAgentNavigationSection(tab: AgentTab) {
  return AGENT_NAVIGATION_SECTIONS.find((navigationSection) =>
    navigationSection.items.some((navigationItem) => navigationItem.value === tab),
  );
}

/** Builds a dashboard link for a tab; `basePath` is "/agent" or "/sub-agent". */
export function agentTabHref(basePath: string, tab: AgentTab) {
  return tab === "overview" ? basePath : `${basePath}?tab=${tab}`;
}
