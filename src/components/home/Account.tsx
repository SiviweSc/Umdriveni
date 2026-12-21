'use client';
import { track } from '@/lib/track';
import { signInAny } from '@/lib/session';
import { Icon } from '@/components/Icon';
import { useState, type FormEvent, type ReactNode } from 'react';
import { errorText, supabase } from '@/lib/supabase';
import { adultMaxDate, callFn, uploadPhoto } from '@/lib/api';
import { canSaveLogin, saveLogin, signOutEverywhere } from '@/lib/session';
import { ageFrom, initials } from '@/lib/util';
import { cleanCode } from '@/lib/rider';
import { HELP_WA_SHOW } from '@/lib/help';
import type { Profile } from '@/lib/database.types';
import { Mark } from '@/components/Mark';
import { TERMS_VERSION } from '@/components/driver/Gate';
import { useToast } from '@/components/Toast';

export const REF_KEY = 'umd_ref', PROMO_KEY = 'umd_promo';
export const stored = (k: string) => { try { return localStorage.getItem(k) ?? ''; } catch { return ''; } };
export const remember = (k: string, v: string) => { try { localStorage.setItem(k, v); } catch { /* private mode */ } };
export const forget = (k: string) => { try { localStorage.removeItem(k); } catch { /* ignore */ } };

const Powered = () => <>Powered by <a href="https://umvemnyama.co.za" target="_blank" rel="noopener" className="pw">Umvemnyama Group</a></>;
export function SiteFooter({ onDriver }: { onDriver?: () => void }) {
  return (
    <footer className="site-foot">
      <span>© {new Date().getFullYear()} Umdriveni · Sterkspruit · Aliwal North · <Powered /></span>
      <span className="foot-links"><a href="https://wa.me/27645309892" target="_blank" rel="noopener">WhatsApp {HELP_WA_SHOW}</a><a href="/privacy">Privacy</a><a href="/terms.html">Terms</a>
        {onDriver && <button className="link desk" onClick={onDriver}>Driver sign in</button>}<a className="desk" href="/admin">Admin</a></span>
    </footer>
  );
}

/** The first screen people see. */
export function Welcome({ onStart, onDriver }: { onStart: () => void; onDriver: () => void }) {
  return (
    <div className="welcome">
      <picture className="hero">
        <source media="(min-width: 761px)" srcSet="/images/hero-desktop.jpg" />
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/images/hero-mobile.jpg" alt="An Umdriveni car on the road through a village near Sterkspruit, with the mountains behind" fetchPriority="high" />
      </picture>
      <div className="copy">
        <h1>Your journey<br />starts here.</h1>
        <p>Simple rides around Sterkspruit and Aliwal North.<br />See your price before you go.</p>
        <button className="btn block" onClick={onStart}>Get Started</button>
        <button className="btn ghost block" style={{ marginTop: 10 }} onClick={onDriver}>I&apos;m an Umdriveni driver</button>
        <p className="small" style={{ margin: '12px 0 0', textAlign: 'center' }}>Want to drive with us? <a className="link" href="/apply">Apply to drive</a></p>
        <div className="dots"><span className="on" /><span /><span /></div>
      </div>
      <SiteFooter onDriver={onDriver} />
    </div>
  );
}

type Who = 'rider' | 'partner';
/**
 * Sign in / register for riders, and the area-partner sign-up (/partner). Drivers sign in at /driver.
 * Registering goes through the `register` function (no confirmation email, invite code counted), then signs straight in.
 */
