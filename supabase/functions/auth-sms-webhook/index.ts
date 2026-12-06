import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";
import { sendSMS } from "../_shared/sms.ts";
import { sendWebPushNotification } from "../_shared/push.ts";
import { verifyStandardWebhook } from "../_shared/webhookAuth.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  try {
    const rawBody = await req.text();

    // Enforced as soon as SEND_SMS_HOOK_SECRET is set. It can't be required before that,
    // because rejecting Supabase's own calls would stop every login code from sending.
    const hookSecret = Deno.env.get("SEND_SMS_HOOK_SECRET");
    if (hookSecret) {
      const verified = await verifyStandardWebhook({
        secret: hookSecret,
        id: req.headers.get("webhook-id"),
        timestamp: req.headers.get("webhook-timestamp"),
        signatureHeader: req.headers.get("webhook-signature"),
        body: rawBody,
      });
      if (!verified) {
        console.error("SMS hook rejected: missing or invalid signature");
        return json({ error: "Invalid signature" }, 401);
      }
    } else {
      console.warn("SEND_SMS_HOOK_SECRET is not set: SMS hook requests are not being authenticated");
    }

    const body = JSON.parse(rawBody);

    // For updateUser, the unconfirmed phone number is in new_phone
    const phone = body?.phone || body?.new_phone || body?.user?.new_phone || body?.user?.phone_change || body?.user?.phone;
    const token = String(body?.token || body?.sms?.otp || "");

    if (!phone) {
      console.error("SMS hook rejected: missing phone number");
      return json({ error: "Missing phone number" }, 400);
    }

    if (!/^\d{4,10}$/.test(token)) {
      return json({ error: "Missing OTP token" }, 400);
    }

    // The wording is fixed here so this endpoint can't be used to send arbitrary texts.
    const message = `Your OneGig login code is ${token}. Do not share this with anyone.`;

    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const admin = createClient(supabaseUrl, serviceKey);

    // Run the sending and fallback logic in the background so we return immediately
    const backgroundTask = (async () => {
      // 1. Fetch TXTConnect API key and Sender ID from database settings in a single query
      const { data: settingsRows } = await admin
        .from("app_settings")
        .select("key, value")
        .in("key", ["txtconnect_api_key", "sms_sender_id"]);

      const settingsMap = Object.fromEntries(
        (settingsRows ?? []).map((r: any) => [r.key, r.value])
      );
      const apiKey = settingsMap.txtconnect_api_key ? String(settingsMap.txtconnect_api_key) : undefined;
      const senderId = settingsMap.sms_sender_id ? String(settingsMap.sms_sender_id) : undefined;

      // 2. Send SMS via standard txtconnect gateway
      await sendSMS({ to: phone, message, apiKey, senderId });

      // 3. Fallback: Push to parent agent's in-app notifications if the registering user has a referrer
      try {
        let cleanPhone = phone.replace(/\D/g, "");
        let queryPhone = cleanPhone;
        if (cleanPhone.startsWith("233")) {
          queryPhone = "0" + cleanPhone.slice(3);
        } else if (!cleanPhone.startsWith("0")) {
          queryPhone = "0" + cleanPhone;
        }

        // Find the profile matching the phone
        const { data: prof } = await admin
          .from("profiles")
          .select("id, full_name, referred_by")
          .or(`phone.eq.${cleanPhone},phone.eq.${queryPhone}`)
          .maybeSingle();

        if (prof?.referred_by) {
          const subAgentName = prof.full_name || phone;
          console.log(`Sending in-app notification to parent agent (${prof.referred_by}) for OTP fallback.`);
          
          await admin.from("app_notifications").insert({
            title: "Sub-Agent Signup OTP",
            message: `Your registering sub-agent (${subAgentName}) has a pending verification code: ${token}`,
            type: "info",
            sound_name: "paystack",
            target_user_id: prof.referred_by,
            is_global: false
          });

          await sendWebPushNotification(admin, prof.referred_by, {
            title: "Sub-Agent Signup OTP",
            message: `Your registering sub-agent (${subAgentName}) has a pending verification code: ${token}`,
            url: "/agent"
          }).catch(err => console.error("Push notification error:", err));
        }
      } catch (dbErr) {
        console.error("Database fallback hook error:", dbErr);
      }
    })();

    // Register with Deno / Supabase EdgeRuntime to keep the process alive
    // until the SMS and notifications are fully sent/processed.
    // @ts-expect-error EdgeRuntime is a global context in Supabase Edge Functions
    if (typeof EdgeRuntime !== "undefined" && EdgeRuntime.waitUntil) {
      // @ts-expect-error EdgeRuntime is a global context in Supabase Edge Functions
      EdgeRuntime.waitUntil(
        backgroundTask.catch((err) => {
          console.error("Background SMS execution error:", err);
        })
      );
    } else {
      // Local dev or non-EdgeRuntime fallback
      backgroundTask.catch((err) => {
        console.error("Background SMS execution error (local):", err);
      });
    }

    // Supabase Send SMS Auth Hook expects a 200 OK response with an empty JSON object
    return json({});
  } catch (e: any) {
    console.error("auth-sms-webhook error", e);
    return json({ error: e?.message ?? "Internal error" }, 500);
  }
});
