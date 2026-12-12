'use client';
/**
 * Umdriveni "on the go" dispatch console (/go), for the super admin and operations managers, on a phone.
 * Reached by link only: nothing in the rider or driver app points here.
 *  - Requests: every ride waiting for a driver, with who it was offered to; assign a driver, auto-offer or open to all.
 *  - On trips: rides with a driver right now.
 *  - Drivers: who is online, free or busy, with call / WhatsApp.
 * New requests ring (until someone deals with them), vibrate and show a notification; push alerts arrive when it's closed.
 */
import { FormEvent, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Session } from '@supabase/supabase-js';
import { errorText, supabase } from '@/lib/supabase';
import { money } from '@/lib/money';
import { distKm, initials, minsAgo, sizeText, waLink } from '@/lib/util';
import { enableNotifications, keepAwake, notificationsOn, pushSupported, refreshPush, registerServiceWorker } from '@/lib/session';
import { startRing, stopRing, unlockAudio } from '@/lib/ringtone';
import type { DriverStatus, Profile, Ride, Vehicle } from '@/lib/database.types';
import { Icon } from '@/components/Icon';
import { Mark } from '@/components/Mark';
import { useToast } from '@/components/Toast';

const EXPIRE_MIN = 12; // requests nobody accepts are cancelled after 12 minutes
type Person = Pick<Profile, 'id' | 'full_name' | 'phone' | 'region' | 'is_test'> & { gender?: string | null; avatar_url?: string | null };
interface Offer { id: string; ride_id: string; driver_id: string; status: string; expires_at: string }
interface Data {
  waiting: Ride[]; trips: Ride[]; drivers: Person[]; riders: Map<string, Person>; cars: Map<string, Vehicle>;
  status: Map<string, DriverStatus>; busy: Map<string, Ride>; offers: Map<string, Offer>; regions: { id: string; name: string }[];
}
type Tab = 'requests' | 'trips' | 'drivers';
const STAGE: Record<string, string> = { accepted: 'Driver on the way', arrived: 'Driver at pickup', in_progress: 'On the trip' };
const tel = (p?: string | null) => `tel:${String(p || '').replace(/[^\d+]/g, '')}`;

export function GoConsole() {
  const sb = supabase();
  const [session, setSession] = useState<Session | null | undefined>(undefined);
  const [me, setMe] = useState<Profile | null | undefined>(undefined);
  useEffect(() => {
    registerServiceWorker(); unlockAudio();
    sb.auth.getSession().then(({ data }) => setSession(data.session));
    const { data } = sb.auth.onAuthStateChange((_e, s) => setSession(s));
    return () => data.subscription.unsubscribe();
  }, [sb]);
  const loadMe = useCallback(async () => {
    if (!session) { setMe(null); return; }
    const { data } = await sb.from('profiles').select('*').eq('id', session.user.id).single<Profile>();
    setMe(data ?? null);
  }, [sb, session]);
  useEffect(() => { if (session !== undefined) loadMe(); }, [session, loadMe]);

  if (session === undefined || (session && me === undefined)) return <div className="go-wrap"><p className="muted" style={{ padding: 30 }}>Loading…</p></div>;
  if (!session) return <GoSignIn />;
  if (!me || !me.is_active || (me.role !== 'admin' && me.role !== 'ops')) return <div className="go-wrap"><div className="go-card">
    <Mark /><h2 style={{ marginTop: 12 }}>Not for this account</h2>
    <p className="muted">This page is for the Umdriveni office only (super admin and operations managers).</p>
    <button className="btn block" style={{ marginTop: 14 }} onClick={() => sb.auth.signOut()}>Sign out</button></div></div>;
  if (me.must_change_password) return <GoNewPassword me={me} onDone={loadMe} />;
  return <Console me={me} />;
}

