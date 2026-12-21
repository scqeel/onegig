import { ReactNode } from "react";
import { CheckCircle2 } from "lucide-react";
import { Switch } from "@/components/ui/switch";
import { StoreLogo } from "@/components/store/StoreHeader";

const PURCHASE_STEPS = [
  { title: "Pick a bundle", description: "Choose your network and the data size you need." },
  { title: "Pay with MoMo", description: "Approve the prompt on your phone, or pay from your store wallet." },
  { title: "Get your data", description: "Delivery starts right away. Track it any time with your number." },
];

function InfoRow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-3 py-2.5">
      <span className="text-muted-foreground">{label}</span>
      <span className="min-w-0 truncate text-right font-medium text-foreground">{children}</span>
    </div>
  );
}

export function StoreInfoPanel({
  name,
  logoUrl,
  storeAddress,
  hasSupport,
  showWidgetToggle,
  widgetEnabled,
  onToggleWidget,
}: {
  name: string;
  logoUrl?: string | null;
  storeAddress: string;
  hasSupport: boolean;
  showWidgetToggle: boolean;
  widgetEnabled: boolean;
  onToggleWidget: () => void;
}) {
  return (
    <div className="space-y-4">
      <section className="rounded-xl border border-border bg-card p-5">
        <h2 className="text-sm font-semibold text-foreground">How it works</h2>
        <ol className="mt-4 space-y-4">
          {PURCHASE_STEPS.map((purchaseStep, purchaseStepIndex) => (
            <li key={purchaseStep.title} className="flex gap-3">
              <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-primary text-[11px] font-bold text-primary-foreground">
                {purchaseStepIndex + 1}
              </span>
              <span className="min-w-0">
                <span className="block text-sm font-medium text-foreground">{purchaseStep.title}</span>
                <span className="block text-xs leading-relaxed text-muted-foreground">{purchaseStep.description}</span>
              </span>
            </li>
          ))}
        </ol>
      </section>

      <section className="rounded-xl border border-border bg-card p-5">
        <div className="flex items-center gap-3">
          <StoreLogo url={logoUrl} name={name} className="h-10 w-10 rounded-lg" />
          <div className="min-w-0">
            <h2 className="truncate text-sm font-semibold text-foreground">{name}</h2>
            <p className="text-xs text-muted-foreground">Reseller partner store</p>
          </div>
        </div>

        <div className="mt-3 divide-y divide-border border-t border-border text-xs">
          <InfoRow label="Store link">
            <span className="font-mono">{storeAddress}</span>
          </InfoRow>
          <InfoRow label="Status">
            <span className="inline-flex items-center gap-1 text-emerald-600 dark:text-emerald-400">
              <CheckCircle2 className="h-3.5 w-3.5" /> Active
            </span>
          </InfoRow>
          <InfoRow label="Support">{hasSupport ? "WhatsApp" : "Not listed"}</InfoRow>
        </div>

        {showWidgetToggle && (
          <div className="mt-3 flex items-center justify-between gap-3 border-t border-border pt-3">
            <div>
              <span className="block text-xs font-medium text-foreground">Floating WhatsApp button</span>
              <span className="text-[11px] text-muted-foreground">Only you see this switch</span>
            </div>
            <Switch checked={widgetEnabled} onCheckedChange={onToggleWidget} aria-label="Floating WhatsApp button" />
          </div>
        )}
      </section>
    </div>
  );
}
