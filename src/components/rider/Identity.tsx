'use client';
import { useEffect, useState, type ReactNode } from 'react';
import { Icon } from '@/components/Icon';
import { errorText, supabase } from '@/lib/supabase';
import { shrinkImage } from '@/lib/api';
import { useToast } from '@/components/Toast';
import type { InboxMessage } from '@/lib/database.types';
import { track } from '@/lib/track';

function Sheet({ title, onClose, children }: { title?: string; onClose: () => void; children: ReactNode }) {
  return (
    <div className="overlay" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="menu" style={{ maxHeight: '92vh', overflow: 'auto' }}>
        <div className="row between">{title ? <h3 style={{ fontSize: 20 }}>{title}</h3> : <span />}<button className="circle green" style={{ width: 38, height: 38 }} aria-label="Close" onClick={onClose}>✕</button></div>
        {children}
      </div>
    </div>
  );
}

/* ---------------- Inbox ---------------- */

/** Messages from Umdriveni (promotions, news). Unread count for the menu dot. */
export function useInbox(dep?: unknown) {
  const [list, setList] = useState<InboxMessage[]>([]);
  const load = () => { supabase().rpc('my_inbox').then(({ data }) => setList((data as InboxMessage[] | null) ?? [])); };
  useEffect(load, [dep]); // eslint-disable-line react-hooks/exhaustive-deps
  return { list, unread: list.filter((m) => !m.read).length, reload: load, markRead: () => setList((l) => l.map((m) => ({ ...m, read: true }))) };
}

