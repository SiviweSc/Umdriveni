'use client';
import { Icon } from '@/components/Icon';
import { startRing } from '@/lib/ringtone';
import { useEffect, useState } from 'react';
import { money } from '@/lib/money';
import { distKm } from '@/lib/util';
import type { TripRide } from './Trip';

const PASS_REASONS = ['Too far', 'On a break', 'Car problem', 'Busy with something else'];

/**
 * A trip offered to this driver alone (auto-dispatch). Rings until answered. Accept takes it;
 * "Pass to another driver" sends it to the next nearest driver straight away. If the time runs out it moves on by itself.
 */
export function OfferSheet({ ride, me, busy, onAccept, onPass, after }: {
  ride: TripRide; me: { lat: number; lng: number } | null; busy: boolean;
  /** offered as a NEXT trip while driving one: where the current trip drops off */
  after?: { lat: number; lng: number; address: string } | null;
  onAccept: () => void; onPass: (reason: string) => void;
}) {
  const end = ride.offer_expires_at ? +new Date(ride.offer_expires_at) : Date.now() + 60000;
  const [left, setLeft] = useState(() => Math.max(0, Math.round((end - Date.now()) / 1000)));
  const [total] = useState(() => Math.max(left, 1));
  const [passing, setPassing] = useState(false);
  useEffect(() => {
    const t = setInterval(() => setLeft(Math.max(0, Math.round((end - Date.now()) / 1000))), 500);
    return () => clearInterval(t);
  }, [end]);
  // rings like an incoming call until they accept, pass or time runs out (or they tap Silence)
  const [silent, setSilent] = useState(false);
  useEffect(() => {
    if (silent) return;
    return startRing('trip', Math.max(10, Math.round((end - Date.now()) / 1000)));
  }, [silent, end]);
  const mmss = left >= 60 ? `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}` : `${left}`;
  const away = me ? distKm(me, { lat: ride.pickup_lat, lng: ride.pickup_lng }) : null;
  const pct = Math.max(0, Math.min(1, left / total));
  return (
    <div className="overlay offer-overlay" role="alertdialog" aria-modal="true" aria-label="Trip offered to you">
      <div className="menu offer-sheet">
        <div className="offer-top">
          <div className="offer-ring" style={{ ['--p' as string]: pct }}><span>{mmss}</span><small>{left >= 60 ? "min" : "sec"}</small></div>
          <div className="grow">
            <div className="tiny" style={{ fontWeight: 800, color: 'var(--green)', letterSpacing: '.04em' }}>{after ? 'NEXT TRIP FOR YOU' : (ride as { kind?: string }).kind === 'delivery' ? '🍹 DELIVERY FOR YOU' : 'TRIP FOR YOU'}</div>
            <div className="offer-fare">{money(ride.est_fare)}</div>
            <div className="small muted">{away != null ? `${away < 1 ? `${Math.round(away * 1000)} m` : `${away.toFixed(1)} km`} to the pickup · ` : ''}{Number(ride.est_distance_km).toFixed(1)} km trip · {ride.payment_method === 'card' ? 'card' : 'cash'}</div>
          </div>
        </div>
        {after && <div className="notice" style={{ margin: '0 0 10px' }}><b>After your current trip.</b> This pickup is {distKm(after, { lat: ride.pickup_lat, lng: ride.pickup_lng }).toFixed(1)} km from your drop-off ({after.address}). Finish that trip first; the rider is told you&apos;re on your way after it.</div>}
        <div className="offer-route">
          <div><span className="dot g" />{ride.pickup_address}</div>
          {(ride.stops ?? []).map((x, i) => <div key={i}><span className="dot s">{i + 1}</span>Stop: {x.address}</div>)}
          <div><span className="dot b" />{ride.dropoff_address}</div>
        </div>
        <div className="tiny muted" style={{ margin: '0 2px 14px' }}>{(ride as { kind?: string }).kind === 'delivery' ? 'Collect a paid drinks order and deliver it. Already paid by card.' : <>{ride.passengers || 1} passenger{(ride.passengers || 1) > 1 ? 's' : ''}{ride.for_name ? ` · for ${ride.for_name}` : ''}</>}</div>
        {!passing ? <>
          <button className="btn sun block big" disabled={busy || left <= 0} onClick={onAccept}>{busy ? 'Accepting…' : 'Accept trip'}</button>
          <button className="btn ghost block" style={{ marginTop: 10 }} disabled={busy} onClick={() => setPassing(true)}>Pass to another driver</button>
          {!silent && left > 0 && <button className="link small" style={{ display: 'block', margin: '10px auto 0' }} onClick={() => setSilent(true)}><Icon name="bellOff" size={16} /> Silence the ring</button>}
          <p className="tiny muted" style={{ textAlign: 'center', margin: '10px 0 0' }}>{left > 0 ? `If you don't answer in ${left >= 60 ? `${mmss} minutes` : `${left} seconds`}, it goes to the next nearest driver.` : 'Time is up. It has moved to the next driver.'}</p>
        </> : <>
          <div className="small" style={{ fontWeight: 800, marginBottom: 8 }}>Why are you passing? (optional)</div>
          <div className="chips">{PASS_REASONS.map((r) => <button key={r} onClick={() => onPass(r)}>{r}</button>)}</div>
          <button className="btn ghost block" style={{ marginTop: 10 }} onClick={() => onPass('')}>Just pass it on</button>
          <button className="link small" style={{ display: 'block', margin: '10px auto 0' }} onClick={() => setPassing(false)}>Back</button>
        </>}
      </div>
    </div>
  );
}
