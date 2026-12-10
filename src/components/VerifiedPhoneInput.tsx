import React, { useEffect, useRef, useState } from "react";
import { Input } from "@/components/ui/input";
import { Smartphone, CheckCircle2, ShieldCheck, AlertTriangle, RefreshCw } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { cn } from "@/lib/utils";

interface VerifiedPhoneInputProps {
  value: string;
  onChange: (val: string) => void;
  networkCode?: string;
  placeholder?: string;
  label?: string;
  className?: string;
  showAccountName?: boolean;
  /** Size in GB of the chosen MTN Instant bundle; when set, the number is checked for MTN Instant eligibility. */
  mtnInstantCapacityGb?: number | null;
  /** true: eligible, false: DataHub said not eligible, null: unknown or not an MTN Instant bundle. */
  onMtnInstantEligibilityChange?: (isEligible: boolean | null) => void;
}

interface RecipientStatus {
  verified: boolean;
  message: string;
  badgeLabel: string;
}

const cleanNum = (numStr: string) => {
  let num = numStr.replace(/\D/g, "");
  if (num.startsWith("233") && num.length > 9) {
    num = "0" + num.slice(3);
  } else if (num.startsWith("00233") && num.length > 11) {
    num = "0" + num.slice(5);
  } else if (!num.startsWith("0") && num.length === 9) {
    num = "0" + num;
  }
  return num;
};

async function checkMtnInstantEligibility(
  recipientNumber: string,
  capacityGb: number,
): Promise<{ status: RecipientStatus | null; isEligible: boolean | null }> {
  const { data: eligibilityResponse, error: invokeError } = await supabase.functions.invoke("admin-provider-action", {
    body: { action: "check_instant_eligibility", phone: recipientNumber, capacity_gb: capacityGb },
  });

  const eligibilityDetails = eligibilityResponse?.data;
  if (!invokeError && eligibilityResponse?.success && eligibilityDetails?.eligible === true) {
    return {
      isEligible: true,
      status: { verified: true, badgeLabel: "Instant Eligible", message: "Eligible for MTN Instant ⚡ delivery" },
    };
  }

  if (!invokeError && eligibilityResponse?.success && eligibilityDetails?.eligible === false) {
    const approvalNote = eligibilityDetails.submittedForApproval
      ? " It has been sent for approval — try again later, or choose a regular MTN bundle."
      : " Choose a regular MTN bundle instead.";
    return {
      isEligible: false,
      status: {
        verified: false,
        badgeLabel: "Not Eligible",
        message: `${eligibilityDetails.message || "This number can't receive MTN Instant data yet."}${approvalNote}`,
      },
    };
  }

  // DataHub could not judge the number right now (e.g. 503); it will check again when the order is placed.
  return {
    isEligible: null,
    status: {
      verified: false,
      badgeLabel: "Unchecked",
      message: eligibilityResponse?.message || eligibilityResponse?.error || "Couldn't check MTN Instant eligibility right now.",
    },
  };
}

async function checkMtnBeneficiary(recipientNumber: string): Promise<RecipientStatus | null> {
  const { data: dhData, error: dhErr } = await supabase.functions.invoke("admin-provider-action", {
    body: { action: "verify_number", phone: recipientNumber, is_ported_number: true },
  });

  if (!dhErr && (dhData?.success || dhData?.data?.exists)) {
    return { verified: true, badgeLabel: "Beneficiary Verified", message: "Verified MTN Beneficiary — Instant ⚡ Delivery Ready" };
  }
  if (!dhErr && (dhData?.message || dhData?.error)) {
    return {
      verified: false,
      badgeLabel: "Pending",
      message: dhData?.message || dhData?.error || "Number recorded for beneficiary processing.",
    };
  }
  return null;
}

