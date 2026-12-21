'use client';
import { Icon, type IconName } from '@/components/Icon';
import { useEffect, useState, type ReactNode } from 'react';
import { errorText, supabase } from '@/lib/supabase';
import { callFn, uploadPhoto } from '@/lib/api';
import { myEmail, signOutEverywhere } from '@/lib/session';
import { distKm, phoneVerified } from '@/lib/util';
import type { Profile, Promo } from '@/lib/database.types';
import { Avatar, remember, stored } from '@/components/home/Account';
import { money, money2, when } from '@/lib/money';
import { waLink } from '@/lib/util';
import type { Ride } from '@/lib/database.types';
import { discLabel, rideDisc, type Rewards } from '@/lib/rider';
import { STATUS_PILL } from '@/components/ui';
import { useToast } from '@/components/Toast';
import { ChangeCards, type ChangeTx } from './RideView';

function Sheet({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  return (
    <div className="overlay" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="menu" style={{ maxHeight: '92vh', overflow: 'auto' }}>
        <div className="row between"><h3 style={{ fontSize: 20 }}>{title}</h3><button className="circle green" style={{ width: 38, height: 38 }} aria-label="Close" onClick={onClose}>✕</button></div>
        {children}
      </div>
    </div>
  );
}

/** The rider's account, Uber-style: who they are and whether they're verified, quick tiles, then everything else. */
export type Summary = { rating: number | null; ratings: number; trips: number; phone_ok: boolean; selfie_ok: boolean; verified: boolean; id_status: 'pending' | 'verified' | 'rejected' | null; id_note: string | null };
export function useRiderSummary(dep?: unknown) {
  const [s, setS] = useState<Summary | null>(null);
  useEffect(() => { supabase().rpc('my_rider_summary').then(({ data }) => setS(((data as Summary[] | null) ?? [])[0] ?? null)); }, [dep]);
  return s;
}
export function RiderMenu({ profile, tiles, items, onProfile, onIdentity, onClose }: {
  profile: Profile; tiles: [IconName, string, () => void, boolean?][]; items: [IconName, string, () => void][]; onProfile: () => void; onIdentity: () => void; onClose: () => void;
}) {
  const sum = useRiderSummary();
  const run = (fn: () => void) => { onClose(); fn(); };
  return (
    <div className="overlay" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="menu acct" style={{ maxHeight: '92vh', overflow: 'auto' }}>
        <div className="acct-head">
          <div className="grow">
            <h2>{profile.full_name}</h2>
            <div className="acct-chips">
              {sum?.rating != null && <span className="acct-chip"><Icon name="star" size={15} /> {Number(sum.rating).toFixed(2)}</span>}
              {sum?.verified
                ? <span className="acct-chip ok"><Icon name="shield" size={15} /> Verified</span>
                : sum && <button className="acct-chip warn" onClick={() => run(onProfile)}>Not verified yet</button>}
              {sum?.id_status === 'verified' && <span className="acct-chip ok"><Icon name="idcard" size={15} /> ID checked</span>}
              {sum && sum.trips > 0 && <span className="acct-chip">{sum.trips} trip{sum.trips === 1 ? '' : 's'}</span>}
            </div>
          </div>
          <button className="acct-photo" onClick={() => run(onProfile)} aria-label="Manage your account"><Avatar url={profile.avatar_url} name={profile.full_name} /></button>
        </div>
        <div className="acct-tiles">
          {tiles.map(([icon, label, fn, dot]) => (
            <button key={label} className="acct-tile" onClick={() => run(fn)}><Icon name={icon} size={24} /><span>{label}</span>{dot && <i className="acct-dot" />}</button>))}
        </div>
        <button className="acct-card" onClick={() => run(onProfile)}>
          <span className="grow"><b>Manage your account</b><span className="small muted">Name, gender, number, photo and password</span></span>
          <Icon name="chevron" />
        </button>
        {sum && !sum.verified && (
          <button className="acct-card warn" onClick={() => run(onProfile)}>
            <span className="grow"><b>Get verified</b><span className="small muted">{[!sum.phone_ok && 'confirm your number', !sum.selfie_ok && 'take your safety selfie'].filter(Boolean).join(' and ').replace(/^./, (c) => c.toUpperCase())}. Drivers see a Verified badge on your trips.</span></span>
            <Icon name="chevron" />
          </button>)}
        {sum && sum.id_status !== 'verified' && (
          <button className="acct-card" onClick={() => run(onIdentity)}>
            <span className="grow"><b>Verify your identity</b><span className="small muted">{sum.id_status === 'pending' ? 'Your ID is being checked' : sum.id_status === 'rejected' ? 'Please send your ID again' : 'Optional: add your ID or passport for an "ID checked" badge'}</span></span>
            <Icon name="idcard" />
          </button>)}
        <div className="acct-list">
          {items.map(([icon, label, fn]) => <button key={label} className="menu-item" onClick={() => run(fn)}><span className="ic"><Icon name={icon} /></span>{label}</button>)}
        </div>
      </div>
    </div>
  );
}

/** My trips. */
export function TripsSheet({ riderId, onHelp, onClose }: { riderId: string; onHelp: (r: Ride) => void; onClose: () => void }) {
  const [trips, setTrips] = useState<Ride[] | null>(null);
  useEffect(() => { supabase().from('rides').select('*').eq('rider_id', riderId).order('requested_at', { ascending: false }).limit(30).then(({ data }) => setTrips((data as Ride[]) ?? [])); }, [riderId]);
  return (
    <Sheet title="My trips" onClose={onClose}>
      <div className="stack" style={{ marginTop: 12 }}>
        {!trips ? <p className="muted">Loading…</p> : !trips.length ? <p className="muted">No trips yet.</p> : trips.map((r) => (
          <div key={r.id} className="req">
            <div className="row between"><b>{when(r.requested_at)}</b><span className={`pill ${STATUS_PILL[r.status]}`}>{r.status.replace('_', ' ')}</span></div>
            <div className="small muted" style={{ marginTop: 6 }}>{r.pickup_address} → {r.dropoff_address}</div>
            <div className="row between" style={{ marginTop: 6 }}>
              <b>{money((+(r.final_fare ?? 0) || +r.est_fare) - rideDisc(r))}{rideDisc(r) > 0 && <span className="pill green" style={{ marginLeft: 6 }}>{discLabel(r)}</span>}{r.payment_method === 'card' && <span className="pill" style={{ marginLeft: 6 }}>{r.pay_status === 'paid' ? '✓ Card' : 'Card · not paid'}</span>}</b>
              <button className="link small" onClick={() => onHelp(r)}>Get help</button>
            </div>
            {r.status === 'cancelled' && r.cancel_reason && <div className="tiny muted" style={{ marginTop: 4 }}>Cancelled: {r.cancel_reason}</div>}
          </div>))}
      </div>
    </Sheet>
  );
}

/** Umdriveni wallet: change from cash trips, used on the next trip. */
export function WalletSheet({ userId, onClose, onChanged }: { userId: string; onClose: () => void; onChanged: () => void }) {
  const [w, setW] = useState<{ balance: number; pending: number } | null>(null);
  const [txs, setTxs] = useState<(ChangeTx & { kind: string; status: string; created_at: string })[]>([]);
  const [n, setN] = useState(0);
  useEffect(() => {
    const sb = supabase();
    sb.rpc('my_wallet').then(({ data }) => { const d = (data as { balance: number; pending: number }[])?.[0]; setW({ balance: +(d?.balance ?? 0), pending: +(d?.pending ?? 0) }); });
    sb.from('wallet_tx').select('*').eq('user_id', userId).order('created_at', { ascending: false }).limit(30).then(({ data }) => setTxs((data as typeof txs) ?? []));
  }, [userId, n]);
  const label: Record<string, string> = { change_credit: 'Change from a cash trip', ride_payment: 'Paid for a trip', refund: 'Refund', admin_adjust: 'From the Umdriveni office' };
  return (
    <Sheet title="Umdriveni wallet" onClose={onClose}>
      <div className="wallet-hero"><div className="tiny">Balance</div><div className="n">{money2(w?.balance ?? 0)}</div>{(w?.pending ?? 0) > 0 && <div className="tiny">{money2(w!.pending)} waiting for you to confirm</div>}</div>
      <p className="small muted" style={{ margin: '10px 2px' }}>When a driver has no change for your cash, the change goes here. It&apos;s used on your next trip. You choose when you book.</p>
      <ChangeCards list={txs.filter((t) => t.status === 'pending' && t.kind === 'change_credit')} onDone={() => { setN((x) => x + 1); onChanged(); }} />
      <div className="stack" style={{ marginTop: 10 }}>{txs.length ? txs.map((t) => (
        <div key={t.id} className="kv"><span>{label[t.kind] ?? t.kind}<div className="tiny muted">{when(t.created_at)}{t.status !== 'confirmed' ? ` · ${t.status}` : ''}</div></span>
          <b style={{ color: t.amount < 0 ? 'var(--ink)' : 'var(--green)' }}>{t.amount < 0 ? '−' : '+'}{money2(Math.abs(t.amount))}</b></div>)) : <p className="muted small">No wallet activity yet.</p>}</div>
    </Sheet>
  );
}

const inviteLink = (code: string) => `https://www.umdriveni.app/?ref=${encodeURIComponent(code)}`;
const inviteText = (code: string, towns: string) => `Hi! I ride with Umdriveni in ${towns}. Safe cars and you see the price before you go. Sign up with my invite code ${code} here: ${inviteLink(code)}`;
/** Invite friends: one friend who signs up = one trip at 10% off. */
export function InviteSheet({ towns, onClose }: { towns: string; onClose: () => void }) {
  const toast = useToast();
  const [r, setR] = useState<Rewards | null>(null);
  useEffect(() => {
    supabase().rpc('my_rewards').then(({ data }) => {
      const x = data as Rewards | null;
      if (!x?.ref_code) { toast('Could not load your invite code. Check your connection.', true); onClose(); return; }
      x.friends ??= [];
      setR(x);
      if (x.friends.some((f) => !f.seen)) supabase().rpc('rewards_seen');
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const copy = async (text: string, what: string) => { try { await navigator.clipboard.writeText(text); toast(`${what} copied`); } catch { prompt(`Copy your ${what.toLowerCase()}:`, text); } };
  const st: Record<string, [string, string]> = { available: ['green', 'Ready to use'], used: ['', 'Used on a trip'], void: ['warn', 'Not counted'] };
  return (
    <Sheet title="Invite friends" onClose={onClose}>
      {!r ? <p className="muted">Loading…</p> : <>
        <div className="invite-hero"><div className="big">{+r.pct || 10}% off</div><div>a trip for <b>every friend</b> who signs up with your code</div></div>
        <div className="code-box"><span className="tiny muted">Your invite code</span><b>{r.ref_code}</b></div>
        <a className="btn wa block" target="_blank" rel="noopener" href={waLink('', inviteText(r.ref_code, towns))}>Share on WhatsApp</a>
        <div className="grid2 tight" style={{ marginTop: 8 }}>
          <button className="btn ghost" onClick={() => copy(r.ref_code, 'Code')}>Copy code</button>
          <button className="btn ghost" onClick={async () => { if (navigator.share) { try { await navigator.share({ title: 'Umdriveni', text: inviteText(r.ref_code, towns) }); } catch { /* closed */ } } else copy(inviteLink(r.ref_code), 'Link'); }}>Share link…</button>
        </div>
        <div className="cards two" style={{ marginTop: 14 }}>
          <div className="stat"><div className="tiny muted">Discounted trips ready</div><div className="n">{r.available}</div></div>
          <div className="stat"><div className="tiny muted">Used so far</div><div className="n">{r.used}</div></div>
        </div>
        <p className="tiny muted" style={{ margin: '10px 2px 0' }}>One discount per trip, applied when you book. If you cancel before the trip starts, you keep the discount. Each friend counts once, and only for a new cellphone number.</p>
        <h4 style={{ margin: '16px 0 6px' }}>Friends who joined ({r.friends.length})</h4>
        <div className="stack">{r.friends.length ? r.friends.map((f, i) => (
          <div key={i} className="kv"><span>{f.name || 'Friend'}<div className="tiny muted">Joined {when(f.joined)}{f.void_reason ? ` · ${f.void_reason}` : ''}</div></span><span className={`pill ${st[f.status]?.[0] ?? ''}`}>{st[f.status]?.[1] ?? f.status}</span></div>
        )) : <p className="small muted">No one yet. Share your code to start saving.</p>}</div>
      </>}
    </Sheet>
  );
}

// ---------------------------------------------------------------- My profile
export function ProfileSheet({ profile, onClose, onSaved, onIdentity }: { profile: Profile; onClose: () => void; onSaved: (p: Partial<Profile>) => void; onIdentity: () => void }) {
  const toast = useToast();
  const [name, setName] = useState(profile.full_name), [phone, setPhone] = useState(profile.phone ?? '');
  const [pw, setPw] = useState(''), [pw2, setPw2] = useState('');
  const [photo, setPhoto] = useState(profile.avatar_url), [busy, setBusy] = useState(false), [del, setDel] = useState(false);
  const [email, setEmail] = useState('');
  const [gender, setGender] = useState<'' | 'female' | 'male' | 'other'>((profile.gender as 'female' | 'male' | 'other' | null) ?? '');
  const phoneOk = phoneVerified(profile);
  useEffect(() => { myEmail().then(setEmail); }, []);
  const pick = async (f?: File | null) => {
    if (!f) return;
    setBusy(true);
    try {
      const url = await uploadPhoto(profile.id, f, 'avatar');
      const { error } = await supabase().from('profiles').update({ avatar_url: url }).eq('id', profile.id);
      if (error) throw error;
      setPhoto(url); onSaved({ avatar_url: url }); toast('Photo updated');
    } catch (e) { toast(`Photo upload failed: ${errorText(e)}`, true); }
    setBusy(false);
  };
  const save = async () => {
    if (!name.trim()) return toast('Enter your name', true);
    if (phone.replace(/\D/g, '').length < 9) return toast('Enter a valid cellphone number', true);
    if (pw || pw2) { if (pw.length < 8) return toast('Password must be at least 8 characters', true); if (pw !== pw2) return toast('The two passwords are not the same', true); }
    setBusy(true);
    const sb = supabase();
    const { error } = await sb.from('profiles').update({ full_name: name.trim(), phone: phone.trim(), gender: gender || null }).eq('id', profile.id);
    if (error) { setBusy(false); return toast(errorText(error), true); }
    if (pw) {
      const { error: e2 } = await sb.auth.updateUser({ password: pw });
      if (e2) { setBusy(false); return toast(`Profile saved, but password not changed: ${errorText(e2).includes('different') ? 'choose a different password' : errorText(e2)}`, true); }
    }
    setBusy(false);
    onSaved({ full_name: name.trim(), phone: phone.trim(), gender: gender || null }); toast(pw ? 'Profile and password saved' : 'Profile saved'); onClose();
  };
  if (del) return <DeleteAccount onClose={() => setDel(false)} />;
  const tick = <span className="pi-ok" title="Verified"><Icon name="check" size={13} /></span>;
  return (
    <Sheet title="Personal info" onClose={onClose}>
      <div className="pi-photo">
        {busy ? <div className="avatar xl"><span className="spin" /></div> : <Avatar url={photo} name={name} />}
        <label className="link small" style={{ cursor: 'pointer' }}>Change photo<input type="file" accept="image/*" hidden onChange={(e) => pick(e.target.files?.[0])} /></label>
        <span className="tiny muted">This is your profile picture. Your safety selfie is separate and only drivers on your trips see it.</span>
      </div>
      <div className="pi-list">
        <div className="pi-row"><label htmlFor="pfn">Name</label><input id="pfn" className="pi-in" value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" /></div>
        <div className="pi-row"><label htmlFor="pfg">Gender</label>
          <select id="pfg" className="pi-in" value={gender} onChange={(e) => setGender(e.target.value as typeof gender)}>
            <option value="">Prefer not to say</option><option value="female">Woman</option><option value="male">Man</option><option value="other">Other</option>
          </select></div>
        <div className="pi-row"><label htmlFor="pfp">Phone number {phoneOk && phone.trim() === (profile.phone ?? '').trim() ? tick : <span className="pi-no">not verified</span>}</label>
          <input id="pfp" className="pi-in" type="tel" value={phone} onChange={(e) => setPhone(e.target.value)} autoComplete="tel" />
          {phone.trim() !== (profile.phone ?? '').trim() && <span className="tiny muted">A new number must be confirmed with an SMS code before your next booking.</span>}</div>
        <div className="pi-row"><label>Email {email && tick}</label><div className="pi-val">{email}</div><span className="tiny muted">To change your email, contact the Umdriveni office.</span></div>
        <div className="pi-row"><label>Safety selfie {profile.face_path ? tick : <span className="pi-no">not taken</span>}</label>
          <div className="pi-val">{profile.face_path ? 'Done. It helps drivers know who they’re picking up' : 'You’ll be asked to take it before your next booking'}</div></div>
        <button type="button" className="pi-row pi-btn" onClick={onIdentity}>
          <label>Identity verification {profile.id_status === 'verified' ? tick : profile.id_status === 'pending' ? <span className="pi-no">being checked</span> : profile.id_status === 'rejected' ? <span className="pi-no">send again</span> : null}</label>
          <div className="pi-val row between">{profile.id_status === 'verified' ? 'ID checked' : profile.id_status === 'pending' ? 'The office is checking your ID' : 'Add your ID or passport (optional)'}<Icon name="chevron" /></div>
        </button>
        <details className="pi-row pwbox"><summary>Password <span className="tiny muted">· change it</span></summary>
          <input type="email" value={email} autoComplete="username" readOnly hidden />
          <div className="field" style={{ marginTop: 10 }}><label htmlFor="pw1">New password</label><input id="pw1" className="input" type="password" value={pw} onChange={(e) => setPw(e.target.value)} minLength={8} autoComplete="new-password" placeholder="At least 8 characters" /></div>
          <div className="field"><label htmlFor="pw2">Type it again</label><input id="pw2" className="input" type="password" value={pw2} onChange={(e) => setPw2(e.target.value)} minLength={8} autoComplete="new-password" /></div>
        </details>
      </div>
      <button className="btn block" style={{ marginTop: 14 }} disabled={busy} onClick={save}>Save changes</button>
      <p className="tiny muted" style={{ textAlign: 'center', marginTop: 12 }}><a href="/privacy" target="_blank" className="link">Privacy</a> · <a href="/terms.html" target="_blank" className="link">Terms</a> · <button type="button" className="link" style={{ color: '#B3261E' }} onClick={() => setDel(true)}>Delete my account</button></p>
    </Sheet>
  );
}

/** Permanent account deletion (Google Play and POPIA). */
export function DeleteAccount({ onClose }: { onClose: () => void }) {
  const toast = useToast();
  const [c, setC] = useState(''), [busy, setBusy] = useState(false);
  const go = async () => {
    if (c.trim().toUpperCase() !== 'DELETE') return toast('Type DELETE to confirm', true);
    setBusy(true);
    try { await callFn('delete-account', { confirm: 'DELETE' }); } catch (e) { setBusy(false); return toast(errorText(e), true); }
    await signOutEverywhere().catch(() => {});
    toast('Your account has been deleted'); location.replace('/');
  };
  return (
    <Sheet title="Delete your account?" onClose={onClose}>
      <p className="small" style={{ margin: '10px 0' }}>This permanently deletes your Umdriveni account, your profile and any photos or documents you uploaded. You will be signed out and cannot undo this.</p>
      <p className="tiny muted" style={{ marginBottom: 12 }}>Trip records (date, route and fare) are kept for our accounts but no longer linked to your name or number.</p>
      <div className="field"><label htmlFor="dl">Type DELETE to confirm</label><input id="dl" className="input" value={c} onChange={(e) => setC(e.target.value)} autoComplete="off" autoCapitalize="characters" /></div>
      <button className="btn block red" disabled={busy} onClick={go}>{busy ? 'Deleting…' : 'Delete my account'}</button>
      <button className="btn ghost block" style={{ marginTop: 8 }} onClick={onClose}>Keep my account</button>
    </Sheet>
  );
}

// ---------------------------------------------------------------- Zi Kipani: event posters / adverts
export const APP_V = 38;
const promoImg = (u: string) => (/^https?:\/\//.test(u) ? u : `/${u.replace(/^\/+/, '')}`);
const promoWhen = (p: Promo) => (p.ends_at ? `Until ${new Date(p.ends_at).toLocaleString('en-ZA', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}` : '');
const isInviteLink = (u?: string | null) => !!u && /[?&]invite=1/.test(u);
export function promoAct(p: Promo, action: 'seen' | 'ride' | 'link' | 'closed') {
  supabase().rpc('promo_seen', { p_promo: p.id, p_action: action }).then(() => {}, () => {});
  if (action !== 'ride' && action !== 'link') remember(`umd_promo_${p.id}`, '1');
}
function PromoButtons({ p, onRide, onInvite }: { p: Promo; onRide: (p: Promo) => void; onInvite: () => void }) {
  return (
    <div className="promo-actions">
      {p.lat != null && <button className="btn" onClick={() => { promoAct(p, 'ride'); onRide(p); }}><Icon name="car" size={18} /> Get a ride there</button>}
      {isInviteLink(p.cta_url) ? <button className="btn" onClick={() => { promoAct(p, 'link'); onInvite(); }}><Icon name="gift" size={18} /> {p.cta_label || 'Invite friends'}</button>
        : p.cta_url && <a className="btn ghost" href={p.cta_url} target="_blank" rel="noopener" onClick={() => promoAct(p, 'link')}>{p.cta_label || 'More info'}</a>}
    </div>
  );
}
/** The posters running now, for riders. */
export async function loadPromos(): Promise<Promo[]> {
  const { data } = await supabase().from('promos').select('*').order('sort', { ascending: false }).order('created_at', { ascending: false });
  return ((data as (Promo & { min_app?: number })[]) ?? []).filter((p) => (p.audience === 'all' || p.audience === 'rider') && (p.min_app ?? 0) <= APP_V);
}
export function ZiKipani({ list, me, onRide, onInvite, onClose }: { list: Promo[]; me: { lat: number; lng: number } | null; onRide: (p: Promo) => void; onInvite: () => void; onClose: () => void }) {
  const [big, setBig] = useState<Promo | null>(null);
  return (
    <div className="overlay" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="menu zk" style={{ maxHeight: '92vh', overflow: 'auto' }}>
        <div className="row between"><div><h3 style={{ fontSize: 22 }}>Zi Kipani</h3><div className="small muted">What&apos;s happening around you. Tap Get a ride there</div></div>
          <button className="circle green" style={{ width: 38, height: 38 }} aria-label="Close" onClick={onClose}>✕</button></div>
        <div className="stack" style={{ marginTop: 14 }}>{list.length ? list.map((p) => (
          <div key={p.id} className="zk-card">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={promoImg(p.image_url)} alt={p.title} loading="lazy" onClick={() => setBig(p)} />
            <div className="zk-body"><b>{p.title}</b>
              {p.venue_name && <div className="small"><Icon name="pin" size={15} /> {p.venue_name}{me && p.lat != null && p.lng != null ? ` · ${distKm(me, { lat: p.lat, lng: p.lng }).toFixed(1)} km` : ''}</div>}
              {p.subtitle && <div className="tiny muted">{p.subtitle}</div>}
              {promoWhen(p) && <div className="tiny muted">{promoWhen(p)}</div>}
              <PromoButtons p={p} onRide={(x) => { onClose(); onRide(x); }} onInvite={() => { onClose(); onInvite(); }} />
            </div>
          </div>)) : <p className="muted">Nothing on right now. Check again soon.</p>}</div>
      </div>
      {big && <div className="overlay promo-pop" onClick={() => setBig(null)}><div className="promo-card"><button className="promo-x" aria-label="Close">✕</button>{/* eslint-disable-next-line @next/next/no-img-element */}<img src={promoImg(big.image_url)} alt={big.title} /></div></div>}
    </div>
  );
}
/** The newest poster this rider hasn't seen: shown once, even if they just close it. */
export function PosterPopup({ onRide, onInvite }: { onRide: (p: Promo) => void; onInvite: () => void }) {
  const [p, setP] = useState<Promo | null>(null);
  useEffect(() => {
    const t = setTimeout(async () => {
      const { data } = await supabase().rpc('next_popup_v', { p_app: APP_V });
      const x = (data as Promo[] | null)?.[0];
      if (!x) return;
      if (stored(`umd_promo_${x.id}`)) { promoAct(x, 'seen'); return; }
      promoAct(x, 'seen'); setP(x); // counts as shown straight away, so it never pops up again
    }, 1500);
    return () => clearTimeout(t);
  }, []);
  if (!p) return null;
  const close = (a: 'closed' | 'link' = 'closed') => { promoAct(p, a); setP(null); };
  return (
    <div className="overlay promo-pop" onClick={(e) => e.target === e.currentTarget && close()}>
      <div className="promo-card" role="dialog" aria-modal="true" aria-label={p.title}>
        <button className="promo-x" aria-label="Close" onClick={() => close()}>✕</button>
        <div className="promo-tag">{p.lat == null && !p.venue_name ? 'From Umdriveni' : 'Zi Kipani · around you'}</div>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={promoImg(p.image_url)} alt={p.title} />
        <div className="promo-body"><b>{p.title}</b>{p.subtitle && <div className="small muted">{p.subtitle}</div>}
          <PromoButtons p={p} onRide={(x) => { setP(null); onRide(x); }} onInvite={() => { close('link'); onInvite(); }} /></div>
      </div>
    </div>
  );
}
