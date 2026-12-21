'use client';
import { useEffect } from 'react';

const MINE = process.env.NEXT_PUBLIC_APP_VERSION ?? '';
const KEY = 'umd_update_try';

/**
 * Keeps every open Umdriveni tab and home-screen app on the latest version: checks every 3 minutes and whenever the app
 * is reopened, and reloads when a new version is live (never while someone is typing, never more than once per 2 minutes).
 */
export function AutoUpdate() {
  useEffect(() => {
    if (!MINE || process.env.NODE_ENV !== 'production') return;
    let pending = false;
    const typing = () => { const a = document.activeElement; return !!a && (a.tagName === 'INPUT' || a.tagName === 'TEXTAREA' || (a as HTMLElement).isContentEditable); };
    const reload = () => {
      if (typing()) return; // try again on the next check
      try {
        const last = Number(sessionStorage.getItem(KEY) || 0);
        if (Date.now() - last < 120000) return; // the new version may still be reaching every server: don't loop
        sessionStorage.setItem(KEY, String(Date.now()));
      } catch { /* private mode */ }
      location.reload();
    };
    const check = async () => {
      try {
        const r = await fetch('/api/version', { cache: 'no-store' });
        const { v } = (await r.json()) as { v?: string };
        if (!v || v === MINE) return;
        pending = true;
        await navigator.serviceWorker?.getRegistration().then((reg) => reg?.update()).catch(() => {});
        reload();
      } catch { /* offline: try later */ }
    };
    const onShow = () => { if (document.visibilityState === 'visible') (pending ? reload() : check()); };
    check();
    const iv = setInterval(check, 180000);
    document.addEventListener('visibilitychange', onShow);
    window.addEventListener('focus', onShow);
    return () => { clearInterval(iv); document.removeEventListener('visibilitychange', onShow); window.removeEventListener('focus', onShow); };
  }, []);
  return null;
}
