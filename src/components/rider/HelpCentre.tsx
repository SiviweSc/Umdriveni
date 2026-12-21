'use client';
import { Icon } from '@/components/Icon';
import { useEffect, useState, type ReactNode } from 'react';
import { errorText, supabase } from '@/lib/supabase';
import { HELP_WA, helpStatus, type HelpHours } from '@/lib/help';
import { waLink } from '@/lib/util';
import { money, when } from '@/lib/money';
import type { Profile, Ride } from '@/lib/database.types';
import { STATUS_PILL } from '@/components/ui';
import { useToast } from '@/components/Toast';

type Party = { driver_name?: string | null; driver_phone?: string | null; car?: string | null; plate?: string | null; color?: string | null };
type Screen =
  | { k: 'home'; all?: boolean }
  | { k: 'trip'; r: Ride }
  | { k: 'answer'; r: Ride; key: string; title: string }
  | { k: 'topic'; t: Topic }
  | { k: 'faq'; t: Topic; i: number }
  | { k: 'safety'; r: Ride | null }
  | { k: 'agent'; r: Ride | null; about: string };
interface Topic { id: string; t: string; qs: [string, ReactNode, boolean?][] }

const TOPICS: Topic[] = [
  { id: 'account', t: 'Account & signing in', qs: [
    ['I forgot my password', <>On the sign-in screen tap <b>Forgot password</b> and enter your email. Open the link we send you (check spam too) and choose a new password.</>],
    ['I want to change my name or phone number', <>Open the menu (☰) → <b>My profile</b>. Your phone number is how drivers reach you, so keep it up to date.</>],
    ["I'm not getting notifications", <>Open the menu → <b>Turn on notifications</b>, then allow them when your phone asks. On iPhone, add Umdriveni to your Home Screen first (Share → Add to Home Screen).</>],
    ['Delete my account', <>We need to check you have no unpaid trips first, so this one needs the office. Tap <b>Contact the office</b> below.</>, true],
  ] },
  { id: 'pay', t: 'Payments, wallet & change', qs: [
    ['How do I pay?', <>Choose <b>Cash</b> or <b>Card</b> before you book. With cash you pay the driver at pickup. Card payments are made in the app before the trip starts.</>],
    ["The driver didn't have change", <>Your driver can put the change in your <b>Umdriveni wallet</b>. It comes off your next trip automatically. See it in the menu → <b>Wallet</b>.</>],
    ['I was charged but the app says not paid', <>Card payments can take a minute to confirm. Open the trip and tap <b>Check again</b>. If money left your account and the trip still shows unpaid after an hour, we will sort it out.</>, true],
    ['I want a refund', <>Choose the trip under <b>Choose a trip</b>, then <b>Payment problem</b>, so we know exactly which trip it is.</>],
  ] },
  { id: 'promo', t: 'Invites & promo codes', qs: [
    ['How does invite a friend work?', <>Share your invite link from the menu → <b>Invite friends</b>. Every friend who signs up gives you <b>10% off one trip</b>. Ten friends means ten discounted trips. The discount is added automatically when you book.</>],
    ["My promo code doesn't work", <>Type the code exactly as given, before you book. Each code can be used once per person and some codes expire. If the app said the code is valid but no discount showed, choose the trip.</>],
  ] },
  { id: 'book', t: 'Booking a ride', qs: [
    ['No driver accepted my request', <>At busy times all drivers can be on trips. Try again in a few minutes. We drive in Sterkspruit and Aliwal North.</>],
    ['How is my fare worked out?', <>Your fare is fixed when you book: a base fare plus distance and time, shown before you confirm. The route your driver takes does not change what you pay.</>],
    ['Can I book for someone else?', <>Yes. When booking, choose <b>Someone else</b> under Who&apos;s riding and add their name and number. They get the driver&apos;s details and a live tracking link.</>],
  ] },
];
const ACTIVE = ['requested', 'accepted', 'arrived', 'in_progress'];
const ref = (r: Ride) => String(r.id).slice(0, 8).toUpperCase();
const paid = (r: Ride) => Math.max(0, (+(r.final_fare ?? 0) || +r.est_fare || 0) - (+r.discount_amount || 0));
const statusText = (r: Ride) => ({ scheduled: 'Booked for later', completed: 'Completed', cancelled: 'Cancelled', requested: 'Looking for a driver', accepted: 'Driver on the way', arrived: 'Driver has arrived', in_progress: 'On the trip' } as Record<string, string>)[r.status] ?? r.status;
const chatOpenFor = (r: Ride) => !!r.driver_id && (ACTIVE.includes(r.status)
  || (r.status === 'completed' && !!r.completed_at && Date.now() - +new Date(r.completed_at) < 24 * 36e5)
  || (r.status === 'cancelled' && !!r.cancelled_at && Date.now() - +new Date(r.cancelled_at) < 2 * 36e5));

