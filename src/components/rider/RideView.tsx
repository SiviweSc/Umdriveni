'use client';
import { clock, freeLeft, waitFee, type WaitRule } from '@/lib/wait';
import { SafetyCard, ShareTrip, usePickupPin, WomenWait } from './Safety';
import { Icon } from '@/components/Icon';
import { useEffect, useRef, useState } from 'react';
import { errorText, supabase } from '@/lib/supabase';
import { HELP_WA } from '@/lib/help';
import { STATUS_LABEL, initials, waLink } from '@/lib/util';
import { money, money2, when } from '@/lib/money';
import type { Profile, Ride } from '@/lib/database.types';
import { discLabel, etaMins, rideDisc, rideDue, CANCEL_REASONS } from '@/lib/rider';
import { logPay, payByCard, paySavedCard, removeSavedCard, verifyPayment, type CardGateway } from '@/lib/pay';
import { STATUS_PILL } from '@/components/ui';
import { useToast } from '@/components/Toast';

export type Party = { driver_name?: string | null; driver_phone?: string | null; car?: string | null; plate?: string | null; color?: string | null; driver_lat?: number | null; driver_lng?: number | null; driver_photo?: string | null; driver_rating?: number | string | null; driver_ratings?: number | null; driver_trips?: number | null };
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

const TIPS = [5, 10, 20, 50];
/** Cash tip for the driver: 100% theirs, outside the fare. */
export function TipPicker({ r, driver, onRide }: { r: Ride; driver?: string | null; onRide: (r: Ride) => void }) {
  const toast = useToast();
  const [other, setOther] = useState(false), [val, setVal] = useState(''), [busy, setBusy] = useState(false);
  const first = String(driver || 'your driver').trim().split(/\s+/)[0];
  const tip = +(r.tip_amount ?? 0);
  const set = async (n: number) => {
    setBusy(true);
    const { data, error } = await supabase().rpc('add_tip', { p_ride_id: r.id, p_amount: n });
    setBusy(false);
    if (error) return toast(errorText(error), true);
    onRide(data as Ride); setOther(false); setVal('');
    toast(n > 0 ? `Thank you! Give ${first} ${money(n)} cash.` : 'Tip removed');
  };
  return <div className="tip-card">
    <div className="row" style={{ gap: 10 }}><span className="tip-ic">💚</span><div className="grow"><b>{tip > 0 ? `Tip ${money(tip)} for ${first}` : `Tip ${first}?`}</b>
      <div className="tiny muted">{tip > 0 ? `Hand it over in cash. 100% goes to ${first}.` : 'Cash only, 100% to your driver. Optional.'}</div></div></div>
    <div className="chips" style={{ marginTop: 10, flexWrap: 'wrap' }}>
      {TIPS.map((n) => <button key={n} className={tip === n ? 'on' : ''} disabled={busy} onClick={() => set(tip === n ? 0 : n)}>{money(n)}</button>)}
      <button className={other || (tip > 0 && !TIPS.includes(tip)) ? 'on' : ''} disabled={busy} onClick={() => setOther(!other)}>Other</button>
      {tip > 0 && <button disabled={busy} onClick={() => set(0)}>No tip</button>}
    </div>
    {other && <div className="promo-row" style={{ marginTop: 8 }}><input className="input" inputMode="numeric" maxLength={3} value={val} onChange={(e) => setVal(e.target.value.replace(/\D/g, ''))} placeholder="Amount in rand" autoFocus />
      <button className="btn sm" disabled={busy || !+val} onClick={() => set(Math.min(500, +val))}>Add tip</button></div>}
  </div>;
}

