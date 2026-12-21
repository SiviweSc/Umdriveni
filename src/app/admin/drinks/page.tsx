'use client';
import { FormEvent, useState } from 'react';
import { useAdmin } from '@/lib/admin-context';
import { errorText, supabase } from '@/lib/supabase';
import { must, useData } from '@/lib/use-data';
import { money2, when } from '@/lib/money';
import { useToast } from '@/components/Toast';
import { shrinkImage } from '@/lib/api';
import { ErrorNote, Loading } from '@/components/ui';

type Shop = { id: string; name: string; address: string | null; whatsapp: string | null; logo_url: string | null; cover_url: string | null; tagline: string | null; prep_min: number; is_open: boolean; opens: string; closes: string; commission_pct: number };
type Item = { id: string; shop_id: string; name: string; category: string | null; size: string | null; price: number; shop_price: number | null; was_price: number | null; image_url: string | null; is_alcohol: boolean; active: boolean; sort: number };
type Order = { id: string; items_total: number; shop_total: number | null; delivery_fee: number; total: number; status: string; created_at: string; delivered_at: string | null; is_test: boolean };

const SHOP = 'the_spot';
const MARKUP = 1.5;
const blank = { name: '', category: '', size: '', shop_price: '', price: '', was_price: '', image_url: '', is_alcohol: true };

async function upload(file: File, kind: string, max = 900) {
  if (!file.type.startsWith('image/')) throw new Error('Choose a photo');
  const blob = await shrinkImage(file, max);
  const path = `shop/${SHOP}/${kind}-${Date.now()}.jpg`;
  const sb = supabase();
  const { error } = await sb.storage.from('umdriveni').upload(path, blob, { contentType: 'image/jpeg' });
  if (error) throw error;
  return sb.storage.from('umdriveni').getPublicUrl(path).data.publicUrl;
}

