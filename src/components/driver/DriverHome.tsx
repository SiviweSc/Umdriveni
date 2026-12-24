'use client';
import { track } from '@/lib/track';
import { WhoOnline } from './WhoOnline';
import { Icon } from '@/components/Icon';
import { ringTimes } from '@/lib/ringtone';
import { useCallback, useEffect, useRef, useState } from 'react';
import type * as Leaflet from 'leaflet';
import { errorText, supabase } from '@/lib/supabase';
import { beep } from '@/lib/api';
import { isIOS, keepAwake, memory, notificationsOn, pushSupported, refreshPush, signOutEverywhere } from '@/lib/session';
import { cashKept, money, money2, when } from '@/lib/money';
import { distKm, sizeText } from '@/lib/util';
import type { DriverProfile, Region, Vehicle } from '@/lib/database.types';
import { SosButton, SosSheet } from '@/components/Sos';
import { LeafletMap, carIcon, pinIcon, type LeafletNS } from '@/components/LeafletMap';
import { useToast } from '@/components/Toast';
import { CarStep, ProfileStep } from './Setup';
import { BadgeLine, RateRider, RiderFace, TripView, type Badge, type Party, type TripRide } from './Trip';
import { OfferSheet } from './Offer';
import { AlertsSheet, TestAlertButton, alertState } from './Alerts';
import { SignedContract } from '@/components/Contract';
import { DriverStatements } from './Statements';
import { BankDetails } from './Bank';
import { AddPlace } from './AddPlace';
import { Navigator, navLinks, type NavStop } from './Navigator';
import { CaseSheet, ChatSheet, HelpSheet, daysLeft, useTripChat, type DriverCase } from './Support';
import { isSunday, numBalance, payDayText, saDate, type Balance } from '@/lib/statements';

type Earnings = { todayTrips: number; today: number; todayCash: number; todayChange: number; week: number; weekTrips: number };
type Pt = { lat: number; lng: number };
type Rules = { min: number; applies_today: boolean; missed_limit: number; idle_min: number; trips_today: number; warnings_7d: number; last_offline: { kind: 'missed_requests' | 'idle'; at: string } | null };
const offlineWhy = (r: Rules) => r.last_offline?.kind === 'idle'
  ? `your app was closed for more than ${r.idle_min} minutes`
  : `you missed ${r.missed_limit} trip requests in a row`;

/** Today's minimum trips, the warning count, and why the driver was set offline. */
function RulesCard({ r, online }: { r: Rules; online: boolean }) {
  const [more, setMore] = useState(false);
  const done = r.trips_today >= r.min;
  const at = r.last_offline ? new Date(r.last_offline.at).toLocaleTimeString('en-ZA', { hour: '2-digit', minute: '2-digit' }) : '';
  return (
    <div className={`rules-card ${done ? 'ok' : ''}`}>
      {!online && r.last_offline && <div className="rules-off"><Icon name="alert" size={18} /><span>You were set offline at {at} because {offlineWhy(r)}. Go online again when you&apos;re ready to accept trips.</span></div>}
      {r.min > 0 && r.applies_today && <>
        <div className="row between" style={{ alignItems: 'center' }}>
          <b>{done ? `Thank you: ${r.trips_today} trips today 💚` : `Today: ${r.trips_today} of ${r.min} trips`}</b>
          <span className="rules-dots">{Array.from({ length: r.min }, (_, i) => <i key={i} className={i < r.trips_today ? 'on' : ''} />)}</span>
        </div>
        <div className="tiny muted" style={{ marginTop: 4 }}>{done ? 'Riders are still waiting: every extra trip helps.' : `Riders are waiting for cars. We'd really appreciate it if you could do at least ${r.min} trips a day.`}</div>
      </>}
      <button className="link tiny" style={{ marginTop: 6 }} onClick={() => setMore(!more)}>{more ? 'Hide' : 'How it works'}</button>
      {more && <ul className="rules-list tiny">
        {r.min > 0 && <li>We kindly ask every driver to do at least <b>{r.min} trips</b> a day, so riders don&apos;t wait long.</li>}
        {r.missed_limit > 0 && <li>Accept or pass every trip request. If you miss <b>{r.missed_limit} in a row</b>, you are set offline so riders don&apos;t wait.</li>}
        {r.idle_min > 0 && <li>Only be online when you can drive. If your app is closed for <b>{r.idle_min} minutes</b>, you are set offline. Tap Go offline when you stop.</li>}
      </ul>}
    </div>
  );
}