/**
 * Help for riders: self-service first. Pick a trip (or a topic) → an answer that usually fixes it →
 * "Did this sort it out?" → only then the office on WhatsApp, with the trip and the problem filled in.
 * Safety is never gated: emergency numbers and the office are one tap away.
 */
export function HelpCentre({ profile, hours, startRide, onChat, onSos, onClose }: { profile: Profile; hours: HelpHours; startRide?: Ride | null; onChat: (r: Ride, driverName?: string | null) => void; onSos: () => void; onClose: () => void }) {
  const toast = useToast();
  const sb = supabase();
  const [stack, setStack] = useState<Screen[]>([startRide ? { k: 'trip', r: startRide } : { k: 'home' }]);
  const [trips, setTrips] = useState<Ride[] | null>(null);
  const [party, setParty] = useState<Record<string, Party>>({});
  const s = stack[stack.length - 1]!;
  const go = (x: Screen) => setStack((l) => [...l, x]);
  const back = () => setStack((l) => (l.length > 1 ? l.slice(0, -1) : l));
  const done = (msg = 'Glad that helped') => { onClose(); toast(msg); };

  useEffect(() => {
    sb.from('rides').select('*').eq('rider_id', profile.id).order('requested_at', { ascending: false }).limit(20).then(({ data }) => setTrips((data as Ride[]) ?? []));
  }, [sb, profile.id]);
  const tripId = s.k === 'trip' || s.k === 'answer' ? s.r.id : null;
  const tripDriver = s.k === 'trip' || s.k === 'answer' ? s.r.driver_id : null;
  useEffect(() => {
    if (!tripId || !tripDriver || party[tripId]) return;
    sb.rpc('ride_party', { p_ride_id: tripId }).then(({ data }) => setParty((p) => ({ ...p, [tripId]: (data as Party[])?.[0] ?? {} })));
  }, [sb, tripId, tripDriver, party]);

  const head = (title: string, sub?: string) => (
    <div className="row between help-head">
      {stack.length > 1 && <button className="circle green" style={{ width: 38, height: 38 }} aria-label="Back" onClick={back}>‹</button>}
      <div className="grow"><h3>{title}</h3>{sub && <div className="tiny muted">{sub}</div>}</div>
      <button className="circle green" style={{ width: 38, height: 38 }} aria-label="Close" onClick={onClose}>✕</button>
    </div>
  );
  const topicBtn = (label: string, onClick: () => void, danger = false) => <button key={label} className={`help-topic${danger ? ' danger' : ''}`} onClick={onClick}>{label}<span>›</span></button>;
  const resolved = (r: Ride | null, about: string) => (
    <div className="help-resolve"><b>Did this sort it out?</b>
      <div className="grid2 tight"><button className="btn ghost" onClick={() => done()}>Yes, thanks</button><button className="btn ghost" onClick={() => go({ k: 'agent', r, about })}>No, I still need help</button></div></div>
  );
  const officeBtn = (r: Ride | null, about: string) => <button className="btn wa block" style={{ marginTop: 14 }} onClick={() => go({ k: 'agent', r, about })}>Contact the office</button>;

  let body: ReactNode = null;
  if (s.k === 'home') {
    const show = trips ? (s.all ? trips : trips.slice(0, 3)) : null;
    body = <>
      {head('Help')}
      <h4 className="help-h">Choose a trip</h4>
      <div className="stack tight">
        {!show ? <p className="muted small">Loading your trips…</p> : show.length ? show.map((r) => (
          <button key={r.id} className="help-trip" onClick={() => go({ k: 'trip', r })}>
            <div className="help-car"><Icon name="car" size={30} /></div>
            <div className="grow"><b>{r.dropoff_address}</b><div className="small muted">{when(r.requested_at)} · {statusText(r)}</div><div className="small">{money(paid(r))}</div></div><span className="muted">›</span>
          </button>)) : <p className="muted small">No trips yet. Choose a topic below.</p>}
        {!s.all && (trips?.length ?? 0) > 3 && <button className="btn ghost sm" onClick={() => setStack((l) => [...l.slice(0, -1), { k: 'home', all: true }])}>See all trips</button>}
      </div>
      <h4 className="help-h">Browse help topics</h4>
      <div className="help-topics">{TOPICS.map((t) => topicBtn(t.t, () => go({ k: 'topic', t })))}{topicBtn('Safety & emergencies', () => go({ k: 'safety', r: null }), true)}</div>
    </>;
  } else if (s.k === 'trip') {
    const r = s.r, p = party[r.id] ?? {};
    const opts: [string, string][] = r.status === 'cancelled'
      ? [['why-cancel', 'Why was my trip cancelled?'], ['charged-cancel', 'I was charged for a cancelled trip'], ['lost', 'I left something in the car']]
      : ACTIVE.includes(r.status) ? [['find-driver', "I can't find my driver"], ['fare', 'Question about my fare']]
        : [['lost', 'I left something in the car'], ['fare', 'My fare was higher than expected / poor route'], ['pay', 'Payment, change or refund problem'], ['feedback', 'Rate or give feedback on my driver or car']];
    body = <>
      {head('Trip help')}
      <div className="help-card">
        <div className="row between"><b>{when(r.requested_at)}</b><span className={`pill ${STATUS_PILL[r.status] ?? ''}`}>{statusText(r)}</span></div>
        <div className="help-route"><div><span className="dot g" />{r.pickup_address}</div><div><span className="dot b" />{r.dropoff_address}</div></div>
        {p.driver_name && <><div className="kv"><span>Driver</span><b>{p.driver_name}</b></div><div className="kv"><span>Car</span><b>{[p.color, p.car].filter(Boolean).join(' ')} <span className="plate">{p.plate}</span></b></div></>}
        <div className="kv"><span>Fare</span><b>{money(paid(r))}{+r.discount_amount ? <span className="tiny muted"> ({money(r.discount_amount)} discount)</span> : null}</b></div>
        <div className="kv"><span>Payment</span><b>{r.payment_method === 'card' ? `Card · ${r.pay_status === 'paid' ? 'paid' : 'not paid'}` : 'Cash'}{+r.wallet_applied ? ` + ${money(r.wallet_applied)} wallet` : ''}</b></div>
        {!!r.rider_rating && <div className="kv"><span>Your rating</span><b>{'★'.repeat(r.rider_rating)}{'☆'.repeat(5 - r.rider_rating)}</b></div>}
        <div className="tiny muted" style={{ marginTop: 6 }}>Trip ref {ref(r)}</div>
      </div>
      <h4 className="help-h">What can we help with?</h4>
      <div className="help-topics">
        {opts.map(([k, t]) => topicBtn(t, () => go({ k: 'answer', r, key: k, title: t })))}
        {topicBtn('Report a safety issue', () => go({ k: 'safety', r }), true)}
        {topicBtn('Something else', () => go({ k: 'answer', r, key: 'other', title: 'Something else' }))}
      </div>
    </>;
  } else if (s.k === 'answer') {
    body = <>{head(s.title, `Trip ${ref(s.r)} · ${when(s.r.requested_at)}`)}<TripAnswer r={s.r} k={s.key} title={s.title} party={party[s.r.id] ?? {}} onChat={(r, n) => { onClose(); onChat(r, n); }}
      resolved={resolved} officeBtn={officeBtn} onRated={(stars) => done(stars <= 2 ? 'Thanks. The office will follow this up' : 'Thanks for your feedback!')} /></>;
  } else if (s.k === 'topic') {
    body = <>{head(s.t.t)}<div className="help-topics">{s.t.qs.map(([q], i) => topicBtn(q, () => go({ k: 'faq', t: s.t, i })))}{topicBtn('Something else', () => go({ k: 'agent', r: null, about: s.t.t }))}</div></>;
  } else if (s.k === 'faq') {
    const [q, a, agentOnly] = s.t.qs[s.i]!;
    body = <>{head(q, s.t.t)}<div className="help-body"><p>{a}</p></div>{agentOnly ? officeBtn(null, `${s.t.t}: ${q}`) : resolved(null, `${s.t.t}: ${q}`)}</>;
  } else if (s.k === 'safety') {
    const r = s.r, tripTxt = r ? ` about trip ${ref(r)} (${r.pickup_address} → ${r.dropoff_address}, ${when(r.requested_at)})` : '';
    body = <>
      {head('Safety')}
      <button className="sos-row" onClick={onSos}><span className="sos-dot">SOS</span><span className="grow">In danger right now? Press SOS<div className="tiny" style={{ fontWeight: 600 }}>Calls the police (10111) and alerts the Umdriveni office with where you are</div></span></button>
      <div className="sos" style={{ marginTop: 10 }}><b>Or call directly</b>
        <div className="row" style={{ gap: 8, marginTop: 8, flexWrap: 'wrap' }}><a className="btn sm red" href="tel:10111">Police 10111</a><a className="btn sm red" href="tel:10177">Ambulance 10177</a><a className="btn sm red" href="tel:112">112 from a cellphone</a></div></div>
      <p className="small" style={{ marginTop: 14 }}>To report unsafe driving, harassment, a driver who was drunk or not the person in the app, or anything that made you feel unsafe, tell the office directly. Safety reports are handled first, at any hour.</p>
      <a className="btn wa block" target="_blank" rel="noopener" href={waLink(HELP_WA, `🚨 SAFETY REPORT${tripTxt}. I'm ${profile.full_name}${profile.phone ? `, ${profile.phone}` : ''}. What happened: `)}>Report to the office on WhatsApp</a>
      <a className="btn ghost block" style={{ marginTop: 8 }} href={`tel:${HELP_WA}`}>Call the office</a>
    </>;
  } else if (s.k === 'agent') {
    body = <>{head('Talk to the office')}<Agent r={s.r} about={s.about} hours={hours} profile={profile} onSent={(open) => done(open ? 'Message ready in WhatsApp. Press send' : "Press send in WhatsApp. We'll reply when we open")} /></>;
  }
  return (
    <div className="overlay help-overlay" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="menu help">{body}</div>
    </div>
  );
}

