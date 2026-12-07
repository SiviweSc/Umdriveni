'use client';
import { useState, type FormEvent } from 'react';
import Link from 'next/link';
import { useAdmin } from '@/lib/admin-context';
import { errorText, supabase } from '@/lib/supabase';
import { must, useData } from '@/lib/use-data';
import { callFn, openPrivateFile } from '@/lib/api';
import { initials, licenceState, sizeText, tempPassword, waLink } from '@/lib/util';
import type { DriverProfile, DriverStatus, Vehicle } from '@/lib/database.types';
import { useToast } from '@/components/Toast';
import { ErrorNote, Loading } from '@/components/ui';

type Login = { title: string; name: string; email: string; phone: string; password: string };

export default function DriversPage() {
  const a = useAdmin();
  const toast = useToast();
  const [pw, setPw] = useState(tempPassword());
  const [busy, setBusy] = useState(false);
  const [login, setLogin] = useState<Login | null>(null);
  const prefill = typeof window !== 'undefined' ? new URLSearchParams(location.search) : null;

  const { data, error, loading, reload } = useData(async () => {
    const sb = supabase();
    let dq = sb.from('profiles').select('*').eq('role', 'driver').order('full_name');
    if (a.region) dq = dq.eq('region', a.region);
    const [drivers, cars, status, rated] = await Promise.all([dq.returns<DriverProfile[]>(), sb.from('vehicles').select('*').returns<Vehicle[]>(), sb.from('driver_status').select('*').returns<DriverStatus[]>(),
      sb.from('rides').select('driver_id,rider_rating,feedback_status,rider_comment').not('driver_id', 'is', null).or('rider_rating.not.is.null,feedback_status.eq.open').limit(10000)
        .returns<{ driver_id: string; rider_rating: number | null; feedback_status: string | null; rider_comment: string | null }[]>()]);
    const stars = new Map<string, { n: number; sum: number; open: number }>();
    for (const r of must(rated)) {
      const x = stars.get(r.driver_id) ?? { n: 0, sum: 0, open: 0 };
      if (r.rider_rating) { x.n++; x.sum += r.rider_rating; }
      if (r.feedback_status === 'open') x.open++;
      stars.set(r.driver_id, x);
    }
    return { drivers: must(drivers), cars: must(cars), online: new Map(must(status).map((s) => [s.driver_id, s.online])), stars };
  }, [a.region]);

  const own = a.isOwner;
  const showArea = own && !a.region && a.regions.length > 1;
  const appUrl = typeof location !== 'undefined' ? location.origin + '/' : 'https://www.umdriveni.app/';
  const loginText = (l: Login) => `Hi ${l.name.split(' ')[0]}, welcome to Umdriveni! Your driver login:\n\nWebsite: ${appUrl}\nEmail: ${l.email}\nTemporary password: ${l.password}\n\nOpen the link on your phone, tap "I'm an Umdriveni driver", sign in, then set your own password, add your photo and your car.`;

  async function create(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = Object.fromEntries(new FormData(e.currentTarget)) as Record<string, string>;
    setBusy(true);
    try {
      await callFn('admin-users', { action: 'create_user', role: 'driver', full_name: f.full_name!.trim(), email: f.email!.trim(), phone: f.phone!.trim(), password: pw, region: f.region });
      setLogin({ title: `Login created for ${f.full_name!.trim()}. Send it to them:`, name: f.full_name!.trim(), email: f.email!.trim().toLowerCase(), phone: f.phone!.trim(), password: pw });
      toast('Driver login created'); setPw(tempPassword()); (e.target as HTMLFormElement).reset(); reload();
    } catch (err) { toast(errorText(err), true); }
    setBusy(false);
  }
  async function resetPassword(d: DriverProfile) {
    if (!confirm(`Reset ${d.full_name}'s password to a new temporary password? They will have to set their own again when they sign in.`)) return;
    const p = tempPassword();
    try { await callFn('admin-users', { action: 'set_password', user_id: d.id, password: p }); setLogin({ title: `New temporary password for ${d.full_name}:`, name: d.full_name, email: d.email, phone: d.phone, password: p }); reload(); }
    catch (err) { toast(errorText(err), true); }
  }
  async function suspend(d: DriverProfile) {
    const sb = supabase();
    const { error: e } = await sb.from('profiles').update({ is_active: !d.is_active }).eq('id', d.id);
    if (e) return toast(errorText(e), true);
    if (d.is_active) await sb.from('driver_status').update({ online: false }).eq('driver_id', d.id);
    toast(d.is_active ? `${d.full_name} suspended` : `${d.full_name} reactivated`); reload();
  }
  async function move(d: DriverProfile, region: string) {
    const { error: e } = await supabase().from('profiles').update({ region }).eq('id', d.id);
    if (e) return toast(errorText(e), true);
    toast(`${d.full_name} moved to ${a.regionName(region)}`); reload();
  }

  const stage = (d: DriverProfile) => !d.is_active ? <span className="pill red">Suspended</span>
    : d.must_change_password ? <span className="pill amber">Not signed in yet</span>
    : !d.onboarded ? <span className="pill amber">Setting up</span>
    : data?.online.get(d.id) ? <span className="pill green"><span className="dot" />Online</span> : <span className="pill">Offline</span>;

  return (
    <>
      <h2>Drivers · {a.regionLabel}</h2>
      {!own && <p className="small muted" style={{ margin: '-10px 0 14px' }}>The drivers in {a.regionName(a.profile?.region)}. Check each driver&apos;s licence and car before they take trips. To add or suspend a driver, contact the Umdriveni office.</p>}
      {own && (
        <div className="panel"><h3>Add a driver</h3>
          <p className="small muted" style={{ margin: '-6px 0 14px' }}>Drivers can&apos;t sign up in the app. Create their login here and send it to them. On first sign-in they set their own password, add their photo and their car.</p>
          <form className="grid2" onSubmit={create}>
            <div><label htmlFor="dn">Name and surname</label><input id="dn" className="input" name="full_name" required defaultValue={prefill?.get('name') ?? ''} /></div>
            <div><label htmlFor="de">Email</label><input id="de" className="input" name="email" type="email" required defaultValue={prefill?.get('email') ?? ''} /></div>
            <div><label htmlFor="dp">Cellphone</label><input id="dp" className="input" name="phone" type="tel" required placeholder="072 123 4567" defaultValue={prefill?.get('phone') ?? ''} /></div>
            <div><label htmlFor="dw">Temporary password</label><div className="row"><input id="dw" className="input" value={pw} onChange={(e) => setPw(e.target.value)} minLength={8} required /><button type="button" className="btn sm ghost" onClick={() => setPw(tempPassword())}>New</button></div></div>
            <div><label htmlFor="dr">Area</label><select id="dr" className="input" name="region" defaultValue={a.region || a.regions[0]?.id}>{a.regions.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}</select></div>
            <div style={{ alignSelf: 'end' }}><button className="btn" disabled={busy}>{busy ? 'Creating…' : 'Create driver login'}</button></div>
          </form>
          {login && (
            <div className="notice ok" style={{ marginTop: 14 }}>
              <b>{login.title}</b>
              <div style={{ marginTop: 8, fontFamily: 'ui-monospace, monospace', fontSize: 13 }}>Email: {login.email}<br />Temporary password: {login.password}</div>
              <div className="row wrap" style={{ marginTop: 10 }}>
                <a className="btn sm wa" target="_blank" rel="noopener" href={waLink(login.phone, loginText(login))}>Send on WhatsApp</a>
                <button className="btn sm ghost" onClick={() => { navigator.clipboard.writeText(loginText(login)); toast('Copied'); }}>Copy message</button>
              </div>
            </div>
          )}
        </div>
      )}
      {own && data && <ContractSwitch signed={data.drivers.filter((d) => d.contract_version && !d.is_test).length} total={data.drivers.filter((d) => !d.is_test).length} />}
      <ErrorNote text={error} />
      {loading && !data ? <Loading /> : data && (
        <div className="panel tablewrap"><h3>Drivers ({data.drivers.length})</h3>
          <table><thead><tr><th /><th>Name</th>{showArea && <th>Area</th>}<th>Phone</th><th>Email</th><th>Licence</th><th>Car</th><th>Rating</th><th>Contract</th><th>Status</th><th /></tr></thead><tbody>
            {data.drivers.length ? data.drivers.map((d) => {
              const c = data.cars.find((x) => x.driver_id === d.id);
              const lic = licenceState(d.license_expiry);
              return (
                <tr key={d.id}>
                  <td>{d.avatar_url ? <img className="avatar sm photo" src={d.avatar_url} alt="" /> : <div className="avatar sm">{initials(d.full_name)}</div>}</td>
                  <td><Link className="link" href={`/admin/drivers/${d.id}`}><b>{d.full_name}</b></Link>{d.is_test && <span className="pill test" style={{ marginLeft: 6 }}>TEST</span>}</td>
                  {showArea && <td><select className="input" style={{ padding: 6 }} value={d.region ?? ''} onChange={(e) => move(d, e.target.value)} aria-label={`Area for ${d.full_name}`}>{a.regions.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}</select></td>}
                  <td>{d.phone}</td><td>{d.email}</td>
                  <td>{d.license_path ? <><button className="link small" onClick={() => openPrivateFile('umdriveni-docs', d.license_path!).catch((e) => toast(errorText(e), true))}>View licence</button><div className="tiny">{lic.tone ? <span className={`pill ${lic.tone}`}>{lic.text}</span> : <span className="muted">{lic.text}</span>}</div></> : <span className="muted small">Not uploaded</span>}</td>
                  <td>{c ? <div className="row" style={{ gap: 8 }}>{c.photo_url && <img className="car-thumb" src={c.photo_url} alt="" />}<div><span className="plate">{c.plate}</span><div className="tiny muted">{c.color} {c.make} {c.model} · {sizeText(c)}</div></div></div> : <span className="muted">Not added yet</span>}</td>
                  <td>{(() => { const st = data.stars.get(d.id); return st?.n ? <><b>{(st.sum / st.n).toFixed(1)}★</b> <span className="tiny muted">({st.n})</span>{st.open > 0 && <div><Link href={`/admin/drivers/${d.id}`} className="pill red">{st.open} to check</Link></div>}</> : <span className="muted small">No ratings</span>; })()}</td>
                  <td>{d.contract_version ? <span className="pill green" title={`Signed ${d.contract_signed_at ? new Date(d.contract_signed_at).toLocaleDateString('en-ZA') : ''}`}>Signed</span> : <span className="pill amber">Not signed</span>}</td>
                  <td>{stage(d)}</td>
                  <td className="row" style={{ gap: 6, justifyContent: 'flex-end' }}>{own && <>
                    <button className="btn sm ghost" onClick={() => resetPassword(d)}>Reset password</button>
                    <button className="btn sm ghost" onClick={() => suspend(d)}>{d.is_active ? 'Suspend' : 'Reactivate'}</button>
                  </>}</td>
                </tr>
              );
            }) : <tr><td colSpan={11} className="muted">No drivers yet.{own ? ' Create a driver login above.' : ''}</td></tr>}
          </tbody></table>
        </div>
      )}
    </>
  );
}

