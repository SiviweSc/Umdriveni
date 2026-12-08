'use client';
import Link from 'next/link';
import { useState, type FormEvent } from 'react';
import { useAdmin } from '@/lib/admin-context';
import { errorText, supabase } from '@/lib/supabase';
import { must, useData } from '@/lib/use-data';
import { when } from '@/lib/money';
import { CONTRACT_VERSION } from '@/lib/contract';
import { useToast } from '@/components/Toast';
import { ErrorNote, Loading, Stat } from '@/components/ui';
import type { DriverCase } from '@/components/driver/Support';

interface Report { id: string; driver_id: string | null; case_id: string | null; kind: 'suspension' | 'termination' | 'reinstatement'; reason: string | null; created_at: string; due_by: string; sent_at: string | null; sent_to: string | null; reference: string | null }
interface Contact { code: 'pre' | 'nptr'; name: string; email: string | null; phone: string | null }
interface Drv { id: string; full_name: string; phone: string; region: string | null; is_active: boolean; is_test: boolean; suspended: boolean; removed_at: string | null;
  operating_licence_no: string | null; operating_licence_expiry: string | null; rica_confirmed_at: string | null; rica_phone: string | null; contract_version: string | null; license_expiry: string | null }
interface Car { driver_id: string; make: string; model: string; color: string | null; plate: string; is_active: boolean }

const KIND = { suspension: 'Suspension of platform access', termination: 'Termination (driver removed)', reinstatement: 'Reinstatement (suspension lifted)' };

function reportText(r: Report, d: Drv | undefined, car: Car | undefined, idNo: string | null, area: string) {
  const at = new Date(r.created_at).toLocaleString('en-ZA', { dateStyle: 'long', timeStyle: 'short', timeZone: 'Africa/Johannesburg' });
  return [
    'Dear Sir / Madam',
    '',
    'In terms of the National Land Transport Act, 2009 and the Second National Land Transport Regulations, 2025, Umdriveni (the e-hailing platform of Umvemnyama Group, Sterkspruit, Eastern Cape) notifies you of the following:',
    '',
    `Notice: ${KIND[r.kind]}`,
    `Date and time: ${at}`,
    `Operator / driver: ${d?.full_name ?? '—'}${idNo ? ` (ID ${idNo})` : ''}`,
    `Cellphone: ${d?.rica_phone || d?.phone || '—'}`,
    `E-hailing operating licence: ${d?.operating_licence_no || 'not provided to Umdriveni'}${d?.operating_licence_expiry ? ` (expires ${d.operating_licence_expiry})` : ''}`,
    `Vehicle: ${car ? `${car.color ?? ''} ${car.make} ${car.model}, registration ${car.plate}`.trim() : '—'}`,
    `Operating area: ${area}`,
    `Reason: ${r.reason ?? '—'}`,
    '',
    r.kind === 'reinstatement' ? 'The operator has remedied the matter and their access to the platform has been restored.'
      : r.kind === 'suspension' ? 'The operator\'s access to the platform is suspended and they have been given the reasons and 14 days to remedy the matter.'
      : 'The operator\'s access to the platform has been cancelled and their e-hailing service agreement with Umdriveni has ended.',
    '',
    'Please contact the Umdriveni office on WhatsApp 064 530 9892 for any further information.',
    '',
    'Kind regards',
    'Umdriveni',
  ].join('\n');
}

