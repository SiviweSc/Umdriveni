'use client';
import { useEffect, useMemo, useRef, useState } from 'react';
import type * as Leaflet from 'leaflet';
import type { LeafletNS } from '@/components/LeafletMap';
import { distKm } from '@/lib/util';

type Pt = { lat: number; lng: number };
export type NavStop = Pt & { label: string };
type Step = { type: string; modifier?: string; exit?: number; name: string; at: Pt; leg: number; vi: number };
type Route = { line: Pt[]; cum: number[]; km: number; min: number; steps: Step[]; at: number; from: Pt; fallback?: boolean };

/** Links that open the same trip in the phone's own navigation apps (Waze takes one destination: the next one). */
export function navLinks(stops: Pt[]) {
  const dest = stops[stops.length - 1]!, via = stops.slice(0, -1), next = stops[0]!;
  return {
    google: `https://www.google.com/maps/dir/?api=1&destination=${dest.lat},${dest.lng}${via.length ? `&waypoints=${via.map((x) => `${x.lat},${x.lng}`).join('%7C')}` : ''}&travelmode=driving&dir_action=navigate`,
    waze: `https://waze.com/ul?ll=${next.lat},${next.lng}&navigate=yes`,
  };
}

const M = (a: Pt, b: Pt) => distKm(a, b) * 1000;

async function fetchRoute(from: Pt, stops: NavStop[]): Promise<Route> {
  const pts = [from, ...stops];
  try {
    const r = await fetch(`https://router.project-osrm.org/route/v1/driving/${pts.map((p) => `${p.lng},${p.lat}`).join(';')}?overview=full&geometries=geojson&steps=true`);
    const j = await r.json();
    const ro = j.routes?.[0];
    if (!ro) throw new Error('no route');
    const line: Pt[] = ro.geometry.coordinates.map(([lng, lat]: [number, number]) => ({ lat, lng }));
    const cum = [0]; for (let i = 1; i < line.length; i++) cum.push(cum[i - 1]! + M(line[i - 1]!, line[i]!));
    const nearestIdx = (p: Pt, fromIdx = 0) => { let bi = fromIdx, bd = Infinity; for (let i = fromIdx; i < line.length; i++) { const d = M(line[i]!, p); if (d < bd) { bd = d; bi = i; } } return bi; };
    const steps: Step[] = []; let last = 0;
    (ro.legs as { steps: { maneuver: { type: string; modifier?: string; exit?: number; location: [number, number] }; name: string }[] }[]).forEach((leg, li) => leg.steps.forEach((s) => {
      const at = { lat: s.maneuver.location[1], lng: s.maneuver.location[0] };
      last = nearestIdx(at, last);
      steps.push({ type: s.maneuver.type, modifier: s.maneuver.modifier, exit: s.maneuver.exit, name: s.name, at, leg: li, vi: last });
    }));
    return { line, cum, km: ro.distance / 1000, min: ro.duration / 60, steps, at: Date.now(), from };
  } catch {
    // no route service: a straight line, still shows distance and a rough time
    const cum = [0]; for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1]! + M(pts[i - 1]!, pts[i]!) * 1.3);
    const km = cum[cum.length - 1]! / 1000;
    return { line: pts, cum, km, min: (km / 35) * 60, steps: stops.map((s, i) => ({ type: 'arrive', name: '', at: s, leg: i, vi: i + 1 })), at: Date.now(), from, fallback: true };
  }
}

