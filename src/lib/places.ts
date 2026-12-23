'use client';
import { supabase } from './supabase';
import { distKm, regionOf } from './util';
import type { Place, Region, Ride } from './database.types';
import { cleanSpotName, dedupeSpots, matchLocal, myFrequentSpots, PLACE_ICON, townPoint, vagueSpot, type Quote, type Spot } from './rider';
import { fareExample } from './util';
import type { Settings } from './database.types';

type LL = { lat: number; lng: number };

/** Road route (OpenStreetMap's OSRM). Falls back to a straight line + 30% if the router is down. */
export async function route(a: LL, b: LL, via: LL[] = []): Promise<{ km: number; min: number; line: [number, number][] }> {
  const pts = [a, ...via, b];
  try {
    const r = await fetch(`https://router.project-osrm.org/route/v1/driving/${pts.map((p) => `${p.lng},${p.lat}`).join(';')}?overview=full&geometries=geojson`);
    const j = await r.json();
    const rt = j.routes?.[0];
    if (rt) return { km: rt.distance / 1000, min: rt.duration / 60, line: (rt.geometry.coordinates as [number, number][]).map(([x, y]) => [y, x]) };
  } catch { /* fall back */ }
  const km = pts.slice(1).reduce((t, p, i) => t + distKm(pts[i]!, p), 0) * 1.3;
  return { km, min: (km / 35) * 60, line: pts.map((p) => [p.lat, p.lng] as [number, number]) };
}

/** The fixed price: town → pickup (the driver's approach) + pickup → stops → destination, plus the office's fee per stop. */
export async function priceTrip(a: LL, b: LL, s: Settings, regions: Region[], current: Region | null, stops: LL[] = []): Promise<Quote> {
  const town = townPoint(a, regions, current), near = distKm(town, a) < 0.3;
  const [q, ap] = await Promise.all([route(a, b, stops), near ? Promise.resolve({ km: 0, min: 0 }) : route(town, a)]);
  return { ...q, approachKm: ap.km, approachMin: ap.min, fare: fareExample(s, q.km + ap.km, q.min + ap.min) + (+(s.stop_fee ?? 0)) * stops.length };
}

/** Street / area name for a point ('' when OpenStreetMap has nothing useful). */
export async function reverseGeocode(p: LL): Promise<string> {
  try {
    const j = await (await fetch(`https://nominatim.openstreetmap.org/reverse?format=json&lat=${p.lat}&lon=${p.lng}&zoom=17`)).json();
    const a = j.address || {};
    const road = a.road || a.amenity || a.building || a.neighbourhood;
    const area = a.village || a.hamlet || a.suburb || a.town;
    return [road, area && area !== road ? area : null].filter(Boolean).join(', ');
  } catch { return ''; }
}

// ---------- places: Umdriveni's own list (admin → Places) + shops, clinics, schools… from OpenStreetMap
let placesCache: Place[] | null = null;
export async function getPlaces(force = false): Promise<Place[]> {
  if (placesCache && !force) return placesCache;
  const { data } = await supabase().from('places').select('*').eq('active', true).order('name');
  return (placesCache = (data as Place[]) ?? []);
}

