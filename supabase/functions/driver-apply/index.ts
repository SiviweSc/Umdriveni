// Umdriveni "driver-apply": public "Apply to drive" form. Saves the application and its documents
// (CV, ID, licence, PrDP, police clearance, photo) to the private "driver-applications" bucket.
// Only the admin can read them (Admin → Applications).
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";

const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { auth: { persistSession: false } });
const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const out = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { ...cors, "Content-Type": "application/json" } });

const FILES: Record<string, { label: string; required: boolean; docs: boolean }> = {
  cv: { label: "CV", required: true, docs: true },
  id_copy: { label: "ID copy", required: true, docs: false },
  licence: { label: "Driver's licence", required: true, docs: false },
  police_clearance: { label: "Police clearance certificate", required: true, docs: false },
  prdp: { label: "PrDP", required: false, docs: false },
  photo: { label: "Photo of yourself", required: true, docs: false },
};
const TYPES: Record<string, string> = {
  "application/pdf": "pdf", "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp",
  "application/msword": "doc", "application/vnd.openxmlformats-officedocument.wordprocessingml.document": "docx",
};
const MAX = 10 * 1024 * 1024;
const txt = (f: FormData, k: string, n = 200) => String(f.get(k) ?? "").trim().slice(0, n);
const bool = (f: FormData, k: string) => ["yes", "true", "on", "1"].includes(txt(f, k).toLowerCase());
const date = (f: FormData, k: string) => (/^\d{4}-\d{2}-\d{2}$/.test(txt(f, k)) ? txt(f, k) : null);

function age(dob: string) {
  const d = new Date(dob + "T00:00:00Z"), t = new Date();
  let a = t.getUTCFullYear() - d.getUTCFullYear();
  if (t.getUTCMonth() < d.getUTCMonth() || (t.getUTCMonth() === d.getUTCMonth() && t.getUTCDate() < d.getUTCDate())) a--;
  return a;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return out({ error: "POST only" }, 405);
  let f: FormData;
  try { f = await req.formData(); } catch { return out({ error: "Could not read the form. Please try again." }, 400); }
  if (txt(f, "website")) return out({ ok: true }); // spam trap

  const a = {
    full_name: txt(f, "full_name", 100), id_number: txt(f, "id_number", 20).replace(/\s/g, ""), date_of_birth: date(f, "date_of_birth"),
    phone: txt(f, "phone", 20), email: txt(f, "email", 120).toLowerCase(), address: txt(f, "address", 200), area: txt(f, "area", 80),
    licence_code: txt(f, "licence_code", 10), licence_expiry: date(f, "licence_expiry"), has_prdp: bool(f, "has_prdp"), prdp_expiry: date(f, "prdp_expiry"),
    years_driving: Math.max(0, Math.min(60, parseInt(txt(f, "years_driving", 3)) || 0)),
    has_car: bool(f, "has_car"), car_details: txt(f, "car_details", 200), availability: txt(f, "availability", 120),
    languages: txt(f, "languages", 120), experience: txt(f, "experience", 600),
    criminal_record: bool(f, "criminal_record"), criminal_details: txt(f, "criminal_details", 600), background_consent: bool(f, "background_consent"),
    emergency_name: txt(f, "emergency_name", 100), emergency_phone: txt(f, "emergency_phone", 20),
    reference_name: txt(f, "reference_name", 100), reference_phone: txt(f, "reference_phone", 20),
  };
  if (!a.full_name) return out({ error: "Enter your full name" }, 400);
  if (!/^\d{13}$/.test(a.id_number)) return out({ error: "Enter your 13-digit ID number" }, 400);
  if (!a.date_of_birth) return out({ error: "Enter your date of birth" }, 400);
  if (age(a.date_of_birth) < 21) return out({ error: "You need to be 21 or older to drive for Umdriveni." }, 400);
  if (a.phone.replace(/\D/g, "").length < 9) return out({ error: "Enter a valid cellphone number" }, 400);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(a.email)) return out({ error: "Enter a valid email address" }, 400);
  if (!a.licence_code) return out({ error: "Choose your licence code" }, 400);
  if (!a.licence_expiry) return out({ error: "Enter your licence expiry date" }, 400);
  if (a.criminal_record && !a.criminal_details) return out({ error: "Tell us about your criminal record" }, 400);
  if (!a.background_consent) return out({ error: "Please agree to the background and criminal record check" }, 400);
  if (!bool(f, "declaration")) return out({ error: "Please confirm that the information is true" }, 400);

  // limit repeat applications
  const since = new Date(Date.now() - 24 * 3600 * 1000).toISOString();
  const { count } = await sb.from("driver_applications").select("id", { count: "exact", head: true }).eq("email", a.email).gte("created_at", since);
  if ((count || 0) >= 2) return out({ error: "We already have your application. We'll be in touch." }, 429);

  // check files before saving anything
  const picked: [string, File][] = [];
  for (const [key, spec] of Object.entries(FILES)) {
    const v = f.get(key);
    const file = v instanceof File && v.size > 0 ? v : null;
    if (!file) { if (spec.required) return out({ error: `Upload your ${spec.label}` }, 400); continue; }
    if (file.size > MAX) return out({ error: `${spec.label} is too big (max 10 MB)` }, 400);
    const ext = TYPES[file.type];
    if (!ext || (!spec.docs && ["doc", "docx"].includes(ext))) return out({ error: `${spec.label}: use a PDF or a photo${spec.docs ? " or Word file" : ""}` }, 400);
    picked.push([key, file]);
  }

  const id = crypto.randomUUID();
  const files: Record<string, string> = {};
  for (const [key, file] of picked) {
    const path = `${id}/${key}.${TYPES[file.type]}`;
    const { error } = await sb.storage.from("driver-applications").upload(path, file, { contentType: file.type, upsert: false });
    if (error) {
      await sb.storage.from("driver-applications").remove(Object.values(files));
      return out({ error: "Upload failed. Please try again." }, 500);
    }
    files[key] = path;
  }
  const { error } = await sb.from("driver_applications").insert({ id, ...a, files });
  if (error) {
    await sb.storage.from("driver-applications").remove(Object.values(files));
    return out({ error: "Could not save your application. Please try again." }, 500);
  }
  return out({ ok: true });
});
