'use client';
import { Icon } from '@/components/Icon';
import { useEffect, useRef, useState } from 'react';
import { useAdmin } from '@/lib/admin-context';
import { errorText, supabase } from '@/lib/supabase';
import { must, useData } from '@/lib/use-data';
import { money, when } from '@/lib/money';
import { distKm, minsAgo, sizeText, waLink } from '@/lib/util';
import type { DriverStatus, Profile, RideFull, Vehicle } from '@/lib/database.types';
import { useToast } from '@/components/Toast';
import { ErrorNote, Loading } from '@/components/ui';

const EXPIRE_MIN = 12; // requests nobody accepts are cancelled after 12 minutes (expire_ride_requests)
type Person = Pick<Profile, 'id' | 'full_name' | 'phone'>;
type DriverRow = Pick<Profile, 'id' | 'full_name' | 'phone' | 'onboarded' | 'region' | 'is_test'>;
interface Offer { id: string; ride_id: string; driver_id: string; status: string; distance_km: number | null; offered_at: string; expires_at: string; reason: string | null; whatsapp_status: string | null; whatsapp_error: string | null; push_sent: number | null; sms_status: string | null }
const WA_TEXT: Record<string, string> = { sent: 'WhatsApp sent', failed: 'WhatsApp failed', not_set_up: 'WhatsApp not set up (app alert only)', no_phone: 'no cellphone number', off: 'WhatsApp off' };
const timeLeft = (t: string) => { const s = Math.max(0, Math.round((+new Date(t) - Date.now()) / 1000)); return s >= 60 ? `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}` : `${s} s`; };
const OFFER_TEXT: Record<string, string> = { declined: 'passed', expired: 'no answer', cancelled: 'moved', accepted: 'accepted', pending: 'offered now' };

