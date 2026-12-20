'use client';
import { Icon } from '@/components/Icon';
import { useEffect, useState } from 'react';
import { useAdmin } from '@/lib/admin-context';
import { errorText, supabase } from '@/lib/supabase';
import { must, useData } from '@/lib/use-data';
import { when } from '@/lib/money';
import { minsAgo, waLink } from '@/lib/util';
import type { Ride } from '@/lib/database.types';
import { LeafletMap } from '@/components/LeafletMap';
import { useToast } from '@/components/Toast';
import { ErrorNote, Loading } from '@/components/ui';

interface Sos { id: string; user_id: string; role: string; ride_id: string | null; region: string | null; lat: number | null; lng: number | null; accuracy_m: number | null; called: string | null; created_at: string; resolved_at: string | null; note: string | null; is_test: boolean }
interface Person { id: string; full_name: string; phone: string }

/** SOS alerts: someone pressed the panic button. Call them, see where they are, and mark it dealt with. */
export default function SosPage() {
  const a = useAdmin();
  const toast = useToast();
  const [tick, setTick] = useState(0);
  const { data, error, loading, reload } = useData(async () => {
    const sb = supabase();
    let q = sb.from('sos_alerts').select('*').order('created_at', { ascending: false }).limit(100);
    // alerts whose area isn't known (no trip, no home area, no GPS) show under every area, so they can't be missed
    if (a.region) q = q.or(`region.eq.${a.region},region.is.null`);
    const alerts = must(await q.returns<Sos[]>());
    const rideIds = alerts.map((x) => x.ride_id).filter(Boolean) as string[];
    const rides = rideIds.length ? must(await sb.from('rides').select('*').in('id', rideIds).returns<Ride[]>()) : [];
    const ids = [...new Set([...alerts.map((x) => x.user_id), ...rides.flatMap((r) => [r.rider_id, r.driver_id])].filter(Boolean))] as string[];
    const people = ids.length ? must(await sb.from('profiles').select('id,full_name,phone').in('id', ids).returns<Person[]>()) : [];
    return { alerts, rides: new Map(rides.map((r) => [r.id, r])), people: new Map(people.map((p) => [p.id, p])) };
  }, [a.region, tick]);
  useEffect(() => {
    const sb = supabase();
    const ch = sb.channel('sos-page').on('postgres_changes', { event: '*', schema: 'public', table: 'sos_alerts' }, () => setTick((t) => t + 1)).subscribe();
    const iv = setInterval(() => setTick((t) => t + 1), 20000); // also refreshes "x min ago" and positions
    return () => { sb.removeChannel(ch); clearInterval(iv); };
  }, []);

  const resolve = async (s: Sos) => {
    const note = prompt('What happened? (saved with the alert)', '');
    if (note === null) return;
    const { error: e } = await supabase().rpc('resolve_sos', { p_id: s.id, p_note: note });
    if (e) return toast(errorText(e), true);
    toast('Marked as dealt with'); reload();
  };

  if (loading && !data) return <Loading />;
  const open = data?.alerts.filter((x) => !x.resolved_at) ?? [];
  const done = data?.alerts.filter((x) => x.resolved_at) ?? [];
  const card = (s: Sos) => {
    const p = data!.people.get(s.user_id), r = s.ride_id ? data!.rides.get(s.ride_id) : undefined;
    const other = r ? data!.people.get((s.user_id === r.rider_id ? r.driver_id : r.rider_id) ?? '') : undefined;
    const maps = s.lat != null && s.lng != null ? `https://maps.google.com/?q=${s.lat},${s.lng}` : '';
    return (
      <div key={s.id} className={`card sos-card${s.resolved_at ? '' : ' open'}`} style={{ marginBottom: 14, borderColor: s.resolved_at ? undefined : '#C62828' }}>
        <div className="row between" style={{ alignItems: 'flex-start' }}>
          <div>
            <h3 style={{ margin: 0 }}>{!s.resolved_at && <Icon name="sos" size={20} />} {p?.full_name ?? 'Someone'} <span className="pill">{s.role}</span>{s.is_test && <span className="pill warn" style={{ marginLeft: 6 }}>TEST</span>}</h3>
            <div className="small muted">{when(s.created_at)} · {minsAgo(s.created_at)} min ago{s.called ? ` · called ${s.called}` : ''}{s.region ? ` · ${a.regionName(s.region)}` : ''}</div>
          </div>
          {!s.resolved_at && <button className="btn sm" onClick={() => resolve(s)}>Mark dealt with</button>}
        </div>
        <div className="row" style={{ gap: 8, marginTop: 12, flexWrap: 'wrap' }}>
          {p?.phone && <a className="btn sm red" href={`tel:${p.phone}`}>Call {p.full_name.split(' ')[0]} · {p.phone}</a>}
          {p?.phone && <a className="btn sm wa" target="_blank" rel="noopener" href={waLink(p.phone, `Hi ${p.full_name.split(' ')[0]}, this is the Umdriveni office. We got your SOS. Are you safe? Where are you now?`)}>WhatsApp</a>}
          {other?.phone && <a className="btn sm ghost" href={`tel:${other.phone}`}>Call the {s.user_id === r?.rider_id ? 'driver' : 'rider'} ({other.full_name})</a>}
          {maps && <a className="btn sm ghost" target="_blank" rel="noopener" href={maps}>Open in Google Maps</a>}
          <a className="btn sm ghost" href="tel:10111">Police 10111</a>
        </div>
        {r && <div className="small" style={{ marginTop: 10 }}>Trip {r.id.slice(0, 8).toUpperCase()} · {r.status.replace('_', ' ')} · {r.pickup_address} → {r.dropoff_address}</div>}
        {s.lat != null && s.lng != null && !s.resolved_at && (
          <div style={{ marginTop: 12, borderRadius: 14, overflow: 'hidden' }}>
            <LeafletMap center={[s.lat, s.lng]} zoom={16} height={260} onReady={(map, L) => {
              L.circleMarker([s.lat!, s.lng!], { radius: 10, color: '#fff', weight: 3, fillColor: '#C62828', fillOpacity: 1 }).addTo(map).bindTooltip(p?.full_name ?? 'SOS', { permanent: true, direction: 'top' });
              if (s.accuracy_m) L.circle([s.lat!, s.lng!], { radius: s.accuracy_m, color: '#C62828', weight: 1, fillOpacity: 0.1 }).addTo(map);
            }} />
            <div className="tiny muted" style={{ marginTop: 4 }}>Last known position{s.accuracy_m ? ` (± ${s.accuracy_m} m)` : ''}. It updates while their SOS screen is open.</div>
          </div>
        )}
        {s.resolved_at && <div className="small" style={{ marginTop: 8 }}>✓ Dealt with {when(s.resolved_at)}{s.note ? `: ${s.note}` : ''}</div>}
      </div>
    );
  };
  return (
    <>
      <h1>SOS alerts</h1>
      <p className="muted">When a rider or driver presses <b>SOS</b>, their phone calls the police (10111) and this page alerts you with who, which trip and where they are. Call them, then mark it dealt with.</p>
      <ErrorNote text={error} />
      <h2 style={{ marginTop: 18 }}>Open ({open.length})</h2>
      {open.length ? open.map(card) : <p className="muted">No open alerts.</p>}
      {done.length > 0 && <><h2 style={{ marginTop: 24 }}>Dealt with</h2>{done.slice(0, 30).map(card)}</>}
    </>
  );
}
