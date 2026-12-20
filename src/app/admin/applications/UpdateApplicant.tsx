'use client';
import { useMemo, useState } from 'react';
import { errorText, supabase } from '@/lib/supabase';
import { waLink } from '@/lib/util';
import { APP_ORDER, APP_STATUS, DOC_OPTIONS, applicationMessage, type AppStatus } from '@/lib/applications';
import type { DriverApplication } from '@/lib/database.types';
import { useToast } from '@/components/Toast';
import { Icon } from '@/components/Icon';

/**
 * Move an applicant to the next stage and tell them on WhatsApp. The message is written for you from the stage
 * (interview date and place, documents needed, reason) and you can change it before sending. Every update is kept.
 */
export function UpdateApplicant({ app, onClose, onDone }: { app: DriverApplication; onClose: () => void; onDone: () => void }) {
  const toast = useToast();
  const next: AppStatus = app.status === 'new' ? 'reviewing' : app.status;
  const [status, setStatus] = useState<AppStatus>(next);
  const [day, setDay] = useState(app.interview_at ? new Date(app.interview_at).toLocaleDateString('en-CA', { timeZone: 'Africa/Johannesburg' }) : '');
  const [time, setTime] = useState(app.interview_at ? new Date(app.interview_at).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', timeZone: 'Africa/Johannesburg' }) : '10:00');
  const [place, setPlace] = useState(app.interview_place ?? '');
  const [docs, setDocs] = useState<string[]>(app.docs_needed ?? []);
  const [reason, setReason] = useState(app.reject_reason ?? '');
  const [notes, setNotes] = useState(app.admin_notes ?? '');
  const [edited, setEdited] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const interviewAt = day && time ? new Date(`${day}T${time}:00+02:00`).toISOString() : null;
  const draft = useMemo(() => applicationMessage({ name: app.full_name, status, interviewAt, place, docs, reason, hasPrdp: !!app.has_prdp }), [app, status, interviewAt, place, docs, reason]);
  const text = edited ?? draft;

  async function save(send: boolean) {
    if (status === 'interview' && !interviewAt) return toast('Choose the interview date and time', true);
    if (status === 'documents' && !docs.length) return toast('Tick the documents you need', true);
    setBusy(true);
    const { error } = await supabase().rpc('update_application', {
      p_id: app.id, p_status: status, p_interview_at: interviewAt, p_interview_place: place, p_docs: docs, p_reason: reason, p_message: send ? text : null, p_notes: notes,
    });
    setBusy(false);
    if (error) return toast(errorText(error), true);
    if (send) window.open(waLink(app.phone, text), '_blank', 'noopener');
    onDone();
  }

  return (
    <div className="overlay" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="menu stack" style={{ maxWidth: 620 }}>
        <div className="row between"><h3 style={{ fontSize: 20 }}>Update {app.full_name}</h3><button className="circle green" style={{ width: 38, height: 38 }} aria-label="Close" onClick={onClose}>✕</button></div>
        <div className="chips app-stages">
          {APP_ORDER.filter((k) => k !== 'new').map((k) => (
            <button key={k} className={status === k ? 'on' : ''} onClick={() => { setStatus(k); setEdited(null); }}>{APP_STATUS[k].label}</button>
          ))}
        </div>
        <p className="tiny muted" style={{ margin: 0 }}>{APP_STATUS[status].hint}</p>

        {status === 'interview' && <div className="grid2 tight">
          <div><label htmlFor="iday">Interview date</label><input id="iday" className="input" type="date" value={day} onChange={(e) => { setDay(e.target.value); setEdited(null); }} /></div>
          <div><label htmlFor="itime">Time</label><input id="itime" className="input" type="time" step={900} value={time} onChange={(e) => { setTime(e.target.value); setEdited(null); }} /></div>
          <div style={{ gridColumn: '1 / -1' }}><label htmlFor="iplace">Where</label><input id="iplace" className="input" value={place} placeholder="e.g. Umdriveni office, next to Parkies Plaza, Sterkspruit" onChange={(e) => { setPlace(e.target.value); setEdited(null); }} /></div>
        </div>}
        {status === 'documents' && <div className="doc-picks">
          {DOC_OPTIONS.map((d) => <label key={d} className="agree"><input type="checkbox" checked={docs.includes(d)} onChange={(e) => { setDocs(e.target.checked ? [...docs, d] : docs.filter((x) => x !== d)); setEdited(null); }} /> <span>{d}</span></label>)}
        </div>}
        {status === 'rejected' && <div><label htmlFor="rr">Reason (optional, included in the message)</label><input id="rr" className="input" value={reason} maxLength={160} placeholder="e.g. we need drivers with at least 3 years' experience" onChange={(e) => { setReason(e.target.value); setEdited(null); }} /></div>}

        <div><label htmlFor="wam">WhatsApp message to {app.phone} <span className="tiny muted">(you can change it)</span></label>
          <textarea id="wam" className="input" rows={10} value={text} onChange={(e) => setEdited(e.target.value)} />
          {edited != null && <button className="link small" onClick={() => setEdited(null)}>Undo my changes</button>}</div>
        <div><label htmlFor="nn">Private note (only you see it)</label><input id="nn" className="input" value={notes} onChange={(e) => setNotes(e.target.value)} /></div>
        <button className="btn wa block big" disabled={busy} onClick={() => save(true)}><Icon name="chat" size={18} /> Save and send on WhatsApp</button>
        <button className="btn ghost block" disabled={busy} onClick={() => save(false)}>Save without sending</button>
        <p className="tiny muted" style={{ margin: 0 }}>WhatsApp opens with the message ready. Tap send there.</p>
      </div>
    </div>
  );
}
