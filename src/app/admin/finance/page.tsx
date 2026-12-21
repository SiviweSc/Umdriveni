'use client';
import { useState, type FormEvent, type ReactNode } from 'react';
import { useAdmin } from '@/lib/admin-context';
import { errorText, supabase } from '@/lib/supabase';
import { must, useData } from '@/lib/use-data';
import { money2 } from '@/lib/money';
import { openPrivateFile } from '@/lib/api';
import { addDays, dayLabel, numBalance, saDate, type Balance } from '@/lib/statements';
import { EXPENSE_CATEGORIES, ENTRY_KINDS, monthLabel, periodRange, pnl, toCsv, type FinanceSummary, type MonthRow, type Period } from '@/lib/finance';
import type { Profile } from '@/lib/database.types';
import { useToast } from '@/components/Toast';
import { ErrorNote, Loading, Stat } from '@/components/ui';
import { Icon } from '@/components/Icon';
import { RecordPayment } from '../statements/Balances';

type Entry = { id: string; kind: keyof typeof ENTRY_KINDS; category: string; amount: number; entry_date: string; region: string | null; description: string | null; receipt_path: string | null; voided_at: string | null; void_reason: string | null };
type Driver = Pick<Profile, 'id' | 'full_name' | 'phone' | 'region' | 'is_test'>;

/**
 * Umdriveni's own books: what the app generated (profit and loss), money in and out, what's owed either way right now,
 * payouts to make, expenses, and a 12-month view. Test trips and QA drivers are left out everywhere.
 */
