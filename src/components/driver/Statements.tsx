'use client';
import { useEffect, useState } from 'react';
import { supabase } from '@/lib/supabase';
import { money2 } from '@/lib/money';
import { addDays, dayLabel, saDate, settleText, totals, weekStart, type StatementRow } from '@/lib/statements';

type View = 'day' | 'week' | 'last';

/** The driver's statements: today, this week (Mon–Sun) and last week, with what's due either way. */
export function DriverStatements({ driverId, start = 'day', onClose }: { driverId: string; start?: View; onClose: () => void }) {
  const [view, setView] = useState<View>(start);
  const [rows, setRows] = useState<StatementRow[] | null>(null);
  const today = saDate(), mon = weekStart(today), lastMon = addDays(mon, -7);

  useEffect(() => {
    supabase().rpc('driver_statements', { p_from: lastMon, p_to: today, p_driver: driverId })
      .then(({ data }) => setRows((data as StatementRow[] | null) ?? []));
  }, [driverId, lastMon, today]);

  const range = view === 'day' ? [today, today] : view === 'week' ? [mon, today] : [lastMon, addDays(mon, -1)];
  const list = (rows ?? []).filter((r) => r.day >= range[0]! && r.day <= range[1]!).sort((a, b) => b.day.localeCompare(a.day));
  const t = totals(list);
  const title = view === 'day' ? `Today · ${dayLabel(today)}` : `${dayLabel(range[0]!, { day: 'numeric', month: 'short' })} – ${dayLabel(view === 'week' ? addDays(mon, 6) : range[1]!, { day: 'numeric', month: 'short' })}`;

  return (
    <div className="overlay" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="menu">
        <div className="row between"><h3 style={{ fontSize: 20 }}>My statements</h3><button className="circle green" style={{ width: 38, height: 38 }} aria-label="Close" onClick={onClose}>✕</button></div>
        <div className="seg" style={{ marginTop: 10 }}>
          {([['day', 'Today'], ['week', 'This week'], ['last', 'Last week']] as const).map(([k, l]) => <button key={k} className={view === k ? 'on' : ''} onClick={() => setView(k)}>{l}</button>)}
        </div>
        {!rows ? <p className="muted">Loading…</p> : (
          <>
            <div className={`statement-hero ${t.due > 0.005 ? 'owe' : t.due < -0.005 ? 'owed' : ''}`}>
              <div className="tiny">{title}</div>
              <div className="big">{settleText(t.due)}</div>
              <div className="small">{t.trips} trip{t.trips === 1 ? '' : 's'} · you earned {money2(t.earnings)}</div>
            </div>
            <div className="kv"><span>Fares</span><b>{money2(t.fares)}</b></div>
            {t.discounts > 0 && <div className="kv"><span>Rider discounts (paid by Umdriveni)</span><b>{money2(t.discounts)}</b></div>}
            <div className="kv"><span>Cash you kept{t.change_credit ? <div className="tiny muted">incl. {money2(t.change_credit)} change put in riders&apos; wallets</div> : null}</span><b>{money2(t.cash_kept)}</b></div>
            {(t.card_paid > 0 || t.wallet_paid > 0) && <div className="kv"><span>Paid to Umdriveni by card or wallet</span><b>{money2(t.card_paid + t.wallet_paid)}</b></div>}
            <div className="kv"><span>Umdriveni commission</span><b>{money2(t.commission)}</b></div>
            <div className="kv"><span><b>You earned</b></span><b>{money2(t.earnings)}</b></div>
            <p className="tiny muted" style={{ margin: '8px 2px 0' }}>What&apos;s due = cash you kept − what you earned. If it&apos;s more than zero you hand it over to Umdriveni; if it&apos;s less, Umdriveni pays you.</p>
            {view !== 'day' && (
              <>
                <h4 style={{ margin: '16px 0 6px' }}>Day by day</h4>
                {list.length ? list.map((r) => (
                  <div key={r.day} className="kv"><span>{dayLabel(r.day)}<div className="tiny muted">{r.trips} trip{r.trips === 1 ? '' : 's'} · earned {money2(r.earnings)}</div></span>
                    <b className={r.due > 0 ? '' : 'green-t'}>{r.due > 0 ? `Hand over ${money2(r.due)}` : r.due < 0 ? `Owed ${money2(-r.due)}` : '—'}</b></div>
                )) : <p className="muted small">No trips this week.</p>}
              </>
            )}
          </>
        )}
      </div>
    </div>
  );
}
