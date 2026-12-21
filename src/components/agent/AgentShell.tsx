import { ReactNode, useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useTheme } from "next-themes";
import { useQueryClient } from "@tanstack/react-query";
import {
  ArrowLeft, Bell, Check, ChevronRight, ChevronsLeft, ChevronsRight, Copy, ExternalLink, Gift, LogOut, Menu,
  Moon, MoreHorizontal, RefreshCw, Search, Shield, Sun, User,
} from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet";
import {
  CommandDialog, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList, CommandSeparator,
} from "@/components/ui/command";
import { useAuth } from "@/contexts/AuthContext";
import { useUnreadNotifications } from "@/hooks/useNotifications";
import { useAgentWalletBalance } from "@/hooks/useAgentTelemetry";
import { formatGHS } from "@/lib/format";
import { safeLocalStorageGet, safeLocalStorageSet } from "@/lib/safeStorage";
import { cn } from "@/lib/utils";
import {
  AGENT_BOTTOM_BAR_TABS,
  AGENT_NAVIGATION_SECTIONS,
  agentTabHref,
  findAgentNavigationItem,
  type AgentNavigationItem,
  type AgentTab,
} from "./agentNavigation";

const SIDEBAR_COLLAPSED_STORAGE_KEY = "agent_sidebar_collapsed";

const ACCOUNT_LINKS = [
  { label: "Refer & Earn", to: "/dashboard/referrals", icon: Gift },
  { label: "My Profile", to: "/dashboard/profile", icon: User },
  { label: "Back to site", to: "/", icon: ArrowLeft },
];

export interface AgentShellStore {
  storeName: string;
  storeSlug: string;
  storeLogoUrl?: string | null;
}

export function storefrontUrl(storeSlug: string) {
  return `${window.location.origin}/store/${storeSlug}`;
}

function StoreIdentity({ store, roleLabel, isCollapsed }: { store: AgentShellStore; roleLabel: string; isCollapsed: boolean }) {
  const storeInitial = store.storeName?.[0]?.toUpperCase() ?? "A";
  return (
    <div className={cn("flex min-w-0 items-center gap-2.5", isCollapsed && "justify-center")}>
      {store.storeLogoUrl ? (
        <img src={store.storeLogoUrl} alt="" className="h-8 w-8 shrink-0 rounded-lg border border-border object-cover" />
      ) : (
        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-primary font-display text-sm font-bold text-primary-foreground">
          {storeInitial}
        </span>
      )}
      {!isCollapsed && (
        <span className="min-w-0 leading-tight">
          <span className="block truncate font-display text-sm font-bold text-foreground">{store.storeName}</span>
          <span className="block truncate text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">{roleLabel}</span>
        </span>
      )}
    </div>
  );
}

interface SidebarNavigationProps {
  basePath: string;
  activeTab: AgentTab;
  isCollapsed: boolean;
  onNavigate?: () => void;
}

