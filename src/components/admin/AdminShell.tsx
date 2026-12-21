import { ReactNode, useEffect, useState } from "react";
import { Link, useLocation, useNavigate, useSearchParams } from "react-router-dom";
import { useTheme } from "next-themes";
import { useQueryClient } from "@tanstack/react-query";
import {
  Bell, ChevronRight, ChevronsLeft, ChevronsRight, LogOut, Menu, Moon, RefreshCw,
  RotateCcw, Search, Store, Sun, Zap,
} from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet";
import {
  CommandDialog, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList, CommandSeparator,
} from "@/components/ui/command";
import { useAuth } from "@/contexts/AuthContext";
import { useUnreadNotifications } from "@/hooks/useNotifications";
import { useAdminAttentionCounts, type AdminAttentionCounts } from "@/hooks/useAdminTelemetry";
import { safeLocalStorageGet, safeLocalStorageSet } from "@/lib/safeStorage";
import { cn } from "@/lib/utils";
import { ProviderBalancePill } from "./ProviderBalancePill";
import {
  ADMIN_NAVIGATION_SECTIONS,
  adminTabHref,
  isAdminTab,
  type AdminNavigationItem,
  type AdminTab,
} from "./adminNavigation";

const SIDEBAR_COLLAPSED_STORAGE_KEY = "admin_sidebar_collapsed";
const REFUND_CENTER_PATH = "/admin/refunds";

/** Which tab the URL points at, or null when on a standalone admin route such as refunds. */
function useActiveAdminTab(): AdminTab | null {
  const { pathname } = useLocation();
  const [searchParams] = useSearchParams();
  if (pathname !== "/admin") return null;
  const requestedTab = searchParams.get("tab");
  return isAdminTab(requestedTab) ? requestedTab : "overview";
}

function AttentionBadge({ count, compact = false }: { count: number; compact?: boolean }) {
  if (count <= 0) return null;
  if (compact) {
    return <span className="absolute right-1.5 top-1.5 h-2 w-2 rounded-full bg-amber-500 ring-2 ring-card" />;
  }
  return (
    <span className="ml-auto min-w-5 rounded-full bg-amber-500/15 px-1.5 py-0.5 text-center text-[10px] font-bold tabular-nums text-amber-600 dark:text-amber-400">
      {count > 99 ? "99+" : count}
    </span>
  );
}

interface SidebarNavigationProps {
  activeTab: AdminTab | null;
  isCollapsed: boolean;
  attentionCounts?: AdminAttentionCounts;
  onNavigate?: () => void;
}

function SidebarNavigation({ activeTab, isCollapsed, attentionCounts, onNavigate }: SidebarNavigationProps) {
  const { pathname } = useLocation();
  const isRefundCenterActive = pathname === REFUND_CENTER_PATH;

  const renderNavigationLink = (navigationItem: AdminNavigationItem) => {
    const ItemIcon = navigationItem.icon;
    const isActive = activeTab === navigationItem.value;
    const attentionCount = navigationItem.attentionCounter ? attentionCounts?.[navigationItem.attentionCounter] ?? 0 : 0;

    return (
      <Link
        key={navigationItem.value}
        to={adminTabHref(navigationItem.value)}
        onClick={onNavigate}
        aria-current={isActive ? "page" : undefined}
        title={isCollapsed ? navigationItem.label : undefined}
        className={cn(
          "group relative flex items-center gap-3 rounded-lg px-2.5 py-2 text-[13px] font-medium transition-colors",
          isCollapsed && "justify-center px-0",
          isActive
            ? "bg-primary/10 text-primary"
            : "text-muted-foreground hover:bg-accent hover:text-foreground",
        )}
      >
        {isActive && !isCollapsed && (
          <span className="absolute -left-3 top-1/2 h-5 w-1 -translate-y-1/2 rounded-r-full bg-primary" />
        )}
        <ItemIcon className="h-4 w-4 shrink-0" />
        {!isCollapsed && <span className="truncate">{navigationItem.label}</span>}
        <AttentionBadge count={attentionCount} compact={isCollapsed} />
      </Link>
    );
  };

  return (
    <nav className="space-y-5">
      {ADMIN_NAVIGATION_SECTIONS.map((navigationSection) => (
        <div key={navigationSection.sectionTitle}>
          {isCollapsed ? (
            <div className="mx-auto mb-2 h-px w-6 bg-border" />
          ) : (
            <p className="mb-1.5 px-2.5 text-[10px] font-bold uppercase tracking-[0.12em] text-muted-foreground/70">
              {navigationSection.sectionTitle}
            </p>
          )}
          <div className="space-y-0.5">
            {navigationSection.items.map(renderNavigationLink)}
            {navigationSection.sectionTitle === "Operations" && (
              <Link
                to={REFUND_CENTER_PATH}
                onClick={onNavigate}
                aria-current={isRefundCenterActive ? "page" : undefined}
                title={isCollapsed ? "Refund Center" : undefined}
                className={cn(
                  "relative flex items-center gap-3 rounded-lg px-2.5 py-2 text-[13px] font-medium transition-colors",
                  isCollapsed && "justify-center px-0",
                  isRefundCenterActive
                    ? "bg-primary/10 text-primary"
                    : "text-muted-foreground hover:bg-accent hover:text-foreground",
                )}
              >
                {isRefundCenterActive && !isCollapsed && (
                  <span className="absolute -left-3 top-1/2 h-5 w-1 -translate-y-1/2 rounded-r-full bg-primary" />
                )}
                <RotateCcw className="h-4 w-4 shrink-0" />
                {!isCollapsed && <span className="truncate">Refund Center</span>}
              </Link>
            )}
          </div>
        </div>
      ))}
    </nav>
  );
}

