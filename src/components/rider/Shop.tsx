'use client';
// Shops (Uber Eats style): browse shops and drinks, search, open a shop, basket → card payment on PayFast's page → the office sends the order to the shop
// → the shop has it ready → a driver collects and delivers (a "delivery" trip). Alcohol: 18+ confirmation, the driver checks ID.
import { track } from '@/lib/track';
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Icon } from '@/components/Icon';
import { errorText, supabase } from '@/lib/supabase';
import { callFn, goToGateway } from '@/lib/api';
import { money, money2 } from '@/lib/money';
import { route } from '@/lib/places';
import { useToast } from '@/components/Toast';
import { DriverRating } from './Safety';
import type { Party } from './RideView';

export const SHOP_ID = 'the_spot';
export type Shop = {
  id: string; name: string; address: string; lat: number; lng: number; is_open: boolean; opens: string; closes: string;
  logo_url: string | null; cover_url: string | null; tagline: string | null; prep_min: number; sort: number;
};
export type ShopItem = { id: string; shop_id: string; name: string; category: string; size: string | null; price: number; was_price: number | null; is_alcohol: boolean; sort: number; image_url: string | null };
export type OrderLine = { item_id: string; name: string; size: string | null; price: number; qty: number; is_alcohol: boolean };
export type Order = {
  id: string; shop_id: string; items: OrderLine[]; items_total: number; delivery_fee: number; total: number; has_alcohol: boolean;
  dropoff_address: string; status: string; pay_status: string; ride_id: string | null; created_at: string; delivered_at: string | null; cancel_reason: string | null;
};
type At = { lat: number; lng: number; name: string };
type Basket = { shop: string; q: Record<string, number> };

const SHOP_COLS = 'id,name,address,lat,lng,is_open,opens,closes,logo_url,cover_url,tagline,prep_min,sort';
const ITEM_COLS = 'id,shop_id,name,category,size,price,was_price,is_alcohol,sort,image_url';
const hhmm = (t: string) => t.slice(0, 5);
const short = (name: string) => name.replace(/ Eatery.*$/, '');
export const openNow = (s: Shop) => {
  if (!s.is_open) return false;
  const now = new Date(), m = now.getHours() * 60 + now.getMinutes();
  const mins = (t: string) => { const [h = 0, mm = 0] = t.split(':').map(Number); return h * 60 + mm; };
  return m >= mins(s.opens) && m <= mins(s.closes);
};
export const ACTIVE_ORDER = ['paid', 'at_shop', 'ready', 'collecting', 'on_the_way'];
const kmBetween = (a: { lat: number; lng: number }, b: { lat: number; lng: number }) => {
  const r = Math.PI / 180, x = (b.lng - a.lng) * r * Math.cos(((a.lat + b.lat) / 2) * r), y = (b.lat - a.lat) * r;
  return Math.sqrt(x * x + y * y) * 6371;
};
/** "20–30 min": the shop gets it ready, then a driver brings it. */
const eta = (s: Shop, at: At | null) => { const lo = s.prep_min + Math.round((at ? kmBetween(s, at) : 3) * 2.2) + 5; return `${lo}–${lo + 10} min`; };
const EMOJI: [RegExp, string][] = [[/beer|lager/i, '🍺'], [/cider|cooler|spritzer/i, '🍏'], [/wine|bubbl|champ|mcc/i, '🍷'], [/spirit|whisk|brandy|vodka|gin|rum|shot/i, '🥃'],
  [/water/i, '💧'], [/energy/i, '⚡'], [/soft|cool ?drink|soda|juice/i, '🥤'], [/snack|chip/i, '🍟'], [/food|meal|burger|grill/i, '🍔'], [/ice/i, '🧊']];
const emojiFor = (i: { category: string; name: string }) => EMOJI.find(([re]) => re.test(i.category) || re.test(i.name))?.[1] ?? '🍹';
const pctOff = (i: ShopItem) => i.was_price && i.was_price > i.price ? Math.round((1 - i.price / i.was_price) * 100) : 0;

