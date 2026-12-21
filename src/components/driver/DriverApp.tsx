'use client';
import { trackOpen } from '@/lib/track';
import { useEffect, useState } from 'react';
import type { Session } from '@supabase/supabase-js';
import { supabase } from '@/lib/supabase';
import { autoSignIn, registerServiceWorker, signOutEverywhere } from '@/lib/session';
import type { DriverProfile, Region } from '@/lib/database.types';
import { Mark } from '@/components/Mark';
import { DriverHome } from './DriverHome';
import { ContractGate, SetPassword, SignIn, TERMS_VERSION, TermsGate } from './Gate';
import { CONTRACT_VERSION } from '@/lib/contract';

type State =
  | { k: 'loading'; note?: string }
  | { k: 'signed-out' }
  | { k: 'blocked'; text: string }
  | { k: 'ready'; profile: DriverProfile & { terms_version: string | null }; regions: Region[]; contractRequired: boolean };

/**
 * The driver app at /driver.
 * Opening it again (after closing the browser, a restart or a lost connection) lands the driver exactly where they were:
 * the session is kept on the phone, and the online status, current trip, cash typed in and any rating still to do
 * come back from the database and the phone's memory. If the session is gone, a saved login signs them back in.
 */
export function DriverApp() {
  const sb = supabase();
  const [state, setState] = useState<State>({ k: 'loading' });
  const [tick, setTick] = useState(0);
  // a driver may skip the contract while the office hasn't made it required; it's asked again on the next app open
  const [skipContract, setSkipContract] = useState(false);

  useEffect(() => { registerServiceWorker(); trackOpen('driver'); }, []);
  useEffect(() => {
    const { data } = sb.auth.onAuthStateChange((event) => { if (event === 'SIGNED_IN' || event === 'SIGNED_OUT') setTick((t) => t + 1); });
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
      if (!session) return setState({ k: 'signed-out' });
      await route(session);
    })();
    async function route(session: Session) {
      const [{ data: p }, { data: regs }, { data: st }] = await Promise.all([
        sb.from('profiles').select('*').eq('id', session.user.id).single<DriverProfile & { terms_version: string | null }>(),
        sb.from('regions').select('*').order('sort').returns<Region[]>(),
        sb.from('settings').select('contract_required').eq('id', 1).maybeSingle<{ contract_required: boolean }>(),
      ]);
      if (!live) return;
      if (!p) return setState({ k: 'blocked', text: 'We could not load your profile. Check your connection and try again.' });
      if (p.role === 'admin' || p.role === 'partner') { location.replace('/admin'); return; }
      if (p.role === 'ops') { location.replace('/go'); return; }
      if (p.role !== 'driver') { location.replace('/'); return; }
      if (!p.is_active) return setState({ k: 'blocked', text: 'Your driver account is suspended. Contact the Umdriveni office on WhatsApp 064 530 9892.' });
      setState({ k: 'ready', profile: p, regions: regs ?? [], contractRequired: !!st?.contract_required });
    }
    return () => { live = false; };
  }, [sb, tick]);

  const again = () => setTick((t) => t + 1);
  if (state.k === 'loading') return <div className="auth"><div className="auth-card"><Mark /><p className="muted" style={{ marginTop: 14 }}>{state.note ?? 'Loading…'}</p></div></div>;
  if (state.k === 'signed-out') return <SignIn onDone={again} />;
  if (state.k === 'blocked') return (
    <div className="auth"><div className="auth-card"><Mark /><p style={{ marginTop: 14, fontWeight: 600 }}>{state.text}</p>
      <div className="row" style={{ gap: 8, marginTop: 14 }}><button className="btn" onClick={again}>Try again</button><button className="btn ghost" onClick={signOutEverywhere}>Sign out</button></div></div></div>
  );
  const p = state.profile;
  if (p.must_change_password) return <SetPassword profile={p} onDone={again} />;
  if (p.terms_version !== TERMS_VERSION) return <TermsGate onDone={again} />;
  const unsigned = p.contract_version !== CONTRACT_VERSION;
  if (unsigned && (!skipContract || state.contractRequired)) return <ContractGate profile={p} onDone={() => { setSkipContract(false); again(); }} onSkip={state.contractRequired ? undefined : () => setSkipContract(true)} />;
  return <DriverHome profile={p} regions={state.regions} onSignContract={unsigned ? () => setSkipContract(false) : undefined} />;
}
