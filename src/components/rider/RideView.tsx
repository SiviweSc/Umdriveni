'use client';
import { Icon } from '@/components/Icon';
import { useEffect, useState } from 'react';
import { errorText, supabase } from '@/lib/supabase';
import { HELP_WA } from '@/lib/help';
import { STATUS_LABEL, initials, waLink } from '@/lib/util';
import { money, money2, when } from '@/lib/money';
import type { Profile, Ride } from '@/lib/database.types';
import { discLabel, etaMins, rideDisc, rideDue, CANCEL_REASONS } from '@/lib/rider';
import { payByCard, verifyPayment } from '@/lib/pay';
import { STATUS_PILL } from '@/components/ui';
import { useToast } from '@/components/Toast';

export type Party = { driver_name?: string | null; driver_phone?: string | null; car?: string | null; plate?: string | null; color?: string | null; driver_lat?: number | null; driver_lng?: number | null; driver_photo?: string | null };
export interface ChangeTx { id: string; amount: number; note: string | null }

const tripLink = (token?: string | null) => `https://www.umdriveni.app/?trip=${token ?? ''}`;
const supportText = (r: Ride, p: Profile) => `Hi Umdriveni, I'm waiting for a car. Trip ${String(r.id).slice(0, 8).toUpperCase()}: ${r.pickup_address} → ${r.dropoff_address}. ${p.full_name}${p.phone ? `, ${p.phone}` : ''}`;

/** Change a driver put in the rider's wallet, waiting for the rider to confirm. */
export function ChangeCards({ list, onDone }: { list: ChangeTx[]; onDone: () => void }) {
  const toast = useToast();
  const answer = async (tx: ChangeTx, ok: boolean) => {
    const { error } = await supabase().rpc('confirm_change', { p_tx_id: tx.id, p_ok: ok });
    if (error) return toast(errorText(error), true);
    toast(ok ? 'Added to your Umdriveni wallet' : 'Thanks. The Umdriveni office will look into it');
    onDone();
  };
  return <>{list.map((tx) => (
    <div key={tx.id} className="change-card">
      <div className="row" style={{ gap: 12, alignItems: 'flex-start' }}><span className="ic"><Icon name="wallet" /></span>
        <div className="grow"><b>{money2(tx.amount)} change for your wallet</b><div className="small" style={{ marginTop: 2 }}>{tx.note}. Is that right?</div></div></div>
      <div className="grid2" style={{ marginTop: 10 }}><button className="btn sm green" onClick={() => answer(tx, true)}>Yes, add it</button><button className="btn sm ghost" onClick={() => answer(tx, false)}>That&apos;s not right</button></div>
    </div>))}</>;
}

/** "Why are you cancelling?" */
export function CancelSheet({ onCancel, onKeep }: { onCancel: (reason: string) => void; onKeep: () => void }) {
  const toast = useToast();
  const [r, setR] = useState(''), [more, setMore] = useState('');
  const submit = () => {
    if (!r) return toast('Please choose a reason', true);
    if (r === 'Other' && !more.trim()) return toast('Please tell us why', true);
    onCancel(r === 'Other' ? more.trim() : more.trim() ? `${r} (${more.trim()})` : r);
  };
  return (
    <div className="overlay" onClick={(e) => e.target === e.currentTarget && onKeep()}>
      <div className="menu">
        <h3 style={{ fontSize: 20 }}>Why are you cancelling?</h3>
        <p className="small muted" style={{ margin: '4px 0 12px' }}>This helps us improve Umdriveni and lets your driver know.</p>
        <div className="reasons">{[...CANCEL_REASONS, 'Other'].map((x) => <label key={x} className="reason"><input type="radio" name="r" checked={r === x} onChange={() => setR(x)} /><span>{x}</span></label>)}</div>
        <textarea className="input" rows={2} value={more} onChange={(e) => setMore(e.target.value)} placeholder="Tell us more (optional, required for Other)" style={{ marginTop: 10, resize: 'none' }} />
        <button className="btn red block" style={{ marginTop: 14 }} onClick={submit}>Cancel ride</button>
        <button className="btn ghost block" style={{ marginTop: 8 }} onClick={onKeep}>Keep my ride</button>
      </div>
    </div>
  );
}

