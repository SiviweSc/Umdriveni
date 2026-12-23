'use client';
import { useState } from 'react';
import Link from 'next/link';
import { useAdmin } from '@/lib/admin-context';
import { errorText, supabase } from '@/lib/supabase';
import { must, useData } from '@/lib/use-data';
import { when } from '@/lib/money';
import { zaMsisdn } from '@/lib/util';
import type { Profile } from '@/lib/database.types';
import { useToast } from '@/components/Toast';
import { ErrorNote, Loading } from '@/components/ui';

export default function RidersPage() {
  const a = useAdmin();
  const toast = useToast();
  const [q, setQ] = useState('');
  const [show, setShow] = useState<'' | 'verified' | 'id' | 'id_pending' | 'not'>('');
  const { data, error, loading, reload } = useData(async () => {
    const sb = supabase();
    const [riders, rides] = await Promise.all([
      sb.from('profiles').select('*').in('role', ['rider', 'admin']).order('created_at', { ascending: false }).returns<Profile[]>(),
      sb.from('rides').select('rider_id,status,driver_rating,rider_flag,feedback_status').in('status', ['completed', 'cancelled']).limit(20000)
        .returns<{ rider_id: string; status: string; driver_rating: number | null; rider_flag: string | null; feedback_status: string | null }[]>(),
    ]);
    const trips = new Map<string, number>();
    const stars = new Map<string, { n: number; sum: number; flags: number; open: number }>();
    for (const r of must(rides)) {
      if (r.status === 'completed') trips.set(r.rider_id, (trips.get(r.rider_id) ?? 0) + 1);
      const x = stars.get(r.rider_id) ?? { n: 0, sum: 0, flags: 0, open: 0 };
      if (r.driver_rating) { x.n++; x.sum += r.driver_rating; }
      if (r.rider_flag) x.flags++;
      if (r.feedback_status === 'open') x.open++;
      stars.set(r.rider_id, x);
    }
    return { riders: must(riders), trips, stars };
  }, []);
  async function suspend(p: Profile) {
    if (p.is_active && !confirm(`Suspend ${p.full_name}? They won't be able to book rides.`)) return;
    const { error: e } = await supabase().from('profiles').update({ is_active: !p.is_active }).eq('id', p.id);
    e ? toast(errorText(e), true) : reload();
  }
  if (!a.isOwner) return <p className="muted">Only the Umdriveni office can see riders.</p>;
  // same rule as the rider's Verified badge: cellphone number confirmed by SMS + safety selfie taken
  const phoneOk = (r: Profile) => !!r.phone_verified && r.phone_verified === zaMsisdn(r.phone);
  const verified = (r: Profile) => phoneOk(r) && !!r.face_path;
  const all = data?.riders ?? [];
  const match: Record<typeof show, (r: Profile) => boolean> = {
    '': () => true, verified, id: (r) => r.id_status === 'verified', id_pending: (r) => r.id_status === 'pending', not: (r) => !verified(r),
  };
  const n = (k: typeof show) => all.filter(match[k]).length;
  const list = all.filter(match[show]).filter((r) => [r.full_name, r.phone, r.email].join(' ').toLowerCase().includes(q.toLowerCase()));
  return (
    <>
      <h2>Riders <span className="pill">{data?.riders.length ?? '…'}</span></h2>
      <div className="row" style={{ gap: 10, flexWrap: 'wrap', marginBottom: 14 }}>
        <input className="input" placeholder="Search name, phone or email" style={{ maxWidth: 360, margin: 0 }} value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search riders" />
        <select className="input" style={{ maxWidth: 280, margin: 0 }} value={show} onChange={(e) => setShow(e.target.value as typeof show)} aria-label="Show riders">
          <option value="">All riders ({n('')})</option>
          <option value="verified">Verified: number + selfie ({n('verified')})</option>
          <option value="id">ID checked ({n('id')})</option>
          <option value="id_pending">ID waiting for review ({n('id_pending')})</option>
          <option value="not">Not verified yet ({n('not')})</option>
        </select>
        {show && <span className="small muted">{list.length} shown</span>}
      </div>
      <ErrorNote text={error} />
      {loading && !data ? <Loading /> : (
        <div className="panel tablewrap"><table><thead><tr><th>Name</th><th>Phone</th><th>Email</th><th>Joined</th><th>Verified</th><th>Trips</th><th>Drivers&apos; rating</th><th>Status</th><th /></tr></thead><tbody>
          {list.length ? list.slice(0, 500).map((r) => (
            <tr key={r.id}>
              <td><Link className="link" href={`/admin/riders/${r.id}`}><b>{r.full_name}</b></Link>{r.role === 'admin' && <> <span className="pill sun">admin</span></>}{r.is_test && <> <span className="pill test">TEST</span></>}</td><td>{r.phone}</td><td>{r.email}</td><td>{when(r.created_at)}</td>
              <td>{verified(r) ? <span className="pill green">✓ Verified</span> : <span className="tiny muted">{[!phoneOk(r) && 'no SMS check', !r.face_path && 'no selfie'].filter(Boolean).join(' · ')}</span>}
                {r.id_status === 'verified' && <> <span className="pill">ID checked</span></>}{r.id_status === 'pending' && <> <span className="pill amber">ID to review</span></>}</td>
              <td>{data?.trips.get(r.id) ?? 0}</td>
              <td>{(() => { const st = data?.stars.get(r.id); return st?.n || st?.flags ? <>{st.n ? <b>{(st.sum / st.n).toFixed(1)}★</b> : null} {st.flags > 0 && <span className="pill amber">{st.flags} flag{st.flags > 1 ? 's' : ''}</span>}{st.open > 0 && <span className="pill red" style={{ marginLeft: 4 }}>{st.open} to check</span>}</> : <span className="muted small">—</span>; })()}</td>
              <td>{r.is_active ? <span className="pill green">Active</span> : <span className="pill red">Suspended</span>}</td>
              <td>{r.id !== a.profile?.id && <button className="btn sm ghost" onClick={() => suspend(r)}>{r.is_active ? 'Suspend' : 'Reactivate'}</button>}</td>
            </tr>
          )) : <tr><td colSpan={9} className="muted">No riders.</td></tr>}
        </tbody></table></div>
      )}
    </>
  );
}