function GoSignIn() {
  const [msg, setMsg] = useState(''), [busy, setBusy] = useState(false);
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault(); setBusy(true); setMsg('');
    const f = new FormData(e.currentTarget);
    const { error } = await supabase().auth.signInWithPassword({ email: String(f.get('email')).trim().toLowerCase(), password: String(f.get('pw')) });
    setBusy(false);
    if (error) setMsg(/invalid/i.test(error.message) ? 'Wrong email or password' : errorText(error));
  }
  return <div className="go-wrap"><form className="go-card" onSubmit={submit}>
    <Mark /><h2 style={{ marginTop: 12 }}>Dispatch console</h2>
    <p className="muted" style={{ margin: '0 0 16px' }}>Umdriveni office sign in</p>
    <div className="field"><label htmlFor="ge">Email</label><input id="ge" className="input" type="email" name="email" required autoComplete="username" /></div>
    <div className="field"><label htmlFor="gp">Password</label><input id="gp" className="input" type="password" name="pw" required autoComplete="current-password" /></div>
    {msg && <div className="notice err" role="alert" style={{ marginBottom: 12 }}>{msg}</div>}
    <button className="btn block" disabled={busy}>{busy ? 'Signing in…' : 'Sign in'}</button>
  </form></div>;
}

function GoNewPassword({ me, onDone }: { me: Profile; onDone: () => void }) {
  const [msg, setMsg] = useState(''), [busy, setBusy] = useState(false);
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget), pw = String(f.get('pw')), pw2 = String(f.get('pw2'));
    if (pw !== pw2) return setMsg('The two passwords are not the same');
    if (pw.length < 8) return setMsg('Use at least 8 characters');
    setBusy(true);
    const sb = supabase();
    const { error } = await sb.auth.updateUser({ password: pw });
    if (error) { setBusy(false); return setMsg(/different/i.test(error.message) ? 'Choose a password different from the temporary one' : errorText(error)); }
    await sb.from('profiles').update({ must_change_password: false }).eq('id', me.id);
    setBusy(false); onDone();
  }
  return <div className="go-wrap"><form className="go-card" onSubmit={submit}>
    <Mark /><h2 style={{ marginTop: 12 }}>Set your own password</h2>
    <p className="muted" style={{ margin: '0 0 16px' }}>Welcome, {me.full_name.split(' ')[0] || 'there'}. Replace the temporary password with one only you know.</p>
    <div className="field"><label htmlFor="n1">New password</label><input id="n1" className="input" type="password" name="pw" minLength={8} required autoComplete="new-password" /></div>
    <div className="field"><label htmlFor="n2">Type it again</label><input id="n2" className="input" type="password" name="pw2" minLength={8} required autoComplete="new-password" /></div>
    {msg && <div className="notice err" role="alert" style={{ marginBottom: 12 }}>{msg}</div>}
    <button className="btn block" disabled={busy}>Save password</button>
  </form></div>;
}