const POI_TYPES: [(t: Record<string, string>) => boolean, string, string][] = [
  [(t) => t.amenity === 'hospital', 'Hospital', 'hospital'],
  [(t) => ['clinic', 'doctors', 'health_post'].includes(t.amenity ?? '') || !!t.healthcare, 'Clinic', 'clinic'],
  [(t) => ['school', 'college', 'university', 'kindergarten'].includes(t.amenity ?? ''), 'School', 'school'],
  [(t) => t.amenity === 'police', 'Police station', 'police'],
  [(t) => ['townhall', 'courthouse', 'social_facility', 'community_centre'].includes(t.amenity ?? '') || t.office === 'government', 'Government office', 'civic'],
  [(t) => t.amenity === 'pharmacy' || t.shop === 'chemist', 'Pharmacy', 'pill'],
  [(t) => ['bank', 'atm', 'bureau_de_change'].includes(t.amenity ?? ''), 'Bank / ATM', 'bank'],
  [(t) => t.amenity === 'fuel', 'Filling station', 'fuel'],
  [(t) => ['bus_station', 'taxi'].includes(t.amenity ?? '') || t.highway === 'bus_stop', 'Taxi rank', 'taxi'],
  [(t) => t.amenity === 'post_office', 'Post office', 'post'],
  [(t) => t.shop === 'mall' || t.amenity === 'marketplace', 'Shopping centre', 'shop'],
  [(t) => ['supermarket', 'convenience', 'wholesale'].includes(t.shop ?? ''), 'Supermarket', 'cart'],
  [(t) => ['restaurant', 'fast_food', 'cafe', 'bar', 'pub'].includes(t.amenity ?? ''), 'Restaurant / café', 'food'],
  [(t) => t.amenity === 'place_of_worship', 'Church', 'church'],
  [(t) => !!t.shop, 'Shop', 'shop'],
];
const poiCache = new Map<string, Spot[]>();
/** Named places around a town from OpenStreetMap (cached on the phone for a day; same cache key as the classic app). */
export async function getPOIs(r: Region): Promise<Spot[]> {
  const hit = poiCache.get(r.id); if (hit) return hit;
  const key = `umd_pois_${r.id}`;
  try { const c = JSON.parse(localStorage.getItem(key) || 'null'); if (c && Date.now() - c.t < 86400000 && c.items?.length) { poiCache.set(r.id, c.items); return c.items; } } catch { /* ignore */ }
  const rad = +r.radius_km + 1, dLat = rad / 111, dLng = rad / (111 * Math.cos((r.center_lat * Math.PI) / 180));
  const bb = [r.center_lat - dLat, r.center_lng - dLng, r.center_lat + dLat, r.center_lng + dLng].join(',');
  const q = `[out:json][timeout:25];(nwr["amenity"~"^(hospital|clinic|doctors|health_post|school|college|university|kindergarten|police|townhall|courthouse|social_facility|community_centre|pharmacy|bank|atm|fuel|bus_station|taxi|post_office|marketplace|restaurant|fast_food|cafe|bar|pub|place_of_worship)$"](${bb});nwr["shop"](${bb});nwr["healthcare"](${bb});nwr["office"="government"](${bb}););out center tags 600;`;
  let json: { elements?: { lat?: number; lon?: number; center?: { lat: number; lon: number }; tags?: Record<string, string> }[] } | null = null;
  for (const url of ['https://overpass-api.de/api/interpreter', 'https://overpass.kumi.systems/api/interpreter']) {
    try { const res = await fetch(url, { method: 'POST', body: 'data=' + encodeURIComponent(q), headers: { 'Content-Type': 'application/x-www-form-urlencoded' } }); if (res.ok) { json = await res.json(); break; } } catch { /* next */ }
  }
  const items: Spot[] = [];
  for (const e of json?.elements ?? []) {
    const t = e.tags ?? {}, lat = e.lat ?? e.center?.lat, lng = e.lon ?? e.center?.lon;
    if (!lat || !lng || !t.name) continue;
    const type = POI_TYPES.find(([f]) => f(t));
    if (type) items.push({ name: t.name, category: type[1], icon: type[2], lat, lng, aliases: [t.brand, t['name:en'], t.operator, t['addr:street']].filter(Boolean).join(', ') });
  }
  poiCache.set(r.id, items);
  try { localStorage.setItem(key, JSON.stringify({ t: Date.now(), items })); } catch { /* full */ }
  return items;
}
/** Everything searchable in a town: our own places first, then OpenStreetMap's. */
export async function allPlaces(r: Region | null): Promise<Spot[]> {
  const [own, osm] = await Promise.all([getPlaces().catch(() => []), r ? getPOIs(r).catch(() => []) : Promise.resolve([])]);
  const out: Spot[] = own.map((p) => ({ lat: +p.lat, lng: +p.lng, name: p.name, category: p.category, aliases: p.aliases, popular: p.popular, icon: PLACE_ICON[p.category] || 'pin', own: true }));
  for (const p of osm) if (!out.some((o) => o.name.toLowerCase() === p.name.toLowerCase() && distKm(o, p) < 0.3)) out.push(p);
  return out;
}

