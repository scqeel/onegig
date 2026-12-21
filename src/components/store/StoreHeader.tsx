import { ReactNode } from "react";
import { BadgeCheck, Bell, Share, ShieldCheck, Smartphone, Store, Zap } from "lucide-react";
import { cn } from "@/lib/utils";

const PROMO_STYLES: Record<string, string> = {
  "midnight-gold": "bg-gradient-to-r from-stone-900 via-stone-950 to-stone-900 text-yellow-400 border-yellow-500/25",
  "fire-ruby": "bg-gradient-to-r from-rose-950 via-red-950 to-rose-950 text-rose-200 border-red-500/25",
  "success-emerald": "bg-gradient-to-r from-emerald-950 via-teal-950 to-emerald-950 text-emerald-300 border-emerald-500/25",
};
const PROMO_DEFAULT = "bg-gradient-to-r from-rose-950 via-indigo-950 to-rose-950 text-amber-300 border-indigo-500/25";

/** Agents pick one of these banner styles in their settings, so it keeps its own colours. */
export function StorePromoBanner({ text, bannerStyle }: { text: string; bannerStyle?: string | null }) {
  return (
    <div
      className={cn(
        "flex w-full items-center overflow-hidden border-b py-2 text-xs font-bold uppercase tracking-wider",
        PROMO_STYLES[bannerStyle ?? ""] ?? PROMO_DEFAULT,
      )}
    >
      <div className="og-promo-marquee whitespace-nowrap">
        {text} &nbsp; &nbsp; • &nbsp; &nbsp; {text} &nbsp; &nbsp; • &nbsp; &nbsp; {text}
      </div>
    </div>
  );
}

export function StoreLogo({ url, name, className }: { url?: string | null; name: string; className?: string }) {
  return (
    <div
      className={cn(
        "flex shrink-0 items-center justify-center overflow-hidden rounded-xl border border-primary/20 bg-primary/10 text-primary",
        className,
      )}
    >
      {url ? <img src={url} alt={`${name} logo`} className="h-full w-full object-cover" /> : <Store className="h-1/2 w-1/2" />}
    </div>
  );
}

const ICON_BUTTON =
  "flex h-9 w-9 items-center justify-center rounded-lg border border-border bg-card text-muted-foreground transition-colors hover:bg-accent hover:text-foreground";

/** Sticky top bar of a storefront: store identity on the left, share and notifications on the right. */
export function StoreHeader({
  name,
  logoUrl,
  onNotifications,
  onShare,
}: {
  name: string;
  logoUrl?: string | null;
  onNotifications: () => void;
  onShare: () => void;
}) {
  return (
    <header className="sticky top-0 z-30 border-b border-border bg-background/85 backdrop-blur-md">
      <div className="mx-auto flex h-16 max-w-6xl items-center gap-3 px-4 md:px-6">
        <StoreLogo url={logoUrl} name={name} className="h-9 w-9 rounded-lg" />
        <div className="min-w-0 flex-1 leading-tight">
          <p className="truncate font-display text-base font-bold text-foreground">{name}</p>
          <p className="flex items-center gap-1 text-[11px] font-medium text-muted-foreground">
            <BadgeCheck className="h-3.5 w-3.5 text-primary" /> OneGig reseller store
          </p>
        </div>
        <button type="button" aria-label="Share store" onClick={onShare} className={ICON_BUTTON}>
          <Share className="h-4 w-4" />
        </button>
        <button type="button" aria-label="Notifications" onClick={onNotifications} className={ICON_BUTTON}>
          <Bell className="h-4 w-4" />
        </button>
      </div>
    </header>
  );
}

const STORE_PROMISES = [
  { label: "Delivered automatically", icon: Zap },
  { label: "Pay with Mobile Money", icon: Smartphone },
  { label: "Secure checkout", icon: ShieldCheck },
];

/** Opening card of a storefront, tinted with the agent's brand colour. */
export function StoreHero({
  name,
  tagline,
  logoUrl,
  actions,
  accountSlot,
}: {
  name: string;
  tagline?: string | null;
  logoUrl?: string | null;
  actions?: ReactNode;
  /** Wallet balance or sign-in control. */
  accountSlot?: ReactNode;
}) {
  return (
    <section className="relative overflow-hidden rounded-2xl border border-primary/20 bg-gradient-to-br from-primary/[0.12] via-primary/[0.04] to-transparent p-5 md:p-7">
      <div className="pointer-events-none absolute -right-16 -top-16 h-56 w-56 rounded-full bg-primary/10 blur-3xl" />
      <div className="relative flex flex-col gap-5 md:flex-row md:items-end md:justify-between">
        <div className="flex min-w-0 items-start gap-4">
          <StoreLogo url={logoUrl} name={name} className="hidden h-16 w-16 rounded-2xl md:flex" />
          <div className="min-w-0">
            <p className="inline-flex items-center gap-1.5 rounded-full bg-background/70 px-2.5 py-1 text-[11px] font-semibold text-foreground backdrop-blur">
              <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" /> Open now
            </p>
            <h1 className="mt-2.5 font-display text-2xl font-bold tracking-tight text-foreground md:text-4xl">{name}</h1>
            <p className="mt-1 max-w-xl text-sm text-muted-foreground md:text-base">{tagline || "Fast data. Better prices."}</p>
            <ul className="mt-4 flex flex-wrap gap-x-4 gap-y-2">
              {STORE_PROMISES.map((storePromise) => (
                <li key={storePromise.label} className="flex items-center gap-1.5 text-xs font-medium text-foreground">
                  <storePromise.icon className="h-3.5 w-3.5 text-primary" />
                  {storePromise.label}
                </li>
              ))}
            </ul>
          </div>
        </div>
        <div className="flex flex-col gap-2 md:items-end">
          {accountSlot}
          {actions && <div className="flex flex-wrap gap-2 md:justify-end">{actions}</div>}
        </div>
      </div>
    </section>
  );
}
