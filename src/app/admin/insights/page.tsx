'use client';
import { Fragment, useState } from 'react';
import { supabase } from '@/lib/supabase';
import { must, useData } from '@/lib/use-data';
import { ErrorNote, Loading, Stat } from '@/components/ui';

type Hour = { h: number; opens: number; searches: number; requests: number; completed: number; unmet: number; riders: number; quotes: number };
type Named = { name: string; n: number; done?: number };
type Insights = {
  tracking_since: string | null;
  funnel: { sessions: number; searched: number; priced: number; booked: number; failed_booking: number };
  rides: { requested: number; got_driver: number; completed: number; no_driver: number; gave_up_waiting: number; cancelled_after_accept: number; avg_wait_for_driver_min: number | null; riders: number; repeat_riders: number };
  hours: Hour[];
  week: { d: number; h: number; n: number; unmet: number }[] | null;
  daily: { day: string; opens: number; requests: number; completed: number; unmet: number }[];
  top_dropoffs: Named[]; top_pickups: Named[]; top_searches: Named[];
  searched_not_found: { q: string; n: number }[];
  booking_errors: { msg: string; n: number }[];
  cancel_reasons: { who: string; reason: string; n: number }[];
  signups: { new_riders: number; verified_phone: number; selfie: number; booked: number; completed: number };
  screens: { event: string; n: number; people: number }[];
  week_riders: { d: number; h: number; n: number }[] | null;
  people: { riders_signed_in: number; visitors_signed_out: number; returning: number; night_share: number | null };
  priced_not_booked: { from: string | null; to: string | null; n: number; fare: number | null }[];
  price_bands: { band: string; lo: number; priced: number; booked: number }[];
  drinks: { opened: number; ordered: number };
};
const pct = (a: number, b: number) => (b > 0 ? `${Math.round((a / b) * 100)}%` : '—');
const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const hh = (h: number) => `${String(h).padStart(2, '0')}:00`;

/** Funnel: each step as a bar of the first step, with the share lost on the way. */
function Funnel({ steps }: { steps: [string, number][] }) {
  const top = Math.max(steps[0]?.[1] ?? 0, 1);
  return <div className="ins-funnel">{steps.map(([l, v], i) => {
    const prev = i ? steps[i - 1]![1] : v;
    return (
      <div key={l} className="ins-step">
        <div className="ins-step-l"><b>{l}</b>{i > 0 && prev > 0 && <span className="tiny muted">{pct(v, prev)} of the step before{prev - v > 0 ? ` · ${prev - v} dropped off` : ''}</span>}</div>
        <div className="ins-bar-track"><div className="ins-bar" style={{ width: `${Math.max(1.5, (v / top) * 100)}%` }} /></div>
        <b className="ins-num">{v}</b>
      </div>);
  })}</div>;
}

/** 24 bars, one measure, one hue. Hover a bar for its value. */
function HourBars({ hours, k, label, tone = '' }: { hours: Hour[]; k: keyof Hour; label: string; tone?: '' | 'warn' }) {
  const max = Math.max(1, ...hours.map((x) => Number(x[k])));
  const peak = hours.reduce((a, b) => (Number(b[k]) > Number(a[k]) ? b : a), hours[0]!);
  return (
    <div className="panel ins-hours">
      <div className="row between"><h3>{label}</h3>{Number(peak[k]) > 0 && <span className="tiny muted">Busiest: {hh(peak.h)}–{hh((peak.h + 1) % 24)}</span>}</div>
      <div className="ins-cols">{hours.map((x) => (
        <div key={x.h} className="ins-col" title={`${hh(x.h)}–${hh((x.h + 1) % 24)}: ${x[k]}`}>
          <div className={`ins-colbar ${tone}`} style={{ height: `${(Number(x[k]) / max) * 100}%` }} />
        </div>))}</div>
      <div className="ins-axis"><span>00</span><span>06</span><span>12</span><span>18</span><span>23</span></div>
    </div>
  );
}

