import { ReactNode, useState, useEffect } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { Bell, MessageCircle, Search, Menu, X, ChevronRight, UserCheck } from "lucide-react";
import { AppShell } from "@/components/AppShell";
import { ChristmasLights } from "@/components/festive/ChristmasLights";
import { isChristmasSeason } from "@/constants/festiveSeason";
import { cn } from "@/lib/utils";
import {
  Drawer,
  DrawerContent,
  DrawerHeader,
  DrawerTitle,
  DrawerDescription,
} from "@/components/ui/drawer";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { useAuth } from "@/contexts/AuthContext";
import { useUnreadNotifications } from "@/hooks/useNotifications";
import { safeLocalStorageGet, safeLocalStorageRemove } from "@/lib/safeStorage";

type SidebarItem = {
  label: string;
  icon?: ReactNode;
  to?: string;
  active?: boolean;
  onClick?: () => void;
  /** Shorter label for the phone bottom bar. */
  shortLabel?: string;
  /** Lower numbers claim the four phone bottom bar slots first. */
  mobilePriority?: number;
};

export function DashboardLayout({
  title,
  subtitle,
  badge,
  brand,
  tools = "full",
  sidebarHeader,
  sidebarItems = [],
  topActions,
  children,
  mainClassName,
}: {
  title: string;
  subtitle?: string;
  badge?: string;
  /** Shown above the title on phones, where the sidebar header is hidden. */
  brand?: ReactNode;
  /** Which account tools the top bar shows: guests get none. */
  tools?: "full" | "notifications" | "none";
  sidebarHeader?: ReactNode;
  sidebarItems?: SidebarItem[];
  topActions?: ReactNode;
  children: ReactNode;
  mainClassName?: string;
}) {
  const mobileItems = [...sidebarItems]
    .sort((a, b) => (a.mobilePriority ?? 99) - (b.mobilePriority ?? 99))
    .slice(0, 4);

  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  const { data: unreadCount } = useUnreadNotifications();
  const location = useLocation();
  const nav = useNavigate();
  const { profile } = useAuth();
  const isNotifications = location.pathname === "/dashboard/notifications";

  const [promptOpen, setPromptOpen] = useState(false);
  const [momoName, setMomoName] = useState("");

  useEffect(() => {
    const showPrompt = safeLocalStorageGet("show_profile_completion_prompt") === "true";
    const name = safeLocalStorageGet("resolved_profile_name");
    if (showPrompt && name) {
      setMomoName(name);
      setPromptOpen(true);
    }
  }, [profile]);

  const handleReviewProfile = () => {
    safeLocalStorageRemove("show_profile_completion_prompt");
    safeLocalStorageRemove("resolved_profile_name");
    setPromptOpen(false);
    nav("/dashboard/profile");
  };

  const handleClosePrompt = () => {
    safeLocalStorageRemove("show_profile_completion_prompt");
    safeLocalStorageRemove("resolved_profile_name");
    setPromptOpen(false);
  };

  return (
    <AppShell>
      {isChristmasSeason() && <ChristmasLights className="w-full" bulbCount={48} />}
      <div className="mx-auto w-full max-w-[1540px] overflow-x-clip px-3 py-4 pb-28 md:px-6 md:py-5 lg:pb-5 xl:px-8">

        {/* ── Top bar ── */}
        <div className="mb-4 flex min-w-0 flex-col gap-3 md:mb-5 md:gap-4 xl:flex-row xl:items-center xl:justify-between">
          <div className="flex min-w-0 items-center justify-between">
            {/* Right padding keeps the title clear of the floating theme toggle. */}
            <div className="min-w-0 pr-14 xl:pr-0">
              {brand && <div className="mb-2 lg:hidden">{brand}</div>}
              <h1 className="break-words text-2xl font-bold text-foreground md:text-3xl">{title}</h1>
              {subtitle && <p className="mt-0.5 break-words text-xs text-muted-foreground md:mt-1 md:text-sm">{subtitle}</p>}
            </div>
            
            {/* Top mobile menu button removed in favor of bottom nav */}
          </div>

          <div className="flex w-full flex-wrap items-center gap-2 xl:w-auto xl:flex-nowrap xl:pr-14">
            {tools === "full" && (
              <>
                <label className="relative hidden w-full xl:block xl:w-[340px]">
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                  <input
                    type="text"
                    placeholder="Search…"
                    className="h-10 w-full rounded-xl border border-border bg-secondary/50 pl-10 pr-3 text-sm text-foreground outline-none ring-offset-background placeholder:text-muted-foreground focus-visible:ring-2 focus-visible:ring-primary/30 transition-all"
                  />
                </label>
                <button type="button" aria-label="Messages" className="hidden h-10 w-10 items-center justify-center rounded-xl border border-border bg-card text-muted-foreground transition-colors hover:text-foreground xl:inline-flex">
                  <MessageCircle className="h-4 w-4" />
                </button>
              </>
            )}
            {tools !== "none" && (
              <Link
                to="/dashboard/notifications"
                aria-label="Notifications"
                className={cn(
                  "relative inline-flex h-10 w-10 items-center justify-center rounded-xl border border-border transition-colors",
                  tools === "full" && "hidden xl:inline-flex",
                  isNotifications ? "bg-primary/10 text-primary" : "bg-card text-muted-foreground hover:bg-accent hover:text-foreground"
                )}
              >
                <Bell className="h-4 w-4" fill={isNotifications ? "currentColor" : "none"} />
                {!!unreadCount && unreadCount > 0 && (
                  <span className="absolute -top-1 -right-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-destructive px-1 text-[9px] font-bold text-destructive-foreground ring-2 ring-card animate-in zoom-in">
                    {unreadCount > 99 ? '99+' : unreadCount}
                  </span>
                )}
              </Link>
            )}
            {badge && (
              <span className="rounded-full bg-primary/10 border border-primary/20 px-3 py-1 text-xs font-semibold text-primary">
                {badge}
              </span>
            )}
            {topActions}
          </div>
        </div>

        {/* ── Grid ── */}
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-12 xl:gap-5">

          {/* ── Sidebar ── */}
          <aside className="hidden self-start rounded-[1.75rem] border border-border bg-card lg:block lg:sticky lg:top-5 lg:col-span-3 xl:col-span-2">
            {sidebarHeader && (
              <div className="border-b border-border px-3 py-3">
                {sidebarHeader}
              </div>
            )}

              <nav className="p-2 space-y-0.5 relative z-10">
                {sidebarItems?.map((item) => {
                  const itemCls = cn(
                    "flex shrink-0 items-center gap-2.5 rounded-xl px-3.5 py-2.5 text-sm font-medium transition-colors w-full text-left [&_svg]:shrink-0",
                    item.active
                      ? "bg-primary text-primary-foreground"
                      : "text-muted-foreground hover:bg-accent hover:text-foreground bg-transparent"
                  );

                  if (item.to) {
                    return (
                      <Link key={item.label} to={item.to} className={itemCls}>
                        {item.icon}
                        <span className="truncate">{item.label}</span>
                      </Link>
                    );
                  }

                  return (
                    <button key={item.label} type="button" onClick={item.onClick} className={itemCls}>
                      {item.icon}
                      <span className="truncate">{item.label}</span>
                    </button>
                  );
                })}
              </nav>

            {/* Sidebar status card */}
            <div className="m-2 mt-1 hidden rounded-2xl border border-border bg-secondary/40 p-3.5 lg:block">
              <div className="flex items-center gap-2 mb-2">
                <div className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                <p className="text-xs font-semibold text-foreground">System Online</p>
              </div>
              <p className="text-[10px] text-muted-foreground leading-relaxed">Instant delivery active. All networks operational.</p>
            </div>
          </aside>

          {/* ── Main content ── */}
          <main className={cn("min-w-0 max-w-full lg:col-span-9 xl:col-span-10", mainClassName)}>
            {children}
          </main>
        </div>
      </div>

      {/* ── Mobile Bottom Navigation (Modern Floating Pill) ── */}
      {sidebarItems.length > 0 && (
        <div className="fixed bottom-4 left-4 right-4 z-40 lg:hidden pointer-events-none">
          <div className="mx-auto flex h-16 max-w-md items-center justify-between rounded-full border border-border bg-card px-4 pointer-events-auto">
            {mobileItems.map((item) => {
              const isActive = item.active;
              const content = (
                <div className={cn(
                  "relative flex flex-1 flex-col items-center justify-center gap-0.5 transition-all duration-300 w-full h-full",
                  isActive ? "text-foreground font-semibold" : "text-muted-foreground hover:text-foreground"
                )}>
                  {isActive && (
                    <span className="absolute top-0.5 h-1 w-8 rounded-full bg-primary animate-in fade-in zoom-in" />
                  )}
                  <span className="transition-transform duration-300">
                    {item.icon}
                  </span>
                  <span className="text-[10px] font-semibold tracking-tight">
                    {item.shortLabel ?? item.label}
                  </span>
                </div>
              );

              if (item.to) {
                return (
                  <Link key={item.label} to={item.to} className="flex-1 flex justify-center h-full items-center active:scale-95 transition-transform touch-manipulation">
                    {content}
                  </Link>
                );
              }
              return (
                <button key={item.label} type="button" onClick={item.onClick} className="flex-1 flex justify-center h-full items-center active:scale-95 transition-transform touch-manipulation">
                  {content}
                </button>
              );
            })}

            {/* More Button */}
            {sidebarItems.length > 4 && (
              <button 
                type="button" 
                onClick={(e) => {
                  e.currentTarget.blur();
                  setIsMobileMenuOpen(true);
                }}
                className="flex-1 flex justify-center h-full items-center active:scale-95 transition-transform touch-manipulation"
              >
                <div className="relative flex flex-1 flex-col items-center justify-center gap-0.5 transition-all duration-300 text-muted-foreground hover:text-foreground">
                  <span className="transition-transform duration-300">
                    <Menu className="h-5 w-5" />
                  </span>
                  <span className="text-[10px] font-semibold tracking-tight">
                    More
                  </span>
                </div>
              </button>
            )}
          </div>
        </div>
      )}

      {/* ── Mobile Navigation Drawer (Modern) ── */}
      <Drawer open={isMobileMenuOpen} onOpenChange={setIsMobileMenuOpen}>
        <DrawerContent className="bg-background border-border rounded-t-[1.75rem] max-h-[85vh]">
          <DrawerHeader className="border-b border-border pb-4 pt-6 px-6">
            <div className="flex items-center gap-3">
              <div className="h-8 w-8 rounded-xl bg-primary flex items-center justify-center">
                <span className="text-xs font-bold text-primary-foreground">OG</span>
              </div>
              <DrawerTitle className="text-left text-xl font-bold tracking-tight text-foreground">Navigation</DrawerTitle>
            </div>
            <DrawerDescription className="sr-only">Main navigation menu</DrawerDescription>
          </DrawerHeader>

          <div className="overflow-y-auto p-5 pb-12 space-y-6">
            {sidebarHeader && (
              <div className="rounded-2xl border border-border bg-card p-4">
                {sidebarHeader}
              </div>
            )}

            <div className="overflow-hidden rounded-2xl border border-border bg-secondary/30">
              {sidebarItems?.map((item, idx) => {
                const isLast = idx === sidebarItems.length - 1;
                const itemCls = cn(
                  "flex items-center justify-between px-5 py-4 w-full text-left transition-colors active:bg-accent",
                  !isLast && "border-b border-border",
                  item.active ? "bg-primary/5" : "hover:bg-accent"
                );

                const content = (
                  <>
                    <div className="flex items-center gap-3.5">
                      <div className={cn(
                        "flex h-9 w-9 items-center justify-center rounded-xl",
                        item.active ? "bg-primary text-primary-foreground" : "bg-card border border-border text-muted-foreground"
                      )}>
                        {item.icon}
                      </div>
                      <span className={cn(
                        "text-[15px] font-semibold tracking-tight",
                        item.active ? "text-primary" : "text-foreground"
                      )}>
                        {item.label}
                      </span>
                    </div>
                    <ChevronRight className="h-4 w-4 text-muted-foreground/60" />
                  </>
                );

                if (item.to) {
                  return (
                    <Link 
                      key={item.label} 
                      to={item.to} 
                      className={itemCls}
                      onClick={() => setIsMobileMenuOpen(false)}
                    >
                      {content}
                    </Link>
                  );
                }

                return (
                  <button 
                    key={item.label} 
                    type="button" 
                    onClick={() => {
                      if (item.onClick) item.onClick();
                      setIsMobileMenuOpen(false);
                    }} 
                    className={itemCls}
                  >
                    {content}
                  </button>
                );
              })}
            </div>
          </div>
        </DrawerContent>
      </Drawer>

      <Dialog open={promptOpen} onOpenChange={(val) => !val && handleClosePrompt()}>
        <DialogContent className="w-[94vw] max-w-sm rounded-[1.75rem] border border-border p-6 bg-card animate-in fade-in zoom-in duration-300">
          <DialogHeader className="space-y-3">
            <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-emerald-500/10 text-emerald-500">
              <UserCheck className="h-6 w-6" />
            </div>
            <DialogTitle className="text-center text-lg font-bold text-foreground">
              Profile Auto-Completed!
            </DialogTitle>
            <DialogDescription className="text-center text-xs text-muted-foreground leading-relaxed">
              We resolved your registered MoMo name: <span className="font-semibold text-foreground font-mono block mt-1.5 px-3 py-1.5 rounded-lg bg-secondary border border-border">{momoName}</span> and updated your profile display name automatically.
            </DialogDescription>
          </DialogHeader>

          <div className="flex flex-col gap-2 pt-3">
            <Button onClick={handleReviewProfile} className="w-full h-11 rounded-xl text-xs">
              Verify & Complete Profile
            </Button>
            <Button
              variant="ghost"
              onClick={handleClosePrompt}
              className="w-full h-10 rounded-xl text-xs"
            >
              Looks good!
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </AppShell>
  );
}
