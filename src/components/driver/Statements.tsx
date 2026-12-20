'use client';
import { useEffect, useState } from 'react';
import { supabase } from '@/lib/supabase';
import { money2 } from '@/lib/money';
import { addDays, balanceText, numBalance, payDayText, payOverLines, dayLabel, METHOD_LABEL, saDate, settleText, totals, weekStart, type Balance, type DriverPayment, type StatementRow } from '@/lib/statements';
import { Icon } from '@/components/Icon';
import { BankDetails } from './Bank';
import { PayProof } from './PayProof';

type View = 'day' | 'week' | 'last' | 'all';
type WaitDue = { id: string; amount: number; trip_on: string; status: 'owed' | 'collected'; collected_at: string | null; driver_share: number | null };

/**
 * The driver's statement, written so it reads top to bottom:
 *  1. Where your account stands right now (all time): what you still owe Umdriveni, or what it owes you.
 *  2. The period you picked: what riders paid → your earnings and Umdriveni's share → how the money came in → what that
 *     period adds to your account.
 *  3. Payments you've made (and any Umdriveni made to you).
 *  4. Your bank account, for Umdriveni to pay you.
 */
export function DriverStatements({ driverId, start = 'day', onClose }: { driverId: string; start?: View; onClose: () => void }) {
  const [view, setView] = useState<View>(start);
  const [rows, setRows] = useState<StatementRow[] | null>(null);
  const [bal, setBal] = useState<Balance | null>(null);
  const [pays, setPays] = useState<DriverPayment[]>([]);
  const [waits, setWaits] = useState<WaitDue[]>([]);
  const [bank, setBank] = useState(false);
  const [paying, setPaying] = useState(false);
  const [tick, setTick] = useState(0);
  const today = saDate(), mon = weekStart(today), lastMon = addDays(mon, -7);

  useEffect(() => {
    const sb = supabase();
    Promise.all([
      sb.rpc('driver_statements', { p_from: '2024-01-01', p_to: today, p_driver: driverId }),
      sb.rpc('driver_balances', { p_driver: driverId }),
      sb.from('rider_dues').select('id,amount,trip_on,status,collected_at,driver_share').eq('from_driver_id', driverId).neq('status', 'waived').order('trip_on', { ascending: false }).limit(30),
      sb.from('driver_payments').select('*').eq('driver_id', driverId).is('voided_at', null).order('paid_on', { ascending: false }).order('created_at', { ascending: false }).limit(50),
    ]).then(([s, b, w, p]) => {
      setWaits((w.data as WaitDue[] | null) ?? []);
      setRows((s.data as StatementRow[] | null) ?? []);
      setBal(((b.data as Balance[] | null) ?? []).map(numBalance)[0] ?? null);
      setPays((p.data as DriverPayment[] | null) ?? []);
    });
  }, [driverId, today, tick]);

  const range: [string, string] = view === 'day' ? [today, today] : view === 'week' ? [mon, today] : view === 'last' ? [lastMon, addDays(mon, -1)] : ['2024-01-01', today];
  const list = (rows ?? []).filter((r) => r.day >= range[0] && r.day <= range[1]).sort((a, b) => b.day.localeCompare(a.day));
  const t = totals(list);
  const title = view === 'day' ? `Today, ${dayLabel(today)}`
    : view === 'all' ? (list.length ? `All your trips since ${dayLabel(list[list.length - 1]!.day, { day: 'numeric', month: 'short', year: 'numeric' })}` : 'All your trips')
    : `${dayLabel(range[0], { weekday: 'short', day: 'numeric', month: 'short' })} – ${dayLabel(view === 'week' ? addDays(mon, 6) : range[1], { weekday: 'short', day: 'numeric', month: 'short' })}`;
  const b = bal?.balance ?? 0;
  const pct = t.fares > 0 ? Math.round((t.earnings / t.fares) * 100) : null;
  const appPaid = t.card_paid + t.wallet_paid;

  if (bank) return <BankDetails onClose={() => setBank(false)} />;
  if (paying) return <PayProof suggested={Math.max(bal?.weekly_due ?? 0, 0) || Math.max(b - (bal?.pending_amount ?? 0), 0)} min={bal?.weekly_min ?? 200} onClose={() => setPaying(false)} onSent={() => { setPaying(false); setTick((x) => x + 1); }} />;
  const pd = bal ? payDayText(bal) : null;

  return (
    <div className="overlay" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="menu statement">
        <div className="row between"><h3 style={{ fontSize: 20 }}>My statement</h3><button className="circle green" style={{ width: 38, height: 38 }} aria-label="Close" onClick={onClose}>✕</button></div>

        {!rows ? <p className="muted">Loading…</p> : (
          <>
            {/* 1. the account, all time */}
            <div className={`statement-hero ${b > 0.005 ? 'owe' : b < -0.005 ? 'owed' : 'clear'}`}>
              <div className="tiny">Your account right now</div>
              <div className="big">{balanceText(b)}</div>
              <div className="small">
                {b > 0.005 ? 'Umdriveni’s share and the change you kept for riders’ wallets, not paid yet.' : b < -0.005 ? 'From trips riders paid in the app. Umdriveni pays it into your bank account.' : 'Thank you. Nothing is outstanding.'}
                {bal?.last_payment_on && <> Last payment: {money2(Number(bal.last_payment))} on {dayLabel(bal.last_payment_on, { day: 'numeric', month: 'short' })}.</>}
              </div>
            </div>
            {bal && (bal.due_from_trips !== 0 || bal.paid_to_umdriveni > 0) && (
              <div className="stmt-sum">
                {payOverLines({ commission: bal.commission, change: bal.change_kept, appPaid: bal.card_wallet, discounts: bal.discounts, duesIn: bal.dues_collected, waitCredits: bal.wait_credits }).map((l) => (
                  <div key={l.label}><span>{l.label}</span><b>{l.sign} {money2(l.amount)}</b></div>
                ))}
                <div className="sub-total"><span>To pay over from all your trips</span><b>{money2(bal.due_from_trips)}</b></div>
                <div><span>You’ve paid</span><b className="green-t">− {money2(bal.paid_to_umdriveni)}</b></div>
                {bal.paid_to_driver > 0 && <div><span>Umdriveni paid you</span><b>+ {money2(bal.paid_to_driver)}</b></div>}
                <div className="total"><span>{b >= 0 ? 'Still to pay' : 'Umdriveni still owes you'}</span><b>{money2(Math.abs(b))}</b></div>
              </div>
            )}
            {/* the weekly rule: pay on Monday once it's R200 or more */}
            {pd && bal && (b > 0.005 || bal.pending_amount > 0) && (
              <div className={`payday ${pd.tone}`}>
                <Icon name="calendar" size={22} />
                <div className="grow"><b>{pd.title}</b><div className="small">{pd.sub}</div>
                  {bal.this_week > 0.005 && <div className="tiny" style={{ marginTop: 4 }}>This week’s trips so far add {money2(bal.this_week)}, paid next Monday.</div>}
                  {bal.pending_amount > 0 && <div className="tiny" style={{ marginTop: 4 }}>{money2(bal.pending_amount)} sent, waiting for the office to check.</div>}
                </div>
              </div>
            )}
            {(() => {
              const min = bal?.weekly_min ?? 200, left = b - (bal?.pending_amount ?? 0);
              if (left >= min - 0.004) return <button className="btn block big" style={{ marginTop: 10 }} onClick={() => setPaying(true)}><Icon name="camera" size={18} /> I&apos;ve paid · upload proof</button>;
              if (left > 0.004) return <div className="notice" style={{ marginTop: 10 }}><b>Nothing to pay yet.</b> You owe {money2(left)}. Payments are made once you owe {money2(min)} or more, so keep driving: it carries over until then.</div>;
              return null;
            })()}
            <p className="tiny muted" style={{ margin: '6px 2px 0' }}>Every Monday, pay what you owe up to Sunday (Umdriveni’s share and any change you kept for riders’ wallets) if it’s R{Math.round(bal?.weekly_min ?? 200)} or more. Less than that carries over to the next week.</p>

            {/* 2. the period */}
            <div className="seg" style={{ marginTop: 18 }}>
              {([['day', 'Today'], ['week', 'This week'], ['last', 'Last week'], ['all', 'All time']] as const).map(([k, l]) => <button key={k} className={view === k ? 'on' : ''} onClick={() => setView(k)}>{l}</button>)}
            </div>
            <h4 className="stmt-h">{title}</h4>
            {t.trips === 0 && (t.wait_credits ?? 0) > 0 && <p className="small" style={{ margin: '0 2px 8px' }}>No trips, but riders paid you {money2(t.wait_credits ?? 0)} in waiting fees (see below).</p>}
            {t.trips === 0 ? <p className="muted small">No completed trips in this period.</p> : (
              <>
                <div className="stmt-steps">
                  <div className="kv"><span><b>{t.trips} trip{t.trips === 1 ? '' : 's'}</b> · riders paid</span><b>{money2(t.fares)}</b></div>
                  <div className="kv sub"><span>Your earnings{pct != null ? ` (${pct}%)` : ''}</span><b className="green-t">{money2(t.earnings)}</b></div>
                  <div className="kv sub"><span>Umdriveni’s share</span><b>{money2(t.commission)}</b></div>
                  {t.discounts > 0 && <div className="kv sub"><span>Rider discounts (Umdriveni pays these, not you)</span><b>{money2(t.discounts)}</b></div>}
                </div>
                <div className="stmt-steps">
                  <div className="kv"><span><b>What you pay over</b></span><b /></div>
                  {payOverLines({ commission: t.commission, change: t.change_credit, appPaid, discounts: t.discounts, duesIn: t.dues_collected, waitCredits: t.wait_credits }).map((l) => (
                    <div key={l.label} className="kv"><span>{l.label}</span><b>{l.sign} {money2(l.amount)}</b></div>
                  ))}
                </div>
                <div className={`stmt-result ${t.due > 0.005 ? 'owe' : t.due < -0.005 ? 'owed' : ''}`}>
                  <span>{t.due > 0.005 ? 'To pay over for this period' : t.due < -0.005 ? 'Umdriveni owes you' : 'Nothing to settle'}</span>
                  <b>{Math.abs(t.due) >= 0.005 ? money2(Math.abs(t.due)) : ''}</b>
                </div>
                <p className="tiny muted" style={{ margin: '4px 2px 0' }}>Cash you collected: {money2(t.cash_kept)}{t.change_credit > 0 ? `, of which ${money2(t.change_credit)} was change you kept instead of giving it back (Umdriveni put it in the riders’ wallets, so it’s Umdriveni’s money)` : ''}.</p>
                <p className="tiny muted" style={{ margin: '6px 2px 0' }}>
                  How it works: you keep the cash riders pay you, then pay over Umdriveni’s share and any change you kept for riders’ wallets. When a rider pays in the app, Umdriveni has that money, so it comes off.
                </p>
                {view !== 'day' && (
                  <>
                    <h4 className="stmt-h">Day by day</h4>
                    {list.map((r) => (
                      <div key={r.day} className="kv"><span>{dayLabel(r.day)}<div className="tiny muted">{r.trips} trip{r.trips === 1 ? '' : 's'} · you earned {money2(r.earnings)}{r.change_credit > 0 ? ` · change kept ${money2(r.change_credit)}` : ''}</div></span>
                        <b className={r.due > 0 ? '' : 'green-t'}>{r.due > 0.005 ? `Pay over ${money2(r.due)}` : r.due < -0.005 ? `Owed to you ${money2(-r.due)}` : '—'}</b></div>
                    ))}
                  </>
                )}
              </>
            )}
            {view === 'day' && t.trips > 0 && <p className="small" style={{ margin: '10px 2px 0' }}><b>Today:</b> {settleText(t.due)}.</p>}

            {/* waiting fees riders put on their account (card trips): counted once the rider pays */}
            {waits.length > 0 && <>
              <h4 className="stmt-h">Waiting fees paid later</h4>
              {waits.map((w) => (
                <div key={w.id} className="kv"><span><b>Waiting fee · trip {dayLabel(w.trip_on, { day: 'numeric', month: 'short' })}</b>
                  <div className="tiny muted">{w.status === 'collected' && w.collected_at ? `Rider paid on ${new Date(w.collected_at).toLocaleDateString('en-ZA', { day: 'numeric', month: 'short', timeZone: 'Africa/Johannesburg' })} · fee ${money2(Number(w.amount))}, Umdriveni’s share ${money2(Number(w.amount) - Number(w.driver_share))}` : `${money2(Number(w.amount))} · waiting for the rider to pay (on their next trip)`}</div></span>
                  <b className={w.status === 'collected' ? 'green-t' : 'muted'}>{w.status === 'collected' ? `+ ${money2(Number(w.driver_share))}` : 'Not paid yet'}</b></div>
              ))}
              <p className="tiny muted" style={{ margin: '4px 2px 0' }}>When a card rider has no cash for waiting time, it goes on their account. You get your share as soon as they pay it, and it comes off what you pay over.</p>
            </>}

            {/* 3. payments */}
            <h4 className="stmt-h">Payments</h4>
            {pays.length ? pays.map((p) => (
              <div key={p.id} className="kv"><span><b>{p.direction === 'to_umdriveni' ? 'You paid Umdriveni' : 'Umdriveni paid you'}</b>
                <div className="tiny muted">{dayLabel(p.paid_on, { day: 'numeric', month: 'short', year: 'numeric' })} · {METHOD_LABEL[p.method]}{p.reference ? ` · ref ${p.reference}` : ''}</div>
                {p.status === 'pending' && <span className="pill amber" style={{ marginTop: 4 }}>Waiting for the office to check</span>}
                {p.status === 'rejected' && <div className="tiny red-t" style={{ marginTop: 4 }}>Not accepted: {p.reject_reason}. Please send it again.</div>}</span>
                <b className={p.status === 'confirmed' ? 'green-t' : p.status === 'rejected' ? 'muted' : ''} style={p.status === 'rejected' ? { textDecoration: 'line-through' } : undefined}>{money2(Number(p.amount))}</b></div>
            )) : <p className="muted small">No payments recorded yet.</p>}

            {/* 4. bank account */}
            <button className="bank-card" onClick={() => setBank(true)}>
              <Icon name="bank" size={22} />
              <span className="grow"><b>My bank account</b><span className="tiny">For Umdriveni to pay you. Add or change it here.</span></span>
              <span>›</span>
            </button>
          </>
        )}
      </div>
    </div>
  );
}
