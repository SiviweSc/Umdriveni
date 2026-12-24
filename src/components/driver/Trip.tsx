'use client';
import { clock, freeLeft, waitFee, waitRuleOf, waitedSecs, type WaitRule } from '@/lib/wait';
import { Icon } from '@/components/Icon';
import { useEffect, useState } from 'react';
import { errorText, supabase } from '@/lib/supabase';
import { callFn } from '@/lib/api';
import { memory } from '@/lib/session';
import { money, money2 } from '@/lib/money';
import { initials } from '@/lib/util';
import type { RideFull } from '@/lib/database.types';
import { useToast } from '@/components/Toast';

export type TripRide = RideFull & { pay_status: string; paid_amount: number | null; wallet_applied: number; approach_km?: number };
const discLabel = (r: TripRide) => (r.discount_kind === 'promo' ? `promo ${r.discount_code}` : 'invite reward');
export type Party = { rider_name: string; rider_phone: string; rider_photo: string; for_name: string; for_phone: string };
export type Badge = { first_name: string; photo: string; rating: number | null; ratings: number; trips: number; no_shows: number; face?: string | null; face_at?: string | null; verified?: boolean; id_checked?: boolean };

// the rider's private safety selfie: a short-lived link, only for the driver on (or offered) their trip
const faceCache = new Map<string, string>();
export function useFaceUrl(path?: string | null) {
  const [url, setUrl] = useState<string | null>(path ? faceCache.get(path) ?? null : null);
  useEffect(() => {
    if (!path || faceCache.has(path)) { setUrl(path ? faceCache.get(path) ?? null : null); return; }
    supabase().storage.from('rider-faces').createSignedUrl(path, 3600).then(({ data }) => { if (data?.signedUrl) { faceCache.set(path, data.signedUrl); setUrl(data.signedUrl); } });
  }, [path]);
  return url;
}
/** The rider's safety selfie. Tap it to see it full size (and tap again, or ✕, to close). */
export function RiderFace({ path, className = 'avatar sm photo', caption }: { path?: string | null; className?: string; caption?: string }) {
  const url = useFaceUrl(path);
  const [big, setBig] = useState(false);
  useEffect(() => {
    if (!big) return;
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') setBig(false); };
    addEventListener('keydown', k); return () => removeEventListener('keydown', k);
  }, [big]);
  if (!url) return null;
  return (
    <>
      <button type="button" className="face-btn" onClick={(e) => { e.stopPropagation(); setBig(true); }} aria-label="View the safety selfie full size" title="Tap to view full size">
        <img className={className} src={url} alt="Rider's safety selfie" />
      </button>
      {big && (
        <div className="face-zoom" role="dialog" aria-modal="true" aria-label="Safety selfie" onClick={(e) => { e.stopPropagation(); setBig(false); }}>
          <button type="button" className="face-zoom-x" aria-label="Close" onClick={(e) => { e.stopPropagation(); setBig(false); }}>✕</button>
          <img src={url} alt="Rider's safety selfie, full size" onClick={(e) => e.stopPropagation()} />
          <p>{caption ?? 'Safety selfie'} · tap outside to close</p>
        </div>)}
    </>
  );
}

export function BadgeLine({ b }: { b?: Badge }) {
  if (!b) return null;
  return (
    <>
      {b.verified && <><span style={{ color: '#1D6B3C', fontWeight: 800 }}>✓ Verified{b.id_checked ? ' · ID checked' : ''}</span> · </>}
      {b.rating ? <><span style={{ color: '#B7791F', fontWeight: 800 }}>★ {b.rating}</span> ({b.ratings})</> : <span className="muted">New rider</span>}
      {b.trips ? <> · {b.trips} trip{b.trips > 1 ? 's' : ''}</> : null}
      {b.no_shows ? <> · <span style={{ color: '#B3261E', fontWeight: 800 }}>{b.no_shows} no-show{b.no_shows > 1 ? 's' : ''}</span></> : null}
    </>
  );
}

const CANCEL_REASONS = ['The rider is not at the pickup', "I can't reach the rider", 'Problem with my car', "Can't get to the pickup (road / distance)", 'The rider asked me to cancel'];

