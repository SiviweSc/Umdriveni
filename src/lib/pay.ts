'use client';
import { callFn, goToGateway } from './api';
import { supabase } from './supabase';

export interface SavedCard { id: string; label: string; added: string }
export interface CardGateway { fn: 'payfast' | 'yoco'; on: boolean; card?: SavedCard | null; canSave?: boolean }

/** Note a step of a card payment (for the office to trace problems). Never throws. */
export function logPay(rideId: string, step: string, detail?: string) {
  supabase().rpc('log_pay', { p_ride_id: rideId, p_step: step, p_detail: detail ?? null }).then(() => {}, () => {});
}

/** Which card gateway is on ('payfast' or 'yoco'), whether it's connected, and the rider's saved card. */
export async function cardGateway(): Promise<CardGateway> {
  try {
    const pf = await callFn<{ provider?: string; connected?: boolean; card?: SavedCard | null; canSave?: boolean }>('payfast', { action: 'status' });
    if (pf.provider === 'payfast') return { fn: 'payfast', on: !!pf.connected, card: pf.card ?? null, canSave: !!pf.canSave };
    if (pf.provider === 'off') return { fn: 'payfast', on: false };
  } catch { /* fall through to Yoco */ }
  try { const y = await callFn<{ connected?: boolean }>('yoco', { action: 'status' }); return { fn: 'yoco', on: !!y.connected }; } catch { return { fn: 'yoco', on: false }; }
}

declare global { interface Window { payfast_do_onsite_payment?: (o: { uuid: string }, cb: (ok: boolean) => void) => void } }
let engine: Promise<void> | null = null;
const loadPayfast = (src: string) => (engine ??= new Promise<void>((ok, fail) => {
  if (window.payfast_do_onsite_payment) return ok();
  const s = document.createElement('script'); s.src = src; s.async = true;
  // a blocked or very slow script would otherwise leave the rider on "Opening secure payment…" forever
  const t = setTimeout(() => { engine = null; fail(new Error('PayFast took too long to load')); }, 8000);
  s.onload = () => { clearTimeout(t); if (window.payfast_do_onsite_payment) ok(); else { engine = null; fail(new Error('PayFast did not load')); } };
  s.onerror = () => { clearTimeout(t); engine = null; fail(new Error('Could not load PayFast')); };
  document.head.appendChild(s);
}));
/** PayFast's card window: an iframe it adds to the page. */
const payfastFrame = (before: Set<Element>) => Array.from(document.querySelectorAll<HTMLIFrameElement>('iframe'))
  .find((f) => (/payfast/i.test(f.src) || !before.has(f)) && f.getBoundingClientRect().height > 50);
/** PayFast's window sometimes leaves its frame behind: remove it. */
export function closePayfastWindow() {
  document.querySelectorAll('iframe[src*="payfast"]').forEach((f) => {
    let el: Element = f; while (el.parentElement && el.parentElement !== document.body) el = el.parentElement;
    if (el.id !== '__next' && !el.classList.contains('overlay')) el.remove(); else f.remove();
  });
  document.body.style.overflow = '';
}

type Checkout = { onsite?: boolean; uuid?: string; engine?: string; amount?: number; test_paid?: boolean; fallback?: Parameters<typeof goToGateway>[0] } & Parameters<typeof goToGateway>[0];
/**
 * Pay for a trip by card. PayFast Onsite opens its secure card window over the app; otherwise the browser goes to the gateway's page.
 * Resolves 'paid' (the gateway says it went through: confirm with verify), 'cancelled', or 'left' (sent to the gateway's page).
 */