export function Auth({ who = 'rider', start = 'register', onBack }: { who?: Who; start?: 'signin' | 'register'; onBack?: () => void }) {
  const [mode, setMode] = useState<'signin' | 'register'>(who === 'partner' ? 'register' : start);
  const [msg, setMsg] = useState<{ t: string; k: '' | 'err' | 'ok' } | null>(null);
  const [busy, setBusy] = useState(false);
  const params = typeof window !== 'undefined' ? new URLSearchParams(location.search) : new URLSearchParams();
  const ref = stored(REF_KEY);
  const reg = mode === 'register';
  const title = who === 'partner' ? 'Create your partner profile' : reg ? 'Create your account' : 'Welcome back';
  const sub = who === 'partner' ? "For companies that run Umdriveni in an area. Use the email and invite code the Umdriveni office sent you. You'll fill in your own details and choose your own password."
    : reg ? 'Register once to start riding around Sterkspruit and Aliwal North.' : 'Sign in to request your ride.';

  const forgot = async (form: HTMLFormElement | null) => {
    const email = (form?.elements.namedItem('email') as HTMLInputElement | null)?.value.trim();
    if (!email || !email.includes('@')) return setMsg({ t: 'Type your email above first (not your number), then tap Forgot password.', k: '' });
    const { error } = await supabase().auth.resetPasswordForEmail(email, { redirectTo: `${location.origin}/` });
    setMsg(error ? { t: errorText(error), k: 'err' } : { t: 'Check your email for a link to reset your password.', k: 'ok' });
  };
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = Object.fromEntries(new FormData(e.currentTarget)) as Record<string, string>;
    const email = (f.email ?? '').trim().toLowerCase(), password = f.password ?? '';
    setBusy(true); setMsg(null);
    try {
      const sb = supabase();
      if (!reg) {
        const fail = await signInAny(email, password); // an email, or a verified cellphone number
        if (fail) throw new Error(fail);
        if (canSaveLogin()) saveLogin(email, password);
      } else {
        const first = (f.first_name ?? '').trim(), last = (f.last_name ?? '').trim();
        if (!first || !last) throw new Error('Please enter your name and surname.');
        if (!f.date_of_birth || ageFrom(f.date_of_birth) < 18) throw new Error('You must be 18 or older to use Umdriveni.');
        if ((f.phone ?? '').replace(/\D/g, '').length < 9) throw new Error('Enter a valid cellphone number.');
        const full_name = `${first} ${last}`.replace(/\s+/g, ' ');
        if (password.length < 8) throw new Error('Choose a password of at least 8 characters.');
        await callFn('register', { email, password, full_name, phone: f.phone!.trim(), date_of_birth: f.date_of_birth, website: f.website ?? '',
          ...(who === 'partner' ? { invite_code: (f.invite_code ?? '').trim() } : { ref_code: cleanCode(f.ref_code) }) });
        forget(REF_KEY);
        track('signup', { who });
        const { error } = await sb.auth.signInWithPassword({ email, password });
        if (error) { setMode('signin'); setMsg({ t: 'Account created! Please sign in.', k: 'ok' }); }
        else if (canSaveLogin()) saveLogin(email, password, full_name);
      }
      // the home page moves on when the session changes
    } catch (err) { setMsg({ t: errorText(err), k: 'err' }); }
    setBusy(false);
  }

  return (
    <div className="auth"><div className="auth-card">
      {onBack && <div className="auth-head"><button className="circle" aria-label="Back" onClick={onBack}>‹</button></div>}
      <Mark />
      <h2 style={{ marginTop: 14 }}>{title}</h2>
      <p className="muted" style={{ margin: '0 0 20px', fontWeight: 600 }}>{sub}</p>
      {who === 'rider' && <div className="tabs"><button className={mode === 'signin' ? 'on' : ''} onClick={() => { setMode('signin'); setMsg(null); }}>Sign in</button><button className={reg ? 'on' : ''} onClick={() => { setMode('register'); setMsg(null); }}>Register</button></div>}
      <form onSubmit={submit} autoComplete="on" key={mode}>
        <input type="text" name="website" tabIndex={-1} autoComplete="off" className="hp" aria-hidden="true" />
        {reg && <>
          <div className="grid2 tight"><div className="field"><label htmlFor="fn">Name</label><input id="fn" className="input" name="first_name" required autoComplete="given-name" /></div>
            <div className="field"><label htmlFor="ln">Surname</label><input id="ln" className="input" name="last_name" required autoComplete="family-name" /></div></div>
          <div className="field"><label htmlFor="ph">Cellphone number</label><input id="ph" className="input" name="phone" type="tel" required placeholder="072 123 4567" autoComplete="tel" /></div>
          <div className="field"><label htmlFor="db">Date of birth</label><input id="db" className="input" name="date_of_birth" type="date" required max={adultMaxDate(18)} min="1920-01-01" autoComplete="bday" />
            <div className="tiny muted" style={{ marginTop: 4 }}>You must be 18 or older to use Umdriveni.</div></div>
        </>}
        {reg || who === 'partner'
          ? <div className="field"><label htmlFor="em">Email</label><input id="em" className="input" name="email" type="email" required autoComplete="username" inputMode="email" defaultValue={params.get('email') ?? ''} /></div>
          : <div className="field"><label htmlFor="em">Email or cellphone number</label><input id="em" className="input" name="email" type="text" required autoComplete="username" defaultValue={params.get('email') ?? ''} placeholder="you@email.com or 072 123 4567" />
            <div className="tiny muted" style={{ marginTop: 4 }}>Your number works once you&apos;ve verified it in the app.</div></div>}
        {reg && who === 'rider' && <div className="field"><label htmlFor="rc">Friend&apos;s invite code <span className="muted">(optional)</span></label>
          <input id="rc" className="input" name="ref_code" maxLength={20} autoComplete="off" style={{ textTransform: 'uppercase', letterSpacing: '.08em' }} defaultValue={ref} placeholder="e.g. THANDOK7QX" />
          {ref && <div className="tiny" style={{ marginTop: 4, color: 'var(--green)', fontWeight: 700 }}><Icon name="gift" size={15} /> You were invited by a friend. They get a discount when you join.</div>}</div>}
        {who === 'partner' && <div className="field"><label htmlFor="ic">Invite code</label><input id="ic" className="input" name="invite_code" required maxLength={12} autoComplete="off" style={{ textTransform: 'uppercase', letterSpacing: '.12em' }} defaultValue={params.get('code') ?? ''} placeholder="6 letters / numbers" /></div>}
        <div className="field"><label htmlFor="pw">Password</label><input id="pw" className="input" name="password" type="password" required minLength={reg ? 8 : 6} maxLength={72} autoComplete={reg ? 'new-password' : 'current-password'} placeholder={reg ? 'At least 8 characters' : undefined} /></div>
        {msg && <div className={`notice ${msg.k}`} style={{ marginBottom: 14 }} role="alert">{msg.t}</div>}
        {reg && <p className="tiny muted" style={{ margin: '0 2px 12px' }}>By creating an account you agree to the <a href="/terms.html" target="_blank">Terms</a> and <a href="/privacy" target="_blank">Privacy notice</a>.</p>}
        <button className="btn block" type="submit" disabled={busy}>{busy ? 'Please wait…' : who === 'partner' ? 'Create partner profile' : reg ? 'Create account' : 'Sign in'}</button>
        {!reg && <p className="small" style={{ textAlign: 'center', marginTop: 16 }}><button type="button" className="link" onClick={(e) => forgot(e.currentTarget.form)}>Forgot password?</button></p>}
        <p className="small muted" style={{ textAlign: 'center', marginTop: 18 }}>
          {who === 'partner' ? <>Already set up? <a className="link" href="/admin">Sign in</a></> : <>Driving for Umdriveni? <a className="link" href="/driver">Driver sign in</a></>}</p>
      </form>
    </div><SiteFooter /></div>
  );
}