export function InboxSheet({ list, onRead, onClose }: { list: InboxMessage[]; onRead: () => void; onClose: () => void }) {
  useEffect(() => {
    const ids = list.filter((m) => !m.read).map((m) => m.id);
    track('inbox_open', { n: list.length, unread: ids.length });
    if (ids.length) supabase().rpc('inbox_read', { p_ids: ids }).then(() => onRead());
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <Sheet title="Inbox" onClose={onClose}>
      {list.length === 0
        ? <div className="inbox-empty"><Icon name="post" size={34} /><p className="muted">No messages yet. Specials and news from Umdriveni will show here.</p></div>
        : list.map((m) => (
          <article key={m.id} className={`inbox-msg ${m.read ? '' : 'new'}`}>
            {m.image_url && <img src={m.image_url} alt="" loading="lazy" />}
            <div className="row between" style={{ alignItems: 'baseline' }}><h4>{m.title}</h4>
              <span className="tiny muted">{new Date(m.created_at).toLocaleDateString('en-ZA', { day: 'numeric', month: 'short', timeZone: 'Africa/Johannesburg' })}</span></div>
            <p className="small" style={{ whiteSpace: 'pre-wrap', margin: '4px 0 0' }}>{m.body}</p>
            {m.link_url && <a className="btn sm" style={{ marginTop: 10 }} href={m.link_url} target={m.link_url.startsWith('/') ? undefined : '_blank'} rel="noreferrer"
              onClick={() => track('inbox_link', { id: m.id })}>{m.link_label || 'Open'}</a>}
          </article>))}
    </Sheet>
  );
}

/* ---------------- Verify your identity (ID or passport, optional) ---------------- */

export type IdState = { status: 'pending' | 'verified' | 'rejected' | null; note: string | null };

export function IdentitySheet({ uid, state, onDone, onClose }: { uid: string; state: IdState; onDone: () => void; onClose: () => void }) {
  const toast = useToast();
  const [step, setStep] = useState<'about' | 'type' | 'photo' | 'sent'>('about');
  const [type, setType] = useState<'id' | 'passport'>('id');
  const [file, setFile] = useState<{ url: string; blob: Blob } | null>(null);
  const [busy, setBusy] = useState(false);

  const pick = async (f?: File | null) => {
    if (!f) return;
    try { const blob = await shrinkImage(f, 2000); setFile({ url: URL.createObjectURL(blob), blob }); }
    catch { toast('That photo could not be read. Try again', true); }
  };
  const send = async () => {
    if (!file) return;
    setBusy(true);
    const sb = supabase(), path = `${uid}/${type}-${Date.now()}.jpg`;
    const up = await sb.storage.from('rider-ids').upload(path, file.blob, { contentType: 'image/jpeg', upsert: false });
    if (up.error) { setBusy(false); return toast(`Upload failed: ${errorText(up.error)}`, true); }
    const { error } = await sb.rpc('submit_id_doc', { p_path: path, p_type: type });
    setBusy(false);
    if (error) return toast(errorText(error), true);
    track('id_submitted', { type });
    setStep('sent'); onDone();
  };

  if (state.status === 'verified') return (
    <Sheet onClose={onClose}>
      <div className="idv-hero ok"><Icon name="shield" size={56} /></div>
      <h2 className="idv-h">Your identity is verified</h2>
      <p className="muted">Thank you. Drivers see an &ldquo;ID checked&rdquo; badge on your trips.</p>
    </Sheet>);
  if (state.status === 'pending' && step === 'about') return (
    <Sheet onClose={onClose}>
      <div className="idv-hero"><Icon name="clock" size={56} /></div>
      <h2 className="idv-h">We&apos;re checking your ID</h2>
      <p className="muted">The Umdriveni office checks it by hand, usually within a day. You can keep booking rides in the meantime.</p>
    </Sheet>);

  return (
    <Sheet onClose={onClose}>
      {step === 'about' && <>
        <div className="idv-hero"><Icon name="idcard" size={64} /><span className="idv-tick"><Icon name="check" size={20} /></span></div>
        <h2 className="idv-h">Verify your identity</h2>
        <p className="muted" style={{ marginTop: 0 }}>We want everyone to feel safe on Umdriveni, riders and drivers.</p>
        {state.status === 'rejected' && <div className="notice" style={{ margin: '8px 0' }}><b>Your last ID photo wasn&apos;t accepted.</b> {state.note ?? 'Please send a clear photo of the whole document.'}</div>}
        <ul className="idv-points">
          <li><Icon name="search" size={26} /><div><b>How we verify</b><span>The office checks your South African ID or passport against your safety selfie.</span></div></li>
          <li><Icon name="shield" size={26} /><div><b>What you get</b><span>An &ldquo;ID checked&rdquo; badge, so drivers feel safer picking you up.</span></div></li>
          <li><Icon name="lock" size={26} /><div><b>What drivers see</b><span>Only your first name and your badge. Your ID stays private: only the Umdriveni office can see it.</span></div></li>
        </ul>
        <button className="btn block" onClick={() => setStep('type')}>Choose ID</button>
        <button className="btn block ghost" style={{ marginTop: 8 }} onClick={onClose}>Not now</button>
      </>}
      {step === 'type' && <>
        <h2 className="idv-h">Which document?</h2>
        <div className="idv-types">
          {([['id', 'South African ID', 'Green ID book or smart ID card'], ['passport', 'Passport', 'The photo page']] as const).map(([k, l, d]) => (
            <button key={k} className={`idv-type ${type === k ? 'on' : ''}`} onClick={() => setType(k)}><Icon name="idcard" size={26} /><span><b>{l}</b><span className="small muted">{d}</span></span></button>))}
        </div>
        <button className="btn block" style={{ marginTop: 14 }} onClick={() => setStep('photo')}>Continue</button>
      </>}
      {step === 'photo' && <>
        <h2 className="idv-h">Photo of your {type === 'id' ? 'ID' : 'passport'}</h2>
        <p className="muted small" style={{ marginTop: 0 }}>Put it on a table in good light. All four corners in the picture, no glare, and your photo and details easy to read.</p>
        {file ? <img className="idv-preview" src={file.url} alt="Your document" /> : <div className="idv-drop"><Icon name="camera" size={40} /></div>}
        <div className="row" style={{ gap: 8, marginTop: 12 }}>
          <label className="btn ghost grow" style={{ textAlign: 'center' }}>{file ? 'Retake' : 'Take photo'}<input type="file" accept="image/*" capture="environment" hidden onChange={(e) => pick(e.target.files?.[0])} /></label>
          <label className="btn ghost grow" style={{ textAlign: 'center' }}>Choose photo<input type="file" accept="image/*" hidden onChange={(e) => pick(e.target.files?.[0])} /></label>
        </div>
        <button className="btn block" style={{ marginTop: 10 }} disabled={!file || busy} onClick={send}>{busy ? 'Sending…' : 'Send for checking'}</button>
      </>}
      {step === 'sent' && <>
        <div className="idv-hero ok"><Icon name="check" size={56} /></div>
        <h2 className="idv-h">Sent. Thank you</h2>
        <p className="muted">The office will check it, usually within a day. We&apos;ll let you know in your Inbox.</p>
        <button className="btn block" onClick={onClose}>Done</button>
      </>}
    </Sheet>
  );
}
