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
import { APP_ORDER, APP_STATUS } from '@/lib/applications';
import { UpdateApplicant } from './UpdateApplicant';

const FILES: Record<string, string> = { cv: 'CV', id_copy: 'ID copy', licence: 'Licence', police_clearance: 'Police clearance', prdp: 'PrDP', photo: 'Photo' };
type Filter = 'all' | DriverApplication['status'];

export default function ApplicationsPage() {
  const a = useAdmin();
  const toast = useToast();
  const router = useRouter();
  const [filter, setFilter] = useState<Filter>('new');
  const [updating, setUpdating] = useState<DriverApplication | null>(null);

  const { data, error, loading, reload } = useData(async () => {
    let q = supabase().from('driver_applications').select('*').order('created_at', { ascending: false }).limit(200);
    if (filter !== 'all') q = q.eq('status', filter);
    return must(await q.returns<DriverApplication[]>());
  }, [filter]);

  if (!a.isOwner) return <p className="muted">Only the Umdriveni office can see driver applications.</p>;
  return (
    <>
      <h2>Driver applications</h2>
      <p className="muted small" style={{ margin: '-10px 0 14px' }}>From the Apply to drive page: <a className="link" href="/apply" target="_blank" rel="noopener">umdriveni.app/apply</a>. Documents open for 5 minutes when you click them.</p>
      <div className="seg">{(['all', ...APP_ORDER] as Filter[]).map((k) => <button key={k} className={filter === k ? 'on' : ''} onClick={() => setFilter(k)}>{k === 'all' ? 'All' : APP_STATUS[k].label}</button>)}</div>
      <ErrorNote text={error} />
      <div style={{ marginTop: 14 }}>
        {loading && !data ? <Loading /> : data?.length ? data.map((x) => {
          return (
            <div key={x.id} className="panel app-card">
              <div className="row between" style={{ alignItems: 'flex-start', gap: 12 }}>
                <div><b style={{ fontSize: 17 }}>{x.full_name}</b> <span className={`pill ${APP_STATUS[x.status].tone}`}>{APP_STATUS[x.status].label}</span>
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
              {x.status === 'interview' && x.interview_at && <p className="small" style={{ margin: '10px 0 0' }}><b>Interview:</b> {new Date(x.interview_at).toLocaleString('en-ZA', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}{x.interview_place ? ` · ${x.interview_place}` : ''}</p>}
              {x.status === 'documents' && !!x.docs_needed?.length && <p className="small" style={{ margin: '10px 0 0' }}><b>Waiting for:</b> {x.docs_needed.join(', ')}</p>}
              {x.admin_notes && <p className="small" style={{ margin: '6px 0 0' }}><span className="muted">Notes:</span> {x.admin_notes}</p>}
              {!!x.updates?.length && (
                <details className="app-history"><summary className="small">Updates sent ({x.updates.length}) · last {when(x.updates[x.updates.length - 1]!.at)}</summary>
                  {[...x.updates].reverse().map((u, i) => <div key={i} className="small"><span className={`pill ${APP_STATUS[u.status as DriverApplication['status']]?.tone ?? ''}`}>{APP_STATUS[u.status as DriverApplication['status']]?.label ?? u.status}</span> {when(u.at)}{u.message ? ' · WhatsApp sent' : ' · no message'}</div>)}
                </details>
              )}
              <div className="row" style={{ gap: 8, marginTop: 12, flexWrap: 'wrap' }}>
                <button className="btn sm" onClick={() => setUpdating(x)}><Icon name="chat" size={16} /> Update applicant</button>
                {x.status === 'approved' && <button className="btn sm sun" onClick={() => router.push(`/admin/drivers?name=${encodeURIComponent(x.full_name)}&email=${encodeURIComponent(x.email)}&phone=${encodeURIComponent(x.phone)}`)}>Create driver login</button>}
              </div>
            </div>
          );
        }) : <p className="muted">No applications here yet.</p>}
      </div>
      {updating && <UpdateApplicant app={updating} onClose={() => setUpdating(null)} onDone={() => { setUpdating(null); reload(); toast('Saved'); }} />}
    </>
  );
}
