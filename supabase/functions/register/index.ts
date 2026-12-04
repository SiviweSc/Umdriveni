// Umdriveni "register": creates a rider account without sending any email
// (avoids Supabase's email rate limit). The app signs the rider in right after.
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const out = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { ...cors, "Content-Type": "application/json" } });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return out({ error: "POST only" }, 405);
  let b: Record<string, string>;
  try { b = await req.json(); } catch { return out({ error: "Bad request" }, 400); }
  const email = String(b.email || "").trim().toLowerCase();
  const password = String(b.password || "");
  const full_name = String(b.full_name || "").trim().slice(0, 80);
  const phone = String(b.phone || "").trim().slice(0, 20);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) return out({ error: "Enter a valid email address" }, 400);
  if (password.length < 6) return out({ error: "Password must be at least 6 characters" }, 400);
  if (!full_name) return out({ error: "Enter your full name" }, 400);
  if (phone.replace(/\D/g, "").length < 9) return out({ error: "Enter a valid cellphone number" }, 400);

  const { error } = await sb.auth.admin.createUser({
    email, password, email_confirm: true, user_metadata: { full_name, phone },
  });
  if (error) {
    const m = error.message.toLowerCase();
    return out({ error: m.includes("already") ? "This email is already registered. Tap Sign in instead." : error.message }, 400);
  }
  return out({ ok: true });
});
