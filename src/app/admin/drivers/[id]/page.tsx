'use client';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useAdmin } from '@/lib/admin-context';
import { errorText, supabase } from '@/lib/supabase';
import { must, useData } from '@/lib/use-data';
import { openPrivateFile } from '@/lib/api';
import { money, money2, when } from '@/lib/money';
import { initials, licenceState, sizeText, waLink } from '@/lib/util';
import type { DriverContract, DriverProfile, DriverStatus, Ride, Vehicle } from '@/lib/database.types';
import { SignedContract } from '@/components/Contract';
import { DriverCases } from '@/components/DriverCases';
import { DriverMoney, DriverSafety } from '@/components/admin/DriverMoney';
import { FeedbackItem, RatingBars, avg } from '@/components/Feedback';
import { useToast } from '@/components/Toast';
import { ErrorNote, Loading, STATUS_PILL, Stat } from '@/components/ui';

/** Everything about one driver: contact, licence, car, contract, ratings and comments from riders, and their trips. */
export default function DriverProfilePage() {
  const { id } = useParams<{ id: string }>();
  const a = useAdmin();
  const toast = useToast();

  const { data, error, loading, reload } = useData(async () => {
    const sb = supabase();
    const [p, cars, st, contract, rides] = await Promise.all([
      sb.from('profiles').select('*').eq('id', id).maybeSingle<DriverProfile>(),
      sb.from('vehicles').select('*').eq('driver_id', id).returns<Vehicle[]>(),
      sb.from('driver_status').select('*').eq('driver_id', id).maybeSingle<DriverStatus>(),
      sb.from('driver_contracts').select('*').eq('driver_id', id).order('signed_at', { ascending: false }).limit(1).returns<DriverContract[]>(),
      sb.from('rides').select('*').eq('driver_id', id).order('requested_at', { ascending: false }).limit(1000).returns<Ride[]>(),
    ]);
    const list = must(rides);
    const riderIds = [...new Set(list.map((r) => r.rider_id).filter(Boolean))] as string[];
    const { data: people } = riderIds.length ? await sb.from('profiles').select('id,full_name').in('id', riderIds) : { data: [] };
    return { p: must(p), cars: must(cars), status: must(st), contract: must(contract)[0] ?? null, rides: list,
      names: new Map((people ?? []).map((x: { id: string; full_name: string }) => [x.id, x.full_name])) };
  }, [id]);

  if (loading && !data) return <Loading />;
  if (error) return <ErrorNote text={error} />;
  if (!data?.p) return <p className="muted">Driver not found, or not in your area. <Link className="link" href="/admin/drivers">Back to drivers</Link></p>;
  const d = data.p;
  const car = data.cars.find((c) => c.is_active) ?? data.cars[0];
  const real = data.rides.filter((r) => d.is_test || !r.is_test);
  const done = real.filter((r) => r.status === 'completed');
  const ratings = done.map((r) => r.rider_rating).filter((x): x is number => !!x);
  // only what riders said about this driver (a trip can also carry the driver's feedback about the rider)
  const feedback = real.filter((r) => r.rider_comment || (r.rider_rating && r.rider_rating <= 3));
  const open = feedback.filter((r) => r.feedback_status === 'open');
  const cancelledByDriver = real.filter((r) => r.status === 'cancelled' && r.cancelled_by === 'driver').length;
  const month = new Date(); month.setDate(month.getDate() - 30);
  const lic = licenceState(d.license_expiry);

  async function setTest(on: boolean) {
    if (!confirm(on ? `Make ${d.full_name} a QA TEST account? They will only see test riders, and their trips won't count in earnings.` : `Make ${d.full_name} a real driver again? They will get real ride requests.`)) return;
    const { error: e } = await supabase().from('profiles').update({ is_test: on }).eq('id', d.id);
    if (e) return toast(errorText(e), true);
    toast(on ? 'Now a test account' : 'Now a real driver'); reload();
  }
  async function suspend() {
    if (d.is_active && !confirm(`Suspend ${d.full_name}? They go offline and can't take trips.`)) return;
    const sb = supabase();
    const { error: e } = await sb.from('profiles').update({ is_active: !d.is_active }).eq('id', d.id);
    if (e) return toast(errorText(e), true);
    if (d.is_active) await sb.from('driver_status').update({ online: false }).eq('driver_id', d.id);
    toast(d.is_active ? 'Driver suspended' : 'Driver reactivated'); reload();
  }

  return (
    <>
      <p className="small" style={{ margin: '0 0 10px' }}><Link className="link" href="/admin/drivers">← All drivers</Link></p>
      <div className="panel">
        <div className="profile-head">
          {d.avatar_url ? <img className="avatar lg photo" src={d.avatar_url} alt="" /> : <div className="avatar lg">{initials(d.full_name)}</div>}
          <div className="grow">
            <h2 style={{ margin: 0 }}>{d.full_name} {d.is_test && <span className="pill test">TEST</span>}</h2>
            <div className="small muted">{a.regionName(d.region)} · driver since {new Date(d.created_at).toLocaleDateString('en-ZA', { day: 'numeric', month: 'short', year: 'numeric' })}</div>
            <div className="row wrap" style={{ gap: 6, marginTop: 8 }}>
              {!d.is_active ? <span className="pill red">Suspended</span> : data.status?.online ? <span className="pill green"><span className="dot" />Online</span> : <span className="pill">Offline</span>}
              {d.contract_version ? <span className="pill green">Agreement signed</span> : <span className="pill amber">Agreement not signed</span>}
              {d.suspended && <span className="pill red">Suspended from driving</span>}
              {d.removed_at && <span className="pill red">Removed {new Date(d.removed_at).toLocaleDateString('en-ZA')}</span>}
              {d.operating_licence_no ? <span className="pill green">Operating licence {d.operating_licence_no}</span> : <span className="pill red">No operating licence on file</span>}
              {d.rica_confirmed_at ? <span className="pill green">RICA confirmed ({d.rica_phone})</span> : <span className="pill amber">RICA not confirmed</span>}
              {lic.tone ? <span className={`pill ${lic.tone}`}>Licence: {lic.text}</span> : <span className="pill">Licence: {lic.text}</span>}
            </div>
          </div>
          <div className="row wrap" style={{ gap: 6 }}>
            {d.phone && <a className="btn sm ghost" href={`tel:${d.phone}`}>Call {d.phone}</a>}
            {d.phone && <a className="btn sm wa" target="_blank" rel="noopener" href={waLink(d.phone, `Hi ${d.full_name.split(' ')[0]}, this is the Umdriveni office.`)}>WhatsApp</a>}
            {d.email && <a className="btn sm ghost" href={`mailto:${d.email}`}>Email</a>}
          </div>
        </div>
      </div>

      <div className="cards">
        <Stat highlight label={`Rating from riders (${ratings.length})`} value={ratings.length ? `${avg(ratings).toFixed(1)}★` : '—'} />
        <Stat label="Completed trips" value={done.length} />
        <Stat label="Last 30 days" value={done.filter((r) => new Date(r.completed_at ?? r.requested_at) >= month).length} />
        <Stat label="Cancelled by driver" value={cancelledByDriver} />
        <Stat label="Earned (all time)" value={money2(done.reduce((s, r) => s + Number(r.driver_earnings ?? 0), 0))} />
        <Stat label="Needs attention" value={open.length} />
      </div>

      <DriverCases driverId={d.id} driverName={d.full_name} />

      <div className="grid2" style={{ alignItems: 'start' }}>
        <div className="panel">
          <h3>What riders say {open.length > 0 && <span className="pill red">{open.length} to check</span>}</h3>
          {ratings.length > 0 && <div style={{ marginBottom: 14 }}><RatingBars ratings={ratings} /></div>}
          <div className="stack">
            {feedback.length ? [...open, ...feedback.filter((r) => r.feedback_status !== 'open')].slice(0, 60).map((r) => <FeedbackItem key={r.id} r={r} about="driver" names={data.names} onChange={reload} />)
              : <p className="muted small">No comments or low ratings yet.</p>}
          </div>
          <p className="tiny muted" style={{ marginTop: 10 }}>Shows every comment, and every rating of 3 stars or less. A rating of 1–2 stars, or 3 stars with a comment, is marked &quot;Needs attention&quot; until you mark it dealt with.</p>
        </div>

        <div className="stack">
          <div className="panel"><h3>Car</h3>
            {car ? <div className="row" style={{ gap: 12 }}>{car.photo_url && <img className="car-thumb" src={car.photo_url} alt="" />}<div><span className="plate">{car.plate}</span><div className="small">{car.color} {car.make} {car.model} · {sizeText(car)}</div>{!car.is_active && <span className="pill red">Off the road</span>}</div></div>
              : <p className="muted small">No car added yet.</p>}
            <div className="kv" style={{ marginTop: 10 }}><span>E-hailing operating licence</span><b>{d.operating_licence_no ? `${d.operating_licence_no}${d.operating_licence_expiry ? ` · expires ${d.operating_licence_expiry}` : ''}` : 'Not given yet'}</b></div>
            <div className="kv"><span>RICA cellphone</span><b>{d.rica_phone ?? '—'}{d.rica_confirmed_at ? ` · confirmed ${new Date(d.rica_confirmed_at).toLocaleDateString('en-ZA')}` : ''}</b></div>
            <div className="kv"><span>Licence</span><b>{d.license_path ? <button className="link small" onClick={() => openPrivateFile('umdriveni-docs', d.license_path!).catch((e) => toast(errorText(e), true))}>View licence</button> : 'Not uploaded'} · expires {d.license_expiry ?? '—'}</b></div>
          </div>

          <DriverMoney driverId={d.id} first={d.full_name.split(' ')[0] || 'The driver'} isOwner={a.isOwner} />
          <DriverSafety driverId={d.id} gender={d.gender} first={d.full_name.split(' ')[0] || 'the driver'} />

          <div className="panel"><h3>Driver contract</h3>
            <p className="tiny muted" style={{ margin: '-6px 0 10px' }}>Saved on this profile when the driver signs in the app. Download or print a signed copy for your records.</p>
            <SignedContract driverId={d.id} name={d.full_name} />
          </div>

          {a.isOwner && <div className="panel"><h3>Account</h3>
            <div className="row wrap" style={{ gap: 8 }}>
              <button className="btn sm ghost" onClick={suspend}>{d.is_active ? 'Suspend driver' : 'Reactivate driver'}</button>
              <button className="btn sm ghost" onClick={() => setTest(!d.is_test)}>{d.is_test ? 'Make a real driver' : 'Make a QA test account'}</button>
            </div>
            <p className="tiny muted" style={{ marginTop: 8 }}>Test accounts only see and accept test rides, are hidden from real riders, and never count in earnings.</p>
          </div>}
        </div>
      </div>

      <div className="panel tablewrap"><h3>Trips ({real.length})</h3>
        <table><thead><tr><th>When</th><th>Rider</th><th>Route</th><th>Fare</th><th>Earned</th><th>Rating</th><th>Status</th></tr></thead><tbody>
          {real.slice(0, 100).map((r) => (
            <tr key={r.id}>
              <td>{when(r.requested_at)}</td>
              <td>{r.rider_id ? (a.isOwner ? <Link className="link" href={`/admin/riders/${r.rider_id}`}>{data.names.get(r.rider_id) ?? 'Rider'}</Link> : data.names.get(r.rider_id) ?? 'Rider') : '—'}</td>
              <td className="small">{r.pickup_address} → {r.dropoff_address}</td>
              <td>{money(r.final_fare ?? r.est_fare)}{Number(r.discount_amount) > 0 && <div className="tiny muted">−{money(r.discount_amount)} discount</div>}</td>
              <td>{r.status === 'completed' ? money2(r.driver_earnings) : '—'}</td>
              <td>{r.rider_rating ? `${r.rider_rating}★` : '—'}</td>
              <td><span className={`pill ${STATUS_PILL[r.status] ?? ''}`}>{r.status.replace('_', ' ')}</span></td>
            </tr>
          ))}
          {!real.length && <tr><td colSpan={7} className="muted">No trips yet.</td></tr>}
        </tbody></table>
      </div>
    </>
  );
}
