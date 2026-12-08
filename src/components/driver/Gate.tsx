'use client';
import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { errorText, supabase } from '@/lib/supabase';
import { canSaveLogin, dismissLoginPrompt, loginPromptDismissed, loginSaved, myEmail, saveLogin, signOutEverywhere } from '@/lib/session';
import { Mark } from '@/components/Mark';
import type { Profile } from '@/lib/database.types';
import { CONTRACT_VERSION } from '@/lib/contract';
import { ContractText, SignaturePad } from '@/components/Contract';

export const TERMS_VERSION = '2026-12-05'; // same as the classic app

const Card = ({ children, onSubmit }: { children: ReactNode; onSubmit?: (e: FormEvent<HTMLFormElement>) => void }) => (
  <div className="auth"><form className="auth-card" onSubmit={onSubmit} autoComplete="on">{children}</form></div>
);

/** Driver sign-in. After a typed sign-in we offer to save the login on the phone, so next time is automatic. */
export function SignIn({ onDone }: { onDone: () => void }) {
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  const [saveAsk, setSaveAsk] = useState<{ email: string; password: string } | null>(null);

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const email = String(f.get('email')).trim().toLowerCase(), password = String(f.get('password'));
    setBusy(true); setMsg('');
    const { error } = await supabase().auth.signInWithPassword({ email, password });
    setBusy(false);
    if (error) return setMsg(error.message === 'Invalid login credentials' ? 'Wrong email or password. The office can reset your password.' : errorText(error));
    if (canSaveLogin() && !loginSaved() && !loginPromptDismissed()) setSaveAsk({ email, password });
    else onDone();
  }

  if (saveAsk) return <SaveLoginAsk email={saveAsk.email} password={saveAsk.password} onDone={onDone} />;
  return (
    <Card onSubmit={submit}>
      <Mark />
      <h2 style={{ marginTop: 14 }}>Driver sign in</h2>
      <p className="muted" style={{ margin: '0 0 20px', fontWeight: 600 }}>Use the email and password from the Umdriveni office. You stay signed in on this phone.</p>
      <div className="field"><label htmlFor="em">Email</label><input id="em" className="input" name="email" type="email" required autoComplete="username" inputMode="email" /></div>
      <div className="field"><label htmlFor="pw">Password</label><input id="pw" className="input" name="password" type="password" required autoComplete="current-password" /></div>
      {msg && <div className="notice err" style={{ marginBottom: 14 }} role="alert">{msg}</div>}
      <button className="btn block" disabled={busy}>{busy ? 'Signing in…' : 'Sign in'}</button>
      <p className="small muted" style={{ textAlign: 'center', marginTop: 16 }}>Not a driver yet? <a className="link" href="/apply">Apply to drive</a> · <a className="link" href="/">Book a ride</a></p>
    </Card>
  );
}

/** "Save your login on this phone?" Yes stores it in the phone's password manager. */
export function SaveLoginAsk({ email, password, name, onDone }: { email: string; password: string; name?: string; onDone: () => void }) {
  const [busy, setBusy] = useState(false);
  return (
    <Card>
      <Mark />
      <h2 style={{ marginTop: 14 }}>Save your login on this phone?</h2>
      <p className="muted" style={{ margin: '0 0 18px', fontWeight: 600 }}>Your phone keeps your email and password safe in its password manager. If you&apos;re ever signed out, Umdriveni signs you straight back in, so you never miss a ride request.</p>
      <button type="button" className="btn block" disabled={busy} onClick={async () => { setBusy(true); await saveLogin(email, password, name); onDone(); }}>Yes, save my login</button>
      <button type="button" className="btn ghost block" style={{ marginTop: 10 }} onClick={() => { dismissLoginPrompt(); onDone(); }}>Not now</button>
    </Card>
  );
}

