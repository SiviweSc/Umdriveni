'use client';
// Confirms the rider's cellphone number (drivers are vetted in person and don't need it) with a 6-digit SMS code before they can book, order or drive.
// Shown once to everyone who signed up before verification started, and to new sign-ups and anyone who changes number.
import { track } from '@/lib/track';
import { FormEvent, useEffect, useRef, useState } from 'react';
import { Mark } from '@/components/Mark';
import { Icon } from '@/components/Icon';
import { callFn } from '@/lib/api';
import { signOutEverywhere } from '@/lib/session';
import { zaMsisdn } from '@/lib/util';

const local = (phone: string) => { const m = zaMsisdn(phone); return m ? `0${m.slice(2, 4)} ${m.slice(4, 7)} ${m.slice(7)}` : phone; };

export function VerifyPhone({ phone, name, isNew, onDone }: { phone: string; name: string; isNew?: boolean; onDone: () => void }) {
  const [step, setStep] = useState<'number' | 'code'>('number');
  const [num, setNum] = useState(zaMsisdn(phone) ? local(phone) : '');
  const [code, setCode] = useState('');
  const [to, setTo] = useState('');
  const [test, setTest] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [wait, setWait] = useState(0);
  const codeRef = useRef<HTMLInputElement>(null);

  useEffect(() => { if (wait <= 0) return; const t = setTimeout(() => setWait((w) => w - 1), 1000); return () => clearTimeout(t); }, [wait]);
  useEffect(() => { if (step === 'code') codeRef.current?.focus(); }, [step]);

  async function send(e?: FormEvent) {
    e?.preventDefault();
    if (!zaMsisdn(num)) { setErr('Enter a South African cellphone number, like 072 123 4567'); return; }
    setBusy(true); setErr('');
    try {
      const r = await callFn<{ ok?: boolean; to?: string; test?: boolean }>('phone-otp', { action: 'send', phone: num });
      setTo(r.to ?? local(num)); setTest(!!r.test); setStep('code'); setCode(''); setWait(60);
    } catch (x) {
      const m = x instanceof Error ? x.message : String(x);
      setErr(m);
      if (/wait a minute/i.test(m)) { setStep('code'); setWait(60); }
    }
    setBusy(false);
  }
  async function verify(e?: FormEvent) {
    e?.preventDefault();
    const c = code.replace(/\D/g, '');
    if (c.length !== 6) { setErr('Type the 6-digit code from the SMS'); return; }
    setBusy(true); setErr('');
    try { await callFn('phone-otp', { action: 'verify', code: c }); track('phone_verified'); onDone(); }
    catch (x) { setErr(x instanceof Error ? x.message : String(x)); setBusy(false); }
  }
  // fill in automatically once 6 digits are typed or pasted
  useEffect(() => { if (step === 'code' && code.replace(/\D/g, '').length === 6 && !busy) verify(); }, [code]); // eslint-disable-line react-hooks/exhaustive-deps

  const first = name.split(' ')[0] || 'there';
  return (
    <div className="auth"><div className="auth-card verify">
      <Mark />
      <div className="verify-ico"><Icon name="shield" size={30} /></div>
      {step === 'number' ? <form onSubmit={send}>
        <h2>{isNew ? 'Confirm your number' : `Hi ${first}, please confirm your number`}</h2>
        <p className="muted">{isNew
          ? 'We send a 6-digit code by SMS to make sure this is your number. It keeps our drivers safe and helps them reach you at pickup.'
          : 'To keep every Umdriveni trip safe, we now confirm the cellphone number of every rider. It takes a minute and you only do it once.'}</p>
        <label className="field"><span>Your cellphone number</span>
          <input className="input" type="tel" inputMode="tel" autoComplete="tel" placeholder="072 123 4567" value={num} onChange={(e) => setNum(e.target.value)} /></label>
        {err && <p className="err">{err}</p>}
        <button className="btn lg block" disabled={busy} style={{ marginTop: 14 }}>{busy ? 'Sending…' : 'Send my code'}</button>
        <p className="tiny muted" style={{ marginTop: 10 }}>Standard SMS, free for you. Your number is only shared with your driver or rider during a trip.</p>
      </form> : <form onSubmit={verify}>
        <h2>Enter your code</h2>
        <p className="muted">We sent a 6-digit code to <b>{to || local(num)}</b>. It can take a minute to arrive.</p>
        {test && <p className="notice">Test account: the code is 123456 and no SMS is sent.</p>}
        <input ref={codeRef} className="input otp" type="text" inputMode="numeric" autoComplete="one-time-code" maxLength={7} placeholder="••••••"
          value={code} onChange={(e) => setCode(e.target.value.replace(/[^\d ]/g, ''))} aria-label="6-digit code" />
        {err && <p className="err">{err}</p>}
        <button className="btn lg block" disabled={busy} style={{ marginTop: 14 }}>{busy ? 'Checking…' : 'Confirm'}</button>
        <div className="row between" style={{ marginTop: 12 }}>
          <button type="button" className="link small" disabled={wait > 0 || busy} onClick={() => send()}>{wait > 0 ? `Send again in ${wait}s` : 'Send the code again'}</button>
          <button type="button" className="link small" onClick={() => { setStep('number'); setErr(''); }}>Change number</button>
        </div>
      </form>}
      <p className="tiny muted" style={{ marginTop: 22 }}>No SMS after a few minutes? WhatsApp the office on 064 530 9892.</p>
      <button className="link small" style={{ marginTop: 6 }} onClick={signOutEverywhere}>Sign out</button>
    </div></div>
  );
}
