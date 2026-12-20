'use client';
import { trackOpen } from '@/lib/track';
import { useEffect, useState } from 'react';
import { supabase } from '@/lib/supabase';
import { autoSignIn, registerServiceWorker, signOutEverywhere } from '@/lib/session';
import type { Profile, Region, Settings } from '@/lib/database.types';
import { Mark } from '@/components/Mark';
import { TERMS_VERSION } from '@/components/driver/Gate';
import { RiderHome } from './RiderHome';
import { VerifyPhone } from '@/components/VerifyPhone';
import { SafetySelfie } from '@/components/SafetySelfie';
import { phoneVerified } from '@/lib/util';

export type RiderProfile = Profile & { terms_version: string | null };
type State =
  | { k: 'loading'; note?: string }
  | { k: 'blocked'; text: string }
  | { k: 'ready'; profile: RiderProfile; settings: Settings; regions: Region[] };

/**
 * The rider app at /ride. Signing up, signing in, the terms and the profile photo happen on the home page (/),
 * which sends riders here once they're ready.
 */
export function RiderApp() {
  const sb = supabase();
  const [state, setState] = useState<State>({ k: 'loading' });
  const [tick, setTick] = useState(0);
  useEffect(() => { registerServiceWorker(); trackOpen('rider'); }, []);
  useEffect(() => {
    const { data } = sb.auth.onAuthStateChange((e) => { if (e === 'SIGNED_OUT') location.replace('/'); });
    return () => data.subscription.unsubscribe();
  }, [sb]);

  useEffect(() => {
    let live = true;
    (async () => {
      let { data: { session } } = await sb.auth.getSession();
      if (!session) {
        setState({ k: 'loading', note: 'Signing you back in…' });
        if (await autoSignIn(true)) session = (await sb.auth.getSession()).data.session;
      }
      if (!live) return;
      if (!session) { location.replace('/?next=ride'); return; } // sign in / sign up on the home page
      const [{ data: p }, { data: s }, { data: regs }] = await Promise.all([
        sb.from('profiles').select('*').eq('id', session.user.id).single<RiderProfile>(),
        sb.from('settings').select('*').eq('id', 1).single<Settings>(),
        sb.from('regions').select('*').eq('active', true).order('sort').returns<Region[]>(),
      ]);
      if (!live) return;
      if (!p || !s) return setState({ k: 'blocked', text: 'We could not load your account. Check your connection and try again.' });
      if (p.role === 'driver') { location.replace('/driver'); return; }
      if (p.role === 'partner') { location.replace('/admin'); return; }
      if (p.role === 'ops') { location.replace('/go'); return; }
      if (!p.is_active) return setState({ k: 'blocked', text: 'Your Umdriveni account has been suspended. Contact the Umdriveni office on WhatsApp 064 530 9892.' });
      if (p.role !== 'admin' && p.terms_version !== TERMS_VERSION) { location.replace('/?next=ride'); return; } // accept the terms first
      setState({ k: 'ready', profile: p, settings: s, regions: regs ?? [] });
    })();
    return () => { live = false; };
  }, [sb, tick]);

  if (state.k === 'loading') return <div className="auth"><div className="auth-card"><Mark /><p className="muted" style={{ marginTop: 14 }}>{state.note ?? 'Loading…'}</p></div></div>;
  if (state.k === 'blocked') return (
    <div className="auth"><div className="auth-card"><Mark /><p style={{ marginTop: 14, fontWeight: 600 }}>{state.text}</p>
      <div className="row" style={{ gap: 8, marginTop: 14 }}><button className="btn" onClick={() => setTick((t) => t + 1)}>Try again</button><button className="btn ghost" onClick={signOutEverywhere}>Sign out</button></div></div></div>
  );
  const rp = state.profile;
  if (state.settings.phone_verify && rp.role !== 'admin' && !phoneVerified(rp)) {
    const isNew = Date.now() - +new Date(rp.created_at) < 3600e3;
    return <VerifyPhone phone={rp.phone} name={rp.full_name} isNew={isNew} onDone={() => setTick((t) => t + 1)} />;
  }
  if (state.settings.face_required && rp.role === 'rider' && !rp.face_path) return <SafetySelfie uid={rp.id} name={rp.full_name} onDone={() => setTick((t) => t + 1)} />;
  return <RiderHome profile={state.profile} settings={state.settings} regions={state.regions} />;
}
