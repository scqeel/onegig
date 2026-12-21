import { FormEvent, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { CheckCircle2, Gift, Globe2, Loader2, Plus, Store, Trash2 } from "lucide-react";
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
import { formatGHS } from "@/lib/format";
import {
  AdminBadge,
  AdminEmptyState,
  AdminFieldLabel,
  AdminListSkeleton,
  AdminPanel,
  AdminSearchInput,
  AdminStatGrid,
  AdminStatTile,
  adminInputClassName,
  adminTable,
} from "@/components/admin/ui/AdminUi";

export function AdminCouponsTab() {
  const { toast } = useToast();
  const [searchText, setSearchText] = useState("");
  const [isCreateDialogOpen, setIsCreateDialogOpen] = useState(false);

  const [newCouponCode, setNewCouponCode] = useState("");
  const [newDiscountAmount, setNewDiscountAmount] = useState("");
  const [newMaxUses, setNewMaxUses] = useState("100");
  const [newSponsorAgentId, setNewSponsorAgentId] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);

  const { data: coupons = [], isLoading, refetch } = useQuery({
    queryKey: ["admin-all-coupons"],
    queryFn: async () => {
      const { data: couponRows } = await supabase
        .from("coupons")
        .select(`
          *,
          agent_profiles(store_name, store_slug)
        `)
        .order("created_at", { ascending: false });
      return couponRows ?? [];
    },
  });

  const { data: activeAgentStores = [] } = useQuery({
    queryKey: ["admin-active-agents-list"],
    queryFn: async () => {
      const { data: agentRows } = await supabase
        .from("agent_profiles")
        .select("id, store_name, store_slug")
        .eq("activation_paid", true);
      return agentRows ?? [];
    },
  });

  const handleCreateCoupon = async (submitEvent: FormEvent) => {
    submitEvent.preventDefault();
    if (!newCouponCode.trim() || !newDiscountAmount || !newMaxUses) return;

    setIsSubmitting(true);
    try {
      const normalizedCode = newCouponCode.trim().toUpperCase();
      const discountValue = Number(newDiscountAmount);
      const maxUsesValue = parseInt(newMaxUses);

      if (discountValue <= 0) {
        toast({ title: "Error", description: "Discount amount must be positive.", variant: "destructive" });
        return;
      }
      if (maxUsesValue <= 0) {
        toast({ title: "Error", description: "Max uses must be positive.", variant: "destructive" });
        return;
      }

      const { error } = await supabase.from("coupons").insert({
        code: normalizedCode,
        discount_amount: discountValue,
        max_uses: maxUsesValue,
        agent_id: newSponsorAgentId || null,
        active: true,
      });

      if (error) {
        if (error.code === "23505") throw new Error("A coupon with this promo code already exists.");
        throw error;
      }

      toast({ title: "Success", description: `Promo code ${normalizedCode} created successfully!` });
      setNewCouponCode("");
      setNewDiscountAmount("");
      setNewMaxUses("100");
      setNewSponsorAgentId("");
      setIsCreateDialogOpen(false);
      refetch();
    } catch (createError: any) {
      toast({ title: "Failed to create", description: createError.message, variant: "destructive" });
    } finally {
      setIsSubmitting(false);
    }
  };

  const toggleCouponActive = async (couponId: string, isCurrentlyActive: boolean) => {
    const { error } = await supabase.from("coupons").update({ active: !isCurrentlyActive }).eq("id", couponId);
    if (error) {
      toast({ title: "Error", description: "Failed to toggle status.", variant: "destructive" });
    } else {
      toast({ title: "Status Updated", description: `Promo code has been ${isCurrentlyActive ? "deactivated" : "activated"}.` });
      refetch();
    }
  };

  const deleteCoupon = async (couponId: string) => {
    if (!confirm("Are you sure you want to permanently delete this promo coupon?")) return;
    const { error } = await supabase.from("coupons").delete().eq("id", couponId);
    if (error) {
      toast({ title: "Error", description: "Failed to delete coupon.", variant: "destructive" });
    } else {
      toast({ title: "Deleted", description: "Promo code has been removed." });
      refetch();
    }
  };

  const isCouponExhausted = (coupon: any) => Number(coupon.current_uses) >= Number(coupon.max_uses);
  const liveCouponCount = coupons.filter((coupon: any) => coupon.active && !isCouponExhausted(coupon)).length;
  const totalRedemptions = coupons.reduce((runningTotal: number, coupon: any) => runningTotal + Number(coupon.current_uses ?? 0), 0);
  const platformCouponCount = coupons.filter((coupon: any) => !coupon.agent_profiles).length;

  const normalizedSearch = searchText.trim().toLowerCase();
  const visibleCoupons = coupons.filter(
    (coupon: any) =>
      coupon.code.toLowerCase().includes(normalizedSearch) ||
      (coupon.agent_profiles?.store_name ?? "Global Platform").toLowerCase().includes(normalizedSearch),
  );

  const createCouponButton = (
    <Button onClick={() => setIsCreateDialogOpen(true)} size="sm" className="h-9 rounded-lg text-xs font-semibold">
      <Plus className="mr-1.5 h-4 w-4" /> New coupon
    </Button>
  );

  if (isLoading) return <AdminListSkeleton rowCount={5} />;

  return (
    <div className="space-y-4 md:space-y-5">
      <AdminStatGrid>
        <AdminStatTile label="All coupons" value={coupons.length.toLocaleString()} icon={Gift} />
        <AdminStatTile label="Live now" value={liveCouponCount.toLocaleString()} icon={CheckCircle2} tone="success" />
        <AdminStatTile label="Redemptions" value={totalRedemptions.toLocaleString()} icon={Gift} tone="primary" />
        <AdminStatTile label="Platform-sponsored" value={platformCouponCount.toLocaleString()} icon={Globe2} tone="info" hint={`${coupons.length - platformCouponCount} by agent stores`} />
      </AdminStatGrid>

      <AdminPanel
        divided
        title="Promo codes"
        description="Platform-wide vouchers and codes sponsored by agent stores."
        actions={
          <>
            <AdminSearchInput value={searchText} onChange={setSearchText} placeholder="Code or store" />
            {createCouponButton}
          </>
        }
      >
        {visibleCoupons.length === 0 ? (
          <AdminEmptyState
            icon={Gift}
            title={searchText ? "No coupons match your search" : "No promo coupons yet"}
            description={searchText ? undefined : "Create a platform-wide coupon to get started."}
            action={searchText ? undefined : createCouponButton}
          />
        ) : (
          <div className={adminTable.wrapper}>
            <table className={`${adminTable.table} min-w-[720px]`}>
              <thead>
                <tr className={adminTable.headRow}>
                  <th className={adminTable.headCell}>Code</th>
                  <th className={adminTable.headCell}>Discount</th>
                  <th className={adminTable.headCell}>Sponsor</th>
                  <th className={adminTable.headCell}>Uses</th>
                  <th className={adminTable.headCell}>Status</th>
                  <th className={`${adminTable.headCell} text-right`}>Actions</th>
                </tr>
              </thead>
              <tbody className={adminTable.body}>
                {visibleCoupons.map((coupon: any) => {
                  const isExhausted = isCouponExhausted(coupon);
                  const isLive = coupon.active && !isExhausted;
                  const usageRatio = Math.min(Number(coupon.current_uses) / Math.max(Number(coupon.max_uses), 1), 1);
                  return (
                    <tr key={coupon.id} className={adminTable.row}>
                      <td className={`${adminTable.cell} font-mono font-semibold uppercase tracking-wider text-foreground`}>{coupon.code}</td>
                      <td className={`${adminTable.cell} font-semibold tabular-nums text-foreground`}>{formatGHS(coupon.discount_amount)}</td>
                      <td className={adminTable.cell}>
                        {coupon.agent_profiles ? (
                          <span className="flex items-center gap-2">
                            <Store className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                            <span>
                              <span className="block font-medium text-foreground">{coupon.agent_profiles.store_name}</span>
                              <span className="block font-mono text-xs text-muted-foreground">/store/{coupon.agent_profiles.store_slug}</span>
                            </span>
                          </span>
                        ) : (
                          <AdminBadge tone="primary"><Globe2 className="h-3 w-3" />Platform</AdminBadge>
                        )}
                      </td>
                      <td className={adminTable.cell}>
                        <span className="block text-xs tabular-nums text-muted-foreground">
                          <span className="font-semibold text-foreground">{coupon.current_uses}</span> / {coupon.max_uses}
                        </span>
                        <span className="mt-1 block h-1 w-24 overflow-hidden rounded-full bg-secondary">
                          <span className="block h-full rounded-full bg-primary" style={{ width: `${usageRatio * 100}%` }} />
                        </span>
                      </td>
                      <td className={adminTable.cell}>
                        <AdminBadge tone={isLive ? "success" : isExhausted ? "warning" : "neutral"}>
                          {isLive ? "Active" : isExhausted ? "Used up" : "Inactive"}
                        </AdminBadge>
                      </td>
                      <td className={`${adminTable.cell} text-right`}>
                        <div className="flex items-center justify-end gap-1.5">
                          <Button
                            variant="outline"
                            size="sm"
                            className="h-8 rounded-lg text-xs font-medium"
                            onClick={() => toggleCouponActive(coupon.id, coupon.active)}
                          >
                            {coupon.active ? "Deactivate" : "Activate"}
                          </Button>
                          <Button
                            variant="ghost"
                            size="sm"
                            aria-label={`Delete coupon ${coupon.code}`}
                            className="h-8 w-8 rounded-lg p-0 text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                            onClick={() => deleteCoupon(coupon.id)}
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </Button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </AdminPanel>

      <Dialog open={isCreateDialogOpen} onOpenChange={setIsCreateDialogOpen}>
        <DialogContent className="w-[94vw] max-w-md rounded-xl border border-border bg-card p-6">
          <DialogHeader>
            <DialogTitle className="text-left text-base font-semibold text-foreground">New promo coupon</DialogTitle>
            <DialogDescription className="text-left text-xs text-muted-foreground">
              Make it platform-wide, or assign it to one agent store.
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleCreateCoupon} className="space-y-4 pt-2">
            <div>
              <AdminFieldLabel htmlFor="coupon-code">Promo code</AdminFieldLabel>
              <Input
                id="coupon-code"
                placeholder="e.g. WELCOME10"
                value={newCouponCode}
                onChange={(changeEvent) => setNewCouponCode(changeEvent.target.value)}
                className="h-9 rounded-lg font-mono uppercase"
                required
              />
              <p className="mt-1 text-xs text-muted-foreground">Letters and numbers; customers can type it in any case.</p>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <AdminFieldLabel htmlFor="coupon-discount">Discount (GHS)</AdminFieldLabel>
                <Input
                  id="coupon-discount"
                  type="number"
                  step="0.1"
                  placeholder="10.00"
                  value={newDiscountAmount}
                  onChange={(changeEvent) => setNewDiscountAmount(changeEvent.target.value)}
                  className="h-9 rounded-lg"
                  required
                />
              </div>
              <div>
                <AdminFieldLabel htmlFor="coupon-max-uses">Max uses</AdminFieldLabel>
                <Input
                  id="coupon-max-uses"
                  type="number"
                  placeholder="500"
                  value={newMaxUses}
                  onChange={(changeEvent) => setNewMaxUses(changeEvent.target.value)}
                  className="h-9 rounded-lg"
                  required
                />
              </div>
            </div>

            <div>
              <AdminFieldLabel htmlFor="coupon-sponsor">Sponsor</AdminFieldLabel>
              <select
                id="coupon-sponsor"
                value={newSponsorAgentId}
                onChange={(changeEvent) => setNewSponsorAgentId(changeEvent.target.value)}
                className={adminInputClassName}
              >
                <option value="">Platform (all stores)</option>
                {activeAgentStores.map((agentStore: any) => (
                  <option key={agentStore.id} value={agentStore.id}>
                    {agentStore.store_name} (/store/{agentStore.store_slug})
                  </option>
                ))}
              </select>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="ghost" className="h-9 rounded-lg text-xs" onClick={() => setIsCreateDialogOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={isSubmitting} className="h-9 rounded-lg text-xs font-semibold">
                {isSubmitting && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />}
                Create coupon
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
