// Umdriveni "payfast": card payments through PayFast.
//   { action: "status" }                       anyone signed in → { connected, configured, sandbox, active, provider, card }
//   { action: "checkout", ride_id, onsite?, save? }  rider → { uuid, engine } for PayFast's in-app window (onsite),
//                                              or { url, fields } to POST to PayFast's page. save: keep the card (tokenization)
//   { action: "charge_saved", ride_id }        rider → charge their saved card now, no card details needed → { paid }
//   { action: "verify", ride_id }              rider/driver/office → the trip's payment state (PayFast confirms by ITN)
//   { action: "use", provider }                admin → choose the card gateway: "payfast", "yoco" or "off"
//   { action: "test" }                         admin → a R5 payment to check the whole loop
// Secrets: PAYFAST_MERCHANT_ID, PAYFAST_MERCHANT_KEY, PAYFAST_PASSPHRASE (required for saved cards), PAYFAST_MODE=sandbox to test.
// v6: the buyer email comes from Supabase Auth (profiles.email is masked for riders and drivers since v40).
// v7: saved cards (PayFast tokenization + ad hoc charges), card attempts logged in pay_attempts.
// v9: drinks orders: { action: "order_checkout", order_id } → PayFast page (m_payment_id "ord-<id>"), { action: "order_verify", order_id }.
// v8: the app pays on PayFast's own page (the in-app window hung on iPhones); saving is offered only while PayFast accepts it.
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";
import { apiHeaders, FIELD_ORDER, pfConfig, signCheckout } from "./pf.ts";

const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
const NOTIFY_URL = `${Deno.env.get("SUPABASE_URL")}/functions/v1/payfast-itn`;
const APP = "https://www.umdriveni.app";
const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const out = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { ...cors, "Content-Type": "application/json" } });
const log = (ride_id: string | null, user_id: string, step: string, detail?: string) =>
  sb.from("pay_attempts").insert({ ride_id, user_id, step, detail: detail ? String(detail).slice(0, 500) : null }).then(() => {}, () => {});

/** PayFast refused to save a card in the last 6 hours: tokenization isn't switched on in the PayFast account yet. */
async function saveRefused(): Promise<boolean> {
  const since = new Date(Date.now() - 6 * 3600e3).toISOString();
  const { data } = await sb.from("pay_attempts").select("step").in("step", ["checkout:save-refused", "checkout:save-ok"]).gte("at", since).order("at", { ascending: false }).limit(1);
  return data?.[0]?.step === "checkout:save-refused";
}
function appOrigin(req: Request) {
  const o = req.headers.get("origin") || "";
  return /^https:\/\/[a-z0-9-]+\.vercel\.app$/.test(o) || /^https:\/\/(www\.)?umdriveni\.app$/.test(o) || /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(o) ? o : APP;
}

async function provider(): Promise<string> {
  const { data } = await sb.from("payment_config").select("value").eq("name", "card_provider").maybeSingle();
  return data?.value || "off";
}

type Base = { mpid: string; amount: number; item: string; desc: string; returnUrl: string; cancelUrl: string; email?: string; first?: string; last?: string; rider?: string; save?: boolean };
async function buildCheckout(o: Base, onsite = false) {
  const c = pfConfig();
  const v: Record<string, string> = {
    // Onsite: no return/cancel URLs, so PayFast's window reports back to the app instead of redirecting
    merchant_id: c.id, merchant_key: c.key, return_url: onsite ? "" : o.returnUrl, cancel_url: onsite ? "" : o.cancelUrl, notify_url: NOTIFY_URL,
    name_first: (o.first || "").slice(0, 100), name_last: (o.last || "").slice(0, 100), email_address: (o.email || "").slice(0, 100),
    m_payment_id: o.mpid, amount: o.amount.toFixed(2), item_name: o.item.slice(0, 100), item_description: o.desc.slice(0, 255),
    custom_str1: o.rider || "", custom_str2: o.save ? "save" : "",
    // tokenization: PayFast charges this payment and returns a token in the ITN for later one-tap charges
    subscription_type: o.save ? "2" : "",
  };
  const fields = FIELD_ORDER.filter((k) => v[k] != null && String(v[k]).trim() !== "").map((k) => [k, String(v[k]).trim()] as [string, string]);
  fields.push(["signature", await signCheckout(fields, c.passphrase)]);
  return { url: c.processUrl, fields, sandbox: c.sandbox };
}

