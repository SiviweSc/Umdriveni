'use client';
import { track } from '@/lib/track';
import { NightRuleBanner, NightRulePopup, useNightStatus } from './NightRule';
import { waitRuleOf } from '@/lib/wait';
import { Icon, iconSvg, type IconName } from '@/components/Icon';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type * as Leaflet from 'leaflet';
import { errorText, supabase } from '@/lib/supabase';
import { enableNotifications, notificationsOn, pushSupported, refreshPush, signOutEverywhere } from '@/lib/session';
import { distKm, fareAt, regionOf, STATUS_LABEL, ACTIVE, stopFare } from '@/lib/util';
import { money, money2 } from '@/lib/money';
import type { Promo, Region, Ride, Settings } from '@/lib/database.types';
import { cleanCode, discountFor, type Quote, type Rewards, type Spot } from '@/lib/rider';
import { addRecent, allPlaces, frequentSpots, GPS_HELP, locateMe, placeLabel, priceTrip, route } from '@/lib/places';
import { cardGateway, removeSavedCard, verifyPayment, type CardGateway } from '@/lib/pay';
import { LeafletMap, carIcon, pinIcon, type LeafletNS } from '@/components/LeafletMap';
import { useToast } from '@/components/Toast';
import { ChatSheet, useTripChat } from '@/components/driver/Support';
import type { RiderProfile } from './RiderApp';
import { SearchScreen } from './SearchScreen';
import { SlideToAccept } from './Slide';
import { RideView, type ChangeTx, type Party, NoDrivers, type Supply } from './RideView';
import { HelpCentre } from './HelpCentre';
import { IdentitySheet, InboxSheet, useInbox } from './Identity';
import { InviteSheet, loadPromos, PosterPopup, ProfileSheet, RiderMenu, TripsSheet, WalletSheet, ZiKipani } from './Extras';
import { SosButton, SosSheet } from '@/components/Sos';
import { ACTIVE_ORDER, DrinksPromo, Eats, OrderTracker, ShopCard, useShop, type Order } from './Shop';
import { callFn } from '@/lib/api';

type Which = 'pickup' | 'dropoff';
type StopMode = 'book' | 'trip';
const stopIcon = (L: LeafletNS, n: number) => L.divIcon({ className: 'pin-icon s', html: `<b>${n}</b>`, iconSize: [20, 20] });
const WORD: Record<Which, string> = { pickup: 'pickup', dropoff: 'destination' };
const PROMO_KEY = 'umd_promo';
const stored = (k: string) => { try { return localStorage.getItem(k) ?? ''; } catch { return ''; } };
const forget = (k: string) => { try { localStorage.removeItem(k); } catch { /* ignore */ } };
const ROUTE_STYLE = { color: '#1F5A43', weight: 5, opacity: 0.95, lineCap: 'round' as const, lineJoin: 'round' as const };

