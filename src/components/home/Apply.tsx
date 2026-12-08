'use client';
import { Icon } from '@/components/Icon';
import { useRef, useState, type FormEvent } from 'react';
import { adultMaxDate, shrinkImage } from '@/lib/api';
import { errorText, supabase } from '@/lib/supabase';
import { ageFrom } from '@/lib/util';
import { HELP_WA_SHOW } from '@/lib/help';
import { Mark } from '@/components/Mark';
import { SiteFooter } from './Account';

const YesNo = ({ name, label }: { name: string; label: string }) => (
  <div className="field"><label>{label}</label>
    <div className="seg2 yn"><label><input type="radio" name={name} value="yes" required /><span>Yes</span></label><label><input type="radio" name={name} value="no" /><span>No</span></label></div></div>
);

/** A file picker row. Kept outside Apply so the chosen file survives re-renders. */
function Upload({ name, label, hint, docs = false, optional = false, chosen, onPick }: { name: string; label: string; hint: string; docs?: boolean; optional?: boolean; chosen?: string; onPick: (name: string, file: string) => void }) {
  return (
    <label className="upload"><span className="ic"><Icon name="doc" /></span><span className="grow"><b>{label}</b><span className="tiny muted">{hint}</span><span className="tiny fname">{chosen ? `✓ ${chosen}` : ''}</span></span>
      <input type="file" name={name} accept={docs ? '.pdf,.doc,.docx,image/*' : '.pdf,image/*'} required={!optional} onChange={(e) => onPick(name, e.target.files?.[0]?.name ?? '')} />
      <span className="btn sm ghost">Choose</span></label>
  );
}