function Heat({ cells, title, note, unit }: { cells: { d: number; h: number; n: number; unmet?: number }[]; title: string; note: string; unit: [string, string] }) {
  const max = Math.max(1, ...cells.map((c) => c.n));
  const at = (d: number, h: number) => cells.find((c) => c.d === d && c.h === h);
  return (
    <div className="panel"><h3>{title}</h3>
      <p className="tiny muted" style={{ margin: '-4px 0 8px' }}>{note}</p>
      <div className="ins-heat">
        <span />{Array.from({ length: 24 }, (_, h) => <span key={h} className="ins-hl">{h % 3 === 0 ? String(h).padStart(2, '0') : ''}</span>)}
        {DAYS.map((d, i) => <Fragment key={d}>
          <span className="ins-dl">{d}</span>
          {Array.from({ length: 24 }, (_, h) => { const c = at(i + 1, h); const v = c?.n ?? 0; return (
            <span key={`${d}${h}`} className="ins-cell" title={`${d} ${hh(h)}: ${v} ${v === 1 ? unit[0] : unit[1]}${c?.unmet ? `, ${c.unmet} no driver` : ''}`}
              style={{ background: v ? `color-mix(in oklab, var(--green) ${18 + (v / max) * 82}%, var(--paper))` : 'var(--line-2)' }} />); })}
        </Fragment>)}
      </div>
    </div>
  );
}

function List({ title, rows, note, empty = 'Nothing yet.', action }: { title: string; rows: { l: string; n: number; sub?: string }[]; note?: string; empty?: string; action?: (l: string) => React.ReactNode }) {
  const max = Math.max(1, ...rows.map((r) => r.n));
  return (
    <div className="panel"><h3>{title}</h3>{note && <p className="tiny muted" style={{ margin: '-4px 0 8px' }}>{note}</p>}
      {rows.length ? rows.map((r) => (
        <div key={r.l} className="ins-li" title={`${r.l}: ${r.n}`}>
          <span className="ins-li-l">{r.l}{r.sub && <span className="tiny muted"> · {r.sub}</span>}</span>
          <span className="ins-li-bar"><span style={{ width: `${(r.n / max) * 100}%` }} /></span><b>{r.n}</b>
          {action && <span className="ins-li-act">{action(r.l)}</span>}
        </div>)) : <p className="muted small">{empty}</p>}
    </div>
  );
}

