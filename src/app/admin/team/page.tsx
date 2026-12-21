'use client';
import { useState, type FormEvent } from 'react';
import { useAdmin } from '@/lib/admin-context';
import { errorText, supabase } from '@/lib/supabase';
import { must, useData } from '@/lib/use-data';
import { callFn } from '@/lib/api';
import { tempPassword, waLink } from '@/lib/util';
import { when } from '@/lib/money';
import type { Profile } from '@/lib/database.types';
import { useToast } from '@/components/Toast';
import { ErrorNote, Loading } from '@/components/ui';

type Login = { title: string; name: string; email: string; phone: string; password: string };
const GO = 'https://www.umdriveni.app/go';

/** Operations managers: see ride requests, trips and drivers, assign drivers and get request alerts, all in the /go console. */
export default function TeamPage() {
  const a = useAdmin();
  const toast = useToast();
  const [pw, setPw] = useState(tempPassword());
  const [busy, setBusy] = useState(false);
  const [login, setLogin] = useState<Login | null>(null);
  const { data, error, loading, reload } = useData(async () =>
    must(await supabase().from('profiles').select('*').eq('role', 'ops').order('created_at', { ascending: false }).returns<Profile[]>()), []);

  const loginText = (l: Login) => `Hi ${l.name.split(' ')[0]}, welcome to the Umdriveni operations team!\n\nOpen the dispatch console on your phone: ${GO}\nEmail: ${l.email}\nTemporary password: ${l.password}\n\nSign in, set your own password, then tap "Turn on alerts" so your phone rings for every new ride request. Add the page to your home screen to open it quickly.`;

  async function create(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const f = Object.fromEntries(new FormData(form)) as Record<string, string>;
    setBusy(true);
    try {
      await callFn('admin-users', { action: 'create_user', role: 'ops', full_name: f.full_name!.trim(), email: f.email!.trim(), phone: f.phone!.trim(), password: pw });
      setLogin({ title: `Login created for ${f.full_name!.trim()}. Send it to them:`, name: f.full_name!.trim(), email: f.email!.trim().toLowerCase(), phone: f.phone!.trim(), password: pw });
      toast('Operations manager created'); setPw(tempPassword()); form.reset(); reload();
    } catch (err) { toast(errorText(err), true); }
    setBusy(false);
  }
  async function reset(p: Profile) {
    if (!confirm(`Give ${p.full_name} a new temporary password? They set their own again when they sign in.`)) return;
    const np = tempPassword();
    try { await callFn('admin-users', { action: 'set_password', user_id: p.id, password: np }); setLogin({ title: `New temporary password for ${p.full_name}:`, name: p.full_name, email: '(their usual email)', phone: p.phone, password: np }); }
    catch (err) { toast(errorText(err), true); }
  }
  async function toggle(p: Profile) {
    if (p.is_active && !confirm(`Switch off ${p.full_name}'s access? They are signed out and can't use the console until you switch it back on.`)) return;
    try { await callFn('admin-users', { action: 'set_active', user_id: p.id, active: String(!p.is_active) }); toast(p.is_active ? 'Access switched off' : 'Access switched on'); reload(); }
    catch (err) { toast(errorText(err), true); }
  }

  if (!a.isOwner) return <div className="panel"><p className="muted">Only the Umdriveni owner can manage the operations team.</p></div>;
  return (
    <>
      <h2>Operations team</h2>
      <p className="muted small" style={{ margin: '-10px 0 14px' }}>Operations managers work from the dispatch console on their phone. They see ride requests, trips in progress and which drivers are online, assign drivers, and get an alert for every new request. They can&apos;t see money, settings, riders&apos; details beyond the trip, or any admin screen.</p>
      <div className="panel" style={{ marginBottom: 14 }}>
        <div className="row between" style={{ flexWrap: 'wrap', gap: 8 }}>
          <div><b>Dispatch console link</b><div className="small muted">{GO} · works for you too (sign in with your admin login). It isn&apos;t shown anywhere in the app.</div></div>
          <div className="row" style={{ gap: 8 }}>
            <button className="btn sm ghost" onClick={() => { navigator.clipboard?.writeText(GO).then(() => toast('Link copied'), () => toast(GO)); }}>Copy link</button>
            <a className="btn sm" href="/go" target="_blank" rel="noopener">Open</a>
          </div>
        </div>
      </div>

      <div className="panel" style={{ marginBottom: 14 }}>
        <h3 style={{ marginTop: 0 }}>Add an operations manager</h3>
        <form onSubmit={create} className="grid2">
          <div className="field"><label>Full name</label><input className="input" name="full_name" required maxLength={80} /></div>
          <div className="field"><label>Cellphone</label><input className="input" name="phone" required maxLength={20} inputMode="tel" /></div>
          <div className="field"><label>Email (their login)</label><input className="input" name="email" type="email" required /></div>
          <div className="field"><label>Temporary password</label><div className="row" style={{ gap: 6 }}><input className="input" value={pw} onChange={(e) => setPw(e.target.value)} minLength={8} required /><button type="button" className="btn ghost sm" onClick={() => setPw(tempPassword())}>New</button></div></div>
          <div><button className="btn" disabled={busy}>{busy ? 'Creating…' : 'Create login'}</button></div>
        </form>
      </div>

      {login && <div className="panel" style={{ marginBottom: 14, borderColor: 'var(--green)' }}>
        <b>{login.title}</b>
        <pre className="small" style={{ whiteSpace: 'pre-wrap', background: 'var(--bg)', padding: 10, borderRadius: 10, marginTop: 8 }}>{loginText(login)}</pre>
        <div className="row" style={{ gap: 8 }}>
          {login.phone && <a className="btn wa sm" target="_blank" rel="noopener" href={waLink(login.phone, loginText(login))}>Send on WhatsApp</a>}
          <button className="btn ghost sm" onClick={() => navigator.clipboard?.writeText(loginText(login)).then(() => toast('Copied'))}>Copy</button>
          <button className="btn ghost sm" onClick={() => setLogin(null)}>Done</button>
        </div>
      </div>}

      <ErrorNote text={error} />
      {loading && !data ? <Loading /> : data && (data.length ? (
        <div className="panel tablewrap"><table><thead><tr><th>Name</th><th>Cellphone</th><th>Since</th><th>Access</th><th /></tr></thead><tbody>
          {data.map((p) => <tr key={p.id}>
            <td><b>{p.full_name}</b>{p.must_change_password ? <div className="tiny muted">hasn&apos;t signed in yet</div> : null}</td>
            <td>{p.phone}</td><td className="small">{when(p.created_at)}</td>
            <td>{p.is_active ? <span className="pill green">On</span> : <span className="pill red">Off</span>}</td>
            <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
              <button className="btn ghost sm" onClick={() => reset(p)}>New password</button>{' '}
              <button className="btn ghost sm" onClick={() => toggle(p)}>{p.is_active ? 'Switch off' : 'Switch on'}</button>
            </td>
          </tr>)}
        </tbody></table></div>
      ) : <div className="panel"><p className="muted">No operations managers yet. Add one above.</p></div>)}
    </>
  );
}
