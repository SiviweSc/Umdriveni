'use client';
import Link from 'next/link';
import { useState, type FormEvent } from 'react';
import { useAdmin } from '@/lib/admin-context';
import { errorText, supabase } from '@/lib/supabase';
import { must, useData } from '@/lib/use-data';
import { money2 } from '@/lib/money';
import { waLink } from '@/lib/util';
import { balanceText, numBalance, dayLabel, METHOD_LABEL, payDayText, saDate, statementMessage, totals, type Balance, type DriverPayment, type StatementRow } from '@/lib/statements';
import type { Profile } from '@/lib/database.types';
import { useToast } from '@/components/Toast';
import { ErrorNote, Loading, Stat } from '@/components/ui';
import { Icon } from '@/components/Icon';
import { openPrivateFile } from '@/lib/api';

type Driver = Pick<Profile, 'id' | 'full_name' | 'phone' | 'region' | 'is_test'>;
type BankStatus = { driver_id: string; bank_name: string; last4: string; verified: boolean };

/**
 * All time: for every driver, Umdriveni's share from their trips, what they've paid, and what's still owed.
 * Record a payment here when a driver pays (or when you pay a driver); it updates their statement straight away.
 */
export function Balances({ drivers, showTest }: { drivers: Driver[]; showTest: boolean }) {
  const a = useAdmin();
  const toast = useToast();
  const [payFor, setPayFor] = useState<{ d: Driver; b: Balance } | null>(null);

  const { data, error, loading, reload } = useData(async () => {
    const sb = supabase();
    const [bal, bank, pays, cfg] = await Promise.all([
      sb.rpc('driver_balances'),
      sb.rpc('driver_bank_status'),
      sb.from('driver_payments').select('*').order('paid_on', { ascending: false }).order('created_at', { ascending: false }).limit(200),
      sb.from('settings').select('weekly_pay_min,pay_bank_details').eq('id', 1).maybeSingle(),
    ]);
    return {
      bal: new Map(((must(bal) ?? []) as Balance[]).map(numBalance).map((b) => [b.driver_id, b])),
      bank: new Map(((must(bank) ?? []) as BankStatus[]).map((b) => [b.driver_id, b])),
      pays: (must(pays) ?? []) as DriverPayment[],
      cfg: (must(cfg) ?? { weekly_pay_min: 200, pay_bank_details: null }) as { weekly_pay_min: number; pay_bank_details: string | null },
    };
  }, []);

  if (loading && !data) return <Loading />;
  if (error) return <ErrorNote text={error} />;
  const ids = new Set(drivers.map((d) => d.id));
  const rows = drivers.filter((d) => showTest || !d.is_test).map((d) => ({ d, b: data!.bal.get(d.id) }))
    .filter((x): x is { d: Driver; b: Balance } => !!x.b && (x.b.trips > 0 || x.b.paid_to_umdriveni > 0 || x.b.paid_to_driver > 0))
    .sort((x, y) => y.b.balance - x.b.balance);
  const sum = (f: (b: Balance) => number) => rows.reduce((s, x) => s + f(x.b), 0);
  const owedToYou = sum((b) => Math.max(0, b.balance)), youOwe = sum((b) => Math.max(0, -b.balance));
  const shareAll = sum((b) => b.commission), mine = sum((b) => b.commission - b.partner_share - b.discounts);
  const paid = sum((b) => b.paid_to_umdriveni);
  const name = (id: string) => drivers.find((d) => d.id === id)?.full_name ?? 'Driver';
  const pays = data!.pays.filter((p) => ids.has(p.driver_id) && (showTest || !drivers.find((d) => d.id === p.driver_id)?.is_test));

  const pending = pays.filter((p) => p.status === 'pending' && !p.voided_at);
  const overdue = rows.filter((x) => x.b.pay_state === 'overdue' || x.b.pay_state === 'due_today');
  const review = async (p: DriverPayment, ok: boolean) => {
    let amount: number | null = null, reason: string | null = null;
    if (ok) {
      const v = prompt(`Confirm ${name(p.driver_id)}'s payment. Check it's in the bank first. Amount received (R):`, Number(p.amount).toFixed(2));
      if (v == null) return;
      amount = Number(v.replace(',', '.'));
      if (!(amount > 0)) return toast('Enter the amount received', true);
    } else {
      reason = prompt(`Why isn't ${name(p.driver_id)}'s proof accepted? They'll see this. (e.g. "Not in our bank account yet" or "Amount doesn't match")`);
      if (!reason?.trim()) return;
    }
    const { error: e } = await supabase().rpc('review_driver_payment', { p_id: p.id, p_ok: ok, p_reason: reason, p_amount: amount });
    if (e) return toast(errorText(e), true);
    toast(ok ? 'Confirmed. The driver is told.' : 'Rejected. The driver is told why.'); reload();
  };
  const proof = (p: DriverPayment) => p.proof_path && <button className="link small" onClick={() => openPrivateFile('driver-pop', p.proof_path!).catch((er) => toast(errorText(er), true))}>View proof</button>;

  const voidPay = async (p: DriverPayment) => {
    const why = prompt(`Cancel the ${money2(Number(p.amount))} payment from ${name(p.driver_id)}? Say why (for example "entered twice"):`);
    if (!why?.trim()) return;
    const { error: e } = await supabase().rpc('void_driver_payment', { p_id: p.id, p_reason: why.trim() });
    if (e) return toast(errorText(e), true);
    toast('Payment cancelled'); reload();
  };

  return (
    <>
      <div className="cards">
        <Stat highlight label="Drivers still owe you" value={money2(owedToYou)} />
        <Stat label="Share paid to you so far" value={money2(paid)} />
        <Stat label="Umdriveni share, all trips" value={money2(shareAll)} />
        {a.isOwner ? <Stat label="Your share all time (after partner & discounts)" value={money2(mine)} /> : <Stat label="Partner share all time" value={money2(sum((b) => b.partner_share))} />}
        {youOwe > 0.005 && <Stat label="You owe drivers (app-paid trips)" value={money2(youOwe)} />}
        <Stat label={`Not paid this Monday (${overdue.length})`} value={money2(overdue.reduce((t, x) => t + x.b.weekly_due, 0))} />
      </div>

      {pending.length > 0 && (
        <div className="panel tablewrap" style={{ borderColor: '#F0D39A' }}><h3>Proof of payment to check <span className="pill amber">{pending.length}</span></h3>
          <p className="tiny muted" style={{ margin: '-4px 0 10px' }}>Check each one is in the Umdriveni bank account, then confirm it. It only counts towards what the driver owes once confirmed.</p>
          <table><thead><tr><th>Sent</th><th>Driver</th><th>Amount</th><th>Paid on</th><th>How</th><th>Reference</th><th>Proof</th><th /></tr></thead><tbody>
            {pending.map((p) => (
              <tr key={p.id}>
                <td className="small">{new Date(p.created_at).toLocaleString('en-ZA', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}</td>
                <td><b>{name(p.driver_id)}</b></td>
                <td><b>{money2(Number(p.amount))}</b></td>
                <td>{dayLabel(p.paid_on, { day: 'numeric', month: 'short' })}</td>
                <td className="small">{METHOD_LABEL[p.method]}</td>
                <td className="small">{p.reference || '—'}</td>
                <td>{proof(p) || <span className="muted">none</span>}</td>
                <td><div className="row" style={{ gap: 6 }}><button className="btn sm" onClick={() => review(p, true)}>Confirm</button><button className="btn sm ghost" onClick={() => review(p, false)}>Reject</button></div></td>
              </tr>
            ))}
          </tbody></table>
        </div>
      )}

      <div className="panel tablewrap"><h3>Each driver’s account, all time</h3>
        <p className="tiny muted" style={{ margin: '-4px 0 10px' }}>To pay over = Umdriveni’s share + change the driver kept that went into riders’ wallets − what riders paid in the app − rider discounts. Still owed = that − what they’ve paid (+ anything you paid them).</p>
        <table><thead><tr><th>Driver</th><th>Trips</th><th>Riders paid</th><th>Driver earned</th><th>Umdriveni share</th><th>Change kept (wallets)</th><th>To pay over</th><th>Share paid</th><th>Still owed</th><th>This Monday</th><th>Last payment</th><th>Bank</th><th /></tr></thead><tbody>
          {rows.length ? rows.map(({ d, b }) => {
            const bk = data!.bank.get(d.id);
            const msg = statementMessage(d.full_name, 'all your trips so far', { ...totals([]), trips: b.trips, fares: b.fares, earnings: b.earnings, commission: b.commission, cash_kept: b.cash_kept, card_paid: b.card_wallet, due: b.due_from_trips, discounts: b.discounts, change_credit: b.change_kept }, b);
            return (
              <tr key={d.id}>
                <td><Link className="link" href={`/admin/drivers/${d.id}`}><b>{d.full_name}</b></Link>{d.is_test && <span className="pill test" style={{ marginLeft: 6 }}>TEST</span>}
                  {b.first_trip && <div className="tiny muted">since {dayLabel(b.first_trip, { day: 'numeric', month: 'short' })}</div>}</td>
                <td>{b.trips}</td>
                <td>{money2(b.fares)}</td>
                <td>{money2(b.earnings)}</td>
                <td>{money2(b.commission)}</td>
                <td>{b.change_kept > 0.004 ? money2(b.change_kept) : '—'}</td>
                <td>{money2(b.due_from_trips)}{(b.card_wallet > 0.004 || b.discounts > 0.004) && <div className="tiny muted">after {[b.card_wallet > 0.004 && `${money2(b.card_wallet)} paid in app`, b.discounts > 0.004 && `${money2(b.discounts)} discounts`].filter(Boolean).join(', ')}</div>}</td>
                <td className="green-t">{b.paid_to_umdriveni ? money2(b.paid_to_umdriveni) : '—'}{b.paid_to_driver > 0 && <div className="tiny muted">you paid them {money2(b.paid_to_driver)}</div>}</td>
                <td><b className={b.balance < -0.005 ? 'red-t' : ''}>{Math.abs(b.balance) < 0.005 ? <span className="pill green">Paid up</span> : b.balance > 0 ? money2(b.balance) : `You owe ${money2(-b.balance)}`}</b></td>
                <td className="small">{(() => { const pd = payDayText(b, 'office'); return <><span className={`pill ${pd.tone === 'late' ? 'red' : pd.tone === 'due' ? 'amber' : pd.tone === 'ok' ? 'green' : ''}`}>{pd.title}</span>{b.this_week > 0.005 && <div className="tiny muted">+{money2(b.this_week)} this week</div>}</>; })()}</td>
                <td className="small">{b.last_payment_on ? <>{money2(Number(b.last_payment))}<div className="tiny muted">{dayLabel(b.last_payment_on, { day: 'numeric', month: 'short' })}</div></> : <span className="muted">None yet</span>}</td>
                <td className="small">{bk ? <>{bk.bank_name} ••{bk.last4}<div className="tiny">{bk.verified ? <span className="green-t">checked</span> : <span className="amber-t">not checked</span>}</div></> : <span className="muted">Not added</span>}</td>
                <td><div className="row" style={{ gap: 6 }}>
                  <button className="btn sm" onClick={() => setPayFor({ d, b })}>Record payment</button>
                  {d.phone && <a className="btn sm wa" target="_blank" rel="noopener" href={waLink(d.phone, msg)}>WhatsApp</a>}
                </div></td>
              </tr>
            );
          }) : <tr><td colSpan={13} className="muted">No completed trips yet.</td></tr>}
        </tbody></table>
      </div>

      <div className="panel tablewrap"><h3>Payments recorded</h3>
        <table><thead><tr><th>Date</th><th>Driver</th><th>What</th><th>Amount</th><th>How</th><th>Reference</th><th>Status</th><th /></tr></thead><tbody>
          {pays.length ? pays.map((p) => (
            <tr key={p.id} style={p.voided_at ? { opacity: 0.5 } : undefined}>
              <td>{dayLabel(p.paid_on, { day: 'numeric', month: 'short', year: 'numeric' })}</td>
              <td>{name(p.driver_id)}</td>
              <td>{p.direction === 'to_umdriveni' ? 'Driver paid Umdriveni' : 'Umdriveni paid the driver'}{p.voided_at && <div className="tiny red-t">Cancelled: {p.void_reason}</div>}</td>
              <td><b>{money2(Number(p.amount))}</b></td>
              <td>{METHOD_LABEL[p.method]}</td>
              <td className="small">{p.reference || '—'}{p.note && <div className="tiny muted">{p.note}</div>}</td>
              <td className="small">{p.status === 'pending' ? <span className="pill amber">To check</span> : p.status === 'rejected' ? <><span className="pill red">Rejected</span><div className="tiny muted">{p.reject_reason}</div></> : <span className="pill green">Confirmed</span>}<div>{proof(p)}</div></td>
              <td>{!p.voided_at && a.isOwner && <button className="link small" onClick={() => voidPay(p)}>Cancel</button>}</td>
            </tr>
          )) : <tr><td colSpan={8} className="muted">No payments yet. When a driver pays you their share, tap <b>Record payment</b> next to their name.</td></tr>}
        </tbody></table>
      </div>

      <PayRule min={Number(data!.cfg.weekly_pay_min)} bank={data!.cfg.pay_bank_details} canEdit={a.isOwner} onSaved={reload} />

      {payFor && <RecordPayment d={payFor.d} b={payFor.b} onClose={() => setPayFor(null)} onDone={() => { setPayFor(null); reload(); }} />}
    </>
  );
}

export function RecordPayment({ d, b, onClose, onDone }: { d: Driver; b: Balance; onClose: () => void; onDone: () => void }) {
  const toast = useToast();
  const [dir, setDir] = useState<'to_umdriveni' | 'to_driver'>(b.balance < -0.005 ? 'to_driver' : 'to_umdriveni');
  const [busy, setBusy] = useState(false);
  const [bank, setBank] = useState<null | { account_holder: string; bank_name: string; account_number: string; branch_code: string | null; account_type: string; verified_at: string | null; proof_path: string | null } | 'none'>(null);
  const first = d.full_name.split(' ')[0];
  const suggested = dir === 'to_umdriveni' ? Math.max(0, b.balance) : Math.max(0, -b.balance);

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = Object.fromEntries(new FormData(e.currentTarget)) as Record<string, string>;
    const amount = Number(String(f.amount).replace(',', '.'));
    if (!(amount > 0)) return toast('Enter the amount', true);
    if (dir === 'to_umdriveni' && b.balance > 0 && amount > b.balance + 0.005 && !confirm(`${money2(amount)} is more than the ${money2(b.balance)} ${first} owes. The extra will show as credit. Record it?`)) return;
    setBusy(true);
    const { error } = await supabase().rpc('record_driver_payment', { p_driver: d.id, p_direction: dir, p_amount: amount, p_method: f.method, p_paid_on: f.date, p_reference: f.ref, p_note: f.note });
    setBusy(false);
    if (error) return toast(errorText(error), true);
    toast(`Recorded. ${first} gets a notification and it shows on their statement.`);
    onDone();
  }
  const showBank = async () => {
    const { data, error } = await supabase().rpc('driver_bank_account', { p_driver: d.id });
    if (error) return toast(errorText(error), true);
    setBank(((data as NonNullable<typeof bank>[] | null) ?? [])[0] ?? 'none');
  };

  return (
    <div className="overlay" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <form className="menu stack" onSubmit={submit}>
        <div className="row between"><h3 style={{ fontSize: 20 }}>Record a payment · {d.full_name}</h3><button type="button" className="circle green" style={{ width: 38, height: 38 }} aria-label="Close" onClick={onClose}>✕</button></div>
        <div className={`statement-hero ${b.balance > 0.005 ? 'owe' : b.balance < -0.005 ? 'owed' : 'clear'}`} style={{ margin: 0 }}>
          <div className="tiny">Right now</div><div className="big" style={{ fontSize: 20 }}>{balanceText(b.balance, 'office', first)}</div>
        </div>
        <div className="seg" style={{ margin: 0 }}>
          <button type="button" className={dir === 'to_umdriveni' ? 'on' : ''} onClick={() => setDir('to_umdriveni')}>{first} paid Umdriveni</button>
          <button type="button" className={dir === 'to_driver' ? 'on' : ''} onClick={() => setDir('to_driver')}>Umdriveni paid {first}</button>
        </div>
        <div className="grid2 tight">
          <div><label htmlFor="pa">Amount (R)</label><input id="pa" key={dir} className="input" name="amount" inputMode="decimal" required defaultValue={suggested ? suggested.toFixed(2) : ''} /></div>
          <div><label htmlFor="pd">Date paid</label><input id="pd" className="input" type="date" name="date" max={saDate()} defaultValue={saDate()} required /></div>
        </div>
        <div><label htmlFor="pm">How</label><select id="pm" className="input" name="method" defaultValue={dir === 'to_driver' ? 'eft' : 'eft'}>
          {Object.entries(METHOD_LABEL).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></div>
        <div><label htmlFor="pr">Reference (optional)</label><input id="pr" className="input" name="ref" maxLength={80} placeholder="e.g. bank reference or receipt number" /></div>
        <div><label htmlFor="pn">Note (optional)</label><input id="pn" className="input" name="note" maxLength={300} /></div>
        {dir === 'to_driver' && (bank === null
          ? <button type="button" className="btn ghost block" onClick={showBank}><Icon name="bank" size={17} /> Show {first}’s bank details</button>
          : bank === 'none' ? <div className="notice">{first} hasn’t added bank details yet. Ask them to add them in the driver app (My statement &amp; payments → My bank account).</div>
          : <div className="stmt-sum">
              <div><span>Account holder</span><b>{bank.account_holder}</b></div>
              <div><span>Bank</span><b>{bank.bank_name}</b></div>
              <div><span>Account number</span><b>{bank.account_number}</b></div>
              {bank.branch_code && <div><span>Branch code</span><b>{bank.branch_code}</b></div>}
              <div><span>Type</span><b style={{ textTransform: 'capitalize' }}>{bank.account_type}</b></div>
              <div><span>Checked</span><b>{bank.verified_at ? 'Yes' : <span className="amber-t">Not yet: check before paying</span>}</b></div>
            </div>)}
        <button className="btn block big" disabled={busy}>{busy ? 'Saving…' : 'Record payment'}</button>
        <p className="tiny muted" style={{ margin: 0 }}>This only records the payment, it doesn&apos;t move money. {first} gets a notification and it shows on their statement.</p>
      </form>
    </div>
  );
}

/** The weekly rule and the account drivers pay into (shown to drivers when they upload proof). */
function PayRule({ min, bank, canEdit, onSaved }: { min: number; bank: string | null; canEdit: boolean; onSaved: () => void }) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  async function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = Object.fromEntries(new FormData(e.currentTarget)) as Record<string, string>;
    const m = Number(f.min);
    if (!(m >= 0 && m <= 5000)) return toast('Enter an amount from R0 to R5000', true);
    setBusy(true);
    const { error } = await supabase().from('settings').update({ weekly_pay_min: m, pay_bank_details: (f.bank ?? '').trim() || null }).eq('id', 1);
    setBusy(false);
    if (error) return toast(errorText(error), true);
    toast('Saved'); onSaved();
  }
  return (
    <div className="panel"><h3>Weekly payment rule</h3>
      <p className="small muted" style={{ marginTop: -6 }}>Every Monday, each driver pays Umdriveni’s share up to Sunday if it’s at least the amount below; less carries over to the next week. Drivers get a reminder on Monday at 07:00 and 17:00, and you get a list on Tuesday morning of anyone who didn’t pay.</p>
      <form className="stack" onSubmit={save}>
        <div><label htmlFor="wm">Pay on Monday when they owe at least (R)</label><input id="wm" className="input" name="min" type="number" min={0} max={5000} step={10} defaultValue={min} style={{ maxWidth: 160 }} disabled={!canEdit} /></div>
        <div><label htmlFor="wb">Umdriveni bank account for drivers to pay into</label>
          <textarea id="wb" className="input" name="bank" rows={4} maxLength={400} defaultValue={bank ?? ''} disabled={!canEdit} placeholder={'Umdriveni (Pty) Ltd\nFNB · Account 62xxxxxxx · Branch 250655\nReference: your name'} /></div>
        {canEdit && <div><button className="btn" disabled={busy}>{busy ? 'Saving…' : 'Save'}</button></div>}
      </form>
    </div>
  );
}