/** The ride the rider booked: finding a driver → on the way → arrived → on the trip → arrived / cancelled. */
export function RideView({ ride, party, profile, payFn, unread, changes, onRide, onChat, onHelp, onDone, onChanges }: {
  ride: Ride; party: Party | null; profile: Profile; payFn: 'payfast' | 'yoco'; unread: number; changes: ChangeTx[];
  onRide: (r: Ride) => void; onChat: () => void; onHelp: () => void; onDone: () => void; onChanges: () => void;
}) {
  const toast = useToast();
  const sb = supabase();
  const r = ride, disc = rideDisc(r), due = rideDue(r), w = +r.wallet_applied || 0;
  const [cancelling, setCancelling] = useState(false);
  const [payBusy, setPayBusy] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [, tick] = useState(0);
  useEffect(() => { const t = setInterval(() => tick((n) => n + 1), 30000); return () => clearInterval(t); }, []);
  const paidHow = () => {
    const main = r.payment_method === 'card' ? `Card (${payFn === 'yoco' ? 'Yoco' : 'PayFast'})` : 'Cash at pickup';
    return (w ? `${main} + ${money2(w)} wallet` : main) + (disc ? ` · ${money(disc)} off (${discLabel(r)})` : '');
  };

  const cancel = async (reason: string) => {
    setCancelling(false);
    const { data, error } = await sb.rpc('cancel_ride', { p_ride_id: r.id, p_reason: reason });
    if (error) return toast(errorText(error), true);
    onRide(data as Ride);
  };
  const pay = async () => {
    setPayBusy(true);
    try {
      const res = await payByCard(r.id, payFn);
      if (res.result === 'cancelled') toast('Payment cancelled. You can try again or switch to cash.', true);
      if (res.result === 'paid') {
        setConfirming(true); toast('Payment successful. Your driver can start the trip.');
        for (let i = 0; i < 20; i++) {
          const v = await verifyPayment(r.id, payFn);
          if (v.pay_status === 'paid') { onRide({ ...r, ...v } as Ride); break; }
          await new Promise((ok) => setTimeout(ok, 3000));
        }
        setConfirming(false);
      }
    } catch (e) { toast(errorText(e), true); }
    setPayBusy(false);
  };
  const check = async () => { const v = await verifyPayment(r.id, payFn); if (v.pay_status) onRide({ ...r, ...v } as Ride); toast(v.pay_status === 'paid' ? 'Payment received. Thank you!' : 'Not paid yet. If you were charged, it can take a minute to show.', v.pay_status !== 'paid'); };
  const toCash = async () => { const { data, error } = await sb.rpc('switch_to_cash', { p_ride_id: r.id }); if (error) return toast(errorText(error), true); onRide(data as Ride); toast('Switched to cash. Pay your driver at pickup'); };

  if (r.status === 'completed') return <Completed r={r} party={party} paidHow={paidHow()} changes={changes} onChanges={onChanges} onChat={onChat} onDone={onDone} onRide={onRide} />;
  if (r.status === 'cancelled') return <>
    <h2>Ride cancelled</h2>
    <p className="muted">{r.cancelled_by === 'system' ? 'No driver was available in time. Please try again.' : `This ride was cancelled${r.cancelled_by ? ` by the ${r.cancelled_by}` : ''}.`}</p>
    {r.cancel_reason && r.cancelled_by !== 'system' && <div className="notice" style={{ margin: '10px 0 0' }}>Reason: {r.cancel_reason}</div>}
    {r.cancelled_by === 'system' && <a className="btn wa block" style={{ marginTop: 12 }} target="_blank" rel="noopener" href={waLink(HELP_WA, supportText(r, profile))}>WhatsApp Umdriveni to arrange a car</a>}
    <button className="btn block" style={{ marginTop: 14 }} onClick={onDone}>Book another ride</button>
  </>;

  const idx = ['requested', 'accepted', 'arrived', 'in_progress'].indexOf(r.status);
  const eta = party?.driver_lat != null && party.driver_lng != null && ['accepted', 'in_progress'].includes(r.status)
    ? `ETA ${etaMins({ lat: party.driver_lat, lng: party.driver_lng }, r.status === 'accepted' ? { lat: r.pickup_lat, lng: r.pickup_lng } : { lat: r.dropoff_lat, lng: r.dropoff_lng })} min ${r.status === 'accepted' ? 'away' : 'to drop-off'}` : '';
  const wl = <>{disc > 0 && <div className="tiny" style={{ marginTop: 2 }}>{money(disc)} off ({discLabel(r)}).</div>}{w > 0 && <div className="tiny" style={{ marginTop: 2 }}>{money2(w)} already paid from your wallet.</div>}</>;
  let payPanel = null;
  if (r.status === 'in_progress') payPanel = <div className="pay-panel ok"><Icon name="shield" size={22} /><div><b>Trip paid</b><div className="small">{paidHow()}</div></div></div>;
  else if (!due) payPanel = <div className="pay-panel ok"><Icon name="shield" size={22} /><div><b>Nothing to pay at pickup</b><div className="small">Covered by your {[w && 'wallet', disc && 'discount'].filter(Boolean).join(' and ')}.</div></div></div>;
  else if (r.payment_method === 'card') {
    if (r.pay_status === 'paid') payPanel = <div className="pay-panel ok"><Icon name="shield" size={22} /><div><b>Paid by card ✓</b><div className="small">Your driver can start the trip as soon as you&apos;re in.</div>{wl}</div></div>;
    else if (confirming) payPanel = <div className="pay-panel ok"><Icon name="shield" size={22} /><div className="grow"><b>Card payment received</b><div className="small">{payFn === 'yoco' ? 'Yoco' : 'PayFast'} is confirming it. This takes a few seconds.</div><button className="link small" style={{ marginTop: 6 }} onClick={check}>Check now</button></div></div>;
    else if (r.status === 'requested') payPanel = <div className="pay-panel"><Icon name="card" size={22} /><div><b>Pay {money(due)} by card</b><div className="small">As soon as a driver accepts, before the trip starts.</div>{wl}</div></div>;
    else payPanel = <div className="pay-panel due"><div className="row" style={{ gap: 12 }}><Icon name="card" size={22} /><div className="grow"><b>Pay {money(due)} now</b><div className="small">Your driver can&apos;t start the trip until it&apos;s paid.</div>{wl}</div></div>
      <button className="btn sun block" style={{ marginTop: 10 }} disabled={payBusy} onClick={pay}>{payBusy ? 'Opening secure payment…' : `Pay ${money(due)} by card`}</button>
      {r.pay_status === 'pending' && <button className="btn ghost block" style={{ marginTop: 8 }} onClick={check}>I&apos;ve paid. Check again</button>}
      <button className="link small" style={{ marginTop: 8 }} onClick={toCash}>Card not working? Pay cash instead</button></div>;
  } else payPanel = <div className={`pay-panel ${r.status === 'arrived' ? 'due' : ''}`}><Icon name="cash" size={22} /><div><b>Have {money(due)} cash ready</b><div className="small">Pay your driver at pickup, before the trip starts. If they don&apos;t have change, the change goes to your Umdriveni wallet.</div>{wl}</div></div>;

  const share = r.for_name
    ? `Hi ${r.for_name}, I've booked you an Umdriveni ride from ${r.pickup_address} to ${r.dropoff_address}. ${r.payment_method === 'cash' ? `Pay the driver ${money(due)} cash at pickup. ` : 'It is already paid. '}Track your driver live here: ${tripLink(r.share_token)}`
    : `I'm on an Umdriveni ride from ${r.pickup_address} to ${r.dropoff_address}. Follow my trip live: ${tripLink(r.share_token)}`;
  return <>
    <span className={`pill ${STATUS_PILL[r.status]}`}><span className="dot" />{STATUS_LABEL[r.status]}</span>
    <div className="steps">{[0, 1, 2, 3].map((i) => <span key={i} className={i <= idx ? 'on' : ''} />)}</div>
    <h2 style={{ marginTop: 10 }}>{r.status === 'requested' ? 'Looking for a nearby car…' : r.status === 'arrived' ? 'Your driver is outside' : r.status === 'in_progress' ? 'Enjoy the ride' : 'Your driver is coming'}</h2>
    {party?.driver_name && (
      <div className="driver-card" style={{ marginTop: 14 }}>
        {party.driver_photo ? <img className="avatar photo" src={party.driver_photo} alt="" /> : <span className="avatar initials">{initials(party.driver_name)}</span>}
        <div className="grow"><b>{party.driver_name}</b><div className="small muted" style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{party.color} {party.car}</div>
          <div style={{ marginTop: 4 }}><span className="plate">{party.plate}</span></div>{eta && <div className="eta" style={{ marginTop: 3 }}>{eta}</div>}</div>
        {party.driver_phone && <a className="circle green" href={`tel:${party.driver_phone}`} aria-label="Call driver"><Icon name="phone" /></a>}
        <button className="circle green chat-btn" onClick={onChat} aria-label="Message driver"><Icon name="chat" />{unread > 0 && <span className="badge">{unread}</span>}</button>
      </div>
    )}
    <div style={{ marginTop: 16 }}>
      <div className="kv"><span>Pickup</span><b>{r.pickup_address}</b></div>
      <div className="kv"><span>Drop-off</span><b>{r.dropoff_address}</b></div>
      {r.for_name && <div className="kv"><span>Riding</span><b>{r.for_name} · {r.for_phone}</b></div>}
      <div className="kv"><span>Passengers</span><b>{r.passengers || 1}</b></div>
      <div className="kv"><span>Price</span><b>{disc > 0 && <s className="was">{money(r.est_fare)}</s>} {money(+r.est_fare - disc)}</b></div>
    </div>
    {payPanel}
    <ChangeCards list={changes} onDone={onChanges} />
    <a className="btn wa block" style={{ marginTop: 14 }} target="_blank" rel="noopener" href={waLink(r.for_phone || '', share)}>Share trip on WhatsApp</a>
    {r.status === 'requested' && Date.now() - +new Date(r.requested_at) > 3 * 60000 && (
      <div className="wait-card"><b>Waiting too long?</b>
        <div className="small" style={{ margin: '4px 0 10px' }}>WhatsApp the Umdriveni office and we&apos;ll let you know as soon as a car is available.</div>
        <a className="btn wa block" target="_blank" rel="noopener" href={waLink(HELP_WA, supportText(r, profile))}>WhatsApp Umdriveni</a>
        <div className="tiny muted" style={{ marginTop: 6 }}>Requests are cancelled automatically if no driver accepts within 12 minutes.</div></div>
    )}
    <button className="btn ghost block" style={{ marginTop: 10 }} onClick={onHelp}>Help</button>
    {r.status !== 'in_progress' && <button className="btn ghost block" style={{ marginTop: 10 }} onClick={() => setCancelling(true)}>Cancel ride</button>}
    {cancelling && <CancelSheet onCancel={cancel} onKeep={() => setCancelling(false)} />}
  </>;
}

