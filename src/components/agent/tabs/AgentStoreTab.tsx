import { useState, useEffect } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Activity, Check, CheckCircle2, ChevronRight, Clock, Copy,
  ExternalLink, Eye, Gift, Link2, Loader2, MessageCircle, ShoppingCart, Store,
  TrendingUp, Users,
} from "lucide-react";
import { AdminPanel, AdminStatTile } from "@/components/admin/ui/AdminUi";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { supabase } from "@/integrations/supabase/client";
import { useToast } from "@/hooks/use-toast";
import { formatGHS, timeAgo } from "@/lib/format";

export function AgentStoreTab({ agentProfile, userId }: { agentProfile: any; userId?: string }) {
  const { toast } = useToast();
  const qc = useQueryClient();
  const storeUrl = `${window.location.origin}/store/${agentProfile.store_slug}`;
  const [copied, setCopied] = useState(false);

  const copyUrl = () => {
    navigator.clipboard.writeText(storeUrl);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const { data: analytics, isLoading: loadingAnalytics } = useQuery({
    queryKey: ["agent-store-analytics", agentProfile.id],
    queryFn: async () => {
      const { data: events, error } = await supabase
        .from("storefront_analytics")
        .select("*")
        .eq("agent_id", agentProfile.id)
        .order("created_at", { ascending: false });

      if (error) {
        console.error("Error fetching analytics:", error);
        return { events: [], pageViews: 0, checkouts: 0, successes: 0, uniqueVisitors: 0 };
      }

      const pageViews = (events ?? []).filter(e => e.event_type === "page_view").length;
      const checkouts = (events ?? []).filter(e => e.event_type === "checkout_initiated").length;
      const successes = (events ?? []).filter(e => e.event_type === "payment_success").length;

      const uniqueTokens = new Set((events ?? []).map(e => e.session_token));
      const uniqueVisitors = uniqueTokens.size;

      return {
        events: events ?? [],
        pageViews,
        checkouts,
        successes,
        uniqueVisitors
      };
    },
    refetchInterval: 5000,
  });

  const { data: payload, isLoading } = useQuery({
    queryKey: ["agent-store-bundles", agentProfile.id],
    queryFn: async () => {
      const [{ data: networks }, { data: bundles }, { data: myPrices }] = await Promise.all([
        supabase.from("networks").select("id, name, code, logo_emoji").eq("active", true).order("sort_order"),
        supabase.from("bundles").select("id, network_id, size_label, size_mb, base_price").eq("active", true).order("size_mb", { ascending: true }),
        supabase.from("agent_bundle_prices").select("bundle_id, sell_price, active").eq("agent_id", agentProfile.id),
      ]);
      const priceMap: Record<string, number> = {};
      (myPrices ?? []).forEach((r: any) => { if (r.active) priceMap[r.bundle_id] = Number(r.sell_price); });
      return { networks: networks ?? [], bundles: bundles ?? [], priceMap };
    },
  });

  const [prices, setPrices] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [targetProfit, setTargetProfit] = useState(500);

  const { data: coupons = [], isLoading: loadingCoupons, refetch: refetchCoupons } = useQuery({
    queryKey: ["agent-coupons", agentProfile.id],
    queryFn: async () => {
      const { data } = await supabase
        .from("coupons")
        .select("*")
        .eq("agent_id", agentProfile.id)
        .order("created_at", { ascending: false });
      return data ?? [];
    },
  });

  const [createOpen, setCreateOpen] = useState(false);
  const [newCode, setNewCode] = useState("");
  const [newDiscount, setNewDiscount] = useState("");
  const [newMaxUses, setNewMaxUses] = useState("100");
  const [isCreatingCoupon, setIsCreatingCoupon] = useState(false);

  const toggleCouponActive = async (id: string, currentStatus: boolean) => {
    try {
      const { error } = await supabase
        .from("coupons")
        .update({ active: !currentStatus })
        .eq("id", id);
      if (error) throw error;
      toast({ title: `Coupon ${currentStatus ? "deactivated" : "activated"} successfully!` });
      refetchCoupons();
    } catch (e: any) {
      toast({ title: "Failed to update coupon status", variant: "destructive" });
    }
  };

  const deleteCoupon = async (id: string) => {
    try {
      const { error } = await supabase
        .from("coupons")
        .delete()
        .eq("id", id);
      if (error) throw error;
      toast({ title: "Coupon deleted successfully!" });
      refetchCoupons();
    } catch (e: any) {
      toast({ title: "Failed to delete coupon", variant: "destructive" });
    }
  };

  const handleCreateCoupon = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newCode.trim() || !newDiscount || !newMaxUses) return;

    setIsCreatingCoupon(true);
    try {
      const cleanCode = newCode.trim().toUpperCase();
      const discount = Number(newDiscount);
      const maxUses = parseInt(newMaxUses);

      if (discount <= 0) {
        toast({ title: "Discount must be greater than 0", variant: "destructive" });
        setIsCreatingCoupon(false);
        return;
      }

      if (maxUses <= 0) {
        toast({ title: "Max uses must be greater than 0", variant: "destructive" });
        setIsCreatingCoupon(false);
        return;
      }

      const minBundlePrice = (payload?.bundles ?? []).reduce((min: number, b: any) => {
        const sell = Number(prices[b.id] ?? b.base_price);
        return sell < min ? sell : min;
      }, 999999);

      if (discount >= minBundlePrice && minBundlePrice !== 999999) {
        toast({
          title: "Coupon discount too high",
          description: `To protect your margins, the discount cannot exceed your cheapest data bundle price (${formatGHS(minBundlePrice)}).`,
          variant: "destructive",
        });
        setIsCreatingCoupon(false);
        return;
      }

      const { error } = await supabase
        .from("coupons")
        .insert({
          code: cleanCode,
          discount_amount: discount,
          max_uses: maxUses,
          agent_id: agentProfile.id,
          active: true
        });

      if (error) {
        if (error.code === "23505") {
          throw new Error("A coupon with this promo code already exists.");
        }
        throw error;
      }

      toast({ title: "Coupon created successfully!" });
      setNewCode("");
      setNewDiscount("");
      setNewMaxUses("100");
      setCreateOpen(false);
      refetchCoupons();
    } catch (e: any) {
      toast({ title: e.message || "Failed to create coupon", variant: "destructive" });
    } finally {
      setIsCreatingCoupon(false);
    }
  };

  useEffect(() => {
    if (payload?.priceMap) {
      const s: Record<string, string> = {};
      Object.entries(payload.priceMap).forEach(([k, v]) => { s[k] = String(v); });
      setPrices(s);
    }
  }, [payload?.priceMap]);

  const savePrices = async () => {
    setSaving(true);
    const rows = (payload?.bundles ?? [])
      .filter((b: any) => prices[b.id] && Number(prices[b.id]) > 0)
      .map((b: any) => ({ agent_id: agentProfile.id, bundle_id: b.id, sell_price: Number(prices[b.id]), active: true }));
    if (rows.length) {
      await supabase.from("agent_bundle_prices").upsert(rows as any, { onConflict: "agent_id,bundle_id" });
    }
    setSaving(false);
    toast({ title: "Prices saved" });
    qc.invalidateQueries({ queryKey: ["agent-store-bundles"] });
  };

  const totalViews = analytics?.pageViews || 0;
  const totalCheckouts = analytics?.checkouts || 0;
  const totalSuccesses = analytics?.successes || 0;
  const totalVisitors = analytics?.uniqueVisitors || 0;
  
  const checkoutConversion = totalVisitors > 0 
    ? Math.round((totalSuccesses / totalVisitors) * 100) 
    : 0;

  const funnelSteps = [
    { label: "Page views", description: "People who opened your store", value: totalViews, ratioLabel: "Baseline" },
    {
      label: "Checkouts started",
      description: "Picked a bundle and began paying",
      value: totalCheckouts,
      ratioLabel: totalViews > 0 ? `${Math.round((totalCheckouts / totalViews) * 100)}% of views` : "—",
    },
    {
      label: "Purchases",
      description: "Payments that went through",
      value: totalSuccesses,
      ratioLabel: totalCheckouts > 0 ? `${Math.round((totalSuccesses / totalCheckouts) * 100)}% of checkouts` : "—",
    },
  ];
  const largestFunnelValue = Math.max(1, ...funnelSteps.map((funnelStep) => funnelStep.value));

  return (
    <div className="space-y-4 md:space-y-5">
      <AdminPanel title="Your store link" description="Customers buy straight from this link; no sign-up needed." icon={Link2}>
        <div className="flex flex-col gap-2 px-5 pb-5 sm:flex-row sm:items-center">
          <div className="min-w-0 flex-1 truncate rounded-lg border border-border bg-secondary/50 px-3 py-2 font-mono text-sm text-foreground">
            {storeUrl}
          </div>
          <div className="flex gap-2">
            <Button type="button" variant="outline" className="h-9 flex-1 rounded-lg sm:flex-none" onClick={copyUrl}>
              {copied ? <Check className="mr-1.5 h-4 w-4 text-emerald-600" /> : <Copy className="mr-1.5 h-4 w-4" />}
              {copied ? "Copied" : "Copy"}
            </Button>
            <Button asChild variant="outline" className="h-9 flex-1 rounded-lg sm:flex-none">
              <a href={storeUrl} target="_blank" rel="noreferrer">
                <ExternalLink className="mr-1.5 h-4 w-4" /> Open
              </a>
            </Button>
            <Button asChild className="h-9 flex-1 rounded-lg sm:flex-none">
              <a
                href={`https://wa.me/?text=${encodeURIComponent(`Buy data and airtime from ${agentProfile.store_name}: ${storeUrl}`)}`}
                target="_blank"
                rel="noreferrer"
              >
                <MessageCircle className="mr-1.5 h-4 w-4" /> Share
              </a>
            </Button>
          </div>
        </div>
      </AdminPanel>

      <div className="grid grid-cols-2 gap-3 md:gap-4 xl:grid-cols-4">
        <AdminStatTile label="Unique visitors" value={loadingAnalytics ? "…" : totalVisitors.toLocaleString()} icon={Users} tone="primary" />
        <AdminStatTile label="Page views" value={loadingAnalytics ? "…" : totalViews.toLocaleString()} icon={Eye} />
        <AdminStatTile label="Checkouts started" value={loadingAnalytics ? "…" : totalCheckouts.toLocaleString()} icon={ShoppingCart} />
        <AdminStatTile
          label="Conversion"
          value={loadingAnalytics ? "…" : `${checkoutConversion}%`}
          icon={TrendingUp}
          tone="success"
          hint="Purchases per unique visitor"
        />
      </div>

      <AdminPanel
        title="Conversion funnel"
        description="All-time storefront activity"
        icon={Activity}
        actions={
          <span className="inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
            <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" /> Live
          </span>
        }
      >
        <div className="space-y-4 px-5 pb-5">
          {funnelSteps.map((funnelStep, funnelStepIndex) => (
            <div key={funnelStep.label}>
              <div className="mb-1.5 flex items-end justify-between gap-3">
                <span className="min-w-0">
                  <span className="block text-sm font-medium text-foreground">
                    {funnelStepIndex + 1}. {funnelStep.label}
                  </span>
                  <span className="block text-xs text-muted-foreground">{funnelStep.description}</span>
                </span>
                <span className="shrink-0 text-right">
                  <span className="block font-display text-lg font-bold tabular-nums text-foreground">{funnelStep.value.toLocaleString()}</span>
                  <span className="block text-xs text-muted-foreground">{funnelStep.ratioLabel}</span>
                </span>
              </div>
              <div className="h-2.5 overflow-hidden rounded-full bg-secondary">
                <div
                  className="h-full rounded-full bg-primary transition-[width] duration-700"
                  style={{ width: `${Math.max(funnelStep.value > 0 ? 2 : 0, (funnelStep.value / largestFunnelValue) * 100)}%` }}
                />
              </div>
            </div>
          ))}
        </div>
      </AdminPanel>
    </div>
  );
}
