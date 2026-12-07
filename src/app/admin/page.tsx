'use client';
import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { useEffect } from 'react';
import { useAdmin } from '@/lib/admin-context';
import { supabase } from '@/lib/supabase';
import { must, useData } from '@/lib/use-data';
import { cashKept, money2, rangeStart, splitTotals, type RangeKey } from '@/lib/money';
import type { DriverStatus, Profile, Ride } from '@/lib/database.types';
import { ErrorNote, Loading, RangePicker, Stat } from '@/components/ui';

export default function OverviewPage() {
  const a = useAdmin();
  const router = useRouter();
  const [range, setRange] = useState<RangeKey>('1');
  useEffect(() => { if (!a.isOwner) router.replace('/admin/earnings'); }, [a.isOwner, router]);

  const { data, error, loading } = useData(async () => {
    const sb = supabase();
    let q = sb.from('rides').select('*').eq('is_test', false).gte('requested_at', rangeStart(range).toISOString());
    if (a.region) q = q.eq('region', a.region);
    const [rides, people, online] = await Promise.all([
      q.limit(10000).returns<Ride[]>(),
      sb.from('profiles').select('id,full_name,role,region,is_test').returns<Pick<Profile, 'id' | 'full_name' | 'role' | 'region' | 'is_test'>[]>(),
      sb.from('driver_status').select('*').eq('online', true).returns<DriverStatus[]>(),
    ]);
    return { rides: must(rides), people: must(people), online: must(online) };
  }, [range, a.region]);

  if (!a.isOwner) return null;
  const pct = a.settings?.commission_pct ?? 25;
  const body = (() => {
    if (loading || !data) return <Loading />;
    const t = splitTotals(data.rides);
    const names = new Map(data.people.map((p) => [p.id, p.full_name]));
    const drivers = new Set(data.people.filter((p) => p.role === 'driver' && (!a.region || p.region === a.region)).map((p) => p.id));
    const done = data.rides.filter((r) => r.status === 'completed');
    const settle = new Map<string, { trips: number; cash: number; change: number; earn: number }>();
    for (const r of done) {
      if (!r.driver_id) continue;
      const s = settle.get(r.driver_id) ?? { trips: 0, cash: 0, change: 0, earn: 0 };
      s.trips++; s.cash += cashKept(r); s.change += Number(r.change_credit ?? 0); s.earn += Number(r.driver_earnings ?? 0);
      settle.set(r.driver_id, s);
    }
    const rated = done.filter((r) => r.rider_rating);
    return (
      <>
        <div className="cards">
          <Stat highlight label={`Your share (${pct}%${t.partnerShare ? ' less partner share' : ''}${t.discounts ? ' less discounts' : ''})`} value={money2(t.ownerShare)} />
          {t.partnerShare > 0 && <Stat label="Partner share" value={money2(t.partnerShare)} />}
          {t.discounts > 0 && <Stat label="Rider discounts (from your share)" value={money2(t.discounts)} />}
          <Stat label="Total fares" value={money2(t.fares)} />
          <Stat label="Driver earnings" value={money2(t.driverEarnings)} />
          <Stat label="Completed trips" value={t.trips} />
          <Stat label="Cancelled" value={data.rides.filter((r) => r.status === 'cancelled').length} />
          <Stat label="Drivers online" value={data.online.filter((d) => drivers.has(d.driver_id) && !d.is_test).length} />
          <Stat label="Registered riders" value={data.people.filter((p) => p.role === 'rider' && !p.is_test).length} />
          <Stat label="Avg rating" value={rated.length ? (rated.reduce((s, r) => s + Number(r.rider_rating), 0) / rated.length).toFixed(1) + '★' : '—'} />
        </div>
        <div className="panel"><h3>Settling up with drivers</h3>
          <p className="small muted" style={{ margin: '-6px 0 12px' }}>Drivers keep the cash they collect. <b>Cash kept − driver earnings</b> is what a driver hands over; a negative number means you pay the driver. Rider discounts are already in this: the rider paid less cash, so the driver hands over less.</p>
          <div className="tablewrap"><table><thead><tr><th>Driver</th><th>Trips</th><th>Cash kept</th><th>…of which wallet change</th><th>Driver earnings</th><th>Balance</th></tr></thead><tbody>
            {settle.size ? [...settle].map(([id, s]) => { const bal = s.cash - s.earn; return (
              <tr key={id}><td>{names.get(id) ?? '—'}</td><td>{s.trips}</td><td>{money2(s.cash)}</td><td>{s.change ? money2(s.change) : '—'}</td><td>{money2(s.earn)}</td>
                <td><b>{bal >= 0 ? `Driver owes you ${money2(bal)}` : `You owe driver ${money2(-bal)}`}</b></td></tr>); })
              : <tr><td colSpan={6} className="muted">No completed trips in this period.</td></tr>}
          </tbody></table></div></div>
      </>
    );
  })();

  return (
    <>
      <h2>Overview · {a.regionLabel}</h2>
      <RangePicker value={range} onChange={setRange} />
      <ErrorNote text={error} />
      {body}
    </>
  );
}
