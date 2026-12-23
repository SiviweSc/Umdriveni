'use client';
import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useAdmin } from '@/lib/admin-context';
import { errorText, supabase } from '@/lib/supabase';
import { must, useData } from '@/lib/use-data';
import { money, money2, when } from '@/lib/money';
import { initials, phoneVerified, waLink } from '@/lib/util';
import { RiderFace } from '@/components/driver/Trip';
import type { Profile, Referral, Ride } from '@/lib/database.types';
import { FLAG_LABEL, FeedbackItem, RatingBars, avg } from '@/components/Feedback';
import { useToast } from '@/components/Toast';
import { MaskedEmail } from '@/components/MaskedEmail';
import { ErrorNote, Loading, STATUS_PILL, Stat } from '@/components/ui';

/** Everything about one rider: contact, how drivers rate them, flags and comments, invites and discounts, and their trips. */
export default function RiderProfilePage() {
  const { id } = useParams<{ id: string }>();
  const a = useAdmin();
  const toast = useToast();

  const { data, error, loading, reload } = useData(async () => {
    const sb = supabase();
    const [p, rides, invited, wallet, dues] = await Promise.all([
      sb.from('profiles').select('*').eq('id', id).maybeSingle<Profile & { date_of_birth: string | null }>(),
      sb.from('rides').select('*').eq('rider_id', id).order('requested_at', { ascending: false }).limit(1000).returns<Ride[]>(),
      sb.from('referrals').select('*').eq('referrer_id', id).order('created_at', { ascending: false }).returns<Referral[]>(),
      sb.rpc('wallet_balance', { p_user: id }),
      sb.from('rider_dues').select('id,amount,trip_on,status,collected_at').eq('rider_id', id).order('trip_on', { ascending: false }),
    ]);
    const prof = must(p), list = must(rides), refs = must(invited);
    const ids = [...new Set([...list.map((r) => r.driver_id), ...refs.map((r) => r.friend_id), prof?.referred_by].filter(Boolean))] as string[];
    const { data: people } = ids.length ? await sb.from('profiles').select('id,full_name').in('id', ids) : { data: [] };
    return { p: prof, rides: list, refs, wallet: Number(wallet.data ?? 0),
      dues: (dues.data ?? []) as { id: string; amount: number; trip_on: string; status: string; collected_at: string | null }[],
      names: new Map((people ?? []).map((x: { id: string; full_name: string }) => [x.id, x.full_name])) };
  }, [id]);

  if (!a.isOwner) return <p className="muted">Only the Umdriveni office can see rider profiles.</p>;
  if (loading && !data) return <Loading />;
  if (error) return <ErrorNote text={error} />;
  if (!data?.p) return <p className="muted">Rider not found. <Link className="link" href="/admin/riders">Back to riders</Link></p>;
  const r0 = data.p;
  const done = data.rides.filter((r) => r.status === 'completed');
  const theirRatings = data.rides.map((r) => r.driver_rating).filter((x): x is number => !!x);
  const gaveRatings = done.map((r) => r.rider_rating).filter((x): x is number => !!x);
  const aboutThem = data.rides.filter((r) => r.driver_comment || r.rider_flag || (r.driver_rating && r.driver_rating <= 3));
  const open = aboutThem.filter((r) => r.feedback_status === 'open');
  const theirComments = data.rides.filter((r) => r.rider_comment);
  const noShows = data.rides.filter((r) => r.rider_flag === 'no_show').length;
  const discounts = data.rides.filter((r) => r.status === 'completed' && Number(r.discount_amount) > 0);
  const avail = data.refs.filter((x) => x.status === 'available').length, used = data.refs.filter((x) => x.status === 'used').length;

  async function setTest(on: boolean) {
    if (!confirm(on ? `Make ${r0.full_name} a QA TEST account? Their rides will only go to test drivers and never count in earnings.` : `Make ${r0.full_name} a real rider again?`)) return;
    const { error: e } = await supabase().from('profiles').update({ is_test: on }).eq('id', r0.id);
    if (e) return toast(errorText(e), true);
    toast(on ? 'Now a test account' : 'Now a real rider'); reload();
  }
  async function suspend() {
    if (r0.is_active && !confirm(`Suspend ${r0.full_name}? They won't be able to book rides.`)) return;
    const { error: e } = await supabase().from('profiles').update({ is_active: !r0.is_active }).eq('id', r0.id);
    if (e) return toast(errorText(e), true);
    toast(r0.is_active ? 'Rider suspended' : 'Rider reactivated'); reload();
  }

  return (
    <>
      <p className="small" style={{ margin: '0 0 10px' }}><Link className="link" href="/admin/riders">← All riders</Link></p>
      <div className="panel">
        <div className="profile-head">
          {r0.avatar_url ? <img className="avatar lg photo" src={r0.avatar_url} alt="" /> : <div className="avatar lg">{initials(r0.full_name)}</div>}
          <div className="grow">
            <h2 style={{ margin: 0 }}>{r0.full_name} {r0.is_test && <span className="pill test">TEST</span>}</h2>
            <div className="small muted">Rider since {new Date(r0.created_at).toLocaleDateString('en-ZA', { day: 'numeric', month: 'short', year: 'numeric' })}{r0.referred_by ? <> · invited by <Link className="link" href={`/admin/riders/${r0.referred_by}`}>{data.names.get(r0.referred_by) ?? 'a rider'}</Link></> : ''}</div>
            <div className="row wrap" style={{ gap: 6, marginTop: 8 }}>
              {r0.is_active ? <span className="pill green">Active</span> : <span className="pill red">Suspended</span>}
              {noShows > 0 && <span className="pill amber">{noShows} no-show{noShows > 1 ? 's' : ''}</span>}
              {r0.ref_code && <span className="pill">Invite code {r0.ref_code}</span>}
              {phoneVerified(r0) ? <span className="pill green">Number verified</span> : <span className="pill amber">Number not verified</span>}
              {r0.id_status === 'verified' ? <span className="pill green">ID checked</span> : r0.id_status === 'pending' ? <span className="pill amber">ID to check</span> : r0.id_status === 'rejected' ? <span className="pill red">ID rejected</span> : null}
              {r0.face_path ? <span className="pill green">Safety selfie{r0.face_live ? ' · live check' : ' · no live check'}</span> : <span className="pill amber">No safety selfie</span>}
            </div>
          </div>
          <div className="row wrap" style={{ gap: 6 }}>
            {r0.phone && <a className="btn sm ghost" href={`tel:${r0.phone}`}>Call {r0.phone}</a>}
            {r0.phone && <a className="btn sm wa" target="_blank" rel="noopener" href={waLink(r0.phone, `Hi ${r0.full_name.split(' ')[0]}, this is the Umdriveni office.`)}>WhatsApp</a>}
          </div>
        </div>
      </div>

      {r0.id_doc_path && <IdDocPanel rider={r0} onChange={reload} />}
      {r0.face_path && <div className="panel" style={{ marginTop: 12 }}><div className="row" style={{ gap: 14, alignItems: 'center' }}>
        <RiderFace path={r0.face_path} className="rider-face lg" caption={`${r0.full_name ?? 'Rider'} · safety selfie`} />
        <div className="grow small"><b>Safety selfie</b> · taken {r0.face_at ? when(r0.face_at) : ''}{r0.face_live ? ' with the blink check' : ' without the blink check (camera only): check it by eye'}. Only drivers on this rider&apos;s trips and the office see it. <b>Click the photo to see it full size.</b></div>
        <button className="btn sm ghost" onClick={async () => { if (!confirm('Ask this rider to take a new safety selfie? They can\'t book until they do.')) return; const { error: e } = await supabase().rpc('reset_face_photo', { p_rider: r0.id }); if (e) return toast(errorText(e), true); toast('Selfie cleared'); reload(); }}>Ask for a new selfie</button>
      </div></div>}

      {data.dues.length > 0 && <div className="panel" style={{ marginTop: 12 }}><h3>Waiting fees on their account</h3>
        {data.dues.map((d) => <div key={d.id} className="kv"><span>Waiting fee · trip {d.trip_on}<div className="tiny muted">{d.status === 'owed' ? 'Not paid yet: added to their next ride (cash)' : d.status === 'collected' ? `Paid ${d.collected_at ? when(d.collected_at) : ''}` : 'Waived by the office'}</div></span>
          <b>{money2(Number(d.amount))} {d.status === 'owed' && <button className="link small" style={{ marginLeft: 8 }} onClick={async () => { if (!confirm(`Let the rider off this ${money2(Number(d.amount))}? The driver won't get their share.`)) return; const { error: e } = await supabase().rpc('waive_rider_due', { p_id: d.id }); if (e) return toast(errorText(e), true); toast('Waived'); reload(); }}>Waive</button>}</b></div>)}
      </div>}

      <div className="cards">
        <Stat highlight label={`Rating from drivers (${theirRatings.length})`} value={theirRatings.length ? `${avg(theirRatings).toFixed(1)}★` : '—'} />
        <Stat label="Completed trips" value={done.length} />
        <Stat label="Cancelled by them" value={data.rides.filter((r) => r.status === 'cancelled' && r.cancelled_by === 'rider').length} />
        <Stat label="Stars they give drivers" value={gaveRatings.length ? `${avg(gaveRatings).toFixed(1)}★` : '—'} />
        <Stat label="Wallet" value={money2(data.wallet)} />
        <Stat label="Spent (paid)" value={money2(done.reduce((s, r) => s + Number(r.final_fare ?? r.est_fare) - Number(r.discount_amount ?? 0), 0))} />
      </div>

      <div className="grid2" style={{ alignItems: 'start' }}>
        <div className="panel">
          <h3>What drivers say {open.length > 0 && <span className="pill red">{open.length} to check</span>}</h3>
          {theirRatings.length > 0 && <div style={{ marginBottom: 14 }}><RatingBars ratings={theirRatings} /></div>}
          <div className="stack">
            {aboutThem.length ? [...open, ...aboutThem.filter((r) => r.feedback_status !== 'open')].slice(0, 60).map((r) => <FeedbackItem key={r.id} r={r} about="rider" names={data.names} onChange={reload} />)
              : <p className="muted small">No flags, comments or low ratings from drivers.</p>}
          </div>
          <p className="tiny muted" style={{ marginTop: 10 }}>Flags drivers can give: {Object.values(FLAG_LABEL).join(', ')}.</p>
        </div>

        <div className="stack">
          <div className="panel"><h3>Their comments about drivers</h3>
            <div className="stack">{theirComments.length ? theirComments.slice(0, 30).map((r) => <FeedbackItem key={r.id} r={r} about="driver" names={data.names} onChange={reload} />) : <p className="muted small">None yet.</p>}</div>
          </div>
          <div className="panel"><h3>Invites and discounts</h3>
            <div className="kv"><span>Friends who joined with their code</span><b>{data.refs.length}</b></div>
            <div className="kv"><span>Discounted trips ready · used</span><b>{avail} · {used}</b></div>
            <div className="kv"><span>Trips with a discount</span><b>{discounts.length} · {money2(discounts.reduce((s, r) => s + Number(r.discount_amount), 0))} off</b></div>
            {data.refs.length > 0 && <div className="stack" style={{ marginTop: 10 }}>{data.refs.slice(0, 20).map((x) => (
              <div key={x.id} className="kv"><span><Link className="link" href={`/admin/riders/${x.friend_id}`}>{data.names.get(x.friend_id) ?? 'Friend'}</Link><div className="tiny muted">joined {when(x.created_at)}{x.void_reason ? ` · ${x.void_reason}` : ''}</div></span>
                <span className={`pill ${x.status === 'available' ? 'green' : x.status === 'void' ? 'amber' : ''}`}>{x.status === 'available' ? 'Ready' : x.status === 'used' ? 'Used' : 'Not counted'}</span></div>))}</div>}
          </div>
          <div className="panel"><h3>Account</h3>
            <div className="kv"><span>Email</span><b><MaskedEmail userId={r0.id} masked={r0.email} canReveal={a.isOwner} withMailto /></b></div>
            {r0.date_of_birth && <div className="kv"><span>Date of birth</span><b>{r0.date_of_birth}</b></div>}
            <div className="row wrap" style={{ gap: 8, marginTop: 10 }}>
              {r0.id !== a.profile?.id && <button className="btn sm ghost" onClick={suspend}>{r0.is_active ? 'Suspend rider' : 'Reactivate rider'}</button>}
              <button className="btn sm ghost" onClick={() => setTest(!r0.is_test)}>{r0.is_test ? 'Make a real rider' : 'Make a QA test account'}</button>
            </div>
          </div>
        </div>
      </div>

      <div className="panel tablewrap"><h3>Trips ({data.rides.length})</h3>
        <table><thead><tr><th>When</th><th>Driver</th><th>Route</th><th>Paid</th><th>They gave</th><th>Driver gave</th><th>Status</th></tr></thead><tbody>
          {data.rides.slice(0, 100).map((r) => (
            <tr key={r.id}>
              <td>{when(r.requested_at)}{r.is_test && <> <span className="pill test">TEST</span></>}</td>
              <td>{r.driver_id ? <Link className="link" href={`/admin/drivers/${r.driver_id}`}>{data.names.get(r.driver_id) ?? 'Driver'}</Link> : '—'}</td>
              <td className="small">{r.pickup_address} → {r.dropoff_address}{(r.stops?.length ?? 0) > 0 && <span className="tiny muted"> (via {r.stops!.map((x) => x.address).join(', ')})</span>}</td>
              <td>{money(Number(r.final_fare ?? r.est_fare) - Number(r.discount_amount ?? 0))}{Number(r.discount_amount) > 0 && <div className="tiny muted">{r.discount_kind === 'promo' ? r.discount_code : 'invite reward'} −{money(r.discount_amount)}</div>}</td>
              <td>{r.rider_rating ? `${r.rider_rating}★` : '—'}</td>
              <td>{r.driver_rating ? `${r.driver_rating}★` : '—'}{r.rider_flag && <div className="tiny">{FLAG_LABEL[r.rider_flag]}</div>}</td>
              <td><span className={`pill ${STATUS_PILL[r.status] ?? ''}`}>{r.status.replace('_', ' ')}</span></td>
            </tr>
          ))}
          {!data.rides.length && <tr><td colSpan={7} className="muted">No trips yet.</td></tr>}
        </tbody></table>
      </div>
    </>
  );
}