const SIDE: Record<string, string> = { left: 'left', right: 'right', 'slight left': 'slightly left', 'slight right': 'slightly right', 'sharp left': 'sharp left', 'sharp right': 'sharp right', straight: 'straight', uturn: 'U-turn' };
function sayStep(s: Step, stops: NavStop[]): string {
  const onto = s.name ? ` onto ${s.name}` : '';
  const side = SIDE[s.modifier ?? ''] ?? '';
  switch (s.type) {
    case 'arrive': return `Arrive at ${stops[s.leg]?.label ?? 'the destination'}`;
    case 'depart': return `Head off${s.name ? ` on ${s.name}` : ''}`;
    case 'roundabout': case 'rotary': case 'roundabout turn': return `At the roundabout, take the ${['', '1st', '2nd', '3rd', '4th', '5th'][s.exit ?? 0] || 'next'} exit${onto}`;
    case 'fork': return `Keep ${side || 'straight'} at the fork${onto}`;
    case 'end of road': return `At the end of the road, turn ${side}${onto}`;
    case 'merge': return `Merge ${side}${onto}`;
    case 'continue': case 'new name': return s.modifier === 'uturn' ? `Make a U-turn${onto}` : side && side !== 'straight' ? `Keep ${side}${onto}` : `Continue${onto || ' straight'}`;
    default: return s.modifier === 'uturn' ? `Make a U-turn${onto}` : side === 'straight' ? `Go straight${onto}` : `Turn ${side}${onto}`;
  }
}
const ROT: Record<string, number> = { left: -90, right: 90, 'slight left': -45, 'slight right': 45, 'sharp left': -135, 'sharp right': 135, straight: 0, uturn: 180 };
function Arrow({ s }: { s: Step | null }) {
  if (!s || s.type === 'arrive') return <svg viewBox="0 0 24 24" width="34" height="34" fill="currentColor" aria-hidden><path d="M12 2a7 7 0 0 0-7 7c0 5 7 13 7 13s7-8 7-13a7 7 0 0 0-7-7Zm0 9.5A2.5 2.5 0 1 1 12 6.5a2.5 2.5 0 0 1 0 5Z" /></svg>;
  if (s.type.includes('roundabout') || s.type === 'rotary') return <svg viewBox="0 0 24 24" width="34" height="34" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" aria-hidden><circle cx="12" cy="13" r="5" /><path d="M12 8V2M9 5l3-3 3 3" /></svg>;
  return <svg viewBox="0 0 24 24" width="34" height="34" fill="none" stroke="currentColor" strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden style={{ transform: `rotate(${ROT[s.modifier ?? 'straight'] ?? 0}deg)` }}><path d="M12 21V4M5 11l7-7 7 7" /></svg>;
}
const fmtM = (m: number) => (m >= 1000 ? `${(m / 1000).toFixed(1)} km` : `${Math.max(10, Math.round(m / 10) * 10)} m`);

/** In-app turn-by-turn directions for the driver: route on the map, the next turn, time and distance left, arrival time.
 *  Re-routes when the driver leaves the route or every 30 s; voice prompts can be switched off. */
