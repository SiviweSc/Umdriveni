'use client';
import { Icon } from '@/components/Icon';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { useAdmin } from '@/lib/admin-context';
import { errorText, supabase } from '@/lib/supabase';
import { must, useData } from '@/lib/use-data';
import { openPrivateFile } from '@/lib/api';
import { when } from '@/lib/money';
import { ageFrom } from '@/lib/util';
import type { DriverApplication } from '@/lib/database.types';
import { useToast } from '@/components/Toast';
import { ErrorNote, Loading } from '@/components/ui';

const STATUS: Record<DriverApplication['status'], [string, string]> = { new: ['New', 'blue'], interview: ['Interview', 'amber'], approved: ['Approved', 'green'], rejected: ['Not successful', 'red'] };
const FILES: Record<string, string> = { cv: 'CV', id_copy: 'ID copy', licence: 'Licence', police_clearance: 'Police clearance', prdp: 'PrDP', photo: 'Photo' };
type Filter = 'all' | DriverApplication['status'];

export default function ApplicationsPage() {
  const a = useAdmin();
  const toast = useToast();
  const router = useRouter();
  const [filter, setFilter] = useState<Filter>('new');
  const [edits, setEdits] = useState<Record<string, { status: DriverApplication['status']; notes: string }>>({});

  const { data, error, loading, reload } = useData(async () => {
    let q = supabase().from('driver_applications').select('*').order('created_at', { ascending: false }).limit(200);
    if (filter !== 'all') q = q.eq('status', filter);
    return must(await q.returns<DriverApplication[]>());
  }, [filter]);

  async function save(app: DriverApplication) {
    const e = edits[app.id] ?? { status: app.status, notes: app.admin_notes ?? '' };
    const { error: err } = await supabase().from('driver_applications').update({ status: e.status, admin_notes: e.notes.trim() || null }).eq('id', app.id);
    if (err) return toast(errorText(err), true);
    toast('Saved'); reload();
  }

  if (!a.isOwner) return <p className="muted">Only the Umdriveni office can see driver applications.</p>;
  return (
    <>
      <h2>Driver applications</h2>
      <p className="muted small" style={{ margin: '-10px 0 14px' }}>From the Apply to drive page: <a className="link" href="/apply" target="_blank" rel="noopener">umdriveni.app/apply</a>. Documents open for 5 minutes when you click them.</p>
      <div className="seg">{(['all', 'new', 'interview', 'approved', 'rejected'] as Filter[]).map((k) => <button key={k} className={filter === k ? 'on' : ''} onClick={() => setFilter(k)}>{k === 'all' ? 'All' : STATUS[k][0]}</button>)}</div>
      <ErrorNote text={error} />
      <div style={{ marginTop: 14 }}>
        {loading && !data ? <Loading /> : data?.length ? data.map((x) => {
          const e = edits[x.id] ?? { status: x.status, notes: x.admin_notes ?? '' };
          const set = (p: Partial<typeof e>) => setEdits({ ...edits, [x.id]: { ...e, ...p } });
          return (
            <div key={x.id} className="panel app-card">
              <div className="row between" style={{ alignItems: 'flex-start', gap: 12 }}>
                <div><b style={{ fontSize: 17 }}>{x.full_name}</b> <span className={`pill ${STATUS[x.status][1]}`}>{STATUS[x.status][0]}</span>
                  <div className="small muted">{x.area} · applied {when(x.created_at)} · age {x.date_of_birth ? ageFrom(x.date_of_birth) : '—'}</div></div>
                <div className="row" style={{ gap: 8 }}><a className="btn sm ghost" href={`tel:${x.phone}`}>{x.phone}</a><a className="btn sm ghost" href={`mailto:${x.email}`}>Email</a></div>
              </div>
              <div className="grid3 small" style={{ marginTop: 10 }}>
                <div><span className="muted">ID</span><br />{x.id_number || '—'}</div>
                <div><span className="muted">Licence</span><br />Code {x.licence_code || '—'} · expires {x.licence_expiry || '—'}</div>
                <div><span className="muted">PrDP</span><br />{x.has_prdp ? `Yes · expires ${x.prdp_expiry || '—'}` : 'No'}</div>
                <div><span className="muted">Driving</span><br />{x.years_driving ?? '—'} years · {x.availability}</div>
                <div><span className="muted">Own car</span><br />{x.has_car ? x.car_details || 'Yes' : 'No'}</div>
                <div><span className="muted">Languages</span><br />{x.languages || '—'}</div>
                <div><span className="muted">Criminal record</span><br />{x.criminal_record ? <><b style={{ color: '#B3261E' }}>Yes</b>: {x.criminal_details}</> : 'No'}</div>
                <div><span className="muted">Emergency contact</span><br />{x.emergency_name || '—'} · {x.emergency_phone}</div>
                <div><span className="muted">Reference</span><br />{x.reference_name || '—'} · {x.reference_phone}</div>
              </div>
              {x.experience && <p className="small" style={{ margin: '10px 0 0' }}><span className="muted">Experience:</span> {x.experience}</p>}
              <p className="small" style={{ margin: '6px 0 0' }}><span className="muted">Address:</span> {x.address || '—'}</p>
              <div className="chips" style={{ marginTop: 10 }}>
                {Object.entries(FILES).filter(([k]) => x.files?.[k]).map(([k, l]) => <button key={k} onClick={() => openPrivateFile('driver-applications', x.files[k]!).catch((er) => toast(errorText(er), true))}><Icon name="doc" size={15} /> {l}</button>)}
              </div>
              <div className="row" style={{ gap: 8, marginTop: 12, flexWrap: 'wrap' }}>
                <select className="input" style={{ maxWidth: 220 }} value={e.status} onChange={(ev) => set({ status: ev.target.value as DriverApplication['status'] })} aria-label="Status">{Object.entries(STATUS).map(([k, [l]]) => <option key={k} value={k}>{l}</option>)}</select>
                <input className="input grow" placeholder="Notes (interview date, outcome…)" value={e.notes} onChange={(ev) => set({ notes: ev.target.value })} aria-label="Notes" />
                <button className="btn sm" onClick={() => save(x)}>Save</button>
                {x.status === 'approved' && <button className="btn sm sun" onClick={() => router.push(`/admin/drivers?name=${encodeURIComponent(x.full_name)}&email=${encodeURIComponent(x.email)}&phone=${encodeURIComponent(x.phone)}`)}>Create driver login</button>}
              </div>
            </div>
          );
        }) : <p className="muted">No applications here yet.</p>}
      </div>
    </>
  );
}
