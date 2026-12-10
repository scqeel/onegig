import { Link } from "react-router-dom";
import { ArrowRight, CheckCircle2, Clock, ShieldCheck, Sparkles, Zap } from "lucide-react";
import { Button } from "@/components/ui/button";
import { formatGHS } from "@/lib/format";
import { cn } from "@/lib/utils";

export function MtnTierBanner({
  tier,
  bundleCount,
  startingPrice,
}: {
  tier: "regular" | "instant";
  bundleCount: number;
  startingPrice: number | null;
}) {
  const isInstant = tier === "instant";

  return (
    <section
      className={cn(
        "relative w-full max-w-full overflow-hidden rounded-2xl border p-4 shadow-float sm:p-5 md:p-6",
        isInstant
          ? "border-amber-500/35 bg-gradient-to-br from-[#12141c] via-[#171923] to-[#11221b] text-white"
          : "border-[#e6b800]/40 bg-gradient-to-br from-[#ffcc00] via-[#ffd426] to-[#f2b800] text-[#141414]",
      )}
    >
      {/* Subtle geometric decoration */}
      <div
        aria-hidden="true"
        className={cn(
          "pointer-events-none absolute -right-14 -top-14 h-44 w-44 rounded-full blur-3xl sm:h-52 sm:w-52",
          isInstant ? "bg-[#ffcc00]/20" : "bg-white/40",
        )}
      />
      <div
        aria-hidden="true"
        className={cn(
          "pointer-events-none absolute -bottom-16 right-20 h-36 w-36 rounded-full blur-3xl sm:h-44 sm:w-44",
          isInstant ? "bg-emerald-500/20" : "bg-amber-600/20",
        )}
      />

      <div className="relative flex flex-col justify-between gap-4 xl:flex-row xl:items-center xl:gap-6">
        <div className="min-w-0 max-w-2xl space-y-2.5 sm:space-y-3">
          <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
            <span
              className={cn(
                "inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[10px] font-extrabold uppercase tracking-wider",
                isInstant
                  ? "bg-[#ffcc00] text-black shadow-sm"
                  : "bg-black text-[#ffcc00]",
              )}
            >
              {isInstant ? <Zap className="h-3 w-3 shrink-0 fill-current" /> : <Sparkles className="h-3 w-3 shrink-0" />}
              {isInstant ? "MTN Instant · Priority" : "MTN Ghana · Non-Expiry"}
            </span>

            {startingPrice !== null && startingPrice > 0 && (
              <span
                className={cn(
                  "inline-flex items-center rounded-full px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider",
                  isInstant
                    ? "border border-white/15 bg-white/10 text-amber-200"
                    : "border border-black/15 bg-black/10 text-black",
                )}
              >
                From {formatGHS(startingPrice)}
              </span>
            )}

            {bundleCount > 0 && (
              <span
                className={cn(
                  "inline-flex items-center rounded-full px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider",
                  isInstant
                    ? "border border-emerald-400/30 bg-emerald-500/15 text-emerald-300"
                    : "border border-black/15 bg-white/50 text-black",
                )}
              >
                {bundleCount} {bundleCount === 1 ? "Plan" : "Plans"}
              </span>
            )}
          </div>

          <h2 className="font-display text-xl font-extrabold leading-tight tracking-tight sm:text-2xl lg:text-[1.75rem]">
            {isInstant
              ? "MTN Instant data, delivered in seconds."
              : "MTN Non-Expiry bundles at wholesale prices."}
          </h2>

          <p
            className={cn(
              "max-w-xl text-xs leading-relaxed sm:text-sm",
              isInstant ? "text-slate-300" : "text-black/80",
            )}
          >
            {isInstant
              ? "Skip the standard queue. Verify your MTN number below, pay with MoMo or Wallet, and receive data within seconds."
              : "Data that never expires—from 1GB everyday top-ups to 50GB heavy bundles. Best value per GB across Ghana."}
          </p>

          <div
            className={cn(
              "flex flex-wrap items-center gap-x-4 gap-y-1.5 pt-0.5 text-[11px] font-bold sm:text-xs",
              isInstant ? "text-slate-200" : "text-black/85",
            )}
          >
            {isInstant ? (
              <>
                <span className="inline-flex items-center gap-1.5">
                  <Zap className="h-3.5 w-3.5 shrink-0 text-[#ffcc00]" /> Delivered in seconds
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-emerald-400" /> Pre-checked eligibility
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-400" /> MoMo & Wallet
                </span>
              </>
            ) : (
              <>
                <span className="inline-flex items-center gap-1.5">
                  <ShieldCheck className="h-3.5 w-3.5 shrink-0" /> Zero expiry date
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <Clock className="h-3.5 w-3.5 shrink-0" /> 10–60 min queue
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <CheckCircle2 className="h-3.5 w-3.5 shrink-0" /> Any MTN SIM
                </span>
              </>
            )}
          </div>
        </div>

        {/* Cross-tier quick switch: compact horizontal bar on mobile/tablet, side card on xl+ */}
        <div
          className={cn(
            "flex w-full min-w-0 shrink-0 flex-row items-center justify-between gap-2.5 rounded-xl border px-3 py-2.5 sm:gap-3 sm:rounded-2xl sm:px-3.5 xl:w-[240px] xl:flex-col xl:items-stretch xl:gap-2 xl:p-4",
            isInstant
              ? "border-white/15 bg-white/[0.06] backdrop-blur-sm"
              : "border-black/15 bg-black/90 text-white",
          )}
        >
          <div className="min-w-0 flex-1">
            <span className="block text-[10px] font-bold uppercase tracking-wider text-amber-300">
              {isInstant ? "Want lower prices?" : "Need it in seconds?"}
            </span>
            <p className="mt-0.5 hidden text-xs leading-relaxed text-slate-300 xl:block">
              {isInstant
                ? "MTN Non-Expiry works on every MTN SIM with the lowest per-GB rates."
                : "Switch to MTN Instant for express delivery in seconds on eligible lines."}
            </p>
            <p className="mt-0.5 truncate text-[11px] text-slate-300 xl:hidden">
              {isInstant ? "Lowest per-GB Non-Expiry" : "Express priority dispatch"}
            </p>
          </div>
          <Button
            asChild
            size="sm"
            className={cn(
              "h-9 shrink-0 rounded-xl px-3 text-xs font-bold xl:mt-1 xl:w-full",
              isInstant
                ? "bg-white text-black hover:bg-slate-200"
                : "bg-[#ffcc00] text-black hover:bg-[#ffdb4d]",
            )}
          >
            <Link to={isInstant ? "/mtn" : "/mtn-instant"}>
              <span className="sm:hidden">{isInstant ? "Non-Expiry" : "Instant ⚡"}</span>
              <span className="hidden sm:inline">{isInstant ? "MTN Non-Expiry" : "Try MTN Instant ⚡"}</span>
              <ArrowRight className="ml-1 h-3.5 w-3.5 shrink-0" />
            </Link>
          </Button>
        </div>
      </div>
    </section>
  );
}

