'use client';
import { DeleteAccount } from '@/components/rider/Extras';
import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { errorText, supabase } from '@/lib/supabase';
import { HELP_WA, HELP_WA_SHOW, helpStatus, type HelpHours } from '@/lib/help';
import { waLink } from '@/lib/util';
import { when } from '@/lib/money';
import { useToast } from '@/components/Toast';

interface Msg { id: string; ride_id: string; sender_id: string | null; body: string; created_at: string; read_at: string | null }

function Sheet({ title, sub, onClose, children }: { title: string; sub?: string; onClose: () => void; children: React.ReactNode }) {
  return (
    <div className="overlay" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="menu">
        <div className="row between"><div><h3 style={{ fontSize: 20 }}>{title}</h3>{sub && <div className="tiny muted">{sub}</div>}</div>
          <button className="circle green" style={{ width: 38, height: 38 }} aria-label="Close" onClick={onClose}>✕</button></div>
        {children}
      </div>
    </div>
  );
}

/** Help & support: the WhatsApp Business help line (24/7 messages, set hours of cover) and emergency numbers. */
export function HelpSheet({ name, phone, tripRef, onClose, onSos }: { name: string; phone?: string | null; tripRef?: string; onClose: () => void; onSos?: () => void }) {
  const [hours, setHours] = useState<HelpHours | null>(null);
  useEffect(() => { supabase().from('settings').select('help_open,help_close,help_days,help_note').eq('id', 1).maybeSingle().then(({ data }) => setHours(data as HelpHours)); }, []);
  const [del, setDel] = useState(false);
  const h = helpStatus(hours);
  if (del) return <DeleteAccount onClose={() => setDel(false)} />;
  const who = ` I'm ${name} (driver)${phone ? `, ${phone}` : ''}.`;
  const ctx = tripRef ? ` about trip ${tripRef}` : '';
  return (
    <Sheet title="Help & support" onClose={onClose}>
      {onSos && <button className="sos-row" style={{ marginBottom: 12 }} onClick={onSos}><span className="sos-dot">SOS</span><span className="grow">In danger? Press SOS<div className="tiny" style={{ fontWeight: 600 }}>Calls the police (10111) and alerts the office with where you are</div></span></button>}
      <div className={`help-status ${h.isOpen ? 'on' : ''}`}><span className="dot" /><div><b>{h.isOpen ? 'The office is answering now' : 'Message us any time'}</b>
        <div className="small">{h.isOpen ? 'We usually reply within a few minutes.' : `We'll reply ${h.next || 'when the office opens'}.`} Office hours: {h.hours}.</div>
        {hours?.help_note && <div className="tiny" style={{ marginTop: 4 }}>{hours.help_note}</div>}</div></div>
      <a className="btn wa block" target="_blank" rel="noopener" href={waLink(HELP_WA, `Hi Umdriveni, I need help${ctx}.${who}`)}>WhatsApp {HELP_WA_SHOW}</a>
      <a className="btn ghost block" style={{ marginTop: 8 }} href={`tel:${HELP_WA}`}>Call the office</a>
      <a className="btn ghost block" style={{ marginTop: 8 }} target="_blank" rel="noopener" href={waLink(HELP_WA, `Hi Umdriveni, I want to report a safety problem${ctx}.${who}`)}>Report a safety problem</a>
      <div className="sos"><b>Emergency? Call first, then tell us.</b>
        <div className="row wrap" style={{ gap: 8, marginTop: 8 }}><a className="btn sm red" href="tel:10111">Police 10111</a><a className="btn sm red" href="tel:10177">Ambulance 10177</a><a className="btn sm red" href="tel:112">112</a></div></div>
      <p className="tiny muted" style={{ textAlign: 'center', marginTop: 14 }}><a href="/privacy" target="_blank" className="link">Privacy</a> · <a href="/terms.html" target="_blank" className="link">Terms</a> · <button type="button" className="link" style={{ color: '#B3261E' }} onClick={() => setDel(true)}>Delete my account</button></p>
    </Sheet>
  );
}

const QUICK = {
  driver: ["I'm outside", "I'm on my way", "I'll be there in 5 minutes", "I can't find you — where are you?"],
  rider: ["I'm at the pickup", "I'll be there in 2 minutes", 'Please call me', 'Where are you now?'],
};

/** Unread messages from the rider on this trip, live. Calls onNew for each new message. */
export function useTripChat(rideId: string | null, me: string, onNew?: (m: Msg) => void) {
  const [unread, setUnread] = useState(0);
  const cb = useRef(onNew); cb.current = onNew;
  useEffect(() => {
    if (!rideId) { setUnread(0); return; }
    const sb = supabase();
    sb.from('messages').select('id', { count: 'exact', head: true }).eq('ride_id', rideId).is('read_at', null).neq('sender_id', me)
      .then(({ count }) => setUnread(count ?? 0));
    const ch = sb.channel(`chat-${rideId}-${Math.random().toString(36).slice(2, 7)}`)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'messages', filter: `ride_id=eq.${rideId}` }, (p) => {
        const m = p.new as Msg;
        if (m.sender_id === me) return;
        setUnread((n) => n + 1); cb.current?.(m);
      }).subscribe();
    return () => { sb.removeChannel(ch); };
  }, [rideId, me]);
  return { unread, clear: useCallback(() => setUnread(0), []) };
}