function SidebarNavigation({ basePath, activeTab, isCollapsed, onNavigate }: SidebarNavigationProps) {
  const navigationLinkClassName = (isActive: boolean) =>
    cn(
      "group relative flex items-center gap-3 rounded-lg px-2.5 py-2 text-[13px] font-medium transition-colors",
      isCollapsed && "justify-center px-0",
      isActive ? "bg-primary/10 text-primary" : "text-muted-foreground hover:bg-accent hover:text-foreground",
    );

  const renderNavigationLink = (navigationItem: AgentNavigationItem) => {
    const ItemIcon = navigationItem.icon;
    const isActive = activeTab === navigationItem.value;
    return (
      <Link
        key={navigationItem.value}
        to={agentTabHref(basePath, navigationItem.value)}
        onClick={onNavigate}
        aria-current={isActive ? "page" : undefined}
        title={isCollapsed ? navigationItem.label : undefined}
        className={navigationLinkClassName(isActive)}
      >
        {isActive && !isCollapsed && <span className="absolute -left-3 top-1/2 h-5 w-1 -translate-y-1/2 rounded-r-full bg-primary" />}
        <ItemIcon className="h-4 w-4 shrink-0" />
        {!isCollapsed && <span className="truncate">{navigationItem.label}</span>}
      </Link>
    );
  };

  return (
    <nav className="space-y-5">
      {AGENT_NAVIGATION_SECTIONS.map((navigationSection) => (
        <div key={navigationSection.sectionTitle}>
          {isCollapsed ? (
            <div className="mx-auto mb-2 h-px w-6 bg-border" />
          ) : (
            <p className="mb-1.5 px-2.5 text-[10px] font-bold uppercase tracking-[0.12em] text-muted-foreground/70">
              {navigationSection.sectionTitle}
            </p>
          )}
          <div className="space-y-0.5">{navigationSection.items.map(renderNavigationLink)}</div>
        </div>
      ))}
      <div>
        {isCollapsed ? (
          <div className="mx-auto mb-2 h-px w-6 bg-border" />
        ) : (
          <p className="mb-1.5 px-2.5 text-[10px] font-bold uppercase tracking-[0.12em] text-muted-foreground/70">Account</p>
        )}
        <div className="space-y-0.5">
          {ACCOUNT_LINKS.map((accountLink) => (
            <Link
              key={accountLink.to}
              to={accountLink.to}
              onClick={onNavigate}
              title={isCollapsed ? accountLink.label : undefined}
              className={navigationLinkClassName(false)}
            >
              <accountLink.icon className="h-4 w-4 shrink-0" />
              {!isCollapsed && <span className="truncate">{accountLink.label}</span>}
            </Link>
          ))}
        </div>
      </div>
    </nav>
  );
}

function WalletSummaryCard({ basePath, onNavigate }: { basePath: string; onNavigate?: () => void }) {
  const { user } = useAuth();
  const { data: walletBalance, isLoading } = useAgentWalletBalance(user?.id);
  return (
    <Link
      to={agentTabHref(basePath, "wallet")}
      onClick={onNavigate}
      className="block rounded-lg border border-border bg-background px-3 py-2.5 transition-colors hover:bg-accent"
    >
      <span className="block text-[10px] font-bold uppercase tracking-[0.12em] text-muted-foreground">Wallet balance</span>
      <span className="mt-0.5 flex items-center justify-between gap-2">
        <span className="font-display text-base font-bold tabular-nums text-foreground">
          {isLoading ? "…" : formatGHS(walletBalance ?? 0)}
        </span>
        <span className="text-[11px] font-semibold text-primary">Cash out</span>
      </span>
    </Link>
  );
}

function CopyStoreLinkButton({ storeSlug, className }: { storeSlug: string; className?: string }) {
  const [hasCopied, setHasCopied] = useState(false);
  const copyStoreLink = async () => {
    try {
      await navigator.clipboard.writeText(storefrontUrl(storeSlug));
      setHasCopied(true);
      setTimeout(() => setHasCopied(false), 2000);
    } catch {
      setHasCopied(false);
    }
  };
  return (
    <button
      type="button"
      onClick={copyStoreLink}
      aria-label="Copy store link"
      title="Copy store link"
      className={cn(
        "flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-accent hover:text-foreground",
        className,
      )}
    >
      {hasCopied ? <Check className="h-4 w-4 text-emerald-600" /> : <Copy className="h-4 w-4" />}
    </button>
  );
}