/** How people use Umdriveni: where they drop off, which hours are busy, what they look for. Test accounts left out. */
export default function InsightsPage() {
  const [days, setDays] = useState(30);
  const [region, setRegion] = useState<string>('');
  const [heat, setHeat] = useState<'riders' | 'requests'>('riders');
  const { data, error, loading } = useData(async () => must(await supabase().rpc('insights', { p_days: days, p_region: region || null })) as Insights, [days, region]);
  if (loading && !data) return <Loading />;
  if (error) return <ErrorNote text={error} />;
  const x = data!;
  const r = x.rides;
  const unmet = r.no_driver + r.gave_up_waiting;
  const worst = [...x.hours].sort((a, b) => b.unmet - a.unmet).filter((h) => h.unmet > 0).slice(0, 3);
  return (
    <>
      <h2>Rider insights</h2>
      <p className="muted small" style={{ margin: '-10px 0 14px' }}>When riders use the app, what they look for, and where they drop off. Ride numbers come from all bookings; app taps and searches are counted from {x.tracking_since ? new Date(x.tracking_since).toLocaleDateString('en-ZA', { day: 'numeric', month: 'short' }) : 'the day this version goes live'}.</p>
      <div className="row" style={{ gap: 10, flexWrap: 'wrap', marginBottom: 14 }}>
        <div className="seg" style={{ margin: 0 }}>{[[7, '7 days'], [30, '30 days'], [90, '90 days']].map(([d, l]) => <button key={d} className={days === d ? 'on' : ''} onClick={() => setDays(d as number)}>{l}</button>)}</div>
        <div className="seg" style={{ margin: 0 }}>{[['', 'All towns'], ['sterkspruit', 'Sterkspruit'], ['aliwal', 'Aliwal North']].map(([k, l]) => <button key={k} className={region === k ? 'on' : ''} onClick={() => setRegion(k!)}>{l}</button>)}</div>
      </div>

      <div className="cards">
        <Stat highlight label="Requests that became trips" value={`${pct(r.completed, r.requested)} · ${r.completed} of ${r.requested}`} />
        <Stat label="No driver (unmet demand)" value={`${unmet} · ${pct(unmet, r.requested)}`} />
        <Stat label="Average wait for a driver" value={r.avg_wait_for_driver_min != null ? `${r.avg_wait_for_driver_min} min` : '—'} />
        <Stat label="Riders who booked · came back" value={`${r.riders} · ${r.repeat_riders}`} />
      </div>
      {worst.length > 0 && <div className="notice" style={{ margin: '0 0 14px' }}><b>Most riders left without a driver at</b> {worst.map((h) => `${hh(h.h)} (${h.unmet})`).join(', ')}. These are the hours to get drivers online.</div>}

      <div className="grid2">
        <div className="panel"><h3>Booking funnel · in the app</h3>
          <p className="tiny muted" style={{ margin: '-4px 0 8px' }}>Visits (one per phone per session) and how far they got.</p>
          <Funnel steps={[['Opened the app', x.funnel.sessions], ['Searched or chose a place', x.funnel.searched], ['Saw a price', x.funnel.priced], ['Booked', x.funnel.booked]]} />
          {x.funnel.failed_booking > 0 && <p className="small" style={{ marginTop: 8 }}><b>{x.funnel.failed_booking}</b> visits tried to book, got an error and didn&apos;t book. See &ldquo;Why bookings failed&rdquo;.</p>}
        </div>
        <div className="panel"><h3>After booking · what happened</h3>
          <Funnel steps={[['Requested a ride', r.requested], ['A driver accepted', r.got_driver], ['Trip completed', r.completed]]} />
          <p className="small" style={{ marginTop: 8 }}>Lost before a driver accepted: <b>{r.no_driver}</b> timed out with no driver, <b>{r.gave_up_waiting}</b> riders cancelled while waiting. After a driver accepted: <b>{r.cancelled_after_accept}</b> cancelled.</p>
        </div>
      </div>

      <h3 style={{ margin: '18px 0 8px' }}>When riders are in the app</h3>
      <div className="cards">
        <Stat label="Signed-in riders who used the app" value={x.people.riders_signed_in} />
        <Stat label="Came back on another day" value={`${x.people.returning} · ${pct(x.people.returning, x.people.riders_signed_in)}`} />
        <Stat label="Visitors not signed in" value={x.people.visitors_signed_out} />
        <Stat label="Searches and prices checked at night (21:00–05:00)" value={x.people.night_share != null ? `${x.people.night_share}%` : '—'} />
      </div>
      <div className="grid2">
        <HourBars hours={x.hours} k="riders" label="Riders in the app" />
        <HourBars hours={x.hours} k="quotes" label="Prices checked" />
        <HourBars hours={x.hours} k="requests" label="Rides requested" />
        <HourBars hours={x.hours} k="unmet" label="Riders left with no driver" tone="warn" />
      </div>
      <div className="row" style={{ gap: 10, margin: '6px 0 8px' }}><div className="seg" style={{ margin: 0 }}>
        {([['riders', 'Riders in the app'], ['requests', 'Rides requested']] as const).map(([k, l]) => <button key={k} className={heat === k ? 'on' : ''} onClick={() => setHeat(k)}>{l}</button>)}
      </div></div>
      {heat === 'riders'
        ? <Heat cells={x.week_riders ?? []} title="Riders in the app, by day and hour" note="Darker = more riders using the app. Hover a square for the number." unit={['rider', 'riders']} />
        : <Heat cells={x.week ?? []} title="Rides requested, by day and hour" note="Darker = more requests. Hover a square for requests and how many got no driver." unit={['request', 'requests']} />}

      <h3 style={{ margin: '18px 0 8px' }}>What riders are looking for</h3>
      <div className="grid2">
        <List title="Destinations chosen from search" rows={x.top_searches.map((t) => ({ l: t.name, n: t.n }))} />
        <List title="Searched but not chosen" note="Typed and left without picking a place: often a place we're missing. Add it under Places." rows={x.searched_not_found.map((t) => ({ l: t.q, n: t.n }))}
          action={(q) => <a className="link tiny" href={`/admin/places?add=${encodeURIComponent(q)}`}>+ Add to map</a>} />
        <List title="Checked the price, didn't book" note="Trips riders priced in a visit where they didn't book. Average price shown." rows={x.priced_not_booked.map((t) => ({ l: `${t.from ?? '?'} → ${t.to ?? '?'}`, n: t.n, sub: t.fare != null ? `R${t.fare}` : undefined }))} />
        <div className="panel"><h3>Do prices put riders off?</h3>
          <p className="tiny muted" style={{ margin: '-4px 0 8px' }}>Prices checked in each band, and the share of those visits that booked.</p>
          {x.price_bands.length ? x.price_bands.map((b) => (
            <div key={b.band} className="ins-li" title={`${b.band}: ${b.priced} checked, ${b.booked} booked`}>
              <span className="ins-li-l">{b.band}<span className="tiny muted"> · {b.priced} checked</span></span>
              <span className="ins-li-bar"><span style={{ width: `${b.priced ? (b.booked / b.priced) * 100 : 0}%` }} /></span><b>{pct(b.booked, b.priced)}</b>
            </div>)) : <p className="muted small">Starts when this version is live.</p>}
        </div>
        <List title="Where riders go (booked)" rows={x.top_dropoffs.map((d) => ({ l: d.name, n: d.n, sub: `${d.done ?? 0} completed` }))} />
        <List title="Where riders get picked up" rows={x.top_pickups.map((d) => ({ l: d.name, n: d.n, sub: `${d.done ?? 0} completed` }))} />
        <List title="Why bookings failed" note="The message riders saw when booking didn't go through." rows={x.booking_errors.map((e) => ({ l: e.msg, n: e.n }))} />
        <List title="Cancel reasons" rows={x.cancel_reasons.map((c) => ({ l: c.reason, n: c.n, sub: c.who }))} />
      </div>
      <div className="cards" style={{ marginTop: 14 }}>
        <Stat label="Opened drinks (The Spot)" value={x.drinks.opened} />
        <Stat label="Drinks orders placed" value={`${x.drinks.ordered} · ${pct(x.drinks.ordered, x.drinks.opened)}`} />
      </div>

      <div className="grid2" style={{ marginTop: 14 }}>
        <div className="panel"><h3>New riders · how far they got</h3>
          <Funnel steps={[['Signed up', x.signups.new_riders], ['Verified their number', x.signups.verified_phone], ['Took the safety selfie', x.signups.selfie], ['Booked a ride', x.signups.booked], ['Completed a trip', x.signups.completed]]} />
          <p className="tiny muted" style={{ marginTop: 6 }}>Number and selfie steps only count once they&apos;re switched on.</p>
        </div>
        <List title="Everything tracked" rows={x.screens.map((s) => ({ l: s.event.replace(/_/g, ' '), n: s.n, sub: `${s.people} people` }))} empty="Nothing tracked yet: it starts when this version is live." />
      </div>

      <div className="panel tablewrap" style={{ marginTop: 14 }}><h3>Day by day</h3>
        <table><thead><tr><th>Day</th><th>App visits</th><th>Requests</th><th>Completed</th><th>No driver</th></tr></thead>
          <tbody>{[...x.daily].reverse().map((d) => <tr key={d.day}><td>{new Date(d.day + 'T12:00:00Z').toLocaleDateString('en-ZA', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' })}</td><td>{d.opens}</td><td>{d.requests}</td><td>{d.completed}</td><td>{d.unmet}</td></tr>)}</tbody></table>
      </div>
    </>
  );
}
