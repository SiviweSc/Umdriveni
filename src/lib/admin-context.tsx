'use client';
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import type { Session } from '@supabase/supabase-js';
import { supabase } from './supabase';
import type { Profile, Region, Settings } from './database.types';

type Status = 'loading' | 'signed-out' | 'not-allowed' | 'ready';

interface AdminState {
  status: Status;
  session: Session | null;
  profile: Profile | null;
  regions: Region[];
  settings: Settings | null;
  isOwner: boolean;
  /** '' = all areas (owner only). A partner is always locked to their own area. */
  region: string;
  setRegion: (id: string) => void;
  regionName: (id: string | null | undefined) => string;
  regionLabel: string;
  /** map centre: the chosen area, or the partner's area, or the first area */
  centre: [number, number];
  /** reload areas and settings after an admin changes them */
  refresh: () => void;
  signOut: () => Promise<void>;
}

const Ctx = createContext<AdminState | null>(null);
const REGION_KEY = 'umd_admin_region'; // shared with the classic admin

export function AdminProvider({ children }: { children: ReactNode }) {
  const sb = supabase();
  const [session, setSession] = useState<Session | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [regions, setRegions] = useState<Region[]>([]);
  const [settings, setSettings] = useState<Settings | null>(null);
  const [status, setStatus] = useState<Status>('loading');
  const [ownerRegion, setOwnerRegion] = useState('');
  const [tick, setTick] = useState(0);

  useEffect(() => {
    try { setOwnerRegion(localStorage.getItem(REGION_KEY) ?? ''); } catch { /* private mode */ }
    sb.auth.getSession().then(({ data }) => setSession(data.session));
    const { data } = sb.auth.onAuthStateChange((_e, s) => setSession(s));
    return () => data.subscription.unsubscribe();
  }, [sb]);

  useEffect(() => {
    if (session === null) { setStatus((s) => (s === 'loading' ? 'loading' : 'signed-out')); }
    let live = true;
    (async () => {
      const { data: { session: s } } = await sb.auth.getSession();
      if (!live) return;
      if (!s) { setStatus('signed-out'); setProfile(null); return; }
      const [{ data: p }, { data: regs }, { data: st }] = await Promise.all([
        sb.from('profiles').select('*').eq('id', s.user.id).single<Profile>(),
        sb.from('regions').select('*').order('sort').returns<Region[]>(),
        sb.from('settings').select('*').single<Settings>(),
      ]);
      if (!live) return;
      setProfile(p ?? null);
      setRegions(regs ?? []);
      setSettings(st ?? null);
      if (p?.role === 'ops') { location.replace('/go'); return; } // operations managers work from the mobile console
      setStatus(p && p.is_active && (p.role === 'admin' || p.role === 'partner') ? 'ready' : 'not-allowed');
    })();
    return () => { live = false; };
  }, [sb, session, tick]);

  const isOwner = profile?.role === 'admin';
  const region = isOwner ? ownerRegion : profile?.region ?? '';
  const setRegion = useCallback((id: string) => {
    setOwnerRegion(id);
    try { localStorage.setItem(REGION_KEY, id); } catch { /* ignore */ }
  }, []);
  const regionName = useCallback((id: string | null | undefined) => regions.find((r) => r.id === id)?.name ?? (id ? id : '—'), [regions]);

  const cr = regions.find((r) => r.id === region) ?? regions[0];
  const centre: [number, number] = cr ? [cr.center_lat, cr.center_lng] : [-30.5243, 27.3669];
  const value = useMemo<AdminState>(() => ({
    status, session, profile, regions, settings, isOwner, region, setRegion, regionName,
    regionLabel: region ? regionName(region) : 'All areas', centre, refresh: () => setTick((t) => t + 1),
    signOut: async () => { await sb.auth.signOut(); },
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }), [status, session, profile, regions, settings, isOwner, region, setRegion, regionName, sb, centre[0], centre[1]]);

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useAdmin(): AdminState {
  const v = useContext(Ctx);
  if (!v) throw new Error('useAdmin must be used inside <AdminProvider>');
  return v;
}
