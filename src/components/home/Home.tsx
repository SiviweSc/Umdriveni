'use client';
import { useCallback, useEffect, useState } from 'react';
import type { Session } from '@supabase/supabase-js';
import { supabase } from '@/lib/supabase';
import { autoSignIn, registerServiceWorker, signOutEverywhere } from '@/lib/session';
import { cleanCode } from '@/lib/rider';
import type { Profile } from '@/lib/database.types';
import { Mark } from '@/components/Mark';
import { TERMS_VERSION } from '@/components/driver/Gate';
import { Auth, NewPassword, PhotoStep, PROMO_KEY, REF_KEY, RiderTerms, Welcome, remember, stored } from './Account';
import { SharedTrip } from './SharedTrip';

type View =
  | { k: 'loading' }
  | { k: 'welcome' }
  | { k: 'auth'; mode: 'signin' | 'register' }
  | { k: 'trip'; token: string }
  | { k: 'new-password' }
  | { k: 'terms' }
  | { k: 'photo'; profile: Profile }
  | { k: 'message'; title: string; text: string };

/** Where links that used to open the classic app (`/?…`) should go now. */
function forwardParams(pp: URLSearchParams, keep: string[]) {
  const out = new URLSearchParams();
  for (const k of keep) { const v = pp.get(k); if (v) out.set(k, v); }
  const s = out.toString();
  return s ? `?${s}` : '';
}

/**
 * umdriveni.app — the front door. Signed out: welcome, sign in / register. Signed in: riders go to /ride, drivers to
 * /driver, the office and area partners to /admin. Also serves shared live-trip links (?trip=) and password resets.
 */
export function Home() {
  const sb = supabase();
  const [view, setView] = useState<View>({ k: 'loading' });

  const route = useCallback(async (session: Session | null) => {
    const pp = new URLSearchParams(location.search);
    if (!session) {
      const welcomed = stored('umd_welcomed');
      if (stored(REF_KEY) && !welcomed) { remember('umd_welcomed', '1'); return setView({ k: 'auth', mode: 'register' }); } // a friend's invite link
      return setView(welcomed || pp.get('next') ? { k: 'auth', mode: 'signin' } : { k: 'welcome' });
    }
    const { data: p } = await sb.from('profiles').select('*').eq('id', session.user.id).single<Profile & { terms_version: string | null }>();
    if (!p) return setView({ k: 'message', title: 'We could not load your account', text: 'Check your connection and try again, or sign out and back in.' });
    if (!p.is_active && p.role !== 'driver') return setView({ k: 'message', title: 'Account suspended', text: 'Your Umdriveni account has been suspended. Contact the Umdriveni office on WhatsApp 064 530 9892.' });
    if (p.role === 'driver') return location.replace(`/driver${forwardParams(pp, ['case', 'statement'])}`);
    if (p.role === 'ops') return location.replace('/go');
    if (p.role === 'admin' || p.role === 'partner') {
      if (pp.get('view') === 'rider' || pp.get('next') === 'ride') return location.replace('/ride');
      // the office booking a trip as a rider, back from PayFast's page: straight to the trip
      if ((pp.get('ride') || pp.get('order')) && pp.get('pay') && !(pp.get('pay') ?? '').startsWith('test-')) return location.replace(`/ride${forwardParams(pp, ['pay', 'ride', 'order'])}`);
      if ((pp.get('pay') ?? '').startsWith('test-')) return location.replace(`/admin/settings${forwardParams(pp, ['pay'])}`);
      return location.replace(pp.get('alerts') || pp.get('admin') === 'requests' ? '/admin/requests' : '/admin');
    }
    // riders: terms, then an (optional) photo, then the app
    if (p.terms_version !== TERMS_VERSION) return setView({ k: 'terms' });
    if (!p.avatar_url && !stored(`umd_photo_skip_${p.id}`)) return setView({ k: 'photo', profile: p });
    location.replace(`/ride${forwardParams(pp, ['pay', 'ride', 'order', 'invite', 'profile', 'zk'])}`);
  }, [sb]);

  useEffect(() => {
    registerServiceWorker();
    const pp = new URLSearchParams(location.search);
    // shared live-trip link: no sign-in needed
    const trip = pp.get('trip');
    if (trip) { setView({ k: 'trip', token: trip }); return; }
    if (pp.has('apply')) { location.replace('/apply'); return; }
    if (pp.has('partner')) { location.replace(`/partner${forwardParams(pp, ['email', 'code'])}`); return; }
    // keep invite / promo codes until they're used (sign-up, booking)
    if (pp.get('ref')) remember(REF_KEY, cleanCode(pp.get('ref')));
    if (pp.get('promo')) remember(PROMO_KEY, cleanCode(pp.get('promo')));
    if (pp.get('ref') || pp.get('promo')) { pp.delete('ref'); pp.delete('promo'); history.replaceState(null, '', location.pathname + (pp.toString() ? `?${pp}` : '')); }

    let live = true, recovering = location.hash.includes('type=recovery');
    const { data } = sb.auth.onAuthStateChange((event, session) => {
      if (!live) return;
      if (event === 'PASSWORD_RECOVERY') { recovering = true; setView({ k: 'new-password' }); return; }
      if (recovering) return;
      if (event === 'SIGNED_IN' || event === 'SIGNED_OUT') route(session);
    });
    (async () => {
      let { data: { session } } = await sb.auth.getSession();
      if (!session && await autoSignIn(true)) session = (await sb.auth.getSession()).data.session;
      if (live && !recovering) route(session);
    })();
    return () => { live = false; data.subscription.unsubscribe(); };
  }, [sb, route]);

  switch (view.k) {
    case 'trip': return <SharedTrip token={view.token} />;
    case 'welcome': return <Welcome onStart={() => { remember('umd_welcomed', '1'); setView({ k: 'auth', mode: 'register' }); }} onDriver={() => { remember('umd_welcomed', '1'); location.href = '/driver'; }} />;
    case 'auth': return <Auth start={view.mode} onBack={() => setView({ k: 'welcome' })} />;
    case 'new-password': return <NewPassword onDone={async () => { history.replaceState(null, '', '/'); route((await sb.auth.getSession()).data.session); }} />;
    case 'terms': return <RiderTerms onDone={async () => route((await sb.auth.getSession()).data.session)} />;
    case 'photo': return <PhotoStep profile={view.profile} onDone={async () => route((await sb.auth.getSession()).data.session)} />;
    case 'message': return (
      <div className="auth"><div className="auth-card" style={{ textAlign: 'center' }}><Mark /><h2 style={{ marginTop: 12 }}>{view.title}</h2><p className="muted">{view.text}</p>
        <div className="row" style={{ gap: 8, justifyContent: 'center', marginTop: 14 }}><button className="btn" onClick={() => location.reload()}>Try again</button><button className="btn ghost" onClick={signOutEverywhere}>Sign out</button></div></div></div>
    );
    default: return <div className="splash"><Mark /><h1>UMDRIVENI</h1><p>Move with confidence</p></div>;
  }
}