export function SetPassword({ profile, onDone }: { profile: Profile; onDone: () => void }) {
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  const [saveAsk, setSaveAsk] = useState<string | null>(null);
  const [realEmail, setRealEmail] = useState('');
  useEffect(() => { myEmail().then(setRealEmail); }, []);
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const pw = String(f.get('pw')), pw2 = String(f.get('pw2'));
    if (pw !== pw2) return setMsg('The two passwords are not the same');
    if (pw.length < 8) return setMsg('Use at least 8 characters');
    setBusy(true);
    const sb = supabase();
    const { error } = await sb.auth.updateUser({ password: pw });
    if (error) { setBusy(false); return setMsg(errorText(error).includes('different') ? 'Choose a password different from the temporary one' : errorText(error)); }
    await sb.from('profiles').update({ must_change_password: false }).eq('id', profile.id);
    setBusy(false);
    if (canSaveLogin() && !loginPromptDismissed()) setSaveAsk(pw); else onDone();
  }
  if (saveAsk) return <SaveLoginAsk email={realEmail} password={saveAsk} name={profile.full_name} onDone={onDone} />;
  return (
    <Card onSubmit={submit}>
      <Mark />
      <div style={{ marginTop: 14 }}><span className="pill green">Step 1 of 3</span></div>
      <h2 style={{ marginTop: 10 }}>Set your own password</h2>
      <p className="muted" style={{ margin: '0 0 18px', fontWeight: 600 }}>Welcome to Umdriveni, {profile.full_name.split(' ')[0] || 'driver'}! Replace the temporary password from the office with one only you know.</p>
      <input type="email" name="email" value={realEmail} autoComplete="username" readOnly hidden />
      <div className="field"><label htmlFor="np1">New password</label><input id="np1" className="input" type="password" name="pw" minLength={8} required autoComplete="new-password" placeholder="At least 8 characters" /></div>
      <div className="field"><label htmlFor="np2">Type it again</label><input id="np2" className="input" type="password" name="pw2" minLength={8} required autoComplete="new-password" /></div>
      {msg && <div className="notice err" style={{ marginBottom: 14 }} role="alert">{msg}</div>}
      <button className="btn block" disabled={busy}>Save password</button>
      <p className="small" style={{ textAlign: 'center', marginTop: 16 }}><button type="button" className="link" onClick={signOutEverywhere}>Sign out</button></p>
    </Card>
  );
}

export function TermsGate({ onDone }: { onDone: () => void }) {
  const [ok, setOk] = useState(false);
  const [msg, setMsg] = useState('');
  async function accept(e: FormEvent) {
    e.preventDefault();
    const { error } = await supabase().rpc('accept_terms', { p_version: TERMS_VERSION });
    if (error) return setMsg(errorText(error));
    onDone();
  }
  return (
    <Card onSubmit={accept}>
      <Mark />
      <h2 style={{ marginTop: 14 }}>Before you drive</h2>
      <p className="muted" style={{ margin: '0 0 16px', fontWeight: 600 }}>Please read and accept the Umdriveni terms. The main points:</p>
      <ul className="terms-list">
        <li><b>Fixed fares only.</b> Collect only the fare shown in the app, before the trip starts. Never take cash for a card trip.</li>
        <li><b>You keep 75%</b> of every completed fare. Cash you keep is settled with the office: you hand over cash kept minus your earnings.</li>
        <li><b>No change?</b> It goes to the rider&apos;s wallet; you hand that cash over when you settle up.</li>
        <li><b>Safety:</b> keep your licence valid and your car roadworthy, drive within the law, only the passengers booked.</li>
        <li><b>Respect</b> riders and their property. Accounts can be suspended for unsafe or dishonest behaviour.</li>
        <li><b>Your information</b> (name, phone, location while online, trips) is used to run rides and is protected under POPIA.</li>
      </ul>
      <p className="small" style={{ margin: '12px 0' }}>Read the full <a href="/terms.html" target="_blank" rel="noopener" className="link">Terms of use</a> and <a href="/privacy.html" target="_blank" rel="noopener" className="link">Privacy notice</a>.</p>
      <label className="agree"><input type="checkbox" checked={ok} onChange={(e) => setOk(e.target.checked)} /> <span>I have read and accept the Terms of use and Privacy notice.</span></label>
      {msg && <div className="notice err" style={{ marginTop: 10 }}>{msg}</div>}
      <button className="btn block" style={{ marginTop: 16 }} disabled={!ok}>Accept and continue</button>
      <p className="small" style={{ textAlign: 'center', marginTop: 14 }}><button type="button" className="link" onClick={signOutEverywhere}>Decline and sign out</button></p>
    </Card>
  );
}

/**
 * The driver agreement. Every driver signs the current version once (name + finger signature) before going online.
 * The database refuses "go online" and "accept ride" without it once the office switches the rule on.
 */
