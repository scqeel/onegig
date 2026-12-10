import { useEffect, useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Loader2, RefreshCw, Zap } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { supabase } from "@/integrations/supabase/client";
import { useToast } from "@/hooks/use-toast";
import { formatGHS } from "@/lib/format";
import { bundleSizeInGb, isMtnInstantBundle } from "@/lib/mtnInstant";

/** Same key and shape as MTN_INSTANT_PRICING_SETTINGS_KEY in supabase/functions/_shared/datahub.ts. */
const MTN_INSTANT_PRICING_SETTINGS_KEY = "mtn_instant_pricing";
const DEFAULT_AGENT_MARKUP = 0.5;
const DEFAULT_ADMIN_MARKUP = 1;

interface StoredMtnInstantPricing {
  costs_by_size_gb?: Record<string, number>;
  agent_markup?: number;
  admin_markup?: number;
}

interface PricingBundle {
  network_id: string;
  size_label: string;
  size_mb: number;
}

interface PricingNetwork {
  id: string;
  code: string;
}

interface ProviderPlanSyncSummary {
  succeeded: boolean;
  lines: string[];
  offeredSizesGb: number[];
  bundlesNeedingPrices: string[];
}

/** Turns the sync_plans response into short sentences for the admin. */
function summarizeProviderPlanSync(syncResponse: any): ProviderPlanSyncSummary {
  const lines: string[] = [];
  const mtnInstantSync = syncResponse?.mtn_instant;
  const providerPackageSync = syncResponse?.provider_packages;

  if (mtnInstantSync?.ok) {
    lines.push(`DataHub offers ${mtnInstantSync.available_sizes_gb.map((sizeGb: number) => `${sizeGb}GB`).join(", ")}.`);
    if (mtnInstantSync.priced.length > 0) lines.push(`Priced and switched on: ${mtnInstantSync.priced.join(", ")}.`);
    if (mtnInstantSync.created.length > 0) lines.push(`Added ${mtnInstantSync.created.length} new bundle(s).`);
    if (mtnInstantSync.deactivated.length > 0) lines.push(`Switched off ${mtnInstantSync.deactivated.join(", ")} (no longer offered).`);
  } else if (mtnInstantSync?.error) {
    lines.push(`MTN Instant: ${mtnInstantSync.error}`);
  }

  if (providerPackageSync?.ok) {
    lines.push(`SwiftData: updated ${providerPackageSync.upserted} bundle(s), switched off ${providerPackageSync.deactivated}.`);
  } else if (providerPackageSync?.error) {
    lines.push(`SwiftData: ${providerPackageSync.error}`);
  }

  return {
    succeeded: Boolean(syncResponse?.success),
    lines,
    offeredSizesGb: mtnInstantSync?.ok ? mtnInstantSync.available_sizes_gb : [],
    bundlesNeedingPrices: mtnInstantSync?.ok ? mtnInstantSync.needs_pricing : [],
  };
}

function parseAmount(amountText: string): number | null {
  if (amountText.trim() === "") return null;
  const amount = Number(amountText);
  return Number.isFinite(amount) ? amount : NaN;
}

function roundToPesewas(amountInCedis: number): number {
  return Math.round(amountInCedis * 100) / 100;
}

/**
 * Sets the agent (wholesale) and admin (customer) prices of MTN Instant bundles from
 * DataHub's cost plus a markup, then syncs the bundles with DataHub's live sizes.
 */
