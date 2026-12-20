'use client';
import { Icon } from '@/components/Icon';
import { useEffect, useRef, useState } from 'react';
import type * as Leaflet from 'leaflet';
import { supabase } from '@/lib/supabase';
import { STATUS_LABEL } from '@/lib/util';
import { etaMins } from '@/lib/rider';
import { route } from '@/lib/places';
import { LeafletMap, carIcon, pinIcon, type LeafletNS } from '@/components/LeafletMap';
import { STATUS_PILL } from '@/components/ui';
import { Mark } from '@/components/Mark';
import { Avatar } from './Account';

interface TripStatus { status: string; pickup_lat: number; pickup_lng: number; dropoff_lat: number; dropoff_lng: number; pickup_address: string; dropoff_address: string;
  passenger: string | null; passengers: number; driver_name: string | null; driver_phone: string | null; driver_photo: string | null; car: string | null; plate: string | null; color: string | null;
  driver_lat: number | null; driver_lng: number | null }
const HEAD: Record<string, string> = { scheduled: 'Ride booked for later', requested: 'Finding a driver…', accepted: 'Driver on the way', arrived: 'Driver has arrived', in_progress: 'On the way to drop-off', completed: 'Arrived safely', cancelled: 'Ride cancelled' };
const STEP: Record<string, number> = { requested: 0, accepted: 1, arrived: 2, in_progress: 3, completed: 4 };

/** The live trip page riders share on WhatsApp (?trip=token). No sign-in; links work for 24 hours. */
export function SharedTrip({ token }: { token: string }) {
  const [t, setT] = useState<TripStatus | null | 'missing'>(null);
  const h = useRef<{ map: Leaflet.Map; L: LeafletNS; car?: Leaflet.Marker; drawn?: boolean } | null>(null);
  const [ready, setReady] = useState(false);
  useEffect(() => {
    let last = '';
    const load = async () => {
      const { data, error } = await supabase().rpc('trip_status', { p_token: token });
      const x = (data as TripStatus[] | null)?.[0];
      if (error || !x) return setT('missing');
      if (last && last !== x.status) navigator.vibrate?.(200);
      last = x.status; setT(x);
    };
    load(); const iv = setInterval(load, 8000);
    return () => clearInterval(iv);
  }, [token]);
  useEffect(() => {
    const m = h.current; if (!m || !t || t === 'missing') return;
    if (!m.drawn) {
      m.drawn = true;
      m.L.marker([t.pickup_lat, t.pickup_lng], { icon: pinIcon(m.L, 'a') }).addTo(m.map);
      m.L.marker([t.dropoff_lat, t.dropoff_lng], { icon: pinIcon(m.L, 'b') }).addTo(m.map);
      route({ lat: t.pickup_lat, lng: t.pickup_lng }, { lat: t.dropoff_lat, lng: t.dropoff_lng }).then((q) => {
        const pl = m.L.polyline(q.line, { color: '#1F5A43', weight: 5 }).addTo(m.map);
        m.map.fitBounds(pl.getBounds(), innerWidth <= 760 ? { paddingTopLeft: [40, 90], paddingBottomRight: [40, innerHeight * 0.55] } : { paddingTopLeft: [440, 80], paddingBottomRight: [60, 60] });
      });
    }
    if (t.driver_lat != null && t.driver_lng != null) {
      if (!m.car) m.car = m.L.marker([t.driver_lat, t.driver_lng], { icon: carIcon(m.L) }).addTo(m.map); else m.car.setLatLng([t.driver_lat, t.driver_lng]);
    } else if (m.car) { m.car.remove(); m.car = undefined; }
  }, [t, ready]);

  let body;
  if (!t) body = <p className="muted">Loading trip…</p>;
  else if (t === 'missing') body = <><h2>Trip not found</h2><p className="muted" style={{ marginTop: 8 }}>This trip link has expired or is not valid. Trip links work for 24 hours.</p><a className="btn block" style={{ marginTop: 14 }} href="/">Book your own ride</a></>;
  else {
    const idx = STEP[t.status] ?? 0;
    const target = t.status === 'in_progress' ? { lat: t.dropoff_lat, lng: t.dropoff_lng } : { lat: t.pickup_lat, lng: t.pickup_lng };
    const eta = t.driver_lat != null && t.driver_lng != null && ['accepted', 'in_progress'].includes(t.status) ? `ETA ${etaMins({ lat: t.driver_lat, lng: t.driver_lng }, target)} min` : '';
    body = <>
      <span className={`pill ${STATUS_PILL[t.status] ?? ''} ${t.status === 'completed' || t.status === 'cancelled' ? '' : 'live'}`}><span className="dot" />{STATUS_LABEL[t.status]}</span>
      {t.status !== 'cancelled' && <div className="steps">{[0, 1, 2, 3].map((i) => <span key={i} className={i < idx || (i === idx && idx > 0) ? 'on' : ''} />)}</div>}
      <h2 style={{ marginTop: 10 }}>{HEAD[t.status]}</h2>
      <p className="muted small" style={{ marginTop: 4 }}>Umdriveni ride for <b>{t.passenger || 'passenger'}</b> · {t.passengers} passenger{t.passengers > 1 ? 's' : ''}</p>
      {t.driver_name && <div className="driver-card" style={{ marginTop: 14 }}><Avatar url={t.driver_photo} name={t.driver_name} />
        <div className="grow"><b>{t.driver_name}</b><div className="small muted">{t.color} {t.car}</div><div style={{ marginTop: 4 }}><span className="plate">{t.plate}</span></div>{eta && <div className="eta" style={{ marginTop: 3 }}>{eta}</div>}</div>
        {t.driver_phone && <a className="circle green" href={`tel:${t.driver_phone}`} aria-label="Call driver"><Icon name="phone" /></a>}</div>}
      <div style={{ marginTop: 14 }}><div className="kv"><span>Pickup</span><b>{t.pickup_address}</b></div><div className="kv"><span>Drop-off</span><b>{t.dropoff_address}</b></div></div>
      <p className="tiny muted" style={{ marginTop: 12 }}>This page updates by itself. In an emergency call 10111 (police) or 112.</p>
    </>;
  }
  return (
    <div className="shell">
      <div className="float-top"><span style={{ width: 44 }} /><div className="title-chip"><Mark small />Live trip</div><span style={{ width: 44 }} /></div>
      <div className="mapwrap">
        <LeafletMap className="map" zoomControl={false} center={[-30.5243, 27.3669]} zoom={13} onReady={(map, L) => { h.current = { map, L }; setReady(true); }} />
        <aside className="sheet"><div className="sheet-body">{body}</div></aside>
      </div>
    </div>
  );
}