/** Owner: how many drivers signed the contract, and the switch that makes it required to go online. */
function ContractSwitch({ signed, total }: { signed: number; total: number }) {
  const a = useAdmin();
  const toast = useToast();
  const on = !!a.settings?.contract_required;
  async function flip() {
    if (!on && signed < total && !confirm(`${total - signed} driver${total - signed > 1 ? 's have' : ' has'} not signed yet. They won't be able to go online or accept rides until they sign in the driver app. Switch it on?`)) return;
    const { error } = await supabase().from('settings').update({ contract_required: !on }).eq('id', 1);
    if (error) return toast(errorText(error), true);
    toast(!on ? 'Drivers must now sign the contract to go online' : 'Contract no longer required to go online'); a.refresh();
  }
  return (
    <div className="panel row between wrap" style={{ gap: 12 }}>
      <div><h3 style={{ margin: 0 }}>Driver contract</h3>
        <div className="small muted">{signed} of {total} drivers have signed. {on ? <b>Required: unsigned drivers can&apos;t go online.</b> : 'Not required yet: the driver app still asks every driver to sign first.'}</div></div>
      <button className={`btn sm ${on ? 'ghost' : ''}`} onClick={flip}>{on ? 'Stop requiring it' : 'Require a signed contract'}</button>
    </div>
  );
}