/** PayFast Onsite: swap the signed fields for a payment id that PayFast's engine.js opens in a window over the app. */
async function onsiteId(fields: [string, string][]): Promise<{ uuid: string | null; err?: string }> {
  const c = pfConfig();
  if (c.sandbox) return { uuid: null, err: "sandbox" };
  try {
    const r = await fetch(`https://${c.host}/onsite/process`, { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: new URLSearchParams(fields).toString() });
    const t = await r.text();
    try { const j = JSON.parse(t); if (r.ok && j?.uuid) return { uuid: String(j.uuid) }; } catch { /* not JSON */ }
    console.error("onsite/process", r.status, t.slice(0, 300));
    return { uuid: null, err: `onsite ${r.status}: ${t.slice(0, 200)}` };
  } catch (e) { console.error("onsite/process failed", e); return { uuid: null, err: `onsite failed: ${String(e).slice(0, 200)}` }; }
}
const ENGINE = "https://www.payfast.co.za/onsite/engine.js";
const dueOf = (ride: Record<string, unknown>) => Math.round((Number(ride.est_fare) - Number(ride.discount_amount || 0) - Number(ride.wallet_applied || 0)) * 100) / 100;

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return out({ error: "POST only" }, 405);
  const token = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
  const { data: u } = await sb.auth.getUser(token);
  if (!u?.user) return out({ error: "Please sign in again." }, 401);
  const uid = u.user.id;
  const b = await req.json().catch(() => ({}));
  const { data: me } = await sb.from("profiles").select("role,full_name,is_test").eq("id", uid).single();
  const isAdmin = me?.role === "admin", isOffice = isAdmin || me?.role === "ops";
  const c = pfConfig();
  const prov = await provider();

  if (b.action === "status") {
    const { data: t } = await sb.from("payment_config").select("value,updated_at").eq("name", "payfast_test").maybeSingle();
    const { data: card } = await sb.from("saved_cards").select("id,label,created_at").eq("user_id", uid).eq("provider", "payfast").order("created_at", { ascending: false }).limit(1).maybeSingle();
    // On the sandbox no real money moves, so only admins may pick Card there.
    // QA test accounts always get Card: their payments are simulated, no money moves
    const connected = !!me?.is_test || (prov === "payfast" && c.configured && (!c.sandbox || isAdmin));
    return out({ test: !!me?.is_test, provider: me?.is_test ? "payfast" : prov, active: prov === "payfast", connected, configured: c.configured, sandbox: c.sandbox,
      passphrase: !!c.passphrase, canSave: !!c.passphrase && !(await saveRefused()), card: card ? { id: card.id, label: card.label || "Saved card", added: card.created_at } : null,
      merchant: isAdmin ? c.id : undefined, lastTest: isAdmin ? t : undefined });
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

  // drinks orders from partner shops: card only, on PayFast's own page
  if (b.action === "order_checkout" || b.action === "order_verify") {
    const { data: o } = await sb.from("orders").select("*").eq("id", b.order_id).maybeSingle();
    if (!o) return out({ error: "Order not found." }, 404);
    if (o.rider_id !== uid && !isOffice) return out({ error: "Not your order." }, 403);
    if (b.action === "order_verify") return out({ pay_status: o.pay_status, status: o.status, paid_amount: o.paid_amount });
    if (o.pay_status === "paid") return out({ paid: true, already: true });
    if (o.status !== "awaiting_payment") return out({ error: "This order can't be paid now." }, 400);
    if (o.is_test) {
      await sb.rpc("record_order_payment", { p_order: o.id, p_amount: Number(o.total), p_pf: "TEST" });
      await log(null, uid, "order:test-paid", o.id);
      return out({ test_paid: true, paid: true, amount: Number(o.total) });
    }
    if (prov !== "payfast" || !c.configured || (c.sandbox && !isAdmin)) return out({ error: "Card payments are switched off right now. Please try again later." }, 503);
    const origin = appOrigin(req);
    const [first, ...rest] = String(me?.full_name || "").trim().split(/\s+/);
    const code = String(o.id).slice(0, 8).toUpperCase();
    await sb.from("orders").update({ pay_status: "pending" }).eq("id", o.id).neq("pay_status", "paid");
    await log(null, uid, "order:redirect", `${o.id} R${o.total}`);
    return out({ ...(await buildCheckout({
      mpid: `ord-${o.id}`, amount: Number(o.total), item: `Umdriveni drinks order ${code}`,
      desc: `${(o.items as { qty: number; name: string }[]).map((i) => `${i.qty}x ${i.name}`).join(", ")} + delivery`.slice(0, 255),
      returnUrl: `${origin}/?pay=success&order=${o.id}`, cancelUrl: `${origin}/?pay=cancelled&order=${o.id}`,
      email: u.user.email || "", first, last: rest.join(" "), rider: uid,
    })), amount: Number(o.total) });
  }

  const { data: ride } = await sb.from("rides").select("*").eq("id", b.ride_id).maybeSingle();
  if (!ride) return out({ error: "Trip not found." }, 404);
  const isRider = ride.rider_id === uid, isDriver = ride.driver_id === uid;

  if (b.action === "verify") {
    if (!isRider && !isDriver && !isOffice) return out({ error: "Not your trip." }, 403);
    return out({ pay_status: ride.pay_status, paid_at: ride.paid_at, paid_amount: ride.paid_amount });
  }

  if (b.action !== "checkout" && b.action !== "charge_saved") return out({ error: "Unknown action." }, 400);

  // shared checks for both ways of paying
  const due = dueOf(ride);
  const refuse = async (msg: string, code = 400) => { await log(ride.id, uid, `${b.action}:refused`, msg); return out({ error: msg }, code); };
  if (!isRider) return refuse("Only the person who booked can pay for this trip.", 403);
  if (ride.payment_method !== "card") return refuse("This trip is paid in cash.");
  if (!["accepted", "arrived"].includes(ride.status)) return refuse(ride.status === "requested" ? "You'll pay as soon as a driver accepts your ride." : "This trip can't be paid by card now.");
  if (ride.pay_status === "paid") return out({ paid: true, already: true, amount: ride.paid_amount });

  if (ride.is_test) {
    // QA test trip: pretend the card went through, so testers can run the whole flow without real money
    await sb.from("rides").update({ pay_status: "paid", paid_at: new Date().toISOString(), paid_amount: due, pay_provider: "test", pay_ref: "TEST" }).eq("id", ride.id);
    await log(ride.id, uid, `${b.action}:test-paid`);
    return out({ test_paid: true, paid: true, amount: due });
  }
  if (prov !== "payfast" || !c.configured || (c.sandbox && !isAdmin)) return refuse("Card payments are switched off right now. Please pay cash.", 503);
  if (!(due >= 5)) return refuse("The amount is too small for a card payment (R5 minimum). Pay the rest in cash.");

  if (b.action === "charge_saved") {
    const { data: card } = await sb.from("saved_cards").select("id,token").eq("user_id", uid).eq("provider", "payfast").order("created_at", { ascending: false }).limit(1).maybeSingle();
    if (!card) return refuse("No saved card. Pay with your card details instead.");
    // claim the payment so a double tap can't charge twice
    const { data: claimed } = await sb.from("rides").update({ pay_status: "pending", pay_provider: "payfast", pay_ref: "charging" })
      .eq("id", ride.id).neq("pay_status", "paid").or("pay_ref.is.null,pay_ref.neq.charging").select("id");
    if (!claimed?.length) return out({ paid: false, pending: true });
    const body = { amount: Math.round(due * 100), item_name: `Umdriveni trip ${String(ride.id).slice(0, 8).toUpperCase()}`, item_description: `${ride.pickup_address} to ${ride.dropoff_address}`.slice(0, 255), m_payment_id: ride.id };
    let ok = false, msg = "";
    try {
      const r = await fetch(`https://api.payfast.co.za/subscriptions/${encodeURIComponent(card.token)}/adhoc${c.sandbox ? "?testing=true" : ""}`, { method: "POST", headers: await apiHeaders(body), body: JSON.stringify(body) });
      const t = await r.text();
      let j: { code?: number; status?: string; data?: { response?: boolean | string; message?: string; pf_payment_id?: string | number } } = {};
      try { j = JSON.parse(t); } catch { /* not JSON */ }
      ok = r.ok && (j?.data?.response === true || j?.data?.response === "true" || (j?.status === "success" && j?.data?.response !== false));
      msg = j?.data?.message || t.slice(0, 200);
      await log(ride.id, uid, ok ? "charge_saved:ok" : "charge_saved:failed", `${r.status} ${msg}`);
      if (ok) {
        await sb.from("rides").update({ pay_status: "paid", paid_at: new Date().toISOString(), paid_amount: due, pay_provider: "payfast", pay_ref: j?.data?.pf_payment_id ? String(j.data.pf_payment_id) : "saved-card" }).eq("id", ride.id).neq("pay_status", "paid");
        await sb.from("saved_cards").update({ last_used_at: new Date().toISOString() }).eq("id", card.id);
        return out({ paid: true, amount: due });
      }
    } catch (e) { msg = String(e).slice(0, 200); await log(ride.id, uid, "charge_saved:error", msg); }
    await sb.from("rides").update({ pay_status: "unpaid", pay_ref: null }).eq("id", ride.id).neq("pay_status", "paid");
    // a card PayFast no longer accepts (expired, cancelled) is forgotten so the rider isn't stuck with it
    if (/not found|cancel|expired|invalid token|does not exist/i.test(msg)) await sb.from("saved_cards").delete().eq("id", card.id);
    return out({ error: "Your saved card was declined. Pay with your card details instead, or pay cash." }, 402);
  }

  // checkout: card details in PayFast's secure window
  const origin = appOrigin(req);
  const back = (r: string) => `${origin}/?pay=${r}&ride=${ride.id}`;
  const [first, ...rest] = String(me?.full_name || "").trim().split(/\s+/);
  const save = !!b.save && !!c.passphrase && !(await saveRefused());
  const base: Base = {
    mpid: ride.id, amount: due, item: `Umdriveni trip ${String(ride.id).slice(0, 8).toUpperCase()}`,
    desc: `${ride.pickup_address} to ${ride.dropoff_address}`, returnUrl: back("success"), cancelUrl: back("cancelled"),
    email: u.user.email || "", first, last: rest.join(" "), rider: uid, save,
  };
  await sb.from("rides").update({ pay_status: "pending", pay_provider: "payfast" }).eq("id", ride.id).neq("pay_status", "paid");
  if (b.onsite && !c.sandbox) {
    let r = await onsiteId((await buildCheckout(base, true)).fields);
    // saving cards needs tokenization switched on at PayFast: if it isn't, still take the payment
    if (!r.uuid && save) { await log(ride.id, uid, "checkout:save-refused", r.err); base.save = false; r = await onsiteId((await buildCheckout(base, true)).fields); }
    if (r.uuid) { await log(ride.id, uid, "checkout:onsite", base.save ? "saving card" : undefined); return out({ onsite: true, uuid: r.uuid, engine: ENGINE, amount: due, saving: base.save, fallback: await buildCheckout(base) }); }
    await log(ride.id, uid, "checkout:onsite-failed", r.err);
  }
  // PayFast's own page: check first that PayFast accepts saving cards, or its page would show an error
  if (base.save && !c.sandbox) {
    const probe = await onsiteId((await buildCheckout(base, true)).fields);
    if (!probe.uuid) { await log(ride.id, uid, "checkout:save-refused", probe.err); base.save = false; }
    else await log(ride.id, uid, "checkout:save-ok");
  }
  await log(ride.id, uid, "checkout:redirect", base.save ? "saving card" : undefined);
  return out({ ...(await buildCheckout(base)), amount: due, saving: base.save });
});
