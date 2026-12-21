// Umdriveni "yoco": card payments through Yoco Checkout.
//   { action: "checkout", ride_id }  rider → returns { redirectUrl } for the ride's final fare
//   { action: "verify",   ride_id }  rider/driver → asks Yoco whether the checkout is paid (backup for the webhook)
//   { action: "setup" }              admin → registers the webhook with Yoco and stores its signing secret
//   { action: "status" }             anyone signed in → { keySet, connected }
// Needs the edge function secret YOCO_SECRET_KEY (set in the Supabase dashboard, never in the app).
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
const KEY = (Deno.env.get("YOCO_SECRET_KEY") || "").trim();
const API = "https://payments.yoco.com/api";
const WEBHOOK_URL = `${Deno.env.get("SUPABASE_URL")}/functions/v1/yoco-webhook`;
const APP = "https://www.umdriveni.app";
const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const out = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { ...cors, "Content-Type": "application/json" } });
const yoco = (path: string, init: RequestInit = {}) =>
  fetch(API + path, { ...init, headers: { Authorization: `Bearer ${KEY}`, "Content-Type": "application/json", ...(init.headers || {}) } });
const keyProblem = (status: number) => status === 401 || status === 403
  ? "Yoco did not accept the key. In the Yoco Business Portal open Sales → Payment Gateway and copy the live Secret key (it starts with sk_live_) into the YOCO_SECRET_KEY secret."
  : `Yoco returned an error (${status}). Try again in a minute.`;

function appOrigin(req: Request) {
  const o = req.headers.get("origin") || "";
  return /^https:\/\/[a-z0-9-]+\.vercel\.app$/.test(o) || /^https:\/\/(www\.)?umdriveni\.app$/.test(o) || /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(o) ? o : APP;
}

async function markPaid(rideId: string, amountCents?: number) {
  await sb.from("rides").update({ pay_status: "paid", paid_at: new Date().toISOString(), paid_amount: amountCents != null ? amountCents / 100 : null })
    .eq("id", rideId).neq("pay_status", "paid");
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return out({ error: "POST only" }, 405);
  const token = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
  const { data: u } = await sb.auth.getUser(token);
  if (!u?.user) return out({ error: "Please sign in again." }, 401);
  const uid = u.user.id;
  const b = await req.json().catch(() => ({}));
  const { data: me } = await sb.from("profiles").select("role").eq("id", uid).single();

  if (b.action === "status") {
    const { data } = await sb.from("payment_config").select("name").eq("name", "yoco_webhook_secret").maybeSingle();
    return out({ keySet: !!KEY, connected: !!KEY && !!data });
  }
  if (!KEY) return out({ error: "Card payments aren't switched on yet. Pay cash for now." }, 503);

  if (b.action === "setup") {
    if (me?.role !== "admin") return out({ error: "Admins only." }, 403);
    // one webhook for this app: remove an earlier registration of the same address, then register
    const list = await yoco("/webhooks");
    if (!list.ok) return out({ error: keyProblem(list.status) }, 400);
    const existing = await list.json().catch(() => ({}));
    const items = Array.isArray(existing) ? existing : (existing.subscriptions || existing.data || existing.webhooks || []);
    for (const w of items) if (w?.url === WEBHOOK_URL && w?.id) await yoco(`/webhooks/${w.id}`, { method: "DELETE" });
    const reg = await yoco("/webhooks", { method: "POST", body: JSON.stringify({ name: "umdriveni-payments", url: WEBHOOK_URL }) });
    const j = await reg.json().catch(() => ({}));
    if (!reg.ok || !j.secret) return out({ error: reg.ok ? "Yoco didn't return a webhook secret." : keyProblem(reg.status) }, 400);
    const { error } = await sb.from("payment_config").upsert({ name: "yoco_webhook_secret", value: j.secret, updated_at: new Date().toISOString() });
    if (error) return out({ error: error.message }, 500);
    return out({ ok: true, live: KEY.startsWith("sk_live") });
  }

  const { data: ride } = await sb.from("rides").select("*").eq("id", b.ride_id).maybeSingle();
  if (!ride) return out({ error: "Trip not found." }, 404);
  const isRider = ride.rider_id === uid, isDriver = ride.driver_id === uid;

  if (b.action === "verify") {
    if (!isRider && !isDriver && me?.role !== "admin") return out({ error: "Not your trip." }, 403);
    if (ride.pay_status !== "paid" && ride.yoco_checkout_id) {
      const r = await yoco(`/checkouts/${ride.yoco_checkout_id}`);
      const c = await r.json().catch(() => ({}));
      if (r.ok && (c.status === "completed" || c.paymentId)) await markPaid(ride.id, c.amount);
    }
    const { data: fresh } = await sb.from("rides").select("pay_status,paid_at,paid_amount").eq("id", ride.id).single();
    return out(fresh);
  }

  if (b.action === "checkout") {
    if (!isRider) return out({ error: "Only the person who booked can pay for this trip." }, 403);
    if (ride.payment_method !== "card") return out({ error: "This trip is paid in cash." }, 400);
    if (!["accepted", "arrived"].includes(ride.status)) return out({ error: "You can pay once a driver has accepted your ride, before the trip starts." }, 400);
    if (ride.pay_status === "paid") return out({ error: "This trip is already paid." }, 400);
    const amount = Math.round((Number(ride.est_fare) - Number(ride.discount_amount || 0) - Number(ride.wallet_applied || 0)) * 100);
    if (!(amount >= 200)) return out({ error: "Amount too small for card payment." }, 400);
    const origin = appOrigin(req);
    const back = (r: string) => `${origin}/?pay=${r}&ride=${ride.id}`;
    const res = await yoco("/checkouts", {
      method: "POST",
      headers: { "Idempotency-Key": crypto.randomUUID() },
      body: JSON.stringify({
        amount, currency: "ZAR",
        successUrl: back("success"), cancelUrl: back("cancelled"), failureUrl: back("failed"),
        metadata: { rideId: ride.id, rider: uid },
      }),
    });
    const c = await res.json().catch(() => ({}));
    if (!res.ok || !c.redirectUrl) return out({ error: res.ok ? "Yoco didn't return a payment page." : keyProblem(res.status) }, 400);
    await sb.from("rides").update({ yoco_checkout_id: c.id, pay_status: "pending" }).eq("id", ride.id);
    return out({ redirectUrl: c.redirectUrl });
  }
  return out({ error: "Unknown action." }, 400);
});
