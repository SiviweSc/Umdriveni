'use client';
import { useState, type FormEvent } from 'react';
import { errorText, supabase } from '@/lib/supabase';
import { useData } from '@/lib/use-data';
import { when } from '@/lib/money';
import type { DriverCase } from './driver/Support';
import { useToast } from './Toast';

export const CASE_CATEGORIES: Record<string, { label: string; suspend: boolean; hint: string }> = {
  documents: { label: 'Licences & documents (operating licence, driver\'s licence, PrDP, RICA)', suspend: true, hint: 'The law doesn\'t allow driving without these, so the driver is suspended until it\'s fixed.' },
  vehicle: { label: 'Vehicle (roadworthy, disc, insurance, panic button, branding)', suspend: true, hint: 'An unsafe or unlicensed car can\'t be used until it\'s fixed.' },
  safety: { label: 'Serious safety (alcohol, violence, sexual misconduct, dangerous driving, fraud)', suspend: true, hint: 'Suspended straight away while you investigate. Can be removed before 14 days if confirmed.' },
  conduct: { label: 'Conduct (rudeness, friends in the car, overcharging)', suspend: false, hint: 'Usually a fix-it notice: they keep driving while they improve.' },
  quality: { label: 'Service quality (dirty car, low ratings, late arrivals)', suspend: false, hint: 'A fix-it notice: they keep driving while they improve.' },
  other: { label: 'Other', suspend: false, hint: '' },
};
const STATUS_TEXT: Record<string, string> = { open: 'Open', remedied: 'Fixed', removed: 'Removed', withdrawn: 'Withdrawn' };

