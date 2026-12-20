'use client';
import { useState } from 'react';
import { useAdmin } from '@/lib/admin-context';
import { errorText, supabase } from '@/lib/supabase';
import { must, useData } from '@/lib/use-data';
import { money2, when } from '@/lib/money';
import { useToast } from '@/components/Toast';
import { ErrorNote, Loading } from '@/components/ui';

type Issue = { id: string; ride_id: string | null; rider_id: string | null; kind: string; amount: number; pf_payment_id: string | null; detail: string | null; status: string; note: string | null; created_at: string; resolved_at: string | null };
type Paid = { id: string; status: string; requested_at: string; paid_at: string | null; paid_amount: number | null; pay_ref: string | null; pickup_address: string; dropoff_address: string; rider_id: string; driver_id: string | null };
type Stuck = { id: string; status: string; est_fare: number; requested_at: string; rider_id: string; driver_id: string | null };
type Itn = { id: string; received_at: string; m_payment_id: string | null; pf_payment_id: string | null; payment_status: string | null; amount_gross: number | null; problem: string | null };
type Name = { id: string; full_name: string; phone: string | null };

const KIND: Record<string, string> = {
  double_payment: 'Paid twice by card',
  paid_twice: 'Paid by card and in cash',
  amount_mismatch: 'Wrong amount paid',
  unknown_payment: 'Payment for an unknown trip',
  refund_due: 'Refund due',
};
const STATUS: Record<string, string> = { refunded: 'Refunded on PayFast', wallet: 'Put in rider’s wallet', resolved: 'No action needed' };