/** After the "reset password" email link. */
export function NewPassword({ onDone }: { onDone: () => void }) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const pw = String(new FormData(e.currentTarget).get('pw'));
    if (pw.length < 8) return toast('Use at least 8 characters', true);
    setBusy(true);
    const { error } = await supabase().auth.updateUser({ password: pw });
    setBusy(false);
    if (error) return toast(errorText(error), true);
    toast('Password updated'); onDone();
  }
  return (
    <div className="auth"><form className="auth-card stack" onSubmit={submit}><Mark /><h2>Set a new password</h2>
      <input className="input" type="password" name="pw" minLength={8} maxLength={72} required placeholder="New password (8+ characters)" autoComplete="new-password" />
      <button className="btn block" disabled={busy}>Save password</button></form></div>
  );
}

const Card = ({ children }: { children: ReactNode }) => <div className="auth"><div className="auth-card">{children}</div></div>;

/** Riders accept the terms once (and again when they change). */
export function RiderTerms({ onDone }: { onDone: () => void }) {
  const [ok, setOk] = useState(false), [msg, setMsg] = useState(''), [busy, setBusy] = useState(false);
  const accept = async () => {
    setBusy(true);
    const { error } = await supabase().rpc('accept_terms', { p_version: TERMS_VERSION });
    setBusy(false);
    if (error) return setMsg(errorText(error));
    onDone();
  };
  return (
    <Card>
      <Mark />
      <h2 style={{ marginTop: 14 }}>Before you ride</h2>
      <p className="muted" style={{ margin: '0 0 16px', fontWeight: 600 }}>Please read and accept the Umdriveni terms. The main points:</p>
      <ul className="terms-list">
        <li><b>Sterkspruit and Aliwal North only.</b> Pickups and drop-offs must be inside a service area.</li>
        <li><b>18 or older</b>, with your real name and a photo so drivers recognise you.</li>
        <li><b>Fixed price you accept by sliding</b>, paid upfront at pickup (card in the app or cash) before the trip starts.</li>
        <li><b>No change?</b> It goes to your Umdriveni wallet for your next trip.</li>
        <li><b>Ratings both ways:</b> drivers can rate riders and report no-shows.</li>
        <li><b>Safety first:</b> check the number plate and driver before you get in; wear a seatbelt; no more passengers than booked. In danger? Press <b>SOS</b>.</li>
        <li><b>Respect:</b> no abuse, weapons or illegal goods. Accounts can be suspended.</li>
        <li><b>Your information</b> (name, cellphone, trips and location while booking) is used to run rides and is protected under POPIA.</li>
      </ul>
      <p className="small" style={{ margin: '12px 0' }}>Read the full <a href="/terms.html" target="_blank" rel="noopener" className="link">Terms of use</a> and <a href="/privacy" target="_blank" rel="noopener" className="link">Privacy notice</a>.</p>
      <label className="agree"><input type="checkbox" checked={ok} onChange={(e) => setOk(e.target.checked)} /> <span>I have read and accept the Terms of use and Privacy notice.</span></label>
      {msg && <div className="notice err" style={{ marginTop: 10 }}>{msg}</div>}
      <button className="btn block" style={{ marginTop: 16 }} disabled={!ok || busy} onClick={accept}>Accept and continue</button>
      <p className="small" style={{ textAlign: 'center', marginTop: 14 }}><button type="button" className="link" onClick={signOutEverywhere}>Decline and sign out</button></p>
      <p className="tiny muted" style={{ textAlign: 'center', marginTop: 10 }}><Powered /></p>
    </Card>
  );
}

