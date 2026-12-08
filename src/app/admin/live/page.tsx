'use client';
import { Icon } from '@/components/Icon';
import { useCallback, useEffect, useRef, useState } from 'react';
import type * as Leaflet from 'leaflet';
import { useAdmin } from '@/lib/admin-context';
import { supabase } from '@/lib/supabase';
import { money } from '@/lib/money';
import { ACTIVE, STATUS_LABEL } from '@/lib/util';
import type { DriverStatus, Profile, RideFull } from '@/lib/database.types';
import { LeafletMap, carIcon, pinIcon, type LeafletNS } from '@/components/LeafletMap';
import { STATUS_PILL } from '@/components/ui';

type Snapshot = { online: (DriverStatus & { name: string })[]; rides: RideFull[]; names: Map<string, string> };

export default function LivePage() {
  const a = useAdmin();
  const [snap, setSnap] = useState<Snapshot | null>(null);
  const layer = useRef<{ L: LeafletNS; group: Leaflet.LayerGroup; map: Leaflet.Map } | null>(null);
  const fitted = useRef(false);

  const load = useCallback(async () => {
    const sb = supabase();
    let rq = sb.from('rides').select('*').in('status', [...ACTIVE]);
    let dq = sb.from('profiles').select('id,full_name,region').eq('role', 'driver');
    if (a.region) { rq = rq.eq('region', a.region); dq = dq.eq('region', a.region); }
    const [{ data: st }, { data: rides }, { data: drivers }] = await Promise.all([
      sb.from('driver_status').select('*').returns<DriverStatus[]>(), rq.returns<RideFull[]>(), dq.returns<Pick<Profile, 'id' | 'full_name'>[]>(),
    ]);
    const names = new Map((drivers ?? []).map((d) => [d.id, d.full_name]));
    setSnap({ online: (st ?? []).filter((d) => d.online && d.lat != null && names.has(d.driver_id)).map((d) => ({ ...d, name: (names.get(d.driver_id) ?? 'Driver') + (d.is_test ? ' (TEST)' : '') })), rides: rides ?? [], names });
  }, [a.region]);

  useEffect(() => { fitted.current = false; load(); const iv = setInterval(load, 10000); return () => clearInterval(iv); }, [load]);

  // draw the cars and waiting pickups whenever the snapshot changes
  useEffect(() => {
    const h = layer.current; if (!h || !snap) return;
    h.group.clearLayers();
    const pts: [number, number][] = [];
    for (const d of snap.online) { h.L.marker([d.lat!, d.lng!], { icon: carIcon(h.L) }).addTo(h.group).bindTooltip(d.name); pts.push([d.lat!, d.lng!]); }
    for (const r of snap.rides.filter((x) => x.status === 'requested')) { h.L.marker([r.pickup_lat, r.pickup_lng], { icon: pinIcon(h.L, 'a') }).addTo(h.group).bindTooltip(`Waiting · ${money(r.est_fare)}`); pts.push([r.pickup_lat, r.pickup_lng]); }
    if (!fitted.current && pts.length) { h.map.fitBounds(h.L.latLngBounds(pts).pad(0.3), { maxZoom: 15 }); fitted.current = true; }
  }, [snap]);

  const circles = a.regions.filter((r) => !a.region || r.id === a.region).map((r) => ({ lat: r.center_lat, lng: r.center_lng, km: r.radius_km }));
  return (
    <>
      <h2>Live map · {a.regionLabel}</h2>
      <div className="map-legend small muted"><span><Icon name="car" size={15} /> online drivers ({snap?.online.length ?? '…'})</span><span><span className="dot" /> waiting ride requests ({snap?.rides.filter((r) => r.status === 'requested').length ?? '…'})</span><span>refreshes every 10 seconds</span></div>
      <LeafletMap center={a.centre} zoom={a.region ? 13 : 10} circles={circles} onReady={(map, L) => { layer.current = { L, map, group: L.layerGroup().addTo(map) }; setSnap((s) => (s ? { ...s } : s)); }} />
      <div className="panel" style={{ marginTop: 16 }}>
        <h3>Active rides ({snap?.rides.length ?? 0})</h3>
        {snap?.rides.length ? snap.rides.map((r) => (
          <div key={r.id} className="kv"><span>{r.pickup_address} → {r.dropoff_address}{!a.region && r.region ? <span className="tiny muted"> · {a.regionName(r.region)}</span> : null}</span>
            <span className={`pill ${STATUS_PILL[r.status] ?? ''}`}>{STATUS_LABEL[r.status]}{r.driver_id ? ` · ${snap.names.get(r.driver_id) ?? ''}` : ''}</span></div>
        )) : <p className="muted small">No active rides.</p>}
      </div>
    </>
  );
}
