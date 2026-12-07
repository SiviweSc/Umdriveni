// Umdriveni "register": creates a rider account without sending any email
// (avoids Supabase's email rate limit). The app signs the rider in right after.
// Riders must be 18 or older. A partner company signs up the same way with its invite code (/partner).
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const out = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { ...cors, "Content-Type": "application/json" } });

function ageOn(dob: Date, today = new Date()) {
  let a = today.getUTCFullYear() - dob.getUTCFullYear();
  const m = today.getUTCMonth() - dob.getUTCMonth();
  if (m < 0 || (m === 0 && today.getUTCDate() < dob.getUTCDate())) a--;
  return a;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return out({ error: "POST only" }, 405);
  let b: Record<string, string>;
  try { b = await req.json(); } catch { return out({ error: "Bad request" }, 400); }
  const email = String(b.email || "").trim().toLowerCase();
  const password = String(b.password || "");
  const full_name = String(b.full_name || "").trim().slice(0, 80);
  const phone = String(b.phone || "").trim().slice(0, 20);
  const dobRaw = String(b.date_of_birth || "").trim();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) return out({ error: "Enter a valid email address" }, 400);
  if (password.length < 6) return out({ error: "Password must be at least 6 characters" }, 400);
  if (!full_name) return out({ error: "Enter your name and surname" }, 400);
  if (phone.replace(/\D/g, "").length < 9) return out({ error: "Enter a valid cellphone number" }, 400);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dobRaw)) return out({ error: "Enter your date of birth" }, 400);
  const dob = new Date(dobRaw + "T00:00:00Z");
  if (isNaN(dob.getTime()) || dob.getUTCFullYear() < 1900 || dob > new Date()) return out({ error: "Enter a valid date of birth" }, 400);
  if (ageOn(dob) < 18) return out({ error: "You must be 18 or older to use Umdriveni." }, 400);

  // partner company sign-up (/partner): the invite for this email and code must exist and be unused
  const invite_code = String(b.invite_code || "").trim().toUpperCase().slice(0, 12);
  if (invite_code) {
    const { data: inv } = await sb.from("partner_invites").select("email").eq("email", email).eq("code", invite_code).is("used_at", null).maybeSingle();
    if (!inv) return out({ error: "That email and invite code don't match an open partner invite. Check both with the Umdriveni office." }, 400);
  }

  // invite-a-friend code (optional): must belong to someone, otherwise tell them before the account is made
  const ref_code = invite_code ? "" : String(b.ref_code || "").toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 20);
  if (ref_code) {
    const { data: who } = await sb.from("profiles").select("id").eq("ref_code", ref_code).eq("is_active", true).maybeSingle();
    if (!who) return out({ error: "That invite code wasn't found. Check it with your friend, or clear the box to continue without one.", field: "ref_code" }, 400);
  }

  const { error } = await sb.auth.admin.createUser({
    email, password, email_confirm: true,
    user_metadata: { full_name, phone, date_of_birth: dobRaw, ...(invite_code ? { invite_code } : {}), ...(ref_code ? { ref_code } : {}) },
  });
  if (error) {
    const m = error.message.toLowerCase();
    return out({ error: m.includes("already") ? "This email is already registered. Tap Sign in instead." : error.message }, 400);
  }
  return out({ ok: true });
});
