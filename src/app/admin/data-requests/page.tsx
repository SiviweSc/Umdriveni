'use client';
import Link from 'next/link';
import { useState } from 'react';
import { useAdmin } from '@/lib/admin-context';
import { errorText, supabase } from '@/lib/supabase';
import { must, useData } from '@/lib/use-data';
import { when } from '@/lib/money';
import { waLink } from '@/lib/util';
import { useToast } from '@/components/Toast';
import { ErrorNote, Loading } from '@/components/ui';

interface DataRequest { id: string; created_at: string; full_name: string; contact: string; account_type: string; items: string[]; details: string | null; status: 'open' | 'done' | 'declined'; handled_at: string | null; note: string | null }
interface Match { id: string; full_name: string; phone: string | null; role: string }

const ITEM: Record<string, string> = {
  trusted_contacts: 'Trusted contacts', chat_messages: 'Chat messages they sent', face_photo: 'Face photo',
  booked_for: 'Names/numbers of people they booked for', location: 'Last saved location', push: 'Push registrations',
  bank_details: 'Bank details & bank letter', pop: 'Proofs of payment', gender: 'Gender', car_photo: 'Car photo',
  application: 'Driver application & documents', other: 'Something else (see note)',
};

/** Requests from umdriveni.app/delete-data: people keeping their account but asking for some data to be deleted (POPIA). */
export default function DataRequestsPage() {
  const a = useAdmin();
  const toast = useToast();
  const [tab, setTab] = useState<'open' | 'all'>('open');
  const [notes, setNotes] = useState<Record<string, string>>({});
  const { data, error, loading, reload } = useData(async () => {
    const sb = supabase();
    let q = sb.from('data_requests').select('*').order('created_at', { ascending: false }).limit(200);
    if (tab === 'open') q = q.eq('status', 'open');
    const list = must(await q.returns<DataRequest[]>());
    // find the account each request probably belongs to (by email or cellphone)
    const matches = new Map<string, Match | null>();
    for (const r of list.filter((x) => x.status === 'open')) {
      const c = r.contact.trim();
      const digits = c.replace(/\D/g, '');
      let m: Match | null = null;
      if (c.includes('@')) {
        const { data: id } = await sb.rpc('admin_find_user_by_email', { p_email: c }).maybeSingle<{ id: string }>();
        if (id?.id) m = (await sb.from('profiles').select('id,full_name,phone,role').eq('id', id.id).maybeSingle<Match>()).data;
      } else if (digits.length >= 9) {
        m = (await sb.from('profiles').select('id,full_name,phone,role').ilike('phone', `%${digits.slice(-9)}%`).limit(1).maybeSingle<Match>()).data;
      }
      matches.set(r.id, m);
    }
    return { list, matches };
  }, [tab]);

  const close = async (r: DataRequest, status: 'done' | 'declined') => {
    const note = (notes[r.id] ?? '').trim();
    if (status === 'declined' && !note) return toast('Write why it was declined (the person must be told)', true);
    const { error } = await supabase().from('data_requests').update({ status, note: note || null, handled_at: new Date().toISOString(), handled_by: a.profile?.id ?? null }).eq('id', r.id);
    if (error) return toast(errorText(error), true);
    toast(status === 'done' ? 'Marked done' : 'Marked declined'); reload();
  };

  const reply = (r: DataRequest) => `Hi ${r.full_name.split(' ')[0]}, this is Umdriveni. We received your request to delete some of your data (${r.items.map((i) => ITEM[i] ?? i).join(', ')}). Please reply YES from the number or email on your account to confirm it's you, and we'll delete it within 7 days.`;

  if (!a.isOwner) return <div className="panel"><p className="muted">Only the Umdriveni owner can see data deletion requests.</p></div>;
  return (
    <>
      <h2>Data deletion requests</h2>
      <p className="muted small" style={{ margin: '-10px 0 14px' }}>From <a className="link" href="/delete-data" target="_blank">umdriveni.app/delete-data</a>. 1) Confirm it&apos;s the account holder (WhatsApp or email the number/email on the account). 2) Delete the items: most are on the person&apos;s driver or rider page. 3) Mark done within 7 days. If something must be kept (e.g. a working driver&apos;s licence, trip records), decline that part and say why.</p>
      <div className="seg"><button className={tab === 'open' ? 'on' : ''} onClick={() => setTab('open')}>Open{tab === 'open' && data ? ` (${data.list.length})` : ''}</button><button className={tab === 'all' ? 'on' : ''} onClick={() => setTab('all')}>All</button></div>
      <ErrorNote text={error} />
      {loading && !data ? <Loading /> : data && (data.list.length ? (
        <div className="stack">
          {data.list.map((r) => {
            const m = data.matches.get(r.id);
            const late = r.status === 'open' && Date.now() - +new Date(r.created_at) > 5 * 86400000;
            return (
              <div key={r.id} className="panel stack" style={{ gap: 8 }}>
                <div className="row between" style={{ flexWrap: 'wrap', gap: 8 }}>
                  <b>{r.full_name} · <span className="muted">{r.account_type}</span></b>
                  <span className={`small${late ? '' : ' muted'}`} style={late ? { color: '#B3261E', fontWeight: 800 } : undefined}>{when(r.created_at)}{late ? ' · due soon' : ''}</span>
                </div>
                <div className="small">Contact: <b>{r.contact}</b>{r.status === 'open' && (m
                  ? <> · Account: <Link className="link" href={m.role === 'driver' ? `/admin/drivers/${m.id}` : `/admin/riders/${m.id}`}>{m.full_name} ({m.role})</Link></>
                  : <span className="muted"> · no matching account found</span>)}</div>
                <ul style={{ margin: '0 0 0 18px', padding: 0 }}>{r.items.map((i) => <li key={i} className="small">{ITEM[i] ?? i}</li>)}</ul>
                {r.details && <p className="small" style={{ margin: 0, whiteSpace: 'pre-wrap' }}><b>Their note:</b> {r.details}</p>}
                {r.status === 'open' ? (
                  <>
                    <div className="row" style={{ gap: 8, flexWrap: 'wrap' }}>
                      {!r.contact.includes('@') && <a className="btn sm wa" target="_blank" rel="noopener" href={waLink(m?.phone ?? r.contact, reply(r))}>WhatsApp to confirm</a>}
                      {r.contact.includes('@') && <a className="btn sm ghost" href={`mailto:${r.contact}?subject=${encodeURIComponent('Your Umdriveni data request')}&body=${encodeURIComponent(reply(r))}`}>Email to confirm</a>}
                    </div>
                    <textarea className="input" placeholder="What you deleted, or why something was kept" value={notes[r.id] ?? ''} onChange={(e) => setNotes({ ...notes, [r.id]: e.target.value })} maxLength={1000} />
                    <div className="row" style={{ gap: 8 }}><button className="btn sm" onClick={() => close(r, 'done')}>Mark done</button><button className="btn sm ghost" onClick={() => close(r, 'declined')}>Decline</button></div>
                  </>
                ) : <p className="small muted" style={{ margin: 0 }}>{r.status === 'done' ? 'Done' : 'Declined'} {when(r.handled_at)}{r.note ? ` · ${r.note}` : ''}</p>}
              </div>
            );
          })}
        </div>
      ) : <div className="panel"><p className="muted">{tab === 'open' ? 'No open requests.' : 'No requests yet.'}</p></div>)}
    </>
  );
}