/** Apply to drive (public, /apply): details, licence, background check consent and documents → the driver-apply function. */
export function Apply() {
  const form = useRef<HTMLFormElement>(null);
  const [crime, setCrime] = useState(false);
  const [files, setFiles] = useState<Record<string, string>>({});
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<string | null>(null);

  const pick = (name: string, file: string) => setFiles((f) => ({ ...f, [name]: file }));
  const fail = (t: string) => { setMsg(t); setTimeout(() => document.getElementById('apMsg')?.scrollIntoView({ block: 'center', behavior: 'smooth' }), 30); };

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = form.current!;
    const bad = [...f.elements].find((el) => (el as HTMLInputElement).willValidate && !(el as HTMLInputElement).checkValidity()) as HTMLInputElement | undefined;
    if (bad) {
      const what = (bad.closest('.upload')?.querySelector('b') ?? bad.closest('.field')?.querySelector('label') ?? bad.closest('.check'))?.textContent?.trim();
      bad.focus(); return fail(what ? `Please complete: ${what.length > 70 ? `${what.slice(0, 70)}…` : what}` : 'Please complete all the required fields');
    }
    const fd = new FormData(f);
    if (ageFrom(String(fd.get('date_of_birth'))) < 21) return fail('You need to be 21 or older to drive for Umdriveni.');
    fd.set('full_name', `${String(fd.get('first_name')).trim()} ${String(fd.get('last_name')).trim()}`);
    fd.delete('first_name'); fd.delete('last_name');
    for (const k of ['id_copy', 'licence', 'prdp', 'photo', 'cv']) {
      const file = fd.get(k);
      if (file instanceof File && file.size) {
        if (file.size > 10 * 1024 * 1024 && !file.type.startsWith('image/')) return fail(`${k.replace('_', ' ')} is too big (max 10 MB)`);
        if (file.type.startsWith('image/') && file.size > 1.5 * 1024 * 1024) fd.set(k, new File([await shrinkImage(file, 1800)], `${k}.jpg`, { type: 'image/jpeg' }));
      }
    }
    setBusy(true); setMsg('');
    const { data, error } = await supabase().functions.invoke('driver-apply', { body: fd });
    let m: string | undefined = (data as { error?: string } | null)?.error;
    if (error && !m) { try { m = (await (error as { context?: Response }).context?.json())?.error; } catch { /* not JSON */ } m ??= errorText(error); }
    setBusy(false);
    if (m) return fail(m);
    setDone(String(fd.get('phone')));
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  return (
    <div className="apply">
      <header className="apply-head"><a href="/" className="row" style={{ gap: 8, textDecoration: 'none' }}><Mark small /><b>Umdriveni</b></a></header>
      <section className="apply-hero">
        <h1>Drive with Umdriveni</h1>
        <p>Earn by giving safe rides around Sterkspruit and Aliwal North. Fill in the form and upload your documents. If your application is successful, we&apos;ll call you for an <b>interview</b>.</p>
        <div className="apply-steps"><span><b>1</b>Apply online</span><span><b>2</b>We check your documents</span><span><b>3</b>Interview</span><span><b>4</b>Start driving</span></div>
      </section>
      {done ? (
        <div className="apply-done"><Icon name="shield" size={44} /><h2>Thank you, we&apos;ve got your application</h2>
          <p>We&apos;ll check your documents and criminal record. If your application is successful, we&apos;ll contact you on {done} to set up an <b>interview</b>.</p>
          <p className="small muted">Questions? WhatsApp us on <a href="https://wa.me/27645309892" target="_blank" rel="noopener">{HELP_WA_SHOW}</a>.</p>
          <a className="btn" href="/">Back to Umdriveni</a></div>
      ) : (
        <form ref={form} className="apply-form" noValidate onSubmit={submit}>
          <input type="text" name="website" tabIndex={-1} autoComplete="off" className="hp" aria-hidden="true" />
          <h3>About you</h3>
          <div className="grid2">
            <div className="field"><label>Name</label><input className="input" name="first_name" required autoComplete="given-name" /></div>
            <div className="field"><label>Surname</label><input className="input" name="last_name" required autoComplete="family-name" /></div>
            <div className="field"><label>ID number</label><input className="input" name="id_number" required inputMode="numeric" maxLength={13} pattern="\d{13}" placeholder="13 digits" /></div>
            <div className="field"><label>Date of birth</label><input className="input" type="date" name="date_of_birth" required max={adultMaxDate(21)} min="1940-01-01" /><div className="tiny muted" style={{ marginTop: 4 }}>You must be 21 or older.</div></div>
            <div className="field"><label>Cellphone number</label><input className="input" type="tel" name="phone" required autoComplete="tel" placeholder="072 123 4567" /></div>
            <div className="field"><label>Email</label><input className="input" type="email" name="email" required autoComplete="email" /></div>
            <div className="field"><label>Village or area</label><input className="input" name="area" required placeholder="e.g. Tienbank, Herschel" /></div>
          </div>
          <div className="field"><label>Home address</label><input className="input" name="address" required autoComplete="street-address" /></div>
          <div className="field"><label>Languages you speak</label><input className="input" name="languages" placeholder="e.g. isiXhosa, Sesotho, English" /></div>

          <h3>Licence and driving</h3>
          <div className="grid2">
            <div className="field"><label>Licence code</label><select className="input" name="licence_code" required defaultValue=""><option value="">Choose…</option>{['B', 'EB', 'C1', 'EC1', 'C', 'EC'].map((c) => <option key={c}>{c}</option>)}</select></div>
            <div className="field"><label>Licence expiry date</label><input className="input" type="date" name="licence_expiry" required /></div>
            <div className="field"><label>Years driving</label><input className="input" type="number" name="years_driving" min={0} max={60} required /></div>
            <div className="field"><label>PrDP expiry (if you have one)</label><input className="input" type="date" name="prdp_expiry" /></div>
          </div>
          <YesNo name="has_prdp" label="Do you have a Professional Driving Permit (PrDP)?" />
          <YesNo name="has_car" label="Do you have your own car?" />
          <div className="field"><label>Car details (if you have one)</label><input className="input" name="car_details" placeholder="Make, model, year, colour, plate" /></div>
          <div className="field"><label>When can you drive?</label><select className="input" name="availability" required defaultValue=""><option value="">Choose…</option>{['Full-time', 'Part-time (weekdays)', 'Weekends', 'Nights', 'Any time'].map((c) => <option key={c}>{c}</option>)}</select></div>
          <div className="field"><label>Driving experience</label><textarea className="input" name="experience" rows={3} placeholder="Taxi, e-hailing, deliveries, company driver… tell us briefly" /></div>

          <h3>Criminal record and background check</h3>
          <div onChange={(e) => { const t = e.target as HTMLInputElement; if (t.name === 'criminal_record') setCrime(t.value === 'yes'); }}>
            <YesNo name="criminal_record" label="Have you ever been convicted of a criminal offence?" /></div>
          {crime && <div className="field"><label>Please give details</label><textarea className="input" name="criminal_details" rows={3} placeholder="What, when, and the outcome" /></div>}
          <label className="check"><input type="checkbox" name="background_consent" required /><span>I agree that Umdriveni may check my criminal record, driving record and the documents I upload.</span></label>

          <h3>Emergency contact and reference</h3>
          <div className="grid2">
            <div className="field"><label>Emergency contact name</label><input className="input" name="emergency_name" required /></div>
            <div className="field"><label>Emergency contact number</label><input className="input" type="tel" name="emergency_phone" required /></div>
            <div className="field"><label>Reference name (not family)</label><input className="input" name="reference_name" /></div>
            <div className="field"><label>Reference number</label><input className="input" type="tel" name="reference_phone" /></div>
          </div>

          <h3>Documents</h3>
          <p className="small muted" style={{ margin: '-4px 0 10px' }}>PDF or clear photos, up to 10 MB each.</p>
          <div className="stack">
            <Upload chosen={files.cv} onPick={pick} name="cv" label="Your CV" hint="PDF, Word or photo" docs />
            <Upload chosen={files.id_copy} onPick={pick} name="id_copy" label="Copy of your ID" hint="Both sides of a smart ID card" />
            <Upload chosen={files.licence} onPick={pick} name="licence" label="Driver's licence" hint="Front and back" />
            <Upload chosen={files.prdp} onPick={pick} name="prdp" label="PrDP (optional)" hint="If you have one" optional />
            <Upload chosen={files.photo} onPick={pick} name="photo" label="A photo of yourself" hint="Clear face, no sunglasses" />
          </div>

          <label className="check" style={{ marginTop: 16 }}><input type="checkbox" name="declaration" required /><span>The information I gave is true. I understand that a false answer means my application is cancelled.</span></label>
          <p className="tiny muted" style={{ margin: '8px 2px 0' }}>We use your information only to assess your application. See our <a href="/privacy.html" target="_blank">Privacy notice</a>.</p>
          <div id="apMsg">{msg && <div className="notice err" style={{ marginTop: 14 }} role="alert">{msg}</div>}</div>
          <button className="btn block" style={{ marginTop: 14 }} disabled={busy}>{busy ? 'Sending your application…' : 'Submit application'}</button>
        </form>
      )}
      <SiteFooter />
    </div>
  );
}
