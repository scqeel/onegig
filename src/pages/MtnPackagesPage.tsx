import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { ArrowRight, CheckCircle2, Clock, Search, ShieldCheck, Sparkles, Zap } from "lucide-react";
import { PublicLayout } from "@/components/PublicLayout";
import { BuyDataFlow } from "@/components/buy/BuyDataFlow";
import { MtnComparisonStrip, MtnTierBanner } from "@/components/buy/MtnTierBanner";
import { MtnStatusWidget } from "@/components/MtnStatusWidget";
import { Button } from "@/components/ui/button";
import { useBundles, useNetworks } from "@/hooks/useNetworksAndBundles";
import {
  bundleSizeInGb,
  matchesSizeBucket,
  splitMtnBundles,
  type MtnSizeBucket,
} from "@/lib/mtnInstant";
import { cn } from "@/lib/utils";

const SIZE_BUCKETS: { id: MtnSizeBucket; label: string; hint: string }[] = [
  { id: "all", label: "All Sizes", hint: "Every bundle" },
  { id: "everyday", label: "1–5GB", hint: "Everyday" },
  { id: "heavy", label: "6–20GB", hint: "Heavy use" },
  { id: "mega", label: "25GB+", hint: "Mega value" },
];

const CARD = "overflow-hidden rounded-2xl border border-border bg-card shadow-soft";
const CARD_HEADING =
  "border-b border-border bg-secondary/40 px-4 py-3 text-[10px] font-bold uppercase tracking-wider text-muted-foreground";