function Console({ me }: { me: Profile }) {
  const sb = supabase();
  const toast = useToast();
  const [data, setData] = useState<Data | null>(null);
  const [err, setErr] = useState('');
  const [tab, setTab] = useState<Tab>('requests');
  const [area, setArea] = useState('');
  const [tests, setTests] = useState(false);
  const [picking, setPicking] = useState<Ride | null>(null);
  const [alerts, setAlerts] = useState(notificationsOn());
  const [, tick] = useState(0);
  const seen = useRef<Set<string> | null>(null);
  const handled = useRef<Set<string>>(new Set());
  const ringing = useRef(false);

  const load = useCallback(async () => {
    const [rq, tr, drv, cars, st, off, regs] = await Promise.all([
      sb.from('rides').select('*').eq('status', 'requested').order('requested_at').returns<Ride[]>(),
      sb.from('rides').select('*').in('status', ['accepted', 'arrived', 'in_progress']).order('accepted_at', { ascending: false }).returns<Ride[]>(),
      sb.from('profiles').select('id,full_name,phone,region,is_test,gender,avatar_url').eq('role', 'driver').eq('is_active', true).returns<Person[]>(),
      sb.from('vehicles').select('*').eq('is_active', true).returns<Vehicle[]>(),
      sb.from('driver_status').select('*').returns<DriverStatus[]>(),
      sb.from('ride_offers').select('id,ride_id,driver_id,status,expires_at').eq('status', 'pending').returns<Offer[]>(),
      sb.from('regions').select('id,name').eq('active', true).order('sort').returns<{ id: string; name: string }[]>(),
    ]);
    const bad = [rq, tr, drv, cars, st, off].find((x) => x.error);
    if (bad?.error) { setErr(errorText(bad.error)); return; }
    const waiting = rq.data ?? [], trips = tr.data ?? [];
    const riderIds = [...new Set([...waiting, ...trips].map((r) => r.rider_id).filter(Boolean) as string[])];
    const riders = riderIds.length ? (await sb.from('profiles').select('id,full_name,phone,region,is_test').in('id', riderIds).returns<Person[]>()).data ?? [] : [];
    setErr('');
    setData({
      waiting, trips, drivers: drv.data ?? [], riders: new Map(riders.map((p) => [p.id, p])),
      cars: new Map((cars.data ?? []).filter((v) => v.driver_id).map((v) => [v.driver_id as string, v])),
      status: new Map((st.data ?? []).map((s) => [s.driver_id, s])),
      busy: new Map(trips.filter((t) => t.driver_id).map((t) => [t.driver_id!, t])),
      offers: new Map((off.data ?? []).map((o) => [o.ride_id, o])), regions: regs.data ?? [],
    });
  }, [sb]);

  // live updates: rides, offers and driver status; plus a slow safety refresh and a clock for the timers
  useEffect(() => {
    load(); refreshPush(); keepAwake(true);
    const ch = sb.channel('go-console')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'rides' }, () => load())
      .on('postgres_changes', { event: '*', schema: 'public', table: 'ride_offers' }, () => load())
      .on('postgres_changes', { event: '*', schema: 'public', table: 'driver_status' }, () => load())
      .subscribe();
    const iv = setInterval(() => tick((n) => n + 1), 5000), iv2 = setInterval(load, 20000);
    const vis = () => { if (document.visibilityState === 'visible') load(); };
    document.addEventListener('visibilitychange', vis);
    return () => { sb.removeChannel(ch); clearInterval(iv); clearInterval(iv2); document.removeEventListener('visibilitychange', vis); keepAwake(false); stopRing(); };
  }, [sb, load]);

  const inArea = useCallback((r: { region?: string | null; is_test?: boolean | null }) => (!area || r.region === area) && (tests || !r.is_test), [area, tests]);
  const waiting = useMemo(() => (data?.waiting ?? []).filter(inArea), [data, inArea]);
  const trips = useMemo(() => (data?.trips ?? []).filter(inArea), [data, inArea]);
  const drivers = useMemo(() => (data?.drivers ?? []).filter(inArea), [data, inArea]);
  const online = drivers.filter((d) => data?.status.get(d.id)?.online);

  // alerts: a new request rings until it is assigned, opened, or tapped as seen
  useEffect(() => {
    if (!data) return;
    const ids = new Set(waiting.map((r) => r.id));
    const fresh = seen.current ? [...ids].filter((id) => !seen.current!.has(id)) : [];
    seen.current = ids;
    if (fresh.length) {
      const r = waiting.find((x) => x.id === fresh[0])!;
      try { navigator.vibrate?.([300, 120, 300, 120, 300]); } catch { /* no vibration */ }
      if (notificationsOn() && document.visibilityState !== 'visible') {
        navigator.serviceWorker?.ready.then((reg) => reg.showNotification(`🚕 New ride request · ${money(r.est_fare)}`, { body: `${r.pickup_address} → ${r.dropoff_address}`, tag: `go-${r.id}`, data: { url: '/go' } })).catch(() => {});
      }
      toast(`New ride request · ${money(r.est_fare)}`);
    }
    const unhandled = waiting.some((r) => !handled.current.has(r.id) && !data.offers.has(r.id));
    if (unhandled && !ringing.current) { ringing.current = true; startRing('trip', 300); }
    if (!unhandled && ringing.current) { ringing.current = false; stopRing(); }
    document.title = waiting.length ? `(${waiting.length}) Umdriveni dispatch` : 'Umdriveni dispatch';
  }, [data, waiting, toast]);

  const silence = (id?: string) => { if (id) handled.current.add(id); else waiting.forEach((r) => handled.current.add(r.id)); ringing.current = false; stopRing(); tick((n) => n + 1); };

  async function assign(r: Ride, d: Person) {
    const st = data?.status.get(d.id);
    if (!confirm(`Give this ride to ${d.full_name}${st?.online ? '' : ' (offline right now)'}? The rider and driver are notified.`)) return;
    const { error } = await sb.rpc('assign_ride', { p_ride_id: r.id, p_driver_id: d.id });
    if (error) return toast(errorText(error), true);
    silence(r.id); setPicking(null); toast(`Assigned to ${d.full_name}`); load();
  }
  async function redispatch(r: Ride, open: boolean) {
    const { error } = await sb.rpc('redispatch_ride', { p_ride_id: r.id, p_open: open });
    if (error) return toast(errorText(error), true);
    silence(r.id); toast(open ? 'Opened to all online drivers' : 'Offering to the nearest driver'); load();
  }
  async function turnOnAlerts() {
    const m = await enableNotifications();
    if (m) toast(m, true); else { setAlerts(true); toast('Alerts on: you get a notification for every new request, even with this page closed'); }
  }

  if (!data) return <div className="go-wrap"><p className="muted" style={{ padding: 30 }}>{err || 'Loading…'}</p></div>;
  const waitLeft = (r: Ride) => Math.max(0, EXPIRE_MIN - minsAgo(r.requested_at));
  return (
    <div className="go">
      <header className="go-top">
        <div className="row" style={{ gap: 10 }}><Mark /><div className="grow"><b>Dispatch</b><div className="tiny muted">{me.full_name} · {me.role === 'admin' ? 'Super admin' : 'Operations manager'}</div></div>
          <button className="go-icon" onClick={() => load()} aria-label="Refresh"><Icon name="clock" size={20} /></button>
          <button className="go-icon" onClick={() => { if (confirm('Sign out of the dispatch console?')) supabase().auth.signOut(); }} aria-label="Sign out"><Icon name="signout" size={20} /></button>
        </div>
        <div className="go-stats">
          <div className={waiting.length ? 'hot' : ''}><b>{waiting.length}</b><span>waiting</span></div>
          <div><b>{trips.length}</b><span>on trips</span></div>
          <div><b>{online.length}</b><span>online</span></div>
          <div><b>{online.filter((d) => !data.busy.has(d.id)).length}</b><span>free</span></div>
        </div>
        {data.regions.length > 1 && <div className="chips go-areas">
          <button className={!area ? 'on' : ''} onClick={() => setArea('')}>All areas</button>
          {data.regions.map((g) => <button key={g.id} className={area === g.id ? 'on' : ''} onClick={() => setArea(g.id)}>{g.name}</button>)}
        </div>}
        {!alerts && pushSupported() && <button className="go-alerts" onClick={turnOnAlerts}><Icon name="bell" size={18} /> Turn on alerts for new requests</button>}
        {ringing.current && <button className="go-alerts hot" onClick={() => silence()}><Icon name="bell" size={18} /> Ringing for a new request · tap to silence</button>}
      </header>

      <nav className="go-tabs">
        <button className={tab === 'requests' ? 'on' : ''} onClick={() => setTab('requests')}>Requests{waiting.length ? <i>{waiting.length}</i> : null}</button>
        <button className={tab === 'trips' ? 'on' : ''} onClick={() => setTab('trips')}>On trips</button>
        <button className={tab === 'drivers' ? 'on' : ''} onClick={() => setTab('drivers')}>Drivers</button>
      </nav>

      <main className="go-list">
        {err && <div className="notice err">{err}</div>}
        {tab === 'requests' && (waiting.length ? waiting.map((r) => {
          const rider = r.rider_id ? data.riders.get(r.rider_id) : undefined;
          const who = r.for_name || rider?.full_name || 'Rider', phone = r.for_phone || rider?.phone;
          const offer = data.offers.get(r.id), offeredTo = offer ? data.drivers.find((d) => d.id === offer.driver_id) : undefined;
          const left = waitLeft(r);
          return <div key={r.id} className={`go-card ride ${!handled.current.has(r.id) && !offer ? 'new' : ''}`} onClick={() => silence(r.id)}>
            <div className="row between"><b className="go-fare">{money(r.est_fare)}</b>
              <span className={`pill ${left <= 3 ? 'red' : 'sun'}`}>{minsAgo(r.requested_at)} min waiting · {left} left</span></div>
            <div className="go-route"><span><i className="dot g" />{r.pickup_address}</span><span><i className="dot" />{r.dropoff_address}</span></div>
            <div className="tiny muted">{(+r.est_distance_km || 0).toFixed(1)} km · {r.passengers ?? 1} passenger{(r.passengers ?? 1) > 1 ? 's' : ''} · {r.payment_method === 'card' ? 'Card' : 'Cash'}{r.women_only ? ' · Women’s comfort' : ''}{r.is_test ? ' · TEST' : ''}{area ? '' : ` · ${data.regions.find((g) => g.id === r.region)?.name ?? ''}`}</div>
            <div className="row" style={{ gap: 8, marginTop: 8 }}><span className="grow small"><b>{who}</b>{phone ? ` · ${phone}` : ''}</span>
              {phone && <a className="go-icon" href={tel(phone)} aria-label="Call rider"><Icon name="phone" size={18} /></a>}
              {phone && <a className="go-icon wa" target="_blank" rel="noopener" href={waLink(phone, `Hi ${who.split(' ')[0]}, this is the Umdriveni office about your ride from ${r.pickup_address}.`)} aria-label="WhatsApp rider"><Icon name="chat" size={18} /></a>}</div>
            {offer && <div className="go-offer">Offered to <b>{offeredTo?.full_name ?? 'a driver'}</b> · {Math.max(0, Math.round((+new Date(offer.expires_at) - Date.now()) / 1000))} s to answer</div>}
            {r.dispatch_status === 'open' && !offer && <div className="go-offer">Open to all online drivers</div>}
            <button className="btn block" style={{ marginTop: 10 }} onClick={(e) => { e.stopPropagation(); silence(r.id); setPicking(r); }}>Assign a driver</button>
            <div className="row" style={{ gap: 8, marginTop: 8 }}>
              <button className="btn ghost sm grow" onClick={(e) => { e.stopPropagation(); redispatch(r, false); }}>Offer to nearest</button>
              <button className="btn ghost sm grow" onClick={(e) => { e.stopPropagation(); redispatch(r, true); }}>Open to all</button>
            </div>
          </div>;
        }) : <Empty icon="check" title="No ride requests waiting" text="New requests appear here and ring straight away." />)}

        {tab === 'trips' && (trips.length ? trips.map((r) => {
          const d = r.driver_id ? data.drivers.find((x) => x.id === r.driver_id) : undefined;
          const rider = r.rider_id ? data.riders.get(r.rider_id) : undefined;
          const car = r.driver_id ? data.cars.get(r.driver_id) : undefined;
          return <div key={r.id} className="go-card ride">
            <div className="row between"><span className={`pill ${r.status === 'in_progress' ? 'green' : 'blue'}`}>{STAGE[r.status]}</span><b>{money(r.est_fare)}</b></div>
            <div className="go-route"><span><i className="dot g" />{r.pickup_address}</span><span><i className="dot" />{r.dropoff_address}</span></div>
            <div className="small" style={{ marginTop: 6 }}><b>{d?.full_name ?? 'Driver'}</b>{car ? ` · ${car.color} ${car.make} ${car.model} · ${car.plate}` : ''}</div>
            <div className="tiny muted">Rider: {r.for_name || rider?.full_name || 'Rider'} · {r.payment_method === 'card' ? (r.pay_status === 'paid' ? 'Card, paid' : 'Card, not paid yet') : 'Cash'}{+(r.tip_amount ?? 0) > 0 ? ` · Tip ${money(r.tip_amount)}` : ''} · since {minsAgo(r.accepted_at || r.requested_at)} min</div>
            <div className="row" style={{ gap: 8, marginTop: 8 }}>
              {d?.phone && <a className="btn ghost sm grow" href={tel(d.phone)}><Icon name="phone" size={16} /> Driver</a>}
              {(r.for_phone || rider?.phone) && <a className="btn ghost sm grow" href={tel(r.for_phone || rider?.phone)}><Icon name="phone" size={16} /> Rider</a>}
            </div>
          </div>;
        }) : <Empty icon="car" title="Nobody on a trip right now" text="Trips with a driver show here until they're completed." />)}

        {tab === 'drivers' && (drivers.length ? [...drivers].sort((a, b) => Number(!!data.status.get(b.id)?.online) - Number(!!data.status.get(a.id)?.online) || a.full_name.localeCompare(b.full_name)).map((d) => {
          const st = data.status.get(d.id), trip = data.busy.get(d.id), car = data.cars.get(d.id);
          return <div key={d.id} className={`go-card driver ${st?.online ? '' : 'off'}`}>
            <div className="row" style={{ gap: 10 }}>
              {d.avatar_url ? <img className="go-av" src={d.avatar_url} alt="" /> : <span className="go-av">{initials(d.full_name)}</span>}
              <div className="grow"><b>{d.full_name}</b>
                <div className="tiny muted">{car ? `${car.color} ${car.make} ${car.model} · ${car.plate} · ${sizeText(car)}` : 'No active car'}</div>
                <div className="tiny">{st?.online ? (trip ? <span className="go-tag busy">Busy · {STAGE[trip.status]}</span> : <span className="go-tag free">Online · free</span>) : <span className="go-tag">Offline</span>}
                  {st?.updated_at ? <span className="muted"> · seen {minsAgo(st.updated_at)} min ago</span> : null}</div></div>
              {d.phone && <a className="go-icon" href={tel(d.phone)} aria-label={`Call ${d.full_name}`}><Icon name="phone" size={18} /></a>}
              {d.phone && <a className="go-icon wa" target="_blank" rel="noopener" href={waLink(d.phone, `Hi ${d.full_name.split(' ')[0]}, this is the Umdriveni office.`)} aria-label={`WhatsApp ${d.full_name}`}><Icon name="chat" size={18} /></a>}
            </div>
          </div>;
        }) : <Empty icon="users" title="No drivers" text="Active drivers in this area show here." />)}

        <label className="go-test"><input type="checkbox" checked={tests} onChange={(e) => setTests(e.target.checked)} /> Show test rides and test drivers</label>
      </main>

      {picking && <PickDriver r={picking} data={data} onPick={(d) => assign(picking, d)} onClose={() => setPicking(null)} />}
    </div>
  );
}