/** Pops up when a driver accepts a card trip: pay in one tap (saved card) or with card details, or switch to cash. */
function PaySheet({ due, arrived, cards, busy, onSaved, onCard, onCash, onClose, onRemoveCard }: {
  due: number; arrived: boolean; cards: CardGateway; busy: boolean; onSaved: () => void; onCard: (save: boolean) => void; onCash: () => void; onClose: () => void; onRemoveCard: () => void;
}) {
  const [save, setSave] = useState(true);
  const [other, setOther] = useState(false);
  const saved = cards.card && !other;
  return (
    <div className="overlay" onClick={(e) => e.target === e.currentTarget && !busy && onClose()}>
      <div className="menu pay-sheet">
        <div className="pay-amount"><Icon name="card" size={22} /><span>Pay {money(due)}</span></div>
        <h3 style={{ fontSize: 20, marginTop: 8 }}>{arrived ? 'Your driver is outside' : 'Your driver is on the way'}</h3>
        <p className="small muted" style={{ margin: '4px 0 14px' }}>{arrived ? 'Pay now and the trip can start straight away.' : "Pay now so your driver can start the trip as soon as you're in."} It takes a few seconds.</p>
        {saved ? <>
          <button className="btn sun block lg" disabled={busy} onClick={onSaved}>{busy ? 'Paying…' : `Pay ${money(due)} with saved card`}</button>
          <p className="tiny muted" style={{ textAlign: 'center', margin: '6px 0 0' }}>{cards.card!.label} · PayFast</p>
          <button className="link small" style={{ display: 'block', margin: '10px auto 0' }} disabled={busy} onClick={() => setOther(true)}>Use a different card</button>
        </> : <>
          <button className="btn sun block lg" disabled={busy} onClick={() => onCard(save && !!cards.canSave)}>{busy ? 'Going to PayFast…' : `Pay ${money(due)} by card`}</button>
          {cards.canSave && <label className="save-card"><input type="checkbox" checked={save} onChange={(e) => setSave(e.target.checked)} /><span><b>Save my card for next time</b><span className="tiny muted" style={{ display: 'block' }}>Next trip you pay in one tap. PayFast keeps your card, Umdriveni never sees the number.</span></span></label>}
          <p className="tiny muted" style={{ margin: '8px 0 0' }}>You go to PayFast&apos;s secure payment page, then come straight back to your trip. Visa, Mastercard and most South African bank cards work.</p>
        </>}
        <div className="row" style={{ gap: 8, marginTop: 14 }}>
          <button className="btn ghost grow" disabled={busy} onClick={onCash}>Pay cash instead</button>
          <button className="btn ghost grow" disabled={busy} onClick={onClose}>Not now</button>
        </div>
        {cards.card && <button className="link tiny" style={{ display: 'block', margin: '12px auto 0', color: 'var(--muted)' }} disabled={busy} onClick={onRemoveCard}>Remove my saved card</button>}
      </div>
    </div>
  );
}

/** Rider side of the waiting fee: how much free waiting is left once the driver is outside. */
function WaitClock({ arrivedAt, rule }: { arrivedAt: string | null; rule: WaitRule }) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t); }, []);
  if (!arrivedAt) return null;
  const left = freeLeft(arrivedAt, rule, now), fee = waitFee(arrivedAt, rule, now);
  return <div className={`wait-panel ${left > 0 ? '' : 'on'}`}><Icon name="clock" size={20} />
    <div className="grow"><b>{left > 0 ? `Free waiting: ${clock(left)} left` : `Waiting fee so far: ${money2(fee)}`}</b>
      <div className="tiny">Your driver is waiting. After {rule.free} free minutes it&apos;s {money2(rule.perMin)} a minute{rule.max ? `, up to ${money(rule.max)}` : ''}, paid in cash to your driver.</div></div></div>;
}

