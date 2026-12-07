// Umdriveni "payfast": card payments through PayFast (custom integration, redirect to PayFast's page).
//   { action: "status" }             anyone signed in → { connected, configured, sandbox, active, provider }
//   { action: "checkout", ride_id, onsite? }  rider → { uuid, engine } for PayFast's in-app payment window (onsite),
//                                    or { url, fields } to POST to PayFast's page (sandbox, or if onsite isn't available)
//   { action: "verify",   ride_id }  rider/driver/admin → the trip's payment state (PayFast confirms by ITN)
//   { action: "use", provider }      admin → choose the card gateway: "payfast", "yoco" or "off"
//   { action: "test" }               admin → a R5 sandbox payment to check the whole loop
// Secrets (Supabase → Edge Functions → Secrets): PAYFAST_MERCHANT_ID, PAYFAST_MERCHANT_KEY, PAYFAST_PASSPHRASE,
// and PAYFAST_MODE=sandbox while testing with a sandbox.payfast.co.za account (only admins can pay on the sandbox).
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";
import { FIELD_ORDER, pfConfig, signCheckout } from "./pf.ts";

const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
const NOTIFY_URL = `${Deno.env.get("SUPABASE_URL")}/functions/v1/payfast-itn`;
const APP = "https://www.umdriveni.app";
const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const out = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { ...cors, "Content-Type": "application/json" } });

function appOrigin(req: Request) {
  const o = req.headers.get("origin") || "";
  return /^https:\/\/[a-z0-9-]+\.vercel\.app$/.test(o) || /^https:\/\/(www\.)?umdriveni\.app$/.test(o) || /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(o) ? o : APP;
}

async function provider(): Promise<string> {
  const { data } = await sb.from("payment_config").select("value").eq("name", "card_provider").maybeSingle();
  return data?.value || "off";
}

async function buildCheckout(o: { mpid: string; amount: number; item: string; desc: string; returnUrl: string; cancelUrl: string; email?: string; first?: string; last?: string; rider?: string }, onsite = false) {
  const c = pfConfig();
  const v: Record<string, string> = {
    // Onsite: no return/cancel URLs, so PayFast's window reports back to the app instead of redirecting
    merchant_id: c.id, merchant_key: c.key, return_url: onsite ? "" : o.returnUrl, cancel_url: onsite ? "" : o.cancelUrl, notify_url: NOTIFY_URL,
    name_first: (o.first || "").slice(0, 100), name_last: (o.last || "").slice(0, 100), email_address: (o.email || "").slice(0, 100),
    m_payment_id: o.mpid, amount: o.amount.toFixed(2), item_name: o.item.slice(0, 100), item_description: o.desc.slice(0, 255),
    custom_str1: o.rider || "",
  };
  const fields = FIELD_ORDER.filter((k) => v[k] != null && String(v[k]).trim() !== "").map((k) => [k, String(v[k]).trim()] as [string, string]);
  fields.push(["signature", await signCheckout(fields, c.passphrase)]);
  return { url: c.processUrl, fields, sandbox: c.sandbox };
}

