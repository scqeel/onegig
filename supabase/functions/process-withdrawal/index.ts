import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";
import { sendWebPushNotification } from "../_shared/push.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};
const json = (b: unknown, s = 200) =>
  new Response(JSON.stringify(b), { status: s, headers: { ...corsHeaders, "Content-Type": "application/json" } });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  const authHeader = req.headers.get("Authorization");
  if (!authHeader) return json({ error: "Unauthorized" }, 401);

  let body: any = {};
  try {
    body = await req.json();
  } catch {
    return json({ error: "Invalid JSON payload" }, 400);
  }

  const { withdrawal_id, action, note } = body;
  const allowedActions = ["approve", "reject", "mark_paid", "reverse", "reverse_all_pending"];
  if (!allowedActions.includes(action)) {
    return json({ error: "Invalid withdrawal action" }, 400);
  }
  if (action !== "reverse_all_pending" && !withdrawal_id) {
    return json({ error: "withdrawal_id is required" }, 400);
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  const anonKey = Deno.env.get("SUPABASE_PUBLISHABLE_KEY") ?? Deno.env.get("SUPABASE_ANON_KEY")!;

  const userClient = createClient(supabaseUrl, anonKey, {
    global: { headers: { Authorization: authHeader } },
  });
  const { data: ud } = await userClient.auth.getUser();
  if (!ud.user) return json({ error: "Unauthorized" }, 401);

  const admin = createClient(supabaseUrl, serviceKey);
  const { data: isAdmin } = await admin.rpc("has_role", { _user_id: ud.user.id, _role: "admin" });
  if (!isAdmin) return json({ error: "Forbidden" }, 403);

  // Bulk Reverse All Pending / Approved (Unpaid) Withdrawals
  if (action === "reverse_all_pending") {
    const cleanNote =
      typeof note === "string" && note.trim()
        ? note.trim()
        : "Reversed by Admin — please check your updated wallet balance and re-submit if needed.";

    const { data: result, error: bulkErr } = await admin.rpc("admin_reverse_all_pending_withdrawals", {
      p_note: cleanNote,
    });
    if (bulkErr) {
      return json({ ok: false, error: bulkErr.message || "Failed to reverse pending withdrawals" }, 400);
    }

    const userIds: string[] = Array.isArray(result?.affected_user_ids) ? result.affected_user_ids : [];
    for (const uid of userIds) {
      await sendWebPushNotification(admin, uid, {
        title: "Withdrawal Reversed to Wallet",
        message: `Your pending withdrawal request was reversed back into your wallet. ${cleanNote}`,
        url: "/agent",
      }).catch((err) => console.error("Bulk reversal push error:", err));
    }

    return json({
      ok: true,
      reversed_count: Number(result?.reversed_count ?? 0),
      reversed_total_ghs: Number(result?.reversed_total_ghs ?? 0),
    });
  }

  // Single withdrawal atomic transition (approve | mark_paid | reject | reverse)
  const { data: updated, error: procErr } = await admin.rpc("admin_process_withdrawal", {
    p_withdrawal_id: withdrawal_id,
    p_action: action,
    p_note: typeof note === "string" ? note : null,
  });

  if (procErr || !updated) {
    return json({ ok: false, error: procErr?.message || "Could not process withdrawal" }, 400);
  }

  // Dispatch Web Push notification to agent on terminal/user-facing transitions
  const amt = Number(updated.amount || 0).toFixed(2);
  if (updated.user_id) {
    if (action === "mark_paid") {
      await sendWebPushNotification(admin, updated.user_id, {
        title: "Withdrawal Paid! 💸",
        message: `GHS ${amt} has been sent to ${updated.momo_network} ${updated.momo_number}.`,
        url: "/agent",
      }).catch((err) => console.error("Push error:", err));
    } else if (action === "reject") {
      await sendWebPushNotification(admin, updated.user_id, {
        title: "Withdrawal Rejected",
        message: `Your GHS ${amt} withdrawal was rejected and returned to your wallet.${updated.admin_note ? ` Reason: ${updated.admin_note}` : ""}`,
        url: "/agent",
      }).catch((err) => console.error("Push error:", err));
    } else if (action === "reverse") {
      await sendWebPushNotification(admin, updated.user_id, {
        title: "Withdrawal Reversed",
        message: `Your GHS ${amt} withdrawal was reversed back into your wallet.${updated.admin_note ? ` Note: ${updated.admin_note}` : ""}`,
        url: "/agent",
      }).catch((err) => console.error("Push error:", err));
    }
  }

  return json({ ok: true, withdrawal: updated });
});
