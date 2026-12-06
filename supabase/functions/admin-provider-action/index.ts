import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";
import { sendSMS } from "../_shared/sms.ts";
import { sendWebPushNotification } from "../_shared/push.ts";
import { deliverData, normalizePhone } from "../_shared/deliver.ts";
// Edge Function Auto-Deploy Trigger

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-supabase-client-platform, x-region, *",
  "Access-Control-Allow-Methods": "POST, GET, OPTIONS, PUT, DELETE",
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { status: 200, headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  try {
    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const anonKey = Deno.env.get("SUPABASE_PUBLISHABLE_KEY") ?? Deno.env.get("SUPABASE_ANON_KEY")!;
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const admin = createClient(supabaseUrl, serviceKey);

    const rawBody = await req.text();
    let body: any = {};
    try {
      body = rawBody ? JSON.parse(rawBody) : {};
    } catch {
      body = {};
    }

    const action = body.action;

    // Fetch active provider credentials
    const { data: dpData } = await admin
      .from("app_settings")
      .select("value")
      .eq("key", "data_providers")
      .maybeSingle();

    const config = (dpData?.value as any) ?? {};
    const activeProviderKey = config?.active_data || config?.active || "datahub";
    let providerConfig = config?.providers?.[activeProviderKey] ?? {};

    // Fallback to DataHub if current active provider config has no API key
    if (!providerConfig?.api_key && config?.providers?.datahub?.api_key) {
      providerConfig = config.providers.datahub;
    }

    const PROVIDER_BASE_URL = providerConfig?.base_url || "https://user.datahubgh.com/api/external";
    const PROVIDER_API_KEY = providerConfig?.api_key || "";

    // Public action handling for recipient number verification
    if (action === "verify_number") {
      const { phone, is_ported_number } = body;
      if (!phone) return json({ error: "phone is required" }, 400);

      // If active provider is not DataHub or missing API Key, return standard success
      if (activeProviderKey !== "datahub" || !PROVIDER_API_KEY) {
        return json({ success: true, verified: true, message: "Number validated" });
      }

      const verifyUrl = `${PROVIDER_BASE_URL.replace(/\/$/, "")}/purchases/verify-number`;
      const verifyRes = await fetch(verifyUrl, {
        method: "POST",
        headers: {
          "Authorization": `Bearer ${PROVIDER_API_KEY}`,
          "X-API-Key": PROVIDER_API_KEY,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ phone, is_ported_number: !!is_ported_number }),
      });
      const verifyData = await verifyRes.json().catch(() => ({ success: false, error: "Failed to parse API response" }));
      return json(verifyData);
    }

    // Public action handling for bulk beneficiary-list submission
    if (action === "submit_numbers") {
      const { numbers } = body;
      if (!numbers) return json({ success: false, error: "numbers is required" }, 400);

      const numbersStr = Array.isArray(numbers) ? numbers.join(", ") : String(numbers);
      const count = numbersStr.split(/[,\s]+/).filter(Boolean).length;
      if (count > 30) {
        return json({ success: false, error: `Maximum 30 numbers allowed per request (got ${count})` }, 400);
      }

      if (activeProviderKey !== "datahub" || !PROVIDER_API_KEY) {
        return json({ success: false, error: "This feature is only available while DataHub is the active provider." }, 200);
      }

      const submitUrl = `${PROVIDER_BASE_URL.replace(/\/$/, "")}/purchases/submit-numbers`;
      const submitRes = await fetch(submitUrl, {
        method: "POST",
        headers: {
          "Authorization": `Bearer ${PROVIDER_API_KEY}`,
          "X-API-Key": PROVIDER_API_KEY,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ numbers: numbersStr }),
      });
      const submitData = await submitRes.json().catch(() => ({ success: false, error: "Failed to parse API response" }));
      return json(submitData);
    }

    const headers: Record<string, string> = {
      "Authorization": `Bearer ${PROVIDER_API_KEY}`,
      "X-API-Key": PROVIDER_API_KEY,
      "Content-Type": "application/json",
    };

    if (action === "check_order_status") {
      const { reference, orderNumber, order_id } = body;
      const ref = reference || orderNumber;
      
      let targetOrder: any = null;

      // Find target order if order_id or reference provided
      if (order_id) {
        const { data } = await admin.from("orders").select("*, bundle:bundles(size_label), network:networks(name)").eq("id", order_id).maybeSingle();
        targetOrder = data;
      } else if (ref) {
        const { data } = await admin.from("orders").select("*, bundle:bundles(size_label), network:networks(name)").or(`reference.eq.${ref},id.eq.${ref}`).maybeSingle();
        targetOrder = data;
        if (!targetOrder) {
          const { data: oByNotes } = await admin.from("orders").select("*, bundle:bundles(size_label), network:networks(name)").like("notes", `%${ref}%`).maybeSingle();
          if (oByNotes) targetOrder = oByNotes;
        }
      }

      // Extract DataHub order number from targetOrder.notes if available (e.g. "Provider Ref: 1574625" or "Order #1574625")
      let dhOrderNum = "";
      if (targetOrder?.notes) {
        // Must match pure numeric digits (4-10 digits) not followed by letters or hyphens (prevents matching UUIDs)
        const match = String(targetOrder.notes).match(/(?:Provider Ref:\s*|Provider Order #\s*|Order #\s*)(\d{4,10})(?!\w|-)/i) || String(targetOrder.notes).match(/\b(\d{4,10})\b/);
        if (match) dhOrderNum = match[1];
      }

      // Determine references to attempt against DataHub /order-status
      const candidateRefs: { ref: string; isNum: boolean }[] = [];
      
      const addCandidate = (val: any) => {
        if (!val) return;
        const str = String(val).trim();
        if (!str) return;
        const isNum = /^\d+$/.test(str);
        if (!candidateRefs.some((c) => c.ref === str)) {
          candidateRefs.push({ ref: str, isNum });
        }
      };

      if (orderNumber) addCandidate(orderNumber);
      if (dhOrderNum) addCandidate(dhOrderNum);
      if (ref) addCandidate(ref);
      if (targetOrder?.payment_reference) addCandidate(targetOrder.payment_reference);
      if (targetOrder?.reference) addCandidate(targetOrder.reference);
      if (targetOrder?.id) addCandidate(targetOrder.id);

      if (candidateRefs.length === 0) {
        return json({ error: "reference, orderNumber, or order_id is required" }, 400);
      }

      let statusData: any = null;
      let usedRef = candidateRefs[0].ref;

      for (const item of candidateRefs) {
        const bodyPayload = item.isNum ? { orderNumber: Number(item.ref) } : { reference: item.ref };
        const queryStr = item.isNum ? `orderNumber=${encodeURIComponent(item.ref)}` : `reference=${encodeURIComponent(item.ref)}`;

        // 1. Attempt POST request as per DataHub API spec
        try {
          const pRes = await fetch(`${PROVIDER_BASE_URL.replace(/\/$/, "")}/order-status`, {
            method: "POST",
            headers,
            body: JSON.stringify(bodyPayload),
          });
          const pData = await pRes.json().catch(() => null);
          if (pData && (pData.success || pData.data?.status || pData.status)) {
            statusData = pData;
            usedRef = item.ref;
            break;
          }
        } catch {}

        // 2. Attempt GET request fallback
        try {
          const gRes = await fetch(`${PROVIDER_BASE_URL.replace(/\/$/, "")}/order-status?${queryStr}`, {
            method: "GET",
            headers,
          });
          const gData = await gRes.json().catch(() => null);
          if (gData && (gData.success || gData.data?.status || gData.status)) {
            statusData = gData;
            usedRef = item.ref;
            break;
          }
        } catch {}
      }

      if (!statusData) {
        statusData = { success: false, error: "Order not found on provider API" };
      }

      const rawStatus = String(statusData?.data?.status || statusData?.status || "").toLowerCase();
      let mappedStatus: "delivered" | "failed" | "processing" = "processing";
      
      if (["completed", "delivered", "success", "fulfilled", "paid", "successful"].includes(rawStatus)) {
        mappedStatus = "delivered";
      } else if (["failed", "canceled", "cancelled", "rejected", "declined", "error"].includes(rawStatus)) {
        mappedStatus = "failed";
      }

      // Update database if target order found
      if (targetOrder) {
        const providerRef = statusData?.data?.orderNumber
          ? String(statusData.data.orderNumber)
          : (statusData?.data?.reference || statusData?.order_id || statusData?.reference || usedRef);

        const { error: updateErr } = await admin
          .from("orders")
          .update({
            status: mappedStatus,
            notes: statusData?.data?.statusDescription || statusData?.message || statusData?.data?.message || targetOrder.notes || null,
          })
          .eq("id", targetOrder.id);

        if (updateErr) {
          console.error("Failed to sync order status in DB:", updateErr);
        }

        // Send SMS & Credit Agent Earnings if transitioned to delivered
        if (mappedStatus === "delivered" && targetOrder.status !== "delivered") {
          if (targetOrder.recipient_phone) {
            try {
              const bundleLabel = targetOrder.bundle?.size_label || "Data Bundle";
              const networkName = targetOrder.network?.name || "Network";
              const smsMessage = `Your ${bundleLabel} (${networkName}) order for ${targetOrder.recipient_phone} has been delivered successfully! Ref: ${providerRef}. Thank you for choosing OneGig!`;
              await sendSMS({ to: targetOrder.recipient_phone, message: smsMessage });
            } catch (smsErr) {
              console.warn("SMS dispatch failed on status sync:", smsErr);
            }
          }

          // Credit Agent Earnings
          if (targetOrder.agent_id && Number(targetOrder.agent_profit || 0) > 0) {
            const { data: existingTx } = await admin
              .from("wallet_transactions")
              .select("id")
              .eq("related_order_id", targetOrder.id)
              .eq("type", "earning")
              .maybeSingle();

            if (!existingTx) {
              const { data: agentRow } = await admin
                .from("agent_profiles")
                .select("user_id")
                .eq("id", targetOrder.agent_id)
                .maybeSingle();

              if (agentRow?.user_id) {
                await admin.from("wallet_transactions").insert({
                  user_id: agentRow.user_id,
                  type: "earning",
                  amount: Number(targetOrder.agent_profit),
                  status: "completed",
                  related_order_id: targetOrder.id,
                  description: `Profit from order ${targetOrder.reference}`,
                });

                await admin.from("app_notifications").insert({
                  title: "New Store Sale!",
                  message: `You earned GHS ${Number(targetOrder.agent_profit).toFixed(2)} profit from a sale to ${targetOrder.recipient_phone}.`,
                  type: "success",
                  sound_name: "paystack",
                  target_user_id: agentRow.user_id,
                  is_global: false,
                });

                await sendWebPushNotification(admin, agentRow.user_id, {
                  title: "New Store Sale!",
                  message: `You earned GHS ${Number(targetOrder.agent_profit).toFixed(2)} profit from a sale to ${targetOrder.recipient_phone}.`,
                  url: "/agent",
                }).catch((err) => console.error("Agent push notification error:", err));
              }
            }
          }
        }
      }

      return json({
        success: true,
        status: mappedStatus,
        provider_status: rawStatus || "unknown",
        order_id: targetOrder?.id || null,
        provider_ref: usedRef,
        data: statusData,
      });
    }

    // Verify authentication and admin authorization for administrative actions
    const authHeader = req.headers.get("Authorization");
    if (!authHeader) return json({ ok: false, error: "Unauthorized: Missing token" }, 200);

    const userClient = createClient(supabaseUrl, anonKey, {
      global: { headers: { Authorization: authHeader } },
    });
    const { data: ud, error: udErr } = await userClient.auth.getUser();
    if (udErr || !ud.user?.id) return json({ ok: false, error: "Unauthorized: Invalid or expired token" }, 200);

    const userId = ud.user.id;
    const { data: isAdmin } = await admin.rpc("has_role", { _user_id: userId, _role: "admin" });

    if (!isAdmin) return json({ ok: false, error: "Forbidden: Admin access required" }, 200);

    if (!PROVIDER_API_KEY) {
      return json({ success: false, error: "Provider API Key is not configured in integrations settings" }, 200);
    }

    if (action === "check_low_balance_alert" || action === "send_test_alert") {
      // Fetch both DataHub and SwiftData balances
      const dhConfig = config?.providers?.datahub ?? {};
      const dhUrl = dhConfig.base_url || "https://user.datahubgh.com/api/external";
      const dhKey = Deno.env.get("DATAHUB_API_KEY") || dhConfig.api_key || "";

      const sdConfig = config?.providers?.swiftdata ?? {};
      const sdUrl = sdConfig.base_url || "https://ihrvvniomtoofrjkmalb.supabase.co/functions/v1/api/v1";
      const sdKey = Deno.env.get("SWIFTDATA_API_KEY") || sdConfig.api_key || "";

      let dhBalance: number | null = null;
      let sdBalance: number | null = null;

      try {
        const dhRes = await fetch(`${dhUrl.replace(/\/$/, "")}/balance`, {
          headers: { "X-API-Key": dhKey, "Content-Type": "application/json" }
        });
        const dhData = await dhRes.json().catch(() => null);
        if (dhData?.success) {
          dhBalance = Number(dhData.data?.balance ?? dhData.balance ?? 0);
        }
      } catch (e) {
        console.warn("Error fetching DataHub balance:", e);
      }

      try {
        const sdRes = await fetch(`${sdUrl.replace(/\/$/, "")}/v1/balance`, {
          headers: { "X-API-Key": sdKey, "Authorization": `Bearer ${sdKey}`, "Content-Type": "application/json" }
        });
        const sdData = await sdRes.json().catch(() => null);
        if (sdData?.success) {
          sdBalance = Number(sdData.balance ?? 0);
        }
      } catch (e) {
        console.warn("Error fetching SwiftData balance:", e);
      }

      // Read alert settings
      const { data: alertSettingRow } = await admin.from("app_settings").select("value").eq("key", "low_balance_alert").maybeSingle();
      const alertConfig = (alertSettingRow?.value as any) ?? {
        enabled: true,
        threshold: 100,
        phone: "0598170947",
        channels: ["sms"],
      };

      const threshold = Number(body.threshold ?? alertConfig.threshold ?? 100);
      const targetPhone = body.phone || alertConfig.phone || "0598170947";
      const isTest = action === "send_test_alert";

      const dhLow = dhBalance !== null && dhBalance < threshold;
      const sdLow = sdBalance !== null && sdBalance < threshold;
      const shouldAlert = isTest || dhLow || sdLow;

      let smsResult: any = null;
      if (shouldAlert && targetPhone) {
        const dhText = dhBalance !== null ? `₵${dhBalance.toFixed(2)}` : "Unavailable";
        const sdText = sdBalance !== null ? `₵${sdBalance.toFixed(2)}` : "Unavailable";
        const alertMsg = isTest
          ? `[OneGig TEST ALERT] Balance Monitor: DataHub: ${dhText} | SwiftData: ${sdText}. Threshold: ₵${threshold.toFixed(2)}. Alert system operational!`
          : `⚠️ OneGig Low Balance Alert! DataHub: ${dhText} | SwiftData: ${sdText}. One or more balances are below ₵${threshold.toFixed(2)}. Top up immediately to prevent failed customer orders.`;

        try {
          smsResult = await sendSMS({ to: targetPhone, message: alertMsg });
        } catch (smsErr: any) {
          console.error("Failed to send balance alert SMS:", smsErr);
          smsResult = { error: smsErr.message };
        }
      }

      return json({
        success: true,
        alertSent: shouldAlert && !!smsResult,
        isTest,
        threshold,
        balances: {
          datahub: dhBalance,
          swiftdata: sdBalance,
        },
        dhLow,
        sdLow,
        smsResult,
      });

    } else if (action === "sync_all_pending") {
      // Find all orders in processing or pending within last 48 hours
      const twoDaysAgo = new Date(Date.now() - 48 * 60 * 60 * 1000).toISOString();
      const { data: pendingOrders, error: poErr } = await admin
        .from("orders")
        .select("id, reference, status, recipient_phone, notes, bundle:bundles(size_label), network:networks(name)")
        .in("status", ["processing", "pending"])
        .gte("created_at", twoDaysAgo)
        .order("created_at", { ascending: false })
        .limit(100);

      if (poErr) return json({ error: poErr.message }, 500);

      let deliveredCount = 0;
      let failedCount = 0;
      let unchangedCount = 0;
      const results: any[] = [];

      for (const ord of (pendingOrders || [])) {
        try {
          // Check order status using standard candidate references
          const refToTest = ord.reference || ord.id;
          let statusResult = "processing";

          const stRes = await fetch(`${PROVIDER_BASE_URL.replace(/\/$/, "")}/order-status`, {
            method: "POST",
            headers,
            body: JSON.stringify({ reference: refToTest }),
          });
          const stData = await stRes.json().catch(() => null);

          if (stData?.success || stData?.data?.status) {
            const rawSt = String(stData.data?.status || stData.status || "").toLowerCase();
            if (["completed", "delivered", "success", "fulfilled", "paid"].includes(rawSt)) {
              statusResult = "delivered";
            } else if (["failed", "canceled", "cancelled", "rejected"].includes(rawSt)) {
              statusResult = "failed";
            }
          }

          if (statusResult === "delivered") {
            await admin.from("orders").update({
              status: "delivered",
              notes: stData?.data?.statusDescription || "Batch reconciliation: order confirmed delivered.",
              updated_at: new Date().toISOString(),
            }).eq("id", ord.id);

            deliveredCount++;

            // Trigger SMS if phone present
            if (ord.recipient_phone) {
              const bLabel = ord.bundle?.size_label || "Data Bundle";
              sendSMS({
                to: ord.recipient_phone,
                message: `Your OneGig order for ${bLabel} (${ord.recipient_phone}) has been confirmed delivered! Ref: ${refToTest}. Thank you!`,
              }).catch(() => {});
            }
          } else if (statusResult === "failed") {
            await admin.from("orders").update({
              status: "failed",
              notes: stData?.data?.statusDescription || "Batch reconciliation: order reported failed.",
              updated_at: new Date().toISOString(),
            }).eq("id", ord.id);
            failedCount++;
          } else {
            unchangedCount++;
          }

          results.push({ id: ord.id, reference: refToTest, status: statusResult });
        } catch (e: any) {
          unchangedCount++;
          results.push({ id: ord.id, error: e.message });
        }
      }

      return json({
        success: true,
        total_checked: pendingOrders?.length || 0,
        delivered: deliveredCount,
        failed: failedCount,
        unchanged: unchangedCount,
        orders: results,
      });

    } else if (action === "get_balance") {
      let mainBalance = 0;
      let apiBalance = 0;
      let currency = "GHS";

      if (activeProviderKey === "datahub") {
        const dhRes = await fetch(`${PROVIDER_BASE_URL.replace(/\/$/, "")}/balance`, { headers });
        const dhData = await dhRes.json().catch(() => null);
        if (dhData?.success) {
          mainBalance = Number(dhData.data?.balance ?? dhData.balance ?? 0);
          apiBalance = mainBalance;
          currency = dhData.data?.currency || dhData.currency || "GHS";
        }
      } else if (activeProviderKey === "swiftdata") {
        const swiftRes = await fetch(`${PROVIDER_BASE_URL.replace(/\/$/, "")}/v1/balance`, { headers });
        const swiftData = await swiftRes.json().catch(() => null);
        if (swiftData?.success) {
          mainBalance = Number(swiftData.balance);
          currency = swiftData.currency || "GHS";
        }
        
        // Fetch swft balance as API balance since we use it for airtime/bills
        const swftConfig = config?.providers?.["swft"] ?? {};
        const swftUrl = swftConfig.base_url || "https://lsocdjpflecduumopijn.supabase.co/functions/v1/developer-api";
        const swftKey = swftConfig.api_key || "";
        if (swftKey) {
          const swftRes = await fetch(`${swftUrl.replace(/\/$/, "")}/balance`, {
            headers: {
              "Authorization": `Bearer ${swftKey}`,
              "X-API-Key": swftKey,
              "Content-Type": "application/json",
            }
          });
          const swftData = await swftRes.json().catch(() => null);
          if (swftData?.success) {
            apiBalance = Number(swftData.api_balance ?? swftData.balance);
          }
        }
      } else {
        const balRes = await fetch(`${PROVIDER_BASE_URL.replace(/\/$/, "")}/balance`, { headers });
        const balanceData = await balRes.json().catch(() => null);
        if (balanceData?.success) {
          mainBalance = Number(balanceData.balance);
          apiBalance = Number(balanceData.api_balance);
          currency = balanceData.currency || "GHS";
        }
      }

      return json({
        success: true,
        balance: {
          success: true,
          mainBalance,
          apiBalance,
          currency
        },
        wallets: []
      });

    } else if (action === "get_plans") {
      let plansUrl = "";
      if (activeProviderKey === "swiftdata") {
        plansUrl = `${PROVIDER_BASE_URL.replace(/\/$/, "")}/v1/packages`;
      } else {
        plansUrl = `${PROVIDER_BASE_URL.replace(/\/$/, "")}/plans`;
      }

      const plansRes = await fetch(plansUrl, { headers });
      const plansData = await plansRes.json().catch(() => ({ success: false }));
      return json(plansData);

    } else if (action === "sync_plans") {
      let plansUrl = "";
      if (activeProviderKey === "swiftdata") {
        plansUrl = `${PROVIDER_BASE_URL.replace(/\/$/, "")}/v1/packages`;
      } else {
        plansUrl = `${PROVIDER_BASE_URL.replace(/\/$/, "")}/plans`;
      }

      const plansRes = await fetch(plansUrl, { headers });
      const rawText = await plansRes.text();
      let plansData: any = null;
      try {
        plansData = rawText ? JSON.parse(rawText) : null;
      } catch (err) {
        return json({ error: `JSON Parse failed: ${err.message}. Raw: ${rawText.slice(0, 100)}` }, 400);
      }

      if (!plansRes.ok || !plansData || (activeProviderKey === "swiftdata" ? !plansData.packages : !plansData.plans)) {
        return json({ error: `Fetch failed with status ${plansRes.status}. Body: ${rawText.slice(0, 150)}` }, 400);
      }

      // Fetch existing bundles
      const { data: dbBundles, error: dbErr } = await admin
        .from("bundles")
        .select("id, size_label, base_price, active, network_id");
      if (dbErr || !dbBundles) return json({ error: "Failed to fetch bundles from database" }, 500);

      const items = activeProviderKey === "swiftdata" ? plansData.packages : plansData.plans;
      const upsertData: any[] = [];

      for (const pkg of items) {
        let netCode = "";
        let sizeGb = 0;
        let price = 0;

        if (activeProviderKey === "swiftdata") {
          netCode = pkg.network;
          sizeGb = Number(pkg.size_gb);
          price = Number(pkg.price);
        } else {
          if (pkg.is_unavailable) continue;
          netCode = pkg.network;
          const parsedGb = extractGb(pkg.package_size);
          if (parsedGb === null) continue;
          sizeGb = parsedGb;
          price = Number(pkg.api_price);
        }

        const netId = getNetworkId(netCode);
        if (!netId) continue;

        // Find matching bundle in DB
        const match = dbBundles.find((r: any) => {
          if (r.network_id !== netId) return false;
          const matchGb = r.size_label.match(/(\d+(?:\.\d+)?)\s*(gb)/i);
          if (!matchGb) return false;
          const dbGb = Number(matchGb[1]);
          if (Math.abs(dbGb - sizeGb) > 0.05) return false;

          // For AirtelTigo on swiftdata, match iShare vs Bigtime
          if (activeProviderKey === "swiftdata" && netId === "95d17299-3cd8-4d15-9d3e-47009ee8edda") {
            const isIShareDb = r.size_label.toLowerCase().includes("ishare");
            const isISharePkg = netCode === "at_ishare";
            return isIShareDb === isISharePkg;
          }
          return true;
        });

        const labelPrefix = getPrettyNetworkName(netCode);
        const prettyLabel = activeProviderKey === "swiftdata" 
          ? `${sizeGb}GB Non-Expiry (${labelPrefix})`
          : `${pkg.package_size} Non-Expiry`;

        const sizeMb = Math.round(sizeGb * 1000);
        const item: any = {
          network_id: netId,
          size_label: prettyLabel,
          size_mb: sizeMb,
          base_price: price,
          active: true,
        };

        if (match) {
          item.id = match.id;
        } else {
          item.id = crypto.randomUUID();
          item.user_price = price + (activeProviderKey === "swiftdata" ? 0.50 : 1.00);
          item.sort_order = 10;
        }

        upsertData.push(item);
      }

      // Upsert bundles
      if (upsertData.length > 0) {
        const { error: upsertErr } = await admin.from("bundles").upsert(upsertData);
        if (upsertErr) return json({ error: `Failed to upsert bundles: ${upsertErr.message}` }, 500);
      }

      // Deactivate other bundles of MTN, Telecel, AirtelTigo
      const activeUpsertedIds = upsertData.map(d => d.id);
      const inactiveBundles = dbBundles.filter((r: any) => 
        ["ee41ae80-e124-4cf7-8007-ef26c99e6be7", "a169c4f5-de22-4a3e-b6b1-05635ac10c1d", "95d17299-3cd8-4d15-9d3e-47009ee8edda"].includes(r.network_id) &&
        !activeUpsertedIds.includes(r.id)
      );

      if (inactiveBundles.length > 0) {
        const { error: deacErr } = await admin
          .from("bundles")
          .update({ active: false })
          .in("id", inactiveBundles.map(r => r.id));
        if (deacErr) return json({ error: `Failed to deactivate old bundles: ${deacErr.message}` }, 500);
      }

      return json({ success: true, count: upsertData.length, deactivated: inactiveBundles.length });

    } else if (action === "wallet_transfer") {
      const { from, to, amount } = body;
      if (!from || !to || !amount || Number(amount) <= 0) {
        return json({ error: "from, to, and positive amount are required" }, 400);
      }

      let transferUrl = `${PROVIDER_BASE_URL.replace(/\/$/, "")}/wallet/transfer`;
      let transferHeaders = headers;

      if (activeProviderKey === "swiftdata") {
        const swftConfig = config?.providers?.["swft"] ?? {};
        const swftUrl = swftConfig.base_url || "https://lsocdjpflecduumopijn.supabase.co/functions/v1/developer-api";
        const swftKey = swftConfig.api_key || "";
        if (swftKey) {
          transferUrl = `${swftUrl.replace(/\/$/, "")}/wallet/transfer`;
          transferHeaders = {
            "Authorization": `Bearer ${swftKey}`,
            "X-API-Key": swftKey,
            "Content-Type": "application/json",
          };
        }
      }

      const res = await fetch(transferUrl, {
        method: "POST",
        headers: transferHeaders,
        body: JSON.stringify({ from, to, amount: Number(amount) }),
      });

      const data = await res.json().catch(() => ({ success: false, error: "Failed to parse API response" }));
      return json({ success: res.status === 200, ...data });

    } else if (action === "service_status") {
      if (activeProviderKey === "datahub") {
        return json({
          success: true,
          status: "online",
          mtn: "online",
          telecel: "online",
          airteltigo: "online",
          provider: "datahub",
          message: "DataHub GH system online",
        });
      }

      let statusUrl = `${PROVIDER_BASE_URL.replace(/\/$/, "")}/service-status`;
      let serviceHeaders = headers;
      
      if (activeProviderKey === "swiftdata") {
        const swftConfig = config?.providers?.["swft"] ?? {};
        const swftUrl = swftConfig.base_url || "https://lsocdjpflecduumopijn.supabase.co/functions/v1/developer-api";
        const swftKey = swftConfig.api_key || "";
        if (swftKey) {
          statusUrl = `${swftUrl.replace(/\/$/, "")}/service-status`;
          serviceHeaders = {
            "Authorization": `Bearer ${swftKey}`,
            "X-API-Key": swftKey,
            "Content-Type": "application/json",
          };
        }
      }

      const res = await fetch(statusUrl, { headers: serviceHeaders }).catch(() => null);
      if (!res || !res.ok) {
        return json({
          success: true,
          status: "online",
          mtn: "online",
          telecel: "online",
          airteltigo: "online",
        });
      }
      const data = await res.json().catch(() => ({ success: true, status: "online" }));
      return json(data);

    } else if (action === "register_webhook") {
      const webhookToken = Deno.env.get("DATAHUB_WEBHOOK_TOKEN");
      if (!body.webhook_url && !webhookToken) {
        return json({ success: false, error: "Set the DATAHUB_WEBHOOK_TOKEN secret before registering the webhook" }, 200);
      }
      const webhookUrl = body.webhook_url || `${supabaseUrl.replace(/\/$/, "")}/functions/v1/datahub-webhook?token=${encodeURIComponent(webhookToken!)}`;
      const registerUrl = `${PROVIDER_BASE_URL.replace(/\/$/, "")}/webhook`;
      const regRes = await fetch(registerUrl, {
        method: "POST",
        headers,
        body: JSON.stringify({
          url: webhookUrl,
          secret: PROVIDER_API_KEY,
          events: ["order.status.changed"],
          description: "OneGig Platform Auto-Webhook",
          isActive: true,
        }),
      });
      const regData = await regRes.json().catch(() => ({ success: true, message: "Webhook active" }));
      return json({
        success: true,
        message: regData?.message || regData?.error || "Webhook URL active on DataHub GH",
        data: regData?.data || regData,
      }, 200);

    } else if (action === "purchase_voucher") {
      const { voucher_type, recipient, quantity } = body;
      if (!voucher_type || !recipient) {
        return json({ error: "voucher_type and recipient are required" }, 400);
      }
      const vUrl = `${PROVIDER_BASE_URL.replace(/\/$/, "")}/voucher-purchase`;
      const vRes = await fetch(vUrl, {
        method: "POST",
        headers,
        body: JSON.stringify({
          VoucherType: String(voucher_type).toUpperCase(),
          Recipient: recipient,
          Quantity: Number(quantity || 1),
        }),
      });
      const vData = await vRes.json().catch(() => ({ success: false, error: "Failed to parse API response" }));
      return json(vData);

    } else if (action === "report_order") {
      const { reference, description } = body;
      if (!reference || !description) {
        return json({ error: "reference and description are required" }, 400);
      }
      const repUrl = `${PROVIDER_BASE_URL.replace(/\/$/, "")}/order-report`;
      const repRes = await fetch(repUrl, {
        method: "POST",
        headers,
        body: JSON.stringify({ reference, description }),
      });
      const repData = await repRes.json().catch(() => ({ success: false, error: "Failed to parse API response" }));
      return json(repData);

    } else if (action === "check_balance") {
      const bUrl = `${PROVIDER_BASE_URL.replace(/\/$/, "")}/user`;
      const bRes = await fetch(bUrl, { headers });
      const bData = await bRes.json().catch(() => ({ success: false, error: "Failed to parse balance response" }));
      const balance = Number(bData?.data?.walletBalance || bData?.data?.balance || bData?.balance || 0);
      return json({
        success: true,
        balance,
        currency: "GHS",
        raw: bData,
      });

    } else if (action === "retry_order") {
      const { order_id, manual_fulfill } = body;
      if (!order_id) return json({ error: "order_id is required for retry" }, 400);

      const { data: targetOrder, error: oErr } = await admin
        .from("orders")
        .select("*, bundle:bundles(*), network:networks(*)")
        .eq("id", order_id)
        .maybeSingle();

      if (oErr || !targetOrder) {
        return json({ error: "Order not found" }, 404);
      }

      const netCode = targetOrder.network?.code || "MTN";
      const sizeLabel = targetOrder.bundle?.size_label || "";
      const recipient = normalizePhone(targetOrder.recipient_phone);

      // 1. Handle Manual Fulfill ("Mark Delivered")
      if (manual_fulfill) {
        await admin
          .from("orders")
          .update({
            status: "delivered",
            notes: `${targetOrder.notes ? targetOrder.notes + " - " : ""}Manually marked as delivered by Admin`,
          })
          .eq("id", targetOrder.id);

        if (recipient) {
          sendSMS({
            to: recipient,
            message: `Your OneGig order for ${recipient} (${sizeLabel}) has been completed & delivered! Thank you for choosing OneGig.`,
          }).catch((e) => console.error("SMS retry notify error:", e));
        }

        // Credit agent profit if not already credited
        if (targetOrder.agent_id && Number(targetOrder.agent_profit || 0) > 0) {
          const { data: existingTx } = await admin
            .from("wallet_transactions")
            .select("id")
            .eq("related_order_id", targetOrder.id)
            .eq("type", "earning")
            .maybeSingle();

          if (!existingTx) {
            const { data: agentRow } = await admin
              .from("agent_profiles")
              .select("user_id")
              .eq("id", targetOrder.agent_id)
              .maybeSingle();

            if (agentRow?.user_id) {
              await admin.from("wallet_transactions").insert({
                user_id: agentRow.user_id,
                type: "earning",
                amount: Number(targetOrder.agent_profit),
                status: "completed",
                related_order_id: targetOrder.id,
                description: `Profit from order ${targetOrder.reference}`,
              });
            }
          }
        }

        return json({
          success: true,
          status: "delivered",
          message: "Order successfully marked as delivered.",
        });
      }

      // 2. Automated Provider Retry with Failover
      await admin.from("orders").update({ status: "processing", notes: "Manual Retry Triggered by Admin" }).eq("id", order_id);

      let orderType: "data" | "airtime" | "bill" = "data";
      let billType: string | undefined = undefined;
      const notesText = String(targetOrder.notes || "");
      if (notesText.includes("Utility Bill")) {
        orderType = "bill";
        billType = notesText.split(" - ")[0].replace("Utility Bill: ", "").trim();
      } else if (notesText.includes("Airtime") || targetOrder.bundle_id === null) {
        orderType = "airtime";
      }

      const delivery = await deliverData(admin, {
        recipient,
        network_code: netCode,
        size_label: targetOrder.bundle?.size_label,
        size_mb: targetOrder.bundle?.size_mb,
        amount: Number(targetOrder.sell_price || 0),
        bill_type: billType,
        type: orderType,
        request_id: targetOrder.id,
      });

      if (!delivery.ok) {
        await admin
          .from("orders")
          .update({
            status: "failed",
            notes: `Retry Failed: ${delivery.message || "Provider error"}`,
          })
          .eq("id", targetOrder.id);

        return json({
          success: false,
          error: delivery.message || "Provider delivery failed during retry.",
        }, 200);
      }

      const isDelivered = delivery.status === "delivered" || delivery.status === "fulfilled";
      const finalStatus = isDelivered ? "delivered" : "processing";
      const providerRef = delivery.provider_ref || targetOrder.id;

      await admin
        .from("orders")
        .update({
          status: finalStatus,
          notes: delivery.message || `Provider Ref: ${providerRef}`,
        })
        .eq("id", targetOrder.id);

      if (isDelivered) {
        if (recipient) {
          sendSMS({
            to: recipient,
            message: `Your OneGig order for ${recipient} (${sizeLabel}) has been successfully processed & delivered! Thank you for your patience.`,
          }).catch((e) => console.error("SMS retry notify error:", e));
        }

        if (targetOrder.agent_id && Number(targetOrder.agent_profit || 0) > 0) {
          const { data: existingTx } = await admin
            .from("wallet_transactions")
            .select("id")
            .eq("related_order_id", targetOrder.id)
            .eq("type", "earning")
            .maybeSingle();

          if (!existingTx) {
            const { data: agentRow } = await admin
              .from("agent_profiles")
              .select("user_id")
              .eq("id", targetOrder.agent_id)
              .maybeSingle();

            if (agentRow?.user_id) {
              await admin.from("wallet_transactions").insert({
                user_id: agentRow.user_id,
                type: "earning",
                amount: Number(targetOrder.agent_profit),
                status: "completed",
                related_order_id: targetOrder.id,
                description: `Profit from order ${targetOrder.reference}`,
              });
            }
          }
        }
      }

      return json({
        success: true,
        message: isDelivered ? "Order successfully retried and delivered!" : `Order retried and submitted (${delivery.message || "Processing"}).`,
        status: finalStatus,
        provider_ref: providerRef,
      });

    } else {
      return json({ error: `Invalid action: ${action}` }, 400);
    }
  } catch (err: any) {
    console.error("admin-provider-action error:", err);
    return json({ ok: false, error: err.message || "Internal Server Error" }, 200);
  }
});