export async function payByCard(rideId: string, fn: 'payfast' | 'yoco', opts: { save?: boolean; onOpen?: () => void } = {}): Promise<{ result: 'paid' | 'cancelled' | 'left'; amount?: number }> {
  logPay(rideId, 'app:pay-tapped', `${fn}${opts.save ? ' save' : ''} · ${navigator.userAgent.slice(0, 120)}`);
  let data: Checkout & { paid?: boolean };
  // PayFast's in-app window hangs on some phones (iPhone Safari, Dec 2026), so every rider pays on PayFast's own secure page
  // and comes straight back to the trip (?pay=success&ride=…). The in-app window code below stays for if it's switched back on.
  try { data = await callFn<Checkout & { paid?: boolean }>(fn, { action: 'checkout', ride_id: rideId, onsite: false, save: !!opts.save }); }
  catch (e) { logPay(rideId, 'app:checkout-error', e instanceof Error ? e.message : String(e)); throw e; }
  if (data.test_paid || data.paid) return { result: 'paid', amount: data.amount }; // QA test account (simulated), or already paid
  if (data.onsite && data.uuid && data.engine) {
    try { await loadPayfast(data.engine); } catch (e) {
      logPay(rideId, 'app:engine-failed', e instanceof Error ? e.message : String(e));
      if (goToGateway(data.fallback)) return { result: 'left' };
      throw new Error('Could not open PayFast. Check your connection and try again.');
    }
    logPay(rideId, 'app:engine-ready');
    return new Promise((done) => {
      let settled = false;
      const before = new Set<Element>(Array.from(document.querySelectorAll('iframe')));
      const finish = (v: { result: 'paid' | 'cancelled' | 'left'; amount?: number }) => { if (!settled) { settled = true; done(v); } };
      try {
        window.payfast_do_onsite_payment!({ uuid: data.uuid! }, (ok) => {
          closePayfastWindow();
          logPay(rideId, ok === true ? 'app:window-paid' : 'app:window-closed');
          finish(ok === true ? { result: 'paid', amount: data.amount } : { result: 'cancelled' });
        });
        // make sure the window actually shows; if it doesn't, send the rider to PayFast's own page
        let tries = 0;
        const check = setInterval(() => {
          if (settled) return clearInterval(check);
          const f = payfastFrame(before);
          if (f) {
            clearInterval(check); opts.onOpen?.(); logPay(rideId, 'app:window-opened');
            // keep PayFast's window above everything in the app
            let el: HTMLElement | null = f; while (el && el !== document.body) { el.style.zIndex = '2147483646'; el = el.parentElement; }
          } else if (++tries >= 12) {
            clearInterval(check); closePayfastWindow(); logPay(rideId, 'app:window-missing');
            if (goToGateway(data.fallback)) finish({ result: 'left' }); else finish({ result: 'cancelled' });
          }
        }, 400);
      } catch (e) {
        // PayFast's window could not open on this phone: use PayFast's own page instead
        logPay(rideId, 'app:window-error', e instanceof Error ? e.message : String(e));
        if (goToGateway(data.fallback)) finish({ result: 'left' }); else finish({ result: 'cancelled' });
      }
    });
  }
  logPay(rideId, 'app:redirect');
  if (goToGateway(data)) return { result: 'left' };
  logPay(rideId, 'app:no-gateway');
  throw new Error('Could not open the payment page');
}

/** One-tap payment with the rider's saved card. Resolves true when PayFast took the money. */
export async function paySavedCard(rideId: string): Promise<boolean> {
  logPay(rideId, 'app:saved-tapped');
  const r = await callFn<{ paid?: boolean; pending?: boolean; test_paid?: boolean }>('payfast', { action: 'charge_saved', ride_id: rideId });
  return !!(r.paid || r.test_paid);
}

/** Forget the rider's saved card. */
export async function removeSavedCard(id: string) {
  const { error } = await supabase().rpc('remove_card', { p_id: id });
  if (error) throw error;
}

/** Ask the gateway whether the trip is paid yet. */
export const verifyPayment = (rideId: string, fn: 'payfast' | 'yoco') =>
  callFn<{ pay_status?: string; paid_amount?: number | null }>(fn, { action: 'verify', ride_id: rideId }).catch(() => ({} as { pay_status?: string; paid_amount?: number | null }));