/** The shops with something to sell (for the home screen card). */
export function useShop() {
  const [shops, setShops] = useState<Shop[]>([]);
  const [count, setCount] = useState(0);
  useEffect(() => {
    const sb = supabase();
    sb.from('shops').select(SHOP_COLS).eq('active', true).order('sort').returns<Shop[]>().then(({ data }) => setShops(data ?? []));
    sb.from('shop_items').select('id', { count: 'exact', head: true }).eq('active', true).then(({ count: n }) => setCount(n ?? 0));
  }, []);
  return { shop: shops[0] ?? null, shops, count };
}

/** Home screen card: opens the shops. */
export function ShopCard({ shops, onOpen }: { shops: Shop[]; onOpen: () => void }) {
  const open = shops.some(openNow);
  const one = shops.length === 1 ? shops[0] : null;
  return (
    <button className="shop-card" onClick={onOpen}>
      {one?.logo_url ? <img className="eats-logo" src={one.logo_url} alt="" style={{ width: 44, height: 44 }} /> : <span className="shop-ico" aria-hidden>🍹</span>}
      <span className="grow"><b>{one ? `Drinks from ${short(one.name)}` : 'Drinks & shops'}</b>
        <span>{open ? 'Delivered by an Umdriveni driver · pay by card' : one ? `Orders open ${hhmm(one.opens)} to ${hhmm(one.closes)}` : 'Closed right now · have a look'}</span></span>
      <Icon name="chevron" size={18} />
    </button>
  );
}

function Logo({ s, size = 64 }: { s: Shop; size?: number }) {
  return s.logo_url ? <img className="eats-logo" src={s.logo_url} alt="" style={{ width: size, height: size }} />
    : <span className="eats-logo ph" style={{ width: size, height: size, fontSize: size * 0.3 }}>{short(s.name).split(' ').map((w) => w[0]).slice(0, 2).join('')}</span>;
}

