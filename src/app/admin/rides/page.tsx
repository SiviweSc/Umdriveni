'use client';
import { Icon } from '@/components/Icon';
import { useState } from 'react';
import Link from 'next/link';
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
  const [showTest, setShowTest] = useState(false);
  const [chatFor, setChatFor] = useState<string | null>(null);

  const { data, error, loading, reload } = useData(async () => {
    const sb = supabase();
    let q = sb.from('rides').select('*').order('requested_at', { ascending: false }).limit(300);
    if (a.region) q = q.eq('region', a.region);
    if (filter !== 'all') q = q.eq('status', filter);
    if (!showTest) q = q.eq('is_test', false);
    const [rides, people] = await Promise.all([q.returns<Ride[]>(), sb.from('profiles').select('id,full_name').returns<Pick<Profile, 'id' | 'full_name'>[]>()]);
    return { rides: must(rides), names: new Map(must(people).map((p) => [p.id, p.full_name])) };
  }, [a.region, filter, showTest]);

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
        <label className="small" style={{ display: 'flex', gap: 6, alignItems: 'center', fontWeight: 700 }}><input type="checkbox" checked={showTest} onChange={(e) => setShowTest(e.target.checked)} /> Show QA test trips</label>
      </div>
      <ErrorNote text={error} />
      {note && <div className="notice ok" style={{ marginBottom: 12 }} role="status">{note}</div>}
      {loading || !data ? <Loading /> : (
        <div className="panel tablewrap">
          <table><thead><tr><th>When</th>{showArea && <th>Area</th>}<th>Rider</th><th>Driver</th><th>Route</th><th>Km</th><th>Fare</th><th>{a.isOwner ? 'Your share' : 'Your share (partner)'}</th><th>Rating</th><th>Status</th><th /></tr></thead><tbody>
            {rows.length ? rows.map((r) => (
              <tr key={r.id}>
                <td>{when(r.requested_at)}</td>
                {showArea && <td><span className="pill">{a.regionName(r.region)}</span></td>}
                <td>{r.rider_id ? (a.isOwner ? <Link className="link" href={`/admin/riders/${r.rider_id}`}>{data.names.get(r.rider_id) ?? 'Rider'}</Link> : data.names.get(r.rider_id) ?? '') : <i className="muted">deleted account</i>}
                  {r.is_test && <span className="pill test" style={{ marginLeft: 6 }}>TEST</span>}</td>
                <td>{r.driver_id ? <Link className="link" href={`/admin/drivers/${r.driver_id}`}>{data.names.get(r.driver_id) ?? 'Driver'}</Link> : '—'}</td>
                <td className="small">{r.pickup_address} → {r.dropoff_address}{(r.stops?.length ?? 0) > 0 && <span className="tiny muted"> (via {r.stops!.map((x) => x.address).join(', ')})</span>}</td>
                <td>{Number(r.est_distance_km).toFixed(1)}</td>
                <td>{money(r.final_fare ?? r.est_fare)}{Number(r.discount_amount) > 0 && <div className="tiny muted">rider paid {money(Number(r.final_fare ?? r.est_fare) - Number(r.discount_amount))} · {r.discount_kind === 'promo' ? r.discount_code : 'invite'} −{money(r.discount_amount)}</div>}</td>
                <td>{r.status !== 'completed' ? '—' : a.isOwner ? money2(Number(r.platform_fee ?? 0) - Number(r.partner_share ?? 0) - Number(r.discount_amount ?? 0)) : money2(r.partner_share)}</td>
                <td className="small">{r.rider_rating ? <span title="Rider's rating of the driver">{'★'.repeat(r.rider_rating)}</span> : '—'}{r.feedback_status === 'open' && <div><span className="pill red">Needs attention</span></div>}</td>
                <td><span className={`pill ${STATUS_PILL[r.status] ?? ''}`}>{r.status.replace('_', ' ')}</span>
                  {r.status === 'cancelled' && <div className="tiny muted" style={{ marginTop: 4, maxWidth: 200 }}>by {r.cancelled_by ?? '?'}{r.cancel_reason ? `: ${r.cancel_reason}` : ''}</div>}
                  {r.scheduled_for && <div className="tiny" style={{ marginTop: 4, fontWeight: 700 }}>Pickup {new Date(r.scheduled_for).toLocaleString('en-ZA', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'Africa/Johannesburg' })}</div>}
                  <div className="tiny muted" style={{ marginTop: 2 }}>{r.payment_method}{Number(r.passengers) > 1 ? ` · ${r.passengers} people` : ''}{r.for_name ? ` · for ${r.for_name}` : ''}</div></td>
                <td><div className="row" style={{ gap: 6 }}>{r.driver_id && <button className="btn sm ghost" title="Messages between rider and driver" onClick={() => setChatFor(r.id)}><Icon name="chat" size={16} /></button>}
                  {ACTIVE.includes(r.status) && <button className="btn sm ghost" onClick={() => cancel(r.id)}>Cancel</button>}</div></td>
              </tr>
            )) : <tr><td colSpan={showArea ? 11 : 10} className="muted">No rides.</td></tr>}
          </tbody></table>
        </div>
      )}
      {chatFor && data && <ChatLog rideId={chatFor} names={data.names} onClose={() => setChatFor(null)} />}
    </>
  );
}

/** The office reading a trip's chat (for complaints and safety). */
function ChatLog({ rideId, names, onClose }: { rideId: string; names: Map<string, string>; onClose: () => void }) {
  const { data } = useData(async () => {
    const { data: m } = await supabase().from('messages').select('*').eq('ride_id', rideId).order('created_at');
    return (m ?? []) as { id: string; sender_id: string | null; body: string; created_at: string; read_at: string | null }[];
  }, [rideId]);
  return (
    <div className="overlay" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="menu">
        <div className="row between"><h3 style={{ fontSize: 19 }}>Trip messages</h3><button className="circle green" style={{ width: 38, height: 38 }} aria-label="Close" onClick={onClose}>✕</button></div>
        <div className="chat-list">
          {!data ? <p className="muted small">Loading…</p> : data.length ? data.map((m) => (
            <div key={m.id} className="bubble"><b className="tiny">{names.get(m.sender_id ?? '') ?? 'Someone'}</b><br />{m.body}<span>{when(m.created_at)}{m.read_at ? ' · read' : ''}</span></div>
          )) : <p className="muted small">No messages on this trip.</p>}
        </div>
      </div>
    </div>
  );
}
