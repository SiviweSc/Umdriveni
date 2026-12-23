'use client';
import { track } from '@/lib/track';
import { Icon } from '@/components/Icon';
import { useEffect, useRef, useState } from 'react';
import type { Region } from '@/lib/database.types';
import { distKm, regionOf } from '@/lib/util';
import { distText, PLACE_ICON, type Spot } from '@/lib/rider';
import { getPlaces, getRecent, searchLocal, searchOnline } from '@/lib/places';

type Which = 'pickup' | 'dropoff';
/** Full-screen place search (results stay above the phone keyboard). */
export function SearchScreen({ which, pickup, dropoff, region, regions, freq, forOther, gps, gpsMsg, onPick, onMap, onGps, onTown, onSwitch, onClose, stopLabel }: {
  which: Which; pickup: Spot | null; dropoff: Spot | null; region: Region | null; regions: Region[];
  freq: { mine: Spot[]; all: Spot[] }; forOther: boolean; gps: 'idle' | 'busy' | 'error'; gpsMsg: string;
  onPick: (s: Spot) => void; onMap: () => void; onGps: () => void; onTown: (r: Region) => void; onSwitch: (w: Which) => void; onClose: () => void;
  /** set when choosing a stop: one field with this placeholder (e.g. "Add stop 1") */
  stopLabel?: string;
}) {
  const [q, setQ] = useState('');
  const [sections, setSections] = useState<[string, Spot[]][]>([]);
  const [results, setResults] = useState<Spot[] | null>(null);
  const [more, setMore] = useState(false);
  const seq = useRef(0);
  const input = useRef<HTMLInputElement>(null);
  const from = which === 'dropoff' ? pickup : null;
  const town = (which === 'dropoff' && pickup ? regionOf(pickup, regions) : null) ?? region;

  useEffect(() => { setTimeout(() => input.current?.focus(), 60); }, [which]);
  // tracking: what was typed, and whether it led to a place (searches that go nowhere show what's missing)
  const seen = useRef({ q: '', n: -1, picked: false, which, town: town?.id ?? '' });
  seen.current.q = q.trim(); seen.current.n = results?.length ?? -1; seen.current.which = which; seen.current.town = town?.id ?? '';
  useEffect(() => () => {
    const x = seen.current;
    if (!x.picked && x.q.length >= 2) track('search_abandon', { which: x.which, q: x.q, n: x.n, town: x.town });
  }, []);
  const pick = (x: Spot, i: number, how: string) => {
    seen.current.picked = true;
    track('search_pick', { which, q: q.trim() || null, name: x.name, rank: i + 1, how, town: town?.id });
    onPick(x);
  };

  // nothing typed: frequent, recent and popular places
  useEffect(() => {
    let live = true;
    (async () => {
      const other = which === 'pickup' ? dropoff : pickup, cur = which === 'pickup' ? pickup : dropoff;
      const here = (x: Spot) => x.lat && (!town || regionOf(x, regions)?.id === town.id) && !(other && distKm(other, x) < 0.15) && !(cur && distKm(cur, x) < 0.05);
      const taken: Spot[] = [];
      const take = (arr: Spot[]) => arr.filter((x) => { if (!here(x) || taken.some((t) => distKm(t, x) < 0.1)) return false; taken.push(x); return true; });
      const places = await getPlaces().catch(() => []);
      if (!live) return;
      setSections(([
        ['Your frequent spots', take(freq.mine.map((x) => ({ ...x, icon: 'star', sub: `You've been here ${x.uses} times` })))],
        ['Recent', take(getRecent().map((r) => ({ ...r, sub: 'Recent' })))],
        [`Frequently used in ${town?.name ?? 'Sterkspruit'}`, take(freq.all.map((x) => ({ ...x, icon: 'flame', sub: `${x.uses} trip${x.uses === 1 ? '' : 's'}` })))],
        [`Popular in ${town?.name ?? 'Sterkspruit'}`, take(places.filter((p) => p.popular).map((p) => ({ lat: +p.lat, lng: +p.lng, name: p.name, icon: PLACE_ICON[p.category] || 'pin', sub: p.category })))],
      ] as [string, Spot[]][]).filter(([, l]) => l.length));
    })();
    return () => { live = false; };
  }, [which, pickup, dropoff, town, regions, freq]);

  // typing: our own places instantly, then online results
  useEffect(() => {
    const text = q.trim(), n = ++seq.current;
    if (text.length < 2) { setResults(null); setMore(false); return; }
    const t = setTimeout(async () => {
      const local = await searchLocal(text, { freq, region: town, regions });
      if (n !== seq.current) return;
      setResults(local); setMore(true);
      const online = town ? await searchOnline(text, town, regions).catch(() => []) : [];
      if (n !== seq.current) return;
      const list = [...local];
      for (const x of online) if (!list.some((y) => y.name.toLowerCase() === x.name.toLowerCase() || distKm(x, y) < 0.05)) list.push(x);
      setResults(list.slice(0, 12)); setMore(false);
    }, 180);
    return () => clearTimeout(t);
  }, [q, freq, town, regions]);

  const row = (x: Spot, i: number) => {
    const d = from ? distKm(from, x) : null;
    return (
      <button key={`${x.name}-${i}`} className="pl" onClick={() => pick(x, i, q.trim() ? 'search' : 'suggested')}>
        <span className="ic"><Icon name={x.icon || 'pin'} /></span>
        <span className="grow"><b>{x.name}</b>{(x.sub || d != null) && <div className="tiny muted">{x.sub}{x.sub && d != null ? ' · ' : ''}{d != null ? `${distText(d)} away` : ''}</div>}</span>
      </button>
    );
  };
  const field = (w: Which) => (
    <div className={`ss-f ${which === w ? 'on' : ''}`} onClick={() => which !== w && onSwitch(w)}>
      <span className={`pin ${stopLabel ? 's' : w === 'pickup' ? 'a' : 'b'}`} />
      {which === w
        ? <input ref={input} value={q} onChange={(e) => setQ(e.target.value)} autoComplete="off" enterKeyHint="search"
            placeholder={w === 'pickup' ? (forOther ? 'Where should we fetch them?' : 'Where should we fetch you?') : stopLabel || 'Where are you going?'} />
        : <span className="ss-v">{(w === 'pickup' ? pickup?.name : dropoff?.name) || (w === 'pickup' ? 'Set pickup' : 'Where are you going?')}</span>}
    </div>
  );
  return (
    <div className="search-screen">
      <div className="ss-top">
        <button className="circle" aria-label="Back" onClick={onClose}><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M15 18l-6-6 6-6" /></svg></button>
        <div className="ss-fields">{stopLabel ? field('dropoff') : <>{field('pickup')}{field('dropoff')}</>}</div>
      </div>
      <div className="ss-body">
        {regions.length > 1 && (which === 'dropoff' && pickup
          ? <div className="town-bar"><span className="tiny muted">Places in</span> <b>{town?.name}</b><span className="tiny muted"> · trips stay in one town</span></div>
          : <div className="town-bar"><span className="tiny muted">Town</span>{regions.map((r) => <button key={r.id} className={`town ${r.id === town?.id ? 'on' : ''}`} onClick={() => onTown(r)}>{r.name}</button>)}</div>)}
        {which === 'pickup' && (
          <button className="pl gps" onClick={() => gps !== 'busy' && onGps()}>
            {gps === 'busy' ? <><span className="spin" /><span><b>Finding your location…</b><div className="tiny muted">Stand outside or near a window for a faster fix</div></span></>
              : <><span className="ic"><Icon name="pin" /></span><span><b>Use my current location</b>{gpsMsg ? <div className="tiny" style={{ color: '#B3261E' }}>{gpsMsg}</div> : <div className="tiny muted">Best when your phone&apos;s location is on</div>}</span></>}
          </button>
        )}
        <button className="pl" onClick={onMap}><span className="ic"><Icon name="map" /></span><span><b>Choose on the map</b><div className="tiny muted">Move the map to put the pin on the exact spot</div></span></button>
        {results ? (
          results.length ? <>{results.map(row)}{more && <div className="ss-more"><span className="spin" /> Searching more places…</div>}</>
            : more ? <div className="ss-more"><span className="spin" /> Searching…</div>
              : <div className="ss-empty"><b>No places called &quot;{q.trim()}&quot; in {town?.name ?? 'your town'}</b><div className="small muted" style={{ margin: '4px 0 10px' }}>Try a shop, school, clinic or village name, or put the pin on the map yourself.</div><button className="btn ghost sm" onClick={onMap}>Choose on the map</button></div>
        ) : sections.map(([title, items]) => <div key={title}><div className="ss-h">{title}</div>{items.map(row)}</div>)}
      </div>
    </div>
  );
}