export default function FinancePage() {
  const a = useAdmin();
  const toast = useToast();
  const [period, setPeriod] = useState<Period>('this_month');
  const [custom, setCustom] = useState<[string, string]>([addDays(saDate(), -30), saDate()]);
  const [adding, setAdding] = useState<null | keyof typeof ENTRY_KINDS>(null);
  const [payFor, setPayFor] = useState<{ d: Driver; b: Balance } | null>(null);
  const [from, to] = period === 'custom' ? custom : periodRange(period, saDate());

  const { data, error, loading, reload } = useData(async () => {
    const sb = supabase();
    const [sum, months, entries, bal, drivers] = await Promise.all([
      sb.rpc('finance_summary', { p_from: from, p_to: to }),
      sb.rpc('finance_months', { p_months: 12 }),
      sb.from('finance_entries').select('*').gte('entry_date', from).lte('entry_date', to).order('entry_date', { ascending: false }).limit(500),
      sb.rpc('driver_balances'),
      sb.from('profiles').select('id,full_name,phone,region,is_test').eq('role', 'driver').eq('is_test', false),
    ]);
    const n = (o: Record<string, unknown>) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, typeof v === 'string' && /^-?\d+(\.\d+)?$/.test(v) ? Number(v) : v]));
    return {
      sum: n(must(sum) as Record<string, unknown>) as unknown as FinanceSummary,
      months: ((must(months) ?? []) as MonthRow[]).map((m) => n(m as unknown as Record<string, unknown>) as unknown as MonthRow),
      entries: ((must(entries) ?? []) as Entry[]).map((e) => ({ ...e, amount: Number(e.amount) })),
      bal: ((must(bal) ?? []) as Balance[]).map(numBalance),
      drivers: (must(drivers) ?? []) as Driver[],
    };
  }, [from, to]);

  if (!a.isOwner) return <p className="muted">Only the owner can see the business finances.</p>;
  if (error) return <ErrorNote text={error} />;
  if (loading && !data) return <Loading />;
  const s = data!.sum, p = pnl(s);
  const owedTo = data!.bal.filter((b) => b.balance < -0.004 && data!.drivers.some((d) => d.id === b.driver_id));
  const live = data!.entries.filter((e) => !e.voided_at);

  const cancel = async (e: Entry) => {
    const why = prompt(`Cancel this ${ENTRY_KINDS[e.kind].toLowerCase()} of ${money2(e.amount)}? Say why:`);
    if (!why?.trim()) return;
    const { error: er } = await supabase().from('finance_entries').update({ voided_at: new Date().toISOString(), void_reason: why.trim() }).eq('id', e.id);
    if (er) return toast(errorText(er), true);
    toast('Cancelled'); reload();
  };
  const download = () => {
    const csv = toCsv(s, data!.months, live, from, to);
    const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv' }));
    const l = document.createElement('a'); l.href = url; l.download = `umdriveni-finance-${from}-to-${to}.csv`; l.click(); URL.revokeObjectURL(url);
  };

  return (
    <>
      <h2>Business finance</h2>
      <p className="muted small" style={{ margin: '-10px 0 14px' }}>Umdriveni&apos;s own books: what the app earned, money in and out, what&apos;s owed, payouts and expenses. QA test trips are left out.</p>
      <div className="row" style={{ gap: 10, flexWrap: 'wrap', alignItems: 'center', marginBottom: 14 }}>
        <div className="seg" style={{ margin: 0 }}>
          {([['this_month', 'This month'], ['last_month', 'Last month'], ['this_year', 'This year'], ['all', 'All time'], ['custom', 'Choose dates']] as [Period, string][]).map(([k, l]) => <button key={k} className={period === k ? 'on' : ''} onClick={() => setPeriod(k)}>{l}</button>)}
        </div>
        {period === 'custom' && <><input className="input" type="date" value={custom[0]} max={custom[1]} onChange={(e) => setCustom([e.target.value, custom[1]])} style={{ width: 160 }} /><span>to</span><input className="input" type="date" value={custom[1]} min={custom[0]} max={saDate()} onChange={(e) => setCustom([custom[0], e.target.value])} style={{ width: 160 }} /></>}
        <span className="muted small">{dayLabel(from, { day: 'numeric', month: 'short', year: 'numeric' })} – {dayLabel(to, { day: 'numeric', month: 'short', year: 'numeric' })}</span>
        <button className="btn sm ghost" onClick={download}><Icon name="doc" size={15} /> Download for the accountant (CSV)</button>
      </div>

      <div className="cards">
        <Stat highlight label={p.profit < 0 ? 'Net loss' : 'Net profit'} value={p.profit < 0 ? `−${money2(-p.profit)}` : money2(p.profit)} />
        <Stat label="Rider fares (bookings)" value={money2(s.bookings)} />
        <Stat label="Umdriveni net revenue" value={money2(p.netRevenue)} />
        <Stat label="Expenses" value={money2(s.expenses)} />
        <Stat label={`Trips · riders · drivers`} value={`${s.trips} · ${s.riders} · ${s.drivers}`} />
      </div>

      <div className="grid2">
        <div className="panel"><h3>Profit and loss</h3>
          <Line label="Rider fares (bookings)" v={s.bookings} />
          <Line label="− Drivers’ earnings" v={-s.driver_earnings} />
          <Line label="= Umdriveni commission" v={s.commission} strong />
          <Line label="− Partner share (area partners)" v={-s.partner_share} />
          <Line label="− Rider discounts and invite rewards" v={-s.discounts} />
          <Line label="= Umdriveni net revenue" v={p.netRevenue} strong />
          {s.other_income > 0 && <Line label="+ Other income" v={s.other_income} />}
          <Line label="− Expenses" v={-s.expenses} />
          {Object.entries(s.expenses_by_category ?? {}).sort((x, y) => Number(y[1]) - Number(x[1])).map(([c, v]) => <Line key={c} sub label={c} v={-Number(v)} />)}
          <Line label="= Net profit" v={p.profit} strong big />
          <p className="tiny muted" style={{ marginTop: 8 }}>{p.margin == null ? '' : p.margin >= 0 ? `${p.margin}% of commission kept as profit. ` : 'Expenses are more than what the app earned in this period. '}Before tax. Card payment fees aren&apos;t included unless you add them as an expense.</p>
        </div>

        <div className="panel"><h3>Money in and out</h3>
          <Line label="Card payments received (riders paid in the app)" v={s.card_received} />
          <Line label="Received from drivers (confirmed payments)" v={s.received_from_drivers} />
          {s.other_income > 0 && <Line label="Other income" v={s.other_income} />}
          {s.capital > 0 && <Line label="Money put into the business" v={s.capital} />}
          <Line label="− Paid out to drivers" v={-s.paid_to_drivers} />
          <Line label="− Paid to area partners" v={-s.partner_payouts} />
          <Line label="− Expenses paid" v={-s.expenses} />
          {s.owner_drawings > 0 && <Line label="− Owner drawings" v={-s.owner_drawings} />}
          <Line label="= Net cash movement" v={p.cashMovement} strong />
          <p className="tiny muted" style={{ marginTop: 8 }}>Cash riders paid drivers ({money2(s.cash_by_drivers)}) stays with the drivers until they pay over Umdriveni&apos;s share.</p>
        </div>
      </div>

      <h3 style={{ margin: '18px 0 8px' }}>Owed right now</h3>
      <div className="cards">
        <Stat label="Drivers owe Umdriveni" value={money2(s.now_drivers_owe)} />
        <Stat label="Proofs of payment to check" value={money2(s.now_pending_proofs)} />
        <Stat label="Umdriveni owes drivers" value={money2(s.now_owed_to_drivers)} />
        <Stat label="Area partners’ share not paid yet" value={money2(Math.max(0, s.now_partner_owed))} />
        <Stat label="Rider wallet credit (owed to riders)" value={money2(s.now_wallet_liability)} />
      </div>

      <div className="panel tablewrap"><h3>Payouts to make</h3>
        {owedTo.length || s.now_partner_owed > 0.004 ? (
          <table><thead><tr><th>Who</th><th>Why</th><th>Amount</th><th /></tr></thead><tbody>
            {owedTo.map((b) => { const d = data!.drivers.find((x) => x.id === b.driver_id)!; return (
              <tr key={b.driver_id}><td><b>{d.full_name}</b> <span className="tiny muted">driver</span></td><td className="small">Earnings from trips riders paid in the app</td><td><b>{money2(-b.balance)}</b></td>
                <td><button className="btn sm" onClick={() => setPayFor({ d, b })}>Pay out</button></td></tr>
            ); })}
            {s.now_partner_owed > 0.004 && <tr><td><b>Area partners</b> <span className="tiny muted">{a.regions.filter((r) => r.partner_name).map((r) => r.partner_name).join(', ')}</span></td><td className="small">Partner share of commission, all time, minus payouts recorded</td><td><b>{money2(s.now_partner_owed)}</b></td>
              <td><button className="btn sm" onClick={() => setAdding('partner_payout')}>Record payout</button></td></tr>}
          </tbody></table>
        ) : <p className="muted small">Nothing to pay out right now.</p>}
      </div>

      {s.by_region?.length > 1 && (
        <div className="panel tablewrap"><h3>By area</h3>
          <table><thead><tr><th>Area</th><th>Trips</th><th>Fares</th><th>Commission</th><th>Partner share</th><th>Discounts</th><th>Umdriveni net</th></tr></thead><tbody>
            {s.by_region.map((r) => <tr key={r.region}><td>{a.regions.find((x) => x.id === r.region)?.name ?? r.region}</td><td>{r.trips}</td><td>{money2(Number(r.bookings))}</td><td>{money2(Number(r.commission))}</td><td>{money2(Number(r.partner_share))}</td><td>{money2(Number(r.discounts))}</td><td><b>{money2(Number(r.commission) - Number(r.partner_share) - Number(r.discounts))}</b></td></tr>)}
          </tbody></table>
        </div>
      )}

      <div className="panel tablewrap">
        <div className="row between" style={{ flexWrap: 'wrap', gap: 8 }}><h3 style={{ margin: 0 }}>Expenses and other entries</h3>
          <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
            <button className="btn sm" onClick={() => setAdding('expense')}>+ Expense</button>
            <button className="btn sm ghost" onClick={() => setAdding('other_income')}>+ Other income</button>
            <button className="btn sm ghost" onClick={() => setAdding('partner_payout')}>+ Partner payout</button>
            <button className="btn sm ghost" onClick={() => setAdding('owner_drawing')}>+ Owner drawing</button>
            <button className="btn sm ghost" onClick={() => setAdding('capital')}>+ Money put in</button>
          </div></div>
        <table style={{ marginTop: 10 }}><thead><tr><th>Date</th><th>Type</th><th>Category</th><th>Description</th><th>Amount</th><th>Receipt</th><th /></tr></thead><tbody>
          {data!.entries.length ? data!.entries.map((e) => (
            <tr key={e.id} style={e.voided_at ? { opacity: 0.45 } : undefined}>
              <td>{dayLabel(e.entry_date, { day: 'numeric', month: 'short' })}</td><td>{ENTRY_KINDS[e.kind]}</td><td>{e.category}</td>
              <td className="small">{e.description || '—'}{e.voided_at && <div className="tiny red-t">Cancelled: {e.void_reason}</div>}</td>
              <td><b>{money2(e.amount)}</b></td>
              <td>{e.receipt_path ? <button className="link small" onClick={() => openPrivateFile('finance-receipts', e.receipt_path!).catch((er) => toast(errorText(er), true))}>View</button> : '—'}</td>
              <td>{!e.voided_at && <button className="link small" onClick={() => cancel(e)}>Cancel</button>}</td>
            </tr>
          )) : <tr><td colSpan={7} className="muted">Nothing recorded in this period. Add expenses like data, airtime, marketing, fuel, hosting and bank fees so profit is right.</td></tr>}
        </tbody></table>
      </div>

      <div className="panel tablewrap"><h3>Last 12 months</h3>
        <table><thead><tr><th>Month</th><th>Trips</th><th>Fares</th><th>Commission</th><th>Partner</th><th>Discounts</th><th>Net revenue</th><th>Expenses</th><th>Profit</th><th>From drivers</th><th>To drivers</th></tr></thead><tbody>
          {data!.months.map((m) => (
            <tr key={m.month}><td>{monthLabel(m.month)}</td><td>{m.trips}</td><td>{money2(m.bookings)}</td><td>{money2(m.commission)}</td><td>{money2(m.partner_share)}</td><td>{money2(m.discounts)}</td>
              <td>{money2(m.net_revenue)}</td><td>{money2(m.expenses)}</td><td><b className={m.profit < 0 ? 'red-t' : ''}>{money2(m.profit)}</b></td><td>{money2(m.received_from_drivers)}</td><td>{money2(m.paid_to_drivers)}</td></tr>
          ))}
        </tbody></table>
      </div>

      {adding && <AddEntry kind={adding} partnerOwed={Math.max(0, s.now_partner_owed)} regions={a.regions.map((r) => ({ id: r.id, name: r.name }))} onClose={() => setAdding(null)} onDone={() => { setAdding(null); reload(); }} />}
      {payFor && <RecordPayment d={payFor.d} b={payFor.b} onClose={() => setPayFor(null)} onDone={() => { setPayFor(null); reload(); }} />}
    </>
  );
}