/** Drinks from partner shops: the shop's hours and WhatsApp, its menu and prices, and what Umdriveni owes the shop. */
export default function DrinksPage() {
  const a = useAdmin();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState(blank);
  const [editing, setEditing] = useState<string | null>(null);
  const since = new Date(Date.now() - 31 * 864e5).toISOString();
  const { data, error, loading, reload } = useData(async () => {
    const sb = supabase();
    const [shop, items, orders] = await Promise.all([
      sb.from('shops').select('*').eq('id', SHOP).single<Shop>(),
      sb.from('shop_items').select('*').eq('shop_id', SHOP).order('sort').order('name').returns<Item[]>(),
      sb.from('orders').select('id,items_total,shop_total,delivery_fee,total,status,created_at,delivered_at,is_test').eq('shop_id', SHOP).eq('is_test', false).gte('created_at', since).order('created_at', { ascending: false }).returns<Order[]>(),
    ]);
    return { shop: must(shop), items: must(items), orders: must(orders) };
  }, []);

  if (!a.isOwner) return <div className="panel"><p className="muted">Only admins can change the drinks menu.</p></div>;
  if (loading && !data) return <Loading />;
  if (error) return <ErrorNote text={error} />;
  if (!data) return null;
  const { shop, items, orders } = data;

  async function saveShop(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    setBusy(true);
    const { error } = await supabase().from('shops').update({
      whatsapp: String(f.get('whatsapp') || '').trim() || null,
      opens: String(f.get('opens')), closes: String(f.get('closes')),
      is_open: f.get('is_open') === 'on',
      commission_pct: Number(f.get('commission_pct') || 0),
      tagline: String(f.get('tagline') || '').trim() || null,
      prep_min: Math.max(5, Math.min(90, Number(f.get('prep_min') || 15))),
    }).eq('id', SHOP);
    setBusy(false);
    if (error) return toast(errorText(error), true);
    toast('Saved'); reload();
  }
  async function saveItem(e: FormEvent) {
    e.preventDefault();
    const price = Number(form.price);
    if (!form.name.trim() || !(price > 0)) return toast('Add a name and a price', true);
    const was = Number(form.was_price);
    const cost = Number(form.shop_price);
    const row = { shop_id: SHOP, name: form.name.trim(), category: form.category.trim() || null, size: form.size.trim() || null, price, shop_price: cost > 0 ? cost : null, is_alcohol: form.is_alcohol,
      was_price: was > price ? was : null, image_url: form.image_url || null };
    setBusy(true);
    const sb = supabase();
    const { error } = editing ? await sb.from('shop_items').update(row).eq('id', editing) : await sb.from('shop_items').insert({ ...row, active: true, sort: items.length });
    setBusy(false);
    if (error) return toast(errorText(error), true);
    toast(editing ? 'Updated' : 'Added'); setForm(blank); setEditing(null); reload();
  }
  async function toggle(i: Item) {
    const { error } = await supabase().from('shop_items').update({ active: !i.active }).eq('id', i.id);
    if (error) return toast(errorText(error), true);
    reload();
  }
  async function pickItemPic(file?: File) {
    if (!file) return;
    setBusy(true);
    try { const url = await upload(file, 'item'); setForm((f) => ({ ...f, image_url: url })); } catch (e) { toast(errorText(e), true); }
    setBusy(false);
  }
  async function pickShopPic(kind: 'logo_url' | 'cover_url', file?: File) {
    if (!file) return;
    setBusy(true);
    try {
      const url = await upload(file, kind === 'logo_url' ? 'logo' : 'cover', kind === 'logo_url' ? 400 : 1400);
      const { error } = await supabase().from('shops').update({ [kind]: url }).eq('id', SHOP);
      if (error) throw error;
      toast('Picture saved'); reload();
    } catch (e) { toast(errorText(e), true); }
    setBusy(false);
  }
  function edit(i: Item) {
    setEditing(i.id);
    setForm({ name: i.name, category: i.category ?? '', size: i.size ?? '', shop_price: i.shop_price != null ? String(i.shop_price) : '', price: String(i.price), was_price: i.was_price ? String(i.was_price) : '', image_url: i.image_url ?? '', is_alcohol: i.is_alcohol });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  const delivered = orders.filter((o) => o.status === 'delivered' || o.status === 'returned');
  const drinks = delivered.reduce((s, o) => s + Number(o.items_total), 0);
  const atShop = delivered.reduce((s, o) => s + Number(o.shop_total ?? o.items_total), 0);
  const commission = atShop * Number(shop.commission_pct) / 100;
  const fees = delivered.reduce((s, o) => s + Number(o.delivery_fee), 0);
  const cats = [...new Set(items.map((i) => i.category || 'Drinks'))];

  return (
    <>
      <h2>Drinks · {shop.name}</h2>
      <p className="muted small" style={{ margin: '-10px 0 14px' }}>Customers order drinks in the rider app and pay by card (drinks + delivery). The office sends each paid order to {shop.name} on WhatsApp from the Dispatch screen (/go → Drinks), taps Ready when it&apos;s packed, and a driver collects and delivers it. Drivers check ID for alcohol.</p>

      <div className="panel" style={{ marginBottom: 14 }}>
        <h3>Shop</h3>
        <form onSubmit={saveShop} className="grid2 drinks-form" style={{ gap: 10 }}>
          <label>WhatsApp number<input className="input" name="whatsapp" defaultValue={shop.whatsapp ?? ''} placeholder="e.g. 072 123 4567" /></label>
          <label>Umdriveni commission on drinks (%)<input className="input" name="commission_pct" type="number" min="0" max="50" step="0.5" defaultValue={shop.commission_pct} /></label>
          <label>Short line under the name<input className="input" name="tagline" defaultValue={shop.tagline ?? ''} placeholder="Drinks, delivered cold" /></label>
          <label>Minutes to get an order ready<input className="input" name="prep_min" type="number" min="5" max="90" defaultValue={shop.prep_min} /></label>
          <label>Opens<input className="input" name="opens" type="time" defaultValue={shop.opens.slice(0, 5)} /></label>
          <label>Closes<input className="input" name="closes" type="time" defaultValue={shop.closes.slice(0, 5)} /></label>
          <label className="row" style={{ gap: 8 }}><input name="is_open" type="checkbox" defaultChecked={shop.is_open} /> Taking orders (untick to pause, e.g. load-shedding or sold out)</label>
          <div><button className="btn" disabled={busy}>Save shop</button></div>
        </form>
        <div className="row wrap" style={{ gap: 16, marginTop: 14, alignItems: 'center' }}>
          <label className="drink-pic round">{shop.logo_url ? <img src={shop.logo_url} alt="" /> : <span>Logo</span>}<input type="file" accept="image/*" hidden onChange={(e) => pickShopPic('logo_url', e.target.files?.[0])} /></label>
          <label className="drink-pic wide">{shop.cover_url ? <img src={shop.cover_url} alt="" /> : <span>Cover picture (wide)</span>}<input type="file" accept="image/*" hidden onChange={(e) => pickShopPic('cover_url', e.target.files?.[0])} /></label>
          <span className="tiny muted">Tap to change. Riders see the logo in &quot;Shops near you&quot; and the cover on the shop card.</span>
        </div>
      </div>

      <div className="panel" style={{ marginBottom: 14 }}>
        <h3>Last 31 days</h3>
        <div className="kv"><span>Orders delivered</span><b>{delivered.length}</b></div>
        <div className="kv"><span>Drinks sold (customers paid)</span><b>{money2(drinks)}</b></div>
        <div className="kv"><span>Umdriveni markup on drinks</span><b>{money2(drinks - atShop)}</b></div>
        {commission > 0 && <div className="kv"><span>Umdriveni commission ({shop.commission_pct}%)</span><b>{money2(commission)}</b></div>}
        <div className="kv"><span>Owed to {shop.name} (their prices)</span><b>{money2(atShop - commission)}</b></div>
        <div className="kv"><span>Delivery fees (drivers get their usual share)</span><b>{money2(fees)}</b></div>
        <p className="tiny muted" style={{ margin: '8px 0 0' }}>Card money lands in the Umdriveni PayFast account, so pay {shop.name} the &quot;owed&quot; amount on the schedule you agreed with them.</p>
      </div>

      <div className="panel" style={{ marginBottom: 14 }}>
        <h3>{editing ? 'Edit drink' : 'Add a drink'}</h3>
        <form onSubmit={saveItem} className="grid2 drinks-form" style={{ gap: 10 }}>
          <label>Name<input className="input" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Castle Lite" /></label>
          <label>Size<input className="input" value={form.size} onChange={(e) => setForm({ ...form, size: e.target.value })} placeholder="340 ml / 6-pack" /></label>
          <label>Category<input className="input" value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })} placeholder="Beer, Ciders, Soft drinks" list="drink-cats" /></label>
          <datalist id="drink-cats">{cats.map((c) => <option key={c} value={c} />)}</datalist>
          <label>The Spot&apos;s price (R)<input className="input" type="number" min="0" step="0.5" value={form.shop_price} onChange={(e) => { const v = e.target.value; setForm({ ...form, shop_price: v, price: v && Number(v) > 0 ? String(Number(v) + MARKUP) : form.price }); }} /></label>
          <label>Customer price (R) · The Spot + R{MARKUP.toFixed(2)}<input className="input" type="number" min="1" step="0.5" value={form.price} onChange={(e) => setForm({ ...form, price: e.target.value })} /></label>
          <label>Was price (R, optional: shows &quot;% off&quot;)<input className="input" type="number" min="0" step="0.5" value={form.was_price} onChange={(e) => setForm({ ...form, was_price: e.target.value })} /></label>
          <label className="drink-pic">{form.image_url ? <img src={form.image_url} alt="" /> : <span>Add a photo</span>}<input type="file" accept="image/*" hidden onChange={(e) => pickItemPic(e.target.files?.[0])} /></label>
          <label className="row" style={{ gap: 8 }}><input type="checkbox" checked={form.is_alcohol} onChange={(e) => setForm({ ...form, is_alcohol: e.target.checked })} /> Alcohol (18+, driver checks ID)</label>
          <div className="row" style={{ gap: 8 }}><button className="btn" disabled={busy}>{editing ? 'Save' : 'Add'}</button>{editing && <button type="button" className="btn ghost" onClick={() => { setEditing(null); setForm(blank); }}>Cancel</button>}</div>
        </form>
      </div>

      <div className="panel">
        <h3>Menu ({items.filter((i) => i.active).length} on sale)</h3>
        {!items.length && <p className="small muted">No drinks yet. Add them above, or send me {shop.name}&apos;s list and I&apos;ll load it.</p>}
        {cats.map((c) => <div key={c} style={{ marginBottom: 10 }}>
          <div className="tiny muted" style={{ fontWeight: 800, textTransform: 'uppercase', margin: '8px 0 4px' }}>{c}</div>
          {items.filter((i) => (i.category || 'Drinks') === c).map((i) => <div key={i.id} className="row between" style={{ padding: '6px 0', borderTop: '1px solid var(--line)', opacity: i.active ? 1 : 0.5 }}>
            <span className="small row" style={{ gap: 8, alignItems: 'center' }}>{i.image_url ? <img src={i.image_url} alt="" className="drink-thumb" /> : <span className="drink-thumb" />}<span><b>{i.name}</b>{i.size ? ` · ${i.size}` : ''}{i.is_alcohol ? ' · 18+' : ''}</span></span>
            <span className="row" style={{ gap: 6 }}>{i.shop_price != null && <span className="tiny muted">Spot {money2(i.shop_price)}</span>}<b className="small">{money2(i.price)}{i.was_price ? <s className="muted" style={{ marginLeft: 4, fontWeight: 500 }}>{money2(i.was_price)}</s> : null}</b>
              <button className="btn ghost sm" onClick={() => edit(i)}>Edit</button>
              <button className="btn ghost sm" onClick={() => toggle(i)}>{i.active ? 'Hide' : 'Show'}</button></span>
          </div>)}
        </div>)}
      </div>

      {orders.length > 0 && <div className="panel" style={{ marginTop: 14 }}>
        <h3>Recent orders</h3>
        {orders.slice(0, 30).map((o) => <div key={o.id} className="small" style={{ padding: '6px 0', borderTop: '1px solid var(--line)' }}>#{o.id.slice(0, 6).toUpperCase()} · {when(o.created_at)} · {money2(o.total)} · <b>{o.status.replace(/_/g, ' ')}</b></div>)}
      </div>}
    </>
  );
}