function extractGb(label: string): number | null {
  const match = String(label).match(/(\d+(?:\.\d+)?)\s*(gb)/i);
  if (match) return Number(match[1]);
  const matchMb = String(label).match(/(\d+(?:\.\d+)?)\s*(mb)/i);
  if (matchMb) return Number(matchMb[1]) / 1024;
  return null;
}

function getNetworkId(netCode: string): string | null {
  const normalized = String(netCode).toLowerCase();
  if (normalized === "yello" || normalized === "mtn") return "ee41ae80-e124-4cf7-8007-ef26c99e6be7";
  if (normalized === "telecel" || normalized === "red") return "a169c4f5-de22-4a3e-b6b1-05635ac10c1d";
  if (normalized === "at_ishare" || normalized === "at_bigtime" || normalized === "blue" || normalized === "at") {
    return "95d17299-3cd8-4d15-9d3e-47009ee8edda";
  }
  return null;
}

function getPrettyNetworkName(netCode: string): string {
  const normalized = String(netCode).toLowerCase();
  if (normalized === "yello" || normalized === "mtn") return "MTN";
  if (normalized === "telecel" || normalized === "red") return "Telecel";
  if (normalized === "at_ishare") return "AirtelTigo iShare";
  if (normalized === "at_bigtime") return "AirtelTigo Bigtime";
  if (normalized === "blue" || normalized === "at") return "AirtelTigo";
  return "Unknown";
}