function Line({ label, v, strong, big, sub }: { label: ReactNode; v: number; strong?: boolean; big?: boolean; sub?: boolean }) {
  return <div className={`kv${sub ? ' sub' : ''}`} style={{ fontSize: big ? 17 : undefined, paddingLeft: sub ? 18 : undefined }}>
    <span style={{ fontWeight: strong ? 800 : undefined, color: sub ? 'var(--muted)' : undefined }}>{label}</span>
    <b style={{ fontWeight: strong ? 800 : 600 }} className={v < -0.004 && strong ? 'red-t' : ''}>{v < -0.004 ? `−${money2(-v)}` : money2(v)}</b>
  </div>;
}

function AddEntry({ kind, partnerOwed, regions, onClose, onDone }: { kind: keyof typeof ENTRY_KINDS; partnerOwed: number; regions: { id: string; name: string }[]; onClose: () => void; onDone: () => void }) {
  const toast = useToast();
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  async function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = Object.fromEntries(new FormData(e.currentTarget)) as Record<string, string>;
    const amount = Number(String(f.amount).replace(',', '.'));
    if (!(amount > 0)) return toast('Enter the amount', true);
    setBusy(true);
    try {
      const sb = supabase();
      let path: string | null = null;
      if (file) {
        const ext = (file.name.split('.').pop() || 'jpg').toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 5) || 'jpg';
        path = `${f.date?.slice(0, 7)}/${kind}-${Date.now()}.${ext}`;
        const up = await sb.storage.from('finance-receipts').upload(path, file, { contentType: file.type || undefined });
        if (up.error) throw up.error;
      }
      const { error } = await sb.from('finance_entries').insert({ kind, category: f.category || ENTRY_KINDS[kind], amount, entry_date: f.date, region: f.region || null, description: f.description?.trim() || null, receipt_path: path });
      if (error) throw error;
      toast('Saved'); onDone();
    } catch (er) { toast(errorText(er), true); }
    setBusy(false);
  }
  return (
    <div className="overlay" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <form className="menu stack" onSubmit={save}>
        <div className="row between"><h3 style={{ fontSize: 20 }}>Add {ENTRY_KINDS[kind].toLowerCase()}</h3><button type="button" className="circle green" style={{ width: 38, height: 38 }} aria-label="Close" onClick={onClose}>✕</button></div>
        <div className="grid2 tight">
          <div><label htmlFor="fa">Amount (R)</label><input id="fa" className="input" name="amount" inputMode="decimal" required defaultValue={kind === 'partner_payout' && partnerOwed ? partnerOwed.toFixed(2) : ''} /></div>
          <div><label htmlFor="fd">Date</label><input id="fd" className="input" type="date" name="date" max={saDate()} defaultValue={saDate()} required /></div>
        </div>
        {kind === 'expense' && <div><label htmlFor="fc">Category</label><select id="fc" className="input" name="category" defaultValue="Data and airtime">{EXPENSE_CATEGORIES.map((c) => <option key={c}>{c}</option>)}</select></div>}
        {(kind === 'partner_payout' || kind === 'expense') && regions.length > 1 && <div><label htmlFor="fr">Area (optional)</label><select id="fr" className="input" name="region" defaultValue=""><option value="">All areas</option>{regions.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}</select></div>}
        <div><label htmlFor="fx">Description</label><input id="fx" className="input" name="description" maxLength={200} placeholder={kind === 'expense' ? 'e.g. Facebook ads for December' : kind === 'partner_payout' ? 'e.g. TT Mantutle share for November' : ''} /></div>
        <label className={`upload${file ? ' done' : ''}`}><span className="ic"><Icon name={file ? 'check' : 'doc'} /></span><span className="grow"><b>{file ? 'Receipt added' : 'Add a receipt or invoice (optional)'}</b><span className="tiny muted">{file ? file.name : 'Photo or PDF'}</span></span>
          <input type="file" accept="image/*,application/pdf" hidden onChange={(e) => setFile(e.target.files?.[0] ?? null)} /></label>
        <button className="btn block big" disabled={busy}>{busy ? 'Saving…' : 'Save'}</button>
      </form>
    </div>
  );
}
