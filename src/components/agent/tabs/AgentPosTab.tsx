import { useState } from "react";
import { Smartphone, Tv, Zap } from "lucide-react";
import { BuyDataFlow } from "@/components/buy/BuyDataFlow";
import { BuyAirtimeFlow } from "@/components/buy/BuyAirtimeFlow";
import { PayBillsFlow } from "@/components/buy/PayBillsFlow";
import { useAgentBundles } from "@/hooks/useNetworksAndBundles";
import { cn } from "@/lib/utils";

type SaleProduct = "data" | "airtime" | "bill";

const SALE_PRODUCTS: { value: SaleProduct; label: string; description: string; icon: typeof Zap }[] = [
  { value: "data", label: "Data", description: "Bundles at your store prices; counts toward your store analytics.", icon: Zap },
  { value: "airtime", label: "Airtime", description: "Instant top-ups for MTN, Telecel and AirtelTigo lines.", icon: Smartphone },
  { value: "bill", label: "Bills", description: "DSTV, GOtv, StarTimes and ECG prepaid meters.", icon: Tv },
];

export function AgentPosTab({ agentProfile }: { agentProfile: any }) {
  const { data: agentBundlePrices } = useAgentBundles(agentProfile.id);
  const [selectedProduct, setSelectedProduct] = useState<SaleProduct>("data");
  const selectedProductDetails = SALE_PRODUCTS.find((saleProduct) => saleProduct.value === selectedProduct)!;

  return (
    <section className="min-w-0 overflow-hidden rounded-xl border border-border bg-card">
      <div className="border-b border-border p-2">
        <div role="tablist" aria-label="What to sell" className="grid grid-cols-3 gap-1">
          {SALE_PRODUCTS.map((saleProduct) => {
            const ProductIcon = saleProduct.icon;
            const isSelected = selectedProduct === saleProduct.value;
            return (
              <button
                key={saleProduct.value}
                type="button"
                role="tab"
                aria-selected={isSelected}
                onClick={() => setSelectedProduct(saleProduct.value)}
                className={cn(
                  "flex items-center justify-center gap-2 rounded-lg px-3 py-2.5 text-sm font-semibold transition-colors",
                  isSelected ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-accent hover:text-foreground",
                )}
              >
                <ProductIcon className="h-4 w-4" />
                {saleProduct.label}
              </button>
            );
          })}
        </div>
        <p className="px-2 pb-1 pt-2.5 text-xs text-muted-foreground">{selectedProductDetails.description}</p>
      </div>

      <div className="p-4 md:p-6">
        {selectedProduct === "data" && <BuyDataFlow agentSlug={agentProfile.store_slug} priceOverrides={agentBundlePrices || undefined} />}
        {selectedProduct === "airtime" && <BuyAirtimeFlow agentSlug={agentProfile.store_slug} />}
        {selectedProduct === "bill" && <PayBillsFlow agentSlug={agentProfile.store_slug} />}
      </div>
    </section>
  );
}
