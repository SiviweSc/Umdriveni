'use client';
import { Icon, type IconName } from '@/components/Icon';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { startRing } from '@/lib/ringtone';
import { useAdmin } from '@/lib/admin-context';
import { errorText, supabase } from '@/lib/supabase';
import { Mark } from './Mark';

// The office (owner) sees every screen; an area partner sees the screens marked partner, for their area only.
// Screens are grouped by job (best practice for a long admin menu): a few groups, each opens and closes, and the
// group of the page you're on is always open.
type Screen = { href: string; label: string; partnerLabel?: string; partner?: boolean; badge?: 'sos' | 'apps' | 'proofs' };
type Group = { id: string; label: string; icon: IconName; screens: Screen[] };
const TOP: Screen[] = [
  { href: '/admin', label: 'Overview' },
  { href: '/admin/sos', label: 'SOS alerts', partner: true, badge: 'sos' },
];
const GROUPS: Group[] = [
  { id: 'ops', label: 'Live operations', icon: 'taxi', screens: [
    { href: '/admin/requests', label: 'Ride requests', partner: true },
    { href: '/admin/live', label: 'Live map', partner: true },
    { href: '/admin/rides', label: 'Rides', partner: true },
  ] },
  { id: 'drivers', label: 'Drivers', icon: 'car', screens: [
    { href: '/admin/drivers', label: 'All drivers', partner: true },
    { href: '/admin/applications', label: 'Applications', badge: 'apps' },
    { href: '/admin/compliance', label: 'Compliance' },
    { href: '/admin/cars', label: 'Cars', partner: true },
    { href: '/admin/feedback', label: 'Ratings & feedback', partner: true },
  ] },
  { id: 'money', label: 'Money', icon: 'wallet', screens: [
    { href: '/admin/finance', label: 'Business finance' },
    { href: '/admin/payments', label: 'Card payments' },
    { href: '/admin/drinks', label: 'Drinks · The Spot' },
    { href: '/admin/statements', label: 'Driver statements & payments', partner: true, badge: 'proofs' },
    { href: '/admin/earnings', label: 'Partner earnings', partnerLabel: 'My earnings', partner: true },
    { href: '/admin/wallets', label: 'Rider wallets' },
  ] },
  { id: 'riders', label: 'Riders & marketing', icon: 'users', screens: [
    { href: '/admin/riders', label: 'Riders' },
    { href: '/admin/insights', label: 'Rider insights' },
    { href: '/admin/inbox', label: 'Rider inbox (messages)' },
    { href: '/admin/team', label: 'Operations team' },
    { href: '/admin/data-requests', label: 'Data deletion requests' },
    { href: '/admin/promo-codes', label: 'Invites & promo codes' },
    { href: '/admin/posters', label: 'Zi Kipani posters' },
  ] },
  { id: 'setup', label: 'Setup', icon: 'settings', screens: [
    { href: '/admin/places', label: 'Places', partner: true },
    { href: '/admin/settings', label: 'Rates & settings' },
  ] },
];

/** Open SOS alerts, live. Rings every 4 seconds while any is open, on every admin page. */
function useOpenSos(enabled: boolean, onSosPage: boolean) {
  const [openIds, setOpenIds] = useState<string[]>([]);
  const [silenced, setSilenced] = useState<string[]>([]);
  useEffect(() => {
    if (!enabled) return;
    const sb = supabase();
    const load = () => sb.from('sos_alerts').select('id').is('resolved_at', null).eq('is_test', false).then(({ data }) => setOpenIds(((data as { id: string }[] | null) ?? []).map((x) => x.id)));
    load();
    const ch = sb.channel('sos-admin').on('postgres_changes', { event: '*', schema: 'public', table: 'sos_alerts' }, load).subscribe();
    const iv = setInterval(load, 30000);
    return () => { sb.removeChannel(ch); clearInterval(iv); };
  }, [enabled]);
  // the siren: rings for any open SOS nobody silenced, and stops while you're on the SOS page dealing with it
  const loud = openIds.filter((id) => !silenced.includes(id)).length;
  useEffect(() => {
    if (!loud || onSosPage) return;
    return startRing('sos', 600);
  }, [loud, onSosPage]);
  // opening the SOS page counts as answering: the siren stays off for those alerts afterwards
  useEffect(() => { if (onSosPage && openIds.length) setSilenced((s) => [...new Set([...s, ...openIds])]); }, [onSosPage, openIds]);
  return { open: openIds.length, ringing: loud > 0 && !onSosPage, silence: () => setSilenced((s) => [...new Set([...s, ...openIds])]) };
}

/**
 * New ride requests ring on every office screen, like an incoming call, until someone taps "Answer" (opens the
 * requests), "Silence", or a driver takes the trip.
 */
