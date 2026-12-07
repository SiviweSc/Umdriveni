'use client';
import Link from 'next/link';
import { useState } from 'react';
import { useAdmin } from '@/lib/admin-context';
import { supabase } from '@/lib/supabase';
import { must, useData } from '@/lib/use-data';
import type { Ride } from '@/lib/database.types';
import { FeedbackItem } from '@/components/Feedback';
import { ErrorNote, Loading } from '@/components/ui';

/** Ratings and comments that need the office: low ratings, comments and rider flags, in both directions. */
export default function FeedbackPage() {
  const a = useAdmin();
  const [tab, setTab] = useState<'open' | 'all'>('open');
  const { data, error, loading, reload } = useData(async () => {
    const sb = supabase();
    let q = sb.from('rides').select('*').eq('is_test', false).order('requested_at', { ascending: false }).limit(300);
    q = tab === 'open' ? q.eq('feedback_status', 'open')
      : q.or('rider_comment.not.is.null,driver_comment.not.is.null,rider_flag.not.is.null,rider_rating.lte.3,driver_rating.lte.3');
    if (a.region) q = q.eq('region', a.region);
    const rides = must(await q.returns<Ride[]>());
    const ids = [...new Set(rides.flatMap((r) => [r.rider_id, r.driver_id]).filter(Boolean))] as string[];
    const { data: people } = ids.length ? await sb.from('profiles').select('id,full_name').in('id', ids) : { data: [] };
    return { rides, names: new Map((people ?? []).map((x: { id: string; full_name: string }) => [x.id, x.full_name])) };
  }, [tab, a.region]);

  // a trip can have feedback in both directions: about the driver (from the rider) and about the rider (from the driver)
  const aboutDriver = (r: Ride) => !!(r.rider_comment || (r.rider_rating && r.rider_rating <= 3));
  const aboutRider = (r: Ride) => !!(r.driver_comment || r.rider_flag || (r.driver_rating && r.driver_rating <= 3));

  return (
    <>
      <h2>Ratings &amp; feedback · {a.regionLabel}</h2>
      <p className="muted small" style={{ margin: '-10px 0 14px' }}>Low ratings (1–2★, or 3★ with a comment), rider flags like rude or no-show, and every comment. Call or WhatsApp the person, then mark it dealt with and note what you did.</p>
      <div className="seg"><button className={tab === 'open' ? 'on' : ''} onClick={() => setTab('open')}>Needs attention{tab === 'open' && data ? ` (${data.rides.length})` : ''}</button><button className={tab === 'all' ? 'on' : ''} onClick={() => setTab('all')}>All comments &amp; low ratings</button></div>
      <ErrorNote text={error} />
      {loading && !data ? <Loading /> : data && (
        data.rides.length ? (
          <div className="grid2" style={{ alignItems: 'start' }}>
            <div className="panel"><h3>About drivers</h3><div className="stack">
              {data.rides.filter(aboutDriver).map((r) => (
                <div key={r.id}><div className="small" style={{ fontWeight: 800, margin: '4px 2px' }}>{r.driver_id ? <Link className="link" href={`/admin/drivers/${r.driver_id}`}>{data.names.get(r.driver_id) ?? 'Driver'}</Link> : 'No driver'}</div>
                  <FeedbackItem r={r} about="driver" names={data.names} onChange={reload} /></div>
              ))}
              {!data.rides.some(aboutDriver) && <p className="muted small">Nothing here.</p>}
            </div></div>
            <div className="panel"><h3>About riders</h3><div className="stack">
              {data.rides.filter(aboutRider).map((r) => (
                <div key={r.id}><div className="small" style={{ fontWeight: 800, margin: '4px 2px' }}>{r.rider_id ? (a.isOwner ? <Link className="link" href={`/admin/riders/${r.rider_id}`}>{data.names.get(r.rider_id) ?? 'Rider'}</Link> : data.names.get(r.rider_id) ?? 'Rider') : 'Deleted account'}</div>
                  <FeedbackItem r={r} about="rider" names={data.names} onChange={reload} /></div>
              ))}
              {!data.rides.some(aboutRider) && <p className="muted small">Nothing here.</p>}
            </div></div>
          </div>
        ) : <div className="panel"><p className="muted">{tab === 'open' ? 'Nothing needs attention right now. 🎉' : 'No comments or low ratings yet.'}</p></div>
      )}
    </>
  );
}
