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
        "relative overflow-hidden rounded-2xl border p-5 shadow-float md:p-7",
        isInstant
          ? "border-amber-500/35 bg-gradient-to-br from-[#12141c] via-[#171923] to-[#11221b] text-white"
          : "border-[#e6b800]/40 bg-gradient-to-br from-[#ffcc00] via-[#ffd426] to-[#f2b800] text-[#141414]",
      )}
    >
      {/* Subtle geometric decoration */}
      <div
        aria-hidden="true"
        className={cn(
          "pointer-events-none absolute -right-14 -top-14 h-52 w-52 rounded-full blur-3xl",
          isInstant ? "bg-[#ffcc00]/20" : "bg-white/40",
        )}
      />
      <div
        aria-hidden="true"
        className={cn(
          "pointer-events-none absolute -bottom-16 right-24 h-44 w-44 rounded-full blur-3xl",
          isInstant ? "bg-emerald-500/20" : "bg-amber-600/20",
        )}
      />

      <div className="relative flex flex-col justify-between gap-5 lg:flex-row lg:items-center">
        <div className="max-w-2xl space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <span
              className={cn(
                "inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-[10px] font-extrabold uppercase tracking-wider",
                isInstant
                  ? "bg-[#ffcc00] text-black shadow-sm"
                  : "bg-black text-[#ffcc00]",
              )}
            >
              {isInstant ? <Zap className="h-3 w-3 fill-current" /> : <Sparkles className="h-3 w-3" />}
              {isInstant ? "MTN Instant · Priority Channel" : "MTN Ghana · Non-Expiry"}
            </span>

            {startingPrice !== null && startingPrice > 0 && (
              <span
                className={cn(
                  "inline-flex items-center rounded-full px-3 py-1 text-[10px] font-bold uppercase tracking-wider",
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
                  "inline-flex items-center rounded-full px-3 py-1 text-[10px] font-bold uppercase tracking-wider",
                  isInstant
                    ? "border border-emerald-400/30 bg-emerald-500/15 text-emerald-300"
                    : "border border-black/15 bg-white/50 text-black",
                )}
              >
                {bundleCount} Active {bundleCount === 1 ? "Plan" : "Plans"}
              </span>
            )}
          </div>

          <h2 className="font-display text-2xl font-extrabold tracking-tight sm:text-3xl">
            {isInstant
              ? "MTN Instant data, delivered in seconds."
              : "MTN Non-Expiry bundles at wholesale prices."}
          </h2>

          <p
            className={cn(
              "max-w-xl text-sm leading-relaxed",
              isInstant ? "text-slate-300" : "text-black/80",
            )}
          >
            {isInstant
              ? "Skip the standard queue. Verify your MTN number below to confirm instant eligibility, pay with MoMo or Wallet, and receive your data within seconds."
              : "Data that never expires—from 1GB everyday top-ups to 50GB heavy bundles. Best value per gigabyte across Ghana with automatic fulfillment."}
          </p>

          <div
            className={cn(
              "flex flex-wrap items-center gap-x-5 gap-y-2 pt-1 text-xs font-bold",
              isInstant ? "text-slate-200" : "text-black/85",
            )}
          >
            {isInstant ? (
              <>
                <span className="inline-flex items-center gap-1.5">
                  <Zap className="h-3.5 w-3.5 text-[#ffcc00]" /> Delivered in seconds
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <ShieldCheck className="h-3.5 w-3.5 text-emerald-400" /> Pre-checked eligibility
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" /> MoMo & Wallet
                </span>
              </>
            ) : (
              <>
                <span className="inline-flex items-center gap-1.5">
                  <ShieldCheck className="h-3.5 w-3.5" /> Zero expiry date
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <Clock className="h-3.5 w-3.5" /> 10–60 min standard queue
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <CheckCircle2 className="h-3.5 w-3.5" /> Works on any MTN SIM
                </span>
              </>
            )}
          </div>
        </div>

        {/* Cross-tier quick switch CTA */}
        <div
          className={cn(
            "flex shrink-0 flex-col gap-2 rounded-2xl border p-4 sm:min-w-[235px]",
            isInstant
              ? "border-white/15 bg-white/[0.06] backdrop-blur-sm"
              : "border-black/15 bg-black/90 text-white",
          )}
        >
          <span className="text-[10px] font-bold uppercase tracking-wider text-amber-300">
            {isInstant ? "Looking for lower prices?" : "Need it right now?"}
          </span>
          <p className="text-xs leading-relaxed text-slate-300">
            {isInstant
              ? "MTN Non-Expiry works on every MTN SIM with the lowest per-GB rates."
              : "Switch to MTN Instant for express delivery in seconds on eligible lines."}
          </p>
          <Button
            asChild
            size="sm"
            className={cn(
              "mt-1 h-9 w-full rounded-xl text-xs font-bold",
              isInstant
                ? "bg-white text-black hover:bg-slate-200"
                : "bg-[#ffcc00] text-black hover:bg-[#ffdb4d]",
            )}
          >
            <Link to={isInstant ? "/mtn" : "/mtn-instant"}>
              {isInstant ? "Browse MTN Non-Expiry" : "Try MTN Instant ⚡"}
              <ArrowRight className="ml-1.5 h-3.5 w-3.5" />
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
      speed: "10 – 60 minutes",
      eligibility: "Works on all MTN SIMs",
      bestFor: "Lowest cost per GB & bulk savings",
    },
    {
      id: "instant" as const,
      title: "MTN Instant ⚡",
      badge: "Fastest",
      to: "/mtn-instant",
      speed: "Seconds (priority dispatch)",
      eligibility: "Checked live before payment",
      bestFor: "Urgent top-ups & instant browsing",
    },
  ];

  return (
    <div className="rounded-2xl border border-border bg-card p-4 shadow-soft md:p-5">
      <div className="mb-3 flex items-center justify-between">
        <div>
          <p className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">Compare MTN Tiers</p>
          <h3 className="text-sm font-bold text-foreground">Non-Expiry vs. MTN Instant</h3>
        </div>
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        {tiers.map((item) => {
          const isCurrent = item.id === activeTier;
          return (
            <div
              key={item.id}
              className={cn(
                "flex flex-col justify-between rounded-xl border p-3.5 transition-colors",
                isCurrent
                  ? item.id === "instant"
                    ? "border-amber-500/45 bg-amber-500/[0.06]"
                    : "border-[#e6b800]/60 bg-[#ffcc00]/[0.08]"
                  : "border-border bg-background/60",
              )}
            >
              <div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-bold text-foreground">{item.title}</span>
                  <span
                    className={cn(
                      "rounded-full px-2 py-0.5 text-[9px] font-bold uppercase tracking-wider",
                      isCurrent
                        ? "bg-primary text-primary-foreground"
                        : "bg-secondary text-muted-foreground",
                    )}
                  >
                    {isCurrent ? "Viewing" : item.badge}
                  </span>
                </div>
                <dl className="mt-2.5 space-y-1.5 text-xs">
                  <div className="flex justify-between gap-2">
                    <dt className="text-muted-foreground">Delivery</dt>
                    <dd className="font-semibold text-foreground">{item.speed}</dd>
                  </div>
                  <div className="flex justify-between gap-2">
                    <dt className="text-muted-foreground">Eligibility</dt>
                    <dd className="font-semibold text-foreground">{item.eligibility}</dd>
                  </div>
                  <div className="flex justify-between gap-2">
                    <dt className="text-muted-foreground">Best for</dt>
                    <dd className="text-right font-semibold text-foreground">{item.bestFor}</dd>
                  </div>
                </dl>
              </div>

              {!isCurrent && (
                <Link
                  to={item.to}
                  className="mt-3 inline-flex items-center gap-1 text-xs font-bold text-foreground hover:underline"
                >
                  Switch to {item.title} <ArrowRight className="h-3 w-3" />
                </Link>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