/** Notices for one driver (Schedule A): open one, see the driver's reply, close it as fixed / withdrawn / removed. */
export function DriverCases({ driverId, driverName }: { driverId: string; driverName: string }) {
  const toast = useToast();
  const [form, setForm] = useState(false);
  const [cat, setCat] = useState('documents');
  const [suspend, setSuspend] = useState(true);
  const [busy, setBusy] = useState(false);
  const { data: cases, reload } = useData(async () => {
    const { data } = await supabase().from('driver_cases').select('*').eq('driver_id', driverId).order('opened_at', { ascending: false });
    return (data as DriverCase[]) ?? [];
  }, [driverId]);

  async function open(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = Object.fromEntries(new FormData(e.currentTarget)) as Record<string, string>;
    if (suspend && !confirm(`Suspend ${driverName} from driving now? They go offline straight away, and a suspension report to the regulator is added to your Compliance list (send it within 24 hours).`)) return;
    setBusy(true);
    const { error } = await supabase().rpc('open_driver_case', { p_driver: driverId, p_category: cat, p_title: f.title, p_details: f.details || null, p_what_to_fix: f.fix || null, p_suspend: suspend });
    setBusy(false);
    if (error) return toast(errorText(error), true);
    toast(`Notice sent to ${driverName.split(' ')[0]}. They have 14 days to fix it.`); setForm(false); reload();
  }
  async function close(c: DriverCase, outcome: 'remedied' | 'withdrawn' | 'removed') {
    const q = outcome === 'removed'
      ? `Close ${driverName}'s driver account? They can't sign in to drive any more, and a termination report to the regulator is added to your Compliance list (send it within 24 hours). Write the reason for the record:`
      : outcome === 'remedied' ? 'What did they fix? (saved on the notice)' : 'Why are you withdrawing this notice?';
    const note = prompt(q, '');
    if (note === null) return;
    const { error } = await supabase().rpc('close_driver_case', { p_case: c.id, p_outcome: outcome, p_note: note });
    if (error) return toast(errorText(error), true);
    toast(outcome === 'removed' ? 'Driver removed. Report it to the regulator within 24 hours (Compliance page).' : outcome === 'remedied' ? 'Notice closed: fixed' : 'Notice withdrawn'); reload();
  }

  const openCases = (cases ?? []).filter((c) => c.status === 'open');
  return (
    <div className="panel">
      <div className="row between wrap" style={{ gap: 8 }}><h3 style={{ margin: 0 }}>Notices {openCases.length > 0 && <span className="pill red">{openCases.length} open</span>}</h3>
        {!form && <button className="btn sm" onClick={() => setForm(true)}>Send a notice</button>}</div>
      <p className="tiny muted" style={{ margin: '6px 0 10px' }}>Under the Suspension &amp; Removal Policy the driver gets the reasons, can reply in the app, and has 14 days to fix it before removal. Every suspension, reinstatement and removal must be reported to the regulator within 24 hours.</p>
      {form && (
        <form className="stack" onSubmit={open} style={{ marginBottom: 12 }}>
          <div><label htmlFor="cc">Kind of problem</label>
            <select id="cc" className="input" value={cat} onChange={(e) => { setCat(e.target.value); setSuspend(CASE_CATEGORIES[e.target.value]!.suspend); }}>
              {Object.entries(CASE_CATEGORIES).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
            </select>
            {CASE_CATEGORIES[cat]!.hint && <div className="tiny muted" style={{ marginTop: 4 }}>{CASE_CATEGORIES[cat]!.hint}</div>}</div>
          <div><label htmlFor="ct">What&apos;s wrong (the driver sees this)</label><input id="ct" className="input" name="title" required maxLength={120} placeholder="e.g. Operating licence expired on 30 Nov" /></div>
          <div><label htmlFor="cd">Details and evidence <span className="muted">(optional)</span></label><textarea id="cd" className="input" name="details" rows={2} maxLength={1000} placeholder="e.g. Two riders reported the car smelled of smoke on 3 and 5 Dec" /></div>
          <div><label htmlFor="cf">What they must do to fix it</label><input id="cf" className="input" name="fix" maxLength={300} placeholder="e.g. Send a photo of the renewed licence on WhatsApp" /></div>
          <label className="agree"><input type="checkbox" checked={suspend} onChange={(e) => setSuspend(e.target.checked)} /> <span><b>Suspend from driving</b> until it&apos;s fixed (goes offline now; regulator report needed)</span></label>
          <div className="row" style={{ gap: 8 }}><button className="btn" disabled={busy}>{busy ? 'Sending…' : 'Send notice (14 days to fix)'}</button><button type="button" className="btn ghost" onClick={() => setForm(false)}>Cancel</button></div>
        </form>
      )}
      <div className="stack">
        {(cases ?? []).length ? cases!.map((c) => {
          const left = Math.ceil((new Date(c.remedy_by).getTime() - Date.now()) / 86400000);
          const canRemove = left <= 0 || c.category === 'safety';
          return (
            <div key={c.id} className={`fb ${c.status === 'open' ? 'open' : ''}`}>
              <div className="row between wrap" style={{ gap: 8 }}>
                <b>{c.title}</b>
                <span>{c.suspended && c.status === 'open' && <span className="pill red" style={{ marginRight: 6 }}>Suspended</span>}<span className={`pill ${c.status === 'open' ? 'amber' : c.status === 'removed' ? 'red' : 'green'}`}>{STATUS_TEXT[c.status]}</span></span>
              </div>
              <div className="tiny muted" style={{ marginTop: 4 }}>{CASE_CATEGORIES[c.category]?.label.split(' (')[0]} · sent {when(c.opened_at)} · {c.status === 'open' ? (left > 0 ? `${left} day${left === 1 ? '' : 's'} left` : '14 days are up: decide now') : `closed ${when(c.closed_at!)}`}</div>
              {c.details && <div className="small" style={{ marginTop: 6 }}>{c.details}</div>}
              {c.what_to_fix && <div className="small" style={{ marginTop: 4 }}><b>To fix:</b> {c.what_to_fix}</div>}
              {c.driver_response ? <q>{c.driver_response}</q> : c.status === 'open' && <div className="tiny muted" style={{ marginTop: 6 }}>No reply from the driver yet.</div>}
              {c.close_note && <div className="tiny" style={{ marginTop: 6, color: 'var(--green)', fontWeight: 700 }}>Outcome: {c.close_note}</div>}
              {c.status === 'open' && (
                <div className="row wrap" style={{ gap: 6, marginTop: 10 }}>
                  <button className="btn sm" onClick={() => close(c, 'remedied')}>Fixed{c.suspended ? ': let them drive' : ''}</button>
                  <button className="btn sm ghost" onClick={() => close(c, 'withdrawn')}>Withdraw</button>
                  <button className="btn sm red" disabled={!canRemove} title={canRemove ? '' : 'Only after the 14 days, unless it is a serious safety case'} onClick={() => close(c, 'removed')}>Remove driver</button>
                </div>
              )}
            </div>
          );
        }) : <p className="muted small">No notices. 👍</p>}
      </div>
    </div>
  );
}