/** PayFast Onsite: swap the signed fields for a payment id that PayFast's engine.js opens in a window over the app. */
async function onsiteId(fields: [string, string][]): Promise<string | null> {
  const c = pfConfig();
  if (c.sandbox) return null; // PayFast doesn't offer onsite payments on the sandbox
  try {
    const r = await fetch(`https://${c.host}/onsite/process`, { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: new URLSearchParams(fields).toString() });
    const t = await r.text();
    const j = JSON.parse(t);
    if (r.ok && j?.uuid) return String(j.uuid);
    console.error("onsite/process", r.status, t.slice(0, 300));
  } catch (e) { console.error("onsite/process failed", e); }
  return null;
}
const ENGINE = "https://www.payfast.co.za/onsite/engine.js";

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return out({ error: "POST only" }, 405);
  const token = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
  const { data: u } = await sb.auth.getUser(token);
  if (!u?.user) return out({ error: "Please sign in again." }, 401);
  const uid = u.user.id;
  const b = await req.json().catch(() => ({}));
  const { data: me } = await sb.from("profiles").select("role,full_name,email,is_test").eq("id", uid).single();
  const isAdmin = me?.role === "admin";
  const c = pfConfig();
  const prov = await provider();

  if (b.action === "status") {
    const { data: t } = await sb.from("payment_config").select("value,updated_at").eq("name", "payfast_test").maybeSingle();
    // On the sandbox no real money moves, so only admins may pick Card there.
    // QA test accounts always get Card: their payments are simulated, no money moves
    const connected = !!me?.is_test || (prov === "payfast" && c.configured && (!c.sandbox || isAdmin));
    return out({ test: !!me?.is_test, provider: me?.is_test ? "payfast" : prov, active: prov === "payfast", connected, configured: c.configured, sandbox: c.sandbox, passphrase: !!c.passphrase, merchant: isAdmin ? c.id : undefined, lastTest: isAdmin ? t : undefined });
  }

  if (b.action === "use") {
    if (!isAdmin) return out({ error: "Admins only." }, 403);
    const p = ["payfast", "yoco", "off"].includes(b.provider) ? b.provider : "off";
    if (p === "payfast" && !c.configured) return out({ error: "Add PAYFAST_MERCHANT_ID and PAYFAST_MERCHANT_KEY (and PAYFAST_PASSPHRASE) in Supabase secrets first." }, 400);
    const { error } = await sb.from("payment_config").upsert({ name: "card_provider", value: p, updated_at: new Date().toISOString() });
    return error ? out({ error: error.message }, 500) : out({ ok: true, provider: p });
  }

  if (b.action === "test") {
    if (!isAdmin) return out({ error: "Admins only." }, 403);
    if (!c.configured) return out({ error: "Add your PayFast merchant details in Supabase secrets first." }, 400);
    const origin = appOrigin(req);
    return out(await buildCheckout({
      mpid: `test-${crypto.randomUUID()}`, amount: 5, item: "Umdriveni test payment", desc: c.sandbox ? "Sandbox test: no real money moves" : "R5 live test payment",
      returnUrl: `${origin}/?pay=test-success`, cancelUrl: `${origin}/?pay=test-cancelled`, email: "", rider: uid,
    }));
  }

  const { data: ride } = await sb.from("rides").select("*").eq("id", b.ride_id).maybeSingle();
  if (!ride) return out({ error: "Trip not found." }, 404);
  const isRider = ride.rider_id === uid, isDriver = ride.driver_id === uid;

  if (b.action === "verify") {
    if (!isRider && !isDriver && !isAdmin) return out({ error: "Not your trip." }, 403);
    return out({ pay_status: ride.pay_status, paid_at: ride.paid_at, paid_amount: ride.paid_amount });
  }

  if (b.action === "checkout") {
    const due = Math.round((Number(ride.est_fare) - Number(ride.discount_amount || 0) - Number(ride.wallet_applied || 0)) * 100) / 100;
    if (ride.is_test) {
      // QA test trip: pretend the card went through, so testers can run the whole flow without real money
      if (!isRider) return out({ error: "Only the person who booked can pay for this trip." }, 403);
      if (ride.payment_method !== "card") return out({ error: "This trip is paid in cash." }, 400);
      if (!["accepted", "arrived"].includes(ride.status)) return out({ error: "You can pay once a driver has accepted your ride, before the trip starts." }, 400);
      await sb.from("rides").update({ pay_status: "paid", paid_at: new Date().toISOString(), paid_amount: due, pay_provider: "test", pay_ref: "TEST" }).eq("id", ride.id);
      return out({ test_paid: true, amount: due });
    }
    if (prov !== "payfast" || !c.configured) return out({ error: "Card payments aren't switched on yet. Pay cash for now." }, 503);
    if (c.sandbox && !isAdmin) return out({ error: "Card payments aren't switched on yet. Pay cash for now." }, 503);
    if (!isRider) return out({ error: "Only the person who booked can pay for this trip." }, 403);
    if (ride.payment_method !== "card") return out({ error: "This trip is paid in cash." }, 400);
    if (!["accepted", "arrived"].includes(ride.status)) return out({ error: "You can pay once a driver has accepted your ride, before the trip starts." }, 400);
    if (ride.pay_status === "paid") return out({ error: "This trip is already paid." }, 400);
    const amount = due;
    if (!(amount >= 5)) return out({ error: "The amount is too small for a card payment (R5 minimum). Pay the rest in cash." }, 400);
    const origin = appOrigin(req);
    const back = (r: string) => `${origin}/?pay=${r}&ride=${ride.id}`;
    const [first, ...rest] = String(me?.full_name || "").trim().split(/\s+/);
    const base = {
      mpid: ride.id, amount, item: `Umdriveni trip ${String(ride.id).slice(0, 8).toUpperCase()}`,
      desc: `${ride.pickup_address} to ${ride.dropoff_address}`, returnUrl: back("success"), cancelUrl: back("cancelled"),
      email: me?.email || "", first, last: rest.join(" "), rider: uid,
    };
    await sb.from("rides").update({ pay_status: "pending", pay_provider: "payfast" }).eq("id", ride.id);
    if (b.onsite && !c.sandbox) {
      const uuid = await onsiteId((await buildCheckout(base, true)).fields);
      if (uuid) return out({ onsite: true, uuid, engine: ENGINE, amount });
    }
    return out(await buildCheckout(base));
  }
  return out({ error: "Unknown action." }, 400);
});
