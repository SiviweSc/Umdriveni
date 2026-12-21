'use client';
import { useState } from 'react';
import { useAdmin } from '@/lib/admin-context';
import { supabase } from '@/lib/supabase';
import { must, useData } from '@/lib/use-data';
import { groupShare, money2, rangeStart, splitTotals, type RangeKey } from '@/lib/money';
import type { Profile, Ride } from '@/lib/database.types';
import { ErrorNote, Loading, RangePicker, Stat } from '@/components/ui';

type Row = Pick<Ride, 'id' | 'driver_id' | 'status' | 'final_fare' | 'platform_fee' | 'partner_share' | 'driver_earnings' | 'completed_at' | 'requested_at' | 'discount_amount'>;

export default function EarningsPage() {
  const a = useAdmin();
  const [range, setRange] = useState<RangeKey>('month');
  const [pick, setPick] = useState('');
  const withShare = a.regions.filter((r) => r.partner_share_pct > 0 && (!a.region || r.id === a.region));
  const reg = withShare.find((r) => r.id === pick) ?? withShare[0];

  const { data, error, loading } = useData(async () => {
    if (!reg) return null;
    const sb = supabase();
    const [rides, drivers] = await Promise.all([
      sb.from('rides').select('id,driver_id,status,final_fare,platform_fee,partner_share,driver_earnings,completed_at,requested_at,discount_amount')
        .eq('region', reg.id).eq('is_test', false).eq('status', 'completed').gte('requested_at', rangeStart(range).toISOString())
        .order('requested_at', { ascending: false }).limit(5000).returns<Row[]>(),
      sb.from('profiles').select('id,full_name').eq('role', 'driver').eq('region', reg.id).returns<Pick<Profile, 'id' | 'full_name'>[]>(),
    ]);
    return { rides: must(rides), names: new Map(must(drivers).map((d) => [d.id, d.full_name])) };
  }, [reg?.id, range]);

  const title = a.isOwner ? 'Partner earnings' : 'My earnings';
  if (!reg) return <><h2>{title}</h2><p className="muted">No area has a partner share yet. Set one under Rates &amp; settings → Areas.</p></>;

  const t = data ? splitTotals(data.rides) : null;
  const byDriver = data ? groupShare(data.rides, (r) => r.driver_id ?? '') : [];
  const byDay = data ? groupShare(data.rides, (r) => new Date(r.completed_at ?? r.requested_at).toLocaleDateString('en-CA')).sort((x, y) => y.key.localeCompare(x.key)) : [];
  const shareLabel = a.isOwner ? 'Partner share' : 'Your share';

  return (
    <>
      <h2>{title} · {reg.name}</h2>
      <p className="muted small" style={{ margin: '-10px 0 14px' }}>
        {reg.partner_name ?? 'The partner'} earns <b>{reg.partner_share_pct}%</b> of every completed trip&apos;s fare in {reg.name}
        {a.isOwner && a.settings ? `, taken out of your ${a.settings.commission_pct}% commission` : ''}. Cancelled trips earn nothing.
      </p>
      {a.isOwner && withShare.length > 1 && (
        <div className="seg">{withShare.map((r) => <button key={r.id} className={r.id === reg.id ? 'on' : ''} onClick={() => setPick(r.id)}>{r.name}</button>)}</div>
      )}
      <RangePicker value={range} onChange={setRange} />
      <ErrorNote text={error} />
      {loading || !t ? <Loading /> : (
        <>
          <div className="cards">
            <Stat highlight label={a.isOwner ? 'Partner earned' : 'You earned'} value={money2(t.partnerShare)} />
            <Stat label="Completed trips" value={t.trips} />
            <Stat label="Total fares" value={money2(t.fares)} />
            <Stat label="Average per trip" value={t.trips ? money2(t.partnerShare / t.trips) : '—'} />
            {a.isOwner && <Stat label={`Your share after partner${t.discounts ? ' and discounts' : ''}`} value={money2(t.ownerShare)} />}
          </div>
          <div className="grid2" style={{ marginTop: 14, alignItems: 'start' }}>
            <div className="panel tablewrap" style={{ margin: 0 }}><h3>By driver</h3>
              <table><thead><tr><th>Driver</th><th>Trips</th><th>Fares</th><th>{shareLabel}</th></tr></thead><tbody>
                {byDriver.length ? byDriver.map((g) => <tr key={g.key}><td>{data!.names.get(g.key) ?? 'Driver'}</td><td>{g.trips}</td><td>{money2(g.fares)}</td><td><b>{money2(g.share)}</b></td></tr>)
                  : <tr><td colSpan={4} className="muted">No completed trips in this period.</td></tr>}
              </tbody></table></div>
            <div className="panel tablewrap" style={{ margin: 0 }}><h3>By day</h3>
              <table><thead><tr><th>Day</th><th>Trips</th><th>{shareLabel}</th></tr></thead><tbody>
                {byDay.length ? byDay.map((g) => <tr key={g.key}><td>{new Date(g.key + 'T12:00:00').toLocaleDateString('en-ZA', { weekday: 'short', day: 'numeric', month: 'short' })}</td><td>{g.trips}</td><td><b>{money2(g.share)}</b></td></tr>)
                  : <tr><td colSpan={3} className="muted">—</td></tr>}
              </tbody></table></div>
          </div>
        </>
      )}
    </>
  );
}
