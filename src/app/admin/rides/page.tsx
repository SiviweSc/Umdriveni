'use client';
import { useState } from 'react';
import { useAdmin } from '@/lib/admin-context';
import { errorText, supabase } from '@/lib/supabase';
import { must, useData } from '@/lib/use-data';
import { money, money2, when } from '@/lib/money';
import type { Profile, Ride, RideStatus } from '@/lib/database.types';
import { ErrorNote, Loading, STATUS_PILL } from '@/components/ui';

const FILTERS: ('all' | RideStatus)[] = ['all', 'requested', 'accepted', 'arrived', 'in_progress', 'completed', 'cancelled'];
const ACTIVE: RideStatus[] = ['requested', 'accepted', 'arrived', 'in_progress'];

export default function RidesPage() {
  const a = useAdmin();
  const [filter, setFilter] = useState<(typeof FILTERS)[number]>('all');
  const [search, setSearch] = useState('');
  const [note, setNote] = useState('');

  const { data, error, loading, reload } = useData(async () => {
    const sb = supabase();
    let q = sb.from('rides').select('*').order('requested_at', { ascending: false }).limit(300);
    if (a.region) q = q.eq('region', a.region);
    if (filter !== 'all') q = q.eq('status', filter);
    const [rides, people] = await Promise.all([q.returns<Ride[]>(), sb.from('profiles').select('id,full_name').returns<Pick<Profile, 'id' | 'full_name'>[]>()]);
    return { rides: must(rides), names: new Map(must(people).map((p) => [p.id, p.full_name])) };
  }, [a.region, filter]);

  async function cancel(id: string) {
    const why = window.prompt('Cancel this ride? Reason (riders and drivers will see this):', 'Cancelled by the Umdriveni office');
    if (why === null) return;
    const { error: e } = await supabase().rpc('cancel_ride', { p_ride_id: id, p_reason: why });
    setNote(e ? errorText(e) : 'Ride cancelled');
    if (!e) reload();
  }

  const showArea = a.isOwner && !a.region && a.regions.length > 1;
  const q = search.trim().toLowerCase();
  const rows = (data?.rides ?? []).filter((r) => !q || [r.pickup_address, r.dropoff_address, data?.names.get(r.rider_id ?? ''), data?.names.get(r.driver_id ?? '')].join(' ').toLowerCase().includes(q));

  return (
    <>
      <h2>Rides · {a.regionLabel}</h2>
      <div className="row wrap" style={{ gap: 10, marginBottom: 12 }}>
        <div className="seg" style={{ margin: 0 }}>{FILTERS.map((s) => <button key={s} className={filter === s ? 'on' : ''} onClick={() => setFilter(s)}>{s.replace('_', ' ')}</button>)}</div>
        <input className="input" style={{ maxWidth: 260 }} placeholder="Search place, rider or driver" value={search} onChange={(e) => setSearch(e.target.value)} aria-label="Search rides" />
      </div>
      <ErrorNote text={error} />
      {note && <div className="notice ok" style={{ marginBottom: 12 }} role="status">{note}</div>}
      {loading || !data ? <Loading /> : (
        <div className="panel tablewrap">
          <table><thead><tr><th>When</th>{showArea && <th>Area</th>}<th>Rider</th><th>Driver</th><th>Route</th><th>Km</th><th>Fare</th><th>{a.isOwner ? 'Your share' : 'Your share (partner)'}</th><th>Status</th><th /></tr></thead><tbody>
            {rows.length ? rows.map((r) => (
              <tr key={r.id}>
                <td>{when(r.requested_at)}</td>
                {showArea && <td><span className="pill">{a.regionName(r.region)}</span></td>}
                <td>{r.rider_id ? data.names.get(r.rider_id) ?? '' : <i className="muted">deleted account</i>}</td>
                <td>{data.names.get(r.driver_id ?? '') ?? '—'}</td>
                <td className="small">{r.pickup_address} → {r.dropoff_address}</td>
                <td>{Number(r.est_distance_km).toFixed(1)}</td>
                <td>{money(r.final_fare ?? r.est_fare)}</td>
                <td>{r.status !== 'completed' ? '—' : a.isOwner ? money2(Number(r.platform_fee ?? 0) - Number(r.partner_share ?? 0)) : money2(r.partner_share)}</td>
                <td><span className={`pill ${STATUS_PILL[r.status] ?? ''}`}>{r.status.replace('_', ' ')}</span>
                  {r.status === 'cancelled' && <div className="tiny muted" style={{ marginTop: 4, maxWidth: 200 }}>by {r.cancelled_by ?? '?'}{r.cancel_reason ? `: ${r.cancel_reason}` : ''}</div>}</td>
                <td>{ACTIVE.includes(r.status) && <button className="btn sm ghost" onClick={() => cancel(r.id)}>Cancel</button>}</td>
              </tr>
            )) : <tr><td colSpan={showArea ? 10 : 9} className="muted">No rides.</td></tr>}
          </tbody></table>
        </div>
      )}
    </>
  );
}