/** Uber Eats-style shopping: shops near you, categories, search across everything, a page per shop, one basket. */
export function Eats({ at, onClose, onPaid }: { at: At | null; onClose: () => void; onPaid: (o: Order) => void }) {
  const toast = useToast();
  useEffect(() => { track('drinks_open'); }, []);
  const [shops, setShops] = useState<Shop[] | null>(null);
  const [items, setItems] = useState<ShopItem[] | null>(null);
  const [fees, setFees] = useState<Record<string, number>>({});
  const [tab, setTab] = useState('');
  const [query, setQuery] = useState('');
  const [shopId, setShopId] = useState<string | null>(null);
  const [basket, setBasket] = useState<Basket | null>(null);
  const [showBasket, setShowBasket] = useState(false);

  useEffect(() => {
    const sb = supabase();
    sb.from('shops').select(SHOP_COLS).eq('active', true).order('sort').order('name').returns<Shop[]>().then(({ data }) => setShops(data ?? []));
    sb.from('shop_items').select(ITEM_COLS).eq('active', true).order('sort').order('name').returns<ShopItem[]>().then(({ data }) => setItems(data ?? []));
  }, []);
  // a rough delivery fee per shop for the list (the basket works out the exact one on the road)
  useEffect(() => {
    if (!at || !shops?.length) return;
    shops.forEach((s) => supabase().rpc('delivery_quote', { p_shop: s.id, p_lat: at.lat, p_lng: at.lng })
      .then(({ data }) => data != null && setFees((f) => ({ ...f, [s.id]: Number(data) }))));
  }, [at, shops]);
  // the phone's back button closes the shop page, then the shops
  const shopRef = useRef<string | null>(null); shopRef.current = shopId;
  const closeRef = useRef(onClose); closeRef.current = onClose;
  useEffect(() => {
    window.history.pushState({ eats: true }, '');
    const onPop = () => {
      if (shopRef.current) { setShopId(null); window.history.pushState({ eats: true }, ''); } else closeRef.current();
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);
  const close = () => { if (window.history.state?.eats) window.history.back(); else onClose(); };

  const byId = useMemo(() => new Map((shops ?? []).map((s) => [s.id, s])), [shops]);
  const cats = useMemo(() => [...new Set((items ?? []).map((i) => i.category || 'Drinks'))], [items]);
  const q = query.trim().toLowerCase();
  const match = useCallback((i: ShopItem) => !q || `${i.name} ${i.category} ${i.size ?? ''} ${byId.get(i.shop_id)?.name ?? ''}`.toLowerCase().includes(q), [q, byId]);

  const qty = (i: ShopItem) => (basket?.shop === i.shop_id ? basket.q[i.id] ?? 0 : 0);
  function add(i: ShopItem, d: number) {
    const s = byId.get(i.shop_id);
    if (!s) return;
    if (d > 0 && !openNow(s)) return toast(`${short(s.name)} takes orders from ${hhmm(s.opens)} to ${hhmm(s.closes)}`, true);
    if (basket && basket.shop !== i.shop_id && Object.values(basket.q).some((n) => n > 0)) {
      if (!confirm(`Start a new basket? Your basket from ${short(byId.get(basket.shop)?.name ?? 'the other shop')} will be emptied.`)) return;
      setBasket({ shop: i.shop_id, q: { [i.id]: 1 } }); return;
    }
    setBasket((b) => {
      const cur = b?.shop === i.shop_id ? b.q : {};
      return { shop: i.shop_id, q: { ...cur, [i.id]: Math.max(0, Math.min(20, (cur[i.id] ?? 0) + d)) } };
    });
  }
  const lines = (items ?? []).filter((i) => qty(i) > 0);
  const count = lines.reduce((n, i) => n + qty(i), 0);
  const sub = lines.reduce((n, i) => n + i.price * qty(i), 0);
  const card = (i: ShopItem, withShop = false) => <ItemCard key={i.id} i={i} n={qty(i)} shop={withShop ? byId.get(i.shop_id) : undefined} onAdd={(d) => add(i, d)} />;
  const shop = shopId ? byId.get(shopId) : undefined;

  return (
    <div className="eats" role="dialog" aria-label="Shops">
      {shop ? <ShopPage shop={shop} items={(items ?? []).filter((i) => i.shop_id === shop.id)} fee={fees[shop.id]} at={at} card={card} onBack={() => setShopId(null)} />
        : <>
          <header className="eats-top">
            <button className="circle sm" aria-label="Back" onClick={close}><Icon name="back" size={18} /></button>
            <span className="grow eats-to"><Icon name="pin" size={16} /><span className="tiny muted">Deliver to</span> <b>{at?.name ?? 'set your spot on the map'}</b></span>
          </header>
          <label className="eats-search"><Icon name="search" size={20} /><input placeholder="Search drinks & shops" value={query} onChange={(e) => setQuery(e.target.value)} enterKeyHint="search" />
            {query && <button aria-label="Clear" onClick={() => setQuery('')}><Icon name="x" size={16} /></button>}</label>
          {cats.length > 1 && !q && <nav className="eats-tabs">{['', ...cats].map((c) => <button key={c || 'all'} className={tab === c ? 'on' : ''} onClick={() => setTab(c)}>{c || 'All'}</button>)}</nav>}
          <main className="eats-body">
            {shops === null || items === null ? <p className="muted small" style={{ padding: 20 }}>Loading…</p>
              : q ? <>
                {(shops.filter((s) => `${s.name} ${s.tagline ?? ''}`.toLowerCase().includes(q))).map((s) => <ShopRow key={s.id} s={s} fee={fees[s.id]} at={at} onOpen={() => setShopId(s.id)} />)}
                <h3 className="eats-h">Drinks</h3>
                {items.filter(match).length ? <div className="eats-grid">{items.filter(match).map((i) => card(i, shops.length > 1))}</div>
                  : <p className="muted small">Nothing matches &quot;{query}&quot;. Try another word.</p>}
              </>
              : tab ? <div className="eats-grid" style={{ marginTop: 14 }}>{items.filter((i) => (i.category || 'Drinks') === tab).map((i) => card(i, shops.length > 1))}</div>
              : <>
                <h3 className="eats-h">Shops near you</h3>
                <div className="eats-circles">{shops.map((s) => <button key={s.id} onClick={() => setShopId(s.id)}><Logo s={s} /><b>{short(s.name)}</b><span>{openNow(s) ? eta(s, at).split('–')[0] + ' min' : 'Closed'}</span></button>)}</div>
                <h3 className="eats-h">Order now</h3>
                {shops.map((s) => <ShopRow key={s.id} s={s} fee={fees[s.id]} at={at} big onOpen={() => setShopId(s.id)} />)}
                {items.some(pctOff) && <><h3 className="eats-h">On special</h3><div className="eats-strip">{items.filter(pctOff).slice(0, 10).map((i) => card(i, shops.length > 1))}</div></>}
                {cats.slice(0, 4).map((c) => <div key={c}><h3 className="eats-h row between">{c}<button className="link small" onClick={() => setTab(c)}>See all</button></h3>
                  <div className="eats-strip">{items.filter((i) => (i.category || 'Drinks') === c).slice(0, 10).map((i) => card(i, shops.length > 1))}</div></div>)}
              </>}
          </main>
        </>}
      {count > 0 && !showBasket && <button className="eats-bar" onClick={() => setShowBasket(true)}><span className="eats-n">{count}</span><b className="grow">View basket</b><b>{money2(sub)}</b></button>}
      {showBasket && basket && byId.get(basket.shop) && <BasketSheet shop={byId.get(basket.shop)!} lines={lines} qty={qty} add={add} at={at}
        onClose={() => setShowBasket(false)} onPaid={(o) => { setBasket(null); setShowBasket(false); onPaid(o); }} />}
    </div>
  );
}

function ShopRow({ s, fee, at, big, onOpen }: { s: Shop; fee?: number; at: At | null; big?: boolean; onOpen: () => void }) {
  const open = openNow(s);
  return (
    <button className={`eats-shop ${big ? 'big' : ''}`} onClick={onOpen}>
      {big && <span className="eats-cover" style={s.cover_url ? { backgroundImage: `url(${s.cover_url})` } : undefined}>{!s.cover_url && <Logo s={s} size={72} />}{!open && <i>Closed · opens {hhmm(s.opens)}</i>}</span>}
      <span className="row" style={{ gap: 10, alignItems: 'center' }}>{!big && <Logo s={s} size={44} />}
        <span className="grow"><b>{s.name}</b>
          <span className="tiny muted">{[fee != null ? `${money(fee)} delivery fee` : null, open ? eta(s, at) : `Opens ${hhmm(s.opens)}–${hhmm(s.closes)}`, s.tagline].filter(Boolean).join(' · ')}</span></span></span>
    </button>
  );
}

function ItemCard({ i, n, shop, onAdd }: { i: ShopItem; n: number; shop?: Shop; onAdd: (d: number) => void }) {
  const off = pctOff(i);
  return (
    <div className="eats-item">
      <div className="eats-pic">
        {i.image_url ? <img src={i.image_url} alt="" loading="lazy" /> : <span aria-hidden>{emojiFor(i)}</span>}
        {n ? <span className="eats-qty"><button aria-label={`One less ${i.name}`} onClick={() => onAdd(-1)}>{n === 1 ? <Icon name="x" size={14} /> : '−'}</button><b>{n}</b><button aria-label={`One more ${i.name}`} onClick={() => onAdd(1)}>+</button></span>
          : <button className="eats-add" aria-label={`Add ${i.name}`} onClick={() => onAdd(1)}><Icon name="plus" size={20} /></button>}
      </div>
      <div className={`eats-price ${off ? 'sale' : ''}`}>{money2(i.price)}{off ? <s>{money2(i.was_price)}</s> : null}</div>
      {off > 0 && <span className="eats-off">{off}% off</span>}
      <div className="eats-name">{i.name}{i.is_alcohol && <span className="age18">18+</span>}</div>
      <div className="tiny muted">{[i.size, shop ? short(shop.name) : null].filter(Boolean).join(' · ')}</div>
    </div>
  );
}

type Sort = 'rec' | 'low' | 'high';
function ShopPage({ shop, items, fee, at, card, onBack }: { shop: Shop; items: ShopItem[]; fee?: number; at: At | null; card: (i: ShopItem) => ReactNode; onBack: () => void }) {
  const [query, setQuery] = useState('');
  const [deals, setDeals] = useState(false);
  const [sort, setSort] = useState<Sort>('rec');
  const [cat, setCat] = useState('');
  const open = openNow(shop);
  const q = query.trim().toLowerCase();
  const list = items.filter((i) => (!q || `${i.name} ${i.category} ${i.size ?? ''}`.toLowerCase().includes(q)) && (!deals || pctOff(i) > 0))
    .sort((a, b) => sort === 'low' ? a.price - b.price : sort === 'high' ? b.price - a.price : 0);
  const cats = [...new Set(items.map((i) => i.category || 'Drinks'))];
  const shown = cats.filter((c) => !cat || c === cat);
  return <>
    <header className="eats-green">
      <label className="eats-search in"><button aria-label="Back to shops" onClick={onBack}><Icon name="back" size={20} /></button>
        <input placeholder={`Search ${short(shop.name)}`} value={query} onChange={(e) => setQuery(e.target.value)} enterKeyHint="search" />
        {query && <button aria-label="Clear" onClick={() => setQuery('')}><Icon name="x" size={16} /></button>}</label>
    </header>
    <main className="eats-body">
      <div className="eats-hero"><Logo s={shop} size={56} /><span className="grow"><h2>{shop.name}</h2>
        <span className="tiny muted">{[fee != null ? `${money(fee)} delivery` : null, open ? eta(shop, at) : null, `Open ${hhmm(shop.opens)}–${hhmm(shop.closes)}`].filter(Boolean).join(' · ')}</span></span></div>
      {!open && <div className="notice" style={{ margin: '10px 0 0' }}>{short(shop.name)} is closed right now. Orders open {hhmm(shop.opens)} to {hhmm(shop.closes)}; you can still look around.</div>}
      <div className="eats-chips">
        {items.some(pctOff) && <button className={deals ? 'on' : ''} onClick={() => setDeals(!deals)}>🏷️ Deals</button>}
        <label className="eats-sort">Sort by<select value={sort} onChange={(e) => setSort(e.target.value as Sort)}><option value="rec">Recommended</option><option value="low">Price: low to high</option><option value="high">Price: high to low</option></select></label>
        {cats.length > 1 && cats.map((c) => <button key={c} className={cat === c ? 'on' : ''} onClick={() => setCat(cat === c ? '' : c)}>{c}</button>)}
      </div>
      {!items.length ? <p className="muted small" style={{ marginTop: 20 }}>The menu is coming soon.</p>
        : !list.length ? <p className="muted small" style={{ marginTop: 20 }}>Nothing matches. Try another word.</p>
        : sort !== 'rec' || q ? <div className="eats-grid" style={{ marginTop: 12 }}>{list.filter((i) => !cat || (i.category || 'Drinks') === cat).map((i) => card(i))}</div>
        : shown.map((c) => { const l = list.filter((i) => (i.category || 'Drinks') === c); return l.length ? <section key={c}><h3 className="eats-h">{c}</h3><div className="eats-grid">{l.map((i) => card(i))}</div></section> : null; })}
      <div style={{ height: 90 }} />
    </main>
  </>;
}

/** The basket: what's in it, where it goes, the delivery fee (a ride from the shop to you) and card payment. */
function BasketSheet({ shop, lines, qty, add, at, onClose, onPaid }: {
  shop: Shop; lines: ShopItem[]; qty: (i: ShopItem) => number; add: (i: ShopItem, d: number) => void; at: At | null; onClose: () => void; onPaid: (o: Order) => void;
}) {
  const toast = useToast();
  const [fee, setFee] = useState<number | null>(null);
  const [trip, setTrip] = useState<{ km: number; min: number } | null>(null);
  const [is18, setIs18] = useState(false);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!at) return;
    let gone = false;
    (async () => {
      const r = await route({ lat: shop.lat, lng: shop.lng }, { lat: at.lat, lng: at.lng }).catch(() => null);
      if (gone) return;
      setTrip(r ? { km: r.km, min: r.min } : null);
      const { data } = await supabase().rpc('delivery_quote', { p_shop: shop.id, p_lat: at.lat, p_lng: at.lng, p_distance_km: r?.km ?? null, p_duration_min: r?.min ?? null });
      if (!gone) setFee(data == null ? null : Number(data));
    })();
    return () => { gone = true; };
  }, [shop, at]);
  useEffect(() => { if (!lines.length) onClose(); }, [lines.length, onClose]);

  const n = lines.reduce((s, i) => s + qty(i), 0);
  const sub = lines.reduce((s, i) => s + i.price * qty(i), 0);
  const alcohol = lines.some((i) => i.is_alcohol);
  const total = sub + (fee ?? 0);
  const open = openNow(shop);

  async function pay() {
    if (!at || !n || fee == null) return;
    if (alcohol && !is18) return toast('Please confirm you are 18 or older', true);
    setBusy(true);
    try {
      const { data: o, error } = await supabase().rpc('place_order', {
        p_shop: shop.id, p_items: lines.map((i) => ({ item_id: i.id, qty: qty(i) })), p_lat: at.lat, p_lng: at.lng, p_address: at.name,
        p_distance_km: trip?.km ?? null, p_duration_min: trip?.min ?? null, p_note: note || null, p_is_18: is18, p_accept_total: total,
      });
      if (error) throw error;
      const order = o as Order;
      track('order_placed', { total, items: lines.length });
      const res = await callFn<{ test_paid?: boolean; paid?: boolean; url?: string; fields?: [string, string][]; error?: string }>('payfast', { action: 'order_checkout', order_id: order.id });
      if (res.paid) { onPaid({ ...order, pay_status: 'paid', status: 'paid' }); return; }
      if (!goToGateway(res)) throw new Error(res.error || 'Card payments are not available right now');
    } catch (e) { toast(errorText(e), true); setBusy(false); }
  }

  return (
    <div className="overlay" onClick={(e) => e.target === e.currentTarget && !busy && onClose()}>
      <div className="menu shop-sheet" role="dialog" aria-label="Your basket">
        <div className="row between" style={{ alignItems: 'flex-start' }}>
          <div><h3 style={{ margin: 0 }}>Your basket</h3><div className="tiny muted">{shop.name} · delivered by an Umdriveni driver</div></div>
          <button className="circle sm" aria-label="Close" onClick={onClose}><Icon name="x" size={18} /></button>
        </div>
        <div className="shop-list">
          {lines.map((i) => <div key={i.id} className="shop-item">
            <span className="basket-pic">{i.image_url ? <img src={i.image_url} alt="" /> : emojiFor(i)}</span>
            <span className="grow"><b>{i.name}{i.is_alcohol ? <span className="age18">18+</span> : null}</b><span className="tiny muted">{[i.size, money2(i.price * qty(i))].filter(Boolean).join(' · ')}</span></span>
            <span className="qty"><button aria-label={`One less ${i.name}`} onClick={() => add(i, -1)}>−</button><b>{qty(i)}</b><button aria-label={`One more ${i.name}`} onClick={() => add(i, 1)}>+</button></span>
          </div>)}
        </div>
        <div className="shop-foot">
          <div className="shop-to"><Icon name="pin" size={18} /><span className="grow"><span className="tiny muted">Deliver to</span><b className="small">{at ? at.name : 'Set your pickup spot on the map first'}</b></span></div>
          <input className="input" placeholder="Note for the driver (gate colour, house number…)" value={note} maxLength={300} onChange={(e) => setNote(e.target.value)} />
          <div className="shop-sum">
            <div><span>Items ({n})</span><b>{money2(sub)}</b></div>
            <div><span>Delivery</span><b>{fee == null ? (at ? '…' : '—') : money2(fee)}</b></div>
            <div className="tot"><span>Total</span><b>{fee == null ? '…' : money2(total)}</b></div>
          </div>
          {alcohol && <label className="check18"><input type="checkbox" checked={is18} onChange={(e) => setIs18(e.target.checked)} />
            <span>I am 18 or older. I&apos;ll show my ID to the driver: no ID, no alcohol (the drinks go back and the delivery fee isn&apos;t refunded).</span></label>}
          <button className="btn lg" style={{ width: '100%' }} disabled={busy || !open || !at || fee == null || (alcohol && !is18)} onClick={pay}>
            <Icon name="card" size={18} /> {busy ? 'Going to PayFast…' : !open ? `${short(shop.name)} is closed` : `Pay ${fee == null ? '' : money(total)} by card`}</button>
          <p className="tiny muted" style={{ textAlign: 'center', margin: '6px 0 0' }}>You pay on PayFast&apos;s secure page. We send your order to {short(shop.name)} and a driver brings it when it&apos;s ready.</p>
        </div>
      </div>
    </div>
  );
}