export const VerifiedPhoneInput: React.FC<VerifiedPhoneInputProps> = ({
  value,
  onChange,
  networkCode,
  placeholder = "e.g. 024 123 4567",
  label = "Recipient Phone Number",
  className = "",
  showAccountName = true,
  mtnInstantCapacityGb = null,
  onMtnInstantEligibilityChange,
}) => {
  const [verifying, setVerifying] = useState(false);
  const [accountName, setAccountName] = useState<string | null>(null);
  const [datahubStatus, setDatahubStatus] = useState<RecipientStatus | null>(null);

  // Kept in a ref so a parent passing an inline callback doesn't re-run the checks on every render.
  const eligibilityChangeCallbackRef = useRef(onMtnInstantEligibilityChange);
  eligibilityChangeCallbackRef.current = onMtnInstantEligibilityChange;

  useEffect(() => {
    const reportMtnInstantEligibility = (isEligible: boolean | null) => eligibilityChangeCallbackRef.current?.(isEligible);
    const num = cleanNum(value);
    reportMtnInstantEligibility(null);

    if (num.length !== 10) {
      setAccountName(null);
      setDatahubStatus(null);
      setVerifying(false);
      return;
    }

    let checkWasCancelled = false;
    setVerifying(true);
    const timer = setTimeout(async () => {
      try {
        // 1. Resolve MoMo account name via paystack-resolve
        if (showAccountName && networkCode) {
          const { data: paystackData } = await supabase.functions.invoke("paystack-resolve", {
            body: { momo_number: num, momo_network: networkCode },
          });
          if (checkWasCancelled) return;
          setAccountName(paystackData?.ok && paystackData?.account_name ? paystackData.account_name : null);
        }

        // 2. MTN Instant bundles need an eligibility check; other MTN bundles a beneficiary check.
        const netUpper = (networkCode || "").toUpperCase();
        if (netUpper === "MTN" && mtnInstantCapacityGb) {
          const eligibility = await checkMtnInstantEligibility(num, mtnInstantCapacityGb);
          if (checkWasCancelled) return;
          setDatahubStatus(eligibility.status);
          reportMtnInstantEligibility(eligibility.isEligible);
        } else if (netUpper === "MTN" || !networkCode) {
          const beneficiaryStatus = await checkMtnBeneficiary(num);
          if (checkWasCancelled) return;
          setDatahubStatus(beneficiaryStatus);
        } else {
          setDatahubStatus(null);
        }
      } catch (err) {
        console.error("Number verification error:", err);
      } finally {
        if (!checkWasCancelled) setVerifying(false);
      }
    }, 500);

    return () => {
      checkWasCancelled = true;
      clearTimeout(timer);
    };
  }, [value, networkCode, showAccountName, mtnInstantCapacityGb]);

  return (
    <div className={`space-y-1.5 ${className}`}>
      {label && (
        <div className="flex flex-wrap items-center justify-between gap-1.5">
          <label className="block text-[10px] font-bold uppercase tracking-widest text-muted-foreground">
            {label}
          </label>
          {datahubStatus?.verified && (
            <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-emerald-500/20 bg-emerald-500/10 px-2 py-0.5 text-[9px] font-bold uppercase tracking-wider text-emerald-500">
              <ShieldCheck className="h-3 w-3 shrink-0" /> {datahubStatus.badgeLabel}
            </span>
          )}
        </div>
      )}

      <div className="relative group">
        <Smartphone className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4.5 w-4.5 text-muted-foreground transition-colors" />
        <Input
          type="tel"
          inputMode="numeric"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder={placeholder}
          className={cn(
            "h-12 w-full rounded-xl border border-input bg-background pl-10 pr-10 text-base font-semibold text-foreground placeholder:text-muted-foreground focus:border-emerald-500/60 focus:ring-2 focus:ring-emerald-500/20 transition-all",
            datahubStatus?.verified && "border-emerald-500/40 bg-emerald-950/10"
          )}
        />
        {verifying && (
          <div className="absolute right-3.5 top-1/2 -translate-y-1/2">
            <RefreshCw className="h-4 w-4 animate-spin text-emerald-400" />
          </div>
        )}
        {!verifying && datahubStatus?.verified && (
          <div className="absolute right-3.5 top-1/2 -translate-y-1/2">
            <CheckCircle2 className="h-4.5 w-4.5 text-emerald-400" />
          </div>
        )}
      </div>

      {/* Account Name & Beneficiary Status Pill */}
      {(accountName || datahubStatus) && (
        <div className="space-y-1 pt-0.5">
          {accountName && (
            <div className="flex items-center gap-1.5 text-xs font-bold text-foreground px-1">
              <span className="text-muted-foreground">Account Name:</span>
              <span className="text-emerald-600 dark:text-emerald-400">{accountName}</span>
            </div>
          )}
          {datahubStatus && (
            <div
              className={`flex items-start gap-2 rounded-xl border px-3 py-2 text-xs font-bold shadow-md ${
                datahubStatus.verified
                  ? "border-emerald-600/50 bg-emerald-500/20 text-emerald-950 dark:text-emerald-300 dark:bg-emerald-950/90 dark:border-emerald-500/40"
                  : "border-amber-600/50 bg-amber-500/20 text-amber-950 dark:text-amber-300 dark:bg-amber-950/90 dark:border-amber-500/40"
              }`}
            >
              {datahubStatus.verified ? (
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
              ) : (
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
              )}
              <span className="min-w-0 break-words leading-snug">{datahubStatus.message}</span>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