function SignedInAgentCard({ isCollapsed }: { isCollapsed: boolean }) {
  const { profile, user, signOut } = useAuth();
  const navigate = useNavigate();
  const displayName = profile?.full_name || profile?.username || "Agent";
  const displayContact = profile?.phone || profile?.email || user?.email || "";
  const nameInitials = displayName
    .split(/\s+/)
    .map((namePart) => namePart[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();

  const handleSignOut = async () => {
    await signOut();
    navigate("/auth");
  };

  return (
    <div className={cn("flex items-center gap-2.5", isCollapsed && "flex-col")}>
      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-secondary text-[11px] font-bold text-foreground">
        {nameInitials}
      </span>
      {!isCollapsed && (
        <span className="min-w-0 flex-1 leading-tight">
          <span className="block truncate text-xs font-semibold text-foreground">{displayName}</span>
          <span className="block truncate text-[11px] text-muted-foreground">{displayContact}</span>
        </span>
      )}
      <button
        type="button"
        onClick={handleSignOut}
        aria-label="Sign out"
        title="Sign out"
        className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
      >
        <LogOut className="h-4 w-4" />
      </button>
    </div>
  );
}

function ThemeSwitchButton() {
  const { resolvedTheme, setTheme } = useTheme();
  const isDarkTheme = resolvedTheme === "dark";
  return (
    <button
      type="button"
      onClick={() => setTheme(isDarkTheme ? "light" : "dark")}
      aria-label={isDarkTheme ? "Switch to light theme" : "Switch to dark theme"}
      className="hidden h-9 w-9 items-center justify-center rounded-lg border border-border bg-card text-muted-foreground transition-colors hover:bg-accent hover:text-foreground sm:flex"
    >
      {isDarkTheme ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
    </button>
  );
}

interface AgentCommandPaletteProps {
  basePath: string;
  storeSlug: string;
  isOpen: boolean;
  onOpenChange: (isOpen: boolean) => void;
}

function AgentCommandPalette({ basePath, storeSlug, isOpen, onOpenChange }: AgentCommandPaletteProps) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { resolvedTheme, setTheme } = useTheme();

  const runAndClose = (paletteAction: () => void) => {
    onOpenChange(false);
    paletteAction();
  };

  return (
    <CommandDialog open={isOpen} onOpenChange={onOpenChange}>
      <CommandInput placeholder="Jump to a page or run an action…" />
      <CommandList className="max-h-[420px]">
        <CommandEmpty>Nothing matches that search.</CommandEmpty>
        {AGENT_NAVIGATION_SECTIONS.map((navigationSection) => (
          <CommandGroup key={navigationSection.sectionTitle} heading={navigationSection.sectionTitle}>
            {navigationSection.items.map((navigationItem) => {
              const ItemIcon = navigationItem.icon;
              return (
                <CommandItem
                  key={navigationItem.value}
                  value={[navigationItem.label, ...(navigationItem.searchKeywords ?? [])].join(" ")}
                  onSelect={() => runAndClose(() => navigate(agentTabHref(basePath, navigationItem.value)))}
                  className="gap-3"
                >
                  <ItemIcon className="h-4 w-4 text-muted-foreground" />
                  <span className="flex min-w-0 flex-col">
                    <span className="text-sm font-medium">{navigationItem.label}</span>
                    <span className="truncate text-[11px] text-muted-foreground">{navigationItem.description}</span>
                  </span>
                </CommandItem>
              );
            })}
          </CommandGroup>
        ))}
        <CommandSeparator />
        <CommandGroup heading="Actions">
          <CommandItem
            value="open view my storefront public store"
            onSelect={() => runAndClose(() => window.open(storefrontUrl(storeSlug), "_blank", "noopener"))}
            className="gap-3"
          >
            <ExternalLink className="h-4 w-4 text-muted-foreground" /> Open my storefront
          </CommandItem>
          <CommandItem
            value="copy store link share"
            onSelect={() => runAndClose(() => navigator.clipboard?.writeText(storefrontUrl(storeSlug)))}
            className="gap-3"
          >
            <Copy className="h-4 w-4 text-muted-foreground" /> Copy store link
          </CommandItem>
          <CommandItem value="refresh reload data" onSelect={() => runAndClose(() => queryClient.invalidateQueries())} className="gap-3">
            <RefreshCw className="h-4 w-4 text-muted-foreground" /> Refresh all data
          </CommandItem>
          <CommandItem
            value="toggle theme dark light mode"
            onSelect={() => runAndClose(() => setTheme(resolvedTheme === "dark" ? "light" : "dark"))}
            className="gap-3"
          >
            {resolvedTheme === "dark" ? <Sun className="h-4 w-4 text-muted-foreground" /> : <Moon className="h-4 w-4 text-muted-foreground" />}
            Switch to {resolvedTheme === "dark" ? "light" : "dark"} theme
          </CommandItem>
        </CommandGroup>
      </CommandList>
    </CommandDialog>
  );
}

function MobileBottomBar({ basePath, activeTab, onOpenMore }: { basePath: string; activeTab: AgentTab; onOpenMore: () => void }) {
  const isMoreActive = !AGENT_BOTTOM_BAR_TABS.includes(activeTab);
  return (
    <nav
      aria-label="Main"
      className="fixed inset-x-0 bottom-0 z-30 border-t border-border bg-card/95 pb-[env(safe-area-inset-bottom)] backdrop-blur-md lg:hidden"
    >
      <div className="mx-auto grid max-w-md grid-cols-5">
        {AGENT_BOTTOM_BAR_TABS.map((bottomBarTab) => {
          const navigationItem = findAgentNavigationItem(bottomBarTab)!;
          const ItemIcon = navigationItem.icon;
          const isActive = activeTab === bottomBarTab;
          return (
            <Link
              key={bottomBarTab}
              to={agentTabHref(basePath, bottomBarTab)}
              aria-current={isActive ? "page" : undefined}
              className={cn(
                "flex flex-col items-center gap-1 py-2.5 text-[11px] font-medium transition-colors",
                isActive ? "text-primary" : "text-muted-foreground",
              )}
            >
              <ItemIcon className="h-5 w-5" />
              {navigationItem.shortLabel ?? navigationItem.label}
            </Link>
          );
        })}
        <button
          type="button"
          onClick={onOpenMore}
          className={cn(
            "flex flex-col items-center gap-1 py-2.5 text-[11px] font-medium transition-colors",
            isMoreActive ? "text-primary" : "text-muted-foreground",
          )}
        >
          <MoreHorizontal className="h-5 w-5" />
          More
        </button>
      </div>
    </nav>
  );
}

export interface AgentShellProps {
  store: AgentShellStore;
  /** "/agent" or "/sub-agent". */
  basePath: string;
  /** Shown under the store name, e.g. "Agent" or "Sub-agent · Parent Store". */
  roleLabel: string;
  activeTab: AgentTab;
  pageActions?: ReactNode;
  children: ReactNode;
}

export function AgentShell({ store, basePath, roleLabel, activeTab, pageActions, children }: AgentShellProps) {
  const { isAdmin } = useAuth();
  const { data: unreadNotificationCount } = useUnreadNotifications();
  const activeNavigationItem = findAgentNavigationItem(activeTab);
  const activeSectionTitle = AGENT_NAVIGATION_SECTIONS.find((navigationSection) =>
    navigationSection.items.some((navigationItem) => navigationItem.value === activeTab),
  )?.sectionTitle;

  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState(
    () => safeLocalStorageGet(SIDEBAR_COLLAPSED_STORAGE_KEY) === "true",
  );
  const [isMobileNavigationOpen, setIsMobileNavigationOpen] = useState(false);
  const [isCommandPaletteOpen, setIsCommandPaletteOpen] = useState(false);

  const toggleSidebarCollapsed = () => {
    setIsSidebarCollapsed((wasCollapsed) => {
      safeLocalStorageSet(SIDEBAR_COLLAPSED_STORAGE_KEY, String(!wasCollapsed));
      return !wasCollapsed;
    });
  };

  useEffect(() => {
    const openPaletteOnShortcut = (keyboardEvent: KeyboardEvent) => {
      if ((keyboardEvent.metaKey || keyboardEvent.ctrlKey) && keyboardEvent.key.toLowerCase() === "k") {
        keyboardEvent.preventDefault();
        setIsCommandPaletteOpen((wasOpen) => !wasOpen);
      }
    };
    window.addEventListener("keydown", openPaletteOnShortcut);
    return () => window.removeEventListener("keydown", openPaletteOnShortcut);
  }, []);

  useEffect(() => {
    document.title = `${activeNavigationItem?.label ?? "Dashboard"} · ${store.storeName}`;
  }, [activeNavigationItem?.label, store.storeName]);

  return (
    <AppShell>
      {/* Desktop sidebar: fixed so it stays put regardless of the page's scroll container. */}
      <aside
        className={cn(
          "fixed inset-y-0 left-0 z-30 hidden flex-col border-r border-border bg-card transition-[width] duration-200 lg:flex",
          isSidebarCollapsed ? "w-[72px]" : "w-64",
        )}
      >
        <div className={cn("flex h-16 shrink-0 items-center gap-1 border-b border-border", isSidebarCollapsed ? "justify-center" : "pl-5 pr-3")}>
          <Link to={basePath} className="min-w-0 flex-1">
            <StoreIdentity store={store} roleLabel={roleLabel} isCollapsed={isSidebarCollapsed} />
          </Link>
          {!isSidebarCollapsed && <CopyStoreLinkButton storeSlug={store.storeSlug} />}
        </div>

        <div className="flex-1 overflow-y-auto px-3 py-4">
          <SidebarNavigation basePath={basePath} activeTab={activeTab} isCollapsed={isSidebarCollapsed} />
        </div>

        <div className="shrink-0 space-y-3 border-t border-border p-3">
          {!isSidebarCollapsed && <WalletSummaryCard basePath={basePath} />}
          <SignedInAgentCard isCollapsed={isSidebarCollapsed} />
          <button
            type="button"
            onClick={toggleSidebarCollapsed}
            className={cn(
              "flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-xs font-medium text-muted-foreground transition-colors hover:bg-accent hover:text-foreground",
              isSidebarCollapsed && "justify-center px-0",
            )}
            aria-label={isSidebarCollapsed ? "Expand sidebar" : "Collapse sidebar"}
          >
            {isSidebarCollapsed ? <ChevronsRight className="h-4 w-4" /> : <><ChevronsLeft className="h-4 w-4" /> Collapse</>}
          </button>
        </div>
      </aside>

      {/* Phone "More" drawer: every page plus account links. */}
      <Sheet open={isMobileNavigationOpen} onOpenChange={setIsMobileNavigationOpen}>
        <SheetContent side="left" className="flex w-72 flex-col gap-0 p-0">
          <SheetTitle className="sr-only">Store navigation</SheetTitle>
          <SheetDescription className="sr-only">Pages of your agent dashboard</SheetDescription>
          <div className="flex h-16 shrink-0 items-center gap-1 border-b border-border pl-5 pr-3">
            <div className="min-w-0 flex-1">
              <StoreIdentity store={store} roleLabel={roleLabel} isCollapsed={false} />
            </div>
            <CopyStoreLinkButton storeSlug={store.storeSlug} />
          </div>
          <div className="flex-1 overflow-y-auto px-3 py-4">
            <SidebarNavigation
              basePath={basePath}
              activeTab={activeTab}
              isCollapsed={false}
              onNavigate={() => setIsMobileNavigationOpen(false)}
            />
          </div>
          <div className="shrink-0 space-y-3 border-t border-border p-3">
            <WalletSummaryCard basePath={basePath} onNavigate={() => setIsMobileNavigationOpen(false)} />
            <SignedInAgentCard isCollapsed={false} />
          </div>
        </SheetContent>
      </Sheet>

      <div className={cn("pb-20 transition-[padding] duration-200 lg:pb-0", isSidebarCollapsed ? "lg:pl-[72px]" : "lg:pl-64")}>
        <header className="sticky top-0 z-20 flex h-16 items-center gap-3 border-b border-border bg-background/85 px-4 backdrop-blur-md md:px-6">
          <button
            type="button"
            onClick={() => setIsMobileNavigationOpen(true)}
            aria-label="Open navigation"
            className="flex h-9 w-9 items-center justify-center rounded-lg border border-border bg-card text-muted-foreground lg:hidden"
          >
            <Menu className="h-4 w-4" />
          </button>

          <div className="flex min-w-0 items-center gap-1.5 text-sm">
            {activeSectionTitle && <span className="hidden text-muted-foreground sm:inline">{activeSectionTitle}</span>}
            {activeSectionTitle && <ChevronRight className="hidden h-3.5 w-3.5 text-muted-foreground/60 sm:inline" />}
            <span className="truncate font-semibold text-foreground">{activeNavigationItem?.label ?? "Dashboard"}</span>
          </div>

          <div className="ml-auto flex items-center gap-2">
            <button
              type="button"
              onClick={() => setIsCommandPaletteOpen(true)}
              className="flex h-9 items-center gap-2 rounded-lg border border-border bg-card px-2.5 text-sm text-muted-foreground transition-colors hover:bg-accent hover:text-foreground md:w-56"
              aria-label="Search your dashboard"
            >
              <Search className="h-4 w-4" />
              <span className="hidden flex-1 text-left md:inline">Search…</span>
              <kbd className="hidden rounded border border-border bg-secondary px-1.5 py-0.5 font-sans text-[10px] font-semibold md:inline">
                Ctrl K
              </kbd>
            </button>

            <Link
              to="/dashboard/notifications"
              aria-label="Notifications"
              className="relative flex h-9 w-9 items-center justify-center rounded-lg border border-border bg-card text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
            >
              <Bell className="h-4 w-4" />
              {!!unreadNotificationCount && unreadNotificationCount > 0 && (
                <span className="absolute -right-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-destructive px-1 text-[9px] font-bold text-destructive-foreground ring-2 ring-background">
                  {unreadNotificationCount > 99 ? "99+" : unreadNotificationCount}
                </span>
              )}
            </Link>

            <ThemeSwitchButton />

            {isAdmin && (
              <Link
                to="/admin"
                className="hidden h-9 items-center gap-2 rounded-lg border border-border bg-card px-3 text-xs font-semibold text-muted-foreground transition-colors hover:bg-accent hover:text-foreground md:flex"
              >
                <Shield className="h-3.5 w-3.5" />
                Admin
              </Link>
            )}

            <a
              href={storefrontUrl(store.storeSlug)}
              target="_blank"
              rel="noopener noreferrer"
              className="hidden h-9 items-center gap-2 rounded-lg bg-primary px-3 text-xs font-semibold text-primary-foreground transition-colors hover:bg-primary/90 sm:flex"
            >
              <ExternalLink className="h-3.5 w-3.5" />
              View store
            </a>
          </div>
        </header>

        <main className="mx-auto w-full max-w-[1280px] px-4 py-6 md:px-6 md:py-8 xl:px-8">
          <div className="mb-6 flex flex-col gap-4 md:mb-8 md:flex-row md:items-end md:justify-between">
            <div className="min-w-0">
              <h1 className="font-display text-2xl font-bold tracking-tight text-foreground md:text-[28px]">
                {activeNavigationItem?.label ?? "Dashboard"}
              </h1>
              {activeNavigationItem?.description && (
                <p className="mt-1 max-w-2xl text-sm text-muted-foreground">{activeNavigationItem.description}</p>
              )}
            </div>
            {pageActions && <div className="flex shrink-0 flex-wrap items-center gap-2">{pageActions}</div>}
          </div>

          {children}
        </main>
      </div>

      <MobileBottomBar basePath={basePath} activeTab={activeTab} onOpenMore={() => setIsMobileNavigationOpen(true)} />

      <AgentCommandPalette
        basePath={basePath}
        storeSlug={store.storeSlug}
        isOpen={isCommandPaletteOpen}
        onOpenChange={setIsCommandPaletteOpen}
      />
    </AppShell>
  );
}
