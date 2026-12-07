'use client';
import Link from 'next/link';
import { useState } from 'react';
import { useAdmin } from '@/lib/admin-context';
import { supabase } from '@/lib/supabase';
import { must, useData } from '@/lib/use-data';
import { money2 } from '@/lib/money';
import { waLink } from '@/lib/util';
import { addDays, dayLabel, isSunday, saDate, settleText, statementMessage, totals, weekStart, type StatementRow } from '@/lib/statements';
import type { Profile } from '@/lib/database.types';
import { useToast } from '@/components/Toast';
import { ErrorNote, Loading, Stat } from '@/components/ui';

type Driver = Pick<Profile, 'id' | 'full_name' | 'phone' | 'region' | 'is_test'>;

/** Each driver's daily statement and the weekly recap (Mon–Sun): what they did and what's due either way. */
export default function StatementsPage() {
  const a = useAdmin();
  const toast = useToast();
  const [day, setDay] = useState(saDate());
  const [mode, setMode] = useState<'day' | 'week'>(isSunday(saDate()) ? 'week' : 'day');
  const [showTest, setShowTest] = useState(false);
  const from = mode === 'day' ? day : weekStart(day), to = mode === 'day' ? day : addDays(weekStart(day), 6);

  const { data, error, loading } = useData(async () => {
    const sb = supabase();
    let dq = sb.from('profiles').select('id,full_name,phone,region,is_test').eq('role', 'driver');
    if (a.region) dq = dq.eq('region', a.region);
    const [rows, drivers] = await Promise.all([sb.rpc('driver_statements', { p_from: from, p_to: to }), dq.returns<Driver[]>()]);
    return { rows: (must(rows) ?? []) as StatementRow[], drivers: must(drivers) };
  }, [from, to, a.region]);

  const title = mode === 'day' ? dayLabel(day, { weekday: 'long', day: 'numeric', month: 'long' }) : `the week ${dayLabel(from, { day: 'numeric', month: 'short' })} – ${dayLabel(to, { day: 'numeric', month: 'short' })}`;
  const drivers = (data?.drivers ?? []).filter((d) => showTest || !d.is_test);
  const byDriver = drivers.map((d) => ({ d, rows: (data?.rows ?? []).filter((r) => r.driver_id === d.id) }))
    .map((x) => ({ ...x, t: totals(x.rows) }))
    .sort((x, y) => y.t.trips - x.t.trips || x.d.full_name.localeCompare(y.d.full_name));
  const worked = byDriver.filter((x) => x.t.trips > 0);
  const all = totals(worked.flatMap((x) => x.rows));
  const ownerShare = all.commission - all.partner_share - all.discounts;
  const step = (n: number) => setDay(addDays(day, mode === 'day' ? n : n * 7));

  return (
    <>
      <h2>Driver statements · {a.regionLabel}</h2>
      <p className="muted small" style={{ margin: '-10px 0 14px' }}>
        What each driver did and what&apos;s due: <b>cash kept − driver earnings</b>. More than zero means the driver hands it over; less than zero means you pay the driver.
        Drivers get their statement on their phone every night at 22:00, and a weekly recap on Sunday night{a.isOwner ? ' (you get the totals)' : ''}.
      </p>
      <div className="row wrap" style={{ gap: 10, marginBottom: 12, alignItems: 'center' }}>
        <div className="seg" style={{ margin: 0 }}><button className={mode === 'day' ? 'on' : ''} onClick={() => setMode('day')}>Daily</button><button className={mode === 'week' ? 'on' : ''} onClick={() => setMode('week')}>Weekly recap</button></div>
        <button className="btn sm ghost" onClick={() => step(-1)} aria-label="Earlier">‹</button>
        <input className="input" type="date" style={{ maxWidth: 170 }} value={day} max={saDate()} onChange={(e) => e.target.value && setDay(e.target.value)} aria-label="Day" />
        <button className="btn sm ghost" onClick={() => step(1)} disabled={to >= saDate()} aria-label="Later">›</button>
        {day !== saDate() && <button className="link small" onClick={() => setDay(saDate())}>Today</button>}
        <label className="small" style={{ display: 'flex', gap: 6, alignItems: 'center', fontWeight: 700 }}><input type="checkbox" checked={showTest} onChange={(e) => setShowTest(e.target.checked)} /> Show QA test drivers</label>
      </div>
      <ErrorNote text={error} />
      {loading && !data ? <Loading /> : (
        <>
          <div className="cards">
            <Stat highlight label={all.due >= 0 ? 'Drivers hand over to you' : 'You pay drivers'} value={money2(Math.abs(all.due))} />
            <Stat label="Trips" value={all.trips} />
            <Stat label="Fares" value={money2(all.fares)} />
            <Stat label="Driver earnings" value={money2(all.earnings)} />
            {a.isOwner ? <Stat label="Your share (after partner & discounts)" value={money2(ownerShare)} /> : <Stat label="Your share (partner)" value={money2(all.partner_share)} />}
            <Stat label="Drivers who worked" value={`${worked.length} of ${drivers.length}`} />
          </div>
          <div className="panel tablewrap"><h3>Statement for {title}</h3>
            <table><thead><tr><th>Driver</th><th>Trips</th><th>Fares</th><th>Discounts</th><th>Cash kept</th><th>Card / wallet</th><th>Earned</th><th>Due</th><th>Send</th></tr></thead><tbody>
              {worked.length ? worked.map(({ d, t, rows }) => (
                <tr key={d.id}>
                  <td><Link className="link" href={`/admin/drivers/${d.id}`}><b>{d.full_name}</b></Link>{d.is_test && <span className="pill test" style={{ marginLeft: 6 }}>TEST</span>}
                    {mode === 'week' && <div className="tiny muted">{rows.length} day{rows.length === 1 ? '' : 's'} worked</div>}</td>
                  <td>{t.trips}</td>
                  <td>{money2(t.fares)}</td>
                  <td>{t.discounts ? money2(t.discounts) : '—'}</td>
                  <td>{money2(t.cash_kept)}{t.change_credit > 0 && <div className="tiny muted">incl. {money2(t.change_credit)} wallet change</div>}</td>
                  <td>{t.card_paid + t.wallet_paid ? money2(t.card_paid + t.wallet_paid) : '—'}</td>
                  <td>{money2(t.earnings)}</td>
                  <td><b className={t.due < 0 ? 'red-t' : ''}>{settleText(t.due, 'office', d.full_name.split(' ')[0])}</b></td>
                  <td>{d.phone ? <a className="btn sm wa" target="_blank" rel="noopener" href={waLink(d.phone, statementMessage(d.full_name, mode === 'day' ? dayLabel(day, { weekday: 'long', day: 'numeric', month: 'long' }) : title, t))}>WhatsApp</a>
                    : <button className="btn sm ghost" onClick={() => navigator.clipboard.writeText(statementMessage(d.full_name, title, t)).then(() => toast('Copied'))}>Copy</button>}</td>
                </tr>
              )) : <tr><td colSpan={9} className="muted">No completed trips on {title}.</td></tr>}
              {worked.length > 1 && <tr><td><b>Total</b></td><td><b>{all.trips}</b></td><td><b>{money2(all.fares)}</b></td><td>{all.discounts ? money2(all.discounts) : '—'}</td><td><b>{money2(all.cash_kept)}</b></td><td>{money2(all.card_paid + all.wallet_paid)}</td><td><b>{money2(all.earnings)}</b></td>
                <td><b>{all.due >= 0 ? `Drivers owe ${money2(all.due)}` : `You owe ${money2(-all.due)}`}</b></td><td /></tr>}
            </tbody></table>
          </div>
          {mode === 'week' && worked.length > 0 && (
            <div className="panel tablewrap"><h3>Day by day</h3>
              <table><thead><tr><th>Day</th><th>Trips</th><th>Fares</th><th>Driver earnings</th><th>Due from drivers</th></tr></thead><tbody>
                {Array.from({ length: 7 }, (_, i) => addDays(from, i)).filter((x) => x <= saDate()).map((x) => {
                  const t = totals(worked.flatMap((w) => w.rows).filter((r) => r.day === x));
                  return <tr key={x}><td>{dayLabel(x)}</td><td>{t.trips || '—'}</td><td>{t.trips ? money2(t.fares) : '—'}</td><td>{t.trips ? money2(t.earnings) : '—'}</td><td>{t.trips ? money2(t.due) : '—'}</td></tr>;
                })}
              </tbody></table>
            </div>
          )}
        </>
      )}
    </>
  );
}
