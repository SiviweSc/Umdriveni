'use client';
import { errorText, supabase } from './supabase';

/** Call an edge function; returns its JSON or throws with the function's own error message. */
export async function callFn<T = Record<string, unknown>>(name: string, body: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase().functions.invoke(name, { body });
  if (error) {
    let msg = errorText(error);
    try { const j = await (error as { context?: Response }).context?.json(); if (j?.error) msg = j.error; } catch { /* not JSON */ }
    throw new Error(msg);
  }
  if (data && typeof data === 'object' && 'error' in data && data.error) throw new Error(String(data.error));
  return data as T;
}

/** Open a private file (licence, application document) for 5 minutes in a new tab. */
export async function openPrivateFile(bucket: string, path: string) {
  const w = window.open('', '_blank');
  const { data, error } = await supabase().storage.from(bucket).createSignedUrl(path, 300);
  if (error || !data?.signedUrl) { w?.close(); throw new Error(error ? errorText(error) : 'File not found'); }
  if (w) w.location.href = data.signedUrl; else location.href = data.signedUrl;
}

/** Make a photo small enough to upload quickly (JPEG, longest side `max` px). */
export async function shrinkImage(file: File, max = 1600): Promise<Blob> {
  if (file.size < 350 * 1024 && file.type === 'image/jpeg') return file;
  const bmp = await createImageBitmap(file);
  const k = Math.min(1, max / Math.max(bmp.width, bmp.height));
  const c = document.createElement('canvas'); c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
  c.getContext('2d')!.drawImage(bmp, 0, 0, c.width, c.height); bmp.close();
  return new Promise((ok, fail) => c.toBlob((b) => (b ? ok(b) : fail(new Error('Could not read that image'))), 'image/jpeg', 0.82));
}

/** A short beep for new ride requests. */
export function beep() {
  try {
    const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    const ctx = new Ctx(), o = ctx.createOscillator(), g = ctx.createGain();
    o.frequency.value = 880; o.connect(g); g.connect(ctx.destination); g.gain.value = 0.15; o.start(); o.stop(ctx.currentTime + 0.25);
  } catch { /* no audio */ }
}

/** Send the browser to a payment gateway: a redirect URL, or a signed form POST (PayFast). */
export function goToGateway(data: { redirectUrl?: string; url?: string; fields?: [string, string][] } | null | undefined): boolean {
  if (data?.redirectUrl) { location.href = data.redirectUrl; return true; }
  if (!data?.url || !data.fields) return false;
  const f = document.createElement('form');
  f.method = 'POST'; f.action = data.url; f.style.display = 'none';
  for (const [k, v] of data.fields) { const i = document.createElement('input'); i.type = 'hidden'; i.name = k; i.value = v; f.appendChild(i); }
  document.body.appendChild(f); f.submit();
  return true;
}

/** Upload a profile / car photo to public storage (shrunk first) and return its URL. */
export async function uploadPhoto(userId: string, file: File, kind: string): Promise<string> {
  const sb = supabase();
  const blob = await shrinkImage(file);
  const path = `drivers/${userId}/${kind}-${Date.now()}.jpg`;
  const { error } = await sb.storage.from('umdriveni').upload(path, blob, { contentType: 'image/jpeg', upsert: false });
  if (error) throw error;
  return sb.storage.from('umdriveni').getPublicUrl(path).data.publicUrl;
}

/** The oldest birthday allowed for someone `years` old today (for date inputs). */
export const adultMaxDate = (years: number, today = new Date()) => {
  const d = new Date(today); d.setFullYear(d.getFullYear() - years);
  return d.toISOString().slice(0, 10);
};
