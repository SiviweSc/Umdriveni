// Umdriveni "phone-login": sign in with a VERIFIED cellphone number and the account password.
// The email behind the number never leaves the server; 5 wrong tries per number lock it for 15 minutes.
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

const url = Deno.env.get("SUPABASE_URL")!;
const admin = createClient(url, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const out = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { ...cors, "Content-Type": "application/json" } });
const WRONG = "Wrong number or password. If you haven't verified your number yet, sign in with your email.";

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return out({ error: "POST only" }, 405);
  const b = await req.json().catch(() => ({}));
  const phone = String(b.phone ?? ""), password = String(b.password ?? "");
  if (!password) return out({ error: "Type your password" });
  const { data: look, error: le } = await admin.rpc("phone_login_lookup", { p_phone: phone });
  if (le) return out({ error: le.message }, 500);
  if (look?.error) return out({ error: look.error });
  if (!look?.uid) { await admin.rpc("phone_login_note", { p_msisdn: look.msisdn, p_ok: false }); return out({ error: WRONG }); }
  const { data: u } = await admin.auth.admin.getUserById(look.uid);
  const email = u?.user?.email;
  if (!email) return out({ error: WRONG });
  const anon = createClient(url, Deno.env.get("SUPABASE_ANON_KEY")!, { auth: { persistSession: false } });
  const { data: s, error } = await anon.auth.signInWithPassword({ email, password });
  await admin.rpc("phone_login_note", { p_msisdn: look.msisdn, p_ok: !error });
  if (error || !s.session) return out({ error: WRONG });
  return out({ access_token: s.session.access_token, refresh_token: s.session.refresh_token });
});
