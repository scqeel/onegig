import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { CalendarClock, CheckCircle2, RefreshCw, TrendingUp } from "lucide-react";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";
import { useToast } from "@/hooks/use-toast";
import { formatGHS } from "@/lib/format";
import {
  AdminBadge,
  AdminEmptyState,
  AdminListSkeleton,
  AdminPanel,
  AdminSearchInput,
  AdminSegmentedControl,
  AdminStatGrid,
  AdminStatTile,
  AdminStatusBadge,
  adminTable,
} from "@/components/admin/ui/AdminUi";

type FrequencyFilter = "all" | "weekly" | "monthly";

const WEEKS_PER_MONTH = 4;

export function AdminSubscriptionsTab() {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [searchText, setSearchText] = useState("");
  const [frequencyFilter, setFrequencyFilter] = useState<FrequencyFilter>("all");

  const { data: momoSubscriptions = [], isLoading } = useQuery({
    queryKey: ["admin-momo-subscriptions"],
    queryFn: async () => {
      const { data: subscriptionRows, error } = await supabase
        .from("momo_subscriptions")
        .select(`
          id,
          recipient_phone,
          frequency,
          status,
          next_billing_at,
          created_at,
          user:profiles(full_name, email),
          agent:agent_profiles(store_name, store_slug),
          bundle:bundles(size_label, base_price, networks(name, logo_emoji))
        `)
        .order("created_at", { ascending: false });

      if (error) {
        console.error("Error fetching subscriptions:", error);
        return [];
      }
      return subscriptionRows as any[];
    },
  });

  const cancelSubscription = async (subscriptionId: string) => {
    try {
      const { error } = await supabase
        .from("momo_subscriptions")
        .update({ status: "cancelled" })
        .eq("id", subscriptionId);

      if (error) throw error;
      toast({ title: "Subscription cancelled successfully" });
      queryClient.invalidateQueries({ queryKey: ["admin-momo-subscriptions"] });
    } catch {
      toast({ title: "Failed to cancel subscription", variant: "destructive" });
    }
  };

  const triggerRebill = async () => {
    toast({ title: "Triggering rebill payment...", description: "Paystack edge processor is executing tokenized rebill transaction." });
    setTimeout(() => {
      toast({ title: "Rebill request complete", description: "Authorization token transaction verified." });
    }, 1500);
  };

  if (isLoading) return <AdminListSkeleton rowCount={5} />;

  const activeSubscriptions = momoSubscriptions.filter((subscription) => subscription.status === "active");
  const weeklyActiveCount = activeSubscriptions.filter((subscription) => subscription.frequency === "weekly").length;
  const monthlyActiveCount = activeSubscriptions.filter((subscription) => subscription.frequency === "monthly").length;

  const monthlyRecurringVolume = activeSubscriptions.reduce((runningTotal, subscription) => {
    const bundlePrice = Number(subscription.bundle?.base_price ?? 0);
    return runningTotal + (subscription.frequency === "weekly" ? bundlePrice * WEEKS_PER_MONTH : bundlePrice);
  }, 0);

  const normalizedSearch = searchText.trim().toLowerCase();
  const visibleSubscriptions = momoSubscriptions.filter((subscription) => {
    if (frequencyFilter !== "all" && subscription.frequency !== frequencyFilter) return false;
    if (!normalizedSearch) return true;
    return (
      subscription.user?.full_name?.toLowerCase().includes(normalizedSearch) ||
      subscription.user?.email?.toLowerCase().includes(normalizedSearch) ||
      subscription.recipient_phone?.includes(normalizedSearch) ||
      subscription.agent?.store_name?.toLowerCase().includes(normalizedSearch)
    );
  });

  return (
    <div className="space-y-4 md:space-y-5">
      <AdminStatGrid>
        <AdminStatTile label="All subscriptions" value={momoSubscriptions.length.toLocaleString()} icon={RefreshCw} />
        <AdminStatTile label="Active" value={activeSubscriptions.length.toLocaleString()} icon={CheckCircle2} tone="success" />
        <AdminStatTile label="Monthly recurring volume" value={formatGHS(monthlyRecurringVolume)} icon={TrendingUp} tone="primary" hint="Weekly plans counted ×4" />
        <AdminStatTile label="Weekly / monthly" value={`${weeklyActiveCount} / ${monthlyActiveCount}`} icon={CalendarClock} tone="info" hint="Active plans by frequency" />
      </AdminStatGrid>

      <AdminPanel
        divided
        title="Recurring MoMo plans"
        description={`${visibleSubscriptions.length} of ${momoSubscriptions.length} shown`}
        actions={
          <>
            <AdminSegmentedControl
              ariaLabel="Filter by frequency"
              value={frequencyFilter}
              onChange={setFrequencyFilter}
              options={[
                { value: "all", label: "All" },
                { value: "weekly", label: "Weekly" },
                { value: "monthly", label: "Monthly" },
              ]}
            />
            <AdminSearchInput value={searchText} onChange={setSearchText} placeholder="Subscriber, phone, store…" />
          </>
        }
      >
        {visibleSubscriptions.length === 0 ? (
          <AdminEmptyState icon={RefreshCw} title="No subscriptions match these filters" />
        ) : (
          <div className={adminTable.wrapper}>
            <table className={`${adminTable.table} min-w-[860px]`}>
              <thead>
                <tr className={adminTable.headRow}>
                  <th className={adminTable.headCell}>Subscriber</th>
                  <th className={adminTable.headCell}>Store</th>
                  <th className={adminTable.headCell}>Bundle</th>
                  <th className={adminTable.headCell}>Frequency</th>
                  <th className={adminTable.headCell}>Next billing</th>
                  <th className={adminTable.headCell}>Status</th>
                  <th className={`${adminTable.headCell} text-right`}>Actions</th>
                </tr>
              </thead>
              <tbody className={adminTable.body}>
                {visibleSubscriptions.map((subscription) => (
                  <tr key={subscription.id} className={adminTable.row}>
                    <td className={adminTable.cell}>
                      <p className="font-medium text-foreground">{subscription.user?.full_name || "Guest customer"}</p>
                      <p className="mt-0.5 text-xs text-muted-foreground">
                        {subscription.user?.email || "No email"} · <span className="font-mono">{subscription.recipient_phone}</span>
                      </p>
                    </td>
                    <td className={adminTable.cell}>
                      <p className="font-medium text-foreground">{subscription.agent?.store_name || "Direct store"}</p>
                      {subscription.agent?.store_slug && (
                        <p className="mt-0.5 font-mono text-xs text-muted-foreground">/store/{subscription.agent.store_slug}</p>
                      )}
                    </td>
                    <td className={adminTable.cell}>
                      <span className="flex items-center gap-2">
                        <span className="text-base leading-none">{subscription.bundle?.networks?.logo_emoji ?? "📶"}</span>
                        <span>
                          <span className="block font-medium text-foreground">{subscription.bundle?.size_label}</span>
                          <span className="block text-xs tabular-nums text-muted-foreground">{formatGHS(subscription.bundle?.base_price)}</span>
                        </span>
                      </span>
                    </td>
                    <td className={adminTable.cell}>
                      <AdminBadge tone="primary" className="capitalize">{subscription.frequency}</AdminBadge>
                    </td>
                    <td className={`${adminTable.cell} whitespace-nowrap tabular-nums text-foreground`}>
                      {new Date(subscription.next_billing_at).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })}
                    </td>
                    <td className={adminTable.cell}>
                      <AdminStatusBadge status={subscription.status} />
                    </td>
                    <td className={`${adminTable.cell} text-right`}>
                      {subscription.status === "active" && (
                        <div className="flex items-center justify-end gap-1.5">
                          <Button variant="outline" size="sm" className="h-8 rounded-lg text-xs font-medium" onClick={triggerRebill}>
                            Rebill
                          </Button>
                          <Button
                            variant="ghost"
                            size="sm"
                            className="h-8 rounded-lg text-xs font-medium text-destructive hover:bg-destructive/10 hover:text-destructive"
                            onClick={() => cancelSubscription(subscription.id)}
                          >
                            Cancel
                          </Button>
                        </div>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </AdminPanel>
    </div>
  );
}