export const Avatar = ({ url, name, xl = false }: { url?: string | null; name?: string | null; xl?: boolean }) =>
  // eslint-disable-next-line @next/next/no-img-element
  url ? <img className={`avatar photo${xl ? ' xl' : ''}`} src={url} alt="" /> : <span className={`avatar initials${xl ? ' xl' : ''}`}>{initials(name)}</span>;

/** Riders add a photo so the driver recognises them (optional). */
export function PhotoStep({ profile, onDone }: { profile: Profile; onDone: () => void }) {
  const toast = useToast();
  const [url, setUrl] = useState(''), [busy, setBusy] = useState(false);
  const pick = async (f?: File | null) => {
    if (!f) return;
    setBusy(true);
    try { setUrl(await uploadPhoto(profile.id, f, 'avatar')); } catch (e) { toast(`Photo upload failed: ${errorText(e)}`, true); }
    setBusy(false);
  };
  const save = async () => {
    setBusy(true);
    const { error } = await supabase().from('profiles').update({ avatar_url: url }).eq('id', profile.id);
    setBusy(false);
    if (error) return toast(errorText(error), true);
    toast('Photo saved'); onDone();
  };
  return (
    <Card>
      <Mark />
      <h2 style={{ marginTop: 14 }}>Add your photo</h2>
      <p className="muted" style={{ margin: '0 0 18px', fontWeight: 600 }}>Your driver sees your photo when they arrive, so they know it&apos;s you. It&apos;s optional: you can skip it and add one later under My profile.</p>
      <div className="photo-pick">{busy ? <div className="avatar xl"><span className="spin" /></div> : <Avatar url={url} name={profile.full_name} xl />}
        <div className="row" style={{ gap: 8, marginTop: 12, justifyContent: 'center', flexWrap: 'wrap' }}>
          <label className="btn ghost sm"><Icon name="camera" size={16} /> Take a selfie<input type="file" accept="image/*" capture="user" hidden onChange={(e) => pick(e.target.files?.[0])} /></label>
          <label className="btn ghost sm"><Icon name="image" size={16} /> Choose from gallery<input type="file" accept="image/*" hidden onChange={(e) => pick(e.target.files?.[0])} /></label>
        </div></div>
      <ul className="tips small muted"><li>Show your face clearly</li><li>No sunglasses, no group photos</li></ul>
      <button className="btn block" disabled={!url || busy} onClick={save}>Continue</button>
      <button className="btn block ghost" style={{ marginTop: 10 }} onClick={() => { remember(`umd_photo_skip_${profile.id}`, '1'); onDone(); }}>Skip for now</button>
      <p className="small" style={{ textAlign: 'center', marginTop: 16 }}><button type="button" className="link" onClick={signOutEverywhere}>Sign out</button></p>
    </Card>
  );
}