/** A name people recognise for a pinned spot: "KFC", "Near Jola Cafe", or the street. */
export async function placeLabel(p: LL, r: Region | null): Promise<string> {
  const list = await allPlaces(r).catch(() => []);
  let best: Spot | null = null, bd = Infinity;
  for (const x of list) { const d = distKm(p, x); if (d < bd) { bd = d; best = x; } }
  if (best && bd < 0.04) return best.name;
  // the street the pin is on is the most precise name; a known place nearby helps the driver find it
  const road = await reverseGeocode(p);
  const near = best && bd < 0.35 ? best.name : null;
  if (road && near) return `${road} (near ${near})`;
  if (road) return road;
  if (near) return `Near ${near}`;
  return best && bd < 1.5 ? `${bd.toFixed(1)} km from ${best.name}` : `Pinned spot, ${r?.name ?? 'Sterkspruit'}`;
}

/** Online search (Nominatim + Photon) around the town. */
export async function searchOnline(q: string, r: Region, regions: Region[]): Promise<Spot[]> {
  const d = 0.15, c = { lat: +r.center_lat, lng: +r.center_lng };
  const vb = [c.lng - d, c.lat + d, c.lng + d, c.lat - d].join(',');
  const bbox = [c.lng - d, c.lat - d, c.lng + d, c.lat + d].join(',');
  const nominatim = fetch(`https://nominatim.openstreetmap.org/search?format=json&limit=8&bounded=1&countrycodes=za&viewbox=${vb}&q=${encodeURIComponent(q)}`)
    .then((x) => x.json()).then((a: { lat: string; lon: string; display_name: string; type?: string }[]) => a.map((x) => ({ lat: +x.lat, lng: +x.lon, name: x.display_name.split(',').slice(0, 2).join(',').trim(), sub: (x.type || '').replace(/_/g, ' '), icon: 'pin' }))).catch(() => [] as Spot[]);
  const photon = fetch(`https://photon.komoot.io/api/?q=${encodeURIComponent(q)}&lat=${c.lat}&lon=${c.lng}&bbox=${bbox}&limit=8&lang=en`)
    .then((x) => x.json()).then((j: { features?: { geometry: { coordinates: [number, number] }; properties?: Record<string, string> }[] }) => (j.features ?? []).map((f) => {
      const p = f.properties ?? {};
      return { lat: f.geometry.coordinates[1], lng: f.geometry.coordinates[0], name: [p.name || p.street, p.street && p.name ? p.street : null, p.district || p.locality || p.city || r.name].filter(Boolean).join(', '), sub: (p.osm_value || '').replace(/_/g, ' '), icon: 'pin' };
    })).catch(() => [] as Spot[]);
  const all = [...(await nominatim), ...(await photon)].filter((x) => regionOf(x, regions)?.id === r.id);
  return dedupeSpots(all).slice(0, 8);
}

// ---------- recent places (kept on the phone; same key as the classic app)
const RECENT_KEY = 'umd_recent_v1';
export function getRecent(): Spot[] { try { return JSON.parse(localStorage.getItem(RECENT_KEY) || '[]'); } catch { return []; } }
export function addRecent(p: Spot) {
  if (!p.lat || !p.name || /^(pinned spot|near |finding )|^\d.* km from /i.test(p.name)) return;
  const list = getRecent().filter((x) => x.name.toLowerCase() !== p.name.toLowerCase() && distKm(x, p) > 0.05);
  list.unshift({ name: p.name, lat: p.lat, lng: p.lng, icon: p.icon || 'clock' });
  try { localStorage.setItem(RECENT_KEY, JSON.stringify(list.slice(0, 6))); } catch { /* full */ }
}