const STEPS: [string, string][] = [['paid', 'Order placed'], ['at_shop', 'Being prepared'], ['ready', 'Finding a driver'], ['collecting', 'Driver collecting'], ['on_the_way', 'On the way'], ['delivered', 'Delivered']];
const stepOf = (s: string) => Math.max(0, STEPS.findIndex(([k]) => k === s));

/** Live status of the rider's drinks orders, on the home screen. */
export function OrderTracker({ orders, onCancel }: { orders: Order[]; onCancel: (o: Order) => void }) {
  return <>{orders.map((o) => <OrderCard key={o.id} o={o} onCancel={onCancel} />)}</>;
}
function OrderCard({ o, onCancel }: { o: Order; onCancel: (o: Order) => void }) {
  const [party, setParty] = useState<Party | null>(null);
  useEffect(() => {
    if (!o.ride_id || !['collecting', 'on_the_way'].includes(o.status)) { setParty(null); return; }
    supabase().rpc('ride_party', { p_ride_id: o.ride_id }).then(({ data }) => setParty(((data as Party[] | null) ?? [])[0] ?? null));
  }, [o.ride_id, o.status]);
  const done = o.status === 'delivered', bad = o.status === 'returned' || o.status === 'cancelled';
  const idx = stepOf(o.status);
  return (
    <div className={`order-card ${done ? 'done' : ''} ${bad ? 'bad' : ''}`}>
      <div className="row between"><b>🍹 {bad ? (o.status === 'returned' ? 'Not delivered' : 'Order cancelled') : STEPS[idx]?.[1]}</b><span className="tiny muted">#{o.id.slice(0, 6).toUpperCase()} · {money2(o.total)}</span></div>
      {!bad && <div className="steps" style={{ marginTop: 8 }}>{STEPS.map((_, i) => <span key={i} className={i <= idx ? 'on' : i === idx + 1 && !done ? 'next' : ''} />)}</div>}
      <div className="small" style={{ marginTop: 6 }}>{o.items.map((l) => `${l.qty}× ${l.name}`).join(', ')}</div>
      {party?.driver_name && <div className="order-driver"><span className="avatar sm">{party.driver_name.split(' ').map((w) => w[0]).slice(0, 2).join('')}</span>
        <span className="grow"><b className="small">{party.driver_name}</b><DriverRating party={party} /><span className="tiny muted">{[party.color, party.car, party.plate].filter(Boolean).join(' · ')}</span></span>
        {party.driver_phone && <a className="circle sm" href={`tel:${party.driver_phone}`} aria-label="Call the driver"><Icon name="phone" size={16} /></a>}</div>}
      {o.has_alcohol && ['collecting', 'on_the_way'].includes(o.status) && <div className="tiny" style={{ marginTop: 6, fontWeight: 700, color: '#7a4108' }}>Have your ID ready: the driver checks it before handing over alcohol.</div>}
      {bad && o.cancel_reason && <div className="tiny muted" style={{ marginTop: 4 }}>{o.cancel_reason}</div>}
      {o.status === 'paid' && <button className="link tiny" style={{ marginTop: 6 }} onClick={() => onCancel(o)}>Cancel order (refund to your wallet)</button>}
    </div>
  );
}

