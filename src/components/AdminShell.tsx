'use client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useState, type FormEvent, type ReactNode } from 'react';
import { useAdmin } from '@/lib/admin-context';
import { errorText, supabase } from '@/lib/supabase';
import { Mark } from './Mark';

// Screens already rebuilt in Next.js. The rest open in the classic admin until they are moved over.
const NEW_SCREENS: { href: string; label: string; partnerLabel?: string; owner?: boolean }[] = [
  { href: '/admin', label: 'Overview', owner: true },
  { href: '/admin/earnings', label: 'Partner earnings', partnerLabel: 'My earnings' },
  { href: '/admin/rides', label: 'Rides' },
];
const CLASSIC: { tab: string; label: string; owner?: boolean }[] = [
  { tab: 'requests', label: 'Ride requests' },
  { tab: 'live', label: 'Live map' },
  { tab: 'drivers', label: 'Drivers' },
  { tab: 'cars', label: 'Cars' },
  { tab: 'places', label: 'Places' },
  { tab: 'riders', label: 'Riders', owner: true },
  { tab: 'applications', label: 'Driver applications', owner: true },
  { tab: 'wallets', label: 'Wallets', owner: true },
  { tab: 'promos', label: 'Zi Kipani posters', owner: true },
  { tab: 'settings', label: 'Rates & settings', owner: true },
];

export function AdminShell({ children }: { children: ReactNode }) {
  const a = useAdmin();
  const path = usePathname();

  if (a.status === 'loading') return <div className="auth"><div className="auth-card"><Mark /><p className="muted" style={{ marginTop: 14 }}>Loading…</p></div></div>;
  if (a.status === 'signed-out') return <SignIn />;
  if (a.status === 'not-allowed') {
    return (
      <div className="auth"><div className="auth-card"><Mark />
        <h2 style={{ marginTop: 14 }}>This dashboard is for the Umdriveni office</h2>
        <p className="muted" style={{ fontWeight: 600 }}>You&apos;re signed in as {a.profile?.email ?? 'a user'} without admin access.</p>
        <div className="row" style={{ gap: 8, marginTop: 16 }}><a className="btn" href="/">Open the app</a><button className="btn ghost" onClick={a.signOut}>Sign out</button></div>
      </div></div>
    );
  }

  const p = a.profile!;
  const screens = NEW_SCREENS.filter((s) => a.isOwner || !s.owner);
  const classic = CLASSIC.filter((s) => a.isOwner || !s.owner);
  return (
    <div className="admin-shell">
      <header className="admin-top">
        <div className="brand"><Mark small />Umdriveni <span className="pill green">{a.isOwner ? 'Admin' : `${a.regionName(p.region)} partner`}</span></div>
        <div className="row">
          {a.isOwner && a.regions.length > 1 && (
            <label className="region-pick"><span className="tiny muted">Showing</span>
              <select className="input" value={a.region} onChange={(e) => a.setRegion(e.target.value)} aria-label="Area">
                <option value="">All areas</option>
                {a.regions.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
              </select>
            </label>
          )}
          <span className="who small muted">{p.full_name || p.email}</span>
          <button className="btn sm ghost" onClick={a.signOut}>Sign out</button>
        </div>
      </header>
      <div className="admin">
        <nav className="side" aria-label="Admin">
          {screens.map((s) => (
            <Link key={s.href} href={s.href} className={path === s.href ? 'on' : ''} prefetch>{!a.isOwner && s.partnerLabel ? s.partnerLabel : s.label}</Link>
          ))}
          <p className="side-sep tiny muted">Classic screens</p>
          {classic.map((s) => <a key={s.tab} href={`/?admin=${s.tab}`}>{s.label} <span aria-hidden>↗</span></a>)}
          <p className="side-foot">Powered by <a href="https://umvemnyama.co.za" target="_blank" rel="noopener" className="pw">Umvemnyama Group</a></p>
        </nav>
        <main className="main" id="main">{children}</main>
      </div>
    </div>
  );
}

function SignIn() {
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    setBusy(true); setMsg('');
    const { error } = await supabase().auth.signInWithPassword({ email: String(f.get('email')).trim(), password: String(f.get('password')) });
    setBusy(false);
    if (error) setMsg(error.message === 'Invalid login credentials' ? 'Wrong email or password' : errorText(error));
  }
  return (
    <div className="auth"><div className="auth-card"><Mark />
      <h2 style={{ marginTop: 14 }}>Umdriveni dashboard</h2>
      <p className="muted" style={{ margin: '0 0 20px', fontWeight: 600 }}>For the Umdriveni office and area partners.</p>
      <form onSubmit={onSubmit}>
        <div className="field"><label htmlFor="em">Email</label><input id="em" className="input" name="email" type="email" required autoComplete="email" /></div>
        <div className="field"><label htmlFor="pw">Password</label><input id="pw" className="input" name="password" type="password" required autoComplete="current-password" /></div>
        {msg && <div className="notice err" style={{ marginBottom: 14 }} role="alert">{msg}</div>}
        <button className="btn block" disabled={busy}>{busy ? 'Signing in…' : 'Sign in'}</button>
      </form>
    </div></div>
  );
}
