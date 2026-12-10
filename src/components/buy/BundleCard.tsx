import { ArrowRight, Clock, ShieldCheck, Zap } from "lucide-react";
import { parseBundleDisplay } from "@/lib/mtnInstant";
import { cn } from "@/lib/utils";

export function NetworkTag({ code, instant = false }: { code?: string | null; instant?: boolean }) {
  const c = String(code ?? "").toUpperCase();
  const base = "inline-flex h-6 items-center justify-center gap-1 rounded-full px-2.5 py-0.5 text-[10px] font-bold tracking-wider";
  if (c === "MTN" && instant) {
    return (
      <div className={cn(base, "bg-amber-950 text-[#ffcc00] ring-1 ring-[#ffcc00]/40 dark:bg-[#ffcc00] dark:text-amber-950")}>
        <Zap className="h-3 w-3 fill-current" />
        MTN INSTANT
      </div>
    );
  }
  if (c === "MTN") return <div className={cn(base, "bg-[#ffcc00] text-black")}>MTN</div>;
  if (c === "TELECEL") return <div className={cn(base, "bg-[#cc0000] text-white")}>TELECEL</div>;
  return <div className={cn(base, "bg-[#4a148c] text-white")}>AT</div>;
}

export function BundleCard({
  networkCode,
  networkName,
  sizeLabel,
  sizeMb,
  price,
  numericPrice,
  active,
  badge,
  variant,
  onClick,
}: {
  networkCode?: string | null;
  networkName?: string | null;
  sizeLabel: string;
  sizeMb?: number | null;
  price: string;
  numericPrice?: number | null;
  active: boolean;
  badge?: "popular" | "best";
  variant?: "standard" | "instant";
  onClick: () => void;
}) {
  const display = parseBundleDisplay(networkCode, sizeLabel, sizeMb, numericPrice);
  const isInstant = variant === "instant" || (variant !== "standard" && display.isInstant);
  const isMtn = String(networkCode ?? "").toUpperCase() === "MTN";

  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "group relative flex flex-col items-start justify-between overflow-hidden rounded-2xl border p-4 text-left shadow-soft transition-all duration-200 active:scale-[0.985]",
        isInstant
          ? "bg-gradient-to-br from-amber-500/[0.08] via-card to-emerald-500/[0.05]"
          : "bg-card",
        active
          ? isInstant
            ? "border-amber-500 ring-2 ring-amber-500/40"
            : isMtn
              ? "border-[#e6b800] ring-2 ring-[#ffcc00]/40"
              : "border-primary ring-2 ring-primary/40"
          : isInstant
            ? "border-amber-500/35 hover:border-amber-500/70 hover:shadow-float"
            : isMtn
              ? "border-border hover:border-[#e6b800]/70 hover:shadow-float"
              : "border-border hover:border-primary/50 hover:shadow-float",
      )}
    >
      {/* Subtle top brand bar for MTN and MTN Instant */}
      {isMtn && (
        <span
          aria-hidden="true"
          className={cn(
            "pointer-events-none absolute inset-x-0 top-0 h-1 transition-opacity",
            isInstant
              ? "bg-gradient-to-r from-[#ffcc00] via-amber-400 to-emerald-400 opacity-95"
              : "bg-[#ffcc00] opacity-60 group-hover:opacity-100",
          )}
        />
      )}

      {badge && !active && (
        <span
          className={cn(
            "absolute right-3 top-2.5 z-10 rounded-full px-2 py-0.5 text-[9px] font-bold uppercase tracking-wider shadow-sm",
            badge === "popular"
              ? isInstant
                ? "bg-amber-500 text-amber-950"
                : "bg-primary text-primary-foreground"
              : "bg-emerald-500 text-white",
          )}
        >
          {badge === "popular" ? "Popular" : "Best Value"}
        </span>
      )}

      <div className="mb-3 flex w-full items-center justify-between gap-2 pt-0.5">
        <NetworkTag code={networkCode} instant={isInstant} />
        {!badge && (
          <div
            className={cn(
              "flex h-6 w-6 shrink-0 items-center justify-center rounded-full transition-colors",
              isInstant
                ? "bg-amber-500/15 text-amber-600 group-hover:bg-amber-500 group-hover:text-amber-950 dark:text-amber-400"
                : "bg-secondary text-muted-foreground group-hover:bg-primary group-hover:text-primary-foreground",
            )}
          >
            <ArrowRight className="h-3 w-3" />
          </div>
        )}
      </div>

      <div className="my-1 w-full">
        <span className="font-display block text-3xl font-extrabold leading-none tracking-tight text-foreground sm:text-[2rem]">
          {display.volumeLabel}
        </span>

        <div className="mt-2 flex flex-wrap items-center justify-between gap-1.5">
          <span className="inline-flex items-center gap-1 truncate text-[11px] font-semibold text-muted-foreground">
            {display.isNonExpiry && !isInstant && <ShieldCheck className="h-3 w-3 shrink-0 text-amber-500" />}
            {display.tierLabel !== "Standard Data"
              ? display.tierLabel
              : networkName
                ? `${networkName} data`
                : "Data"}
          </span>

          {isInstant ? (
            <span className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full border border-emerald-500/30 bg-emerald-500/15 px-2 py-0.5 text-[9px] font-bold text-emerald-700 dark:text-emerald-300">
              <Zap className="h-2.5 w-2.5 fill-current" /> Instant
            </span>
          ) : isMtn ? (
            <span className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full border border-amber-500/25 bg-amber-500/10 px-2 py-0.5 text-[9px] font-bold text-amber-800 dark:text-amber-300">
              <Clock className="h-2.5 w-2.5" /> 10–60m
            </span>
          ) : (
            <span className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-full border border-emerald-500/20 bg-emerald-500/10 px-2 py-0.5 text-[9px] font-bold text-emerald-600 dark:text-emerald-400">
              ⚡ Fast
            </span>
          )}
        </div>
      </div>

      <div className="mt-4 flex w-full items-end justify-between gap-2 border-t border-border/80 pt-3">
        <div>
          <span className="mb-0.5 block text-[10px] font-bold uppercase leading-none tracking-wider text-muted-foreground">
            Price
          </span>
          <span className="text-lg font-extrabold tracking-tight tabular-nums text-foreground sm:text-xl">
            {price}
          </span>
        </div>
        {display.pricePerGb && (
          <span className="rounded-md bg-secondary/70 px-1.5 py-0.5 text-[10px] font-semibold tabular-nums text-muted-foreground">
            {display.pricePerGb}
          </span>
        )}
      </div>
    </button>
  );
}
