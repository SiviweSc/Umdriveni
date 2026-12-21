'use client';
// /go → Orders: drinks orders from partner shops. Paid → send to the shop on WhatsApp → the shop says it's ready →
// a delivery trip is created and goes to drivers (or you assign one) → collected → delivered.
import { useCallback, useEffect, useRef, useState } from 'react';
import { Icon } from '@/components/Icon';
import { useToast } from '@/components/Toast';
import { errorText, supabase } from '@/lib/supabase';
import { money2 } from '@/lib/money';
import { startRing, stopRing } from '@/lib/ringtone';
import type { Ride } from '@/lib/database.types';

type Line = { name: string; size: string | null; qty: number; price: number; shop_price?: number; is_alcohol: boolean };
export type GoOrder = {
  id: string; shop_id: string; rider_id: string; items: Line[]; items_total: number; shop_total: number | null; delivery_fee: number; total: number; has_alcohol: boolean;
  dropoff_address: string; dropoff_lat: number; dropoff_lng: number; phone: string | null; note: string | null; status: string; ride_id: string | null;
  created_at: string; paid_at: string | null; is_test: boolean;
};
type Shop = { id: string; name: string; whatsapp: string | null };
type Who = { id: string; full_name: string; phone: string | null };

const LABEL: Record<string, string> = { paid: 'New · send to the shop', at_shop: 'At the shop · being prepared', ready: 'Ready · finding a driver', collecting: 'Driver collecting', on_the_way: 'On the way', delivered: 'Delivered', returned: 'Not delivered', cancelled: 'Cancelled' };
const OPEN = ['paid', 'at_shop', 'ready', 'collecting', 'on_the_way'];
const code = (id: string) => id.slice(0, 6).toUpperCase();
const ago = (t: string) => { const m = Math.max(0, Math.round((Date.now() - +new Date(t)) / 60000)); return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${m % 60} min`; };
const waNumber = (n: string) => { const d = n.replace(/\D/g, ''); return d.startsWith('0') ? `27${d.slice(1)}` : d; };

/** The WhatsApp message for the shop: everything they need to prepare the order. */
function shopMessage(o: GoOrder, who: Who | undefined, shop: Shop) {
  return [`*Umdriveni order #${code(o.id)}* (paid by card ✓)`, '',
    ...o.items.map((l) => `• ${l.qty} × ${l.name}${l.size ? ` (${l.size})` : ''} @ ${money2(l.shop_price ?? l.price)}`), '',
    `Total at your prices: ${money2(o.shop_total ?? o.items_total)}`,
    `Customer: ${who?.full_name ?? 'Customer'}`,
    o.note ? `Note: ${o.note}` : null, '',
    `Please reply READY when it's packed. An Umdriveni driver will collect it at ${shop.name}. Don't take money from the driver: it's paid.`,
  ].filter((x) => x !== null).join('\n');
}