export function DriverHome({ profile: initial, regions, onSignContract }: { profile: DriverProfile; regions: Region[]; onSignContract?: () => void }) {
  const toast = useToast();
  const [profile, setProfile] = useState(initial);
  const [vehicle, setVehicle] = useState<Vehicle | null | undefined>(undefined);
  const [online, setOnline] = useState(false);
  const [me, setMe] = useState<Pt | null>(null);
  const [gpsError, setGpsError] = useState(false);
  const [trip, setTrip] = useState<TripRide | null>(null);
  const [nextTrip, setNextTrip] = useState<TripRide | null>(null); // a trip lined up after the current one
  const [sosOpen, setSosOpen] = useState(false);
  const [alertsAsk, setAlertsAsk] = useState(false);
  const [party, setParty] = useState<Party | null>(null);
  const [open, setOpen] = useState<TripRide[]>([]);
  const [badges, setBadges] = useState<Record<string, Badge>>({});
  const [earn, setEarn] = useState<Earnings | null>(null);
  const [editCar, setEditCar] = useState(false);
  const [profileSaved, setProfileSaved] = useState(false);
  // a rating the driver hadn't done yet when the app closed comes back
  const [rate, setRateState] = useState<{ rideId: string; name: string; noShow: boolean } | null>(memory.get('rate', null));
  const setRate = (r: typeof rate) => { setRateState(r); memory.set('rate', r); };
  const [notif, setNotif] = useState(true);
  const [accepting, setAccepting] = useState<string | null>(null);
  const [showContract, setShowContract] = useState(false);
  const [showHelp, setShowHelp] = useState(false);
  // drivers add the bank account Umdriveni pays them into
  const [bankOpen, setBankOpen] = useState(false);
  const [addPlace, setAddPlace] = useState(false);
  const [hasBank, setHasBank] = useState(true);
  // Monday payment day
  const [payday, setPayday] = useState<Balance | null>(null);
  const [payTick, setPayTick] = useState(0);
  const [blocked, setBlocked] = useState(0);
  const [rules, setRules] = useState<Rules | null>(null);
  const loadRules = useCallback(() => { supabase().rpc('my_rules').then(({ data }) => { if (data) setRules(data as Rules); }); }, []);
  useEffect(() => { loadRules(); const iv = setInterval(loadRules, 60000); return () => clearInterval(iv); }, [loadRules, profile.id]);
  useEffect(() => { supabase().rpc('my_pay_block').then(({ data }) => setBlocked(Number(data) || 0)); }, [profile.id, payTick]);
  useEffect(() => {
    supabase().rpc('driver_balances', { p_driver: profile.id }).then(({ data }) => setPayday(((data as Balance[] | null) ?? []).map(numBalance)[0] ?? null));
  }, [profile.id, payTick]);
  useEffect(() => {
    if (profile.is_test) return;
    supabase().rpc('driver_bank_status').then(({ data }) => setHasBank(((data as { driver_id: string }[] | null) ?? []).some((x) => x.driver_id === profile.id)));
  }, [profile.id, profile.is_test, bankOpen]);
  const [chatOpen, setChatOpen] = useState(false);
  const [cases, setCases] = useState<DriverCase[]>([]);
  const [caseOpen, setCaseOpen] = useState<string | null>(() => {
    if (typeof location === 'undefined') return null;
    const v = new URLSearchParams(location.search).get('case');
    if (v) history.replaceState(null, '', location.pathname);
    return v;
  });
  // a statement push opens /driver?statement=day|week
  const [statement, setStatement] = useState<'day' | 'week' | 'all' | null>(() => {
    if (typeof location === 'undefined') return null;
    const v = new URLSearchParams(location.search).get('statement');
    if (v) history.replaceState(null, '', location.pathname);
    return v === 'week' || v === 'day' || v === 'all' ? v : null;
  });

  const meRef = useRef<Pt | null>(null), onlineRef = useRef(false), lastSent = useRef(0), openIds = useRef<Set<string>>(new Set()), loadedOnce = useRef(false);
  const mapRef = useRef<{ map: Leaflet.Map; L: LeafletNS; layer: Leaflet.LayerGroup; me?: Leaflet.Marker } | null>(null);
  /** Follow the driver on the map until they drag it; the "my location" button turns following back on. */
  const followRef = useRef(true);
  const tripRef = useRef(false);
  /** in-app directions are showing: the map follows the car during the trip too */
  const navRef = useRef(false);
  /** Centre the map on the driver in the part of the map the bottom sheet doesn't cover. */
  const focusMe = useCallback((zoom?: number, animate = true) => {
    const h = mapRef.current, p = meRef.current;
    if (!h || !p) return;
    const z = zoom ?? Math.max(h.map.getZoom(), 16);
    const box = h.map.getContainer().getBoundingClientRect();
    const sheetTop = document.querySelector('.sheet')?.getBoundingClientRect().top ?? box.bottom;
    const visibleBottom = Math.max(box.top + box.height * 0.35, Math.min(sheetTop, box.bottom)) - box.top;
    const top = navRef.current ? 236 : 76; // the round buttons and earnings chip (and the directions banner)
    const targetY = top + (visibleBottom - top) / 2;
    const pt = h.map.project([p.lat, p.lng], z).add([0, box.height / 2 - targetY]);
    h.map.setView(h.map.unproject(pt, z), z, { animate });
  }, []);
  useEffect(() => { tripRef.current = !!trip; if (!trip) { followRef.current = true; focusMe(); } }, [trip, focusMe]);
  onlineRef.current = online;
  const area = regions.find((r) => r.id === profile.region) ?? regions[0];
  const sb = supabase();

  // ---------- loading
  const loadTrip = useCallback(async () => {
    const { data } = await sb.from('rides').select('*').eq('driver_id', profile.id).in('status', ['accepted', 'arrived', 'in_progress']).order('accepted_at').returns<TripRide[]>();
    const all = data ?? [];
    const t = all.find((r) => !r.queued_after) ?? all[0] ?? null;
    const nx = all.find((r) => r.id !== t?.id) ?? null;
    setTrip(t); setNextTrip(nx);
    if (nx && !badges[nx.id]) sb.rpc('rider_badge', { p_ride_id: nx.id }).then(({ data: b }) => { const x = (b as Badge[] | null)?.[0]; if (x) setBadges((m) => ({ ...m, [nx.id]: x })); });
    if (t) { const { data: p } = await sb.rpc('ride_party', { p_ride_id: t.id }); setParty(((p as Party[] | null) ?? [])[0] ?? null); } else setParty(null);
    return t;
  }, [sb, profile.id]);
  const loadOpen = useCallback(async () => {
    const since = new Date(Date.now() - 15 * 60000).toISOString(); // older requests were most likely abandoned
    const { data } = await sb.from('rides').select('*').eq('status', 'requested').gte('requested_at', since).order('requested_at').returns<TripRide[]>();
    // auto-dispatch: a request being offered to another driver isn't shown; one offered to me pops up (OfferSheet)
    const list = (data ?? []).filter((r) => (r.dispatch_status !== 'auto' || r.offer_driver_id === profile.id) && (!r.women_only || profile.gender === 'female'));
    const fresh = list.filter((r) => !openIds.current.has(r.id) && r.offer_driver_id !== profile.id);
    if (onlineRef.current && loadedOnce.current && fresh.length) ringTimes('trip', 2); // a new request: ring ring
    loadedOnce.current = true;
    openIds.current = new Set(list.map((r) => r.id));
    setOpen(list);
    const need = list.map((r) => r.id).filter((id) => !badges[id]);
    if (need.length) {
      const got = await Promise.all(need.map(async (id) => [id, ((await sb.rpc('rider_badge', { p_ride_id: id })).data as Badge[] | null)?.[0]] as const));
      setBadges((b) => ({ ...b, ...Object.fromEntries(got.filter((x): x is readonly [string, Badge] => !!x[1])) }));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sb]);
  const loadEarnings = useCallback(async () => {
    const since = new Date(); since.setDate(since.getDate() - 6); since.setHours(0, 0, 0, 0);
    const { data } = await sb.from('rides').select('driver_earnings,completed_at,cash_received,change_credit,payment_method,final_fare,est_fare,discount_amount,wallet_applied').eq('driver_id', profile.id).eq('status', 'completed').gte('completed_at', since.toISOString())
      .returns<{ driver_earnings: number; completed_at: string; cash_received: number | null; change_credit: number; payment_method: string; final_fare: number | null; est_fare: number; discount_amount: number; wallet_applied: number }[]>();
    const all = data ?? [], today = new Date().toDateString();
    const t = all.filter((r) => new Date(r.completed_at).toDateString() === today);
    const sum = (a: typeof all, k: keyof (typeof all)[number]) => a.reduce((s, r) => s + Number(r[k] || 0), 0);
    setEarn({ todayTrips: t.length, today: sum(t, 'driver_earnings'), todayCash: t.reduce((x, r) => x + cashKept(r), 0), todayChange: sum(t, 'change_credit'), week: sum(all, 'driver_earnings'), weekTrips: all.length });
  }, [sb, profile.id]);

  const sendLocation = useCallback(async (force = false) => {
    const p = meRef.current;
    if (!force && Date.now() - lastSent.current < 10000) return; // no GPS yet: still say "the app is open"
    lastSent.current = Date.now();
    // the heartbeat never switches the driver online: the office's rules may have set them offline
    const { data, error } = await sb.rpc('driver_ping', { p_lat: p?.lat ?? null, p_lng: p?.lng ?? null });
    if (!error && data === false && onlineRef.current) {
      onlineRef.current = false; setOnline(false); loadRules();
      toast('You have been set offline. Go online again when you are ready to accept trips.', true);
    }
  }, [sb, loadRules, toast]);

  // ---------- first load: car, online status, trip, requests, earnings. This is what "pick up where you left off" rests on.
  useEffect(() => {
    (async () => {
      const [{ data: v }, { data: ds }] = await Promise.all([
        sb.from('vehicles').select('*').eq('driver_id', profile.id).limit(1).returns<Vehicle[]>(),
        sb.from('driver_status').select('*').eq('driver_id', profile.id).maybeSingle<{ online: boolean }>(),
      ]);
      setVehicle(v?.[0] ?? null);
      setOnline(!!ds?.online);
      await Promise.all([loadTrip(), loadOpen(), loadEarnings()]);
      refreshPush();
      setNotif(notificationsOn() || !pushSupported() && !isIOS());
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [profile.id]);

  // ---------- GPS: always on while the driver screen is open, so the car shows on the map
  useEffect(() => {
    if (!navigator.geolocation) return;
    const id = navigator.geolocation.watchPosition((pos) => {
      const p = { lat: pos.coords.latitude, lng: pos.coords.longitude };
      meRef.current = p; setMe(p); setGpsError(false);
      const h = mapRef.current;
      if (h) {
        if (!h.me) { h.me = h.L.marker([p.lat, p.lng], { icon: carIcon(h.L, true), zIndexOffset: 1000 }).addTo(h.map); focusMe(17, false); }
        else { h.me.setLatLng([p.lat, p.lng]); if (followRef.current && (!tripRef.current || navRef.current)) focusMe(); }
      }
      sendLocation();
    }, () => setGpsError(true), { enableHighAccuracy: true, maximumAge: 5000 });
    return () => navigator.geolocation.clearWatch(id);
  }, [sendLocation, focusMe]);

  // keep the screen on while online; let it sleep when offline
  useEffect(() => {
    keepAwake(online || !!trip);
    const again = () => { if (document.visibilityState === 'visible') { keepAwake(onlineRef.current); loadOpen(); loadTrip(); sendLocation(true); } };
    document.addEventListener('visibilitychange', again);
    return () => document.removeEventListener('visibilitychange', again);
  }, [online, trip, loadOpen, loadTrip, sendLocation]);

  // ---------- live: new requests, payments, cancellations; plus a 15-second safety refresh
  useEffect(() => {
    const ch = sb.channel('next-driver-feed').on('postgres_changes', { event: '*', schema: 'public', table: 'rides' }, (msg) => {
      const n = msg.new as Partial<TripRide> | undefined;
      if (n?.id && n.status === 'cancelled') setNextTrip((x) => { if (x?.id === n.id) { toast('Your next rider cancelled'); return null; } return x; });
      setTrip((t) => {
        if (!t || !n || n.id !== t.id) return t;
        if (n.status === 'cancelled') { toast('The rider cancelled this trip' + (n.cancel_reason ? `: ${n.cancel_reason}` : ''), true); memory.set(`cash_${t.id}`, null); return null; }
        if (n.pay_status === 'paid' && t.pay_status !== 'paid') { navigator.vibrate?.([100, 60, 100]); toast(`Card payment received: ${money(n.paid_amount ?? t.est_fare)}. You can start the trip.`); }
        if (n.payment_method === 'cash' && t.payment_method !== 'cash') toast('The rider switched to cash');
        if (n.stops && n.stops.length > (t.stops?.length ?? 0)) { beep(); navigator.vibrate?.([200, 100, 200]); toast(`Your rider added a stop: ${n.stops[n.stops.length - 1]!.address}. New fare ${money(n.est_fare ?? t.est_fare)}${+(n.stop_cash_due ?? 0) > 0 ? `: collect ${money(n.stop_cash_due!)} more at the drop-off` : ''}.`); }
        return { ...t, ...n } as TripRide;
      });
      loadOpen();
    }).subscribe();
    const iv = setInterval(() => { loadOpen(); loadTrip(); sendLocation(true); }, 15000);
    return () => { sb.removeChannel(ch); clearInterval(iv); };
  }, [sb, loadOpen, loadTrip, sendLocation, toast]);

  // ---------- notices from the office (live)
  const loadCases = useCallback(async () => {
    const { data } = await sb.from('driver_cases').select('*').eq('driver_id', profile.id).order('opened_at', { ascending: false }).limit(20);
    setCases((data as DriverCase[]) ?? []);
    const { data: p } = await sb.from('profiles').select('suspended').eq('id', profile.id).maybeSingle();
    if (p) setProfile((x) => ({ ...x, suspended: !!p.suspended }));
  }, [sb, profile.id]);
  useEffect(() => {
    loadCases();
    const ch = sb.channel('my-cases').on('postgres_changes', { event: '*', schema: 'public', table: 'driver_cases', filter: `driver_id=eq.${profile.id}` }, () => loadCases()).subscribe();
    return () => { sb.removeChannel(ch); };
  }, [sb, profile.id, loadCases]);
  const openCases = cases.filter((c) => c.status === 'open');
  const caseShown = cases.find((c) => c.id === caseOpen) ?? null;

  // ---------- trip chat with the rider
  const chat = useTripChat(trip?.driver_id ? trip.id : null, profile.id, (m) => { if (!chatOpen) { beep(); toast('💬 Rider: ' + m.body.slice(0, 80)); } });

  // ---------- map pins
  useEffect(() => {
    const h = mapRef.current; if (!h) return;
    h.layer.clearLayers();
    if (trip) {
      h.L.marker([trip.pickup_lat, trip.pickup_lng], { icon: pinIcon(h.L, 'a') }).addTo(h.layer);
      h.L.marker([trip.dropoff_lat, trip.dropoff_lng], { icon: pinIcon(h.L, 'b') }).addTo(h.layer);
      (trip.stops ?? []).forEach((x, i) => h.L.marker([x.lat, x.lng], { icon: h.L.divIcon({ className: 'pin-icon s', html: `<b>${i + 1}</b>`, iconSize: [20, 20] }) }).addTo(h.layer));
    } else if (online) open.forEach((r) => h.L.marker([r.pickup_lat, r.pickup_lng], { icon: pinIcon(h.L, 'a') }).addTo(h.layer).bindTooltip(money(r.est_fare)));
  }, [trip, open, online]);

  // ---------- directions: open by themselves when a trip is accepted and when it starts (to the pickup, then via the stops to the drop-off)
  const [navOn, setNavOn] = useState(true);
  const navStops: NavStop[] = !trip || trip.queued_after ? []
    : trip.status === 'accepted' ? [{ lat: +trip.pickup_lat, lng: +trip.pickup_lng, label: 'the pickup' }]
    : trip.status === 'in_progress' ? [...(trip.stops ?? []).map((x, i) => ({ lat: +x.lat, lng: +x.lng, label: `stop ${i + 1}` })), { lat: +trip.dropoff_lat, lng: +trip.dropoff_lng, label: 'the drop-off' }]
    : [];
  const navStage = trip ? `${trip.id}:${trip.status}` : '';
  useEffect(() => { if (navStage) setNavOn(true); }, [navStage]);
  const showNav = navOn && navStops.length > 0;
  useEffect(() => { navRef.current = showNav; if (showNav) { followRef.current = true; setTimeout(() => focusMe(17), 50); } }, [showNav, focusMe]);
  const getMap = useCallback(() => mapRef.current, []);

  async function toggle(skipAlerts = false) {
    const goingOnline = !online;
    // trips are offered to one driver at a time with 3 minutes to answer: alerts must be on to go online
    if (goingOnline && !skipAlerts && alertState() !== 'on') { setAlertsAsk(true); return; }
    setAlertsAsk(false); setNotif(notificationsOn() || !pushSupported() && !isIOS());
    setOnline(goingOnline);
    const p = meRef.current;
    const { error } = await sb.rpc('set_driver_status', { p_online: goingOnline, p_lat: p?.lat ?? null, p_lng: p?.lng ?? null });
    if (error) { setOnline(!goingOnline); return toast(errorText(error), true); }
    toast(goingOnline ? 'You are online' : 'You are offline');
    track(goingOnline ? 'driver_online' : 'driver_offline');
    loadOpen(); loadRules();
  }
  async function accept(id: string) {
    setAccepting(id);
    const { error } = await sb.rpc('accept_ride', { p_ride_id: id });
    setAccepting(null);
    if (error) { toast(errorText(error), true); return loadOpen(); }
    toast(trip ? 'Next trip lined up: finish this trip first, then go to the pickup' : 'Ride accepted: head to the pickup'); await loadTrip(); sendLocation(true);
  }
  async function pass(id: string, reason: string) {
    const { error } = await sb.rpc('pass_ride', { p_ride_id: id, p_reason: reason || null });
    if (error) toast(errorText(error), true); else toast('Passed to the next driver');
    loadOpen();
  }

  // ---------- a trip offered to me alone (auto-dispatch)
  // while driving a trip (rider in the car) with nothing lined up, a trip that starts near the drop-off can be offered as the next one
  const canNext = !trip || (trip.status === 'in_progress' && !nextTrip);
  const offered = canNext && online ? open.find((r) => r.dispatch_status === 'auto' && r.offer_driver_id === profile.id && (!r.offer_expires_at || +new Date(r.offer_expires_at) > Date.now() - 2000)) : undefined;
  const openToAll = open.filter((r) => r.dispatch_status !== 'auto');

  // ---------- what the sheet shows
  const first = profile.full_name.split(' ')[0] || 'driver';
  let body: React.ReactNode;
  if (vehicle === undefined) body = <p className="muted">Loading…</p>;
  else if (!profile.onboarded && !profileSaved) body = <ProfileStep profile={profile} onDone={(p) => { setProfile({ ...profile, ...p }); setProfileSaved(true); }} />;
  else if (!vehicle || editCar || !profile.onboarded) body = <CarStep profile={profile} vehicle={vehicle} onboarding={!profile.onboarded} onCancel={() => setEditCar(false)} onDone={(v) => { setVehicle(v); setEditCar(false); setProfile({ ...profile, onboarded: true }); loadOpen(); }} />;
  else if (!vehicle.is_active) body = <><h2>Hi {first}</h2><div className="notice" style={{ marginTop: 14 }}>Your car ({vehicle.plate}) has been taken off the road by the Umdriveni office. Contact them to get back on the road.</div></>;
  else if (trip) body = <TripView ride={trip} party={party} badge={badges[trip.id]} unread={chatOpen ? 0 : chat.unread} onChat={() => { setChatOpen(true); chat.clear(); }}
    onChange={(r) => { setTrip(r); if (!r) { loadTrip(); loadOpen(); loadEarnings(); loadRules(); } }} onRate={(rideId, name, noShow) => setRate({ rideId, name, noShow })}
    next={nextTrip ? <NextTripCard ride={nextTrip} badge={badges[nextTrip.id]} /> : null}
    nav={navStops.length ? { links: navLinks(navStops), open: navOn, onOpen: () => setNavOn(true) } : undefined} />;
  else {
    const owe = earn ? earn.todayCash - earn.today : 0;
    body = (
      <>
        <div className="row between"><h2>Hi {first}</h2><span className="plate">{vehicle.plate}</span></div>
        <p className="muted small">{vehicle.color} {vehicle.make} {vehicle.model} · {sizeText(vehicle)} · <button className="link small" onClick={() => setEditCar(true)}>Edit car</button></p>
        {blocked > 0 && <button className="week-card late" onClick={() => setStatement('all')}><Icon name="lock" size={22} /><span className="grow"><b>You can&apos;t go online until you pay {money2(blocked)}</b><span className="tiny">It&apos;s been owed for more than a week. Pay, then tap here to upload your proof of payment.</span></span><span>›</span></button>}
        {!notif ? <div className="notify-card" style={{ marginTop: 10 }}><span className="ic"><Icon name="bell" /></span><div className="grow"><b>Turn on trip alerts</b><div className="small">Trips go to the nearest driver first, with 3 minutes to accept. You need alerts to go online.</div></div><button className="btn sm" onClick={() => setAlertsAsk(true)}>Turn on</button></div>
          : <div className="row" style={{ gap: 8, marginTop: 10, alignItems: 'center' }}><span className="pill green"><Icon name="bell" size={14} /> Trip alerts on</span><TestAlertButton /></div>}
        {gpsError && <div className="notice err" style={{ marginTop: 10 }}>Turn on your phone&apos;s location so riders can find you.</div>}
        {openCases.map((c) => (
          <button key={c.id} className={`case-banner ${c.suspended ? 'sus' : ''}`} onClick={() => setCaseOpen(c.id)}>
            <Icon name="alert" size={22} /><span className="grow"><b>{c.suspended ? 'Suspended: ' : 'Notice: '}{c.title}</b><span className="tiny">{daysLeft(c)} day{daysLeft(c) === 1 ? '' : 's'} left to fix it · tap for details</span></span><span>›</span>
          </button>
        ))}
        {profile.suspended && !online
          ? <button className="big-toggle off" style={{ marginTop: 12, opacity: 0.55 }} onClick={() => openCases[0] ? setCaseOpen(openCases[0].id) : setShowHelp(true)}>Suspended: can&apos;t go online</button>
          : <button className={`big-toggle ${online ? 'on' : 'off'}`} style={{ marginTop: 12 }} onClick={() => toggle()}>{online ? 'Go offline' : 'Go online'}</button>}
        {online && <p className="tiny muted" style={{ marginTop: 6, textAlign: 'center' }}>Keep the app open while you&apos;re online. Tap Go offline when you stop driving.</p>}
        <WhoOnline region={profile.region} refreshKey={online} />
        {rules && <RulesCard r={rules} online={online} />}
        <div className="grid2" style={{ marginTop: 14 }}>
          <div className="stat"><div className="tiny muted">Today ({earn?.todayTrips ?? 0} trips)</div><div className="n" style={{ fontSize: 22 }}>{money2(earn?.today)}</div></div>
          <div className="stat"><div className="tiny muted">Last 7 days ({earn?.weekTrips ?? 0})</div><div className="n" style={{ fontSize: 22 }}>{money2(earn?.week)}</div></div>
        </div>
        {!!earn?.todayTrips && <p className="tiny muted" style={{ marginTop: 8 }}>Cash you kept today {money2(earn.todayCash)}{earn.todayChange ? ` (incl. ${money2(earn.todayChange)} wallet change)` : ''} · {owe >= 0 ? <>hand over to Umdriveni <b>{money2(owe)}</b></> : <>Umdriveni owes you <b>{money2(-owe)}</b></>}</p>}
        {payday && blocked === 0 && (payday.pay_state === 'due_today' || payday.pay_state === 'overdue') && <button className={`week-card ${payday.pay_state === 'overdue' ? 'late' : 'due'}`} onClick={() => setStatement('all')}><Icon name="calendar" size={22} /><span className="grow"><b>{payDayText(payday).title}</b><span className="tiny">Tap to upload your proof of payment</span></span><span>›</span></button>}
        {!hasBank && <button className="week-card" onClick={() => setBankOpen(true)}><Icon name="bank" size={22} /><span className="grow"><b>Add your bank details</b><span className="tiny">So Umdriveni can pay you what it owes you</span></span><span>›</span></button>}
        <button className="week-card" onClick={() => setAddPlace(true)}><Icon name="pin" size={22} /><span className="grow"><b>Add a place to the map</b><span className="tiny">A shop, village or spot riders can&apos;t find? Pin it</span></span><span>›</span></button>
        {isSunday(saDate()) && !!earn?.weekTrips && <button className="week-card" onClick={() => setStatement('week')}><Icon name="calendar" size={22} /><span className="grow"><b>Your week is done</b><span className="tiny">See your weekly recap and what&apos;s due</span></span><span>›</span></button>}
        <div className="row wrap" style={{ gap: 8, marginTop: 10 }}>
          <button className="btn sm ghost" onClick={() => setStatement('all')}>My statement &amp; payments</button>
          <button className="btn sm ghost" onClick={() => setShowHelp(true)}>Help &amp; support</button>
          <button className="btn sm ghost" onClick={() => setShowContract(true)}>{profile.contract_version ? 'My signed contract' : 'Read the driver contract'}</button>
        </div>
        {!profile.contract_version && onSignContract && <div className="notice" style={{ marginTop: 10 }}><b>Please sign your driver contract.</b> It only takes a minute. <button className="link small" onClick={onSignContract}>Sign now</button></div>}
        <h3 style={{ marginTop: 20, fontSize: 18 }}>{online ? `Ride requests (${openToAll.length})` : 'You are offline'}</h3>
        <div className="stack" style={{ marginTop: 10 }}>
          {!online ? <p className="muted small">Go online to start receiving ride requests{area ? ` in ${area.name}` : ''}.</p>
            : openToAll.length ? openToAll.map((r) => {
              const b = badges[r.id];
              return (
                <div key={r.id} className="req">
                  <div className="row between"><b style={{ fontSize: 20 }}>{money(r.est_fare)}</b><span className="small muted">{me ? `${distKm(me, { lat: r.pickup_lat, lng: r.pickup_lng }).toFixed(1)} km away` : ''}</span></div>
                  <div className="small" style={{ marginTop: 6 }}><span className="dot g" /> {r.pickup_address}</div>
                  <div className="small">⬛ {r.dropoff_address}</div>
                  {b && <div className="row" style={{ gap: 10, marginTop: 8 }}>{b.face ? <RiderFace path={b.face} /> : b.photo ? <img className="avatar sm photo" src={b.photo} alt="" /> : <div className="avatar sm">{(b.first_name || 'R')[0]}</div>}<div className="tiny"><b>{b.first_name || 'Rider'}</b><br /><BadgeLine b={b} /></div></div>}
                  {r.for_name && <div className="tiny" style={{ marginTop: 4, fontWeight: 700, color: 'var(--green)' }}>For {r.for_name}</div>}
                  <div className="tiny muted" style={{ marginTop: 4 }}>{r.passengers || 1} passenger{(r.passengers || 1) > 1 ? 's' : ''} · {Number(r.est_distance_km).toFixed(1)} km trip{Number(r.approach_km) >= 0.5 ? ` + ${Number(r.approach_km).toFixed(1)} km from town` : ''} · {r.payment_method === 'card' ? 'card' : 'cash'} · requested {when(r.requested_at)}</div>
                  <button className="btn sun block" style={{ marginTop: 10 }} disabled={accepting === r.id} onClick={() => accept(r.id)}>{accepting === r.id ? 'Accepting…' : 'Accept'}</button>
                </div>
              );
            }) : <p className="muted small">Waiting for requests… keep this page open. New trips are offered to the nearest driver first, with a sound and a WhatsApp message.</p>}
        </div>
      </>
    );
  }

  return (
    <div className={`shell${showNav ? ' nav-on' : ''}`}>
      <div className="float-top">
        <button className="circle" aria-label="Sign out" title="Sign out" onClick={() => confirm('Sign out of Umdriveni on this phone? You will go offline.') && sb.rpc('set_driver_status', { p_online: false }).then(signOutEverywhere)}>
          <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9" /></svg></button>
        <button className="earn-chip" onClick={() => setStatement('day')} aria-label="Today's earnings, open my statement">
          <b>{money2(earn?.today ?? 0)}</b><span>Today{earn?.todayTrips ? ` · ${earn.todayTrips} trip${earn.todayTrips === 1 ? '' : 's'}` : ''}</span></button>
        <button className="circle" aria-label="My location" onClick={() => { followRef.current = true; focusMe(17); }}>
          <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden><circle cx="12" cy="12" r="7" /><circle cx="12" cy="12" r="2" fill="currentColor" /><path d="M12 1v4M12 19v4M1 12h4M19 12h4" /></svg></button>
      </div>
      {showNav && trip && <Navigator key={navStage} me={me} stops={navStops} getMap={getMap} onClose={() => setNavOn(false)}
        title={trip.status === 'accepted' ? `To pickup: ${trip.pickup_address}` : `To drop-off: ${trip.dropoff_address}`} />}
      <SosButton rideId={trip?.id} who="driver" name={profile.full_name} phone={profile.phone} />
      {alertsAsk && <AlertsSheet onReady={() => toggle(true)} onSkip={() => toggle(true)} onClose={() => setAlertsAsk(false)} />}
      {offered && <OfferSheet key={`${offered.id}-${offered.offer_expires_at}`} ride={offered} me={me} busy={accepting === offered.id} onAccept={() => accept(offered.id)} onPass={(why) => pass(offered.id, why)}
        after={trip ? { lat: trip.dropoff_lat, lng: trip.dropoff_lng, address: trip.dropoff_address } : null} />}
      <div className="mapwrap">
        <LeafletMap className="map" zoomControl={false} center={area ? [area.center_lat, area.center_lng] : [-30.5243, 27.3669]} zoom={14}
          onReady={(map, L) => {
            mapRef.current = { map, L, layer: L.layerGroup().addTo(map) };
            map.on('dragstart', () => { followRef.current = false; });
            if (meRef.current) { mapRef.current.me = L.marker([meRef.current.lat, meRef.current.lng], { icon: carIcon(L, true), zIndexOffset: 1000 }).addTo(map); focusMe(17, false); }
            setOpen((o) => [...o]);
          }} />
        <aside className="sheet"><div className="sheet-body">{body}</div></aside>
      </div>
      {profile.is_test && <div className="test-banner" title="QA test account: only meets test riders, never counts in earnings">TEST ACCOUNT · not real trips</div>}
      {showContract && (
        <div className="overlay" onClick={(e) => e.target === e.currentTarget && setShowContract(false)}>
          <div className="menu">
            <div className="row between"><h3 style={{ fontSize: 20 }}>My driver contract</h3><button className="circle green" style={{ width: 38, height: 38 }} aria-label="Close" onClick={() => setShowContract(false)}>✕</button></div>
            <SignedContract driverId={profile.id} name={profile.full_name} onSign={!profile.contract_version && onSignContract ? () => { setShowContract(false); onSignContract(); } : undefined} />
          </div>
        </div>
      )}
      {showHelp && <HelpSheet name={profile.full_name} phone={profile.phone} tripRef={trip ? String(trip.id).slice(0, 8).toUpperCase() : undefined} onClose={() => setShowHelp(false)} onSos={() => { setShowHelp(false); setSosOpen(true); }} />}
      {sosOpen && <SosSheet rideId={trip?.id} who="driver" name={profile.full_name} phone={profile.phone} onClose={() => setSosOpen(false)} />}
      {chatOpen && trip && <ChatSheet rideId={trip.id} me={profile.id} riderName={party?.for_name || party?.rider_name || 'Your rider'} onClose={() => { setChatOpen(false); chat.clear(); }} />}
      {caseShown && <CaseSheet c={caseShown} name={profile.full_name} onClose={() => setCaseOpen(null)} onChanged={loadCases} />}
      {bankOpen && <BankDetails onClose={() => setBankOpen(false)} />}
      {addPlace && <AddPlace driverId={profile.id} start={meRef.current ?? (area ? { lat: area.center_lat, lng: area.center_lng } : { lat: -30.5243, lng: 27.3669 })} onClose={() => setAddPlace(false)} />}
      {statement && <DriverStatements driverId={profile.id} start={statement} onClose={() => { setStatement(null); setPayTick((x) => x + 1); }} />}
      {rate && <RateRider rideId={rate.rideId} name={rate.name} noShow={rate.noShow} onClose={() => setRate(null)} />}
    </div>
  );
}

/** The trip lined up after the current one: shown on the trip screen so the driver knows where to go next. */
function NextTripCard({ ride, badge }: { ride: TripRide; badge?: Badge }) {
  return (
    <div className="next-trip">
      <div className="row between"><b><Icon name="flag" size={16} /> Next trip</b><span className="pill">{money(ride.est_fare)} · {ride.payment_method === 'card' ? 'card' : 'cash'}</span></div>
      <div className="small" style={{ marginTop: 6 }}><b>{badge?.first_name ?? 'Rider'}</b> · {ride.passengers || 1} passenger{(ride.passengers || 1) === 1 ? '' : 's'}</div>
      <div className="small"><span className="muted">Pickup:</span> {ride.pickup_address}<br /><span className="muted">To:</span> {ride.dropoff_address}</div>
      <p className="tiny muted" style={{ margin: '6px 0 0' }}>The rider knows you&apos;re finishing this trip first. When you complete it, this one opens with directions to the pickup.</p>
    </div>
  );
}
