import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import type { AdminAttentionCounter } from "@/components/admin/adminNavigation";

export type DataProviderKey = "datahub" | "swiftdata";

export interface AdminAttentionCounts extends Record<AdminAttentionCounter, number> {
  activeProvider: DataProviderKey;
}

export interface ProviderBalanceSnapshot {
  providerKey: DataProviderKey;
  providerLabel: string;
  /** null when the provider is not configured or its balance endpoint did not answer. */
  balance: number | null;
  isActive: boolean;
}

export const LOW_PROVIDER_BALANCE_THRESHOLD = 100;

export const PROVIDER_LABELS: Record<DataProviderKey, string> = {
  datahub: "DataHub",
  swiftdata: "SwiftData",
};

async function readDataProvidersConfig(): Promise<any> {
  const { data: settingsRow } = await supabase
    .from("app_settings")
    .select("value")
    .eq("key", "data_providers")
    .maybeSingle();
  return (settingsRow?.value as any) ?? {};
}

function resolveActiveProvider(providersConfig: any): DataProviderKey {
  const configuredActiveProvider = providersConfig.active_data || providersConfig.active || "datahub";
  return configuredActiveProvider === "swiftdata" ? "swiftdata" : "datahub";
}

/** Pending orders and payouts: the queues an admin has to clear. */
export function useAdminAttentionCounts() {
  return useQuery({
    queryKey: ["admin-attention-counts"],
    queryFn: async (): Promise<AdminAttentionCounts> => {
      const [pendingOrdersResponse, pendingWithdrawalsResponse, providersConfig] = await Promise.all([
        supabase
          .from("orders")
          .select("id", { count: "exact", head: true })
          .in("status", ["processing", "pending"]),
        supabase
          .from("withdrawals")
          .select("id", { count: "exact", head: true })
          .eq("status", "pending"),
        readDataProvidersConfig(),
      ]);

      return {
        pendingOrders: pendingOrdersResponse.count ?? 0,
        pendingWithdrawals: pendingWithdrawalsResponse.count ?? 0,
        activeProvider: resolveActiveProvider(providersConfig),
      };
    },
    refetchInterval: 30_000,
  });
}

async function fetchProviderBalance(providerConfig: any, providerKey: DataProviderKey): Promise<number | null> {
  if (!providerConfig?.api_key || !providerConfig?.base_url) return null;
  try {
    const balanceResponse = await fetch(`${String(providerConfig.base_url).replace(/\/$/, "")}/balance`, {
      headers: {
        Authorization: `Bearer ${providerConfig.api_key}`,
        "X-API-Key": providerConfig.api_key,
        "Content-Type": "application/json",
      },
    });
    const balancePayload = await balanceResponse.json();
    if (!balancePayload?.success) return null;
    // DataHub nests the balance under `data`; SwiftData returns it at the top level.
    const rawBalance = providerKey === "datahub"
      ? balancePayload.data?.balance ?? balancePayload.balance
      : balancePayload.balance;
    return Number(rawBalance ?? 0);
  } catch (balanceError) {
    console.warn(`${PROVIDER_LABELS[providerKey]} balance check failed:`, balanceError);
    return null;
  }
}

/** Wallet balance held at each upstream data provider. */
export function useProviderBalances() {
  return useQuery({
    queryKey: ["admin-provider-balances"],
    queryFn: async (): Promise<ProviderBalanceSnapshot[]> => {
      const providersConfig = await readDataProvidersConfig();
      const activeProvider = resolveActiveProvider(providersConfig);
      const providerKeys: DataProviderKey[] = ["datahub", "swiftdata"];

      const balances = await Promise.all(
        providerKeys.map((providerKey) => fetchProviderBalance(providersConfig.providers?.[providerKey], providerKey)),
      );

      return providerKeys.map((providerKey, providerIndex) => ({
        providerKey,
        providerLabel: PROVIDER_LABELS[providerKey],
        balance: balances[providerIndex],
        isActive: providerKey === activeProvider,
      }));
    },
    refetchInterval: 60_000,
  });
}
