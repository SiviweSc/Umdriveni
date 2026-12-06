'use client';
import type { FormEvent } from 'react';
import { useAdmin } from '@/lib/admin-context';
import { errorText, supabase } from '@/lib/supabase';
import { must, useData } from '@/lib/use-data';
import { money2, when } from '@/lib/money';
import type { Profile, WalletTx } from '@/lib/database.types';
import { useToast } from '@/components/Toast';
import { ErrorNote, Loading } from '@/components/ui';

type Person = Pick<Profile, 'id' | 'full_name' | 'phone' | 'role'>;

export default function WalletsPage() {
  const a = useAdmin();
  const toast = useToast();
  const { data, error, loading, reload } = useData(async () => {
    const sb = supabase();
    const [tx, people] = await Promise.all([
      sb.from('wallet_tx').select('*').order('created_at', { ascending: false }).limit(2000).returns<WalletTx[]>(),
      sb.from('profiles').select('id,full_name,phone,role').returns<Person[]>(),
    ]);
    const list = must(tx), ps = must(people);
    const bal = new Map<string, number>();
    for (const t of list) if (t.status === 'confirmed') bal.set(t.user_id, (bal.get(t.user_id) ?? 0) + Number(t.amount));
    return {
      open: list.filter((t) => t.status === 'pending' || t.status === 'disputed'),
      balances: [...bal].filter(([, v]) => Math.abs(v) > 0.001).sort((x, y) => y[1] - x[1]),
      people: new Map(ps.map((p) => [p.id, p])),
      riders: ps.filter((p) => p.role === 'rider').sort((x, y) => (x.full_name || '').localeCompare(y.full_name || '')),
    };
  }, []);

  async function act(action: 'confirm' | 'void', id: string) {
    if (action === 'void' && !confirm('Cancel this change credit? The rider will not get it.')) return;
    const { error: e } = await supabase().rpc('admin_wallet', { p_action: action, p_tx_id: id });
    if (e) return toast(errorText(e), true);
    toast(action === 'confirm' ? 'Added to the rider\'s wallet' : 'Cancelled: not added'); reload();
  }
  async function adjust(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = Object.fromEntries(new FormData(e.currentTarget)) as Record<string, string>;
    const amount = Number(f.amount);
    if (!amount) return toast('Enter an amount, for example 20 or -20', true);
    const who = data?.people.get(f.user!)?.full_name ?? 'this rider';
    if (!confirm(`${amount > 0 ? 'Add' : 'Remove'} ${money2(Math.abs(amount))} ${amount > 0 ? 'to' : 'from'} ${who}'s wallet?`)) return;
    const { error: err } = await supabase().rpc('admin_wallet', { p_action: 'adjust', p_user: f.user, p_amount: amount, p_note: f.note!.trim() });
    if (err) return toast(errorText(err), true);
    toast('Wallet updated'); (e.target as HTMLFormElement).reset(); reload();
  }

  if (!a.isOwner) return <p className="muted">Only the Umdriveni office can manage wallets.</p>;
  const name = (id: string | null) => (id && data?.people.get(id)?.full_name) || '—';
  return (
    <>
      <h2>Wallets</h2>
      <p className="muted small" style={{ margin: '-10px 0 14px' }}>Change from cash trips that riders haven&apos;t confirmed or say is wrong, plus every rider&apos;s balance.</p>
      <ErrorNote text={error} />
      {loading && !data ? <Loading /> : data && <>
        <div className="panel"><h3>Needs attention ({data.open.length})</h3>
          <div className="tablewrap"><table><thead><tr><th>When</th><th>Rider</th><th>Driver</th><th>Change</th><th>Details</th><th>Status</th><th /></tr></thead><tbody>
            {data.open.length ? data.open.map((t) => (
              <tr key={t.id}>
                <td>{when(t.created_at)}</td>
                <td>{name(t.user_id)}<div className="tiny muted">{data.people.get(t.user_id)?.phone}</div></td>
                <td>{name(t.driver_id)}</td><td><b>{money2(t.amount)}</b></td><td className="small">{t.note}</td>
                <td><span className={`pill ${t.status === 'disputed' ? 'red' : 'amber'}`}>{t.status === 'disputed' ? 'Rider says wrong' : 'Waiting for rider'}</span></td>
                <td style={{ whiteSpace: 'nowrap' }}><button className="btn sm green" onClick={() => act('confirm', t.id)}>Confirm</button> <button className="btn sm ghost" onClick={() => act('void', t.id)}>Cancel it</button></td>
              </tr>
            )) : <tr><td colSpan={7} className="muted">Nothing to check.</td></tr>}
          </tbody></table></div>
        </div>
        <div className="panel"><h3>Add or remove wallet money</h3>
          <form className="grid3" onSubmit={adjust}>
            <select className="input" name="user" required aria-label="Rider" defaultValue=""><option value="">Choose rider…</option>{data.riders.map((p) => <option key={p.id} value={p.id}>{p.full_name || p.phone || p.id}</option>)}</select>
            <input className="input" name="amount" type="number" step="0.01" required placeholder="Amount, e.g. 20 or -20" aria-label="Amount" />
            <input className="input" name="note" placeholder="Reason" required aria-label="Reason" />
            <button className="btn sun">Save</button>
          </form>
        </div>
        <div className="panel"><h3>Rider balances</h3>
          <div className="tablewrap"><table><thead><tr><th>Rider</th><th>Phone</th><th>Balance</th></tr></thead><tbody>
            {data.balances.length ? data.balances.map(([id, v]) => <tr key={id}><td>{name(id)}</td><td>{data.people.get(id)?.phone}</td><td><b>{money2(v)}</b></td></tr>)
              : <tr><td colSpan={3} className="muted">No wallet balances yet.</td></tr>}
          </tbody></table></div>
        </div>
      </>}
    </>
  );
}