export function Navigator({ me, stops, getMap, title, onClose }: {
  me: Pt | null; stops: NavStop[]; getMap: () => { map: Leaflet.Map; L: LeafletNS } | null; title: string; onClose: () => void;
}) {
  const [route, setRoute] = useState<Route | null>(null);
  const [passed, setPassed] = useState(0); // stops already reached (the first `passed` of `stops`)
  const [voice, setVoice] = useState(() => { try { return localStorage.getItem('umd-nav-voice') !== 'off'; } catch { return true; } });
  const [steps, setSteps] = useState(false);
  const busy = useRef(false), said = useRef<string>('');
  const left = useMemo(() => stops.slice(passed), [stops, passed]);
  const key = left.map((s) => `${s.lat.toFixed(5)},${s.lng.toFixed(5)}`).join('|');

  // a stop counts as reached once the driver is within 60 m of it
  useEffect(() => { if (me && left.length > 1 && M(me, left[0]!) < 60) setPassed((n) => n + 1); }, [me, left]);

  // where the driver is on the route
  const pos = useMemo(() => {
    if (!route || !me) return null;
    let bi = 0, bd = Infinity;
    for (let i = 0; i < route.line.length; i++) { const d = M(route.line[i]!, me); if (d < bd) { bd = d; bi = i; } }
    const total = route.cum[route.cum.length - 1]!;
    const remain = Math.max(0, total - route.cum[bi]!) + Math.min(bd, 40);
    const next = route.steps.find((s, i) => i > 0 && s.vi > bi) ?? route.steps[route.steps.length - 1] ?? null;
    const toNext = next ? Math.max(0, route.cum[next.vi]! - route.cum[bi]!) + Math.min(bd, 40) : remain;
    return { off: bd, remainM: remain, remainMin: total > 0 ? route.min * (remain / total) : 0, next, toNext };
  }, [route, me]);

  // (re)route: new destination, off the route by 50 m+, or every 30 s while moving
  useEffect(() => {
    if (!me || !left.length || busy.current) return;
    const stale = !route || route.at < Date.now() - 30000 && M(route.from, me) > 30;
    const off = pos && pos.off > 50 && route && route.at < Date.now() - 8000;
    const changed = route && (route as Route & { key?: string }).key !== key;
    if (!stale && !off && !changed) return;
    busy.current = true;
    fetchRoute(me, left).then((r) => { (r as Route & { key?: string }).key = key; setRoute(r); }).finally(() => { busy.current = false; });
  }, [me, key, left, route, pos]);

  // the route line on the map (under the pins)
  useEffect(() => {
    const h = getMap(); if (!h || !route) return;
    const pts = me && pos ? route.line : route.line;
    const casing = h.L.polyline(pts.map((p) => [p.lat, p.lng] as [number, number]), { color: '#0B3D2C', weight: 9, opacity: 0.35 }).addTo(h.map);
    const l = h.L.polyline(pts.map((p) => [p.lat, p.lng] as [number, number]), { color: '#2D7FF9', weight: 6, opacity: 0.95, dashArray: route.fallback ? '8 8' : undefined }).addTo(h.map);
    return () => { casing.remove(); l.remove(); };
  }, [route, getMap]); // eslint-disable-line react-hooks/exhaustive-deps

  // spoken prompts: once at ~250 m and once just before the turn
  useEffect(() => {
    if (!voice || !pos?.next || typeof speechSynthesis === 'undefined') return;
    const text = sayStep(pos.next, left), d = pos.toNext;
    const k = d < 60 ? `now:${text}` : d < 300 ? `soon:${text}` : '';
    if (!k || said.current === k || said.current === `now:${text}` && k.startsWith('soon')) return;
    said.current = k;
    const u = new SpeechSynthesisUtterance(d < 60 ? text : `In ${fmtM(d)}, ${text}`);
    u.lang = 'en-ZA'; speechSynthesis.cancel(); speechSynthesis.speak(u);
  }, [pos, voice, left]);
  useEffect(() => () => { if (typeof speechSynthesis !== 'undefined') speechSynthesis.cancel(); }, []);

  const toggleVoice = () => { const v = !voice; setVoice(v); try { localStorage.setItem('umd-nav-voice', v ? 'on' : 'off'); } catch { /* private mode */ } if (!v && typeof speechSynthesis !== 'undefined') speechSynthesis.cancel(); };
  const links = navLinks(left.length ? left : stops);
  const arrive = pos ? new Date(Date.now() + pos.remainMin * 60000).toLocaleTimeString('en-ZA', { hour: '2-digit', minute: '2-digit' }) : '';
  const upcoming = route && pos ? route.steps.filter((s, i) => i > 0 && s.vi >= (pos.next?.vi ?? 0)).slice(0, 8) : [];

  return (
    <div className="nav-banner" role="region" aria-label="Directions">
      <div className="nav-turn">
        <span className="nav-arrow"><Arrow s={pos?.next ?? null} /></span>
        <div className="grow">
          {!me ? <b>Waiting for your GPS…</b> : !route ? <b>Finding the route…</b> : <>
            <div className="nav-dist">{pos ? fmtM(pos.toNext) : ''}</div>
            <div className="nav-instr">{pos?.next ? sayStep(pos.next, left) : title}</div>
          </>}
        </div>
        <button className="nav-x" aria-label="Close directions" onClick={onClose}>✕</button>
      </div>
      <div className="nav-meta">
        <span><b>{pos ? `${Math.max(1, Math.round(pos.remainMin))} min` : '…'}</b> · {pos ? fmtM(pos.remainM) : '…'}{arrive && <> · arrive {arrive}</>}</span>
        <span className="nav-to">{title}</span>
      </div>
      {steps && upcoming.length > 0 && <ol className="nav-steps">{upcoming.map((s, i) => <li key={i}><Arrow s={s} /><span>{sayStep(s, left)}</span></li>)}</ol>}
      <div className="nav-actions">
        <button onClick={() => setSteps(!steps)}>{steps ? 'Hide steps' : 'Steps'}</button>
        <button onClick={toggleVoice} aria-pressed={voice}>{voice ? '🔊 Voice' : '🔇 Muted'}</button>
        <a href={links.google} target="_blank" rel="noopener">Maps</a>
        <a href={links.waze} target="_blank" rel="noopener">Waze</a>
      </div>
      {route?.fallback && <div className="tiny" style={{ padding: '0 14px 10px', opacity: 0.8 }}>Road directions are offline right now. Showing a straight line: use Google Maps or Waze.</div>}
    </div>
  );
}
