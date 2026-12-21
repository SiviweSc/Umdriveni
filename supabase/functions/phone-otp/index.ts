// Umdriveni "phone-otp": confirms a rider's or driver's cellphone number with a 6-digit SMS code (SMSPortal).
// action "send"   { phone? } → texts a code to the number (the profile number when none is given)
// action "verify" { code }   → marks the number verified when the code matches
// Codes, limits and hashing live in the database (otp_start / otp_verify); this function only signs in the caller and sends the SMS.
// Secrets: SMSPORTAL_CLIENT_ID, SMSPORTAL_API_SECRET (SMSPortal → API Keys, REST).
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const out = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { ...cors, "Content-Type": "application/json" } });
const masked = (m: string) => `0${m.slice(2, 4)} *** ${m.slice(-4)}`;

async function sms(to: string, text: string): Promise<string | null> {
  const id = Deno.env.get("SMSPORTAL_CLIENT_ID"), secret = Deno.env.get("SMSPORTAL_API_SECRET");
  if (!id || !secret) return "Phone verification isn't switched on yet. Please try again later.";
  try {
    const r = await fetch("https://rest.smsportal.com/v3/BulkMessages", {
      method: "POST",
      headers: { Authorization: `Basic ${btoa(`${id}:${secret}`)}`, "Content-Type": "application/json" },
      body: JSON.stringify({ messages: [{ destination: to, content: text }], sendOptions: { allowContentTrimming: true } }),
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) { console.error("smsportal", r.status, JSON.stringify(j)); return "We couldn't send the SMS right now. Please try again in a minute."; }
    const faults = j?.sendResponse?.errorReport?.faults ?? [];
    if (faults.length || (j?.sendResponse?.messages ?? 1) < 1) { console.error("smsportal faults", JSON.stringify(faults)); return "That number couldn't receive an SMS. Check it and try again."; }
    return null;
  } catch (e) {
    console.error("smsportal", String(e));
    return "We couldn't send the SMS right now. Please try again in a minute.";
  }
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return out({ error: "POST only" }, 405);
  const token = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
  const { data: u, error: ue } = await sb.auth.getUser(token);
  if (ue || !u?.user) return out({ error: "Please sign in again." }, 401);
  const uid = u.user.id;
  const b = await req.json().catch(() => ({}));

  if (b.action === "send") {
    let phone = typeof b.phone === "string" ? b.phone : "";
    if (!phone) { const { data: p } = await sb.from("profiles").select("phone").eq("id", uid).single(); phone = p?.phone ?? ""; }
    const { data, error } = await sb.rpc("otp_start", { p_uid: uid, p_phone: phone });
    if (error) return out({ error: error.message }, 500);
    if (data?.error) return out({ error: data.error, wait: data.wait ?? null });
    if (!data.is_test) {
      const fail = await sms(data.msisdn, `Your Umdriveni code is ${data.code}. It expires in 10 minutes. Never share this code with anyone, not even Umdriveni staff.`);
      if (fail) { await sb.rpc("otp_send_failed", { p_uid: uid }); return out({ error: fail }); }
    }
    return out({ ok: true, to: masked(data.msisdn), test: !!data.is_test });
  }

  if (b.action === "verify") {
    const { data, error } = await sb.rpc("otp_verify", { p_uid: uid, p_code: String(b.code ?? "") });
    if (error) return out({ error: error.message }, 500);
    if (data?.error) return out({ error: data.error });
    return out({ ok: true });
  }
  return out({ error: "Unknown action" }, 400);
});