/** Driver compliance: regulator reports to send within 24 hours, open notices, and each driver's operating licence / RICA / agreement status. */
export default function CompliancePage() {
  const a = useAdmin();
  const toast = useToast();
  const [showSent, setShowSent] = useState(false);
  const { data, error, loading, reload } = useData(async () => {
    const sb = supabase();
    const [reports, contacts, cases, drivers, cars, contracts] = await Promise.all([
      sb.from('regulator_reports').select('*').order('created_at', { ascending: false }).limit(200).returns<Report[]>(),
      sb.from('regulator_contacts').select('*').returns<Contact[]>(),
      sb.from('driver_cases').select('*').eq('status', 'open').order('remedy_by').returns<(DriverCase & { driver_id: string })[]>(),
      sb.from('profiles').select('id,full_name,phone,region,is_active,is_test,suspended,removed_at,operating_licence_no,operating_licence_expiry,rica_confirmed_at,rica_phone,contract_version,license_expiry').eq('role', 'driver').returns<Drv[]>(),
      sb.from('vehicles').select('driver_id,make,model,color,plate,is_active').returns<Car[]>(),
      sb.from('driver_contracts').select('driver_id,id_number,signed_at').order('signed_at', { ascending: false }).returns<{ driver_id: string; id_number: string | null }[]>(),
    ]);
    const ids = new Map<string, string | null>();
    for (const c of must(contracts)) if (!ids.has(c.driver_id) || !ids.get(c.driver_id)) ids.set(c.driver_id, c.id_number);
    return { reports: must(reports), contacts: must(contacts), cases: must(cases), drivers: must(drivers), cars: must(cars), ids };
  }, []);

  if (!a.isOwner) return <p className="muted">Only the Umdriveni office can see regulator reports.</p>;

  const drv = new Map((data?.drivers ?? []).map((d) => [d.id, d]));
  const carOf = (id: string | null) => data?.cars.find((c) => c.driver_id === id && c.is_active) ?? data?.cars.find((c) => c.driver_id === id);
  const pre = data?.contacts.find((c) => c.code === 'pre'), nptr = data?.contacts.find((c) => c.code === 'nptr');
  const pending = (data?.reports ?? []).filter((r) => !r.sent_at);
  const sent = (data?.reports ?? []).filter((r) => r.sent_at);
  const today = new Date().toISOString().slice(0, 10);
  const real = (data?.drivers ?? []).filter((d) => !d.is_test && d.is_active);
  const noOL = real.filter((d) => !d.operating_licence_no || (d.operating_licence_expiry && d.operating_licence_expiry < today));
  const noRica = real.filter((d) => !d.rica_confirmed_at);
  const oldAgreement = real.filter((d) => d.contract_version !== CONTRACT_VERSION);

  async function markSent(r: Report) {
    const to = prompt('Sent to (email or office):', [pre?.email, nptr?.email].filter(Boolean).join(', ') || 'Eastern Cape Provincial Regulatory Entity');
    if (to === null) return;
    const ref = prompt('Reference number, if they gave one (optional):', '') ?? '';
    const { error: e } = await supabase().rpc('mark_report_sent', { p_report: r.id, p_sent_to: to, p_reference: ref });
    if (e) return toast(errorText(e), true);
    toast('Marked as sent'); reload();
  }
  async function saveContacts(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = Object.fromEntries(new FormData(e.currentTarget)) as Record<string, string>;
    const sb = supabase();
    for (const code of ['pre', 'nptr'] as const) {
      const { error: er } = await sb.from('regulator_contacts').update({ email: f[`${code}_email`]?.trim() || null, phone: f[`${code}_phone`]?.trim() || null, updated_at: new Date().toISOString() }).eq('code', code);
      if (er) return toast(errorText(er), true);
    }
    toast('Regulator contacts saved'); reload();
  }

  return (
    <>
      <h2>Driver compliance</h2>
      <p className="muted small" style={{ margin: '-10px 0 14px' }}>
        Every suspension, reinstatement and removal must be reported to the regulatory entity that issued the driver&apos;s operating licence (copy to the NPTR). The law gives 48 hours; Umdriveni&apos;s policy is <b>24 hours</b>. Send each report, then mark it sent.
      </p>
      <ErrorNote text={error} />
      {loading && !data ? <Loading /> : data && (
        <>
          <div className="cards">
            <Stat highlight label="Reports to send" value={pending.length} />
            <Stat label="Overdue (past 24 h)" value={pending.filter((r) => new Date(r.due_by) < new Date()).length} />
            <Stat label="Open notices" value={data.cases.length} />
            <Stat label="No valid operating licence" value={noOL.length} />
            <Stat label="RICA not confirmed" value={noRica.length} />
          </div>

          {(!pre?.email) && <div className="notice err" style={{ marginBottom: 12 }}>Add the regulators&apos; email addresses at the bottom of this page so the &quot;Email the regulator&quot; button fills them in.</div>}

          <div className="panel"><h3>Reports to send ({pending.length})</h3>
            <div className="stack">
              {pending.length ? pending.map((r) => {
                const d = drv.get(r.driver_id ?? ''), car = carOf(r.driver_id);
                const late = new Date(r.due_by) < new Date();
                const hrs = Math.round((new Date(r.due_by).getTime() - Date.now()) / 3600000);
                const text = reportText(r, d, car, data.ids.get(r.driver_id ?? '') ?? null, a.regionName(d?.region ?? null));
                const subject = `Umdriveni e-hailing platform: ${KIND[r.kind]} - ${d?.full_name ?? ''}${d?.operating_licence_no ? ` (OL ${d.operating_licence_no})` : ''}`;
                const mailto = `mailto:${encodeURIComponent(pre?.email ?? '')}?${new URLSearchParams({ ...(nptr?.email ? { cc: nptr.email } : {}), subject, body: text }).toString().replace(/\+/g, '%20')}`;
                return (
                  <div key={r.id} className={`report ${late ? 'late' : ''}`}>
                    <div className="row between wrap" style={{ gap: 8 }}>
                      <div><b>{KIND[r.kind]}</b> · {d ? <Link className="link" href={`/admin/drivers/${d.id}`}>{d.full_name}</Link> : 'Driver'}
                        <div className="tiny muted">{r.reason} · created {when(r.created_at)}</div></div>
                      <span className={`pill ${late ? 'red' : 'amber'}`}>{late ? `Overdue by ${-hrs} h` : `Send within ${hrs} h`}</span>
                    </div>
                    <details style={{ marginTop: 8 }}><summary className="small" style={{ cursor: 'pointer', fontWeight: 700 }}>See the report</summary><pre className="report-text">{text}</pre></details>
                    <div className="row wrap" style={{ gap: 6, marginTop: 8 }}>
                      <a className="btn sm" href={mailto}>Email the regulator</a>
                      <button className="btn sm ghost" onClick={() => navigator.clipboard.writeText(`${subject}\n\n${text}`).then(() => toast('Report copied'))}>Copy report</button>
                      <button className="btn sm ghost" onClick={() => markSent(r)}>Mark as sent</button>
                    </div>
                  </div>
                );
              }) : <p className="muted small">Nothing to report. 👍</p>}
            </div>
          </div>

          <div className="panel tablewrap"><h3>Open notices ({data.cases.length})</h3>
            <table><thead><tr><th>Driver</th><th>Problem</th><th>Suspended</th><th>Days left</th><th>Driver replied</th></tr></thead><tbody>
              {data.cases.length ? data.cases.map((c) => {
                const left = Math.ceil((new Date(c.remedy_by).getTime() - Date.now()) / 86400000);
                return <tr key={c.id}><td><Link className="link" href={`/admin/drivers/${c.driver_id}`}>{drv.get(c.driver_id)?.full_name ?? 'Driver'}</Link></td><td>{c.title}</td><td>{c.suspended ? 'Yes' : 'No'}</td>
                  <td>{left > 0 ? left : <span className="pill red">Time is up: decide</span>}</td><td>{c.driver_response ? 'Yes' : '—'}</td></tr>;
              }) : <tr><td colSpan={5} className="muted">No open notices.</td></tr>}
            </tbody></table>
          </div>

          <div className="panel tablewrap"><h3>Driver documents</h3>
            <p className="tiny muted" style={{ margin: '-6px 0 10px' }}>Umdriveni may not let anyone drive without a valid e-hailing operating licence (fines up to R100 000). Drivers enter their licence and confirm RICA when they sign the service agreement. To act on a gap, send a Licences &amp; documents notice from their profile.</p>
            <table><thead><tr><th>Driver</th><th>Operating licence</th><th>RICA</th><th>Agreement</th><th>Driver&apos;s licence</th><th>Status</th></tr></thead><tbody>
              {real.map((d) => (
                <tr key={d.id}>
                  <td><Link className="link" href={`/admin/drivers/${d.id}`}>{d.full_name}</Link><div className="tiny muted">{a.regionName(d.region)}</div></td>
                  <td>{d.operating_licence_no ? <>{d.operating_licence_no}{d.operating_licence_expiry && <div className={`tiny ${d.operating_licence_expiry < today ? 'red-t' : 'muted'}`}>expires {d.operating_licence_expiry}</div>}</> : <span className="pill red">Missing</span>}</td>
                  <td>{d.rica_confirmed_at ? <span className="pill green">Confirmed</span> : <span className="pill amber">Not yet</span>}</td>
                  <td>{d.contract_version === CONTRACT_VERSION ? <span className="pill green">Signed</span> : <span className="pill amber">{d.contract_version ? 'Old version' : 'Not signed'}</span>}</td>
                  <td className="small">{d.license_expiry ?? '—'}</td>
                  <td>{d.suspended ? <span className="pill red">Suspended</span> : <span className="pill green">Can drive</span>}</td>
                </tr>
              ))}
            </tbody></table>
            {oldAgreement.length > 0 && <p className="tiny muted" style={{ marginTop: 8 }}>{oldAgreement.length} driver{oldAgreement.length === 1 ? ' has' : 's have'} not signed the new service agreement yet. The driver app asks them every time they open it.</p>}
          </div>

          <div className="panel"><h3>Sent reports ({sent.length})</h3>
            <button className="link small" onClick={() => setShowSent(!showSent)}>{showSent ? 'Hide' : 'Show'}</button>
            {showSent && <div className="tablewrap"><table><thead><tr><th>Sent</th><th>Driver</th><th>Report</th><th>To</th><th>Reference</th></tr></thead><tbody>
              {sent.map((r) => <tr key={r.id}><td>{when(r.sent_at!)}</td><td>{drv.get(r.driver_id ?? '')?.full_name ?? '—'}</td><td>{KIND[r.kind]}</td><td className="small">{r.sent_to}</td><td>{r.reference ?? '—'}</td></tr>)}
            </tbody></table></div>}
          </div>

          <div className="panel"><h3>Regulator contacts</h3>
            <p className="tiny muted" style={{ margin: '-6px 0 10px' }}>Get the correct addresses from the Eastern Cape Department of Transport (Provincial Regulatory Entity) and the National Public Transport Regulator, and keep them up to date here.</p>
            <form className="grid2" onSubmit={saveContacts}>
              {data.contacts.sort((x) => (x.code === 'pre' ? -1 : 1)).map((c) => (
                <div key={c.code} className="stack">
                  <b className="small">{c.name}</b>
                  <input className="input" name={`${c.code}_email`} type="email" defaultValue={c.email ?? ''} placeholder="Email address" />
                  <input className="input" name={`${c.code}_phone`} type="tel" defaultValue={c.phone ?? ''} placeholder="Phone (optional)" />
                </div>
              ))}
              <div><button className="btn">Save contacts</button></div>
            </form>
          </div>
        </>
      )}
    </>
  );
}
