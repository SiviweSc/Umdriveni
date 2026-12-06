'use client';
import { useState } from 'react';
import { useAdmin } from '@/lib/admin-context';
import { errorText, supabase } from '@/lib/supabase';
import { must, useData } from '@/lib/use-data';
import { when } from '@/lib/money';
import type { Profile } from '@/lib/database.types';
import { useToast } from '@/components/Toast';
import { ErrorNote, Loading } from '@/components/ui';

export default function RidersPage() {
  const a = useAdmin();
  const toast = useToast();
  const [q, setQ] = useState('');
  const { data, error, loading, reload } = useData(async () => {
    const sb = supabase();
    const [riders, rides] = await Promise.all([
      sb.from('profiles').select('*').in('role', ['rider', 'admin']).order('created_at', { ascending: false }).returns<Profile[]>(),
      sb.from('rides').select('rider_id,status').eq('status', 'completed').returns<{ rider_id: string; status: string }[]>(),
    ]);
    const trips = new Map<string, number>();
    for (const r of must(rides)) trips.set(r.rider_id, (trips.get(r.rider_id) ?? 0) + 1);
    return { riders: must(riders), trips };
  }, []);
  async function suspend(p: Profile) {
    if (p.is_active && !confirm(`Suspend ${p.full_name}? They won't be able to book rides.`)) return;
    const { error: e } = await supabase().from('profiles').update({ is_active: !p.is_active }).eq('id', p.id);
    e ? toast(errorText(e), true) : reload();
  }
  if (!a.isOwner) return <p className="muted">Only the Umdriveni office can see riders.</p>;
  const list = (data?.riders ?? []).filter((r) => [r.full_name, r.phone, r.email].join(' ').toLowerCase().includes(q.toLowerCase()));
  return (
    <>
      <h2>Riders <span className="pill">{data?.riders.length ?? '…'}</span></h2>
      <input className="input" placeholder="Search name, phone or email" style={{ maxWidth: 360, marginBottom: 14 }} value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search riders" />
      <ErrorNote text={error} />
      {loading && !data ? <Loading /> : (
        <div className="panel tablewrap"><table><thead><tr><th>Name</th><th>Phone</th><th>Email</th><th>Joined</th><th>Trips</th><th>Status</th><th /></tr></thead><tbody>
          {list.length ? list.slice(0, 500).map((r) => (
            <tr key={r.id}>
              <td><b>{r.full_name}</b>{r.role === 'admin' && <> <span className="pill sun">admin</span></>}</td><td>{r.phone}</td><td>{r.email}</td><td>{when(r.created_at)}</td><td>{data?.trips.get(r.id) ?? 0}</td>
              <td>{r.is_active ? <span className="pill green">Active</span> : <span className="pill red">Suspended</span>}</td>
              <td>{r.id !== a.profile?.id && <button className="btn sm ghost" onClick={() => suspend(r)}>{r.is_active ? 'Suspend' : 'Reactivate'}</button>}</td>
            </tr>
          )) : <tr><td colSpan={7} className="muted">No riders.</td></tr>}
        </tbody></table></div>
      )}
    </>
  );
}
