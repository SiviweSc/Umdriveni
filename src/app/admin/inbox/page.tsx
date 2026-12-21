'use client';
import { useState, type FormEvent } from 'react';
import { errorText, supabase } from '@/lib/supabase';
import { must, useData } from '@/lib/use-data';
import { when } from '@/lib/money';
import { useToast } from '@/components/Toast';
import { ErrorNote, Loading } from '@/components/ui';

type Msg = { id: string; title: string; body: string; image_url: string | null; link_url: string | null; link_label: string | null; audience: 'all' | 'region' | 'user'; region: string | null; user_id: string | null; created_at: string; removed_at: string | null };
type Stat = { id: string; reach: number; reads: number };
const TOWN: Record<string, string> = { sterkspruit: 'Sterkspruit', aliwal: 'Aliwal North' };

/** Send messages to riders' Inbox in the app: specials, news, service updates. */
export default function InboxAdmin() {
  const toast = useToast();
  const [f, setF] = useState({ title: '', body: '', image_url: '', link_url: '', link_label: '', audience: 'all' as Msg['audience'], region: 'sterkspruit', email: '', days: '14' });
  const [busy, setBusy] = useState(false);
  const { data, error, loading, reload } = useData(async () => {
    const sb = supabase();
    const list = must(await sb.from('inbox_messages').select('*').is('removed_at', null).order('created_at', { ascending: false }).limit(60)) as Msg[];
    const stats = (must(await sb.rpc('inbox_stats')) as Stat[]) ?? [];
    return { list, stats: new Map(stats.map((x) => [x.id, x])) };
  }, []);

  async function send(e: FormEvent) {
    e.preventDefault();
    if (f.title.trim().length < 2 || f.body.trim().length < 2) return toast('Add a title and a message', true);
    if (f.link_url && !/^(https:\/\/|\/)/.test(f.link_url.trim())) return toast('The link must start with https:// (or / for a page in the app)', true);
    setBusy(true);
    const sb = supabase();
    let user_id: string | null = null;
    if (f.audience === 'user') {
      const { data: u } = await sb.rpc('admin_find_user_by_email', { p_email: f.email.trim().toLowerCase() }).maybeSingle<{ id: string }>();
      if (!u?.id) { setBusy(false); return toast('No rider with that email', true); }
      user_id = u.id;
    }
    const reach = f.audience === 'all' ? 'all riders' : f.audience === 'region' ? `riders in ${TOWN[f.region]}` : f.email;
    if (!confirm(`Send "${f.title.trim()}" to ${reach}?`)) { setBusy(false); return; }
    const days = Number(f.days) || 0;
    const { error: err } = await sb.from('inbox_messages').insert({
      title: f.title.trim(), body: f.body.trim(), image_url: f.image_url.trim() || null, link_url: f.link_url.trim() || null, link_label: f.link_label.trim() || null,
      audience: f.audience, region: f.audience === 'region' ? f.region : null, user_id,
      expires_at: days > 0 ? new Date(Date.now() + days * 864e5).toISOString() : null,
    });
    setBusy(false);
    if (err) return toast(errorText(err), true);
    toast('Sent to the Inbox'); setF({ ...f, title: '', body: '', image_url: '', link_url: '', link_label: '', email: '' }); reload();
  }
  async function remove(m: Msg) {
    if (!confirm(`Remove "${m.title}" from riders' Inbox?`)) return;
    const { error: err } = await supabase().from('inbox_messages').update({ removed_at: new Date().toISOString() }).eq('id', m.id);
    if (err) return toast(errorText(err), true);
    toast('Removed'); reload();
  }

  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF({ ...f, [k]: e.target.value });
  return (
    <>
      <h2>Rider inbox</h2>
      <p className="muted small" style={{ margin: '-10px 0 14px' }}>Messages show in the rider app under Menu → Inbox, with a red dot until they&apos;re read. Use it for specials, events, new places and service news.</p>
      <div className="grid2">
        <form className="panel" onSubmit={send}>
          <h3>New message</h3>
          <div className="field"><label htmlFor="it">Title</label><input id="it" className="input" maxLength={120} value={f.title} onChange={set('title')} placeholder="e.g. 20% off rides this weekend" /></div>
          <div className="field"><label htmlFor="ib">Message</label><textarea id="ib" className="input" rows={5} maxLength={2000} value={f.body} onChange={set('body')} placeholder="What riders need to know" /></div>
          <div className="field"><label htmlFor="ii">Picture link <span className="muted">(optional)</span></label><input id="ii" className="input" value={f.image_url} onChange={set('image_url')} placeholder="https://…/poster.jpg" /></div>
          <div className="row" style={{ gap: 10 }}>
            <div className="field grow"><label htmlFor="il">Button link <span className="muted">(optional)</span></label><input id="il" className="input" value={f.link_url} onChange={set('link_url')} placeholder="https://… or /ride" /></div>
            <div className="field grow"><label htmlFor="ilb">Button text</label><input id="ilb" className="input" value={f.link_label} onChange={set('link_label')} placeholder="Book now" /></div>
          </div>
          <div className="field"><label>Send to</label>
            <div className="seg" style={{ margin: 0 }}>{([['all', 'All riders'], ['region', 'One town'], ['user', 'One rider']] as const).map(([k, l]) => <button type="button" key={k} className={f.audience === k ? 'on' : ''} onClick={() => setF({ ...f, audience: k })}>{l}</button>)}</div></div>
          {f.audience === 'region' && <div className="field"><select className="input" value={f.region} onChange={set('region')}>{Object.entries(TOWN).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></div>}
          {f.audience === 'user' && <div className="field"><input className="input" type="email" value={f.email} onChange={set('email')} placeholder="The rider's email" /></div>}
          <div className="field"><label htmlFor="id">Show for</label>
            <select id="id" className="input" value={f.days} onChange={set('days')}><option value="3">3 days</option><option value="7">1 week</option><option value="14">2 weeks</option><option value="30">1 month</option><option value="0">Until I remove it</option></select></div>
          <button className="btn block" disabled={busy}>{busy ? 'Sending…' : 'Send to Inbox'}</button>
        </form>
        <div className="panel">
          <h3>Sent</h3>
          {loading && !data ? <Loading /> : error ? <ErrorNote text={error} /> : !data?.list.length ? <p className="muted small">Nothing sent yet.</p>
            : data.list.map((m) => { const st = data.stats.get(m.id); return (
              <div key={m.id} className="kv" style={{ alignItems: 'flex-start' }}>
                <span><b>{m.title}</b>
                  <div className="tiny muted">{when(m.created_at)} · {m.audience === 'all' ? 'All riders' : m.audience === 'region' ? TOWN[m.region ?? ''] ?? m.region : 'One rider'}
                    {st ? ` · read by ${st.reads}${m.audience !== 'user' ? ` of ${st.reach}` : ''}` : ''}</div>
                  <div className="small" style={{ marginTop: 4, whiteSpace: 'pre-wrap' }}>{m.body.length > 160 ? m.body.slice(0, 160) + '…' : m.body}</div></span>
                <button className="link small" style={{ color: '#B3261E' }} onClick={() => remove(m)}>Remove</button>
              </div>); })}
        </div>
      </div>
    </>
  );
}