const PROMO_KEY = 'umd-promo-drinks-dec-2026';
/** One-time December announcement: drinks can now be ordered in the app. Shown once per phone, until the end of January. */
export function DrinksPromo({ shops, onOrder }: { shops: Shop[]; onOrder: () => void }) {
  const [show, setShow] = useState(false);
  useEffect(() => {
    if (!shops.length || Date.now() > +new Date('2027-01-31T22:00:00Z')) return;
    let seen = false;
    try { seen = !!localStorage.getItem(PROMO_KEY); } catch { /* private mode */ }
    if (seen) return;
    const t = setTimeout(() => setShow(true), 1200);
    return () => clearTimeout(t);
  }, [shops.length]);
  const done = () => { try { localStorage.setItem(PROMO_KEY, '1'); } catch { /* ignore */ } setShow(false); };
  if (!show) return null;
  const s = shops[0];
  return (
    <div className="overlay promo-wrap" onClick={(e) => e.target === e.currentTarget && done()}>
      <div className="promo" role="dialog" aria-label="New: order drinks">
        <button className="circle sm promo-x" aria-label="Close" onClick={done}><Icon name="x" size={18} /></button>
        <div className="promo-hero">
          <span className="promo-tag">New for December</span>
          <div className="promo-fan">
            {['savanna-330', 'castle-lite', 'bernini-blush', 'corona'].map((f, i) => <img key={f} src={`/shops/items/${f}.jpg`} alt="" style={{ ['--i' as string]: i - 1.5 }} />)}
          </div>
          {s?.logo_url && <img className="promo-logo" src={s.logo_url} alt="" />}
        </div>
        <div className="promo-body">
          <h2>Cold drinks, delivered 🍻</h2>
          <p>Order beer, ciders and coolers from {s ? short(s.name) : 'The Spot'} right here in Umdriveni. Pay by card and one of our drivers brings them to your door.</p>
          <ul>
            <li><Icon name="card" size={16} /> Pay by card, no cash needed</li>
            <li><Icon name="clock" size={16} /> Usually at your door in about 30 minutes</li>
            <li><Icon name="shield" size={16} /> 18+ only: the driver checks your ID</li>
          </ul>
          <button className="btn lg" style={{ width: '100%' }} onClick={() => { done(); onOrder(); }}>Order drinks</button>
          <button className="btn ghost" style={{ width: '100%', marginTop: 8 }} onClick={done}>Maybe later</button>
          <p className="tiny muted" style={{ textAlign: 'center', margin: '10px 0 0' }}>Not for sale to persons under the age of 18. Drink responsibly, and don&apos;t drink and drive: book an Umdriveni ride home.</p>
        </div>
      </div>
    </div>
  );
}