function Completed({ r, party, paidHow, changes, onChanges, onChat, onDone, onRide }: { r: Ride; party: Party | null; paidHow: string; changes: ChangeTx[]; onChanges: () => void; onChat: () => void; onDone: () => void; onRide: (r: Ride) => void }) {
  const toast = useToast();
  const [comment, setComment] = useState('');
  const [busy, setBusy] = useState(false);
  const s = r.rider_rating ?? 0;
  const rate = async (n: number, c?: string) => {
    setBusy(true);
    const { error } = await supabase().rpc('rate_ride', { p_ride_id: r.id, p_rating: n, p_comment: c ?? null });
    setBusy(false);
    if (error) return toast(errorText(error), true);
    onRide({ ...r, rider_rating: n, rider_comment: c ?? r.rider_comment });
    toast(c ? 'Comment sent. Thank you' : 'Thanks for rating!');
  };
  const chatOpen = !!r.driver_id && !!r.completed_at && Date.now() - +new Date(r.completed_at) < 24 * 36e5;
  return <>
    <h2>You&apos;ve arrived</h2>
    <div className="fare" style={{ margin: '14px 0' }}><div><div className="lbl">Trip paid</div><div className="sub">{paidHow}</div></div><div className="price">✓ {money((+(r.final_fare ?? 0) || +r.est_fare) - rideDisc(r))}</div></div>
    <ChangeCards list={changes} onDone={onChanges} />
    <div style={{ marginTop: 8 }}><div className="kv"><span>Distance</span><b>{(+r.est_distance_km).toFixed(1)} km</b></div><div className="kv"><span>Driver</span><b>{party?.driver_name}</b></div><div className="kv"><span>When</span><b>{when(r.completed_at)}</b></div></div>
    <p className="small" style={{ marginTop: 14, fontWeight: 800 }}>Rate your driver</p>
    <div className="stars">{[1, 2, 3, 4, 5].map((n) => <button key={n} className={s >= n ? 'on' : ''} disabled={busy} onClick={() => rate(n)} aria-label={`${n} star${n > 1 ? 's' : ''}`}>★</button>)}</div>
    {s > 0 && (r.rider_comment ? <p className="tiny muted" style={{ margin: '8px 2px 0' }}>Thanks. Your comment was sent to the Umdriveni office.</p> : <>
      <textarea className="input" rows={2} maxLength={500} style={{ marginTop: 10 }} value={comment} onChange={(e) => setComment(e.target.value)} placeholder={s <= 3 ? 'What went wrong? The Umdriveni office reads every comment.' : 'Anything to add? (optional)'} />
      <button className="btn ghost sm" style={{ marginTop: 8 }} disabled={busy || !comment.trim()} onClick={() => rate(s, comment.trim())}>Send comment</button></>)}
    {chatOpen && <button className="btn ghost block" style={{ marginTop: 12 }} onClick={onChat}><Icon name="chat" size={18} /> Left something behind? Message your driver</button>}
    <button className="btn block" style={{ marginTop: 16 }} onClick={onDone}>Continue</button>
  </>;
}