/** The rider's ID or passport photo (private bucket rider-ids): view it full size, then accept or reject. */
function IdDocPanel({ rider, onChange }: { rider: Profile; onChange: () => void }) {
  const toast = useToast();
  const [url, setUrl] = useState<string | null>(null), [big, setBig] = useState(false);
  useEffect(() => {
    supabase().storage.from('rider-ids').createSignedUrl(rider.id_doc_path!, 600).then(({ data }) => setUrl(data?.signedUrl ?? null));
  }, [rider.id_doc_path]);
  const review = async (ok: boolean) => {
    let note: string | null = null;
    if (!ok) { note = prompt('Why? The rider sees this (e.g. "Photo is blurry", "Name doesn\'t match")', 'The photo is not clear. Please send a sharp photo of the whole document.'); if (note === null) return; }
    else if (!confirm(`Accept ${rider.full_name}'s ${rider.id_doc_type === 'passport' ? 'passport' : 'ID'}? Check the name matches and the face matches the safety selfie.`)) return;
    const { error: e } = await supabase().rpc('review_id_doc', { p_rider: rider.id, p_ok: ok, p_note: note });
    if (e) return toast(errorText(e), true);
    toast(ok ? 'ID accepted. The rider was told in their Inbox' : 'ID rejected. The rider was told in their Inbox'); onChange();
  };
  return (
    <div className="panel" style={{ marginTop: 12 }}><div className="row" style={{ gap: 14, alignItems: 'center', flexWrap: 'wrap' }}>
      {url ? <button type="button" className="face-btn" onClick={() => setBig(true)} title="Click to view full size"><img className="rider-face lg" src={url} alt="ID document" /></button> : <div className="rider-face lg" />}
      <div className="grow small"><b>{rider.id_doc_type === 'passport' ? 'Passport' : 'ID document'}</b> · sent {rider.id_submitted_at ? when(rider.id_submitted_at) : ''}
        {rider.id_status === 'verified' && <> · <b style={{ color: '#1D6B3C' }}>accepted</b></>}{rider.id_status === 'rejected' && <> · <b style={{ color: '#B3261E' }}>rejected</b>{rider.id_note ? `: ${rider.id_note}` : ''}</>}
        <div className="tiny muted">Only the office can see this. Check that the name matches and the face matches the safety selfie. <b>Click the photo to see it full size.</b></div></div>
      {rider.id_status === 'pending' && <div className="row" style={{ gap: 8 }}>
        <button className="btn sm" onClick={() => review(true)}>Accept</button><button className="btn sm ghost" onClick={() => review(false)}>Reject</button></div>}
      {rider.id_status === 'verified' && <button className="btn sm ghost" onClick={() => review(false)}>Undo: reject</button>}
    </div>
    {big && url && <div className="face-zoom" role="dialog" aria-modal="true" onClick={() => setBig(false)}>
      <button type="button" className="face-zoom-x" aria-label="Close" onClick={() => setBig(false)}>✕</button>
      <img src={url} alt="ID document, full size" onClick={(e) => e.stopPropagation()} style={{ maxWidth: 'min(94vw, 1000px)' }} />
      <p>{rider.full_name} · {rider.id_doc_type === 'passport' ? 'passport' : 'ID'} · click outside to close</p></div>}
    </div>
  );
}