function PickDriver({ r, data, onPick, onClose }: { r: Ride; data: Data; onPick: (d: Person) => void; onClose: () => void }) {
  const pickup = { lat: r.pickup_lat, lng: r.pickup_lng };
  const list = data.drivers
    .filter((d) => !!d.is_test === !!r.is_test && (!r.region || d.region === r.region))
    .map((d) => {
      const st = data.status.get(d.id), car = data.cars.get(d.id);
      const km = st?.lat != null && st?.lng != null ? distKm(pickup, { lat: st.lat, lng: st.lng }) : null;
      return { d, st, car, km, busy: data.busy.get(d.id), fits: !!car && (car.seats ?? 4) >= (r.passengers ?? 1), women: !r.women_only || d.gender === 'female' };
    })
    .sort((a, b) => Number(!!b.st?.online && !b.busy) - Number(!!a.st?.online && !a.busy) || (a.km ?? 999) - (b.km ?? 999));
  return (
    <div className="overlay" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="menu go-pick">
        <h3 style={{ fontSize: 19 }}>Assign a driver</h3>
        <p className="tiny muted" style={{ margin: '2px 0 10px' }}>{r.pickup_address} → {r.dropoff_address} · {money(r.est_fare)} · {r.passengers} pax{r.women_only ? ' · asks for a female driver' : ''}</p>
        <div className="go-pick-list">
          {list.length ? list.map(({ d, st, car, km, busy, fits, women }) => {
            const why = busy ? `Busy · ${STAGE[busy.status]}` : !car ? 'No active car' : !fits ? `Car too small (${car.seats} seats)` : '';
            return <button key={d.id} className={`go-pick-row ${st?.online && !why ? '' : 'dim'}`} disabled={!!why} onClick={() => onPick(d)}>
              <span className="grow"><b>{d.full_name}</b>{!women && <span className="tiny" style={{ color: '#B3261E' }}> · not female</span>}
                <span className="tiny muted" style={{ display: 'block' }}>{car ? `${car.color} ${car.make} ${car.model} · ${car.plate}` : 'No car'}{why ? ` · ${why}` : st?.online ? '' : ' · offline'}</span></span>
              <span className="go-km">{km != null ? `${km.toFixed(1)} km` : '—'}</span>
            </button>;
          }) : <p className="muted small">No drivers in this area.</p>}
        </div>
        <button className="btn ghost block" style={{ marginTop: 12 }} onClick={onClose}>Close</button>
      </div>
    </div>
  );
}

function Empty({ icon, title, text }: { icon: string; title: string; text: string }) {
  return <div className="go-empty"><Icon name={icon} size={28} /><b>{title}</b><span className="small muted">{text}</span></div>;
}
