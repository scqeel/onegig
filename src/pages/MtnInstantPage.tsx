import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  CreditCard,
  Search,
  ShieldCheck,
  Sparkles,
  Zap,
} from "lucide-react";
import { PublicLayout } from "@/components/PublicLayout";
import { BuyDataFlow } from "@/components/buy/BuyDataFlow";
import { MtnComparisonStrip, MtnTierBanner } from "@/components/buy/MtnTierBanner";
import { VerifiedPhoneInput } from "@/components/VerifiedPhoneInput";
import { MtnStatusWidget } from "@/components/MtnStatusWidget";
import { Button } from "@/components/ui/button";
import { useBundles, useNetworks } from "@/hooks/useNetworksAndBundles";
import { bundleSizeInGb, splitMtnBundles } from "@/lib/mtnInstant";

const CARD = "min-w-0 max-w-full overflow-hidden rounded-2xl border border-border bg-card shadow-soft";
const CARD_HEADING =
  "border-b border-border bg-secondary/40 px-4 py-3 text-[10px] font-bold uppercase tracking-wider text-muted-foreground";

const INSTANT_STEPS = [
  {
    icon: ShieldCheck,
    step: "01",
    title: "Check your line",
    desc: "Enter your MTN number above to confirm it is eligible for instant priority delivery.",
  },
  {
    icon: CreditCard,
    step: "02",
    title: "Pick size & pay",
    desc: "Tap any MTN Instant bundle and complete payment via MoMo or your OneGig wallet.",
  },
  {
    icon: Zap,
    step: "03",
    title: "Arrives in seconds",
    desc: "Your data dispatches immediately over the express channel—no standard waiting queue.",
  },
];

