// Umdriveni "admin-users": the admin creates driver, partner, operations manager (ops) or admin accounts with a temporary password,
// and can reset a password. Only a signed-in admin (or the database itself) may call it.
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const out = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { ...cors, "Content-Type": "application/json" } });

async function isAllowed(req: Request, secret?: string) {
  if (secret) { // call from the database itself
    const { data } = await sb.rpc("push_config", { p_secret: secret });
    return !!data?.[0];
  }
  const token = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
  if (!token) return false;
  const { data: { user } } = await sb.auth.getUser(token);
  if (!user) return false;
  const { data: p } = await sb.from("profiles").select("role,is_active").eq("id", user.id).single();
  return p?.role === "admin" && p?.is_active;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return out({ error: "POST only" }, 405);
  let b: Record<string, string>;
  try { b = await req.json(); } catch { return out({ error: "Bad request" }, 400); }
  if (!(await isAllowed(req, b.secret))) return out({ error: "Only the Umdriveni admin can do this" }, 403);

  if (b.action === "create_user") {
    const email = String(b.email || "").trim().toLowerCase();
    const password = String(b.password || "");
    const role = ["admin", "partner", "ops"].includes(b.role) ? b.role : "driver";
    const { data: reg } = await sb.from("regions").select("id").eq("id", b.region || "sterkspruit").maybeSingle();
    if (!reg) return out({ error: "Pick a valid area" }, 400);
    const region = role === "admin" || role === "ops" ? null : reg.id;
    if (!/^\S+@\S+\.\S+$/.test(email)) return out({ error: "Enter a valid email address" }, 400);
    if (password.length < 8) return out({ error: "Temporary password must be at least 8 characters" }, 400);
    const { data, error } = await sb.auth.admin.createUser({
      email, password, email_confirm: true,
      user_metadata: { full_name: b.full_name || "", phone: b.phone || "" },
    });
    if (error) return out({ error: error.message.includes("already") ? "A user with this email already exists" : error.message }, 400);
    const id = data.user.id;
    const { error: e2 } = await sb.from("profiles").upsert({
      id, email, full_name: b.full_name || "", phone: b.phone || "", role, region,
      must_change_password: role !== "admin", onboarded: role !== "driver", is_active: true,
    });
    if (e2) return out({ error: e2.message }, 400);
    if (role === "driver") await sb.from("driver_status").upsert({ driver_id: id, online: false });
    return out({ id, email, role });
  }

  if (b.action === "set_password") {
    const password = String(b.password || "");
    if (password.length < 8) return out({ error: "Temporary password must be at least 8 characters" }, 400);
    const { error } = await sb.auth.admin.updateUserById(b.user_id, { password });
    if (error) return out({ error: error.message }, 400);
    const { data: p } = await sb.from("profiles").select("role").eq("id", b.user_id).single();
    if (p?.role === "driver" || p?.role === "partner" || p?.role === "ops") await sb.from("profiles").update({ must_change_password: true }).eq("id", b.user_id);
    return out({ ok: true });
  }

  if (b.action === "set_active") { // switch an operations manager's access off or on
    const { data: p } = await sb.from("profiles").select("role").eq("id", b.user_id).single();
    if (p?.role !== "ops") return out({ error: "Only operations manager accounts can be switched here" }, 400);
    const on = String(b.active) === "true";
    const { error } = await sb.from("profiles").update({ is_active: on }).eq("id", b.user_id);
    if (!error) await sb.auth.admin.updateUserById(b.user_id, { ban_duration: on ? "none" : "876000h" });
    return error ? out({ error: error.message }, 400) : out({ ok: true });
  }

  if (b.action === "set_role") { // used once to make the first admin
    const { error } = await sb.from("profiles").update({ role: b.role, onboarded: true, must_change_password: false }).eq("email", String(b.email || "").toLowerCase());
    return error ? out({ error: error.message }, 400) : out({ ok: true });
  }

  return out({ error: "Unknown action" }, 400);
});
