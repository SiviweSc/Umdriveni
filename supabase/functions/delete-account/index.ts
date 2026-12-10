// Umdriveni "delete-account": lets a signed-in rider or driver permanently delete their own account
// (Google Play + POPIA requirement). Trip records are kept for accounting but no longer linked to the person.
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const out = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { ...cors, "Content-Type": "application/json" } });

async function removeFolder(bucket: string, folder: string) {
  const { data } = await sb.storage.from(bucket).list(folder, { limit: 1000 });
  const paths = (data || []).map((f) => `${folder}/${f.name}`);
  if (paths.length) await sb.storage.from(bucket).remove(paths);
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return out({ error: "POST only" }, 405);
  const token = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
  const { data: u, error: ue } = await sb.auth.getUser(token);
  if (ue || !u?.user) return out({ error: "Please sign in again." }, 401);
  const b = await req.json().catch(() => ({}));
  if (b.confirm !== "DELETE") return out({ error: "Type DELETE to confirm." }, 400);

  const uid = u.user.id;
  const { data: res, error } = await sb.rpc("prepare_account_deletion", { p_uid: uid });
  if (error) return out({ error: error.message }, 500);
  if (res === "admin") return out({ error: "Admin accounts cannot be deleted here." }, 400);
  if (res === "active_ride") return out({ error: "You have a trip in progress. Finish or cancel it first." }, 400);

  await removeFolder("umdriveni", `drivers/${uid}`);
  await removeFolder("umdriveni-docs", `drivers/${uid}`);
  await removeFolder("driver-banking", uid); // bank confirmation letters
  await removeFolder("driver-pop", uid);     // proofs of payment (the payment records themselves are kept without a name)
  const { error: de } = await sb.auth.admin.deleteUser(uid); // profile, push and driver status rows cascade
  if (de) return out({ error: de.message }, 500);
  return out({ ok: true });
});
