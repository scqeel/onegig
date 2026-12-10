import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";
import { sendSMS } from "../_shared/sms.ts";
import { sendWebPushNotification } from "../_shared/push.ts";
import { deliverData, normalizePhone } from "../_shared/deliver.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });

const SITE_URL = "https://onegig.shop";

async function getCaller(req: Request, supabaseUrl: string, anonKey: string) {
  const authHeader = req.headers.get("Authorization");
  if (!authHeader) return null;
  try {
    const userClient = createClient(supabaseUrl, anonKey, {
      global: { headers: { Authorization: authHeader } },
    });
    const { data } = await userClient.auth.getUser();
    return data?.user ?? null;
  } catch {
    return null;
  }
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  const anonKey = Deno.env.get("SUPABASE_PUBLISHABLE_KEY") ?? Deno.env.get("SUPABASE_ANON_KEY")!;
  const admin = createClient(supabaseUrl, serviceKey);

  let payload: any = {};
  try {
    payload = await req.json();
  } catch {
    return json({ error: "Invalid JSON payload" }, 400);
  }

  const action = String(payload.action || "");
  const caller = await getCaller(req, supabaseUrl, anonKey);

  // ── 1. TOURNAMENT LAUNCHED NOTIFICATION (Admin Only) ──
  if (action === "tournament_launched") {
    if (!caller) return json({ error: "Unauthorized" }, 401);
    const { data: isAdmin } = await admin.rpc("has_role", { _user_id: caller.id, _role: "admin" });
    if (!isAdmin) return json({ error: "Admin access required" }, 403);

    const { tournament_id, send_push = true, send_sms = false, audience = "spar_players", test_phone } = payload;
    if (!tournament_id) return json({ error: "tournament_id is required" }, 400);

    const { data: t, error: tErr } = await admin
      .from("spar_tournaments")
      .select("*")
      .eq("id", tournament_id)
      .single();
    if (tErr || !t) return json({ error: "Tournament not found" }, 404);

    const title = `🏆 New Spar Tournament: ${t.title}`;
    const prizeText = t.prize_label || (t.prize_type === "money" ? `GH₵${Number(t.prize_amount || 0).toFixed(2)}` : "Data Bundle");
    const message = `${t.title} is open! Win ${prizeText} (${t.max_players} spots). Join now at ${SITE_URL}/play?tab=tournaments`;

    // Always create global in-app notification
    await admin.from("app_notifications").insert({
      title,
      message,
      type: "system",
      sound_name: "success",
      is_global: true,
    });

    let pushSent = 0;
    if (send_push) {
      const { data: subs } = await admin.from("push_subscriptions").select("user_id");
      const uniqueUserIds = Array.from(new Set((subs ?? []).map((s: any) => s.user_id).filter(Boolean)));
      for (const uid of uniqueUserIds) {
        try {
          await sendWebPushNotification(admin, uid as string, {
            title,
            message: `Win ${prizeText}! Tap to register before spots fill up.`,
            url: "/play?tab=tournaments",
          });
          pushSent++;
        } catch (err) {
          console.warn("Tournament push error:", err);
        }
      }
    }

    let smsSent = 0;
    let smsFailed = 0;
    const smsErrors: string[] = [];

    if (send_sms) {
      const phones = new Set<string>();
      if (audience === "test" && test_phone) {
        phones.add(String(test_phone));
      } else if (audience === "spar_players") {
        const { data: sparPlayers } = await admin.from("spar_players").select("user_id").not("user_id", "is", null);
        const uids = Array.from(new Set((sparPlayers ?? []).map((p: any) => p.user_id).filter(Boolean)));
        if (uids.length > 0) {
          const { data: profs } = await admin.from("profiles").select("phone").in("id", uids).not("phone", "is", null);
          (profs ?? []).forEach((p: any) => p.phone && phones.add(String(p.phone)));
        }
        const { data: entries } = await admin.from("spar_tournament_entries").select("phone").not("phone", "is", null);
        (entries ?? []).forEach((e: any) => e.phone && phones.add(String(e.phone)));
      } else {
        const { data: profs } = await admin.from("profiles").select("phone").not("phone", "is", null).limit(500);
        (profs ?? []).forEach((p: any) => p.phone && phones.add(String(p.phone)));
      }

      for (const phone of phones) {
        try {
          await sendSMS({ to: phone, message });
          smsSent++;
        } catch (err: any) {
          smsFailed++;
          smsErrors.push(`${phone}: ${err?.message || "SMS failed"}`);
        }
      }
    }

    return json({ ok: true, pushSent, smsSent, smsFailed, smsErrors: smsErrors.slice(0, 5) });
  }

  // ── 2. GAME CHALLENGE OR NEW-USER INVITE NOTIFICATION ──
  if (action === "send_invite") {
    const {
      inviter_key,
      inviter_name = "A friend",
      invitee_key,
      invitee_phone,
      room_code,
      invite_type = "game_challenge",
      send_sms = false,
    } = payload;

    const cleanName = String(inviter_name || "A friend").trim().slice(0, 24);
    const cleanCode = room_code ? String(room_code).trim().toUpperCase() : "";
    const joinUrl = cleanCode
      ? `${SITE_URL}/play?room=${encodeURIComponent(cleanCode)}`
      : `${SITE_URL}/play?invite=${encodeURIComponent(String(inviter_key || ""))}`;

    const notifTitle =
      invite_type === "new_user_invite"
        ? `🃏 ${cleanName} invited you to Play Spar!`
        : `🃏 ${cleanName} challenged you to Spar!`;
    const notifBody = cleanCode
      ? `${cleanName} opened Room ${cleanCode} and is waiting at the table. Tap to play now!`
      : `${cleanName} invited you to play Ghana's classic Spar card game on OneGig!`;

    let pushSent = false;
    let smsSent = false;
    let smsError: string | null = null;
    let targetPhone = invitee_phone ? String(invitee_phone).trim() : "";

    // If invitee is a signed-in OneGig user (`user:<uuid>`), send in-app + Web Push
    if (typeof invitee_key === "string" && invitee_key.startsWith("user:")) {
      const targetUserId = invitee_key.slice(5);
      if (targetUserId) {
        await admin.from("app_notifications").insert({
          title: notifTitle,
          message: notifBody,
          type: "info",
          sound_name: "default",
          is_global: false,
          target_user_id: targetUserId,
        });

        try {
          await sendWebPushNotification(admin, targetUserId, {
            title: notifTitle,
            message: notifBody,
            url: cleanCode ? `/play?room=${encodeURIComponent(cleanCode)}` : "/play?tab=friends",
          });
          pushSent = true;
        } catch (err) {
          console.warn("Invite push error:", err);
        }

        if (!targetPhone) {
          const { data: prof } = await admin.from("profiles").select("phone").eq("id", targetUserId).maybeSingle();
          if (prof?.phone) targetPhone = String(prof.phone);
        }
      }
    }

    // SMS invite (requires authenticated caller + 5 SMS/hour anti-spam rate limit)
    if (send_sms && targetPhone) {
      if (!caller) {
        smsError = "Sign in to send SMS invitations (or use WhatsApp / Copy Link for free).";
      } else {
        const oneHourAgo = new Date(Date.now() - 60 * 60 * 1000).toISOString();
        const { count } = await admin
          .from("spar_invitations")
          .select("*", { count: "exact", head: true })
          .eq("inviter_key", `user:${caller.id}`)
          .not("invitee_phone", "is", null)
          .gt("created_at", oneHourAgo);

        if ((count ?? 0) > 6) {
          smsError = "SMS invite hourly limit reached (5/hour). Use WhatsApp or Copy Link.";
        } else {
          const smsMsg = cleanCode
            ? `${cleanName} challenged you to Spar on OneGig! Join Room ${cleanCode}: ${joinUrl}`
            : `${cleanName} invited you to play Spar on OneGig! Join & win data/cash prizes: ${joinUrl}`;
          try {
            await sendSMS({ to: targetPhone, message: smsMsg });
            smsSent = true;
          } catch (err: any) {
            smsError = err?.message || "SMS delivery failed";
          }
        }
      }
    }

    return json({ ok: true, pushSent, smsSent, smsError });
  }

  // ── 3. AWARD TOURNAMENT PRIZE (Admin Only: Money Wallet Credit OR Data Bundle Delivery) ──
  if (action === "award_tournament_prize") {
    if (!caller) return json({ error: "Unauthorized" }, 401);
    const { data: isAdmin } = await admin.rpc("has_role", { _user_id: caller.id, _role: "admin" });
    if (!isAdmin) return json({ error: "Admin access required" }, 403);

    const { tournament_id, winner_key, winner_name, winner_phone } = payload;
    if (!tournament_id || !winner_key) {
      return json({ error: "tournament_id and winner_key are required" }, 400);
    }

    const { data: t, error: tErr } = await admin
      .from("spar_tournaments")
      .select("*")
      .eq("id", tournament_id)
      .single();
    if (tErr || !t) return json({ error: "Tournament not found" }, 404);
    if (t.prize_awarded_at) return json({ error: "Prize has already been awarded for this tournament" }, 400);

    // Resolve winner entry & user_id / phone
    const { data: entry } = await admin
      .from("spar_tournament_entries")
      .select("*")
      .eq("tournament_id", tournament_id)
      .eq("player_key", winner_key)
      .maybeSingle();

    const winnerUserId: string | null =
      entry?.user_id ||
      (typeof winner_key === "string" && winner_key.startsWith("user:") ? winner_key.slice(5) : null);

    let resolvedPhone = String(winner_phone || entry?.phone || "").trim();
    if (!resolvedPhone && winnerUserId) {
      const { data: prof } = await admin.from("profiles").select("phone").eq("id", winnerUserId).maybeSingle();
      if (prof?.phone) resolvedPhone = String(prof.phone);
    }
    const resolvedName = String(winner_name || entry?.display_name || "Champion").trim();

    let awardNote = "";

    if (t.prize_type === "money") {
      const amount = Number(t.prize_amount || 0);
      if (amount <= 0) return json({ error: "Tournament prize_amount must be greater than 0" }, 400);

      if (winnerUserId) {
        const { data: prof } = await admin
          .from("profiles")
          .select("wallet_balance")
          .eq("id", winnerUserId)
          .maybeSingle();
        if (prof) {
          const newBal = Number(prof.wallet_balance || 0) + amount;
          await admin.from("profiles").update({ wallet_balance: newBal }).eq("id", winnerUserId);
          await admin.from("wallet_transactions").insert({
            user_id: winnerUserId,
            type: "credit",
            amount,
            description: `Spar Tournament Prize: ${t.title}`,
            balance_after: newBal,
          });
          awardNote = `Credited GH₵${amount.toFixed(2)} to winner's OneGig wallet.`;
        } else {
          awardNote = `Marked GH₵${amount.toFixed(2)} prize awarded (manual payout to ${resolvedPhone || resolvedName}).`;
        }
      } else {
        awardNote = `Marked GH₵${amount.toFixed(2)} prize awarded (guest winner — manual MoMo payout to ${resolvedPhone || resolvedName}).`;
      }
    } else if (t.prize_type === "data_bundle") {
      if (!t.prize_bundle_id) return json({ error: "No data bundle configured on this tournament" }, 400);
      if (!resolvedPhone || normalizePhone(resolvedPhone).length < 9) {
        return json({ error: "Winner phone number is required to deliver the data bundle prize" }, 400);
      }

      const { data: bundle, error: bErr } = await admin
        .from("bundles")
        .select("id, size_label, size_mb, network_id, network:networks(id, code, name)")
        .eq("id", t.prize_bundle_id)
        .single();
      if (bErr || !bundle) return json({ error: "Configured prize bundle not found" }, 404);

      const netObj = Array.isArray((bundle as any).network) ? (bundle as any).network[0] : (bundle as any).network;
      const cleanRecipient = normalizePhone(resolvedPhone);
      const ref = `SPAR-${String(t.id).slice(0, 6).toUpperCase()}-${Date.now().toString(36).toUpperCase()}`;

      const { data: createdOrder } = await admin
        .from("orders")
        .insert({
          reference: ref,
          payment_reference: ref,
          customer_user_id: winnerUserId,
          network_id: bundle.network_id,
          bundle_id: bundle.id,
          recipient_phone: cleanRecipient,
          sell_price: 0,
          base_price: 0,
          status: "processing",
          source: "spar_tournament",
          notes: `Spar Tournament Prize: ${t.title}`,
        })
        .select("id")
        .single();

      const delivery = await deliverData(admin, {
        recipient: cleanRecipient,
        network_code: netObj?.code || "MTN",
        size_label: bundle.size_label,
        size_mb: bundle.size_mb,
        reference: ref,
      });

      if (createdOrder?.id) {
        await admin
          .from("orders")
          .update({
            status: delivery.ok ? delivery.status || "processing" : "failed",
            provider_reference: delivery.provider_ref || null,
            notes: `Spar Tournament Prize: ${t.title}${delivery.message ? ` | ${delivery.message}` : ""}`,
          })
          .eq("id", createdOrder.id);
      }

      if (!delivery.ok) {
        return json({ error: `Bundle delivery failed: ${delivery.message}` }, 502);
      }

      awardNote = `Delivered ${bundle.size_label} to ${cleanRecipient} (Ref: ${ref}).`;
    }

    const { data: updatedTournament } = await admin
      .from("spar_tournaments")
      .update({
        status: "completed",
        winner_key,
        winner_name: resolvedName,
        winner_phone: resolvedPhone || null,
        prize_awarded_at: new Date().toISOString(),
        prize_award_note: awardNote,
        updated_at: new Date().toISOString(),
      })
      .eq("id", tournament_id)
      .select("*")
      .single();

    // Notify champion via In-App, Web Push & SMS
    const winTitle = `🏆 Congrats ${resolvedName}! You won ${t.title}`;
    const winMsg = `Your prize (${t.prize_label}) has been awarded! ${awardNote}`;

    if (winnerUserId) {
      await admin.from("app_notifications").insert({
        title: winTitle,
        message: winMsg,
        type: "success",
        sound_name: "paystack",
        is_global: false,
        target_user_id: winnerUserId,
      });
      await sendWebPushNotification(admin, winnerUserId, {
        title: winTitle,
        message: winMsg,
        url: "/play?tab=tournaments",
      });
    }
    if (resolvedPhone) {
      try {
        await sendSMS({ to: resolvedPhone, message: `${winTitle}! ${winMsg}` });
      } catch (err) {
        console.warn("Winner SMS error:", err);
      }
    }

    return json({ ok: true, tournament: updatedTournament, awardNote });
  }

  return json({ error: `Unknown action: ${action}` }, 400);
});