/** Booking, the live trip and everything around it, for riders. */
export function RiderHome({ profile: initialProfile, settings, regions }: { profile: RiderProfile; settings: Settings; regions: Region[] }) {
  const [profile, setProfile] = useState(initialProfile);
  const toast = useToast();
  const sb = supabase();
  const towns = regions.map((r) => r.name).join(' and ') || 'Sterkspruit';
  const [region, setRegion] = useState<Region | null>(() => regions.find((r) => r.id === stored('umd_region')) ?? regions[0] ?? null);
  // ---------- booking
  const [pickup, setPickup] = useState<Spot | null>(null);
  const [dropoff, setDropoff] = useState<Spot | null>(null);
  const [baseQuote, setQuote] = useState<Quote | null>(null);
  const [note, setNote] = useState('');
  const [pax, setPax] = useState(1);
  const [women, setWomen] = useState(!!initialProfile.women_comfort);
  const [pay, setPay] = useState<'cash' | 'card'>('cash');
  // waiting fees put on the rider's account on an earlier card trip: paid in cash with the next ride
  const [dues, setDues] = useState<{ amount: number; trip_on: string }[]>([]);
  const owed = dues.reduce((a, d) => a + Number(d.amount), 0);
  const loadDues = () => { supabase().rpc('my_dues').then(({ data }) => setDues(((data as { amount: number; trip_on: string }[] | null) ?? []))); };
  useEffect(loadDues, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (owed > 0 && pay === 'card') setPay('cash'); }, [owed, pay]);
  const [forOther, setForOther] = useState(false);
  const [forName, setForName] = useState(''), [forPhone, setForPhone] = useState('');
  const [gps, setGps] = useState<'idle' | 'busy' | 'error'>('idle'), [gpsMsg, setGpsMsg] = useState('');
  const [search, setSearch] = useState<Which | null>(null);
  const [mapPick, setMapPick] = useState<{ which: Which; hint: string; stop?: StopMode } | null>(null);
  // stops between pickup and destination (max 2): chosen while booking, or added to a live cash trip
  const [stops, setStops] = useState<Spot[]>([]);
  const [stopMode, setStopMode] = useState<StopMode | null>(null);
  const [stopOffer, setStopOffer] = useState<{ spot: Spot; xkm: number; xmin: number; fare: number } | null>(null);
  const [stopBusy, setStopBusy] = useState(false);
  const [pinLabel, setPinLabel] = useState<{ text: string; bad: boolean; lift: boolean }>({ text: 'Move the map', bad: false, lift: false });
  const [freq, setFreq] = useState<{ mine: Spot[]; all: Spot[] }>({ mine: [], all: [] });
  const [carsOnline, setCarsOnline] = useState(0);
  const [supply, setSupply] = useState<Supply | null>(null);
  // booking for later
  const [when, setWhen] = useState<'now' | 'later'>('now');
  const [laterDay, setLaterDay] = useState(0);
  const [laterTime, setLaterTime] = useState('');
  const [booked, setBooked] = useState<Ride[]>([]);
  const [laterOpen, setLaterOpen] = useState(false);
  // drinks from The Spot
  const { shops, count: shopItems } = useShop();
  const [shopOpen, setShopOpen] = useState(false);
  const night = useNightStatus();
  const [nightDone, setNightDone] = useState(false);
  const [orders, setOrders] = useState<Order[]>([]);
  // ---------- money
  const [wallet, setWallet] = useState({ balance: 0, pending: 0 });
  const [useWallet, setUseWallet] = useState(true);
  const [rewards, setRewards] = useState<Rewards | null>(null);
  const [useReward, setUseReward] = useState(true);
  const [promo, setPromo] = useState<{ code: string; percent: number } | null>(null);
  const [promoOpen, setPromoOpen] = useState(false), [promoText, setPromoText] = useState(''), [promoMsg, setPromoMsg] = useState('');
  const promoTried = useRef(false);
  const [cards, setCards] = useState<CardGateway>({ fn: 'payfast', on: false });
  const loadCards = useCallback(() => { cardGateway().then(setCards).catch(() => {}); }, []);
  // ---------- the ride
  const [ride, setRide] = useState<Ride | null>(null);
  useEffect(() => { if (!ride) loadDues(); }, [ride?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const [party, setParty] = useState<Party | null>(null);
  const [changes, setChanges] = useState<ChangeTx[]>([]);
  const [chatFor, setChatFor] = useState<{ ride: Ride; name?: string | null } | null>(null);
  const [help, setHelp] = useState<{ ride: Ride | null } | null>(null);
  const [sheet, setSheet] = useState<'menu' | 'trips' | 'wallet' | 'invite' | 'profile' | 'zk' | 'inbox' | 'identity' | null>(null);
  const inbox = useInbox(sheet === 'menu');
  const [promos, setPromos] = useState<Promo[]>([]);
  const [me, setMe] = useState<{ lat: number; lng: number } | null>(null);
  const [notif, setNotif] = useState(true);
  const [sosOpen, setSosOpen] = useState(false);
  // "Install Umdriveni app" (Android / Chrome); iPhone users add it from Safari's Share menu
  const [install, setInstall] = useState<{ prompt: () => Promise<void> } | null>(null);
  useEffect(() => {
    const f = (e: Event) => { e.preventDefault(); setInstall(e as unknown as { prompt: () => Promise<void> }); };
    addEventListener('beforeinstallprompt', f);
    return () => removeEventListener('beforeinstallprompt', f);
  }, []);
  const iosNotInstalled = typeof navigator !== 'undefined' && /iphone|ipad/i.test(navigator.userAgent) && !(navigator as unknown as { standalone?: boolean }).standalone;

  // ---------- map
  const mapRef = useRef<{ map: Leaflet.Map; L: LeafletNS; layer: Leaflet.LayerGroup; cars: Leaflet.LayerGroup; me: Leaflet.LayerGroup; driver?: Leaflet.Marker } | null>(null);
  const [mapReady, setMapReady] = useState(0);
  const live = useRef({ pickup, dropoff, ride, mapPick, search, region, stops });
  live.current = { pickup, dropoff, ride, mapPick, search, region, stops };

  // the price for the pickup time (now, or the booked time): the office's late-hours rate is applied quietly here and in request_ride
  const [minute, setMinute] = useState(0);
  useEffect(() => { const t = setInterval(() => setMinute((m) => m + 1), 60000); return () => clearInterval(t); }, []);
  const quote = useMemo(() => {
    if (!baseQuote || baseQuote.fixed) return baseQuote;
    const at = when === 'later' && laterTime ? laterDate(laterDay, laterTime) : new Date();
    return { ...baseQuote, fare: fareAt(baseQuote.fare, settings, at, pax) };
  }, [baseQuote, when, laterDay, laterTime, settings, minute, pax]); // eslint-disable-line react-hooks/exhaustive-deps

  const rewardsLeft = +(rewards?.available ?? 0);
  const discPct = promo ? promo.percent : useReward && rewardsLeft > 0 ? +(rewards?.pct ?? 0) : 0;
  const disc = quote ? discountFor(quote.fare, discPct) : 0;
  const walletUse = useWallet && wallet.balance > 0 && quote ? Math.min(wallet.balance, quote.fare - disc) : 0;
  const due = quote ? Math.max(0, quote.fare - disc - walletUse) : 0;

  const loadWallet = useCallback(async () => {
    const { data } = await sb.rpc('my_wallet');
    const d = (data as { balance: number; pending: number }[] | null)?.[0];
    setWallet({ balance: +(d?.balance ?? 0), pending: +(d?.pending ?? 0) });
  }, [sb]);
  const loadRewards = useCallback(async () => { const { data } = await sb.rpc('my_rewards'); setRewards((data as Rewards) ?? null); }, [sb]);
  const loadChanges = useCallback(async () => {
    const { data } = await sb.from('wallet_tx').select('id,amount,note').eq('user_id', profile.id).eq('status', 'pending').eq('kind', 'change_credit').order('created_at', { ascending: false }).limit(3);
    setChanges((data as ChangeTx[]) ?? []);
  }, [sb, profile.id]);
  const loadFreq = useCallback(async (r: Region | null) => { setFreq(await frequentSpots(profile.id, r, regions).catch(() => ({ mine: [], all: [] }))); }, [profile.id, regions]);

  const loadBooked = useCallback(async () => {
    const { data } = await sb.from('rides').select('*').eq('rider_id', profile.id).eq('status', 'scheduled').order('scheduled_for').limit(5);
    setBooked((data as Ride[]) ?? []);
  }, [sb, profile.id]);
  const loadOrders = useCallback(async () => {
    const since = new Date(Date.now() - 12 * 3600e3).toISOString();
    const { data } = await sb.from('orders').select('*').eq('rider_id', profile.id).gte('created_at', since).order('created_at', { ascending: false }).limit(5);
    const recent = Date.now() - 3 * 3600e3;
    setOrders(((data as Order[]) ?? []).filter((o) => ACTIVE_ORDER.includes(o.status) || (o.pay_status === 'paid' && ['delivered', 'returned', 'cancelled'].includes(o.status) && +new Date(o.delivered_at ?? o.created_at) > recent)));
  }, [sb, profile.id]);
  useEffect(() => {
    loadOrders();
    const live = orders.some((o) => ACTIVE_ORDER.includes(o.status));
    if (!live) return;
    const iv = setInterval(loadOrders, 15000);
    return () => clearInterval(iv);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loadOrders, orders.map((o) => o.status).join()]);
  async function cancelOrder(o: Order) {
    if (!confirm('Cancel your drinks order? The money goes into your Umdriveni wallet.')) return;
    const { error } = await sb.rpc('cancel_order', { p_order: o.id, p_reason: 'Cancelled by the customer', p_to_wallet: true });
    if (error) return toast(errorText(error), true);
    toast('Order cancelled. The money is in your wallet.'); loadOrders(); loadWallet();
  }

  // a booked ride is released to drivers 15 minutes before: open it as soon as that happens
  useEffect(() => {
    loadBooked();
    if (ride) return;
    const iv = setInterval(async () => {
      const soon = booked.some((b) => +new Date(b.scheduled_for!) - Date.now() < 20 * 60000);
      if (!soon) return;
      const { data: act } = await sb.from('rides').select('*').eq('rider_id', profile.id).eq('kind', 'ride').in('status', [...ACTIVE]).order('requested_at', { ascending: false }).limit(1);
      if (act?.[0]) { openRide(act[0] as Ride); loadBooked(); }
    }, 30000);
    return () => clearInterval(iv);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ride?.id, booked.length]);

  // first load: active ride, wallet, rewards, card gateway
  useEffect(() => {
    (async () => {
      const { data: act } = await sb.from('rides').select('*').eq('rider_id', profile.id).eq('kind', 'ride').in('status', [...ACTIVE]).order('requested_at', { ascending: false }).limit(1);
      if (act?.[0]) openRide(act[0] as Ride);
    })();
    loadWallet(); loadRewards(); loadChanges(); refreshPush();
    cardGateway().then((c) => { setCards(c); if (!c.on) setPay('cash'); });
    setNotif(notificationsOn() || !pushSupported());
    // codes from ?promo= links (kept by the classic app too)
    const pp = new URLSearchParams(location.search);
    if (pp.get('promo')) { try { localStorage.setItem(PROMO_KEY, cleanCode(pp.get('promo'))); } catch { /* ignore */ } }
    if (pp.get('invite')) setSheet('invite');
    else if (pp.get('profile')) setSheet('profile');
    else if (pp.get('zk')) setSheet('zk');
    loadPromos().then(setPromos).catch(() => {});
    // back from a card gateway's own page (Yoco, or PayFast without the in-app window)
    const payRide = pp.get('ride'), payRes = pp.get('pay'), payOrder = pp.get('order');
    if (payOrder && payRes) (async () => {
      // back from PayFast with a drinks order: PayFast confirms with us a few seconds later
      const check = () => callFn<{ pay_status?: string }>('payfast', { action: 'order_verify', order_id: payOrder }).catch(() => ({ pay_status: undefined }));
      let v = await check();
      if (v.pay_status !== 'paid' && payRes === 'success') {
        toast('Payment is being confirmed…');
        for (let i = 0; i < 20 && v.pay_status !== 'paid'; i++) { await new Promise((ok) => setTimeout(ok, 3000)); v = await check(); }
      }
      toast(v.pay_status === 'paid' ? 'Paid! We\'re sending your order to The Spot.' : payRes === 'success' ? 'PayFast is still confirming your payment. Your order shows here as soon as it arrives.' : 'Payment not completed. Your order wasn\'t placed.', v.pay_status !== 'paid' && payRes !== 'success');
      loadOrders();
    })();
    if (payRide && payRes) cardGateway().then(async (c) => {
      let v = await verifyPayment(payRide, c.fn);
      if (v.pay_status !== 'paid' && payRes === 'success') {
        // PayFast confirms with us a few seconds after the rider is back: keep checking for up to a minute
        toast('Payment is being confirmed…');
        for (let i = 0; i < 20 && v.pay_status !== 'paid'; i++) { await new Promise((ok) => setTimeout(ok, 3000)); v = await verifyPayment(payRide, c.fn).catch(() => v); }
      }
      toast(v.pay_status === 'paid' ? 'Payment received. Your driver can start the trip' : payRes === 'success' ? 'PayFast is still confirming your payment. Your driver will see it as soon as it arrives.' : 'Payment not completed. Try again, or switch to cash.', v.pay_status !== 'paid' && payRes !== 'success');
      if (v.pay_status) setRide((r) => (r && r.id === payRide ? { ...r, ...v } as Ride : r));
    });
    if ([...pp.keys()].length) history.replaceState(null, '', location.pathname);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => { loadFreq(region); }, [region, loadFreq]);

  // ---------- choose a pickup or destination; price the trip once both are set
  const choose = useCallback(async (p: Spot, which: Which) => {
    const g = regionOf(p, regions);
    if (!g) return toast(`That spot is outside the Umdriveni areas (${towns}).`, true);
    const { pickup: pu, dropoff: dr } = live.current;
    if (which === 'dropoff' && pu && regionOf(pu, regions)?.id !== g.id) {
      const town = regionOf(pu, regions)?.name ?? 'your town';
      return toast(`Your pickup is in ${town}, so choose a destination in ${town}. Umdriveni trips stay in one town.`, true);
    }
    const other = which === 'pickup' ? dr : pu;
    if (other && distKm(other, p) < 0.15) return toast(`That's the same place as your ${which === 'pickup' ? 'destination' : 'pickup'}. Choose a different spot.`, true);
    let a = pu, b = dr;
    const spot: Spot = { lat: p.lat, lng: p.lng, name: p.name || 'Finding the name…', icon: p.icon, acc: which === 'pickup' ? p.acc : undefined };
    if (which === 'pickup') {
      a = spot; setPickup(spot); setNote('');
      if (g.id !== live.current.region?.id) { setRegion(g); try { localStorage.setItem('umd_region', g.id); } catch { /* ignore */ } }
      if (dr && regionOf(dr, regions)?.id !== g.id) { b = null; setDropoff(null); setStops([]); toast(`Pickup is now in ${g.name}. Choose a destination in ${g.name}.`); }
    } else { b = spot; setDropoff(spot); }
    if (spot.acc == null) track('place_set', { which, name: p.name, town: g.id });
    setQuote(null);
    if (spot.name === 'Finding the name…') {
      const name = await placeLabel(spot, g);
      const named = { ...spot, name };
      if (which === 'pickup') { setPickup((x) => (x === spot ? named : x)); a = named; } else { setDropoff((x) => (x === spot ? named : x)); b = named; }
      if (spot.acc == null) addRecent(named); // GPS fixes aren't "recent places"
    } else if (spot.acc == null) addRecent(spot);
    if (a && b) {
      const q = await priceTrip(a, b, settings, regions, g, live.current.stops);
      const cur = live.current;
      if (cur.ride || !cur.pickup || !cur.dropoff || distKm(cur.pickup, a) > 0.01 || distKm(cur.dropoff, b) > 0.01) return; // changed while pricing
      setQuote(q);
      track('quote', { km: Math.round(q.km * 10) / 10, fare: fareAt(q.fare, settings, new Date()), town: g.id, from: a.name, to: b.name });
    }
  }, [regions, settings, towns, toast]);

  // ---------- stops
  const repriceWith = useCallback(async (list: Spot[]) => {
    const { pickup: a, dropoff: b } = live.current; if (!a || !b) return;
    setQuote(null);
    const q = await priceTrip(a, b, settings, regions, regionOf(a, regions), list);
    const cur = live.current;
    if (cur.ride || cur.stops !== list) return; // changed while pricing
    setQuote(q);
  }, [settings, regions]);
  const pickStop = useCallback(async (p: Spot, mode: StopMode) => {
    const { pickup: a, dropoff: b, ride: r, stops: cur } = live.current;
    const from = r ? { lat: +r.pickup_lat, lng: +r.pickup_lng } : a;
    const to = r ? { lat: +r.dropoff_lat, lng: +r.dropoff_lng } : b;
    if (!from || !to) return;
    const g = regionOf(from, regions);
    if (!g || regionOf(p, regions)?.id !== g.id) return toast(`Stops must be in ${g?.name ?? 'the same town'}, like the rest of your trip.`, true);
    if (distKm(p, to) < 0.1) return toast('That is your destination already.', true);
    if (distKm(p, from) < 0.1 || cur.some((x) => distKm(x, p) < 0.1)) return toast('That spot is already on your trip.', true);
    const spot: Spot = { lat: p.lat, lng: p.lng, name: p.name || (await placeLabel(p, g)), icon: p.icon };
    addRecent(spot); track('stop_set', { mode, name: spot.name, n: cur.length + 1 });
    if (mode === 'book') {
      if (cur.length >= 2) return;
      const list = [...cur, spot]; setStops(list); await repriceWith(list);
      return;
    }
    if (!r) return;
    const prev = cur.length ? cur[cur.length - 1]! : from;
    const [now, withStop] = await Promise.all([route(prev, to), route(prev, to, [spot])]);
    const xkm = Math.max(0, withStop.km - now.km), xmin = Math.max(0, withStop.min - now.min);
    setStopOffer({ spot, xkm, xmin, fare: stopFare(r, settings, xkm, xmin) });
  }, [regions, settings, toast, repriceWith]);
  const removeStop = (i: number) => { const list = stops.filter((_, j) => j !== i); setStops(list); repriceWith(list); };
  const addStopNow = async () => {
    const r = ride, o = stopOffer; if (!r || !o) return;
    setStopBusy(true);
    const { data, error } = await sb.rpc('add_ride_stop', { p_ride_id: r.id, p_lat: o.spot.lat, p_lng: o.spot.lng, p_address: o.spot.name,
      p_extra_km: +o.xkm.toFixed(2), p_extra_min: +o.xmin.toFixed(1), p_accept_fare: o.fare });
    setStopBusy(false);
    if (error) return toast(errorText(error), true);
    setStopOffer(null); setRide(data as Ride);
    track('stop_added_trip', { fare: o.fare, was: +r.est_fare });
    toast(r.driver_id ? 'Stop added. Your driver has been told.' : 'Stop added to your trip.');
  };
  const canAddStop = !!ride && ride.kind === 'ride' && ride.payment_method === 'cash' && ride.pay_status !== 'paid'
    && ['requested', 'accepted', 'arrived', 'in_progress'].includes(ride.status) && (ride.stops?.length ?? 0) < 2;

  // ---------- my location
  const showMe = useCallback((f: { lat: number; lng: number; acc: number }) => {
    const h = mapRef.current; if (!h) return;
    h.me.clearLayers();
    h.L.circle([f.lat, f.lng], { radius: Math.min(f.acc, 500), color: '#2D7FF9', weight: 1, fillColor: '#2D7FF9', fillOpacity: 0.12, interactive: false }).addTo(h.me);
    h.L.marker([f.lat, f.lng], { icon: h.L.divIcon({ className: 'me-dot', iconSize: [18, 18] }), interactive: false }).addTo(h.me);
  }, []);
  // GPS pickup: pinned as soon as the phone has a usable fix, then quietly moved as the fix gets sharper (for up to 15 s),
  // unless the rider has chosen another pickup in the meantime. A rough fix asks them to place the pin themselves.
  const useMyLocation = useCallback(async (silent = false) => {
    const h = mapRef.current;
    if (live.current.ride) { if (party?.driver_lat != null && party.driver_lng != null) h?.map.setView([party.driver_lat, party.driver_lng], 16); return; }
    setGps('busy'); setGpsMsg('');
    const mayPin = () => { const p = live.current.pickup; return !live.current.ride && !live.current.mapPick && (!silent || !p || p.acc != null); };
    let pinned: { lat: number; lng: number } | null = null;
    const pin = (x: { lat: number; lng: number; acc: number }) => { pinned = x; return choose({ lat: x.lat, lng: x.lng, name: '', acc: x.acc }, 'pickup'); };
    try {
      const f = await locateMe((x) => {
        showMe(x);
        if (!regionOf(x, regions)) return;
        if (!live.current.pickup) h?.map.setView([x.lat, x.lng], 17);
        if (x.acc <= 60 && mayPin()) {
          if (!pinned || distKm(pinned, x) > 0.012) pin(x);
          else setPickup((p) => (p && p.acc != null ? { ...p, acc: x.acc } : p));
        }
      }, { wantAcc: 12, maxMs: 15000 });
      showMe(f); setMe(f); setGps('idle'); if (!silent) setSearch(null);
      if (!regionOf(f, regions)) { toast(`You're outside the Umdriveni areas (${towns}). You can still book a ride for someone who is there.`); setForOther(true); setSearch('pickup'); return; }
      if (!mayPin()) return;
      if (f.acc > 150 && !pinned) {
        startMapPick('pickup', f, `Your phone could only find you to within about ${f.acc > 999 ? '1 km' : `${f.acc} m`}. Move the map so the pin is exactly where the driver should fetch you.`);
        return;
      }
      if (!pinned || distKm(pinned, f) > 0.012) await pin(f);
      else setPickup((p) => (p && p.acc != null ? { ...p, acc: f.acc } : p));
      track('gps_pin', { acc: f.acc, silent: silent ? 1 : 0 });
    } catch (e) {
      const msg = GPS_HELP[(e as { code?: number })?.code ?? 2] ?? GPS_HELP[2]!;
      setGps('error'); setGpsMsg(msg); if (!silent) toast(msg, true);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [regions, towns, choose, showMe, toast, party]);

  // ---------- the office's live map: where the rider is (once when the app finds them; every ~20 s while they have a trip)
  const lastPing = useRef(0);
  const ping = useCallback((p: { lat: number; lng: number; acc?: number }, force = false) => {
    if (!force && Date.now() - lastPing.current < 20000) return;
    lastPing.current = Date.now();
    sb.rpc('rider_ping', { p_lat: p.lat, p_lng: p.lng, p_acc: p.acc != null ? Math.round(p.acc) : null }).then(() => {}, () => {});
  }, [sb]);
  useEffect(() => { if (me) ping(me, true); }, [me, ping]);
  const tripLive = !!ride && ['requested', 'accepted', 'arrived', 'in_progress'].includes(ride.status);
  useEffect(() => {
    if (!tripLive || !navigator.geolocation) return;
    const id = navigator.geolocation.watchPosition((pos) => ping({ lat: pos.coords.latitude, lng: pos.coords.longitude, acc: pos.coords.accuracy }),
      () => {}, { enableHighAccuracy: true, maximumAge: 10000 });
    return () => navigator.geolocation.clearWatch(id);
  }, [tripLive, ping]);

  // ---------- choose on the map: the map slides under a fixed pin
  const startMapPick = (which: Which, at?: { lat: number; lng: number } | null, hint = '') => {
    setSearch(null);
    const h = mapRef.current;
    const start = at ?? (which === 'pickup' ? live.current.pickup : live.current.dropoff) ?? (which === 'dropoff' ? live.current.pickup : null);
    if (h && start) h.map.setView([start.lat, start.lng], Math.max(h.map.getZoom(), 16));
    setMapPick({ which, hint });
  };
  const confirmMapPick = async () => {
    const h = mapRef.current, mp = mapPick; if (!h || !mp) return;
    const c = h.map.getCenter();
    setMapPick(null);
    if (mp.stop) return pickStop({ lat: c.lat, lng: c.lng, name: pinLabel.text === 'Finding the name…' || pinLabel.bad ? '' : pinLabel.text }, mp.stop);
    await choose({ lat: c.lat, lng: c.lng, name: pinLabel.text === 'Finding the name…' || pinLabel.bad ? '' : pinLabel.text }, mp.which);
    if (mp.which === 'pickup' && !live.current.dropoff) setSearch('dropoff');
  };
  useEffect(() => {
    const h = mapRef.current; if (!h || !mapPick) return;
    let t: ReturnType<typeof setTimeout>;
    const label = () => {
      const c = h.map.getCenter(), p = { lat: c.lat, lng: c.lng }, g = regionOf(p, regions);
      const pu = live.current.pickup;
      if (!g) return setPinLabel({ text: 'Outside the Umdriveni areas', bad: true, lift: false });
      if (mapPick.which === 'dropoff' && pu && regionOf(pu, regions)?.id !== g.id) return setPinLabel({ text: `Outside ${regionOf(pu, regions)?.name}: trips stay in one town`, bad: true, lift: false });
      setPinLabel({ text: 'Finding the name…', bad: false, lift: false });
      clearTimeout(t);
      t = setTimeout(async () => { const n = await placeLabel(p, g); const cc = h.map.getCenter(); if (Math.abs(cc.lat - c.lat) < 1e-6 && Math.abs(cc.lng - c.lng) < 1e-6) setPinLabel({ text: n, bad: false, lift: false }); }, 450);
    };
    const lift = () => setPinLabel((x) => ({ ...x, lift: true }));
    h.map.on('movestart', lift); h.map.on('moveend', label); label();
    return () => { clearTimeout(t); h.map.off('movestart', lift); h.map.off('moveend', label); };
  }, [mapPick, regions, mapReady]);

  // ---------- drawing the map
  useEffect(() => {
    const h = mapRef.current; if (!h) return;
    h.layer.clearLayers();
    if (mapPick) return;
    if (pickup) h.L.marker([pickup.lat, pickup.lng], { icon: pinIcon(h.L, 'a') }).addTo(h.layer);
    if (dropoff) h.L.marker([dropoff.lat, dropoff.lng], { icon: pinIcon(h.L, 'b') }).addTo(h.layer);
    stops.forEach((x, i) => h.L.marker([x.lat, x.lng], { icon: stopIcon(h.L, i + 1) }).addTo(h.layer));
    if (quote?.line) h.L.polyline(quote.line, ROUTE_STYLE).addTo(h.layer);
    // fit everything in the part of the map the sheet doesn't cover
    const sh = (document.querySelector('.sheet') as HTMLElement | null)?.offsetHeight ?? innerHeight * 0.5;
    const pad = innerWidth <= 760 ? { paddingTopLeft: [40, 90] as [number, number], paddingBottomRight: [40, Math.min(sh + 24, innerHeight - 200)] as [number, number] } : { paddingTopLeft: [440, 80] as [number, number], paddingBottomRight: [60, 60] as [number, number] };
    if (quote?.line && quote.line.length > 1) h.map.fitBounds(h.L.polyline(quote.line).getBounds(), pad);
    else if (pickup && dropoff) h.map.fitBounds(h.L.latLngBounds([[pickup.lat, pickup.lng], [dropoff.lat, dropoff.lng]]), pad);
    else if (pickup || dropoff) { const p = (pickup ?? dropoff)!; h.map.setView([p.lat, p.lng], 16); }
  }, [pickup, dropoff, quote, mapPick, mapReady, stops]);

  // cars online (hidden once a driver is on the way)
  useEffect(() => {
    const load = async () => {
      const h = mapRef.current;
      if (ride && ride.status !== 'requested') { h?.cars.clearLayers(); return; }
      // cars_online(): positions rounded to ~100 m, no driver ids (drivers can't be tracked)
      const { data } = await sb.rpc('cars_online');
      const list = (data as { lat: number | null; lng: number | null }[]) ?? [];
      setCarsOnline(list.length);
      if (!h) return;
      h.cars.clearLayers();
      list.filter((d) => d.lat != null && d.lng != null).forEach((d) => h.L.marker([d.lat!, d.lng!], { icon: carIcon(h.L) }).addTo(h.cars));
    };
    load(); const iv = setInterval(load, 15000);
    return () => clearInterval(iv);
  }, [sb, ride, mapReady]);

  // drivers online and free near the pickup: tell the rider honestly before and while they wait
  const supplyAt = ride?.status === 'requested' ? { lat: +ride.pickup_lat, lng: +ride.pickup_lng } : !ride && pickup ? { lat: pickup.lat, lng: pickup.lng } : null;
  const supplyKey = supplyAt ? `${supplyAt.lat.toFixed(3)},${supplyAt.lng.toFixed(3)}` : '';
  useEffect(() => {
    if (!supplyKey) { setSupply(null); return; }
    const [lat, lng] = supplyKey.split(',').map(Number);
    const load = () => sb.rpc('drivers_available', { p_lat: lat, p_lng: lng }).then(({ data }) => { if (data) setSupply(data as Supply); });
    load(); const iv = setInterval(load, 20000);
    return () => clearInterval(iv);
  }, [sb, supplyKey]);

  // a tap on the map starts "choose on the map" there
  useEffect(() => {
    const h = mapRef.current; if (!h) return;
    const click = (e: Leaflet.LeafletMouseEvent) => {
      const c = live.current;
      if (c.ride || c.search) return;
      if (c.mapPick) return h.map.panTo(e.latlng);
      startMapPick(!c.pickup ? 'pickup' : 'dropoff', { lat: e.latlng.lat, lng: e.latlng.lng });
    };
    h.map.on('click', click);
    return () => { h.map.off('click', click); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mapReady]);

  // shops, clinics, schools… on the map (more appear as you zoom in); tap one to use it
  useEffect(() => {
    const h = mapRef.current; if (!h) return;
    let dead = false;
    const layer = h.L.layerGroup().addTo(h.map);
    let list: Spot[] = [];
    const minZoom = (p: Spot) => (p.own ? (p.popular ? 13 : 15) : ['Hospital'].includes(p.category ?? '') ? 13 : ['Clinic', 'School', 'Police station', 'Shopping centre'].includes(p.category ?? '') ? 14 : ['Restaurant / café', 'Church', 'Shop'].includes(p.category ?? '') ? 16 : 15);
    const draw = () => {
      layer.clearLayers();
      const z = h.map.getZoom();
      for (const p of list) {
        if (z < minZoom(p)) continue;
        const label = z >= 16 || p.own ? `<b>${p.name.replace(/[<>&]/g, '')}</b>` : '';
        const m = h.L.marker([p.lat, p.lng], { icon: h.L.divIcon({ className: `poi${p.own ? ' own' : ''}`, html: `<span>${iconSvg(p.icon, 14)}</span>${label}`, iconSize: [26, 26] }) }).addTo(layer);
        m.on('click', (e) => {
          h.L.DomEvent.stopPropagation(e);
          const c = live.current;
          if (c.ride || c.search) return;
          if (c.mapPick) { h.map.panTo([p.lat, p.lng]); return; }
          const box = document.createElement('div'); box.className = 'poi-pop';
          box.innerHTML = `<b>${p.name.replace(/[<>&]/g, '')}</b>${p.category ? `<div class="tiny muted">${p.category}</div>` : ''}<div class="row" style="gap:6px;margin-top:8px"><button class="btn sm ghost" data-use="pickup">Pickup here</button><button class="btn sm" data-use="dropoff">Go here</button></div>`;
          const pop = h.L.popup({ closeButton: false, offset: [0, -8], className: 'umd-pop' }).setLatLng([p.lat, p.lng]).setContent(box).openOn(h.map);
          box.querySelectorAll<HTMLButtonElement>('[data-use]').forEach((b) => (b.onclick = () => { h.map.closePopup(pop); choose({ ...p }, b.dataset.use as Which); }));
        });
      }
    };
    allPlaces(region).then((l) => { if (dead) return; list = l; draw(); }).catch(() => {});
    h.map.on('zoomend', draw);
    return () => { dead = true; h.map.off('zoomend', draw); layer.remove(); };
  }, [mapReady, region, choose]);

  // a poster's "Get a ride there"
  const rideTo = (p: Promo) => {
    if (live.current.ride) return toast('Finish your current ride first', true);
    if (p.lat == null || p.lng == null) return;
    const name = p.venue_name || p.title;
    if (live.current.pickup && distKm(live.current.pickup, { lat: p.lat, lng: p.lng }) < 0.15) return toast(`You're already at ${name}`);
    choose({ lat: p.lat, lng: p.lng, name }, 'dropoff');
    if (!live.current.pickup) useMyLocation();
    toast(`Destination set: ${name}`);
  };

  // first visit: find the rider
  useEffect(() => { if (mapReady === 1 && !live.current.ride) useMyLocation(true); }, [mapReady, useMyLocation]);

  // ---------- the ride: realtime + an 8-second safety net, and where the driver is
  const refreshParty = useCallback(async (r: Ride) => {
    if (!r.driver_id) return;
    const { data } = await sb.rpc('ride_party', { p_ride_id: r.id });
    const p = (data as Party[] | null)?.[0] ?? null;
    setParty(p);
    const h = mapRef.current;
    if (h && p?.driver_lat != null && p.driver_lng != null && ['accepted', 'arrived', 'in_progress'].includes(r.status)) {
      if (!h.driver) h.driver = h.L.marker([p.driver_lat, p.driver_lng], { icon: carIcon(h.L), zIndexOffset: 900 }).addTo(h.map);
      else h.driver.setLatLng([p.driver_lat, p.driver_lng]);
    } else if (h?.driver) { h.driver.remove(); h.driver = undefined; }
  }, [sb]);
  const openRide = useCallback((r: Ride) => {
    setRide(r); setSearch(null); setMapPick(null);
    setPickup({ lat: r.pickup_lat, lng: r.pickup_lng, name: r.pickup_address });
    setDropoff({ lat: r.dropoff_lat, lng: r.dropoff_lng, name: r.dropoff_address });
  }, []);
  // an active ride's route (through its stops) and price; redrawn when a stop is added
  const rideStops = ride?.stops?.length ?? 0, rideFare = ride?.est_fare;
  useEffect(() => {
    const r = live.current.ride; if (!r) return;
    const list: Spot[] = (r.stops ?? []).map((x) => ({ lat: +x.lat, lng: +x.lng, name: x.address }));
    setStops(list);
    route({ lat: r.pickup_lat, lng: r.pickup_lng }, { lat: r.dropoff_lat, lng: r.dropoff_lng }, list).then((q) => { if (live.current.ride?.id === r.id) setQuote({ ...q, approachKm: 0, approachMin: 0, fare: +r.est_fare, fixed: true }); });
  }, [ride?.id, rideStops, rideFare]);
  const rideId = ride?.id;
  useEffect(() => {
    if (!rideId) return;
    const ch = sb.channel(`ride-${rideId}`)
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'rides', filter: `id=eq.${rideId}` }, (p) => {
        const n = p.new as Ride;
        setRide((old) => {
          if (old && old.status !== n.status) { navigator.vibrate?.(200); toast(STATUS_LABEL[n.status] ?? n.status); if (+n.change_credit > 0) loadChanges(); }
          return n;
        });
        refreshParty(n);
      }).subscribe();
    const iv = setInterval(async () => {
      const { data } = await sb.from('rides').select('*').eq('id', rideId).single();
      if (data) setRide((old) => { const n = data as Ride; if (old && (old.status !== n.status || old.pay_status !== n.pay_status)) { if (old.status !== n.status) toast(STATUS_LABEL[n.status] ?? n.status); return n; } return old; });
      if (data) refreshParty(data as Ride);
    }, 8000);
    return () => { sb.removeChannel(ch); clearInterval(iv); };
  }, [sb, rideId, refreshParty, toast, loadChanges]);
  useEffect(() => { if (ride) refreshParty(ride); }, [ride?.id, ride?.status, refreshParty]); // eslint-disable-line react-hooks/exhaustive-deps

  // trip chat: unread count + a toast for new messages while it's closed
  const chatOpen = useRef(false); chatOpen.current = !!chatFor;
  const chat = useTripChat(ride?.driver_id ? ride.id : null, profile.id, (m) => { if (!chatOpen.current) { navigator.vibrate?.([60, 40, 60]); toast(`💬 Driver: ${m.body.slice(0, 80)}`); } });

  const resetBooking = () => {
    const h = mapRef.current;
    if (h?.driver) { h.driver.remove(); h.driver = undefined; }
    setRide(null); setParty(null); setPickup(null); setDropoff(null); setStops([]); setStopOffer(null); setQuote(null); setNote(''); setForOther(false); setForName(''); setForPhone('');
    loadWallet(); loadFreq(region); useMyLocation(true);
  };

  // ---------- promo codes
  const applyPromo = async (code: string, quiet = false) => {
    code = cleanCode(code); if (!code) return;
    const { data, error } = await sb.rpc('check_promo', { p_code: code });
    const res = (error ? { ok: false, message: errorText(error) } : data) as { ok: boolean; code?: string; percent?: number; message?: string };
    if (res?.ok) { setPromo({ code: res.code ?? code, percent: +(res.percent ?? 0) }); setPromoOpen(false); setPromoMsg(''); toast(res.message ?? 'Promo code applied'); }
    else if (quiet) { toast(res?.message || "That promo code can't be used", true); forget(PROMO_KEY); }
    else setPromoMsg(res?.message || "That code didn't work");
  };
  useEffect(() => {
    if (quote && !promo && !promoTried.current && stored(PROMO_KEY)) { promoTried.current = true; applyPromo(stored(PROMO_KEY), true); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [quote]);

  // ---------- book
  const laterAt = when === 'later' && laterTime ? laterDate(laterDay, laterTime) : null;
  async function cancelBooked(b: Ride) {
    if (!confirm(`Cancel your ${laterLabel(new Date(b.scheduled_for!))} ride to ${b.dropoff_address}?`)) return;
    const { error } = await sb.rpc('cancel_ride', { p_ride_id: b.id, p_reason: 'Rider cancelled a booked ride' });
    if (error) return toast(errorText(error), true);
    toast('Booked ride cancelled'); loadBooked(); loadWallet();
  }
  const requestRide = async (reset: () => void) => {
    if (when === 'later' && !laterAt) { reset(); return toast('Choose a day and time for your ride', true); }
    if (!pickup || !dropoff || !quote) return reset();
    // Women's comfort: saved on the profile, and copied onto the ride as it's booked
    if (settings.womens_comfort && women !== !!profile.women_comfort) {
      const { error: we } = await sb.rpc('set_women_comfort', { p_on: women });
      if (we) { reset(); return toast(errorText(we), true); }
      setProfile({ ...profile, women_comfort: women });
    }
    if (forOther && (!forName.trim() || forPhone.replace(/\D/g, '').length < 9)) { reset(); return toast("Add the passenger's name and cellphone number", true); }
    const { data, error } = await sb.rpc('request_ride', {
      p_pickup_lat: pickup.lat, p_pickup_lng: pickup.lng, p_pickup_address: (note.trim() ? `${pickup.name} (${note.trim()})` : pickup.name).slice(0, 200),
      p_dropoff_lat: dropoff.lat, p_dropoff_lng: dropoff.lng, p_dropoff_address: dropoff.name,
      p_distance_km: +quote.km.toFixed(2), p_duration_min: +quote.min.toFixed(1),
      p_approach_km: +(quote.approachKm || 0).toFixed(2), p_approach_min: +(quote.approachMin || 0).toFixed(1),
      p_payment_method: pay === 'card' && cards.on ? 'card' : 'cash', p_passengers: pax,
      p_for_name: forOther ? forName.trim() : null, p_for_phone: forOther ? forPhone.trim() : null,
      p_accept_fare: quote.fare, p_use_wallet: walletUse > 0,
      p_promo_code: promo?.code ?? null, p_use_reward: !promo && useReward && rewardsLeft > 0,
      p_scheduled_for: laterAt ? laterAt.toISOString() : null,
      p_stops: stops.length ? stops.map((x) => ({ lat: x.lat, lng: x.lng, address: x.name })) : null,
    });
    if (error) {
      reset(); const m = errorText(error); toast(m, true);
      track('book_failed', { msg: m, pay: pay === 'card' && cards.on ? 'card' : 'cash', later: laterAt ? 1 : 0 });
      if (promo && /promo code/i.test(m)) { setPromo(null); forget(PROMO_KEY); }
      if (/profile photo/i.test(m)) location.href = '/?next=ride';
      return;
    }
    const r = data as Ride;
    track('book', { fare: +r.est_fare, pay: r.payment_method, later: r.status === 'scheduled' ? 1 : 0, town: r.region });
    if (+r.wallet_applied > 0) loadWallet();
    if (r.discount_kind === 'promo') forget(PROMO_KEY);
    setPromo(null); setPromoOpen(false); promoTried.current = true;
    if (r.discount_kind) loadRewards();
    if (r.status === 'scheduled') {
      toast(`Booked for ${laterLabel(new Date(r.scheduled_for!))}. We'll start finding your driver 15 minutes before.`);
      setWhen('now'); resetBooking(); loadBooked();
      if (!notificationsOn() && pushSupported() && typeof Notification !== 'undefined' && Notification.permission === 'default') enableNotifications().then(() => setNotif(notificationsOn()));
      return;
    }
    openRide(r);
    if (!notificationsOn() && pushSupported() && typeof Notification !== 'undefined' && Notification.permission === 'default') enableNotifications().then(() => setNotif(notificationsOn()));
  };

  // frequent spots as one-tap chips (hides the ones already chosen)
  const chips = useMemo(() => {
    const out: (Spot & { mine?: boolean })[] = [];
    for (const x of [...freq.mine.map((m) => ({ ...m, mine: true })), ...freq.all]) {
      if (out.length >= 6 || !regionOf(x, regions) || out.some((o) => distKm(o, x) < 0.1)) continue;
      if ((pickup && distKm(pickup, x) < 0.15) || (dropoff && distKm(dropoff, x) < 0.15)) continue;
      out.push(x);
    }
    return out;
  }, [freq, regions, pickup, dropoff]);

  // ---------- the sheet
  const ready = !!(pickup && dropoff);
  let body;
  if (ride && !mapPick) {
    body = <RideView ride={ride} supply={supply} party={party} profile={profile} pinOn={!!settings.pickup_pin} waitRule={waitRuleOf(settings)} onProfile={(x) => setProfile((p) => ({ ...p, ...x }))} cards={cards} onCards={loadCards} unread={chat.unread} changes={changes}
      onRide={setRide} onChat={() => { chat.clear(); setChatFor({ ride, name: party?.driver_name }); }} onHelp={() => setHelp({ ride })} onDone={resetBooking} onChanges={() => { loadChanges(); loadWallet(); }}
      onAddStop={canAddStop ? () => { setStopMode('trip'); setSearch('dropoff'); } : undefined} cardTrip={ride.payment_method !== 'cash'} />;
    if (ride.status === 'requested' && !notif) body = <>{body}<div className="notify-card" style={{ marginTop: 12 }}><span className="ic"><Icon name="bell" /></span><div className="grow"><b>Turn on notifications</b><div className="small">We&apos;ll tell you the moment a driver accepts, even if you leave the app.</div></div><button className="btn sm" onClick={() => enableNotifications().then(() => setNotif(notificationsOn()))}>Allow</button></div></>;
  } else if (mapPick) {
    const w = mapPick.which;
    body = <>
      <h2>{mapPick.stop ? `Stop ${stops.length + 1}` : w === 'pickup' ? (forOther ? 'Where should we fetch them?' : 'Where should we fetch you?') : 'Where are you going?'}</h2>
      <p className="small muted" style={{ margin: '6px 0 14px' }}>{mapPick.hint || 'Move the map until the pin is on the exact spot. Zoom in with two fingers.'}</p>
      <button className="btn block" disabled={pinLabel.bad} onClick={confirmMapPick}>Confirm {mapPick.stop ? 'stop' : WORD[w]}</button>
      <button className="btn ghost block" style={{ marginTop: 8 }} onClick={() => { setMapPick(null); if (mapPick.stop) setStopMode(mapPick.stop); setSearch(w); }}>Search instead</button>
    </>;
  } else {
    body = <>
      <div className="row between" style={{ gap: 10 }}>
        <div style={{ minWidth: 0 }}><h2>{laterAt ? 'Reserve a trip' : ready ? 'Your ride' : 'Where to?'}</h2>
          {laterAt ? <div className="tiny muted">Pickup {laterLabel(laterAt)} · price locked when you book</div>
            : (() => { const n = supply ? supply.online : carsOnline; return <div className={`cars-line ${n ? 'on' : ''}`}><span className="dot" />{n ? `${n} car${n > 1 ? 's' : ''} online now` : 'No cars online right now'}</div>; })()}</div>
        <button className={`later-chip ${laterAt ? 'set' : ''}`} onClick={() => setLaterOpen(true)}><Icon name="calendar" size={17} />{laterAt ? laterLabel(laterAt).replace('Tomorrow', 'Tmrw') : 'Later'}</button>
      </div>
      {!ready && promos.length > 0 && <button className="zk-chip" onClick={() => setSheet('zk')}>
        <span className="zk-thumb" style={{ backgroundImage: `url('${/^https?:/.test(promos[0]!.image_url) ? promos[0]!.image_url : `/${promos[0]!.image_url.replace(/^\/+/, '')}`}')` }} />
        <span className="grow"><b>Zi Kipani around you</b><span className="tiny">{promos[0]!.title}{promos.length > 1 ? ` + ${promos.length - 1} more` : ''}</span></span><span className="go">›</span></button>}
      <div className="locsearch" style={{ marginTop: 14 }}>
        <button className="loc" onClick={() => setSearch('pickup')}><span className="pin a" /><span className="grow"><div className="lbl">Pickup{forOther ? ' (for someone else)' : pickup?.acc != null ? ' · your location' : ''}</div>
          <div className={`val ${pickup ? '' : 'ph'}`}>{pickup ? pickup.name : gps === 'busy' ? <><span className="spin" /> Finding your location…</> : 'Set pickup'}</div></span><span className="edit">{pickup ? 'Change' : ''}</span></button>
        {stops.map((x, i) => <div key={`${x.lat},${x.lng}`} className="loc stop-row"><span className="pin s">{i + 1}</span><span className="grow"><div className="lbl">Stop {i + 1}</div>
          <div className="val">{x.name}</div></span><button className="edit link" onClick={() => removeStop(i)}>Remove</button></div>)}
        <button className="loc" onClick={() => setSearch('dropoff')}><span className="pin b" /><span className="grow"><div className="lbl">Destination</div>
          <div className={`val ${dropoff ? '' : 'ph'}`}>{dropoff ? dropoff.name : 'Where are you going?'}</div></span><span className="edit">{dropoff ? 'Change' : ''}</span></button>
      </div>
      {pickup && dropoff && stops.length < 2 && <button className="add-stop" onClick={() => { setStopMode('book'); setSearch('dropoff'); }}><Icon name="plus" size={16} /> Add a stop{stops.length ? '' : <span className="tiny muted"> · up to 2, priced by the extra km</span>}</button>}
      {gps === 'error' && !pickup && <p className="tiny" style={{ color: '#B3261E', margin: '8px 4px 0' }}>{gpsMsg}</p>}
      {pickup?.acc != null && <div className={`gps-note ${pickup.acc > 40 ? 'rough' : ''}`}>
        <span className="gps-dot" />
        <span className="grow">{gps === 'busy' ? <>Sharpening your location… <b>±{pickup.acc} m</b></>
          : pickup.acc > 40 ? <>Your location is rough (<b>±{pickup.acc} m</b>). Check the pin is where the driver should fetch you.</>
            : <>Pinned where you are · accurate to <b>{pickup.acc} m</b></>}</span>
        <button className="link small" onClick={() => startMapPick('pickup', pickup, 'Move the map so the pin is exactly at your gate or door.')}>Adjust pin</button>
      </div>}
      {!ready && !laterAt && booked.length === 0 && <button className="plan-card" onClick={() => setLaterOpen(true)}>
        <span className="grow"><b>Plan ahead?</b><span>Book your ride for later and lock in today&apos;s price.</span><span className="plan-btn">Reserve a ride</span></span>
        <PlanArt />
      </button>}
      {!ready && orders.length > 0 && <div style={{ marginTop: 12 }}><OrderTracker orders={orders} onCancel={cancelOrder} /></div>}
      {!ready && <NightRuleBanner s={night} />}
      {!ready && shops.length > 0 && shopItems > 0 && <ShopCard shops={shops} onOpen={() => setShopOpen(true)} />}
      {!ready && booked.length > 0 && <div className="booked">
        <div className="ss-h" style={{ padding: '14px 4px 6px' }}>Booked for later</div>
        {booked.map((b) => <div key={b.id} className="booked-row">
          <span className="booked-when"><b>{laterLabel(new Date(b.scheduled_for!), true)}</b><small>{new Date(b.scheduled_for!).toLocaleTimeString('en-ZA', { hour: '2-digit', minute: '2-digit' })}</small></span>
          <span className="grow" style={{ minWidth: 0 }}><span className="small ellip">{b.pickup_address} → {b.dropoff_address}</span><span className="tiny muted">{money(+b.est_fare - +(b.discount_amount || 0))} · {b.payment_method === 'card' ? 'card' : +b.wallet_applied > 0 ? 'wallet + cash' : 'cash'}</span></span>
          <button className="link tiny" onClick={() => cancelBooked(b)}>Cancel</button>
        </div>)}
      </div>}
      {!ready && chips.length > 0 && <><div className="ss-h" style={{ padding: '14px 4px 0' }}>Frequent spots</div>
        <div className="chips">{chips.map((x, i) => <button key={i} onClick={() => choose(x, !pickup ? 'pickup' : 'dropoff')}><Icon name={x.mine ? 'star' : 'flame'} size={15} /> {x.name}</button>)}</div></>}
      {!ready && <>
        <div className="quick">
          {!pickup && <button onClick={() => gps !== 'busy' && useMyLocation()}><Icon name="pin" /><span>My location</span></button>}
          <button onClick={() => startMapPick(!pickup ? 'pickup' : 'dropoff')}><Icon name="map" /><span>Pin on map</span></button>
        </div>
        <p className="tiny muted" style={{ margin: '10px 4px 0' }}>From {money(settings.min_fare)} · {money2(settings.per_km)}/km · {money2(settings.per_min)}/min · counted from {region?.name ?? 'Sterkspruit'} town to your pickup, then to your destination</p>
      </>}
      {ready && !quote && <div className="fare" style={{ marginTop: 14 }}><div><div className="lbl">Estimated fare</div><div className="sub">Working out your price…</div></div><div className="price"><span className="spin" /></div></div>}
      {quote && <>
        <div className="field" style={{ margin: '12px 0 0' }}><input className="input" maxLength={80} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Note for the driver, e.g. green gate opposite the clinic" /></div>
        <div className="fare" style={{ marginTop: 12 }}>
          <div><div className="lbl">Your fare</div><div className="sub">{quote.km.toFixed(1)} km trip{quote.approachKm >= 0.5 ? ` + ${quote.approachKm.toFixed(1)} km from town to fetch you` : ''} · fixed price, paid upfront</div></div>
          <div className="price">{disc > 0 && <s className="was">{money(quote.fare)}</s>}{money(quote.fare - disc)}</div>
        </div>
        <div className="who">
          <div className="small" style={{ fontWeight: 800 }}>Who&apos;s riding?</div>
          <div className="seg2"><button className={forOther ? '' : 'on'} onClick={() => setForOther(false)}>Me</button><button className={forOther ? 'on' : ''} onClick={() => setForOther(true)}>Someone else</button></div>
          {forOther && <><div className="grid2 friend">
            <input className="input" value={forName} onChange={(e) => setForName(e.target.value)} placeholder="Their name" autoComplete="off" />
            <input className="input" type="tel" value={forPhone} onChange={(e) => setForPhone(e.target.value)} placeholder="Their cellphone" autoComplete="off" />
          </div><p className="tiny muted" style={{ margin: '6px 2px 0' }}>The driver will call them on arrival. You can share the live trip with them on WhatsApp.</p></>}
        </div>
        <div className="pax">
          <div><div className="small" style={{ fontWeight: 800 }}>Passengers</div><div className="tiny muted">{pax <= 2 ? 'Small' : pax <= 4 ? 'Medium' : 'Van'} car or bigger{+(settings.van_fare_pct ?? 0) > 0 && pax >= +(settings.van_from_pax ?? 5) ? ' · bigger car, higher price' : ''}</div></div>
          <div className="stepper"><button aria-label="Fewer passengers" disabled={pax <= 1} onClick={() => setPax(pax - 1)}>−</button><b>{pax}</b><button aria-label="More passengers" disabled={pax >= 6} onClick={() => setPax(pax + 1)}>+</button></div>
        </div>
        {settings.womens_comfort && (
          <label className="women-row">
            <span className="grow"><span className="small" style={{ fontWeight: 800 }}>Women&apos;s comfort</span><span className="tiny muted" style={{ display: 'block' }}>Ask for a female driver. It can take a little longer if none is free nearby.</span></span>
            <input type="checkbox" className="switch" checked={women} onChange={(e) => setWomen(e.target.checked)} />
          </label>
        )}
        <div style={{ marginTop: 14 }}><div className="small" style={{ fontWeight: 800 }}>Payment method</div>
          <div className="paychips">
            <button className={pay === 'card' ? 'on' : ''} disabled={!cards.on || owed > 0} onClick={() => setPay('card')}>Card<small>{owed > 0 ? 'pay what you owe first' : !cards.on ? 'not available' : cards.card ? 'saved card · 1 tap' : 'pay in app'}</small></button>
            <button className={pay === 'cash' ? 'on' : ''} onClick={() => setPay('cash')}>Cash<small>pay driver</small></button>
          </div>
          {owed > 0 && <div className="notice dues-note" style={{ marginTop: 8 }}><b>You owe {money2(owed)} for waiting time</b> on your trip{dues.length > 1 ? 's' : ''} of {dues.map((d) => new Date(d.trip_on + 'T12:00:00Z').toLocaleDateString('en-ZA', { day: 'numeric', month: 'short', timeZone: 'UTC' })).join(', ')}. It&apos;s added to this ride: pay your driver {money2(owed)} extra in cash at pickup. Card payments open again once it&apos;s paid.</div>}
          {pay === 'card' && cards.card && <p className="tiny muted" style={{ margin: '6px 2px 0' }}>Saved card: {cards.card.label}. <button className="link tiny" onClick={async () => { if (!confirm('Remove your saved card?')) return; try { await removeSavedCard(cards.card!.id); loadCards(); toast('Saved card removed'); } catch (e) { toast(errorText(e), true); } }}>Remove</button></p>}
          {wallet.balance > 0 && <label className="wallet-use"><input type="checkbox" checked={useWallet} onChange={(e) => setUseWallet(e.target.checked)} /><span className="grow"><b>Use my Umdriveni wallet</b><span className="tiny muted">{money2(wallet.balance)} available</span></span><b>−{money2(walletUse || Math.min(wallet.balance, quote.fare))}</b></label>}
          {promo ? <div className="wallet-use on"><span className="ic-gift"><Icon name="gift" /></span><span className="grow"><b>Promo {promo.code}</b><span className="tiny muted">{promo.percent}% off this trip{rewardsLeft ? ' · your invite rewards stay for another trip' : ''}</span></span><b>−{money(disc)}</b><button className="link small" style={{ marginLeft: 8 }} onClick={() => { setPromo(null); forget(PROMO_KEY); }}>Remove</button></div>
            : rewardsLeft > 0 && <label className="wallet-use"><input type="checkbox" checked={useReward} onChange={(e) => setUseReward(e.target.checked)} /><span className="grow"><b>Use an invite reward · {+(rewards?.pct ?? 10)}% off</b><span className="tiny muted">{rewardsLeft} discounted trip{rewardsLeft === 1 ? '' : 's'} from friends who joined</span></span><b>−{money(discountFor(quote.fare, +(rewards?.pct ?? 10)))}</b></label>}
          {!promo && (promoOpen ? <>
            <div className="promo-row"><input className="input" maxLength={20} value={promoText} onChange={(e) => setPromoText(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); applyPromo(promoText); } }} placeholder="Promo code" autoComplete="off" autoCapitalize="characters" autoFocus /><button className="btn sm" onClick={() => applyPromo(promoText)}>Apply</button></div>
            {promoMsg ? <p className="tiny" style={{ color: '#B3261E', margin: '6px 2px 0' }}>{promoMsg}</p> : <p className="tiny muted" style={{ margin: '6px 2px 0' }}>One discount per trip{rewardsLeft && useReward ? '. A promo code replaces your invite reward on this trip' : ''}.</p>}
          </> : <button className="link small" style={{ marginTop: 8 }} onClick={() => { setPromoOpen(true); setPromoMsg(''); setPromoText(stored(PROMO_KEY)); }}>Have a promo code?</button>)}
          <p className="tiny muted" style={{ margin: '8px 2px 0' }}>{walletUse && !due ? `Paid in full from your wallet (${money2(walletUse)}).`
            : `${walletUse ? `${money2(walletUse)} from your wallet, then ` : ''}${pay === 'card' && cards.on ? (cards.card ? `${money(due)} with your saved card, in one tap once your driver accepts.` : `${money(due)} by card on PayFast's secure page once your driver accepts. You can save your card for next time.`) : `${money2(due + owed)} cash to your driver at pickup${owed > 0 ? ` (${money(due)} fare + ${money2(owed)} you owe)` : ''}, before the trip starts. No change? It goes to your Umdriveni wallet.`}`}</p>
        </div>
        {laterAt && <div className="later-sum"><Icon name="calendar" size={20} /><span className="grow"><b>Pickup {laterLabel(laterAt)}</b><span className="tiny muted">We start finding your driver 15 minutes before</span></span>
          <button className="link small" onClick={() => setLaterOpen(true)}>Change</button></div>}
        {when === 'now' && <NoDrivers supply={supply} booking />}
        <div style={{ marginTop: 16 }}><SlideToAccept key={`${quote.fare}-${disc}-${when}`} text={laterAt ? `Slide to reserve · ${money(quote.fare - disc)}` : `Slide to accept ${money(quote.fare - disc)}`} onDone={requestRide} /></div>
        <p className="tiny muted" style={{ margin: '8px 2px 0', textAlign: 'center' }}>{when === 'later' ? 'The price is fixed now. We start finding your driver 15 minutes before, and you can cancel for free until a driver accepts.' : 'By sliding you accept this price. A driver then makes their way to you.'}</p>
      </>}
    </>;
  }

  const laterSheet = laterOpen && <LaterSheet day={laterDay} time={laterTime} onClose={() => setLaterOpen(false)}
    onNow={() => { setWhen('now'); setLaterTime(''); setLaterOpen(false); }}
    onSet={(d, t) => { setLaterDay(d); setLaterTime(t); setWhen('later'); setLaterOpen(false); }} />;
  const centre: [number, number] = region ? [+region.center_lat, +region.center_lng] : [+settings.center_lat, +settings.center_lng];
  return (
    <div className="shell">
      {laterSheet}
      {!ready && <NightRulePopup s={night} onClosed={() => setNightDone(true)} />}
      {!ready && nightDone && !shopOpen && shopItems > 0 && <DrinksPromo shops={shops} onOrder={() => setShopOpen(true)} />}
      {shopOpen && <Eats at={pickup ? { lat: pickup.lat, lng: pickup.lng, name: pickup.name } : null} onClose={() => setShopOpen(false)}
        onPaid={() => { setShopOpen(false); toast('Order placed'); loadOrders(); }} />}
      <div className="float-top">
        <button className="circle menu-btn" aria-label={inbox.unread ? `Menu, ${inbox.unread} new message${inbox.unread === 1 ? '' : 's'}` : 'Menu'} onClick={() => setSheet('menu')}>{inbox.unread > 0 && <i className="acct-dot menu-dot" />}<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden><path d="M4 7h16M4 12h16M4 17h16" /></svg></button>
        <div className="title-chip">Book a ride</div>
        <button className="circle" aria-label="My location" onClick={() => gps !== 'busy' && useMyLocation()}><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden><circle cx="12" cy="12" r="7" /><circle cx="12" cy="12" r="2" fill="currentColor" /><path d="M12 1v4M12 19v4M1 12h4M19 12h4" /></svg></button>
      </div>
      <div className="mapwrap">
        <LeafletMap className="map" zoomControl={false} center={centre} zoom={14}
          onReady={(map, L) => { mapRef.current = { map, L, layer: L.layerGroup().addTo(map), cars: L.layerGroup().addTo(map), me: L.layerGroup().addTo(map) }; setMapReady((n) => n + 1); }} />
        {mapPick && <div className={`centre-pin${pinLabel.lift ? ' lift' : ''}`} data-k={mapPick.which === 'pickup' ? 'a' : 'b'}><div className={`cp-label${pinLabel.bad ? ' bad' : ''}`}>{pinLabel.text}</div><div className="cp-pin" /><div className="cp-shadow" /></div>}
        <aside className="sheet"><div className="sheet-body">{body}</div></aside>
      </div>
      {ride && ['accepted', 'arrived', 'in_progress'].includes(ride.status) && <SosButton rideId={ride.id} who="rider" name={profile.full_name} phone={profile.phone} />}
      {sosOpen && <SosSheet rideId={ride?.id} who="rider" name={profile.full_name} phone={profile.phone} onClose={() => setSosOpen(false)} />}
      {profile.is_test && <div className="test-banner">TEST ACCOUNT · not real trips</div>}
      {stopOffer && ride && <div className="overlay" onClick={(e) => e.target === e.currentTarget && !stopBusy && setStopOffer(null)}>
        <div className="menu stop-offer">
          <h3 style={{ fontSize: 20 }}>Add this stop?</h3>
          <div className="kv"><span>Stop {(ride.stops?.length ?? 0) + 1}</span><b>{stopOffer.spot.name}</b></div>
          <div className="kv"><span>Then to</span><b>{ride.dropoff_address}</b></div>
          <div className="kv"><span>Extra distance</span><b>{stopOffer.xkm < 0.1 ? 'on the way' : `${stopOffer.xkm.toFixed(1)} km`}</b></div>
          <div className="kv"><span>New price</span><b><s className="was">{money(ride.est_fare)}</s> {money(stopOffer.fare)} cash</b></div>
          <p className="tiny muted" style={{ margin: '8px 0 12px' }}>Your driver will see the stop straight away. Pay the new price in cash at the end of the trip.</p>
          <button className="btn block" disabled={stopBusy} onClick={addStopNow}>{stopBusy ? 'Adding…' : `Add stop · ${money(stopOffer.fare)}`}</button>
          <button className="btn ghost block" style={{ marginTop: 8 }} disabled={stopBusy} onClick={() => setStopOffer(null)}>Cancel</button>
        </div>
      </div>}
      {search && <SearchScreen which={search} pickup={pickup} dropoff={dropoff} region={region} regions={regions} freq={freq} forOther={forOther} gps={gps} gpsMsg={gpsMsg}
        stopLabel={stopMode ? `Add stop ${stops.length + 1}` : undefined}
        onPick={async (x) => { const w = search, m = stopMode; setSearch(null); setStopMode(null); if (m) return pickStop(x, m); await choose(x, w); if (w === 'pickup' && !live.current.dropoff) setSearch('dropoff'); }}
        onMap={() => { const m = stopMode; setStopMode(null); if (m) { setSearch(null); setMapPick({ which: 'dropoff', hint: 'Move the map until the pin is on your stop.', stop: m }); return; } startMapPick(search); }}
        onGps={() => useMyLocation()} onSwitch={setSearch} onClose={() => { setSearch(null); setStopMode(null); }}
        onTown={(g) => {
          setRegion(g); try { localStorage.setItem('umd_region', g.id); } catch { /* ignore */ }
          if (pickup && regionOf(pickup, regions)?.id !== g.id) setPickup(null);
          if (dropoff && regionOf(dropoff, regions)?.id !== g.id) setDropoff(null);
          setQuote(null); mapRef.current?.map.setView([+g.center_lat, +g.center_lng], 14);
        }} />}
      {sheet === 'menu' && <RiderMenu profile={profile} onClose={() => setSheet(null)} onProfile={() => setSheet('profile')} tiles={[
        ['help', 'Help', () => setHelp({ ride: null })],
        ['wallet', wallet.balance ? `Wallet · ${money2(wallet.balance)}` : 'Wallet', () => setSheet('wallet')],
        ['shield', 'Safety', () => setSosOpen(true)],
        ['post', inbox.unread ? `Inbox · ${inbox.unread}` : 'Inbox', () => setSheet('inbox'), inbox.unread > 0],
      ]} onIdentity={() => setSheet('identity')} items={[
        ['trips', 'My trips', () => setSheet('trips')],
        ['gift', `Invite friends${rewardsLeft ? ` · ${rewardsLeft} discount${rewardsLeft === 1 ? '' : 's'} ready` : ''}`, () => setSheet('invite')],
        ...(!notif ? [['bell', 'Turn on notifications', () => enableNotifications().then(() => setNotif(notificationsOn()))] as [IconName, string, () => void]] : []),
        ['events', `Zi Kipani · what's on${promos.length ? ` (${promos.length})` : ''}`, () => setSheet('zk')],
        ...(install ? [['install', 'Install Umdriveni app', () => { install.prompt(); setInstall(null); }] as [IconName, string, () => void]]
          : iosNotInstalled ? [['install', 'Install: tap Share → Add to Home Screen', () => {}] as [IconName, string, () => void]] : []),
        ['car', 'Apply to drive', () => { location.href = '/apply'; }],
        ...(profile.role === 'admin' ? [['admin', 'Admin dashboard', () => { location.href = '/admin'; }] as [IconName, string, () => void]] : []),
        ['signout', 'Sign out', () => { if (confirm('Sign out of Umdriveni on this phone?')) signOutEverywhere(); }],
      ]} />}
      {sheet === 'trips' && <TripsSheet riderId={profile.id} onClose={() => setSheet(null)} onHelp={(r) => { setSheet(null); setHelp({ ride: r }); }} />}
      {sheet === 'wallet' && <WalletSheet userId={profile.id} onClose={() => setSheet(null)} onChanged={() => { loadWallet(); loadChanges(); }} />}
      {sheet === 'profile' && <ProfileSheet profile={profile} onClose={() => setSheet(null)} onSaved={(x) => setProfile((p) => ({ ...p, ...x }))} onIdentity={() => setSheet('identity')} />}
      {sheet === 'inbox' && <InboxSheet list={inbox.list} onRead={inbox.markRead} onClose={() => setSheet(null)} />}
      {sheet === 'identity' && <IdentitySheet uid={profile.id} state={{ status: profile.id_status ?? null, note: profile.id_note ?? null }}
        onDone={() => setProfile((p) => ({ ...p, id_status: 'pending', id_note: null }))} onClose={() => setSheet(null)} />}
      {sheet === 'zk' && <ZiKipani list={promos} me={me ?? pickup} onRide={rideTo} onInvite={() => setSheet('invite')} onClose={() => setSheet(null)} />}
      {profile.role !== 'admin' && <PosterPopup onRide={rideTo} onInvite={() => setSheet('invite')} />}
      {sheet === 'invite' && <InviteSheet towns={towns} onClose={() => { setSheet(null); loadRewards(); }} />}
      {help && <HelpCentre profile={profile} hours={settings} startRide={help.ride} onClose={() => setHelp(null)} onChat={(r, name) => setChatFor({ ride: r, name })} onSos={() => { setHelp(null); setSosOpen(true); }} />}
      {chatFor && <ChatSheet rideId={chatFor.ride.id} me={profile.id} riderName={chatFor.name ?? 'Your driver'} role="rider" onClose={() => { setChatFor(null); chat.clear(); }} />}
    </div>
  );
}

/** "Today 14:30", "Tomorrow 07:00", "Fri 19 Dec 09:15" (dayOnly: just the day part). */
function laterLabel(d: Date, dayOnly = false) {
  const today = new Date(); today.setHours(0, 0, 0, 0);
  const that = new Date(d); that.setHours(0, 0, 0, 0);
  const diff = Math.round((+that - +today) / 864e5);
  const day = diff === 0 ? 'Today' : diff === 1 ? 'Tomorrow' : d.toLocaleDateString('en-ZA', { weekday: 'short', day: 'numeric', month: 'short' });
  return dayOnly ? day : `${day} ${d.toLocaleTimeString('en-ZA', { hour: '2-digit', minute: '2-digit' })}`;
}
function laterDate(dayOffset: number, hhmm: string) {
  const d = new Date(); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() + dayOffset);
  const [h, m] = hhmm.split(':').map(Number); d.setHours(h ?? 0, m ?? 0, 0, 0);
  return d;
}
/** Times for a day: every 15 minutes from 05:00 to 22:45, and at least 30 minutes from now. */
function laterTimes(dayOffset: number) {
  const out: string[] = [], soonest = Date.now() + 30 * 60000;
  for (let mins = 5 * 60; mins <= 22 * 60 + 45; mins += 15) {
    const t = `${String(Math.floor(mins / 60)).padStart(2, '0')}:${String(mins % 60).padStart(2, '0')}`;
    if (+laterDate(dayOffset, t) >= soonest) out.push(t);
  }
  return out;
}
/** "When do you want to be picked up?": a day, a time, what booking ahead gives you. */
function LaterSheet({ day, time, onClose, onNow, onSet }: { day: number; time: string; onClose: () => void; onNow: () => void; onSet: (day: number, time: string) => void }) {
  const days = Array.from({ length: 7 }, (_, i) => i).filter((i) => laterTimes(i).length > 0);
  const [d, setD] = useState(days.includes(day) ? day : days[0] ?? 1);
  const times = laterTimes(d);
  const [t, setT] = useState(time && times.includes(time) ? time : times[0] ?? '');
  useEffect(() => { if (!times.includes(t)) setT(times[0] ?? ''); }, [d]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div className="overlay" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="menu later-sheet" role="dialog" aria-label="Book a ride for later">
        <h3>When do you want to be picked up?</h3>
        <div className="later-big">{t ? laterLabel(laterDate(d, t)) : 'Choose a time'}</div>
        <div className="when-days">{days.map((i) => <button key={i} className={d === i ? 'on' : ''} onClick={() => setD(i)}>{laterLabel(laterDate(i, '12:00'), true)}</button>)}</div>
        <div className="later-times">{times.map((x) => <button key={x} className={t === x ? 'on' : ''} onClick={() => setT(x)}>{x}</button>)}</div>
        <ul className="later-perks">
          <li><Icon name="lock" size={18} /><span><b>Lock in your price.</b> The fare you see now is the fare you pay.</span></li>
          <li><Icon name="clock" size={18} /><span><b>On time.</b> We start finding your driver 15 minutes before pickup.</span></li>
          <li><Icon name="check" size={18} /><span><b>Free to cancel</b> until a driver accepts.</span></li>
        </ul>
        <button className="btn lg" style={{ width: '100%' }} disabled={!t} onClick={() => onSet(d, t)}>Set pickup time</button>
        <button className="btn ghost" style={{ width: '100%', marginTop: 8 }} onClick={onNow}>I need a ride now</button>
      </div>
    </div>
  );
}
/** Small original illustration for the "Plan ahead" card: a calendar and a car. */
function PlanArt() {
  return (
    <svg className="plan-art" viewBox="0 0 120 90" aria-hidden="true">
      <rect x="54" y="6" width="58" height="52" rx="8" fill="#fff" />
      <rect x="54" y="6" width="58" height="14" rx="8" fill="#F6C343" /><rect x="54" y="14" width="58" height="6" fill="#F6C343" />
      <rect x="66" y="2" width="4" height="10" rx="2" fill="#1F5A43" /><rect x="96" y="2" width="4" height="10" rx="2" fill="#1F5A43" />
      {[0, 1, 2].map((r) => [0, 1, 2, 3].map((c) => <rect key={`${r}${c}`} x={61 + c * 12} y={26 + r * 10} width="8" height="6" rx="1.5" fill={r === 1 && c === 2 ? '#1F5A43' : '#E3EDE7'} />))}
      <path d="M8 70l6-12c1.4-2.8 3.4-4 6.4-4h24c3 0 5 1.2 6.4 4l6 12h4c2.2 0 4 1.8 4 4v6c0 1.7-1.3 3-3 3H7c-1.7 0-3-1.3-3-3v-6c0-2.2 1.8-4 4-4Z" fill="#fff" />
      <path d="M16 68l4.5-9c.8-1.6 2-2.3 3.8-2.3h18.4c1.8 0 3 .7 3.8 2.3L51 68Z" fill="#CFE3D7" />
      <circle cx="18" cy="83" r="6" fill="#141816" /><circle cx="49" cy="83" r="6" fill="#141816" />
      <circle cx="18" cy="83" r="2.4" fill="#ddd" /><circle cx="49" cy="83" r="2.4" fill="#ddd" />
    </svg>
  );
}