export default function RequestsPage() {
  const a = useAdmin();
  const toast = useToast();
  const known = useRef<Set<string> | null>(null);
  const [, setNow] = useState(0);

  const { data, error, loading, reload } = useData(async () => {
    const sb = supabase();
    const since = new Date(Date.now() - 3 * 3600000).toISOString();
    let rq = sb.from('rides').select('*').gte('requested_at', since).in('status', ['requested', 'cancelled']).order('requested_at', { ascending: false });
    let dq = sb.from('profiles').select('id,full_name,phone,onboarded,region,is_test').eq('role', 'driver').eq('is_active', true);
    if (a.region) { rq = rq.eq('region', a.region); dq = dq.eq('region', a.region); }
    const [rides, drivers, cars, status, busy] = await Promise.all([
      rq.returns<RideFull[]>(), dq.returns<DriverRow[]>(),
      sb.from('vehicles').select('*').eq('is_active', true).returns<Vehicle[]>(),
      sb.from('driver_status').select('*').returns<DriverStatus[]>(),
      sb.from('rides').select('driver_id').in('status', ['accepted', 'arrived', 'in_progress']).returns<{ driver_id: string | null }[]>(),
    ]);
    const all = must(rides);
    const waiting = all.filter((r) => r.status === 'requested');
    const expired = all.filter((r) => r.status === 'cancelled' && r.cancelled_by === 'system').slice(0, 5);
    const riderIds = [...new Set([...waiting, ...expired].map((r) => r.rider_id).filter(Boolean) as string[])];
    const offers = waiting.length ? must(await sb.from('ride_offers').select('*').in('ride_id', waiting.map((r) => r.id)).order('offered_at').returns<Offer[]>()) : [];
    const riders = riderIds.length ? must(await sb.from('profiles').select('id,full_name,phone').in('id', riderIds).returns<Person[]>()) : [];
    return {
      waiting, expired, drivers: must(drivers), cars: must(cars),
      online: new Map(must(status).map((s) => [s.driver_id, s.online])),
      where: new Map(must(status).filter((s) => s.lat != null && s.lng != null).map((s) => [s.driver_id, { lat: s.lat!, lng: s.lng! }])),
      offers,
      busy: new Set(must(busy).map((b) => b.driver_id)),
      riders: new Map(riders.map((p) => [p.id, p])),
    };
  }, [a.region]);

  // new requests: sound + vibration + message
  useEffect(() => {
    if (!data) return;
    const ids = new Set(data.waiting.map((r) => r.id));
    if (known.current && [...ids].some((id) => !known.current!.has(id))) { toast('New ride request'); }
    known.current = ids;
  }, [data, toast]);

  // live: any change to rides reloads; the clock ticks for the "minutes left" badges
  useEffect(() => {
    const sb = supabase();
    const ch = sb.channel('next-admin-requests').on('postgres_changes', { event: '*', schema: 'public', table: 'rides' }, () => reload())
      .on('postgres_changes', { event: '*', schema: 'public', table: 'ride_offers' }, () => reload()).subscribe();
    const iv = setInterval(() => { setNow((n) => n + 1); }, 5000);
    const iv2 = setInterval(reload, 20000);
    return () => { sb.removeChannel(ch); clearInterval(iv); clearInterval(iv2); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [a.region]);

  async function assign(rideId: string, driver: DriverRow) {
    if (!confirm(`Give this ride to ${driver.full_name}? The rider and driver will be notified.`)) return;
    const { error: e } = await supabase().rpc('assign_ride', { p_ride_id: rideId, p_driver_id: driver.id });
    if (e) return toast(errorText(e), true);
    toast(`Ride assigned to ${driver.full_name}`); reload();
  }

  async function redispatch(rideId: string, open: boolean) {
    const { error: e } = await supabase().rpc('redispatch_ride', { p_ride_id: rideId, p_open: open });
    if (e) return toast(errorText(e), true);
    toast(open ? 'Opened to all drivers' : 'Sent to the next nearest driver'); reload();
  }

  const appUrl = typeof location !== 'undefined' ? location.origin + '/' : 'https://www.umdriveni.app/';
  return (
    <>
      <h2>Ride requests · {a.regionLabel}</h2>
      <p className="muted small" style={{ margin: '-10px 0 14px' }}>Every waiting request, updated live. New trips go to the nearest free driver automatically (app alert + WhatsApp); you can move them on, open them to all, or assign a driver yourself.</p>
      <ErrorNote text={error} />
      {loading && !data ? <Loading /> : data && (
        <div style={{ maxWidth: 760 }}>
          <h3 style={{ margin: '4px 0 10px' }}>{data.waiting.length ? `Waiting for a driver (${data.waiting.length})` : 'No rides waiting right now'}</h3>
          {!data.waiting.length && <p className="small muted">New requests appear here straight away, with a sound. Requests nobody accepts are cancelled after {EXPIRE_MIN} minutes.</p>}
          <div className="stack">
            {data.waiting.map((r) => {
              const booker = data.riders.get(r.rider_id ?? '');
              const p = { name: r.for_name || booker?.full_name || 'Rider', phone: r.for_phone || booker?.phone || '' };
              const carOf = (id: string) => data.cars.find((c) => c.driver_id === id);
              const fit = data.drivers
                .filter((d) => d.onboarded && !!d.is_test === !!r.is_test && carOf(d.id) && carOf(d.id)!.seats >= (r.passengers || 1) && !data.busy.has(d.id))
                .sort((x, y) => Number(!!data.online.get(y.id)) - Number(!!data.online.get(x.id)) || away(x.id) - away(y.id));
              function away(id: string) { const w = data!.where.get(id); return w ? distKm(w, { lat: r.pickup_lat, lng: r.pickup_lng }) : 999; }
              const tries = data.offers.filter((o) => o.ride_id === r.id);
              const now = tries.find((o) => o.status === 'pending');
              const nameOf = (id: string) => data.drivers.find((d) => d.id === id)?.full_name.split(' ')[0] ?? 'driver';
              const waited = minsAgo(r.requested_at), left = Math.max(0, EXPIRE_MIN - waited);
              const driverText = (d: DriverRow) => `Hi ${d.full_name.split(' ')[0]}, Umdriveni ride request:\n\n📍 Pickup: ${r.pickup_address}\n🏁 Drop-off: ${r.dropoff_address}\n👥 ${r.passengers || 1} passenger(s) · ${money(r.est_fare)} ${r.payment_method === 'card' ? 'card' : 'cash'}\n🙋 ${p.name} ${p.phone}\n\nPlease open Umdriveni and accept it: ${appUrl}`;
              return (
                <div key={r.id} className="req alert">
                  <div className="row between"><b style={{ fontSize: 20 }}>{money(r.est_fare)}{r.is_test && <span className="pill test" style={{ marginLeft: 8, fontSize: 11 }}>TEST</span>}</b><span className={`pill ${left <= 4 ? 'red' : 'amber'}`}>Waiting {waited} min · {left} min left</span></div>
                  <div className="small" style={{ marginTop: 8 }}><b>From:</b> {r.pickup_address}<br /><b>To:</b> {r.dropoff_address}</div>
                  <div className="tiny muted" style={{ marginTop: 4 }}>
                    {r.passengers || 1} passenger{(r.passengers || 1) > 1 ? 's' : ''} · {Number(r.est_distance_km).toFixed(1)} km · {r.payment_method === 'card' ? 'Card' : 'Cash'}{!a.region && r.region ? ` · ${a.regionName(r.region)}` : ''}
                    {r.for_name ? ` · booked by ${booker?.full_name ?? ''}` : ''}
                  </div>
                  <div className="row wrap" style={{ marginTop: 10, gap: 6 }}>
                    <span className="small" style={{ fontWeight: 700 }}>{p.name}</span>
                    {p.phone && <>
                      <a className="btn sm ghost" href={`tel:${p.phone}`}>Call</a>
                      <a className="btn sm wa" target="_blank" rel="noopener" href={waLink(p.phone, `Hi ${p.name}, this is Umdriveni. We're finding you a driver for your ride from ${r.pickup_address} to ${r.dropoff_address}.`)}>WhatsApp</a>
                    </>}
                  </div>
                  {r.dispatch_status === 'auto' ? (
                    <div className="dispatch-line"><Icon name="bot" size={16} /> {now ? <><b>Offered to {nameOf(now.driver_id)}</b>{now.distance_km != null ? ` (${Number(now.distance_km).toFixed(1)} km away)` : ''} · {timeLeft(now.expires_at)} left · {now.push_sent == null ? 'sending alert…' : now.push_sent > 0 ? `rang ${now.push_sent} phone${now.push_sent > 1 ? 's' : ''}` : 'no app alerts on'}{now.sms_status === 'sent' ? ' · SMS sent' : now.sms_status === 'failed' ? ' · SMS failed' : ''} · {WA_TEXT[now.whatsapp_status ?? ''] ?? 'WhatsApp…'}</> : 'Finding the nearest driver…'}
                      <span className="grow" /><button className="btn sm ghost" onClick={() => redispatch(r.id, false)}>Next driver</button><button className="btn sm ghost" onClick={() => redispatch(r.id, true)}>Open to all</button></div>
                  ) : (
                    <div className="dispatch-line open"><Icon name="megaphone" size={16} /> <b>Open to all drivers</b>{tries.length ? ` after ${tries.length} driver${tries.length === 1 ? '' : 's'} didn't take it` : ''}. First to accept gets it, or assign one below.</div>
                  )}
                  {tries.filter((o) => o.status !== 'pending').length > 0 && <div className="tries">{tries.filter((o) => o.status !== 'pending').map((o) => <span key={o.id} title={o.whatsapp_error ?? ''}>{nameOf(o.driver_id)}: {OFFER_TEXT[o.status] ?? o.status}{o.reason ? ` (${o.reason})` : ''}</span>)}</div>}
                  <div className="small" style={{ fontWeight: 800, marginTop: 12 }}>Send to a driver</div>
                  {fit.length ? fit.map((d) => (
                    <div key={d.id} className="drv-row">
                      <span className="grow"><b>{d.full_name}</b> <span className={`tiny ${data.online.get(d.id) ? '' : 'muted'}`}>{data.online.get(d.id) ? '● online' : 'offline'}</span>
                        <div className="tiny muted">{carOf(d.id)!.plate} · {sizeText(carOf(d.id))}{away(d.id) < 999 ? ` · ${away(d.id).toFixed(1)} km from pickup` : ''}</div></span>
                      <a className="btn sm wa" target="_blank" rel="noopener" href={waLink(d.phone, driverText(d))} aria-label={`WhatsApp ${d.full_name}`}>WhatsApp</a>
                      <button className="btn sm" onClick={() => assign(r.id, d)}>Assign</button>
                    </div>
                  )) : <p className="tiny muted">No free driver with a big enough car. Contact the rider.</p>}
                </div>
              );
            })}
          </div>
          {data.expired.length > 0 && <>
            <h3 style={{ margin: '20px 0 10px' }}>Expired with no driver (last 3 hours)</h3>
            <div className="stack">
              {data.expired.map((r) => {
                const booker = data.riders.get(r.rider_id ?? '');
                const p = { name: r.for_name || booker?.full_name || 'Rider', phone: r.for_phone || booker?.phone || '' };
                return (
                  <div key={r.id} className="req">
                    <div className="row between"><b>{r.pickup_address} → {r.dropoff_address}</b><span className="tiny muted">{when(r.requested_at)}</span></div>
                    <div className="row wrap" style={{ marginTop: 8, gap: 6 }}>
                      <span className="small">{p.name} {p.phone}</span>
                      {p.phone && <a className="btn sm wa" target="_blank" rel="noopener" href={waLink(p.phone, `Hi ${p.name}, this is Umdriveni. Sorry, no driver was free for your ride from ${r.pickup_address}. A driver is available now, please request again: ${appUrl}`)}>Tell rider a car is free</a>}
                    </div>
                  </div>
                );
              })}
            </div>
          </>}
        </div>
      )}
    </>
  );
}