/** This rider's frequent spots, and the town's (from all trips). */
export async function frequentSpots(riderId: string, r: Region | null, regions: Region[]): Promise<{ mine: Spot[]; all: Spot[] }> {
  const sb = supabase();
  const [mineRes, allRes] = await Promise.all([
    sb.from('rides').select('pickup_lat,pickup_lng,pickup_address,dropoff_lat,dropoff_lng,dropoff_address').eq('rider_id', riderId).neq('status', 'cancelled').order('requested_at', { ascending: false }).limit(150),
    sb.rpc('frequent_spots', { p_limit: 10 }),
  ]);
  const mine = myFrequentSpots((mineRes.data as Ride[]) ?? []);
  const all = ((allRes.data as Spot[]) ?? [])
    .filter((x) => x.lat && (!r || regionOf(x, regions)?.id === r.id) && !vagueSpot(cleanSpotName(x.name)) && !mine.some((m) => distKm(m, x) < 0.1))
    .map((x) => ({ ...x, name: cleanSpotName(x.name) }));
  return { mine, all };
}

/** Instant search: frequent, recent and known places in the rider's town. */
export async function searchLocal(q: string, ctx: { freq: { mine: Spot[]; all: Spot[] }; region: Region | null; regions: Region[] }): Promise<Spot[]> {
  const here = (x: Spot) => !ctx.region || regionOf(x, ctx.regions)?.id === ctx.region.id;
  const list: Spot[] = [
    ...ctx.freq.mine.map((r) => ({ ...r, icon: 'star', category: 'Your frequent spot', own: true })),
    ...getRecent().map((r) => ({ ...r, category: 'Recent', own: true })),
    ...ctx.freq.all.map((r) => ({ ...r, icon: 'flame', category: 'Frequently used' })),
    ...(await allPlaces(ctx.region).catch(() => [])),
  ].filter(here);
  return dedupeSpots(matchLocal(q, list)).slice(0, 8);
}

/** GPS: listen for a few seconds and keep the most accurate fix (the first fix on a phone is often far out). */
export function locateMe(onFix?: (f: LL & { acc: number }) => void, { wantAcc = 25, maxMs = 9000 } = {}): Promise<LL & { acc: number }> {
  return new Promise((ok, no) => {
    if (!navigator.geolocation) return no({ code: 0 });
    let best: (LL & { acc: number }) | null = null, lastErr: GeolocationPositionError | null = null, done = false;
    const finish = () => {
      if (done) return; done = true;
      navigator.geolocation.clearWatch(w); clearTimeout(t);
      if (best) ok(best); else no(lastErr ?? { code: 3 });
    };
    const t = setTimeout(finish, maxMs);
    const w = navigator.geolocation.watchPosition((pos) => {
      const f = { lat: pos.coords.latitude, lng: pos.coords.longitude, acc: Math.round(pos.coords.accuracy || 999) };
      if (!best || f.acc < best.acc) { best = f; onFix?.(f); }
      if (f.acc <= wantAcc) finish();
    }, (e) => { lastErr = e; if (e.code === 1 || best) finish(); }, { enableHighAccuracy: true, maximumAge: 3000, timeout: maxMs });
  });
}
export const GPS_HELP: Record<number, string> = {
  1: 'Location is blocked for Umdriveni. Allow location in your browser or phone settings, or search for your pickup instead.',
  2: "Your phone can't find its location right now. Search for your pickup, or choose it on the map.",
  3: 'Finding your location took too long. Search for your pickup, or choose it on the map.',
  0: "This phone can't share its location. Search for your pickup, or choose it on the map.",
};
