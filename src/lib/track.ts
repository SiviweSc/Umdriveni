'use client';
import { supabase } from './supabase';

/*
 * Light usage tracking, so we can see where people drop off, which hours are busiest and what they search for.
 * Events are queued and sent in small batches (database function `track`). Tracking never blocks or breaks the app:
 * every failure is ignored. No GPS points and no personal details go in here: only what was tapped or searched.
 */
type Ev = { e: string; p?: Record<string, unknown>; t: string; path?: string };
let queue: Ev[] = [];
let timer: ReturnType<typeof setTimeout> | null = null;
let hooked = false;

function sessionId(): string {
  try {
    let s = sessionStorage.getItem('umd_sid');
    if (!s) { s = (crypto.randomUUID?.() ?? `${Date.now()}-${Math.random().toString(36).slice(2)}`).slice(0, 40); sessionStorage.setItem('umd_sid', s); }
    return s;
  } catch { return 'nostorage-' + Math.random().toString(36).slice(2, 12); }
}

export function flush() {
  if (timer) { clearTimeout(timer); timer = null; }
  if (!queue.length) return;
  const batch = queue.splice(0, 40);
  supabase().rpc('track', { p_session: sessionId(), p_events: batch }).then(() => undefined, () => undefined);
  if (queue.length) timer = setTimeout(flush, 500);
}

/** Record that something happened. Small props only (strings and numbers). */
export function track(e: string, p?: Record<string, unknown>) {
  if (typeof window === 'undefined') return;
  try {
    const clean = p ? Object.fromEntries(Object.entries(p).filter(([, v]) => v != null).map(([k, v]) => [k, typeof v === 'string' ? v.slice(0, 120) : v])) : undefined;
    queue.push({ e, p: clean, t: new Date().toISOString(), path: location.pathname });
    if (!hooked) { hooked = true; document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') flush(); }); }
    if (queue.length >= 20) flush();
    else if (!timer) timer = setTimeout(flush, 4000);
  } catch { /* never mind */ }
}

let resumeHooked = false;
/** Once per browser tab: someone opened the app. Coming back after 10+ minutes away counts as being in the app again. */
export function trackOpen(where: string) {
  if (typeof window === 'undefined') return;
  if (!resumeHooked) {
    resumeHooked = true;
    let hiddenAt = 0;
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') hiddenAt = Date.now();
      else if (hiddenAt && Date.now() - hiddenAt > 10 * 60000) { hiddenAt = 0; track('app_resume', { where }); }
    });
  }
  try {
    const k = 'umd_open_' + where;
    if (sessionStorage.getItem(k)) return;
    sessionStorage.setItem(k, '1');
  } catch { /* ignore */ }
  track('app_open', { where, standalone: typeof matchMedia !== 'undefined' && matchMedia('(display-mode: standalone)').matches ? 1 : 0 });
}
