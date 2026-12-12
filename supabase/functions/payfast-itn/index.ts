// Umdriveni "payfast-itn": PayFast's Instant Transaction Notification (notify_url). Public (PayFast calls it),
// so every notification is checked before a trip is marked paid:
//   1. the signature matches (with the passphrase)   2. PayFast's own server confirms it (query/validate → VALID)
//   3. the merchant is ours and the amount is the trip's amount   4. the payment is COMPLETE
// It also records the sender's IP against PayFast's servers in the log. Everything is logged in payfast_itn.
// v7: saves the card token when the rider asked to keep their card (custom_str2 = "save").
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";
import { md5, pfConfig, phpEncode } from "./pf.ts";

const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
const ok = () => new Response("OK", { status: 200 });
const PF_HOSTS = ["www.payfast.co.za", "sandbox.payfast.co.za", "w1w.payfast.co.za", "w2w.payfast.co.za"];

async function payfastIps(): Promise<Set<string> | null> {
  try {
    const all = await Promise.all(PF_HOSTS.map((h) => Deno.resolveDns(h, "A").catch(() => [] as string[])));
    const s = new Set(all.flat());
    return s.size ? s : null;
  } catch { return null; }
}

Deno.serve(async (req) => {
  if (req.method !== "POST") return new Response("POST only", { status: 405 });
  const raw = await req.text();
  const pairs = [...new URLSearchParams(raw)];
  const d = Object.fromEntries(pairs);
  const c = pfConfig();
  const log = { m_payment_id: d.m_payment_id ?? null, pf_payment_id: d.pf_payment_id ?? null, payment_status: d.payment_status ?? null,
    amount_gross: d.amount_gross ? Number(d.amount_gross) : null, sandbox: c.sandbox, payload: d };
  const fail = async (problem: string) => { await sb.from("payfast_itn").insert({ ...log, valid: false, problem }); return ok(); };
  if (!c.configured) return fail("PayFast merchant details are not set");

  // 1. signature: every posted field in the order received, except the signature, then the passphrase
  const paramString = pairs.filter(([k]) => k !== "signature").map(([k, v]) => `${k}=${phpEncode(v)}`).join("&");
  const expected = await md5(c.passphrase ? `${paramString}&passphrase=${phpEncode(c.passphrase)}` : paramString);
  if (!d.signature || expected !== d.signature) return fail("signature mismatch");

  // 2. confirm with PayFast's server
  try {
    const v = await fetch(c.validateUrl, { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: paramString });
    const t = (await v.text()).trim();
    if (t !== "VALID") return fail(`PayFast validate said: ${t.slice(0, 60)}`);
  } catch (e) { return fail(`could not reach PayFast to validate: ${String(e).slice(0, 80)}`); }

  // 3. our merchant, our amount
  if (d.merchant_id && d.merchant_id !== c.id) return fail("different merchant");
  const ipList = await payfastIps();
  const from = (req.headers.get("x-forwarded-for") || "").split(",")[0]!.trim();
  const ipNote = ipList && from && !ipList.has(from) ? `sender ${from} not a PayFast address (accepted: signature and PayFast validation passed)` : null;

  // admin test payment from Rates & settings
  if (String(d.m_payment_id || "").startsWith("test-")) {
    if (d.payment_status === "COMPLETE") {
      await sb.from("payment_config").upsert({ name: "payfast_test", value: `ok ${d.pf_payment_id} R${d.amount_gross}`, updated_at: new Date().toISOString() });
    }
    await sb.from("payfast_itn").insert({ ...log, valid: true, problem: ipNote });
    return ok();
  }

  const { data: ride } = await sb.from("rides").select("id,rider_id,est_fare,discount_amount,wallet_applied,pay_status,payment_method").eq("id", d.m_payment_id).maybeSingle();
  if (!ride) return fail("trip not found");
  const due = Math.round((Number(ride.est_fare) - Number(ride.discount_amount || 0) - Number(ride.wallet_applied || 0)) * 100) / 100;
  if (Math.abs(Number(d.amount_gross) - due) > 0.01) return fail(`amount ${d.amount_gross} is not the R${due.toFixed(2)} due`);

  // the rider ticked "save my card": keep PayFast's token (never the card number) for one-tap payments
  if (d.payment_status === "COMPLETE" && d.token && d.custom_str2 === "save" && d.custom_str1 && d.custom_str1 === ride.rider_id) {
    const added = new Date().toLocaleDateString("en-ZA", { day: "numeric", month: "short", year: "numeric", timeZone: "Africa/Johannesburg" });
    await sb.from("saved_cards").upsert({ user_id: d.custom_str1, provider: "payfast", token: d.token, label: `Card saved ${added}` }, { onConflict: "user_id,token", ignoreDuplicates: true });
  }

  // 4. only a completed payment marks the trip paid
  if (d.payment_status === "COMPLETE") {
    await sb.from("rides").update({ pay_status: "paid", paid_at: new Date().toISOString(), paid_amount: Number(d.amount_gross), pay_provider: "payfast", pay_ref: d.pf_payment_id || null })
      .eq("id", ride.id).neq("pay_status", "paid");
  } else if (d.payment_status === "CANCELLED" && ride.pay_status === "pending") {
    await sb.from("rides").update({ pay_status: "unpaid" }).eq("id", ride.id).eq("pay_status", "pending");
  }
  await sb.from("payfast_itn").insert({ ...log, valid: true, problem: ipNote });
  return ok();
});
