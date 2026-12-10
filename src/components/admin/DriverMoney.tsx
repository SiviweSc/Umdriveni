'use client';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { errorText, supabase } from '@/lib/supabase';
import { openPrivateFile } from '@/lib/api';
import { money2 } from '@/lib/money';
import { balanceText, numBalance, dayLabel, type Balance } from '@/lib/statements';
import { useToast } from '@/components/Toast';

type Bank = { account_holder: string; bank_name: string; account_number: string; branch_code: string | null; account_type: string; proof_path: string | null; updated_at: string; verified_at: string | null };

/** On a driver's page: where their account stands (all time) and their bank details (full details only on request, and logged). */
export function DriverMoney({ driverId, first, isOwner }: { driverId: string; first: string; isOwner: boolean }) {
  const toast = useToast();
  const [b, setB] = useState<Balance | null>(null);
  const [has, setHas] = useState<{ bank_name: string; last4: string; verified: boolean } | null | undefined>(undefined);
  const [bank, setBank] = useState<Bank | null>(null);
  const load = () => {
    const sb = supabase();
    sb.rpc('driver_balances', { p_driver: driverId }).then(({ data }) => setB(((data as Balance[] | null) ?? []).map(numBalance)[0] ?? null));
    sb.rpc('driver_bank_status').then(({ data }) => setHas(((data as { driver_id: string; bank_name: string; last4: string; verified: boolean }[] | null) ?? []).find((x) => x.driver_id === driverId) ?? null));
  };
  useEffect(load, [driverId]);
  const show = async () => {
    const { data, error } = await supabase().rpc('driver_bank_account', { p_driver: driverId });
    if (error) return toast(errorText(error), true);
    setBank(((data as Bank[] | null) ?? [])[0] ?? null);
  };
  const verify = async () => {
    const { error } = await supabase().rpc('verify_bank_account', { p_driver: driverId });
    if (error) return toast(errorText(error), true);
    toast('Marked as checked'); setBank(null); load();
  };
  return (
    <div className="panel"><h3>Money</h3>
      {b ? <>
        <div className={`statement-hero ${b.balance > 0.005 ? 'owe' : b.balance < -0.005 ? 'owed' : 'clear'}`} style={{ margin: '0 0 10px' }}>
          <div className="tiny">All time</div><div className="big" style={{ fontSize: 20 }}>{balanceText(b.balance, 'office', first)}</div>
        </div>
        <div className="kv"><span>Umdriveni share to pay over (all trips)</span><b>{money2(b.due_from_trips)}</b></div>
        <div className="kv"><span>Share paid</span><b className="green-t">{money2(b.paid_to_umdriveni)}</b></div>
        {b.paid_to_driver > 0 && <div className="kv"><span>You paid {first}</span><b>{money2(b.paid_to_driver)}</b></div>}
        <div className="kv"><span>Last payment</span><b>{b.last_payment_on ? `${money2(Number(b.last_payment))} · ${dayLabel(b.last_payment_on, { day: 'numeric', month: 'short' })}` : 'None yet'}</b></div>
        <Link className="link small" href="/admin/statements">Record a payment on Driver statements ›</Link>
      </> : <p className="muted small">Loading…</p>}
      <h4 style={{ margin: '16px 0 6px' }}>Bank account</h4>
      {has === undefined ? null : !has ? <p className="muted small">{first} hasn&apos;t added bank details yet. They add them in the driver app: My statement &amp; payments → My bank account.</p>
        : !bank ? <div className="row between" style={{ gap: 8 }}><span className="small">{has.bank_name} ••{has.last4} · {has.verified ? <span className="green-t">checked</span> : <span className="amber-t">not checked yet</span>}</span>
            {isOwner && <button className="btn sm ghost" onClick={show}>Show details</button>}</div>
        : <>
            <div className="kv"><span>Account holder</span><b>{bank.account_holder}</b></div>
            <div className="kv"><span>Bank</span><b>{bank.bank_name}</b></div>
            <div className="kv"><span>Account number</span><b>{bank.account_number}</b></div>
            {bank.branch_code && <div className="kv"><span>Branch code</span><b>{bank.branch_code}</b></div>}
            <div className="kv"><span>Type</span><b style={{ textTransform: 'capitalize' }}>{bank.account_type}</b></div>
            <div className="kv"><span>Proof</span><b>{bank.proof_path ? <button className="link small" onClick={() => openPrivateFile('driver-banking', bank.proof_path!).catch((e) => toast(errorText(e), true))}>View proof</button> : 'Not uploaded'}</b></div>
            <div className="kv"><span>Updated</span><b>{new Date(bank.updated_at).toLocaleDateString('en-ZA')}</b></div>
            {!bank.verified_at ? <button className="btn sm" style={{ marginTop: 8 }} onClick={verify}>Mark as checked</button> : <p className="tiny green-t" style={{ marginTop: 6 }}>Checked {new Date(bank.verified_at).toLocaleDateString('en-ZA')}</p>}
            <p className="tiny muted" style={{ marginTop: 6 }}>Check the name matches {first}&apos;s ID before paying. Every look at these details is logged.</p>
          </>}
    </div>
  );
}

/** On a driver's page: gender, for Women's comfort (only female drivers get those trips). */
export function DriverSafety({ driverId, gender, first }: { driverId: string; gender: string | null | undefined; first: string }) {
  const toast = useToast();
  const [g, setG] = useState(gender ?? '');
  const save = async (v: string) => {
    setG(v);
    const { error } = await supabase().rpc('set_driver_gender', { p_driver: driverId, p_gender: v });
    if (error) return toast(errorText(error), true);
    toast('Saved');
  };
  return (
    <div className="panel"><h3>Safety</h3>
      <label htmlFor="dg" className="small" style={{ fontWeight: 800 }}>Gender (for Women&apos;s comfort trips)</label>
      <select id="dg" className="input" style={{ maxWidth: 220, marginTop: 6 }} value={g} onChange={(e) => save(e.target.value)}>
        <option value="">Not set</option><option value="female">Female</option><option value="male">Male</option>
      </select>
      <p className="tiny muted" style={{ marginTop: 6 }}>When a rider asks for a female driver, only drivers set to Female are offered the trip{g === 'female' ? `, so ${first} can get them` : ''}.</p>
    </div>
  );
}