export function RideView({ ride, supply = null, party, profile, cards, onCards, unread, changes, pinOn = false, waitRule, onRide, onChat, onHelp, onDone, onChanges, onProfile, onAddStop, cardTrip }: {
  ride: Ride; supply?: Supply | null; party: Party | null; profile: Profile; cards: CardGateway; onCards: () => void; unread: number; changes: ChangeTx[]; pinOn?: boolean; waitRule?: WaitRule;
  onRide: (r: Ride) => void; onChat: () => void; onHelp: () => void; onDone: () => void; onChanges: () => void; onProfile?: (p: Partial<Profile>) => void;
  /** set when the rider may add a stop now (cash trip, fewer than 2 stops) */ onAddStop?: () => void; cardTrip?: boolean;
}) {
  const payFn = cards.fn;
  const toast = useToast();
  const [sharing, setSharing] = useState(false);
  const pin = usePickupPin(ride.id, pinOn && ['accepted', 'arrived'].includes(ride.status));
  const sb = supabase();
  const r = ride, disc = rideDisc(r), due = rideDue(r), w = +r.wallet_applied || 0;
  const [owed, setOwed] = useState(0); // waiting fee from an earlier trip, paid in cash with this one
  useEffect(() => { if (['accepted', 'arrived', 'requested'].includes(r.status)) supabase().rpc('ride_rider_owes', { p_ride: r.id }).then(({ data }) => setOwed(Number(data) || 0)); }, [r.id, r.status]);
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
  const [payOpen, setPayOpen] = useState(false);
  const cardDue = r.payment_method === 'card' && r.pay_status !== 'paid' && ['accepted', 'arrived'].includes(r.status) && due >= 5;
  // a driver accepted (or arrived) and the card isn't paid: bring up the payment straight away
  const shownFor = useRef('');
  useEffect(() => {
    if (!cardDue || confirming) return;
    const key = `${r.id}-${r.status}`;
    if (shownFor.current === key) return;
    shownFor.current = key;
    try { navigator.vibrate?.([200, 100, 200]); } catch { /* no vibration */ }
    setPayOpen(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cardDue, r.status, r.id]);
  const paySaved = async () => {
    setPayBusy(true);
    try {
      if (await paySavedCard(r.id)) { setPayOpen(false); onRide({ ...r, pay_status: 'paid', paid_amount: due } as Ride); toast('Paid with your saved card. Your driver can start the trip.'); }
      else { toast('Payment is being confirmed. Check again in a moment.'); }
    } catch (e) { toast(errorText(e), true); onCards(); }
    setPayBusy(false);
  };
  const removeCard = async () => {
    if (!cards.card || !confirm('Remove your saved card? You can save a card again next time you pay.')) return;
    try { await removeSavedCard(cards.card.id); toast('Saved card removed'); onCards(); } catch (e) { toast(errorText(e), true); }
  };
  const pay = async (save = false) => {
    setPayBusy(true);
    try {
      const res = await payByCard(r.id, payFn, { save, onOpen: () => setPayOpen(false) });
      if (res.result !== 'cancelled') setPayOpen(false);
      if (res.result === 'paid' && save) setTimeout(onCards, 8000); // PayFast sends the saved card a few seconds after paying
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
  const toCash = async () => { logPay(r.id, 'app:switched-to-cash'); const { data, error } = await sb.rpc('switch_to_cash', { p_ride_id: r.id }); if (error) return toast(errorText(error), true); setPayOpen(false); onRide(data as Ride); toast('Switched to cash. Pay your driver at pickup'); };

  if (r.status === 'completed') return <Completed r={r} party={party} paidHow={paidHow()} changes={changes} onChanges={onChanges} onChat={onChat} onDone={onDone} onRide={onRide} />;
  if (r.status === 'cancelled') return <>
    <h2>Ride cancelled</h2>
    <p className="muted">{r.cancelled_by === 'system' ? 'No driver was available in time. Please try again.' : `This ride was cancelled${r.cancelled_by ? ` by the ${r.cancelled_by}` : ''}.`}</p>
    {r.cancel_reason && r.cancelled_by !== 'system' && <div className="notice" style={{ margin: '10px 0 0' }}>Reason: {r.cancel_reason}</div>}
    {r.cancelled_by === 'system' && <a className="btn wa block" style={{ marginTop: 12 }} target="_blank" rel="noopener" href={waLink(HELP_WA, supportText(r, profile))}>WhatsApp Umdriveni to arrange a car</a>}
    <button className="btn block" style={{ marginTop: 14 }} onClick={onDone}>Book another ride</button>
  </>;

  const idx = ['requested', 'accepted', 'arrived', 'in_progress'].indexOf(r.status);
  const finishing = r.status === 'accepted' && !!r.queued_after; // the driver is finishing another trip nearby first
  const eta = !finishing && party?.driver_lat != null && party.driver_lng != null && ['accepted', 'in_progress'].includes(r.status)
    ? `ETA ${etaMins({ lat: party.driver_lat, lng: party.driver_lng }, r.status === 'accepted' ? { lat: r.pickup_lat, lng: r.pickup_lng } : { lat: r.dropoff_lat, lng: r.dropoff_lng })} min ${r.status === 'accepted' ? 'away' : 'to drop-off'}` : '';
  const wl = <>{disc > 0 && <div className="tiny" style={{ marginTop: 2 }}>{money(disc)} off ({discLabel(r)}).</div>}{w > 0 && <div className="tiny" style={{ marginTop: 2 }}>{money2(w)} already paid from your wallet.</div>}</>;
  let payPanel = null;
  if (r.status === 'in_progress') payPanel = <><div className="pay-panel ok"><Icon name="shield" size={22} /><div><b>Trip paid</b><div className="small">{paidHow()}</div></div></div><TipPicker r={r} driver={party?.driver_name} onRide={onRide} /></>;
  else if (!due) payPanel = <div className="pay-panel ok"><Icon name="shield" size={22} /><div><b>Nothing to pay at pickup</b><div className="small">Covered by your {[w && 'wallet', disc && 'discount'].filter(Boolean).join(' and ')}.</div></div></div>;
  else if (r.payment_method === 'card') {
    if (r.pay_status === 'paid') payPanel = <div className="pay-panel ok"><Icon name="shield" size={22} /><div><b>Paid by card ✓</b><div className="small">Your driver can start the trip as soon as you&apos;re in.</div>{wl}</div></div>;
    else if (confirming) payPanel = <div className="pay-panel ok"><Icon name="shield" size={22} /><div className="grow"><b>Card payment received</b><div className="small">{payFn === 'yoco' ? 'Yoco' : 'PayFast'} is confirming it. This takes a few seconds.</div><button className="link small" style={{ marginTop: 6 }} onClick={check}>Check now</button></div></div>;
    else if (r.status === 'requested') payPanel = <div className="pay-panel"><Icon name="card" size={22} /><div><b>Pay {money(due)} by card</b><div className="small">As soon as a driver accepts, before the trip starts.</div>{wl}</div></div>;
    else payPanel = <div className="pay-panel due"><div className="row" style={{ gap: 12 }}><Icon name="card" size={22} /><div className="grow"><b>Pay {money(due)} now</b><div className="small">Your driver can&apos;t start the trip until it&apos;s paid.</div>{wl}</div></div>
      {cards.card
        ? <button className="btn sun block" style={{ marginTop: 10 }} disabled={payBusy} onClick={paySaved}>{payBusy ? 'Paying…' : `Pay ${money(due)} with saved card`}</button>
        : <button className="btn sun block" style={{ marginTop: 10 }} disabled={payBusy} onClick={() => setPayOpen(true)}>{payBusy ? 'Opening secure payment…' : `Pay ${money(due)} by card`}</button>}
      {cards.card && <button className="link small" style={{ marginTop: 8, display: 'block' }} disabled={payBusy} onClick={() => setPayOpen(true)}>Use a different card</button>}
      {r.pay_status === 'pending' && <button className="btn ghost block" style={{ marginTop: 8 }} onClick={check}>I&apos;ve paid. Check again</button>}
      <button className="link small" style={{ marginTop: 8 }} onClick={toCash}>Card not working? Pay cash instead</button></div>;
  } else payPanel = <div className={`pay-panel ${r.status === 'arrived' ? 'due' : ''}`}><Icon name="cash" size={22} /><div><b>Have {money2(due + owed)} cash ready</b>{owed > 0 && <div className="tiny">{money(due)} fare + {money2(owed)} you owe for waiting on an earlier trip</div>}<div className="small">Pay your driver at pickup, before the trip starts. If they don&apos;t have change, the change goes to your Umdriveni wallet.</div>{wl}</div></div>;

  const share = r.for_name
    ? `Hi ${r.for_name}, I've booked you an Umdriveni ride from ${r.pickup_address} to ${r.dropoff_address}. ${r.payment_method === 'cash' ? `Pay the driver ${money(due)} cash at pickup. ` : 'It is already paid. '}Track your driver live here: ${tripLink(r.share_token)}`
    : `I'm on an Umdriveni ride from ${r.pickup_address} to ${r.dropoff_address}. Follow my trip live: ${tripLink(r.share_token)}`;
  return <>
    <span className={`pill ${STATUS_PILL[r.status]}`}><span className="dot" />{STATUS_LABEL[r.status]}</span>
    <div className="steps">{[0, 1, 2, 3].map((i) => <span key={i} className={i <= idx ? 'on' : r.status === 'requested' && i === idx + 1 ? 'next' : ''} />)}</div>
    {r.status === 'requested' && <Searching since={r.requested_at} quiet={!!supply && !supply.online} />}
    {r.status === 'requested' && <NoDrivers supply={supply} />}
    <h2 style={{ marginTop: 10 }}>{r.status === 'requested' ? (supply && !supply.online ? 'Waiting for a driver to come online…' : 'Looking for a nearby car…') : r.status === 'arrived' ? 'Your driver is outside' : r.status === 'in_progress' ? 'Enjoy the ride' : finishing ? 'Your driver is finishing a trip nearby' : 'Your driver is coming'}</h2>
    {finishing && <div className="notice finishing"><Icon name="clock" size={18} /><span>Your driver is dropping off another rider close to you and will come <b>straight to you after that</b>. Your trip and price are confirmed. We&apos;ll update this screen when they&apos;re on the way.</span></div>}
    {r.status === 'arrived' && waitRule && waitRule.perMin > 0 && <WaitClock arrivedAt={r.arrived_at ?? null} rule={waitRule} />}
    {party?.driver_name && <SafetyCard r={r} party={party} pin={pin} eta={eta} unread={unread} onChat={onChat} />}
    <WomenWait r={r} />
    <div style={{ marginTop: 16 }}>
      <div className="kv"><span>Pickup</span><b>{r.pickup_address}</b></div>
      {(r.stops ?? []).map((x, i) => <div key={i} className="kv"><span>Stop {i + 1}</span><b>{x.address}</b></div>)}
      <div className="kv"><span>Drop-off</span><b>{r.dropoff_address}</b></div>
      {onAddStop ? <button className="add-stop" style={{ margin: '4px 0 6px' }} onClick={onAddStop}><Icon name="plus" size={16} /> Add a stop <span className="tiny muted">· the price goes up by the extra km</span></button>
        : cardTrip && ['requested', 'accepted', 'arrived', 'in_progress'].includes(r.status) && (r.stops?.length ?? 0) < 2 && <p className="tiny muted" style={{ margin: '2px 0 6px' }}>Card trips are paid upfront, so stops can only be added when booking.</p>}
      {r.for_name && <div className="kv"><span>Riding</span><b>{r.for_name} · {r.for_phone}</b></div>}
      <div className="kv"><span>Passengers</span><b>{r.passengers || 1}</b></div>
      <div className="kv"><span>Price</span><b>{disc > 0 && <s className="was">{money(r.est_fare)}</s>} {money(+r.est_fare - disc)}</b></div>
    </div>
    {payPanel}
    <ChangeCards list={changes} onDone={onChanges} />
    {r.for_name
      ? <a className="btn wa block" style={{ marginTop: 14 }} target="_blank" rel="noopener" href={waLink(r.for_phone || '', share + (pin ? ` Pickup PIN for the driver: ${pin}` : ''))}>Send {r.for_name.split(' ')[0]} the trip and PIN on WhatsApp</a>
      : <button className="btn wa block" style={{ marginTop: 14 }} onClick={() => setSharing(true)}><Icon name="users" size={18} /> Share my trip live</button>}
    {sharing && <ShareTrip text={share} link={tripLink(r.share_token)} profile={profile} onProfile={(x) => onProfile?.(x)} onClose={() => setSharing(false)} />}
    {r.status === 'requested' && Date.now() - +new Date(r.requested_at) > 3 * 60000 && (
      <div className="wait-card"><b>Waiting too long?</b>
        <div className="small" style={{ margin: '4px 0 10px' }}>WhatsApp the Umdriveni office and we&apos;ll let you know as soon as a car is available.</div>
        <a className="btn wa block" target="_blank" rel="noopener" href={waLink(HELP_WA, supportText(r, profile))}>WhatsApp Umdriveni</a>
        <div className="tiny muted" style={{ marginTop: 6 }}>Requests are cancelled automatically if no driver accepts within 20 minutes.</div></div>
    )}
    <button className="btn ghost block" style={{ marginTop: 10 }} onClick={onHelp}>Help</button>
    {r.status !== 'in_progress' && <button className="btn ghost block" style={{ marginTop: 10 }} onClick={() => setCancelling(true)}>Cancel ride</button>}
    {cancelling && <CancelSheet onCancel={cancel} onKeep={() => setCancelling(false)} />}
    {payOpen && cardDue && <PaySheet due={due} arrived={r.status === 'arrived'} cards={cards} busy={payBusy} onSaved={paySaved} onCard={pay} onCash={toCash} onClose={() => setPayOpen(false)} onRemoveCard={removeCard} />}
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
    {r.completed_at && Date.now() - +new Date(r.completed_at) < 24 * 36e5 && <TipPicker r={r} driver={party?.driver_name} onRide={onRide} />}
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

export type Supply = { online: number; free: number };
/** Honest wait message: no drivers online near the pickup, or all of them busy. Nothing when a driver is free. */
export function NoDrivers({ supply, booking = false }: { supply: Supply | null; booking?: boolean }) {
  if (!supply || supply.free > 0) return null;
  const none = supply.online === 0;
  return (
    <div className={`nodrivers ${none ? 'none' : 'busy'}`} role="status">
      <Icon name={none ? 'alert' : 'clock'} size={20} />
      <div><b>{none ? 'No drivers available right now' : 'All our drivers are busy right now'}</b>
        <div className="small">{none
          ? (booking ? "Sorry, there are no Umdriveni drivers online near you at the moment. You can still request: the moment a driver comes online they get your ride, and we keep trying for 20 minutes." : "Sorry, no Umdriveni drivers are online near you at the moment. Your request stays open for 20 minutes and goes to the first driver who comes online. You can cancel any time.")
          : (booking ? 'Your ride will go to the first driver who finishes a trip, so it may take longer than usual. We keep trying for 20 minutes.' : "Your ride goes to the first driver who finishes their trip. Thanks for waiting: we keep trying for 20 minutes.")}</div></div>
    </div>
  );
}

const SEARCH_LINES = ['Checking drivers near you', 'Sending your request', 'Waiting for a driver to accept'];
/** "Finding a driver": a radar around your pickup with cars closing in, a changing line and how long you've waited. */
function Searching({ since, quiet }: { since: string; quiet: boolean }) {
  const [t, setT] = useState(Date.now());
  useEffect(() => { const iv = setInterval(() => setT(Date.now()), 1000); return () => clearInterval(iv); }, []);
  const secs = Math.max(0, Math.floor((t - +new Date(since)) / 1000));
  const line = quiet ? 'Waiting for a driver to come online' : SEARCH_LINES[Math.floor(secs / 4) % SEARCH_LINES.length];
  return (
    <div className={`searching ${quiet ? 'quiet' : ''}`} aria-hidden="true">
      <div className="radar">
        <i className="ring" /><i className="ring r2" /><i className="ring r3" />
        <i className="sweep" />
        {!quiet && <><span className="scar c1"><Icon name="car" size={13} /></span><span className="scar c2"><Icon name="car" size={13} /></span><span className="scar c3"><Icon name="car" size={13} /></span></>}
        <span className="me"><Icon name="pin" size={20} /></span>
      </div>
      <div className="searching-txt"><b key={line}>{line}<span className="sdots"><i>.</i><i>.</i><i>.</i></span></b>
        <span className="tiny muted">{Math.floor(secs / 60)}:{String(secs % 60).padStart(2, '0')} · up to 20 min</span></div>
    </div>
  );
}