function useRequestRing(enabled: boolean, region: string, sosOpen: boolean) {
  const [ringing, setRinging] = useState<{ id: string; fare: number; pickup: string }[]>([]);
  const heard = useRef<Set<string> | null>(null);
  const acked = useRef(new Set<string>());
  useEffect(() => {
    if (!enabled) return;
    const sb = supabase();
    const load = async () => {
      const since = new Date(Date.now() - 15 * 60000).toISOString();
      let q = sb.from('rides').select('id,est_fare,pickup_address,region').eq('status', 'requested').eq('is_test', false).gte('requested_at', since);
      if (region && region !== 'all') q = q.eq('region', region);
      const { data } = await q;
      const list = (data as { id: string; est_fare: number; pickup_address: string | null }[] | null) ?? [];
      if (heard.current === null) { heard.current = new Set(list.map((r) => r.id)); return; } // don't ring for old ones on page load
      list.forEach((r) => heard.current!.add(r.id));
      setRinging(list.filter((r) => !acked.current.has(r.id)).map((r) => ({ id: r.id, fare: r.est_fare, pickup: r.pickup_address || 'Pickup' })));
    };
    load();
    const ch = sb.channel('admin-ring').on('postgres_changes', { event: '*', schema: 'public', table: 'rides' }, load).subscribe();
    const iv = setInterval(load, 15000);
    return () => { sb.removeChannel(ch); clearInterval(iv); };
  }, [enabled, region]);
  useEffect(() => {
    if (!ringing.length || sosOpen) return; // the SOS siren wins
    return startRing('trip', 180);
  }, [ringing.length, sosOpen]);
  const silence = () => { ringing.forEach((r) => acked.current.add(r.id)); setRinging([]); };
  return { ringing, silence };
}

export function AdminShell({ children }: { children: ReactNode }) {
  const a = useAdmin();
  const path = usePathname();
  const sosState = useOpenSos(a.status === 'ready', path === '/admin/sos');
  const sos = sosState.open;
  const ring = useRequestRing(a.status === 'ready', a.region, sosState.ringing);
  // which menu groups are open (remembered on this computer)
  const [open, setOpen] = useState<string[]>(['ops', 'drivers', 'money']);
  useEffect(() => { try { const v = localStorage.getItem('umd-nav-open'); if (v) setOpen(JSON.parse(v)); } catch { /* private mode */ } }, []);
  const toggleGroup = (id: string) => setOpen((o) => { const n = o.includes(id) ? o.filter((x) => x !== id) : [...o, id]; try { localStorage.setItem('umd-nav-open', JSON.stringify(n)); } catch { /* private mode */ } return n; });
  // to-do counts on the menu: new driver applications, proofs of payment to check
  const [counts, setCounts] = useState({ apps: 0, proofs: 0 });
  useEffect(() => {
    if (a.status !== 'ready') return;
    const sb = supabase();
    const load = async () => {
      const [ap, pr] = await Promise.all([
        a.isOwner ? sb.from('driver_applications').select('id', { count: 'exact', head: true }).eq('status', 'new') : Promise.resolve({ count: 0 }),
        sb.from('driver_payments').select('id', { count: 'exact', head: true }).eq('status', 'pending').is('voided_at', null),
      ]);
      setCounts({ apps: ap.count ?? 0, proofs: pr.count ?? 0 });
    };
    load(); const iv = setInterval(load, 60000);
    return () => clearInterval(iv);
  }, [a.status, a.isOwner, path]);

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
      {ring.ringing.length > 0 && <div className="ring-banner" role="alert">
        <span className="ring-bell"><Icon name="bell" size={22} /></span>
        <span className="grow"><b>New ride request{ring.ringing.length > 1 ? `s (${ring.ringing.length})` : ''}</b> · R{Math.round(Number(ring.ringing[0]?.fare || 0))} from {ring.ringing[0]?.pickup}</span>
        <Link className="btn sm" href="/admin/requests" onClick={ring.silence}>Answer</Link>
        <button className="btn sm ghost" onClick={ring.silence}><Icon name="bellOff" size={15} /> Silence</button>
      </div>}
      {sos > 0 && path !== '/admin/sos' && <div className="sos-banner" role="alert"><Icon name="sos" size={18} /> {sos} open SOS alert{sos > 1 ? 's' : ''}. Someone pressed the panic button. <Link href="/admin/sos">Open SOS alerts now</Link>{sosState.ringing && <button className="sos-silence" onClick={sosState.silence}><Icon name="bellOff" size={15} /> Silence siren</button>}</div>}
      <div className="admin">
        <nav className="side" aria-label="Admin">
          {(() => {
            const can = (x: Screen) => a.isOwner || x.partner;
            const active = (x: Screen) => path === x.href || (x.href !== '/admin' && path.startsWith(x.href + '/'));
            const badgeOf = (x: Screen) => x.badge === 'sos' ? sos : x.badge === 'apps' ? counts.apps : x.badge === 'proofs' ? counts.proofs : 0;
            const link = (x: Screen, sub = false) => (
              <Link key={x.href} href={x.href} className={`${active(x) ? 'on' : ''}${sub ? ' sub' : ''}`} prefetch>
                {!a.isOwner && x.partnerLabel ? x.partnerLabel : x.label}
                {badgeOf(x) > 0 && <span className={`navbadge${x.badge === 'sos' ? '' : ' soft'}`}>{badgeOf(x)}</span>}
              </Link>
            );
            return <>
              {TOP.filter(can).map((x) => link(x))}
              {GROUPS.map((g) => {
                const list = g.screens.filter(can);
                if (!list.length) return null;
                const here = list.some(active);
                const isOpen = here || open.includes(g.id);
                const total = list.reduce((t, x) => t + (x.badge === 'sos' ? 0 : badgeOf(x)), 0);
                return (
                  <div key={g.id} className={`nav-group${isOpen ? ' open' : ''}`}>
                    <button type="button" className="nav-group-h" aria-expanded={isOpen} onClick={() => toggleGroup(g.id)}>
                      <Icon name={g.icon} size={18} /><span className="grow">{g.label}</span>
                      {!isOpen && total > 0 && <span className="navbadge soft">{total}</span>}
                      <span className="chev" aria-hidden="true">›</span>
                    </button>
                    <div className="nav-group-b">{list.map((x) => link(x, true))}</div>
                  </div>
                );
              })}
            </>;
          })()}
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
