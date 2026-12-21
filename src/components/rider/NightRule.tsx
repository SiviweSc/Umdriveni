'use client';
// New riders: night rides (23:00 to 05:00 by default) open after 3 completed daytime rides. This protects drivers from
// fake accounts booking late-night pickups. Riders are told once when they open the app, and see a banner at night.
import { useEffect, useState } from 'react';
import { Icon } from '@/components/Icon';
import { supabase } from '@/lib/supabase';

export type NightStatus = { on: boolean; night_now: boolean; start: number; end: number; needed: number; day_trips: number; eligible: boolean };
const hh = (h: number) => `${String(h).padStart(2, '0')}:00`;

export function useNightStatus(tick = 0) {
  const [s, setS] = useState<NightStatus | null>(null);
  useEffect(() => {
    const load = () => supabase().rpc('my_night_status').then(({ data }) => { if (data) setS(data as NightStatus); });
    load();
    const t = setInterval(load, 5 * 60e3); // night starts and ends while the app is open
    return () => clearInterval(t);
  }, [tick]);
  return s;
}

/** Shown once each time the app is opened, until the rider has done enough daytime rides. */
export function NightRulePopup({ s, onClosed }: { s: NightStatus | null; onClosed?: () => void }) {
  const [show, setShow] = useState(false);
  useEffect(() => {
    if (!s) return;
    if (!s.on || s.eligible) { onClosed?.(); return; }
    let seen = false;
    try { seen = sessionStorage.getItem('umd-night-rule') === '1'; } catch { /* private mode */ }
    if (!seen) setShow(true); else onClosed?.();
  }, [s]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!show || !s) return null;
  const close = () => { try { sessionStorage.setItem('umd-night-rule', '1'); } catch { /* ignore */ } setShow(false); onClosed?.(); };
  const left = Math.max(0, s.needed - s.day_trips);
  return (
    <div className="overlay promo-wrap" onClick={(e) => e.target === e.currentTarget && close()}>
      <div className="promo" role="dialog" aria-label="Night rides">
        <div className="night-hero"><span>🌙</span></div>
        <div className="promo-body">
          <h2>{s.night_now ? 'Night rides aren’t open for you yet' : 'About night rides'}</h2>
          <p>To keep our drivers safe, new riders can book rides between <b>{hh(s.start)} and {hh(s.end)}</b> once they&apos;ve completed <b>{s.needed} daytime rides</b>.</p>
          <div className="night-progress">{Array.from({ length: s.needed }, (_, i) => <span key={i} className={i < s.day_trips ? 'on' : ''} />)}</div>
          <p className="small" style={{ marginTop: 8 }}><b>{s.day_trips} of {s.needed}</b> daytime rides done. {left > 0 ? `${left} more to unlock night rides.` : ''}</p>
          {s.night_now && <p className="small">Right now you can book a ride for {hh(s.end)} or later with <b>Later</b>.</p>}
          <button className="btn lg" style={{ width: '100%', marginTop: 6 }} onClick={close}>Got it</button>
          <p className="tiny muted" style={{ textAlign: 'center', margin: '10px 0 0' }}>Need a ride urgently at night? WhatsApp the office on 064 530 9892.</p>
        </div>
      </div>
    </div>
  );
}

/** At night, a banner on the home screen for riders who can't book yet. */
export function NightRuleBanner({ s }: { s: NightStatus | null }) {
  if (!s?.on || s.eligible || !s.night_now) return null;
  return <div className="night-banner"><Icon name="clock" size={18} /><span><b>Night rides open after {s.needed} daytime rides</b> ({s.day_trips} of {s.needed} done). Book from {hh(s.end)} with Later.</span></div>;
}
