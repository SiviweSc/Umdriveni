'use client';
import Link from 'next/link';
import { useState } from 'react';
import { errorText, supabase } from '@/lib/supabase';
import { money, when } from '@/lib/money';
import type { Ride } from '@/lib/database.types';
import { useToast } from './Toast';

export const FLAG_LABEL: Record<string, string> = { no_show: "Didn't show up", not_serious: 'Not a real request', rude: 'Rude or unsafe', other: 'Other problem' };
export const starsText = (n: number | null | undefined) => (n ? '★'.repeat(n) + '☆'.repeat(5 - n) : '');

/**
 * One trip's feedback.
 * about="driver": what the rider said about the driver (rider_rating, rider_comment).
 * about="rider": what the driver said about the rider (driver_rating, rider_flag, driver_comment).
 */
export function FeedbackItem({ r, about, names, onChange }: {
  r: Ride; about: 'driver' | 'rider'; names: Map<string, string>; onChange?: () => void;
}) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const rating = about === 'driver' ? r.rider_rating : r.driver_rating;
  const comment = about === 'driver' ? r.rider_comment : r.driver_comment;
  const fromId = about === 'driver' ? r.rider_id : r.driver_id;
  const fromName = names.get(fromId ?? '') ?? (about === 'driver' ? 'Rider' : 'Driver');
  const fromHref = fromId ? (about === 'driver' ? `/admin/riders/${fromId}` : `/admin/drivers/${fromId}`) : null;
  async function resolve() {
    const note = prompt('What did you do about it? (saved with the trip, e.g. "Called the driver, warned about phone use")', '');
    if (note === null) return;
    setBusy(true);
    const { error } = await supabase().rpc('resolve_feedback', { p_ride_id: r.id, p_note: note });
    setBusy(false);
    if (error) return toast(errorText(error), true);
    toast('Marked as dealt with'); onChange?.();
  }
  const open = r.feedback_status === 'open';
  return (
    <div className={`fb${open ? ' open' : ''}`}>
      <div className="row between wrap" style={{ gap: 8 }}>
        <div>
          {rating ? <span className="stars-sm" aria-label={`${rating} out of 5`}>{starsText(rating)}</span> : <span className="muted small">No stars</span>}
          {about === 'rider' && r.rider_flag && <span className="pill amber" style={{ marginLeft: 8 }}>{FLAG_LABEL[r.rider_flag] ?? r.rider_flag}</span>}
          {r.is_test && <span className="pill test" style={{ marginLeft: 8 }}>TEST</span>}
        </div>
        <span className="tiny muted">{when(r.completed_at ?? r.requested_at)}</span>
      </div>
      {comment ? <q>{comment}</q> : null}
      <div className="tiny muted" style={{ marginTop: 6 }}>
        From {fromHref ? <Link className="link" href={fromHref}>{fromName}</Link> : fromName} · {r.pickup_address} → {r.dropoff_address} · {money(r.final_fare ?? r.est_fare)}
      </div>
      {open
        ? <button className="btn sm" style={{ marginTop: 8 }} disabled={busy} onClick={resolve}>Mark as dealt with</button>
        : r.feedback_status === 'resolved' && <div className="tiny" style={{ marginTop: 6, color: 'var(--green)', fontWeight: 700 }}>✓ Dealt with {r.feedback_resolved_at ? when(r.feedback_resolved_at) : ''}{r.feedback_note ? `: ${r.feedback_note}` : ''}</div>}
    </div>
  );
}

/** 5★ … 1★ bars. */
export function RatingBars({ ratings }: { ratings: number[] }) {
  const max = Math.max(1, ...[1, 2, 3, 4, 5].map((s) => ratings.filter((x) => x === s).length));
  return (
    <div className="dist">
      {[5, 4, 3, 2, 1].map((s) => {
        const n = ratings.filter((x) => x === s).length;
        return <div key={s}><b>{s}★</b><span className="bar"><i style={{ width: `${(n / max) * 100}%`, background: s <= 2 ? '#B3261E' : undefined }} /></span><span className="muted">{n}</span></div>;
      })}
    </div>
  );
}

export const avg = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);