export function MtnComparisonStrip({ activeTier }: { activeTier: "regular" | "instant" }) {
  const tiers = [
    {
      id: "regular" as const,
      title: "MTN Non-Expiry",
      badge: "Best Value",
      to: "/mtn",
      speed: "10 – 60 min",
      eligibility: "All MTN SIMs",
      bestFor: "Lowest cost per GB",
    },
    {
      id: "instant" as const,
      title: "MTN Instant ⚡",
      badge: "Fastest",
      to: "/mtn-instant",
      speed: "Seconds",
      eligibility: "Checked live",
      bestFor: "Urgent top-ups",
    },
  ];

  return (
    <div className="w-full min-w-0 max-w-full rounded-2xl border border-border bg-card p-3.5 shadow-soft sm:p-4 md:p-5">
      <div className="mb-3 flex items-center justify-between">
        <div>
          <p className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">Compare MTN Tiers</p>
          <h3 className="text-sm font-bold text-foreground">Non-Expiry vs. MTN Instant</h3>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 sm:gap-3">
        {tiers.map((item) => {
          const isCurrent = item.id === activeTier;
          return (
            <div
              key={item.id}
              className={cn(
                "flex min-w-0 flex-col justify-between rounded-xl border p-3 transition-colors sm:p-3.5",
                isCurrent
                  ? item.id === "instant"
                    ? "border-amber-500/45 bg-amber-500/[0.06]"
                    : "border-[#e6b800]/60 bg-[#ffcc00]/[0.08]"
                  : "border-border bg-background/60",
              )}
            >
              <div className="min-w-0">
                <div className="flex flex-wrap items-center justify-between gap-1.5">
                  <span className="truncate text-sm font-bold text-foreground">{item.title}</span>
                  <span
                    className={cn(
                      "shrink-0 rounded-full px-2 py-0.5 text-[9px] font-bold uppercase tracking-wider",
                      isCurrent
                        ? "bg-primary text-primary-foreground"
                        : "bg-secondary text-muted-foreground",
                    )}
                  >
                    {isCurrent ? "Viewing" : item.badge}
                  </span>
                </div>
                <dl className="mt-2.5 space-y-1.5 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <dt className="shrink-0 text-muted-foreground">Delivery</dt>
                    <dd className="min-w-0 truncate text-right font-semibold text-foreground">{item.speed}</dd>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <dt className="shrink-0 text-muted-foreground">Eligibility</dt>
                    <dd className="min-w-0 truncate text-right font-semibold text-foreground">{item.eligibility}</dd>
                  </div>
                  <div className="flex items-center justify-between gap-2">
                    <dt className="shrink-0 text-muted-foreground">Best for</dt>
                    <dd className="min-w-0 truncate text-right font-semibold text-foreground">{item.bestFor}</dd>
                  </div>
                </dl>
              </div>

              {!isCurrent && (
                <Link
                  to={item.to}
                  className="mt-3 inline-flex items-center gap-1 text-xs font-bold text-foreground hover:underline"
                >
                  Switch to {item.title} <ArrowRight className="h-3 w-3 shrink-0" />
                </Link>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