export function ContractGate({ profile, onDone, onSkip }: { profile: Profile; onDone: () => void; onSkip?: () => void }) {
  const [name, setName] = useState(profile.full_name || '');
  const [idNo, setIdNo] = useState('');
  const [rica, setRica] = useState(profile.phone || '');
  const [ricaOk, setRicaOk] = useState(false);
  const [olNo, setOlNo] = useState('');
  const [olExp, setOlExp] = useState('');
  const [sig, setSig] = useState<string | null>(null);
  const [ok, setOk] = useState(false);
  const [msg, setMsg] = useState('');
  const [busy, setBusy] = useState(false);
  const ready = ok && ricaOk && !!sig && name.trim().split(/\s+/).length >= 2 && rica.replace(/\D/g, '').length >= 9;
  async function sign(e: FormEvent) {
    e.preventDefault();
    if (!ready) return;
    setBusy(true); setMsg('');
    const { error } = await supabase().rpc('sign_agreement', {
      p_version: CONTRACT_VERSION, p_name: name.trim(), p_id_number: idNo.trim() || null, p_signature: sig, p_user_agent: navigator.userAgent,
      p_rica_phone: rica.trim(), p_ol_number: olNo.trim() || null, p_ol_expiry: olExp || null,
    });
    setBusy(false);
    if (error) return setMsg(errorText(error));
    onDone();
  }
  return (
    <Card onSubmit={sign}>
      <Mark />
      <div style={{ marginTop: 14 }}><span className="pill green">Driver service agreement</span></div>
      <h2 style={{ marginTop: 10 }}>Sign your Umdriveni service agreement</h2>
      <p className="muted" style={{ margin: '0 0 14px', fontWeight: 600 }}>Read it to the end, then sign with your finger. It includes the new rules on RICA, operating licences and how suspensions work. You can read it again any time.</p>
      <div className="contract-box"><ContractText /></div>
      <div className="field" style={{ marginTop: 14 }}><label htmlFor="cn">Your full name and surname</label><input id="cn" className="input" value={name} onChange={(e) => setName(e.target.value)} required autoComplete="name" /></div>
      <div className="field"><label htmlFor="ci">ID number <span className="muted">(optional)</span></label><input id="ci" className="input" value={idNo} onChange={(e) => setIdNo(e.target.value.replace(/[^0-9A-Za-z]/g, '').slice(0, 20))} inputMode="numeric" autoComplete="off" /></div>
      <div className="field"><label htmlFor="cr">Cellphone number you drive with</label><input id="cr" className="input" type="tel" value={rica} onChange={(e) => setRica(e.target.value)} autoComplete="tel" /></div>
      <label className="agree" style={{ marginBottom: 12 }}><input type="checkbox" checked={ricaOk} onChange={(e) => setRicaOk(e.target.checked)} /> <span>This phone&apos;s SIM card is <b>RICA-registered in my own name</b>, and I don&apos;t use a SIM bought on the street.</span></label>
      <div className="grid2 tight">
        <div className="field"><label htmlFor="co">E-hailing operating licence number</label><input id="co" className="input" value={olNo} onChange={(e) => setOlNo(e.target.value.slice(0, 40))} autoComplete="off" placeholder="If you have it" /></div>
        <div className="field"><label htmlFor="ce">Licence expiry</label><input id="ce" className="input" type="date" value={olExp} onChange={(e) => setOlExp(e.target.value)} /></div>
      </div>
      {!olNo && <p className="tiny muted" style={{ margin: '-4px 2px 10px' }}>The law requires an e-hailing operating licence from the Eastern Cape regulatory entity. If you don&apos;t have it yet, you can still sign. The office will ask you for it.</p>}
      <div className="field"><label>Your signature</label><SignaturePad onChange={setSig} /></div>
      <label className="agree"><input type="checkbox" checked={ok} onChange={(e) => setOk(e.target.checked)} /> <span>I have read the Umdriveni Driver Service Agreement and Schedule A (Suspension &amp; Removal Policy), and I agree to follow them.</span></label>
      {msg && <div className="notice err" style={{ marginTop: 10 }} role="alert">{msg}</div>}
      <button className="btn block" style={{ marginTop: 16 }} disabled={!ready || busy}>{busy ? 'Signing…' : 'Sign the contract'}</button>
      {!ready && <p className="tiny muted" style={{ textAlign: 'center', marginTop: 8 }}>{rica.replace(/\D/g, '').length < 9 ? 'Enter your cellphone number.' : !ricaOk ? 'Confirm your SIM is RICA-registered in your name.' : !sig ? 'Sign in the box above.' : !ok ? 'Tick the box to agree.' : 'Type your name and surname.'}</p>}
      {onSkip
        ? <><button type="button" className="btn ghost block" style={{ marginTop: 10 }} onClick={onSkip}>Skip for now</button>
            <p className="tiny muted" style={{ textAlign: 'center', marginTop: 6 }}>We&apos;ll ask again every time you open the app until it&apos;s signed. Soon you won&apos;t be able to go online without it.</p></>
        : <p className="tiny muted" style={{ textAlign: 'center', marginTop: 10 }}>The Umdriveni office needs every driver to sign before going online.</p>}
      <p className="small" style={{ textAlign: 'center', marginTop: 14 }}><button type="button" className="link" onClick={signOutEverywhere}>Sign out</button></p>
    </Card>
  );
}
