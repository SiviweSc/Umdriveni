'use client';
import { useEffect, useRef, useState } from 'react';
import type * as Leaflet from 'leaflet';
import { LeafletMap, type LeafletNS } from '@/components/LeafletMap';
import { errorText, supabase } from '@/lib/supabase';
import { PLACE_TYPES } from '@/lib/util';
import { useToast } from '@/components/Toast';
import { track } from '@/lib/track';

type Mine = { id: string; name: string; category: string; created_at: string };

/** Drivers pin a place that's missing from the map (shop, village, gate…). Only the office can edit or delete places. */
export function AddPlace({ driverId, start, onClose }: { driverId: string; start: { lat: number; lng: number }; onClose: () => void }) {
  const toast = useToast();
  const m = useRef<{ map: Leaflet.Map; L: LeafletNS } | null>(null);
  const [name, setName] = useState('');
  const [category, setCategory] = useState('Shop');
  const [busy, setBusy] = useState(false);
  const [mine, setMine] = useState<Mine[]>([]);

  const loadMine = async () => {
    const { data } = await supabase().from('places').select('id,name,category,created_at').eq('added_by', driverId).order('created_at', { ascending: false }).limit(5);
    setMine((data as Mine[]) ?? []);
  };
  useEffect(() => { loadMine(); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  async function save() {
    const h = m.current; if (!h) return;
    const nm = name.trim();
    if (nm.length < 3) return toast('Type the name of the place (at least 3 letters)', true);
    const c = h.map.getCenter();
    setBusy(true);
    const { data, error } = await supabase().rpc('add_place', { p_name: nm, p_category: category, p_lat: c.lat, p_lng: c.lng });
    setBusy(false);
    if (error) return toast(errorText(error), true);
    const r = data as { name: string; existing: boolean };
    track('place_added', { name: r.name, category, by: 'driver' });
    toast(r.existing ? `${r.name} is already on the map.` : `Thank you! ${r.name} is now on the map. Riders can search for it.`);
    setName(''); loadMine();
  }

  return (
    <div className="addplace">
      <div className="ap-map">
        <LeafletMap className="map" zoomControl={false} center={[start.lat, start.lng]} zoom={17} onReady={(map, L) => { m.current = { map, L }; }} />
        <div className="centre-pin" data-k="b"><div className="cp-pin" /><div className="cp-shadow" /></div>
        <button className="circle ap-close" aria-label="Close" onClick={onClose}>✕</button>
      </div>
      <div className="ap-sheet">
        <h3 style={{ fontSize: 20 }}>Add a place to the map</h3>
        <p className="small muted" style={{ margin: '4px 0 10px' }}>Move the map until the pin is on the entrance or gate. Riders will find it when they search.</p>
        <div className="ap-row">
          <input aria-label="Name of the place" className="input" maxLength={60} placeholder="Name, e.g. Mama Thembi's Spaza" value={name} onChange={(e) => setName(e.target.value)} />
          <select aria-label="Type of place" className="input" value={category} onChange={(e) => setCategory(e.target.value)}>{PLACE_TYPES.map((t) => <option key={t}>{t}</option>)}</select>
        </div>
        <button className="btn block" style={{ marginTop: 10 }} disabled={busy} onClick={save}>{busy ? 'Adding…' : 'Add this place'}</button>
        {mine.length > 0 && <div className="tiny muted" style={{ marginTop: 10 }}>You added: {mine.map((p) => p.name).join(', ')}</div>}
        <p className="tiny muted" style={{ margin: '8px 0 0' }}>Up to 5 places a day. Made a mistake? Ask the office to fix or remove it.</p>
      </div>
    </div>
  );
}
