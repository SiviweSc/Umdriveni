'use client';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { beep } from '@/lib/api';
import { useAdmin } from '@/lib/admin-context';
import { errorText, supabase } from '@/lib/supabase';
import { Mark } from './Mark';

// The office (owner) sees every screen; an area partner sees the screens marked partner, for their area only.
const SCREENS: { href: string; label: string; partnerLabel?: string; partner?: boolean }[] = [
  { href: '/admin/sos', label: 'SOS alerts', partner: true },
  { href: '/admin/requests', label: 'Ride requests', partner: true },
  { href: '/admin', label: 'Overview' },
  { href: '/admin/earnings', label: 'Partner earnings', partnerLabel: 'My earnings', partner: true },
  { href: '/admin/statements', label: 'Driver statements', partner: true },
  { href: '/admin/live', label: 'Live map', partner: true },
  { href: '/admin/rides', label: 'Rides', partner: true },
  { href: '/admin/drivers', label: 'Drivers', partner: true },
  { href: '/admin/feedback', label: 'Ratings & feedback', partner: true },
  { href: '/admin/compliance', label: 'Driver compliance' },
  { href: '/admin/cars', label: 'Cars', partner: true },
  { href: '/admin/places', label: 'Places', partner: true },
  { href: '/admin/riders', label: 'Riders' },
  { href: '/admin/applications', label: 'Driver applications' },
  { href: '/admin/wallets', label: 'Wallets' },
  { href: '/admin/promo-codes', label: 'Invites & promo codes' },
  { href: '/admin/posters', label: 'Zi Kipani posters' },
  { href: '/admin/settings', label: 'Rates & settings' },
];
const PARTNER_ORDER = ['/admin/sos', '/admin/earnings', '/admin/statements', '/admin/requests', '/admin/live', '/admin/rides', '/admin/drivers', '/admin/feedback', '/admin/cars', '/admin/places'];

/** Open SOS alerts, live. Rings every 4 seconds while any is open, on every admin page. */
function useOpenSos(enabled: boolean) {
  const [open, setOpen] = useState(0);
  useEffect(() => {
    if (!enabled) return;
    const sb = supabase();
    const load = () => sb.from('sos_alerts').select('id', { count: 'exact', head: true }).is('resolved_at', null).eq('is_test', false).then(({ count }) => setOpen(count ?? 0));
    load();
    const ch = sb.channel('sos-admin').on('postgres_changes', { event: '*', schema: 'public', table: 'sos_alerts' }, load).subscribe();
    const iv = setInterval(load, 30000);
    return () => { sb.removeChannel(ch); clearInterval(iv); };
  }, [enabled]);
  useEffect(() => {
    if (!open) return;
    const ring = () => { beep(); setTimeout(beep, 300); navigator.vibrate?.([300, 100, 300]); };
    ring(); const iv = setInterval(ring, 4000);
    return () => clearInterval(iv);
  }, [open]);
  return open;
}

export function AdminShell({ children }: { children: ReactNode }) {
  const a = useAdmin();
  const path = usePathname();
  const sos = useOpenSos(a.status === 'ready');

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
  const screens = a.isOwner ? SCREENS : PARTNER_ORDER.map((h) => SCREENS.find((s) => s.href === h)!).filter((s) => s.partner);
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
          {a.isOwner && <a className="btn sm ghost" href="/ride">Book a ride</a>}
          <span className="who small muted">{p.full_name || p.email}</span>
          <button className="btn sm ghost" onClick={a.signOut}>Sign out</button>
        </div>
      </header>
      {sos > 0 && path !== '/admin/sos' && <div className="sos-banner" role="alert">🚨 {sos} open SOS alert{sos > 1 ? 's' : ''}. Someone pressed the panic button. <Link href="/admin/sos">Open SOS alerts now</Link></div>}
      <div className="admin">
        <nav className="side" aria-label="Admin">
          {screens.map((s) => (
            <Link key={s.href} href={s.href} className={path === s.href || (s.href !== '/admin' && path.startsWith(s.href + '/')) ? 'on' : ''} prefetch>{!a.isOwner && s.partnerLabel ? s.partnerLabel : s.label}{s.href === '/admin/sos' && sos > 0 && <span className="navbadge">{sos}</span>}</Link>
          ))}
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