/** The trip chat between the rider and the driver (`role` = who is using this phone). */
export function ChatSheet({ rideId, me, riderName, onClose, role = 'driver' }: { rideId: string; me: string; riderName: string; onClose: () => void; role?: 'driver' | 'rider' }) {
  const toast = useToast();
  const [msgs, setMsgs] = useState<Msg[] | null>(null);
  const [text, setText] = useState('');
  const list = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const sb = supabase();
    sb.from('messages').select('*').eq('ride_id', rideId).order('created_at').then(({ data }) => setMsgs((data as Msg[]) ?? []));
    sb.rpc('read_messages', { p_ride_id: rideId });
    const ch = sb.channel(`chat-open-${rideId}`)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'messages', filter: `ride_id=eq.${rideId}` }, (p) => {
        const m = p.new as Msg;
        setMsgs((l) => (l && !l.some((x) => x.id === m.id) ? [...l, m] : l));
        if (m.sender_id !== me) sb.rpc('read_messages', { p_ride_id: rideId });
      }).subscribe();
    return () => { sb.removeChannel(ch); };
  }, [rideId, me]);
  useEffect(() => { list.current?.scrollTo(0, list.current.scrollHeight); }, [msgs]);
  async function send(body: string) {
    body = body.trim();
    if (!body) return;
    const { data, error } = await supabase().rpc('send_message', { p_ride_id: rideId, p_body: body });
    if (error) return toast(errorText(error), true);
    const m = data as Msg;
    setMsgs((l) => (l && !l.some((x) => x.id === m.id) ? [...l, m] : l));
  }
  function submit(e: FormEvent) { e.preventDefault(); const t = text; setText(''); send(t); }
  return (
    <Sheet title={riderName || (role === 'driver' ? 'Your rider' : 'Your driver')} sub="Messages about this trip · the office can read them for safety" onClose={onClose}>
      <div className="chat-list" ref={list}>
        {!msgs ? <p className="muted small">Loading…</p> : msgs.length ? msgs.map((m) => (
          <div key={m.id} className={`bubble ${m.sender_id === me ? 'me' : ''}`}>{m.body}<span>{new Date(m.created_at).toLocaleTimeString('en-ZA', { hour: '2-digit', minute: '2-digit' })}</span></div>
        )) : <p className="muted small" style={{ textAlign: 'center', margin: '20px 0' }}>No messages yet. Say hi.</p>}
      </div>
      <div className="chat-quick">{QUICK[role].map((q) => <button key={q} className="chip" onClick={() => send(q)}>{q}</button>)}</div>
      <form className="chat-send" onSubmit={submit}><input className="input" value={text} onChange={(e) => setText(e.target.value)} maxLength={500} placeholder="Type a message" aria-label="Message" /><button className="btn">Send</button></form>
    </Sheet>
  );
}

export interface DriverCase {
  id: string; category: string; title: string; details: string | null; what_to_fix: string | null; suspended: boolean;
  opened_at: string; remedy_by: string; status: 'open' | 'remedied' | 'removed' | 'withdrawn';
  driver_response: string | null; driver_responded_at: string | null; closed_at: string | null; close_note: string | null;
}
export const daysLeft = (c: Pick<DriverCase, 'remedy_by'>) => Math.max(0, Math.ceil((new Date(c.remedy_by).getTime() - Date.now()) / 86400000));

/** A notice from the office: what's wrong, what to fix, by when, and the driver's reply. */
export function CaseSheet({ c, name, onClose, onChanged }: { c: DriverCase; name: string; onClose: () => void; onChanged: () => void }) {
  const toast = useToast();
  const [reply, setReply] = useState('');
  const [busy, setBusy] = useState(false);
  async function send() {
    setBusy(true);
    const { error } = await supabase().rpc('respond_to_case', { p_case: c.id, p_response: reply });
    setBusy(false);
    if (error) return toast(errorText(error), true);
    toast('Sent to the Umdriveni office'); setReply(''); onChanged();
  }
  const left = daysLeft(c);
  return (
    <Sheet title={c.suspended ? 'You are suspended from driving' : 'Notice from Umdriveni'} onClose={onClose}>
      <div className={`case-hero ${c.suspended ? 'sus' : ''}`}>
        <b>{c.title}</b>
        <div className="small" style={{ marginTop: 4 }}>{c.status === 'open' ? `${left} day${left === 1 ? '' : 's'} left to fix it (by ${when(c.remedy_by)})` : `Closed: ${c.status}`}</div>
      </div>
      {c.details && <p className="small" style={{ margin: '0 2px' }}><b>What happened:</b> {c.details}</p>}
      {c.what_to_fix && <div className="notice" style={{ marginTop: 10 }}><b>What you need to do:</b> {c.what_to_fix}</div>}
      <p className="tiny muted" style={{ margin: '10px 2px' }}>
        {c.suspended ? 'You can\'t go online until this is fixed. ' : 'You can keep driving while you fix this. '}
        If it isn&apos;t fixed within 14 days, your driver account may be closed and the regulator told, as Schedule A of your service agreement explains.
      </p>
      {c.driver_response && <p className="small" style={{ margin: '8px 2px 0' }}><b>Your reply ({when(c.driver_responded_at!)}):</b> {c.driver_response}</p>}
      {c.status === 'open' && (
        <>
          <textarea className="input" rows={3} maxLength={2000} style={{ marginTop: 10 }} value={reply} onChange={(e) => setReply(e.target.value)}
            placeholder="Explain your side, or tell us it's fixed (e.g. 'I renewed my licence today, photo sent on WhatsApp')" />
          <button className="btn block" style={{ marginTop: 8 }} disabled={busy || reply.trim().length < 2} onClick={send}>{busy ? 'Sending…' : 'Send reply to the office'}</button>
          <a className="btn wa block" style={{ marginTop: 8 }} target="_blank" rel="noopener" href={waLink(HELP_WA, `Hi Umdriveni, it's ${name} about the notice "${c.title}". `)}>Send proof on WhatsApp</a>
        </>
      )}
    </Sheet>
  );
}
