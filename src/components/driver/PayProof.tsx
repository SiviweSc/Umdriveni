'use client';
import { useEffect, useState, type FormEvent } from 'react';
import { errorText, supabase } from '@/lib/supabase';
import { money2 } from '@/lib/money';
import { saDate } from '@/lib/statements';
import { useToast } from '@/components/Toast';
import { Icon } from '@/components/Icon';

/**
 * "I've paid": the driver sends Umdriveni proof of payment (a screenshot of the EFT or a photo of the deposit slip).
 * It counts towards what they owe once the office has checked it against the bank.
 */
export function PayProof({ suggested, min = 200, onClose, onSent }: { suggested: number; min?: number; onClose: () => void; onSent: () => void }) {
  const toast = useToast();
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [bank, setBank] = useState<string | null>(null);

  useEffect(() => {
    supabase().from('settings').select('pay_bank_details').eq('id', 1).maybeSingle().then(({ data }) => setBank((data as { pay_bank_details: string | null } | null)?.pay_bank_details || null));
  }, []);
  useEffect(() => {
    if (!file || !file.type.startsWith('image/')) { setPreview(null); return; }
    const u = URL.createObjectURL(file); setPreview(u);
    return () => URL.revokeObjectURL(u);
  }, [file]);

  async function send(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = Object.fromEntries(new FormData(e.currentTarget)) as Record<string, string>;
    const amount = Number(String(f.amount).replace(',', '.'));
    if (!(amount > 0)) return toast('Enter the amount you paid', true);
    if (amount < min) return toast(`Payments are at least ${money2(min)}`, true);
    if (!file) return toast('Add a screenshot or photo of your proof of payment', true);
    if (file.size > 6 * 1024 * 1024) return toast('The file must be smaller than 6 MB', true);
    setBusy(true);
    try {
      const sb = supabase();
      const { data: u } = await sb.auth.getUser();
      const ext = (file.name.split('.').pop() || 'jpg').toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 5) || 'jpg';
      const path = `${u.user!.id}/pop-${f.date}-${Date.now()}.${ext}`;
      const up = await sb.storage.from('driver-pop').upload(path, file, { contentType: file.type || undefined });
      if (up.error) throw up.error;
      const { error } = await sb.rpc('submit_payment_proof', { p_amount: amount, p_paid_on: f.date, p_method: f.method, p_reference: f.ref, p_proof: path });
      if (error) throw error;
      toast('Sent. The office will check it and confirm.');
      onSent();
    } catch (er) { toast(errorText(er), true); }
    setBusy(false);
  }

  return (
    <div className="overlay" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <form className="menu stack" onSubmit={send}>
        <div className="row between"><h3 style={{ fontSize: 20 }}>I&apos;ve paid</h3><button type="button" className="circle green" style={{ width: 38, height: 38 }} aria-label="Close" onClick={onClose}>✕</button></div>
        <p className="small muted" style={{ margin: 0 }}>Send your proof of payment (a screenshot of the bank transfer or a photo of the deposit slip). It counts once the office has checked it.</p>
        {bank && <div className="stmt-sum pay-to"><div><span>Pay into</span></div><pre>{bank}</pre></div>}
        <div className="grid2 tight">
          <div><label htmlFor="ya">Amount paid (R)</label><input id="ya" className="input" name="amount" inputMode="decimal" required defaultValue={Math.max(suggested, min).toFixed(2)} /></div>
          <div><label htmlFor="yd">Date paid</label><input id="yd" className="input" type="date" name="date" max={saDate()} defaultValue={saDate()} required /></div>
        </div>
        <div><label htmlFor="ym">How you paid</label><select id="ym" className="input" name="method" defaultValue="eft">
          <option value="eft">Bank transfer (EFT) or app payment</option><option value="cash_deposit">Cash deposit at a bank or ATM</option><option value="cash">Cash to the office</option><option value="other">Other</option></select></div>
        <div><label htmlFor="yr">Reference on the payment (optional)</label><input id="yr" className="input" name="ref" maxLength={80} /></div>
        <label className={`upload${file ? ' done' : ''}`}>
          <span className="ic"><Icon name={file ? 'check' : 'camera'} /></span>
          <span className="grow"><b>{file ? 'Proof of payment added' : 'Add proof of payment'}</b>
            <span className="tiny muted">{file ? file.name : 'Screenshot or photo of the receipt. Photo or PDF, under 6 MB.'}</span></span>
          <input type="file" accept="image/*,application/pdf" hidden onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
        </label>
        {preview && <img className="pop-preview" src={preview} alt="Your proof of payment" />}
        <button className="btn block big" disabled={busy}>{busy ? 'Sending…' : `Send proof${suggested > 0 ? '' : ''}`}</button>
        <p className="tiny muted" style={{ margin: 0 }}>Pay at least {money2(min)}. {suggested > 0 ? `This Monday asks for ${money2(suggested)}. ` : ''}You can pay more; the extra comes off what you owe next.</p>
      </form>
    </div>
  );
}