export default function MtnInstantPage() {
  const [recipientPhone, setRecipientPhone] = useState("");
  const [isEligible, setIsEligible] = useState<boolean | null>(null);

  const { data: networks = [] } = useNetworks();
  const mtnNetwork = useMemo(
    () => networks.find((n) => n.code.toUpperCase() === "MTN") ?? null,
    [networks],
  );
  const { data: allMtnBundles = [] } = useBundles(mtnNetwork?.id ?? null);
  const { regular: regularBundles, instant: instantBundles } = useMemo(
    () => splitMtnBundles(allMtnBundles),
    [allMtnBundles],
  );

  const startingPrice = useMemo(() => {
    const prices = instantBundles
      .map((b) => Number(b.user_price ?? b.base_price ?? 0))
      .filter((p) => Number.isFinite(p) && p > 0);
    return prices.length > 0 ? Math.min(...prices) : null;
  }, [instantBundles]);

  // Use the smallest active MTN Instant size (or 1GB fallback) for upfront eligibility pre-checks.
  const precheckCapacityGb = useMemo(() => {
    if (instantBundles.length > 0) {
      return bundleSizeInGb(instantBundles[0].size_label, instantBundles[0].size_mb) || 1;
    }
    return 1;
  }, [instantBundles]);

  return (
    <PublicLayout
      active="mtn-instant"
      title="MTN Instant"
      subtitle="Express MTN data delivered in seconds on eligible numbers, with live pre-checkout eligibility verification."
      topActions={
        <div className="grid w-full grid-cols-2 gap-2 sm:flex sm:w-auto sm:items-center">
          <Button asChild variant="outline" className="h-9 w-full rounded-xl px-3 text-xs font-semibold sm:w-auto sm:px-3.5">
            <Link to="/track">
              <Search className="mr-1.5 h-3.5 w-3.5 shrink-0" />
              <span className="truncate">Track Order</span>
            </Link>
          </Button>
          <Button asChild variant="outline" className="h-9 w-full rounded-xl px-3 text-xs font-semibold sm:w-auto sm:px-3.5">
            <Link to="/mtn">
              <span className="truncate">MTN Non-Expiry</span>
            </Link>
          </Button>
        </div>
      }
    >
      <MtnTierBanner
        tier="instant"
        bundleCount={instantBundles.length}
        startingPrice={startingPrice}
      />

      <div className="grid w-full min-w-0 grid-cols-1 items-start gap-4 xl:grid-cols-[minmax(0,1fr)_280px] xl:gap-5 2xl:grid-cols-[minmax(0,1fr)_300px]">
        <div className="min-w-0 space-y-4">
          {/* Upfront Live Eligibility Checker */}
          <section className={CARD}>
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-secondary/30 px-3.5 py-3 sm:px-4 sm:py-3.5 md:px-5">
              <div className="flex min-w-0 items-center gap-2.5">
                <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-amber-500/15 text-amber-600 dark:text-amber-400">
                  <ShieldCheck className="h-4 w-4" />
                </div>
                <div className="min-w-0">
                  <h2 className="truncate text-sm font-bold text-foreground">
                    Step 1 · Pre-check Eligibility
                  </h2>
                  <p className="text-[11px] leading-snug text-muted-foreground">
                    Enter your MTN number now and we'll pre-fill it at checkout.
                  </p>
                </div>
              </div>
              <span className="shrink-0 rounded-full border border-emerald-500/25 bg-emerald-500/10 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-emerald-600 dark:text-emerald-400">
                Live Check
              </span>
            </div>

            <div className="space-y-3 p-3.5 sm:p-4 md:p-5">
              <VerifiedPhoneInput
                value={recipientPhone}
                onChange={setRecipientPhone}
                networkCode="MTN"
                label="MTN Recipient Number"
                showAccountName={false}
                mtnInstantCapacityGb={precheckCapacityGb}
                onMtnInstantEligibilityChange={setIsEligible}
              />

              {isEligible === true && (
                <div className="flex items-start gap-2 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3 py-2.5 text-xs font-semibold text-emerald-700 dark:text-emerald-300">
                  <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
                  <span className="min-w-0 break-words">
                    Number confirmed for MTN Instant! Tap any bundle below to pay and receive in seconds.
                  </span>
                </div>
              )}

              {isEligible === false && (
                <div className="flex flex-col gap-3 rounded-xl border border-amber-500/35 bg-amber-500/10 p-3 text-xs sm:flex-row sm:items-center sm:justify-between sm:p-3.5">
                  <div className="flex min-w-0 items-start gap-2.5">
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
                    <div className="min-w-0">
                      <p className="font-bold text-foreground">
                        Not eligible for MTN Instant yet
                      </p>
                      <p className="mt-0.5 break-words text-muted-foreground">
                        You can still send data right now using MTN Non-Expiry—it works on every MTN SIM without pre-approval.
                      </p>
                    </div>
                  </div>
                  <Button
                    asChild
                    size="sm"
                    className="h-9 w-full shrink-0 rounded-xl bg-[#ffcc00] text-xs font-bold text-black hover:bg-[#ffdb4d] sm:w-auto"
                  >
                    <Link to="/mtn">
                      Use MTN Non-Expiry <ArrowRight className="ml-1.5 h-3.5 w-3.5 shrink-0" />
                    </Link>
                  </Button>
                </div>
              )}
            </div>
          </section>

          {/* MTN Instant Bundle Grid */}
          <section className={CARD}>
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-secondary/30 px-3.5 py-3 sm:px-4 sm:py-3.5 md:px-5">
              <div className="min-w-0">
                <p className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                  Step 2 · Express Bundles
                </p>
                <h2 className="mt-0.5 truncate text-sm font-bold text-foreground sm:text-base">
                  Select an MTN Instant bundle
                </h2>
              </div>
              {instantBundles.length > 0 && (
                <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-amber-500/15 px-2.5 py-1 text-[10px] font-bold text-amber-700 dark:text-amber-300">
                  <Zap className="h-3 w-3 shrink-0 fill-current" /> {instantBundles.length} Express Plans
                </span>
              )}
            </div>

            <div className="p-3 sm:p-4 md:p-5">
              <BuyDataFlow
                lockedNetworkCode="MTN"
                lockedTier="instant"
                hideNetworkPicker
                externalPhone={recipientPhone}
                emptyTierState={
                  <div className="rounded-2xl border border-dashed border-amber-500/35 bg-amber-500/[0.04] px-4 py-6 text-center sm:p-7">
                    <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-2xl bg-amber-500/15 text-amber-600 dark:text-amber-400">
                      <Zap className="h-5 w-5" />
                    </div>
                    <h3 className="mt-3 text-sm font-bold text-foreground sm:text-base">
                      MTN Instant bundles are currently updating
                    </h3>
                    <p className="mx-auto mt-1.5 max-w-md text-xs leading-relaxed text-muted-foreground">
                      No MTN Instant packages are active right now. You can pre-check your number above or order from our{" "}
                      {regularBundles.length > 0 ? `${regularBundles.length} active ` : ""}
                      MTN Non-Expiry bundles at wholesale prices.
                    </p>
                    <div className="mt-4 flex flex-col justify-center gap-2 sm:flex-row sm:flex-wrap sm:gap-2.5">
                      <Button
                        asChild
                        className="h-10 w-full rounded-xl bg-[#ffcc00] px-5 text-xs font-bold text-black hover:bg-[#ffdb4d] sm:w-auto"
                      >
                        <Link to="/mtn">
                          Browse MTN Non-Expiry <ArrowRight className="ml-1.5 h-3.5 w-3.5 shrink-0" />
                        </Link>
                      </Button>
                      <Button asChild variant="outline" className="h-10 w-full rounded-xl px-4 text-xs font-semibold sm:w-auto">
                        <Link to="/buy">All Networks</Link>
                      </Button>
                    </div>
                  </div>
                }
              />
            </div>
          </section>

          {/* How MTN Instant Works */}
          <section className="space-y-2.5 sm:space-y-3">
            <div>
              <p className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">How it works</p>
              <h3 className="mt-0.5 text-sm font-bold text-foreground sm:text-base">Express delivery in 3 quick steps</h3>
            </div>
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3 sm:gap-3">
              {INSTANT_STEPS.map(({ icon: Icon, step, title, desc }) => (
                <div key={step} className="flex items-start gap-3 rounded-2xl border border-border bg-card p-3.5 shadow-soft sm:block sm:p-4">
                  <div className="flex shrink-0 items-center justify-between sm:w-full">
                    <div className="flex h-9 w-9 items-center justify-center rounded-xl border border-amber-500/25 bg-amber-500/10 text-amber-600 dark:text-amber-400">
                      <Icon className="h-4 w-4" />
                    </div>
                    <span className="hidden text-[10px] font-bold uppercase tracking-wider text-muted-foreground sm:inline">
                      Step {step}
                    </span>
                  </div>
                  <div className="min-w-0 sm:mt-3">
                    <span className="block text-[10px] font-bold uppercase tracking-wider text-muted-foreground sm:hidden">
                      Step {step}
                    </span>
                    <h4 className="text-sm font-bold text-foreground">{title}</h4>
                    <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground sm:mt-1">{desc}</p>
                  </div>
                </div>
              ))}
            </div>
          </section>

          <MtnComparisonStrip activeTier="instant" />
        </div>

        {/* Supporting Sidebar: 2-col balanced grid on tablets, single sticky rail on xl+ */}
        <aside className="grid w-full min-w-0 grid-cols-1 gap-3.5 md:grid-cols-2 xl:sticky xl:top-5 xl:grid-cols-1 xl:gap-4">
          <div className="min-w-0 md:col-span-2 xl:col-span-1">
            <MtnStatusWidget />
          </div>

          <div className={CARD}>
            <p className={CARD_HEADING}>Good to know</p>
            <div className="space-y-3 p-4 text-xs leading-relaxed text-muted-foreground">
              <p>
                <strong className="text-foreground">Eligibility protection:</strong> We check your MTN number before payment so you never pay for an ineligible instant order.
              </p>
              <p>
                <strong className="text-foreground">Auto-approval queue:</strong> If a number isn't eligible yet, it is submitted for approval automatically—check back later or use MTN Non-Expiry immediately.
              </p>
              <p>
                <strong className="text-foreground">Dedicated routing:</strong> MTN Instant orders never silently downgrade to regular slower bundles.
              </p>
            </div>
          </div>

          <div className="flex min-w-0 flex-col justify-between rounded-2xl border border-[#e6b800]/50 bg-[#ffcc00]/10 p-4 shadow-soft">
            <div className="flex items-center gap-2.5">
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-[#ffcc00] text-black">
                <Sparkles className="h-4 w-4" />
              </span>
              <div className="min-w-0">
                <p className="truncate text-xs font-bold text-foreground">Want lowest per-GB rates?</p>
                <p className="truncate text-[11px] text-muted-foreground">
                  {regularBundles.length} MTN Non-Expiry bundles available
                </p>
              </div>
            </div>
            <Button
              asChild
              size="sm"
              variant="outline"
              className="mt-3 h-9 w-full rounded-xl border-[#e6b800]/60 bg-background text-xs font-bold text-foreground hover:bg-[#ffcc00]/20"
            >
              <Link to="/mtn">
                View MTN Non-Expiry <ArrowRight className="ml-1.5 h-3.5 w-3.5 shrink-0" />
              </Link>
            </Button>
          </div>
        </aside>
      </div>
    </PublicLayout>
  );
}
