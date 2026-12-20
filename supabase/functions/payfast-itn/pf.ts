// Shared PayFast helpers (copied into both the "payfast" and "payfast-itn" functions).
import { crypto as stdCrypto } from "jsr:@std/crypto@1";
import { encodeHex } from "jsr:@std/encoding@1/hex";

// PayFast's old shared sandbox merchant (10000100) no longer accepts signed requests, so PayFast stays off
// until your own merchant details are set as secrets: a free sandbox account (sandbox.payfast.co.za) to test,
// then your live account.
export function pfConfig() {
  const id = (Deno.env.get("PAYFAST_MERCHANT_ID") || "").trim();
  const key = (Deno.env.get("PAYFAST_MERCHANT_KEY") || "").trim();
  const passphrase = (Deno.env.get("PAYFAST_PASSPHRASE") || "").trim();
  const configured = !!(id && key);
  // Your account runs live unless PAYFAST_MODE=sandbox (for a sandbox.payfast.co.za account)
  const sandbox = (Deno.env.get("PAYFAST_MODE") || "").trim().toLowerCase() === "sandbox";
  const host = sandbox ? "sandbox.payfast.co.za" : "www.payfast.co.za";
  return { id, key, passphrase, configured, sandbox, host, processUrl: `https://${host}/eng/process`, validateUrl: `https://${host}/eng/query/validate` };
}

/** PHP urlencode(): what PayFast signs with (spaces as +, upper-case %XX, ~ encoded). */
export const phpEncode = (s: string) =>
  encodeURIComponent(s).replace(/[!'()*~]/g, (c) => "%" + c.charCodeAt(0).toString(16).toUpperCase()).replace(/%20/g, "+");

export async function md5(s: string) {
  return encodeHex(await stdCrypto.subtle.digest("MD5", new TextEncoder().encode(s)));
}

/** Checkout signature: fields in PayFast's order, blanks left out, then the passphrase. */
export async function signCheckout(fields: [string, string][], passphrase: string) {
  const parts = fields.filter(([, v]) => v !== "").map(([k, v]) => `${k}=${phpEncode(v.trim())}`);
  if (passphrase) parts.push(`passphrase=${phpEncode(passphrase.trim())}`);
  return md5(parts.join("&"));
}

/** The order PayFast expects checkout fields in. */
export const FIELD_ORDER = [
  "merchant_id", "merchant_key", "return_url", "cancel_url", "notify_url",
  "name_first", "name_last", "email_address", "cell_number",
  "m_payment_id", "amount", "item_name", "item_description",
  "custom_int1", "custom_int2", "custom_int3", "custom_int4", "custom_int5",
  "custom_str1", "custom_str2", "custom_str3", "custom_str4", "custom_str5",
  "email_confirmation", "confirmation_address", "payment_method", "subscription_type",
];

/** PayFast API (saved-card charges): MD5 of every header and body field plus the passphrase, sorted by name. */
export async function apiHeaders(body: Record<string, string | number>) {
  const c = pfConfig();
  const timestamp = new Date().toISOString().split(".")[0];
  const h: Record<string, string> = { "merchant-id": c.id, version: "v1", timestamp };
  const all: Record<string, string> = { ...Object.fromEntries(Object.entries(body).map(([k, v]) => [k, String(v)])), ...h };
  if (c.passphrase) all.passphrase = c.passphrase;
  const str = Object.keys(all).sort().map((k) => `${k}=${encodeURIComponent(all[k]).replace(/%20/g, "+")}`).join("&");
  return { ...h, signature: await md5(str), "Content-Type": "application/json" };
}