/** Owner only: every card payment, and the few that need a decision (refund on PayFast, or the rider's wallet). */
export default function PaymentsPage() {
  const a = useAdmin();
  const toast = useToast();
  const [busy, setBusy] = useState('');
  const since = new Date(Date.now() - 30 * 864e5).toISOString();
  const { data, error, loading, reload } = useData(async () => {
    const sb = supabase();
    const [issues, paid, stuck, itn] = await Promise.all([
      sb.from('payment_issues').select('*').order('created_at', { ascending: false }).limit(60).returns<Issue[]>(),
      sb.from('rides').select('id,status,requested_at,paid_at,paid_amount,pay_ref,pickup_address,dropoff_address,rider_id,driver_id')
        .eq('pay_provider', 'payfast').eq('pay_status', 'paid').eq('is_test', false).gte('paid_at', since).order('paid_at', { ascending: false }).returns<Paid[]>(),
      sb.from('rides').select('id,status,est_fare,requested_at,rider_id,driver_id').eq('payment_method', 'card').eq('pay_status', 'pending').eq('is_test', false)
        .in('status', ['accepted', 'arrived']).lt('requested_at', new Date(Date.now() - 20 * 60000).toISOString()).returns<Stuck[]>(),
      sb.from('payfast_itn').select('id,received_at,m_payment_id,pf_payment_id,payment_status,amount_gross,problem').eq('valid', false).gte('received_at', since).order('received_at', { ascending: false }).limit(20).returns<Itn[]>(),
    ]);
    const ids = new Set<string>();
    for (const r of [...(must(paid)), ...(must(stuck))]) { ids.add(r.rider_id); if (r.driver_id) ids.add(r.driver_id); }
    for (const i of must(issues)) if (i.rider_id) ids.add(i.rider_id);
    const names = ids.size ? must(await sb.from('profiles').select('id,full_name,phone').in('id', [...ids]).returns<Name[]>()) : [];
    return { issues: must(issues), paid: must(paid), stuck: must(stuck), itn: must(itn), names: new Map(names.map((n) => [n.id, n])) };
  }, []);

  async function resolve(i: Issue, action: 'refunded' | 'wallet' | 'resolved') {
    const q = action === 'wallet' ? `Put ${money2(i.amount)} in the rider's Umdriveni wallet? It pays their next trips. Don't also refund it on PayFast.`
      : action === 'refunded' ? `Have you refunded ${money2(i.amount)} on PayFast${i.pf_payment_id ? ` (payment ${i.pf_payment_id})` : ''}? This only records it.`
      : 'Mark this as needing no action?';
    if (!confirm(q)) return;
    const note = action === 'resolved' ? prompt('Why? (optional)') ?? '' : '';
    setBusy(i.id);
    const { error: err } = await supabase().rpc('resolve_payment_issue', { p_id: i.id, p_action: action, p_note: note });
    setBusy('');
    if (err) return toast(errorText(err), true);
    toast(action === 'wallet' ? 'Added to the rider’s wallet. They got a notification.' : 'Saved');
    reload();
  }

  if (!a.isOwner) return <div className="panel"><p className="muted">Only the Umdriveni owner can see card payments.</p></div>;
  if (loading && !data) return <Loading />;
  if (error) return <ErrorNote text={error} />;
  if (!data) return null;
  const nm = (id: string | null) => (id ? data.names.get(id)?.full_name ?? '—' : '—');
  const open = data.issues.filter((i) => i.status === 'open'), done = data.issues.filter((i) => i.status !== 'open');
  const total = data.paid.filter((p) => p.status !== 'cancelled').reduce((s, p) => s + Number(p.paid_amount || 0), 0);
  const toWallet = data.paid.filter((p) => p.status === 'cancelled').reduce((s, p) => s + Number(p.paid_amount || 0), 0);

  return (
    <>
      <h2>Card payments</h2>
      <p className="muted small" style={{ margin: '-10px 0 14px' }}>Riders pay on PayFast&apos;s secure page. A trip is only marked paid once PayFast itself confirms the payment, and a driver can&apos;t start a card trip until then. If a paid trip is cancelled before it starts, the money goes into the rider&apos;s Umdriveni wallet automatically. Anything unusual shows up here and on your phone.</p>

      <div className="panel" style={{ marginBottom: 14, borderColor: open.length ? '#E7A33E' : undefined }}>
        <h3>{open.length ? `Needs you (${open.length})` : 'Nothing needs you'}</h3>
        {!open.length && <p className="small muted" style={{ margin: 0 }}>No double payments, wrong amounts or unknown payments.</p>}
        {open.map((i) => (
          <div key={i.id} className="pay-issue">
            <div className="row between" style={{ gap: 8 }}><b>{KIND[i.kind] ?? i.kind} · {money2(i.amount)}</b><span className="tiny muted">{when(i.created_at)}</span></div>
            <div className="small">{i.detail}</div>
            <div className="tiny muted">Rider: {nm(i.rider_id)}{i.rider_id && data.names.get(i.rider_id)?.phone ? ` · ${data.names.get(i.rider_id)!.phone}` : ''}{i.pf_payment_id ? ` · PayFast payment ${i.pf_payment_id}` : ''}{i.ride_id ? ` · trip ${i.ride_id.slice(0, 8).toUpperCase()}` : ''}</div>
            <div className="row wrap" style={{ gap: 8, marginTop: 8 }}>
              {i.rider_id && i.amount > 0 && <button className="btn sm" disabled={busy === i.id} onClick={() => resolve(i, 'wallet')}>Put in rider&apos;s wallet</button>}
              <button className="btn ghost sm" disabled={busy === i.id} onClick={() => resolve(i, 'refunded')}>I refunded it on PayFast</button>
              <button className="btn ghost sm" disabled={busy === i.id} onClick={() => resolve(i, 'resolved')}>No action needed</button>
            </div>
          </div>
        ))}
        <p className="tiny muted" style={{ margin: '10px 0 0' }}>To refund on PayFast: sign in at payfast.co.za → Transactions → find the payment number → Refund.</p>
      </div>

      {data.stuck.length > 0 && <div className="panel" style={{ marginBottom: 14 }}>
        <h3>Card trips waiting for payment over 20 minutes</h3>
        <p className="small muted" style={{ marginTop: -4 }}>The driver can&apos;t start until the rider pays. Call the rider: they can pay again or switch to cash.</p>
        {data.stuck.map((r) => <div key={r.id} className="small" style={{ padding: '6px 0', borderTop: '1px solid var(--line)' }}>{nm(r.rider_id)} · {money2(r.est_fare)} · driver {nm(r.driver_id)} · booked {when(r.requested_at)}</div>)}
      </div>}

      <div className="panel" style={{ marginBottom: 14 }}>
        <div className="row between" style={{ flexWrap: 'wrap', gap: 8 }}>
          <h3 style={{ margin: 0 }}>Paid by card, last 30 days</h3>
          <span className="small"><b>{money2(total)}</b> for trips{toWallet > 0 ? ` · ${money2(toWallet)} went to riders’ wallets (cancelled)` : ''}</span>
        </div>
        {!data.paid.length ? <p className="small muted">No card payments yet.</p> :
          <div className="tablewrap"><table className="small"><thead><tr><th>Paid</th><th>Rider</th><th>Driver</th><th>Trip</th><th>Amount</th><th>PayFast no.</th></tr></thead>
            <tbody>{data.paid.map((p) => <tr key={p.id}>
              <td>{when(p.paid_at)}</td><td>{nm(p.rider_id)}</td><td>{nm(p.driver_id)}</td>
              <td>{p.pickup_address} → {p.dropoff_address}{p.status === 'cancelled' ? <span className="pill" style={{ marginLeft: 6 }}>cancelled · in wallet</span> : null}</td>
              <td><b>{money2(Number(p.paid_amount))}</b></td><td className="muted">{p.pay_ref ?? '—'}</td></tr>)}</tbody></table></div>}
      </div>

      {data.itn.length > 0 && <div className="panel" style={{ marginBottom: 14 }}>
        <h3>Messages from PayFast we didn&apos;t accept</h3>
        <p className="small muted" style={{ marginTop: -4 }}>Usually harmless (tests, or someone trying to fake a payment). A trip is never marked paid from one of these.</p>
        {data.itn.map((x) => <div key={x.id} className="tiny" style={{ padding: '5px 0', borderTop: '1px solid var(--line)' }}>{when(x.received_at)} · {x.payment_status ?? '?'} · {x.amount_gross != null ? money2(x.amount_gross) : '—'} · <span className="muted">{x.problem}</span></div>)}
      </div>}

      {done.length > 0 && <div className="panel">
        <h3>Sorted out</h3>
        {done.map((i) => <div key={i.id} className="tiny" style={{ padding: '5px 0', borderTop: '1px solid var(--line)' }}>{when(i.resolved_at)} · {KIND[i.kind] ?? i.kind} · {money2(i.amount)} · {nm(i.rider_id)} · <b>{STATUS[i.status] ?? i.status}</b>{i.note ? ` · ${i.note}` : ''}</div>)}
      </div>}
    </>
  );
}