function TripAnswer({ r, k, title, party: p, onChat, resolved, officeBtn, onRated }: {
  r: Ride; k: string; title: string; party: Party; onChat: (r: Ride, n?: string | null) => void;
  resolved: (r: Ride | null, about: string) => ReactNode; officeBtn: (r: Ride | null, about: string) => ReactNode; onRated: (stars: number) => void;
}) {
  const toast = useToast();
  const first = (p.driver_name || 'your driver').split(' ')[0];
  const [stars, setStars] = useState(r.rider_rating ?? 0);
  const [comment, setComment] = useState(r.rider_comment ?? '');
  const [busy, setBusy] = useState(false);
  const chat = chatOpenFor(r);
  const msgBtn = <button className="btn block" onClick={() => onChat(r, p.driver_name)}><Icon name="chat" size={18} /> Message {first}</button>;
  let content: ReactNode, agent = false, noResolve = false;
  if (k === 'lost') {
    content = chat ? <><p>The quickest way to get it back is to message <b>{first}</b> directly. Say what you left and where you can meet. Drivers usually reply within the hour.</p>{msgBtn}
      <p className="tiny muted" style={{ marginTop: 8 }}>Chat stays open for 24 hours after the trip. Please arrange a safe, public place to collect it.</p></>
      : <p>Chat with the driver closes 24 hours after a trip, so the office will contact the driver for you.</p>;
    agent = !chat;
  } else if (k === 'fare') {
    const quoted = +r.est_fare || 0, fin = +(r.final_fare ?? 0) || quoted;
    content = <>
      <p>Umdriveni fares are <b>fixed when you book</b>. The route your driver takes does not change what you pay.</p>
      <div className="help-card">
        <div className="kv"><span>Quoted when you booked</span><b>{money(quoted)}</b></div>
        {+r.discount_amount > 0 && <div className="kv"><span>Discount</span><b>−{money(r.discount_amount)}</b></div>}
        {+r.wallet_applied > 0 && <div className="kv"><span>Paid from your wallet</span><b>{money(r.wallet_applied)}</b></div>}
        <div className="kv"><span>You paid</span><b>{money(paid(r))}</b></div>
        <div className="kv"><span>Distance (estimate)</span><b>{(+r.est_distance_km || 0).toFixed(1)} km · {Math.round(+(r.est_duration_min ?? 0))} min</b></div>
      </div>
      <p className="small" style={{ marginTop: 10 }}>{fin > quoted + 0.5
        ? <>This trip ended up <b>{money(fin - quoted)}</b> more than quoted, because the trip was changed during the ride (a new stop or destination). If you didn&apos;t ask for a change, tell us.</>
        : 'You paid the price you were quoted. If the driver asked you for more cash than this, tell us.'}</p>
    </>;
  } else if (k === 'pay') {
    content = r.payment_method === 'card'
      ? <p>{r.pay_status === 'paid' ? <>This trip was paid by card{r.paid_at ? ` on ${when(r.paid_at)}` : ''} ({money(r.paid_amount ?? paid(r))}). If you were charged twice, the second charge usually drops off your statement within <b>5–7 working days</b>.</>
        : <>This trip shows as <b>not paid by card</b>. If money did leave your account, it is usually a pending hold that is released within 5–7 working days.</>}</p>
      : <p>This was a cash trip. {+(r.cash_received ?? 0) > 0 && `You paid ${money(r.cash_received)}. `}{+r.change_credit > 0 ? <><b>{money(r.change_credit)} change</b> was added to your Umdriveni wallet and comes off your next trip.</> : 'If the driver had no change, they can add it to your wallet. Check menu → Wallet.'}</p>;
  } else if (k === 'feedback') {
    noResolve = true;
    const send = async () => {
      if (!stars) return toast('Tap the stars first', true);
      setBusy(true);
      const { error } = await supabase().rpc('rate_ride', { p_ride_id: r.id, p_rating: stars, p_comment: comment });
      setBusy(false);
      if (error) return toast(errorText(error), true);
      r.rider_rating = stars; r.rider_comment = comment; onRated(stars);
    };
    content = <>
      <p>How was {first}? Your feedback goes straight to the office. Ratings of 2 stars or lower are always followed up.</p>
      <div className="stars big">{[1, 2, 3, 4, 5].map((n) => <button key={n} className={n <= stars ? 'on' : ''} onClick={() => setStars(n)} aria-label={`${n} star${n > 1 ? 's' : ''}`}>★</button>)}</div>
      <textarea className="input" rows={3} maxLength={500} value={comment} onChange={(e) => setComment(e.target.value)} placeholder="What happened? (dirty car, rude, unsafe driving, great service…)" />
      <button className="btn block" style={{ marginTop: 10 }} disabled={busy} onClick={send}>Send feedback</button>
    </>;
  } else if (k === 'why-cancel') {
    content = <><p>{r.cancelled_by === 'rider' ? 'You cancelled this trip' : r.cancelled_by === 'driver' ? 'Your driver cancelled this trip' : 'No driver could take this trip in time, so it was cancelled automatically'}{r.cancel_reason ? <>: <b>{r.cancel_reason}</b></> : '.'}</p>
      <p className="small">You were not charged for it. You can book again any time.</p></>;
  } else if (k === 'charged-cancel') {
    agent = r.payment_method === 'card' && r.pay_status === 'paid';
    content = agent ? <p>This trip was paid by card and then cancelled, so it needs a refund from the office.</p>
      : <p>Cancelled trips are <b>not charged</b>. If your card shows money for this trip, it is a pending hold. Your bank releases it within 5–7 working days.</p>;
  } else if (k === 'find-driver') {
    content = <><p>Message or call your driver from here. Share a landmark (a shop, the colour of a gate).</p>
      <div className="grid2 tight">{chat && msgBtn}{p.driver_phone && <a className="btn ghost" href={`tel:${p.driver_phone}`}><Icon name="phone" size={18} /> Call</a>}</div></>;
  } else { agent = true; content = <p>Tell us what happened and someone at the office will help you.</p>; }
  return <><div className="help-body">{content}</div>{agent ? officeBtn(r, title) : noResolve ? null : resolved(r, title)}</>;
}