/** The trip the driver is doing now: go to pickup → arrived → get paid → start → complete. */
type NavProp = { links: { google: string; waze: string }; open: boolean; onOpen: () => void };
export function TripView({ ride, party, badge, onChange, onRate, unread = 0, onChat, next, nav }: {
  ride: TripRide; party: Party | null; badge?: Badge;
  onChange: (r: TripRide | null) => void; onRate: (rideId: string, name: string, noShow: boolean) => void;
  unread?: number; onChat?: () => void; next?: React.ReactNode;
  /** in-app directions + links to the phone's own map apps (only when there's somewhere to drive to) */ nav?: NavProp;
}) {
  if (ride.kind === 'delivery') return <><DeliveryView ride={ride} onChange={onChange} nav={nav} />{next}</>;
  return <><RideTrip ride={ride} party={party} badge={badge} onChange={onChange} onRate={onRate} unread={unread} onChat={onChat} nav={nav} />{next}</>;
}
function RideTrip({ ride, party, badge, onChange, onRate, unread = 0, onChat, nav }: {
  ride: TripRide; party: Party | null; badge?: Badge;
  onChange: (r: TripRide | null) => void; onRate: (rideId: string, name: string, noShow: boolean) => void;
  unread?: number; onChat?: () => void; nav?: NavProp;
}) {
  const toast = useToast();
  // the rider pays the fare less any discount (Umdriveni pays you that part) and wallet money
  const disc = Number(ride.discount_amount || 0);
  const due = Math.max(0, Number(ride.est_fare) - disc - Number(ride.wallet_applied || 0));
  // the cash typed in is remembered per trip, so it survives closing the app
  const [cashIn, setCashInState] = useState<number>(memory.get(`cash_${ride.id}`, due));
  const setCashIn = (v: number) => { setCashInState(v); memory.set(`cash_${ride.id}`, v); };
  const [busy, setBusy] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  // safety: the rider's 4-digit PIN, needed to start the trip when the office has it switched on
  const [pinOn, setPinOn] = useState(false);
  const [pin, setPin] = useState('');
  const [rule, setRule] = useState<WaitRule>({ free: 3, perMin: 0, max: 40 });
  useEffect(() => {
    supabase().from('settings').select('pickup_pin, wait_free_min, wait_per_min, wait_max').eq('id', 1).maybeSingle().then(({ data }) => {
      const d = data as { pickup_pin?: boolean; wait_free_min?: number; wait_per_min?: number; wait_max?: number } | null;
      setPinOn(!!d?.pickup_pin); setRule(waitRuleOf(d));
    });
  }, []);
  // waiting fee: a clock while the driver waits at pickup
  const [now, setNow] = useState(Date.now());
  useEffect(() => { if (ride.status !== 'arrived') return; const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t); }, [ride.status]);
  const wf = ride.kind === 'delivery' ? 0 : ride.status === 'arrived' ? waitFee(ride.arrived_at, rule, now) : Number(ride.wait_fee || 0);
  const p = party ?? { rider_name: '', rider_phone: '', rider_photo: '', for_name: '', for_phone: '' };
  const name = p.for_name || p.rider_name || 'Rider', phone = p.for_phone || p.rider_phone;
  const cardPending = ride.payment_method === 'card' && due > 0 && ride.pay_status !== 'paid';
  const cash = ride.payment_method === 'cash' && due > 0;
  // money the rider still owes from an earlier trip (a waiting fee put on their account): collected in cash now
  const [owes, setOwes] = useState(0);
  useEffect(() => {
    if (ride.status === 'in_progress') return;
    supabase().rpc('ride_rider_owes', { p_ride: ride.id }).then(({ data }) => setOwes(Number(data) || 0));
  }, [ride.id, ride.status]);
  // card trips: if the rider has no cash for the waiting fee, it can go on their account (only if they don't owe already)
  const prepaid = ride.payment_method === 'card' && due > 0 && ride.pay_status === 'paid';
  const [onAcc, setOnAcc] = useState(false);
  const canAcc = prepaid && wf > 0 && owes <= 0;
  const acc = canAcc && onAcc;
  const extra = ride.status === 'arrived' ? (acc ? 0 : wf) + owes : 0; // cash on top of the fare: waiting fee + what they owe
  const dueAll = (cash ? due : 0) + extra; // cash to collect before starting
  useEffect(() => { if (cash && ride.status === 'arrived' && cashIn < dueAll) setCashIn(dueAll); }, [dueAll]); // eslint-disable-line react-hooks/exhaustive-deps
  const change = cash ? Math.max(0, Math.round((cashIn - dueAll) * 100) / 100) : 0;
  const target = ride.status === 'in_progress' ? { lat: ride.dropoff_lat, lng: ride.dropoff_lng } : { lat: ride.pickup_lat, lng: ride.pickup_lng };
  const stops = ride.stops ?? [];
  const via = ride.status === 'in_progress' && stops.length ? `&waypoints=${stops.map((x) => `${x.lat},${x.lng}`).join('%7C')}` : '';
  const navUrl = `https://www.google.com/maps/dir/?api=1&destination=${target.lat},${target.lng}${via}&travelmode=driving`;
  const stopCash = +(ride.stop_cash_due ?? 0);
  const next: [string, string] = ride.status === 'accepted' ? ['arrived', "I've arrived"] : ride.status === 'arrived' ? ['start', cash ? 'Cash received · Start trip' : 'Start trip'] : ['completed', 'Complete trip'];

  async function go() {
    setBusy(true);
    const sb = supabase();
    let res;
    if (next[0] === 'start') {
      if (pinOn && !/^\d{4}$/.test(pin)) { setBusy(false); return toast(`Ask ${name.split(' ')[0]} for the 4-digit PIN in their app`, true); }
      if (cash && cashIn < dueAll) { setBusy(false); return toast(`Collect at least ${money2(dueAll)} before starting`, true); }
      const waitNote = wf > 0 || owes > 0 ? ` (fare ${money(due)}${wf > 0 ? ` + ${money2(wf)} waiting fee` : ''}${owes > 0 ? ` + ${money2(owes)} owed from an earlier trip` : ''})` : '';
      if (cash && !confirm(`You received ${money2(cashIn)} cash for ${money2(dueAll)}${waitNote}${change > 0 ? `.\n\n${money2(change)} change will go to the rider's Umdriveni wallet` : ''}.\n\nStart the trip?`)) { setBusy(false); return; }
      if (!cash && extra > 0 && !confirm(`Collect ${money2(extra)} in cash from the rider${owes > 0 ? ` (${acc || !wf ? '' : `${money2(wf)} waiting fee + `}${money2(owes)} owed from an earlier trip)` : ' (waiting fee)'}.\n\nGot it? Start the trip?`)) { setBusy(false); return; }
      if (acc && !confirm(`The ${money2(wf)} waiting fee goes on ${name.split(' ')[0]}'s account. They pay it on their next trip, and you get your share then.\n\nStart the trip?`)) { setBusy(false); return; }
      res = await sb.rpc('start_trip', { p_ride_id: ride.id, p_cash_received: cash ? cashIn : extra > 0 ? extra : null, ...(pinOn ? { p_pin: pin } : {}), ...(acc ? { p_wait_on_account: true } : {}) });
    } else res = await sb.rpc('advance_ride', { p_ride_id: ride.id, p_status: next[0] });
    setBusy(false);
    if (res.error) return toast(errorText(res.error), true);
    const r = res.data as TripRide & { driver_earnings: number; change_credit: number };
    memory.set(`cash_${ride.id}`, null);
    if (r.status === 'completed') { toast(`Trip complete: you earned ${money2(r.driver_earnings)}`); onChange(null); onRate(r.id, p.rider_name, false); return; }
    if (r.status === 'in_progress') toast(r.change_credit > 0 ? `Trip started · ${money2(r.change_credit)} change sent to the rider's wallet` : 'Trip started');
    onChange({ ...ride, ...r });
  }
  async function check() {
    try { const d = await callFn<{ pay_status: string; paid_amount: number | null }>('payfast', { action: 'verify', ride_id: ride.id }); onChange({ ...ride, ...d }); toast(d.pay_status === 'paid' ? 'Card payment received' : 'Not paid yet', d.pay_status !== 'paid'); }
    catch (e) { toast(errorText(e), true); }
  }
  async function cancel(reason: string) {
    const { error } = await supabase().rpc('cancel_ride', { p_ride_id: ride.id, p_reason: reason });
    if (error) return toast(errorText(error), true);
    setCancelling(false); memory.set(`cash_${ride.id}`, null);
    const waited = ride.status === 'arrived';
    onChange(null);
    if (waited) onRate(ride.id, p.rider_name, true);
  }

  const chips = [...new Set([dueAll, 50, 100, 200].filter((n) => n >= dueAll))].slice(0, 4);
  const freeSecs = freeLeft(ride.arrived_at, rule, now);
  return (
    <>
      <span className={`pill ${ride.status === 'in_progress' ? 'green' : 'blue'}`}><span className="dot" />{ride.status === 'accepted' ? 'Go to pickup' : ride.status === 'arrived' ? 'Waiting for rider' : 'Trip in progress'}</span>
      <div className="driver-card" style={{ marginTop: 14 }}>
        {badge?.face && !ride.for_name ? <RiderFace path={badge.face} className="rider-face" /> : p.rider_photo && !ride.for_name ? <img className="avatar photo" src={p.rider_photo} alt="" /> : <div className="avatar">{initials(name)}</div>}
        <div className="grow"><b>{name}</b><div className="small muted">{phone}</div>
          {p.for_name && <div className="tiny muted" style={{ marginTop: 2 }}>Booked by {p.rider_name} · {p.rider_phone}</div>}
          {badge && <div className="tiny" style={{ marginTop: 3 }}><BadgeLine b={badge} /></div>}</div>
        {phone && <a className="circle green" href={`tel:${phone}`} aria-label="Call passenger"><Icon name="phone" /></a>}
        {onChat && <button className="circle green chat-btn" onClick={onChat} aria-label="Message passenger"><Icon name="chat" />{unread > 0 && <span className="badge">{unread}</span>}</button>}
      </div>
      {badge?.face && !ride.for_name ? <p className="tiny" style={{ margin: '6px 2px 0' }}><b>Safety selfie:</b> check this is the person getting in. If it isn&apos;t, don&apos;t start the trip and call the office.</p>
        : p.rider_photo && !ride.for_name && <p className="tiny muted" style={{ margin: '6px 2px 0' }}>Check the rider matches their photo before they get in.</p>}
      <div style={{ marginTop: 14 }}>
        <div className="kv"><span>Pickup</span><b>{ride.pickup_address}</b></div>
        {stops.map((x, i) => <div key={i} className="kv"><span>Stop {i + 1}</span><b>{x.address}{x.added === 'trip' ? <span className="tiny muted"> · added during the trip</span> : ''}</b></div>)}
        <div className="kv"><span>Drop-off</span><b>{ride.dropoff_address}</b></div>
        <div className="kv"><span>Passengers</span><b>{ride.passengers || 1}</b></div>
        <div className="kv"><span>{ride.payment_method === 'cash' ? 'Fare (cash)' : 'Fare (fixed, paid upfront)'}</span><b>{money(ride.est_fare)}</b></div>
        {disc > 0 && <div className="kv"><span>Rider discount ({discLabel(ride)})</span><b>−{money(disc)} · paid by Umdriveni</b></div>}
      </div>
      {disc > 0 && <p className="tiny muted" style={{ margin: '6px 2px 0' }}>You still earn on the full {money(ride.est_fare)}. The {money(disc)} discount comes off Umdriveni&apos;s share, not yours.</p>}
      {+(ride.tip_amount ?? 0) > 0 && <div className="tip-card" style={{ marginTop: 10 }}><div className="row" style={{ gap: 10 }}><span className="tip-ic">💚</span><div className="grow"><b>Tip from {name.split(' ')[0]}: {money(+ride.tip_amount!)} cash</b><div className="tiny muted">All yours: Umdriveni takes nothing from tips. Collect it from the rider.</div></div></div></div>}
      {ride.status !== 'in_progress' && (!due
        ? <div className="pay-panel ok"><Icon name="shield" size={22} /><div><b>Nothing to collect</b><div className="small">Covered by the rider&apos;s wallet{disc > 0 ? ' and discount' : ''}.</div></div></div>
        : ride.payment_method === 'card'
          ? (ride.pay_status === 'paid'
            ? <div className="pay-panel ok"><Icon name="shield" size={22} /><div><b>Paid by card ✓ {money(ride.paid_amount ?? due)}</b><div className="small">Don&apos;t take cash for this trip.</div></div></div>
            : <div className="pay-panel due"><Icon name="card" size={22} /><div className="grow"><b>Waiting for card payment · {money(due)}</b><div className="small">The rider pays in their app. You can start once it&apos;s paid. If their card doesn&apos;t work, they can switch to cash.</div>
                <button className="link small" style={{ marginTop: 6 }} onClick={check}>Check payment</button></div></div>)
          : <div className={`pay-panel ${ride.status === 'arrived' ? 'due' : ''}`}><Icon name="cash" size={22} /><div className="grow"><b>Collect {money2(ride.status === 'arrived' ? dueAll : due)} cash before you start</b>
              {ride.status === 'arrived' && (wf > 0 || owes > 0) && <div className="tiny">Fare {money(due)}{wf > 0 ? ` + ${money2(wf)} waiting fee` : ''}{owes > 0 ? ` + ${money2(owes)} the rider owes from an earlier trip` : ''}</div>}
              {Number(ride.wallet_applied) > 0 && <div className="tiny">{money2(ride.wallet_applied)} already paid from the rider&apos;s wallet.</div>}
              {ride.status === 'arrived' && <>
                <div className="small" style={{ marginTop: 8, fontWeight: 700 }}>Cash you received</div>
                <div className="cash-row"><span className="r">R</span><input className="input" type="number" inputMode="decimal" min={due} step={1} value={cashIn} onChange={(e) => setCashIn(Number(e.target.value) || 0)} aria-label="Cash received" /></div>
                <div className="chips" style={{ marginTop: 6 }}>{chips.map((n) => <button key={n} type="button" className={cashIn === n ? 'on' : ''} onClick={() => setCashIn(n)}>{n === dueAll ? 'Exact' : `R${n}`}</button>)}</div>
                {change > 0 && <div className="notice" style={{ marginTop: 8 }}>No change? <b>{money2(change)}</b> goes to the rider&apos;s Umdriveni wallet (they confirm it). You keep the cash, so it&apos;s added to what you hand over to Umdriveni. Give change in cash if you can.</div>}
              </>}
            </div></div>)}
      {ride.status === 'arrived' && rule.perMin > 0 && <div className={`wait-panel ${wf > 0 ? 'on' : ''}`}>
        <Icon name="clock" size={20} />
        <div className="grow"><b>{freeSecs > 0 ? `Free waiting: ${clock(freeSecs)} left` : `Waiting fee: ${money2(wf)}${wf >= rule.max ? ' (maximum)' : ''}`}</b>
          <div className="tiny">Waited {clock(waitedSecs(ride.arrived_at, now))}. The first {rule.free} minutes are free, then {money2(rule.perMin)} a minute{rule.max ? ` (up to ${money(rule.max)})` : ''}. {ride.payment_method === 'card' && due > 0 ? 'The fee is paid to you in cash.' : 'It\'s added to the cash you collect.'}</div></div>
      </div>}
      {ride.status === 'arrived' && !cash && extra > 0 && <div className="notice" style={{ marginTop: 8 }}>Collect <b>{money2(extra)}</b> in cash before you start{owes > 0 ? <>: {!acc && wf > 0 ? `${money2(wf)} waiting fee and ` : ''}{money2(owes)} the rider owes for waiting on an earlier trip (it&apos;s on their app too)</> : ' (waiting fee)'}.</div>}
      {ride.status === 'arrived' && canAcc && (
        <label className="acc-toggle">
          <input type="checkbox" checked={onAcc} onChange={(e) => setOnAcc(e.target.checked)} />
          <span><b>Rider has no cash: add the {money2(wf)} to their account</b>
            <span className="tiny">They pay it on their next trip. Your share shows on your statement as soon as they pay it.</span></span>
        </label>)}
      {ride.status === 'arrived' && acc && <div className="pay-panel ok" style={{ marginTop: 8 }}><Icon name="shield" size={22} /><div><b>Nothing to collect</b><div className="small">The waiting fee goes on the rider&apos;s account.</div></div></div>}
      {pinOn && ride.status === 'arrived' && (
        <div className="pin-entry">
          <label htmlFor="pin" className="small" style={{ fontWeight: 800 }}>Rider&apos;s pickup PIN</label>
          <div className="tiny muted">Ask {name.split(' ')[0]} for the 4 digits in their app{p.for_name ? ' (the person who booked sent it to them)' : ''}. It makes sure you have the right rider.</div>
          <input id="pin" className="input pin-input" inputMode="numeric" autoComplete="one-time-code" maxLength={4} placeholder="••••" value={pin} onChange={(e) => setPin(e.target.value.replace(/\D/g, '').slice(0, 4))} />
        </div>
      )}
      {ride.status === 'in_progress' && stopCash > 0 && <div className="notice warn" style={{ marginTop: 12 }}><b>Collect {money2(stopCash)} more cash at the drop-off.</b> The rider added a stop during the trip, so the fare went up to {money(ride.est_fare)}.</div>}
      {nav ? <NavButtons nav={nav} to={ride.status === 'in_progress' ? (stops.length ? `drop-off via ${stops.length} stop${stops.length > 1 ? 's' : ''}` : 'drop-off') : 'pickup'} />
        : <a className="btn ghost block" style={{ marginTop: 14 }} href={navUrl} target="_blank" rel="noopener">Open in Google Maps</a>}
      <button className={`btn ${next[0] === 'completed' ? 'green' : 'sun'} block`} style={{ marginTop: 10 }} disabled={busy || (next[0] === 'start' && cardPending)} onClick={go}>{next[1]}</button>
      {ride.status !== 'in_progress' && <button className="btn ghost block" style={{ marginTop: 10, color: 'var(--red)' }} onClick={() => setCancelling(true)}>{ride.status === 'arrived' ? "Rider didn't show up / cancel" : 'Cancel trip'}</button>}
      {cancelling && <CancelSheet onClose={() => setCancelling(false)} onPick={cancel} />}
    </>
  );
}

function CancelSheet({ onClose, onPick }: { onClose: () => void; onPick: (reason: string) => void }) {
  const [r, setR] = useState('');
  const [more, setMore] = useState('');
  return (
    <div className="overlay" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <form className="menu" onSubmit={(e) => { e.preventDefault(); if (!r) return; if (r === 'Other' && !more.trim()) return; onPick(r === 'Other' ? more.trim() : more.trim() ? `${r} (${more.trim()})` : r); }}>
        <h3 style={{ fontSize: 20 }}>Why are you cancelling?</h3>
        <p className="small muted" style={{ margin: '4px 0 12px' }}>This helps us improve Umdriveni and lets the rider know.</p>
        <div className="reasons">{[...CANCEL_REASONS, 'Other'].map((x) => <label key={x} className="reason"><input type="radio" name="r" checked={r === x} onChange={() => setR(x)} /><span>{x}</span></label>)}</div>
        <textarea className="input" rows={2} placeholder="Tell us more (optional, required for Other)" style={{ marginTop: 10, resize: 'none' }} value={more} onChange={(e) => setMore(e.target.value)} />
        <button className="btn red block" style={{ marginTop: 14 }} disabled={!r || (r === 'Other' && !more.trim())}>Cancel trip</button>
        <button type="button" className="btn ghost block" style={{ marginTop: 8 }} onClick={onClose}>Keep the trip</button>
      </form>
    </div>
  );
}

/** The driver rates the rider after a trip, or reports a no-show. */
export function RateRider({ rideId, name, noShow, onClose }: { rideId: string; name: string; noShow: boolean; onClose: () => void }) {
  const toast = useToast();
  const [stars, setStars] = useState(noShow ? 1 : 5);
  const [flag, setFlag] = useState<string | null>(noShow ? 'no_show' : null);
  const [comment, setComment] = useState('');
  async function save() {
    const { error } = await supabase().rpc('rate_rider', { p_ride_id: rideId, p_rating: stars, p_flag: flag, p_comment: comment.trim() || null });
    if (error) return toast(errorText(error), true);
    toast('Thanks: rating saved'); onClose();
  }
  return (
    <div className="overlay">
      <div className="menu">
        <h3 style={{ fontSize: 20 }}>{noShow ? 'What happened?' : `Rate ${(name || 'the rider').split(' ')[0]}`}</h3>
        <p className="small muted" style={{ margin: '4px 0 12px' }}>Ratings help other drivers know who is serious about their ride.</p>
        <div className="stars">{[1, 2, 3, 4, 5].map((n) => <button key={n} type="button" className={stars >= n ? 'on' : ''} onClick={() => setStars(n)} aria-label={`${n} star${n > 1 ? 's' : ''}`}>★</button>)}</div>
        <div className="chips" style={{ marginTop: 12 }}>
          {[['no_show', "Didn't show up"], ['not_serious', 'Not a real request / testing'], ['rude', 'Rude or unsafe'], ['other', 'Other problem']].map(([k, l]) => (
            <button key={k} type="button" className={flag === k ? 'on' : ''} onClick={() => setFlag(flag === k ? null : k!)}>{l}</button>
          ))}
        </div>
        <textarea className="input" rows={2} maxLength={500} style={{ marginTop: 12 }} value={comment} onChange={(e) => setComment(e.target.value)}
          placeholder={stars <= 3 || flag ? 'Tell the office what happened (optional)' : 'Comment for the office (optional)'} />
        <button className="btn block" style={{ marginTop: 16 }} onClick={save}>Save rating</button>
        <button className="btn ghost block" style={{ marginTop: 8 }} onClick={onClose}>Skip</button>
      </div>
    </div>
  );
}

type Delivery = { order_id: string; code: string; items: { name: string; size: string | null; qty: number; is_alcohol: boolean }[]; has_alcohol: boolean; note: string | null; shop: string; shop_whatsapp: string | null; customer: string; phone: string | null; status: string };
/** A drinks delivery: collect at the shop, bring it to the customer, check ID for alcohol. Already paid by card: never take cash. */
/** Directions in the app (reopens the banner) + the phone's own map apps. */
function NavButtons({ nav, to }: { nav: NavProp; to: string }) {
  return (
    <div className="nav-btns">
      {!nav.open && <button className="btn block" onClick={nav.onOpen}>Directions to {to}</button>}
      <div className="row" style={{ gap: 8 }}>
        <a className="btn ghost grow" href={nav.links.google} target="_blank" rel="noopener">Google Maps</a>
        <a className="btn ghost grow" href={nav.links.waze} target="_blank" rel="noopener">Waze</a>
      </div>
    </div>
  );
}

function DeliveryView({ ride, onChange, nav: navP }: { ride: TripRide; onChange: (r: TripRide | null) => void; nav?: NavProp }) {
  const toast = useToast();
  const [d, setD] = useState<Delivery | null>(null);
  const [busy, setBusy] = useState(false);
  const [idOk, setIdOk] = useState(false);
  const [failing, setFailing] = useState(false);
  useEffect(() => { supabase().rpc('delivery_details', { p_ride: ride.id }).then(({ data }) => setD(data as Delivery | null)); }, [ride.id]);
  const going = ride.status === 'in_progress';
  const target = going ? { lat: ride.dropoff_lat, lng: ride.dropoff_lng } : { lat: ride.pickup_lat, lng: ride.pickup_lng };
  const nav = `https://www.google.com/maps/dir/?api=1&destination=${target.lat},${target.lng}&travelmode=driving`;
  const first = (d?.customer ?? 'the customer').split(' ')[0];

  async function step() {
    setBusy(true);
    const sb = supabase();
    const res = ride.status === 'accepted' ? await sb.rpc('advance_ride', { p_ride_id: ride.id, p_status: 'arrived' })
      : ride.status === 'arrived' ? await sb.rpc('start_trip', { p_ride_id: ride.id, p_cash_received: null })
      : await sb.rpc('finish_delivery', { p_ride: ride.id, p_id_checked: idOk });
    setBusy(false);
    if (res.error) return toast(errorText(res.error), true);
    const r = res.data as TripRide & { driver_earnings: number };
    if (r.status === 'completed') { toast(`Delivered: you earned ${money2(r.driver_earnings)}`); onChange(null); return; }
    toast(r.status === 'in_progress' ? `On your way to ${first}` : `Tell ${d?.shop ?? 'the shop'} you're here for order #${d?.code ?? ''}`);
    onChange({ ...ride, ...r });
  }
  async function failed(reason: string) {
    setBusy(true);
    const { data, error } = await supabase().rpc('delivery_failed', { p_ride: ride.id, p_reason: reason });
    setBusy(false); setFailing(false);
    if (error) return toast(errorText(error), true);
    toast(`Take the drinks back to ${d?.shop ?? 'the shop'}. You still earned ${money2((data as { driver_earnings: number }).driver_earnings)}`);
    onChange(null);
  }
  return (
    <>
      <span className={`pill ${going ? 'green' : 'blue'}`}><span className="dot" />{ride.status === 'accepted' ? `Go to ${ride.pickup_address}` : ride.status === 'arrived' ? 'Collect the order' : `Deliver to ${first}`}</span>
      <div className="deliv-card">
        <div className="row between"><b>🍹 Drinks delivery · #{d?.code ?? '…'}</b>{d?.has_alcohol && <span className="age18">ID 18+</span>}</div>
        <ul className="deliv-items">{(d?.items ?? []).map((i, k) => <li key={k}><b>{i.qty}×</b> {i.name}{i.size ? ` (${i.size})` : ''}</li>)}</ul>
        {d?.note && <div className="small" style={{ marginTop: 6 }}><b>Note:</b> {d.note}</div>}
        <div className="pay-panel ok" style={{ marginTop: 10 }}><Icon name="shield" size={20} /><div><b>Paid by card ✓</b><div className="small">Don&apos;t take any money. You earn your usual share of the {money2(Number(ride.est_fare))} delivery fee.</div></div></div>
      </div>
      <div style={{ marginTop: 12 }}>
        <div className="kv"><span>Collect at</span><b>{ride.pickup_address}</b></div>
        <div className="kv"><span>Deliver to</span><b>{d?.customer ?? ''} · {ride.dropoff_address}</b></div>
        {d?.phone && <div className="kv"><span>Customer</span><b><a href={`tel:${d.phone}`}>{d.phone}</a></b></div>}
      </div>
      {going && d?.has_alcohol && <label className="check18" style={{ marginTop: 12 }}><input type="checkbox" checked={idOk} onChange={(e) => setIdOk(e.target.checked)} />
        <span><b>I checked {first}&apos;s ID: 18 or older.</b> No ID or under 18? Don&apos;t hand over the alcohol: tap &quot;Couldn&apos;t deliver&quot;.</span></label>}
      {navP ? <NavButtons nav={navP} to={going ? (first ?? 'the customer') : 'pickup'} /> : <a className="btn ghost block" style={{ marginTop: 14 }} href={nav} target="_blank" rel="noopener">Open in Google Maps</a>}
      <button className={`btn ${going ? 'green' : 'sun'} block`} style={{ marginTop: 10 }} disabled={busy || (going && !!d?.has_alcohol && !idOk)} onClick={step}>
        {ride.status === 'accepted' ? `I'm at ${ride.pickup_address}` : ride.status === 'arrived' ? 'Collected · start delivery' : 'Delivered'}</button>
      {going && <button className="btn ghost block" style={{ marginTop: 10, color: 'var(--red)' }} disabled={busy} onClick={() => setFailing(true)}>Couldn&apos;t deliver</button>}
      {failing && <div className="overlay" onClick={(e) => e.target === e.currentTarget && setFailing(false)}><div className="menu">
        <h3>Why couldn&apos;t you deliver?</h3>
        <p className="small muted">The drinks go back to {ride.pickup_address}. You still earn the delivery.</p>
        {[d?.has_alcohol ? 'No ID / under 18' : null, 'Nobody at the address', "Customer didn't answer the phone", 'Customer refused the order'].filter(Boolean).map((r) =>
          <button key={r!} className="btn ghost block" style={{ marginTop: 8 }} onClick={() => failed(r!)}>{r}</button>)}
        <button className="btn block" style={{ marginTop: 12 }} onClick={() => setFailing(false)}>Back</button>
      </div></div>}
    </>
  );
}
