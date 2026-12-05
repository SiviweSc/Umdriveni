// Umdriveni "yoco-webhook": Yoco calls this when a card payment succeeds or fails.
// Verified with the Standard Webhooks signature (secret stored by the "yoco" function's setup action).
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
const enc = new TextEncoder();

function b64ToBytes(s: string) { const bin = atob(s); return Uint8Array.from(bin, (c) => c.charCodeAt(0)); }
function bytesToB64(b: ArrayBuffer) { return btoa(String.fromCharCode(...new Uint8Array(b))); }
function sameText(a: string, b: string) { if (a.length !== b.length) return false; let d = 0; for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i); return d === 0; }

async function verify(req: Request, body: string) {
  const id = req.headers.get("webhook-id"), ts = req.headers.get("webhook-timestamp"), sig = req.headers.get("webhook-signature");
  if (!id || !ts || !sig) return false;
  if (Math.abs(Date.now() / 1000 - Number(ts)) > 300) return false; // replay protection: 5 minutes
  const { data } = await sb.from("payment_config").select("value").eq("name", "yoco_webhook_secret").maybeSingle();
  if (!data?.value?.startsWith("whsec_")) return false;
  const key = await crypto.subtle.importKey("raw", b64ToBytes(data.value.slice(6)), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const expected = bytesToB64(await crypto.subtle.sign("HMAC", key, enc.encode(`${id}.${ts}.${body}`)));
  return sig.split(" ").some((part) => { const [v, s] = part.split(","); return v === "v1" && !!s && sameText(s, expected); });
}

Deno.serve(async (req) => {
  if (req.method !== "POST") return new Response("POST only", { status: 405 });
  const body = await req.text();
  if (!(await verify(req, body))) return new Response("bad signature", { status: 401 });
  const ev = JSON.parse(body);
  const p = ev.payload || {}, md = p.metadata || {};
  const checkoutId = /^[\w-]{4,80}$/.test(md.checkoutId || "") ? md.checkoutId : null;
  const rideId = /^[0-9a-f-]{36}$/i.test(md.rideId || "") ? md.rideId : null;
  const match = (q: any) => checkoutId && rideId ? q.or(`yoco_checkout_id.eq.${checkoutId},id.eq.${rideId}`)
    : checkoutId ? q.eq("yoco_checkout_id", checkoutId) : rideId ? q.eq("id", rideId) : null;

  if (ev.type === "payment.succeeded") {
    const q = match(sb.from("rides").update({ pay_status: "paid", paid_at: new Date().toISOString(), paid_amount: p.amount != null ? p.amount / 100 : null }));
    if (q) await q.neq("pay_status", "paid");
  } else if (ev.type === "payment.failed") {
    const q = match(sb.from("rides").update({ pay_status: "unpaid" }));
    if (q) await q.eq("pay_status", "pending");
  }
  return new Response("ok");
});