export function MtnInstantPricingCard({
  bundles,
  networks,
}: {
  bundles: PricingBundle[];
  networks: PricingNetwork[];
}) {
  const queryClient = useQueryClient();
  const { toast } = useToast();

  const [costInputsBySizeGb, setCostInputsBySizeGb] = useState<Record<string, string>>({});
  const [agentMarkupInput, setAgentMarkupInput] = useState(String(DEFAULT_AGENT_MARKUP));
  const [adminMarkupInput, setAdminMarkupInput] = useState(String(DEFAULT_ADMIN_MARKUP));
  const [isSavingAndSyncing, setIsSavingAndSyncing] = useState(false);
  const [lastProviderPlanSync, setLastProviderPlanSync] = useState<ProviderPlanSyncSummary | null>(null);

  const { data: storedPricing } = useQuery({
    queryKey: ["mtn-instant-pricing"],
    queryFn: async () => {
      const { data: pricingRow, error } = await supabase
        .from("app_settings")
        .select("value")
        .eq("key", MTN_INSTANT_PRICING_SETTINGS_KEY)
        .maybeSingle();
      if (error) throw error;
      return (pricingRow?.value ?? {}) as StoredMtnInstantPricing;
    },
  });

  useEffect(() => {
    if (!storedPricing) return;
    const storedCostInputs: Record<string, string> = {};
    Object.entries(storedPricing.costs_by_size_gb ?? {}).forEach(([sizeKey, cost]) => {
      storedCostInputs[String(Number(sizeKey))] = String(cost);
    });
    setCostInputsBySizeGb(storedCostInputs);
    setAgentMarkupInput(String(storedPricing.agent_markup ?? DEFAULT_AGENT_MARKUP));
    setAdminMarkupInput(String(storedPricing.admin_markup ?? DEFAULT_ADMIN_MARKUP));
  }, [storedPricing]);

  // Every size worth pricing: existing MTN Instant bundles, sizes with a saved cost, and sizes DataHub just reported.
  const sizesGb = useMemo(() => {
    const mtnNetworkIds = new Set(networks.filter((network) => network.code?.toUpperCase() === "MTN").map((network) => network.id));
    const instantBundleSizes = bundles
      .filter((bundle) => mtnNetworkIds.has(bundle.network_id) && isMtnInstantBundle("MTN", bundle.size_label))
      .map((bundle) => bundleSizeInGb(bundle.size_label, bundle.size_mb));
    const savedCostSizes = Object.keys(costInputsBySizeGb).map(Number);
    const offeredSizes = lastProviderPlanSync?.offeredSizesGb ?? [];
    return [...new Set([...instantBundleSizes, ...savedCostSizes, ...offeredSizes])]
      .filter((sizeGb) => Number.isFinite(sizeGb) && sizeGb > 0)
      .sort((firstSize, secondSize) => firstSize - secondSize);
  }, [bundles, networks, costInputsBySizeGb, lastProviderPlanSync]);

  const agentMarkup = parseAmount(agentMarkupInput);
  const adminMarkup = parseAmount(adminMarkupInput);
  const markupError =
    agentMarkup === null || adminMarkup === null || Number.isNaN(agentMarkup) || Number.isNaN(adminMarkup) || agentMarkup < 0 || adminMarkup < 0
      ? "Enter both markups as amounts of 0 or more."
      : adminMarkup < agentMarkup
        ? "The admin markup must be at least the agent markup, or customers would pay less than agents."
        : null;
  const invalidCostSizes = sizesGb.filter((sizeGb) => {
    const cost = parseAmount(costInputsBySizeGb[String(sizeGb)] ?? "");
    return cost !== null && (Number.isNaN(cost) || cost <= 0);
  });

  const saveAndSync = async () => {
    setIsSavingAndSyncing(true);
    try {
      const costsBySizeGb: Record<string, number> = {};
      Object.entries(costInputsBySizeGb).forEach(([sizeKey, costText]) => {
        const cost = parseAmount(costText);
        if (cost !== null && cost > 0) costsBySizeGb[sizeKey] = roundToPesewas(cost);
      });

      const { error: saveError } = await supabase.from("app_settings").upsert({
        key: MTN_INSTANT_PRICING_SETTINGS_KEY,
        value: { costs_by_size_gb: costsBySizeGb, agent_markup: agentMarkup, admin_markup: adminMarkup },
      });
      if (saveError) throw saveError;

      const { data: syncResponse, error: invokeError } = await supabase.functions.invoke("admin-provider-action", {
        body: { action: "sync_plans" },
      });
      if (invokeError || syncResponse?.error) throw new Error(invokeError?.message || syncResponse?.error);

      const syncSummary = summarizeProviderPlanSync(syncResponse);
      setLastProviderPlanSync(syncSummary);
      queryClient.invalidateQueries({ queryKey: ["admin-pricing"] });
      queryClient.invalidateQueries({ queryKey: ["mtn-instant-pricing"] });
      toast({
        title: syncSummary.succeeded ? "MTN Instant prices saved and synced" : "Sync finished with problems",
        description: syncSummary.lines.join(" "),
        variant: syncSummary.succeeded ? "default" : "destructive",
      });
    } catch (saveOrSyncError: any) {
      toast({ title: "Save or sync failed", description: saveOrSyncError.message, variant: "destructive" });
    } finally {
      setIsSavingAndSyncing(false);
    }
  };

  return (
    <div className="overflow-hidden rounded-2xl border border-border bg-card shadow-soft">
      <div className="flex flex-col gap-4 border-b border-border bg-secondary/30 p-6 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="flex items-center gap-2 text-lg font-bold tracking-tight text-foreground">
            <Zap className="h-5 w-5 text-primary" /> MTN Instant Pricing
          </h2>
          <p className="mt-0.5 text-xs text-muted-foreground">
            Enter DataHub's cost per size. Agent price = cost + agent markup; admin (customer) price = cost + admin markup.
            Saving syncs the sizes DataHub offers and switches on every size that has a cost.
          </p>
        </div>
        <Button
          onClick={saveAndSync}
          disabled={isSavingAndSyncing || markupError !== null || invalidCostSizes.length > 0}
          className="h-10 shrink-0 rounded-xl text-xs font-semibold"
        >
          {isSavingAndSyncing ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <RefreshCw className="mr-1.5 h-4 w-4" />}
          {isSavingAndSyncing ? "Saving & Syncing..." : "Save Prices & Sync"}
        </Button>
      </div>

      <div className="space-y-5 p-6">
        <div className="grid gap-4 sm:grid-cols-2">
          <label className="space-y-1.5">
            <span className="block text-[10px] font-bold uppercase tracking-widest text-muted-foreground">Agent markup (GHS)</span>
            <Input type="number" inputMode="decimal" min="0" step="0.01" value={agentMarkupInput} onChange={(event) => setAgentMarkupInput(event.target.value)} className="h-11 rounded-xl" />
          </label>
          <label className="space-y-1.5">
            <span className="block text-[10px] font-bold uppercase tracking-widest text-muted-foreground">Admin markup (GHS)</span>
            <Input type="number" inputMode="decimal" min="0" step="0.01" value={adminMarkupInput} onChange={(event) => setAdminMarkupInput(event.target.value)} className="h-11 rounded-xl" />
          </label>
        </div>
        {markupError && <p className="text-xs font-semibold text-destructive">{markupError}</p>}

        {sizesGb.length === 0 ? (
          <p className="rounded-xl border border-dashed border-border p-4 text-center text-xs text-muted-foreground">
            No MTN Instant sizes yet. Press "Save Prices &amp; Sync" to load the sizes DataHub offers, then enter their costs.
          </p>
        ) : (
          <div className="overflow-x-auto rounded-xl border border-border">
            <table className="w-full text-sm">
              <thead className="bg-secondary/40 text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                <tr>
                  <th className="px-4 py-2.5 text-left">Size</th>
                  <th className="px-4 py-2.5 text-left">DataHub cost (GHS)</th>
                  <th className="px-4 py-2.5 text-right">Agent price</th>
                  <th className="px-4 py-2.5 text-right">Admin price</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {sizesGb.map((sizeGb) => {
                  const sizeKey = String(sizeGb);
                  const cost = parseAmount(costInputsBySizeGb[sizeKey] ?? "");
                  const hasUsableCost = cost !== null && !Number.isNaN(cost) && cost > 0 && markupError === null;
                  return (
                    <tr key={sizeKey}>
                      <td className="px-4 py-2 font-semibold text-foreground">{sizeGb}GB Instant</td>
                      <td className="px-4 py-2">
                        <Input
                          type="number"
                          inputMode="decimal"
                          min="0"
                          step="0.01"
                          placeholder="Not priced"
                          value={costInputsBySizeGb[sizeKey] ?? ""}
                          onChange={(event) => setCostInputsBySizeGb((previousInputs) => ({ ...previousInputs, [sizeKey]: event.target.value }))}
                          className="h-9 w-32 rounded-lg"
                        />
                      </td>
                      <td className="px-4 py-2 text-right tabular-nums text-foreground">
                        {hasUsableCost ? formatGHS(roundToPesewas(cost + (agentMarkup as number))) : "—"}
                      </td>
                      <td className="px-4 py-2 text-right font-semibold tabular-nums text-foreground">
                        {hasUsableCost ? formatGHS(roundToPesewas(cost + (adminMarkup as number))) : "—"}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        {invalidCostSizes.length > 0 && (
          <p className="text-xs font-semibold text-destructive">
            Costs must be more than 0 (check {invalidCostSizes.map((sizeGb) => `${sizeGb}GB`).join(", ")}). Leave a size empty to keep it switched off.
          </p>
        )}

        {lastProviderPlanSync && (
          <div className="space-y-1 rounded-xl border border-border bg-secondary/30 p-3 text-xs text-muted-foreground">
            {lastProviderPlanSync.lines.map((summaryLine) => (
              <p key={summaryLine}>{summaryLine}</p>
            ))}
            {lastProviderPlanSync.bundlesNeedingPrices.length > 0 && (
              <p className="font-semibold text-amber-600 dark:text-amber-400">
                Still switched off until a cost is entered: {lastProviderPlanSync.bundlesNeedingPrices.join(", ")}
              </p>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
