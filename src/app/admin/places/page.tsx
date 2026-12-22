'use client';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import type * as Leaflet from 'leaflet';
import { useAdmin } from '@/lib/admin-context';
import { errorText, supabase } from '@/lib/supabase';
import { must, useData } from '@/lib/use-data';
import { PLACE_TYPES, regionOf } from '@/lib/util';
import type { Place } from '@/lib/database.types';
import { LeafletMap, pinIcon, type LeafletNS } from '@/components/LeafletMap';
import { useToast } from '@/components/Toast';
import { ErrorNote, Loading } from '@/components/ui';

const EMPTY = { name: '', category: 'Shop', aliases: '', popular: true };

export default function PlacesPage() {
  const a = useAdmin();
  const toast = useToast();
  const [form, setForm] = useState(EMPTY);
  const [pin, setPin] = useState<{ lat: number; lng: number } | null>(null);
  const [editId, setEditId] = useState<string | null>(null);
  const [q, setQ] = useState('');
  const [type, setType] = useState('');
  const m = useRef<{ map: Leaflet.Map; L: LeafletNS; all: Leaflet.LayerGroup; pin: Leaflet.LayerGroup } | null>(null);

  const { data, error, loading, reload } = useData(async () => {
    const list = must(await supabase().from('places').select('*').order('name').returns<Place[]>());
    return list.filter((p) => !a.region || regionOf(p, a.regions)?.id === a.region);
  }, [a.region, a.regions.length]);

  // saved places as markers; the chosen spot as a pin
  useEffect(() => {
    const h = m.current; if (!h || !data) return;
    h.all.clearLayers();
    data.forEach((p) => h.L.marker([p.lat, p.lng], { icon: pinIcon(h.L, 'b') }).addTo(h.all).bindTooltip(p.name).on('click', () => edit(p)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data, m.current]);
  useEffect(() => {
    const h = m.current; if (!h) return;
    h.pin.clearLayers();
    if (pin) h.L.marker([pin.lat, pin.lng], { icon: pinIcon(h.L, 'a') }).addTo(h.pin);
  }, [pin]);

  function edit(p: Place) {
    setEditId(p.id); setForm({ name: p.name, category: p.category, aliases: p.aliases, popular: p.popular }); setPin({ lat: p.lat, lng: p.lng });
    m.current?.map.setView([p.lat, p.lng], 17);
  }
  function reset() { setEditId(null); setForm(EMPTY); setPin(null); }

  // from Rider insights ("Searched but not chosen" → Add to map): start a new place with the searched name
  useEffect(() => {
    const q = new URLSearchParams(location.search).get('add');
    if (q) setForm({ ...EMPTY, name: q.replace(/\b\w/g, (c) => c.toUpperCase()), aliases: q });
  }, []);

  /** A Google Maps link (or "lat, lng") → the pin. Uses the place's own point (!3d…!4d…) before the map view (@lat,lng). */
  function fromLink(v: string) {
    const t = decodeURIComponent(v);
    const m1 = t.match(/!3d(-?\d+\.\d+)!4d(-?\d+\.\d+)/), m2 = t.match(/@(-?\d+\.\d+),(-?\d+\.\d+)/), m3 = t.match(/(-?\d{1,2}\.\d{3,})\s*,\s*(-?\d{1,3}\.\d{3,})/);
    const mm = m1 || m2 || m3;
    if (!mm) return toast('No location found in that link. Open the place in Google Maps, tap Share, and paste the full link', true);
    const p = { lat: +mm[1]!, lng: +mm[2]! };
    setPin(p); m.current?.map.setView([p.lat, p.lng], 17);
    if (!form.name) { const n = t.match(/\/place\/([^/@]+)/); if (n) setForm((f) => ({ ...f, name: n[1]!.replace(/\+/g, ' ') })); }
    toast('Pin placed from the link. Check it and save');
  }

  async function save(e: FormEvent) {
    e.preventDefault();
    if (!pin) return toast('Click the map to put the pin on the exact spot', true);
    const area = regionOf(pin, a.regions);
    if (!area) return toast(`That spot is outside the Umdriveni areas (${a.regions.map((r) => r.name).join(' and ')})`, true);
    if (!a.isOwner && area.id !== a.profile?.region) return toast(`You can only add places in ${a.regionName(a.profile?.region)}`, true);
    const row = { name: form.name.trim(), category: form.category, aliases: form.aliases.trim(), popular: form.popular, lat: pin.lat, lng: pin.lng, active: true };
    const sb = supabase();
    const { error: err } = editId ? await sb.from('places').update(row).eq('id', editId) : await sb.from('places').insert(row);
    if (err) return toast(errorText(err), true);
    toast(editId ? 'Place updated' : `Place added in ${area.name}`); reset(); reload();
  }
  async function remove(p: Place) {
    if (!confirm(`Delete ${p.name}? Riders won't find it in search any more.`)) return;
    const { error: err } = await supabase().from('places').delete().eq('id', p.id);
    if (err) return toast(errorText(err), true);
    toast('Place deleted'); if (editId === p.id) reset(); reload();
  }

  const shown = (data ?? []).filter((p) => (!type || (type === '__riders' ? !!p.added_by : p.category === type)) && `${p.name} ${p.aliases} ${p.category}`.toLowerCase().includes(q.toLowerCase()));
  const circles = a.regions.filter((r) => !a.region || r.id === a.region).map((r) => ({ lat: r.center_lat, lng: r.center_lng, km: r.radius_km }));
  return (
    <>
      <h2>Places · {a.regionLabel} <span className="pill">{data?.length ?? '…'}</span></h2>
      <p className="muted small" style={{ margin: '-10px 0 16px' }}>Riders can search these by name (for example &quot;KFC&quot; or &quot;plaza&quot;) and only see places in their own town. Quick picks show as one-tap shortcuts when booking. Riders can also add missing places while booking; they show here as <b>Added by driver</b>. Only you can edit or delete places.</p>
      <ErrorNote text={error} />
      <div className="places-grid">
        <div className="panel" style={{ margin: 0 }}>
          <h3>{editId ? `Edit ${form.name}` : 'Add a place'}</h3>
          <p className="small muted" style={{ margin: '-6px 0 10px' }}>1. Click the exact spot on the map, or paste a Google Maps link. 2. Fill in the name. 3. Save. Click a saved place on the map to edit it.</p>
          <LeafletMap center={a.centre} zoom={15} height={340} circles={circles}
            onReady={(map, L) => { m.current = { map, L, all: L.layerGroup().addTo(map), pin: L.layerGroup().addTo(map) }; map.on('click', (ev) => setPin({ lat: ev.latlng.lat, lng: ev.latlng.lng })); reload(); }} />
          <div className="field" style={{ marginTop: 12 }}><label htmlFor="pl">Or paste a Google Maps link <span className="muted">(puts the pin there)</span></label>
            <input id="pl" className="input" placeholder="https://www.google.com/maps/place/…" onPaste={(e) => { const v = e.clipboardData.getData('text'); if (v) { e.preventDefault(); fromLink(v); } }}
              onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); fromLink((e.target as HTMLInputElement).value); } }} /></div>
          <form style={{ marginTop: 14 }} onSubmit={save}>
            <div className="grid2">
              <div><label htmlFor="pn">Name</label><input id="pn" className="input" required placeholder="e.g. Sterkspruit Plaza" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></div>
              <div><label htmlFor="pt">Type</label><select id="pt" className="input" value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })}>{PLACE_TYPES.map((t) => <option key={t}>{t}</option>)}</select></div>
            </div>
            <div className="field" style={{ marginTop: 12 }}><label htmlFor="pa">Other names people use <span className="muted">(optional, comma separated)</span></label><input id="pa" className="input" placeholder="e.g. the mall, Boxer, Pep" value={form.aliases} onChange={(e) => setForm({ ...form, aliases: e.target.value })} /></div>
            <label className="row" style={{ gap: 8, fontWeight: 600 }}><input type="checkbox" checked={form.popular} onChange={(e) => setForm({ ...form, popular: e.target.checked })} /> Show as a quick pick when booking</label>
            <div className="tiny muted" style={{ margin: '10px 0' }}>{pin ? `Pin at ${pin.lat.toFixed(5)}, ${pin.lng.toFixed(5)} · ${regionOf(pin, a.regions)?.name ?? 'outside the areas'}` : 'No pin yet: click the map.'}</div>
            <div className="row"><button className="btn">Save place</button>{editId && <button type="button" className="btn ghost" onClick={reset}>Cancel edit</button>}</div>
          </form>
        </div>
        <div className="panel tablewrap" style={{ margin: 0 }}>
          <h3>Saved places ({shown.length})</h3>
          <div className="row" style={{ gap: 8, marginBottom: 10 }}>
            <input className="input" placeholder="Filter by name…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Filter places" />
            <select className="input" style={{ maxWidth: 190 }} value={type} onChange={(e) => setType(e.target.value)} aria-label="Type"><option value="">All types</option><option value="__riders">Added by drivers ({(data ?? []).filter((p) => p.added_by).length})</option>{PLACE_TYPES.map((t) => <option key={t}>{t}</option>)}</select>
          </div>
          {loading && !data ? <Loading /> : (
            <table><thead><tr><th>Name</th><th>Type</th><th>Quick pick</th><th /></tr></thead><tbody>
              {shown.slice(0, 400).map((p) => (
                <tr key={p.id} className={editId === p.id ? 'sel' : ''}>
                  <td><b>{p.name}</b>{p.aliases && <div className="tiny muted">{p.aliases}</div>}{!p.active && <span className="pill red"> Hidden</span>}{p.added_by && <div className="tiny muted"><span className="tag-rider" style={{ marginLeft: 0 }}>Added by driver</span> {p.added_by_name} · {new Date(p.created_at).toLocaleDateString('en-ZA')}</div>}</td>
                  <td className="small">{p.category}</td><td>{p.popular ? '✓' : ''}</td>
                  <td className="row" style={{ gap: 6, justifyContent: 'flex-end' }}><button className="btn sm ghost" onClick={() => edit(p)}>Edit</button>{a.isOwner && <button className="btn sm ghost" onClick={() => remove(p)}>Delete</button>}</td>
                </tr>
              ))}
              {!shown.length && <tr><td colSpan={4} className="muted">No places match.</td></tr>}
            </tbody></table>
          )}
        </div>
      </div>
    </>
  );
}
