'use client';
import { errorText, supabase } from './supabase';
import { callFn } from './api';
import { zaMsisdn } from './util';

/*
 * Staying signed in.
 * - Supabase keeps the session in this browser and refreshes it, so closing the browser doesn't sign you out.
 * - On top of that, the login can be saved in the phone's password manager (Credential Management API on
 *   Android/Chrome; the Save Password prompt on iPhone comes from the form's autocomplete fields).
 * - If the session is ever lost (cleared storage, a new phone), the saved login signs the person back in.
 */

type PwCred = Credential & { id: string; password?: string; name?: string };
type PwCredCtor = new (init: { id: string; password: string; name?: string }) => PwCred;

export const canSaveLogin = () => typeof window !== 'undefined' && 'PasswordCredential' in window && !!navigator.credentials;

/** Ask the phone to remember this login (Chrome on Android shows "Save password?"). */
export async function saveLogin(email: string, password: string, name?: string): Promise<boolean> {
  if (!canSaveLogin()) return false;
  try {
    const Ctor = (window as unknown as { PasswordCredential: PwCredCtor }).PasswordCredential;
    await navigator.credentials.store(new Ctor({ id: email, password, name: name || email }));
    localStorage.setItem('umd_login_saved', '1');
    return true;
  } catch { return false; }
}
export const loginSaved = () => { try { return localStorage.getItem('umd_login_saved') === '1'; } catch { return false; } };
export const loginPromptDismissed = () => { try { return localStorage.getItem('umd_login_prompt') === 'no'; } catch { return false; } };
export const dismissLoginPrompt = () => { try { localStorage.setItem('umd_login_prompt', 'no'); } catch { /* ignore */ } };

/**
 * Sign back in with a login saved in the phone, without typing.
 * `silent` never shows anything; otherwise the phone may show its account picker.
 */
export async function autoSignIn(silent = true): Promise<boolean> {
  if (!canSaveLogin()) return false;
  try {
    const cred = (await navigator.credentials.get({ password: true, mediation: silent ? 'silent' : 'optional' } as CredentialRequestOptions)) as PwCred | null;
    if (!cred?.password) return false;
    return !(await signInAny(cred.id, cred.password));
  } catch { return false; }
}

/**
 * Sign in with an email, or with a verified cellphone number, and a password. Returns an error message, or null.
 * Numbers go through the phone-login function, which keeps the email behind the number private.
 */
export async function signInAny(id: string, password: string): Promise<string | null> {
  const sb = supabase();
  const v = id.trim();
  if (!v.includes('@') && zaMsisdn(v)) {
    try {
      const t = await callFn<{ access_token: string; refresh_token: string }>('phone-login', { phone: v, password });
      const { error } = await sb.auth.setSession({ access_token: t.access_token, refresh_token: t.refresh_token });
      return error ? errorText(error) : null;
    } catch (e) { return e instanceof Error ? e.message : String(e); }
  }
  const { error } = await sb.auth.signInWithPassword({ email: v.toLowerCase(), password });
  return error ? (error.message === 'Invalid login credentials' ? 'Wrong email or password' : errorText(error)) : null;
}

/** Sign out, and stop the phone from signing straight back in. */
export async function signOutEverywhere() {
  try { await navigator.credentials?.preventSilentAccess(); } catch { /* not supported */ }
  await supabase().auth.signOut();
}

/** Small key/value memory for "where the driver left off" (screen, cash typed in, form drafts). */
export const memory = {
  get<T>(key: string, fallback: T): T { try { const v = localStorage.getItem('umd_d_' + key); return v == null ? fallback : (JSON.parse(v) as T); } catch { return fallback; } },
  set(key: string, value: unknown) { try { if (value == null) localStorage.removeItem('umd_d_' + key); else localStorage.setItem('umd_d_' + key, JSON.stringify(value)); } catch { /* full or private */ } },
};

// ---------- phone notifications (web push), shared with the classic app's service worker
const VAPID_PUBLIC_KEY = 'BP0V_VaTMtQN12xrHeRDEO1mfUQ8a6-rquebqmmDCzaNh6SXJkpTnA-V9fVuKlRm4Kfj7vWao8qtFWJUmplZ99Y';
const b64ToBytes = (b: string) => { const p = '='.repeat((4 - (b.length % 4)) % 4); const r = atob((b + p).replace(/-/g, '+').replace(/_/g, '/')); return Uint8Array.from([...r].map((c) => c.charCodeAt(0))); };
export const pushSupported = () => typeof window !== 'undefined' && 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
export const isIOS = () => typeof navigator !== 'undefined' && /iphone|ipad|ipod/i.test(navigator.userAgent);
export const isStandalone = () => typeof window !== 'undefined' && (matchMedia('(display-mode: standalone)').matches || (navigator as unknown as { standalone?: boolean }).standalone === true);
export const notificationsOn = () => pushSupported() && Notification.permission === 'granted';

export function registerServiceWorker() {
  if (typeof window !== 'undefined' && 'serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('/sw.js').catch(() => {});
}
async function subscribePush() {
  const reg = await navigator.serviceWorker.ready;
  const sub = (await reg.pushManager.getSubscription()) ?? (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64ToBytes(VAPID_PUBLIC_KEY) }));
  const j = sub.toJSON();
  const { error } = await supabase().rpc('save_push_subscription', { p_endpoint: j.endpoint, p_p256dh: j.keys?.p256dh, p_auth: j.keys?.auth });
  if (error) throw error;
}
/** Returns a message for the person, or '' when notifications are on. */
export async function enableNotifications(): Promise<string> {
  if (isIOS() && !isStandalone()) return 'On iPhone: tap Share → Add to Home Screen, open Umdriveni from there, then turn on notifications.';
  if (!pushSupported()) return 'This browser does not support notifications.';
  const perm = await Notification.requestPermission();
  if (perm !== 'granted') return 'Notifications are blocked. Allow them in your browser settings.';
  try { await subscribePush(); return ''; } catch (e) { return 'Could not turn on notifications: ' + (e instanceof Error ? e.message : String(e)); }
}
export function refreshPush() { if (notificationsOn() && location.protocol === 'https:') subscribePush().catch(() => {}); }

// ---------- keep the screen on while a driver is online (so GPS and requests keep coming)
type Sentinel = { release: () => Promise<void> };
let lock: Sentinel | null = null;
export async function keepAwake(on: boolean) {
  const wl = (navigator as unknown as { wakeLock?: { request: (t: 'screen') => Promise<Sentinel> } }).wakeLock;
  if (!wl) return;
  try {
    if (on && !lock) lock = await wl.request('screen');
    if (!on && lock) { await lock.release(); lock = null; }
  } catch { lock = null; }
}

/** The signed-in person's own (real) email, from Supabase Auth. profiles.email is masked for riders and drivers. */
export async function myEmail(): Promise<string> {
  const { data } = await supabase().auth.getUser();
  return data.user?.email ?? '';
}
