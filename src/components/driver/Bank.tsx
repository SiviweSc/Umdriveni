'use client';
import { useEffect, useState, type FormEvent } from 'react';
import { errorText, supabase } from '@/lib/supabase';
import { useToast } from '@/components/Toast';
import { Icon } from '@/components/Icon';

/** South African banks and their universal branch codes (filled in for the driver). */
export const BANKS: [string, string][] = [
  ['Absa', '632005'], ['African Bank', '430000'], ['Bidvest Bank', '462005'], ['Capitec', '470010'], ['Discovery Bank', '679000'],
  ['FNB', '250655'], ['Investec', '580105'], ['Nedbank', '198765'], ['Old Mutual', ''], ['Standard Bank', '051001'], ['TymeBank', '678910'], ['Other', ''],
];
type Saved = { account_holder: string; bank_name: string; account_number: string; branch_code: string | null; account_type: string; proof_path: string | null; verified_at: string | null };
const masked = (n: string) => '•••• ' + n.slice(-4);

/** The driver adds or changes the bank account Umdriveni pays them into. Any change has to be checked by the office again. */
export function BankDetails({ onClose }: { onClose: () => void }) {
  const toast = useToast();
  const [saved, setSaved] = useState<Saved | null | undefined>(undefined);
  const [edit, setEdit] = useState(false);
  const [bank, setBank] = useState('');
  const [branch, setBranch] = useState('');
  const [proof, setProof] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);

  const load = async () => {
    const sb = supabase();
    const { data: u } = await sb.auth.getUser();
    const { data } = await sb.rpc('driver_bank_account', { p_driver: u.user?.id });
    const s = ((data as Saved[] | null) ?? [])[0] ?? null;
    setSaved(s); setEdit(!s); setBank(s?.bank_name ?? ''); setBranch(s?.branch_code ?? '');
  };
  useEffect(() => { load(); }, []);

  async function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = Object.fromEntries(new FormData(e.currentTarget)) as Record<string, string>;
    if (f.number !== f.number2) return toast('The two account numbers don’t match', true);
    setBusy(true);
    try {
      const sb = supabase();
      let path: string | null = null;
      if (proof) {
        if (proof.size > 5 * 1024 * 1024) throw new Error('The proof must be smaller than 5 MB');
        const { data: u } = await sb.auth.getUser();
        const ext = (proof.name.split('.').pop() || 'jpg').toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 5);
        path = `${u.user!.id}/bank-proof-${Date.now()}.${ext}`;
        const up = await sb.storage.from('driver-banking').upload(path, proof, { contentType: proof.type || undefined });
        if (up.error) throw up.error;
      }
      const { error } = await sb.rpc('save_bank_account', { p_holder: f.holder, p_bank: f.bank === 'Other' ? (f.other || 'Other') : f.bank, p_number: f.number, p_branch: f.branch, p_type: f.type, p_proof: path });
      if (error) throw error;
      toast('Bank details saved. The office will check them.');
      await load();
    } catch (er) { toast(errorText(er), true); }
    setBusy(false);
  }

  return (
    <div className="overlay" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="menu">
        <div className="row between"><h3 style={{ fontSize: 20 }}><Icon name="bank" size={22} /> My bank account</h3><button className="circle green" style={{ width: 38, height: 38 }} aria-label="Close" onClick={onClose}>✕</button></div>
        <p className="small muted" style={{ margin: '6px 0 14px' }}>Umdriveni pays you into this account, for example your earnings from trips riders paid in the app. Only the Umdriveni office can see it.</p>
        {saved === undefined ? <p className="muted">Loading…</p> : !edit && saved ? (
          <>
            <div className="kv"><span>Account holder</span><b>{saved.account_holder}</b></div>
            <div className="kv"><span>Bank</span><b>{saved.bank_name}</b></div>
            <div className="kv"><span>Account number</span><b>{masked(saved.account_number)}</b></div>
            {saved.branch_code && <div className="kv"><span>Branch code</span><b>{saved.branch_code}</b></div>}
            <div className="kv"><span>Account type</span><b style={{ textTransform: 'capitalize' }}>{saved.account_type}</b></div>
            <div className="kv"><span>Status</span><b>{saved.verified_at ? <span className="pill green">Checked by the office</span> : <span className="pill amber">Waiting for the office to check</span>}</b></div>
            <button className="btn ghost block" style={{ marginTop: 14 }} onClick={() => setEdit(true)}>Change bank details</button>
          </>
        ) : (
          <form className="stack" onSubmit={save} autoComplete="off">
            <div><label htmlFor="bh">Account holder (as on your bank account)</label><input id="bh" className="input" name="holder" required minLength={2} maxLength={80} defaultValue={saved?.account_holder ?? ''} /></div>
            <div><label htmlFor="bb">Bank</label>
              <select id="bb" className="input" name="bank" required value={BANKS.some(([b]) => b === bank) ? bank : bank ? 'Other' : ''}
                onChange={(e) => { setBank(e.target.value); const c = BANKS.find(([b]) => b === e.target.value)?.[1]; if (c) setBranch(c); }}>
                <option value="" disabled>Choose your bank</option>
                {BANKS.map(([b]) => <option key={b}>{b}</option>)}
              </select></div>
            {(bank === 'Other' || (bank && !BANKS.some(([b]) => b === bank))) && <div><label htmlFor="bo">Bank name</label><input id="bo" className="input" name="other" required defaultValue={BANKS.some(([b]) => b === bank) ? '' : bank} /></div>}
            <div><label htmlFor="bn">Account number</label><input id="bn" className="input" name="number" required inputMode="numeric" pattern="[0-9 ]{6,20}" maxLength={20} placeholder="Digits only" /></div>
            <div><label htmlFor="bn2">Account number again</label><input id="bn2" className="input" name="number2" required inputMode="numeric" pattern="[0-9 ]{6,20}" maxLength={20} onPaste={(e) => e.preventDefault()} /></div>
            <div className="grid2 tight">
              <div><label htmlFor="bc">Branch code</label><input id="bc" className="input" name="branch" inputMode="numeric" pattern="[0-9]{4,8}" maxLength={8} value={branch} onChange={(e) => setBranch(e.target.value.replace(/\D/g, ''))} /></div>
              <div><label htmlFor="bt">Account type</label><select id="bt" className="input" name="type" defaultValue={saved?.account_type ?? 'savings'}>
                <option value="savings">Savings</option><option value="cheque">Cheque / current</option><option value="transmission">Transmission</option><option value="business">Business</option></select></div>
            </div>
            <label className="upload"><span className="ic"><Icon name="doc" /></span><span className="grow"><b>Proof of bank account (optional)</b>
              <span className="tiny muted">A bank confirmation letter or a statement header with your name and account number. Photo or PDF, under 5 MB.</span>
              <span className="tiny fname">{proof ? `✓ ${proof.name}` : saved?.proof_path ? '✓ Already uploaded' : ''}</span></span>
              <input type="file" accept="image/*,application/pdf" hidden onChange={(e) => setProof(e.target.files?.[0] ?? null)} /></label>
            <button className="btn block big" disabled={busy}>{busy ? 'Saving…' : 'Save bank details'}</button>
            {saved && <button type="button" className="btn ghost block" onClick={() => setEdit(false)}>Cancel</button>}
            <p className="tiny muted" style={{ margin: 0 }}>Umdriveni will never ask for your PIN, password or OTP.</p>
          </form>
        )}
      </div>
    </div>
  );
}
