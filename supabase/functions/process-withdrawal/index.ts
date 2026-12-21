import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";
import { sendWebPushNotification } from "../_shared/push.ts";
import { sendSMS } from "../_shared/sms.ts";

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

  const { data: actingProfile } = await admin
    .from("profiles")
    .select("full_name, email")
    .eq("id", ud.user.id)
    .maybeSingle();
  const actingAdminName = actingProfile?.full_name || actingProfile?.email || ud.user.email || "Admin";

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
    const reversedCount = Number(result?.reversed_count ?? 0);
    const reversedTotal = Number(result?.reversed_total_ghs ?? 0);

    // Record persistent admin audit log entry
    await admin
      .from("admin_audit_logs")
      .insert({
        admin_user_id: ud.user.id,
        admin_name: actingAdminName,
        action: "withdrawal_bulk_reverse",
        entity_type: "withdrawal",
        summary: `${actingAdminName} reversed ${reversedCount} pending withdrawal(s) totaling GHS ${reversedTotal.toFixed(2)}. Note: ${cleanNote}`,
        metadata: {
          reversed_count: reversedCount,
          reversed_total_ghs: reversedTotal,
          affected_user_ids: userIds,
          note: cleanNote,
        },
      })
      .then(() => {}, (err) => console.warn("Audit log insert failed:", err));

    let phoneMap = new Map<string, string>();
    if (userIds.length > 0) {
      const { data: profs } = await admin.from("profiles").select("id, phone").in("id", userIds);
      phoneMap = new Map((profs ?? []).filter((p: any) => p.phone).map((p: any) => [p.id, String(p.phone)]));
    }

    for (const uid of userIds) {
      await sendWebPushNotification(admin, uid, {
        title: "Withdrawal Reversed to Wallet",
        message: `Your pending withdrawal request was reversed back into your wallet. ${cleanNote}`,
        url: "/agent",
      }).catch((err) => console.error("Bulk reversal push error:", err));

      const smsTo = phoneMap.get(uid);
      if (smsTo) {
        await sendSMS({
          to: smsTo,
          message: `OneGig: Your pending withdrawal request was reversed back to your wallet. ${cleanNote}`,
        }).catch((err) => console.warn("Bulk reversal SMS error:", err));
      }
    }

    return json({
      ok: true,
      reversed_count: reversedCount,
      reversed_total_ghs: reversedTotal,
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

  const amt = Number(updated.amount || 0).toFixed(2);
  let agentName = "Agent";
  let agentPhone: string | null = null;
  if (updated.user_id) {
    const { data: agentProf } = await admin
      .from("profiles")
      .select("full_name, email, phone")
      .eq("id", updated.user_id)
      .maybeSingle();
    agentName = agentProf?.full_name || agentProf?.email || "Agent";
    agentPhone = agentProf?.phone || updated.momo_number || null;
  }

  // Record persistent admin audit log entry
  const actionSummaryMap: Record<string, string> = {
    approve: `approved withdrawal of GHS ${amt} for ${agentName}`,
    mark_paid: `marked withdrawal of GHS ${amt} to ${updated.momo_network} ${updated.momo_number} (${agentName}) as PAID`,
    reject: `rejected withdrawal of GHS ${amt} for ${agentName} (funds returned to wallet)`,
    reverse: `reversed withdrawal of GHS ${amt} for ${agentName} (funds returned to wallet)`,
  };
  await admin
    .from("admin_audit_logs")
    .insert({
      admin_user_id: ud.user.id,
      admin_name: actingAdminName,
      action: `withdrawal_${action}`,
      entity_type: "withdrawal",
      entity_id: updated.id,
      summary: `${actingAdminName} ${actionSummaryMap[action] ?? action}${updated.admin_note ? ` · Note: ${updated.admin_note}` : ""}`,
      metadata: {
        withdrawal_id: updated.id,
        user_id: updated.user_id,
        agent_name: agentName,
        amount: Number(updated.amount || 0),
        momo_network: updated.momo_network,
        momo_number: updated.momo_number,
        status: updated.status,
        admin_note: updated.admin_note ?? null,
      },
    })
    .then(() => {}, (err) => console.warn("Audit log insert failed:", err));

  // Dispatch Web Push + SMS notifications to agent on user-facing transitions
  if (updated.user_id) {
    if (action === "mark_paid") {
      await sendWebPushNotification(admin, updated.user_id, {
        title: "Withdrawal Paid! 💸",
        message: `GHS ${amt} has been sent to ${updated.momo_network} ${updated.momo_number}.`,
        url: "/agent",
      }).catch((err) => console.error("Push error:", err));

      if (agentPhone) {
        await sendSMS({
          to: agentPhone,
          message: `OneGig Payout: GHS ${amt} has been sent to your ${updated.momo_network} MoMo (${updated.momo_number}). Thank you for selling with OneGig!`,
        }).catch((err) => console.warn("Withdrawal paid SMS error:", err));
      }
    } else if (action === "reject") {
      await sendWebPushNotification(admin, updated.user_id, {
        title: "Withdrawal Rejected",
        message: `Your GHS ${amt} withdrawal was rejected and returned to your wallet.${updated.admin_note ? ` Reason: ${updated.admin_note}` : ""}`,
        url: "/agent",
      }).catch((err) => console.error("Push error:", err));

      if (agentPhone) {
        await sendSMS({
          to: agentPhone,
          message: `OneGig Payout: Your GHS ${amt} withdrawal request was rejected and returned to your wallet.${updated.admin_note ? ` Reason: ${updated.admin_note}` : ""}`,
        }).catch((err) => console.warn("Withdrawal rejected SMS error:", err));
      }
    } else if (action === "reverse") {
      await sendWebPushNotification(admin, updated.user_id, {
        title: "Withdrawal Reversed",
        message: `Your GHS ${amt} withdrawal was reversed back into your wallet.${updated.admin_note ? ` Note: ${updated.admin_note}` : ""}`,
        url: "/agent",
      }).catch((err) => console.error("Push error:", err));

      if (agentPhone) {
        await sendSMS({
          to: agentPhone,
          message: `OneGig Payout: Your GHS ${amt} withdrawal was reversed back into your wallet.${updated.admin_note ? ` Note: ${updated.admin_note}` : ""}`,
        }).catch((err) => console.warn("Withdrawal reversed SMS error:", err));
      }
    }
  }

  return json({ ok: true, withdrawal: updated });
});