export function OrdersTab({ isOwner, onAssign, onCount, showTest }: { isOwner: boolean; onAssign: (r: Ride) => void; onCount: (n: number) => void; showTest: boolean }) {
  const toast = useToast();
  const [orders, setOrders] = useState<GoOrder[] | null>(null);
  const [shops, setShops] = useState<Map<string, Shop>>(new Map());
  const [people, setPeople] = useState<Map<string, Who>>(new Map());
  const [drivers, setDrivers] = useState<Map<string, Who>>(new Map());
  const [rides, setRides] = useState<Map<string, Ride>>(new Map());
  const [busy, setBusy] = useState('');
  const seen = useRef<Set<string> | null>(null);

  const load = useCallback(async () => {
    const sb = supabase();
    const since = new Date(Date.now() - 18 * 3600e3).toISOString();
    const [o, s] = await Promise.all([
      sb.from('orders').select('*').neq('status', 'awaiting_payment').gte('created_at', since).order('created_at', { ascending: false }).limit(60).returns<GoOrder[]>(),
      sb.from('shops').select('id,name,whatsapp').returns<Shop[]>(),
    ]);
    if (o.error) return toast(errorText(o.error), true);
    const list = (o.data ?? []).filter((x) => showTest || !x.is_test);
    setOrders(list); setShops(new Map((s.data ?? []).map((x) => [x.id, x])));
    const ids = [...new Set(list.map((x) => x.rider_id))];
    if (ids.length) {
      const { data } = await sb.from('profiles').select('id,full_name,phone').in('id', ids).returns<Who[]>();
      setPeople(new Map((data ?? []).map((p) => [p.id, p])));
    }
    const rideIds = list.map((x) => x.ride_id).filter(Boolean) as string[];
    if (rideIds.length) {
      const { data: rs } = await sb.from('rides').select('*').in('id', rideIds).returns<Ride[]>();
      setRides(new Map((rs ?? []).map((r) => [r.id, r])));
      const dIds = [...new Set((rs ?? []).map((r) => r.driver_id).filter(Boolean) as string[])];
      if (dIds.length) { const { data: ds } = await sb.from('profiles').select('id,full_name,phone').in('id', dIds).returns<Who[]>(); setDrivers(new Map((ds ?? []).map((p) => [p.id, p]))); }
    }
  }, [toast, showTest]);

  useEffect(() => {
    load();
    const sb = supabase();
    const ch = sb.channel('go-orders').on('postgres_changes', { event: '*', schema: 'public', table: 'orders' }, () => load()).subscribe();
    const iv = setInterval(load, 20000);
    return () => { sb.removeChannel(ch); clearInterval(iv); };
  }, [load]);

  // new paid orders: ring, vibrate, notify (until the Orders tab is looked at)
  useEffect(() => {
    if (!orders) return;
    const fresh = orders.filter((o) => o.status === 'paid');
    onCount(orders.filter((o) => o.status === 'paid' || o.status === 'at_shop').length);
    const ids = new Set(fresh.map((o) => o.id));
    const isNew = seen.current ? [...ids].some((id) => !seen.current!.has(id)) : false;
    seen.current = ids;
    if (isNew) { try { navigator.vibrate?.([300, 120, 300]); } catch { /* none */ } startRing('trip', 300); setTimeout(() => stopRing(), 12000); toast('🍹 New drinks order'); }
  }, [orders, onCount, toast]);
  useEffect(() => () => stopRing(), []);

  async function act(o: GoOrder, what: 'sent' | 'ready' | 'cancel') {
    const sb = supabase();
    if (what === 'cancel') {
      const toWallet = confirm(`Cancel order #${code(o.id)}?\n\nOK = refund ${money2(o.total)} to the customer's Umdriveni wallet now.\nCancel = refund it on PayFast yourself (it shows on Card payments).`);
      const reason = prompt('Reason (the customer sees it):', 'The Spot doesn\'t have it in stock');
      if (reason === null) return;
      setBusy(o.id);
      const { error } = await sb.rpc('cancel_order', { p_order: o.id, p_reason: reason, p_to_wallet: toWallet });
      setBusy(''); if (error) return toast(errorText(error), true);
      toast('Order cancelled'); return load();
    }
    setBusy(o.id);
    if (what === 'sent') {
      const { error } = await sb.rpc('order_sent_to_shop', { p_order: o.id });
      setBusy(''); if (error) return toast(errorText(error), true);
      toast('Marked as sent to the shop'); return load();
    }
    const { data, error } = await sb.rpc('order_ready', { p_order: o.id });
    setBusy(''); if (error) return toast(errorText(error), true);
    toast('Finding a driver for the delivery'); load();
    if (data) onAssign(data as Ride);
  }
  function sendWhatsApp(o: GoOrder) {
    const shop = shops.get(o.shop_id);
    if (!shop) return;
    const text = encodeURIComponent(shopMessage(o, people.get(o.rider_id), shop));
    window.open(shop.whatsapp ? `https://wa.me/${waNumber(shop.whatsapp)}?text=${text}` : `https://wa.me/?text=${text}`, '_blank', 'noopener');
    if (o.status === 'paid') act(o, 'sent');
  }

  if (!orders) return <p className="muted small" style={{ padding: 20 }}>Loading orders…</p>;
  const open = orders.filter((o) => OPEN.includes(o.status)), done = orders.filter((o) => !OPEN.includes(o.status));
  const todayDrinks = orders.filter((o) => o.status === 'delivered' && new Date(o.created_at).toDateString() === new Date().toDateString()).reduce((s, o) => s + Number(o.shop_total ?? o.items_total), 0);

  return <>
    {!open.length && <div className="go-card"><b>No drinks orders waiting</b><div className="small muted">Paid orders show here and ring. Send each one to the shop on WhatsApp, then tap Ready when they say it&apos;s packed.</div></div>}
    {open.map((o) => {
      const who = people.get(o.rider_id), shop = shops.get(o.shop_id), r = o.ride_id ? rides.get(o.ride_id) : undefined, drv = r?.driver_id ? drivers.get(r.driver_id) : undefined;
      return <div key={o.id} className={`go-card order ${o.status === 'paid' ? 'new' : ''}`}>
        <div className="row between"><span className={`pill ${o.status === 'paid' ? 'sun' : o.status === 'on_the_way' || o.status === 'collecting' ? 'green' : 'blue'}`}><span className="dot" />{LABEL[o.status]}</span>
          <b>{money2(o.total)}</b></div>
        <div className="small" style={{ marginTop: 8 }}><b>#{code(o.id)}</b> · {shop?.name ?? o.shop_id} · {ago(o.paid_at ?? o.created_at)} ago{o.has_alcohol ? <span className="age18">18+</span> : null}{o.is_test ? ' · TEST' : ''}</div>
        <ul className="deliv-items">{o.items.map((l, i) => <li key={i}><b>{l.qty}×</b> {l.name}{l.size ? ` (${l.size})` : ''}</li>)}</ul>
        <div className="tiny muted">Drinks {money2(o.items_total)} · delivery {money2(o.delivery_fee)}</div>
        <div className="small" style={{ marginTop: 6 }}>To <b>{who?.full_name ?? 'Customer'}</b> · {o.dropoff_address}{o.note ? ` · “${o.note}”` : ''}</div>
        {drv && <div className="small" style={{ marginTop: 4 }}>Driver: <b>{drv.full_name}</b>{drv.phone ? <> · <a href={`tel:${drv.phone}`}>{drv.phone}</a></> : null}</div>}
        <div className="go-actions">
          {(o.status === 'paid' || o.status === 'at_shop') && <button className={`btn ${o.status === 'paid' ? '' : 'ghost'} sm`} disabled={busy === o.id} onClick={() => sendWhatsApp(o)}><Icon name="chat" size={16} /> {o.status === 'paid' ? 'Send to the shop' : 'Send again'}</button>}
          {o.status === 'at_shop' && <button className="btn sm" disabled={busy === o.id} onClick={() => act(o, 'ready')}>Ready · get a driver</button>}
          {o.status === 'paid' && <button className="btn ghost sm" disabled={busy === o.id} onClick={() => act(o, 'sent')}>Mark as sent</button>}
          {o.status === 'ready' && r && r.status === 'requested' && <button className="btn sm" onClick={() => onAssign(r)}>Assign a driver</button>}
          {o.status === 'ready' && (!r || r.status === 'cancelled') && <button className="btn sm" disabled={busy === o.id} onClick={() => act(o, 'ready')}>Find a driver again</button>}
          {who?.phone && <a className="btn ghost sm" href={`tel:${o.phone ?? who.phone}`}><Icon name="phone" size={16} /> Customer</a>}
          {['paid', 'at_shop', 'ready'].includes(o.status) && <button className="btn ghost sm" style={{ color: 'var(--red)' }} disabled={busy === o.id} onClick={() => act(o, 'cancel')}>Cancel</button>}
        </div>
      </div>;
    })}
    {done.length > 0 && <div className="go-card">
      <div className="row between"><b>Earlier today</b>{isOwner && todayDrinks > 0 && <span className="tiny muted">Drinks delivered today: {money2(todayDrinks)} (owed to the shop)</span>}</div>
      {done.map((o) => <div key={o.id} className="tiny" style={{ padding: '6px 0', borderTop: '1px solid var(--line)' }}>#{code(o.id)} · {people.get(o.rider_id)?.full_name ?? ''} · {money2(o.total)} · <b>{LABEL[o.status]}</b></div>)}
    </div>}
  </>;
}