function Agent({ r, about, hours, profile, onSent }: { r: Ride | null; about: string; hours: HelpHours; profile: Profile; onSent: (open: boolean) => void }) {
  const toast = useToast();
  const h = helpStatus(hours);
  const [text, setText] = useState('');
  const send = () => {
    const d = text.trim();
    if (d.length < 8) return toast('Tell us a little about what happened first', true);
    const lines = [`Hi Umdriveni, I need help: ${about}.`];
    if (r) lines.push(`Trip ${ref(r)} · ${when(r.requested_at)} · ${r.pickup_address} → ${r.dropoff_address} · ${money(paid(r))} ${r.payment_method}.`);
    lines.push(`What happened: ${d}`, `${profile.full_name}${profile.phone ? `, ${profile.phone}` : ''}`);
    window.open(waLink(HELP_WA, lines.join('\n')), '_blank', 'noopener');
    onSent(h.isOpen);
  };
  return <>
    <div className={`help-status ${h.isOpen ? 'on' : ''}`}><span className="dot" /><div><b>{h.isOpen ? 'Someone is answering now' : 'The office is closed right now'}</b>
      <div className="small">{h.isOpen ? 'We usually reply within a few minutes.' : `Send your message now and we'll reply ${h.next || 'when we open'}.`} Hours: {h.hours}.</div>
      {hours.help_note && <div className="tiny" style={{ marginTop: 4 }}>{hours.help_note}</div>}</div></div>
    <div className="kv" style={{ marginTop: 12 }}><span>About</span><b style={{ textAlign: 'right' }}>{about}</b></div>
    {r && <div className="kv"><span>Trip</span><b>{ref(r)} · {when(r.requested_at)}</b></div>}
    <label className="small" style={{ display: 'block', margin: '12px 0 6px', fontWeight: 700 }}>Tell us what happened</label>
    <textarea className="input" rows={4} maxLength={600} value={text} onChange={(e) => setText(e.target.value)} placeholder="A few words help us sort it out faster" />
    <button className="btn wa block" style={{ marginTop: 12 }} onClick={send}>Send on WhatsApp</button>
    <p className="tiny muted" style={{ marginTop: 8 }}>This opens WhatsApp with your message and trip details filled in. Just press send.</p>
  </>;
}