function BrandMark({ isCollapsed }: { isCollapsed: boolean }) {
  return (
    <Link to="/admin" className={cn("flex items-center gap-2.5", isCollapsed && "justify-center")}>
      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-primary text-primary-foreground">
        <Zap className="h-4 w-4 fill-current" />
      </span>
      {!isCollapsed && (
        <span className="leading-tight">
          <span className="block font-display text-sm font-bold text-foreground">OneGig</span>
          <span className="block text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">Admin Console</span>
        </span>
      )}
    </Link>
  );
}

function SignedInAdminCard({ isCollapsed }: { isCollapsed: boolean }) {
  const { profile, user, signOut } = useAuth();
  const navigate = useNavigate();
  const displayName = profile?.full_name || profile?.username || "Administrator";
  const displayEmail = profile?.email || user?.email || "";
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
          <span className="block truncate text-[11px] text-muted-foreground">{displayEmail}</span>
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
      className="flex h-9 w-9 items-center justify-center rounded-lg border border-border bg-card text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
    >
      {isDarkTheme ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
    </button>
  );
}

interface AdminCommandPaletteProps {
  isOpen: boolean;
  onOpenChange: (isOpen: boolean) => void;
}

function AdminCommandPalette({ isOpen, onOpenChange }: AdminCommandPaletteProps) {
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
        {ADMIN_NAVIGATION_SECTIONS.map((navigationSection) => (
          <CommandGroup key={navigationSection.sectionTitle} heading={navigationSection.sectionTitle}>
            {navigationSection.items.map((navigationItem) => {
              const ItemIcon = navigationItem.icon;
              return (
                <CommandItem
                  key={navigationItem.value}
                  value={[navigationItem.label, ...(navigationItem.searchKeywords ?? [])].join(" ")}
                  onSelect={() => runAndClose(() => navigate(adminTabHref(navigationItem.value)))}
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
          <CommandItem value="refund center failed orders" onSelect={() => runAndClose(() => navigate(REFUND_CENTER_PATH))} className="gap-3">
            <RotateCcw className="h-4 w-4 text-muted-foreground" /> Open Refund Center
          </CommandItem>
          <CommandItem
            value="refresh reload data"
            onSelect={() => runAndClose(() => queryClient.invalidateQueries())}
            className="gap-3"
          >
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
          <CommandItem value="merchant portal dashboard" onSelect={() => runAndClose(() => navigate("/dashboard"))} className="gap-3">
            <Store className="h-4 w-4 text-muted-foreground" /> Open Merchant Portal
          </CommandItem>
        </CommandGroup>
      </CommandList>
    </CommandDialog>
  );
}

export interface AdminShellProps {
  sectionTitle: string;
  pageTitle: string;
  pageDescription?: string;
  pageActions?: ReactNode;
  children: ReactNode;
}

export function AdminShell({ sectionTitle, pageTitle, pageDescription, pageActions, children }: AdminShellProps) {
  const activeTab = useActiveAdminTab();
  const { data: attentionCounts } = useAdminAttentionCounts();
  const { data: unreadNotificationCount } = useUnreadNotifications();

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
    document.title = `${pageTitle} · OneGig Admin`;
  }, [pageTitle]);

  return (
    <AppShell>
      {/* Desktop sidebar: fixed so it stays put regardless of the page's scroll container. */}
      <aside
        className={cn(
          "fixed inset-y-0 left-0 z-30 hidden flex-col border-r border-border bg-card transition-[width] duration-200 lg:flex",
          isSidebarCollapsed ? "w-[72px]" : "w-64",
        )}
      >
        <div className={cn("flex h-16 shrink-0 items-center border-b border-border", isSidebarCollapsed ? "justify-center" : "px-5")}>
          <BrandMark isCollapsed={isSidebarCollapsed} />
        </div>

        <div className="flex-1 overflow-y-auto px-3 py-4">
          <SidebarNavigation
            activeTab={activeTab}
            isCollapsed={isSidebarCollapsed}
            attentionCounts={attentionCounts}
          />
        </div>

        <div className="shrink-0 space-y-3 border-t border-border p-3">
          {!isSidebarCollapsed && <ProviderBalancePill layout="stacked" />}
          <SignedInAdminCard isCollapsed={isSidebarCollapsed} />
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

      {/* Mobile navigation drawer */}
      <Sheet open={isMobileNavigationOpen} onOpenChange={setIsMobileNavigationOpen}>
        <SheetContent side="left" className="flex w-72 flex-col gap-0 p-0">
          <SheetTitle className="sr-only">Admin navigation</SheetTitle>
          <SheetDescription className="sr-only">Pages of the admin console</SheetDescription>
          <div className="flex h-16 shrink-0 items-center border-b border-border px-5">
            <BrandMark isCollapsed={false} />
          </div>
          <div className="flex-1 overflow-y-auto px-3 py-4">
            <SidebarNavigation
              activeTab={activeTab}
              isCollapsed={false}
              attentionCounts={attentionCounts}
              onNavigate={() => setIsMobileNavigationOpen(false)}
            />
          </div>
          <div className="shrink-0 space-y-3 border-t border-border p-3">
            <ProviderBalancePill layout="stacked" />
            <SignedInAdminCard isCollapsed={false} />
          </div>
        </SheetContent>
      </Sheet>

      <div className={cn("transition-[padding] duration-200", isSidebarCollapsed ? "lg:pl-[72px]" : "lg:pl-64")}>
        {/* Top bar */}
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
            <span className="hidden text-muted-foreground sm:inline">{sectionTitle}</span>
            <ChevronRight className="hidden h-3.5 w-3.5 text-muted-foreground/60 sm:inline" />
            <span className="truncate font-semibold text-foreground">{pageTitle}</span>
          </div>

          <div className="ml-auto flex items-center gap-2">
            <button
              type="button"
              onClick={() => setIsCommandPaletteOpen(true)}
              className="flex h-9 items-center gap-2 rounded-lg border border-border bg-card px-2.5 text-sm text-muted-foreground transition-colors hover:bg-accent hover:text-foreground md:w-56 lg:w-64"
              aria-label="Search the admin console"
            >
              <Search className="h-4 w-4" />
              <span className="hidden flex-1 text-left md:inline">Search…</span>
              <kbd className="hidden rounded border border-border bg-secondary px-1.5 py-0.5 font-sans text-[10px] font-semibold md:inline">
                Ctrl K
              </kbd>
            </button>

            <div className="hidden 2xl:block">
              <ProviderBalancePill />
            </div>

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

            <Link
              to="/dashboard"
              className="hidden h-9 items-center gap-2 rounded-lg border border-border bg-card px-3 text-xs font-semibold text-muted-foreground transition-colors hover:bg-accent hover:text-foreground sm:flex"
            >
              <Store className="h-3.5 w-3.5" />
              Merchant Portal
            </Link>
          </div>
        </header>

        <main className="mx-auto w-full max-w-[1440px] px-4 py-6 md:px-6 md:py-8 xl:px-8">
          <div className="mb-6 flex flex-col gap-4 md:mb-8 md:flex-row md:items-end md:justify-between">
            <div className="min-w-0">
              <h1 className="font-display text-2xl font-bold tracking-tight text-foreground md:text-[28px]">{pageTitle}</h1>
              {pageDescription && <p className="mt-1 max-w-2xl text-sm text-muted-foreground">{pageDescription}</p>}
            </div>
            {pageActions && <div className="flex shrink-0 flex-wrap items-center gap-2">{pageActions}</div>}
          </div>

          {children}
        </main>
      </div>

      <AdminCommandPalette isOpen={isCommandPaletteOpen} onOpenChange={setIsCommandPaletteOpen} />
    </AppShell>
  );
}
