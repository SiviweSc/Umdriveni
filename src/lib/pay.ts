'use client';
import { callFn, goToGateway } from './api';

/** Which card gateway is on ('payfast' or 'yoco') and whether it's connected. */
export async function cardGateway(): Promise<{ fn: 'payfast' | 'yoco'; on: boolean }> {
  try {
    const pf = await callFn<{ provider?: string; connected?: boolean }>('payfast', { action: 'status' });
    if (pf.provider === 'payfast') return { fn: 'payfast', on: !!pf.connected };
    if (pf.provider === 'off') return { fn: 'payfast', on: false };
  } catch { /* fall through to Yoco */ }
  try { const y = await callFn<{ connected?: boolean }>('yoco', { action: 'status' }); return { fn: 'yoco', on: !!y.connected }; } catch { return { fn: 'yoco', on: false }; }
}

declare global { interface Window { payfast_do_onsite_payment?: (o: { uuid: string }, cb: (ok: boolean) => void) => void } }
let engine: Promise<void> | null = null;
const loadPayfast = (src: string) => (engine ??= new Promise<void>((ok, fail) => {
  if (window.payfast_do_onsite_payment) return ok();
  const s = document.createElement('script'); s.src = src; s.async = true;
  s.onload = () => (window.payfast_do_onsite_payment ? ok() : fail(new Error('PayFast did not load')));
  s.onerror = () => { engine = null; fail(new Error('Could not load PayFast')); };
  document.head.appendChild(s);
}));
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
export async function payByCard(rideId: string, fn: 'payfast' | 'yoco'): Promise<{ result: 'paid' | 'cancelled' | 'left'; amount?: number }> {
  const data = await callFn<Checkout>(fn, { action: 'checkout', ride_id: rideId, onsite: true });
  if (data.test_paid) return { result: 'paid', amount: data.amount }; // QA test account: simulated
  if (data.onsite && data.uuid && data.engine) {
    try { await loadPayfast(data.engine); } catch {
      if (goToGateway(data.fallback)) return { result: 'left' };
      throw new Error('Could not open PayFast. Check your connection and try again.');
    }
    return new Promise((done) => window.payfast_do_onsite_payment!({ uuid: data.uuid! }, (ok) => {
      closePayfastWindow();
      done(ok === true ? { result: 'paid', amount: data.amount } : { result: 'cancelled' });
    }));
  }
  if (goToGateway(data)) return { result: 'left' };
  throw new Error('Could not open the payment page');
}

/** Ask the gateway whether the trip is paid yet. */
export const verifyPayment = (rideId: string, fn: 'payfast' | 'yoco') =>
  callFn<{ pay_status?: string; paid_amount?: number | null }>(fn, { action: 'verify', ride_id: rideId }).catch(() => ({} as { pay_status?: string; paid_amount?: number | null }));