export default function MtnPackagesPage() {
  const [sizeBucket, setSizeBucket] = useState<MtnSizeBucket>("all");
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
    const prices = regularBundles
      .map((b) => Number(b.user_price ?? b.base_price ?? 0))
      .filter((p) => Number.isFinite(p) && p > 0);
    return prices.length > 0 ? Math.min(...prices) : null;
  }, [regularBundles]);

  const matchingCount = useMemo(
    () =>
      regularBundles.filter((b) =>
        matchesSizeBucket(bundleSizeInGb(b.size_label, b.size_mb), sizeBucket),
      ).length,
    [regularBundles, sizeBucket],
  );

  return (
    <PublicLayout
      active="mtn"
      title="MTN Packages"
      subtitle="Wholesale MTN Non-Expiry data bundles for every MTN Ghana line — zero expiry, best cedi-per-GB value."
      topActions={
        <div className="grid w-full grid-cols-2 gap-2 sm:flex sm:w-auto sm:items-center">
          <Button asChild variant="outline" className="h-9 w-full rounded-xl px-3 text-xs font-semibold sm:w-auto sm:px-3.5">
            <Link to="/track">
              <Search className="mr-1.5 h-3.5 w-3.5 shrink-0" />
              <span className="truncate">Track Order</span>
            </Link>
          </Button>
          <Button asChild className="h-9 w-full rounded-xl bg-[#ffcc00] px-3 text-xs font-bold text-black hover:bg-[#ffdb4d] sm:w-auto sm:px-4">
            <Link to="/mtn-instant">
              <Zap className="mr-1.5 h-3.5 w-3.5 shrink-0 fill-current" />
              <span className="truncate">MTN Instant</span>
            </Link>
          </Button>
        </div>
      }
    >
      <MtnTierBanner
        tier="regular"
        bundleCount={regularBundles.length}
        startingPrice={startingPrice}
      />

      <div className="grid w-full min-w-0 grid-cols-1 items-start gap-4 xl:grid-cols-[minmax(0,1fr)_280px] xl:gap-5 2xl:grid-cols-[minmax(0,1fr)_300px]">
        <div className="min-w-0 space-y-4">
          {/* Catalog Card */}
          <div className={CARD}>
            <div className="flex flex-col gap-3 border-b border-border bg-secondary/30 p-4 sm:flex-row sm:items-center sm:justify-between md:px-6">
              <div>
                <p className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                  MTN Non-Expiry Catalog
                </p>
                <h2 className="mt-0.5 text-base font-bold text-foreground">
                  Choose your data size
                  {regularBundles.length > 0 && (
                    <span className="ml-2 text-xs font-medium text-muted-foreground">
                      ({matchingCount} {matchingCount === 1 ? "bundle" : "bundles"})
                    </span>
                  )}
                </h2>
              </div>

              <div className="flex flex-wrap gap-1.5">
                {SIZE_BUCKETS.map((bucket) => {
                  const active = sizeBucket === bucket.id;
                  return (
                    <button
                      key={bucket.id}
                      type="button"
                      onClick={() => setSizeBucket(bucket.id)}
                      className={cn(
                        "rounded-xl border px-3 py-1.5 text-xs font-bold transition-all active:scale-95",
                        active
                          ? "border-[#e6b800] bg-[#ffcc00] text-black shadow-soft"
                          : "border-border bg-background text-muted-foreground hover:border-[#e6b800]/50 hover:text-foreground",
                      )}
                    >
                      {bucket.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="p-3 sm:p-4 md:p-5">
              <BuyDataFlow
                lockedNetworkCode="MTN"
                lockedTier="regular"
                hideNetworkPicker
                sizeBucket={sizeBucket}
              />
            </div>
          </div>

          <MtnComparisonStrip activeTier="regular" />
        </div>

        {/* Supporting Sidebar */}
        <aside className="grid w-full min-w-0 grid-cols-1 gap-3.5 md:grid-cols-2 xl:sticky xl:top-5 xl:grid-cols-1 xl:gap-4">
          <div className="min-w-0 md:col-span-2 xl:col-span-1">
            <MtnStatusWidget />
          </div>

          <div className={CARD}>
            <p className={CARD_HEADING}>Why MTN Non-Expiry?</p>
            <div className="space-y-3.5 p-4 text-xs">
              <div className="flex gap-3">
                <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-amber-500/25 bg-amber-500/10 text-amber-600 dark:text-amber-400">
                  <ShieldCheck className="h-4 w-4" />
                </div>
                <div>
                  <p className="font-semibold text-foreground">Data never expires</p>
                  <p className="mt-0.5 leading-relaxed text-muted-foreground">
                    Use your megabytes at your own pace—no 30-day cutoffs or lost balances.
                  </p>
                </div>
              </div>
              <div className="flex gap-3">
                <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-amber-500/25 bg-amber-500/10 text-amber-600 dark:text-amber-400">
                  <Sparkles className="h-4 w-4" />
                </div>
                <div>
                  <p className="font-semibold text-foreground">Works on any MTN SIM</p>
                  <p className="mt-0.5 leading-relaxed text-muted-foreground">
                    No pre-approval required—compatible with standard MTN Ghana prepaid numbers.
                  </p>
                </div>
              </div>
              <div className="flex gap-3">
                <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-emerald-500/25 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400">
                  <Clock className="h-4 w-4" />
                </div>
                <div>
                  <p className="font-semibold text-foreground">10–60 min standard queue</p>
                  <p className="mt-0.5 leading-relaxed text-muted-foreground">
                    Automated dispatch with SMS confirmation and 100% auto-refund protection.
                  </p>
                </div>
              </div>
            </div>
          </div>

          <div className="rounded-2xl border border-amber-500/35 bg-gradient-to-br from-[#12141c] to-[#11221b] p-4 text-white shadow-soft">
            <div className="flex items-center gap-2">
              <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-[#ffcc00] text-black">
                <Zap className="h-4 w-4 fill-current" />
              </span>
              <div>
                <p className="text-xs font-bold text-[#ffcc00]">Need it in seconds?</p>
                <p className="text-[11px] text-slate-300">
                  {instantBundles.length > 0
                    ? `${instantBundles.length} MTN Instant plans ready`
                    : "Check MTN Instant eligibility"}
                </p>
              </div>
            </div>
            <p className="mt-2.5 text-xs leading-relaxed text-slate-300">
              MTN Instant delivers on a priority express channel right after payment—ideal for urgent browsing.
            </p>
            <Button
              asChild
              size="sm"
              className="mt-3 h-9 w-full rounded-xl bg-[#ffcc00] text-xs font-bold text-black hover:bg-[#ffdb4d]"
            >
              <Link to="/mtn-instant">
                Go to MTN Instant <ArrowRight className="ml-1.5 h-3.5 w-3.5" />
              </Link>
            </Button>
          </div>

          <div className="flex items-center gap-2 rounded-2xl border border-border bg-card px-4 py-3 text-xs font-semibold text-muted-foreground shadow-soft">
            <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-500" />
            <span>Need Telecel or AirtelTigo?</span>
            <Link to="/buy" className="ml-auto text-foreground hover:underline">
              All networks
            </Link>
          </div>
        </aside>
      </div>
    </PublicLayout>
  );
}
