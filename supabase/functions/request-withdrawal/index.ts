import { createClient } from "https://esm.sh/@supabase/supabase-js@2.45.0";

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
    return json({ ok: false, error: "Invalid JSON payload" }, 200);
  }

  const amount = Number(body?.amount);
  const momo_number = String(body?.momo_number ?? "").trim();
  const momo_name = String(body?.momo_name ?? "").trim();
  const momo_network = String(body?.momo_network ?? "").trim();
  if (!Number.isFinite(amount) || amount <= 0 || !momo_number || !momo_name || !momo_network) {
    return json({ ok: false, error: "Please fill in all fields (amount, network, number, and account name)" }, 200);
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  const anonKey = Deno.env.get("SUPABASE_PUBLISHABLE_KEY") ?? Deno.env.get("SUPABASE_ANON_KEY")!;

  const userClient = createClient(supabaseUrl, anonKey, {
    global: { headers: { Authorization: authHeader } },
  });
  const { data: ud } = await userClient.auth.getUser();
  if (!ud.user) return json({ ok: false, error: "Session expired. Please log in again." }, 200);

  const admin = createClient(supabaseUrl, serviceKey);

  // Concurrency-safe atomic withdrawal creation + linked ledger lock (related_withdrawal_id)
  const { data: withdrawal, error: rpcErr } = await admin.rpc("create_withdrawal_request", {
    p_user_id: ud.user.id,
    p_amount: amount,
    p_momo_number: momo_number,
    p_momo_name: momo_name,
    p_momo_network: momo_network,
  });

  if (rpcErr) {
    return json({ ok: false, error: rpcErr.message || "Could not create withdrawal request." }, 200);
  }

  return json({ ok: true, withdrawal });
});
