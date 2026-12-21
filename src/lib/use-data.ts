'use client';
import { useEffect, useState, type DependencyList } from 'react';
import { errorText } from './supabase';

/** Load data when the inputs change; ignores answers that arrive after the inputs changed again. */
export function useData<T>(load: () => Promise<T>, deps: DependencyList): { data: T | undefined; error: string; loading: boolean; reload: () => void } {
  const [data, setData] = useState<T>();
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [tick, setTick] = useState(0);
  useEffect(() => {
    let live = true;
    setLoading(true); setError('');
    load().then((d) => { if (live) { setData(d); setLoading(false); } })
      .catch((e: unknown) => { if (live) { setError(errorText(e)); setLoading(false); } });
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, tick]);
  return { data, error, loading, reload: () => setTick((t) => t + 1) };
}

/** Throw a Supabase error so useData shows it. */
export function must<T>(res: { data: T | null; error: unknown }): T {
  if (res.error) throw res.error;
  return res.data as T;
}
