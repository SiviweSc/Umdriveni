import type { Region, Ride } from './database.types';
import { distKm, regionOf } from './util';

/** A point the rider can pick: a place, a pinned spot, their location. */
export interface Spot { lat: number; lng: number; name: string; icon?: string; sub?: string; category?: string; own?: boolean; popular?: boolean; aliases?: string | null; uses?: number; mine?: boolean; /** set when the pin came from the phone's GPS: how accurate it was, in metres */ acc?: number }
export interface Quote { km: number; min: number; line: [number, number][]; approachKm: number; approachMin: number; fare: number; /** an active ride's agreed price: never re-priced */ fixed?: boolean }
export interface Rewards { ref_code: string; pct: number; available: number; used: number; friends: { name: string | null; joined: string; status: 'available' | 'used' | 'void'; void_reason: string | null; seen: boolean }[] }

/** What the database takes off for a percentage discount: whole rands, at least R1, never more than the fare. */
export const discountFor = (fare: number, pct: number) => (pct > 0 && fare > 0 ? Math.min(fare, Math.max(1, Math.round((fare * pct) / 100))) : 0);

export const rideDisc = (r: Pick<Ride, 'discount_amount'>) => +(r.discount_amount ?? 0) || 0;
/** What is still to pay at pickup: fare − discount − wallet. */
export const rideDue = (r: Pick<Ride, 'est_fare' | 'discount_amount' | 'wallet_applied'>) => Math.max(0, +r.est_fare - rideDisc(r) - (+(r.wallet_applied ?? 0) || 0));
export const discLabel = (r: Pick<Ride, 'discount_kind' | 'discount_pct' | 'discount_code'>) =>
  r.discount_kind === 'promo' ? `${+(r.discount_pct ?? 0)}% off with ${r.discount_code}` : `${+(r.discount_pct ?? 0)}% invite reward`;

/** Promo / invite codes: capitals and digits only, at most 20. */
export const cleanCode = (c: unknown) => String(c ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 20);

/** The driver always sets off from the town centre, so the fare covers town → pickup → drop-off. */
export const townPoint = (a: { lat: number; lng: number }, regions: Region[], fallback: Region | null) => {
  const r = regionOf(a, regions) ?? fallback;
  return r ? { lat: +r.center_lat, lng: +r.center_lng } : a;
};

/** "Sterkspruit", "Pinned spot…" and the like don't make useful frequent spots. */
export const cleanSpotName = (n?: string | null) => (n || '').replace(/\s*\(.*\)\s*$/, '').trim();
export const vagueSpot = (n?: string | null) => !n || /^(pinned|finding)/i.test(n) || /^(sterkspruit|herschel|senqu|aliwal north|maletswai|walter sisulu)(,.*)?$/i.test(n.trim());

type TripPoints = Pick<Ride, 'pickup_lat' | 'pickup_lng' | 'pickup_address' | 'dropoff_lat' | 'dropoff_lng' | 'dropoff_address'>;
/** This rider's own frequent spots: pickups and drop-offs within ~100 m of each other, used at least twice (newest trips first). */
export function myFrequentSpots(trips: TripPoints[], max = 5): Spot[] {
  const groups: { lat: number; lng: number; uses: number; last: number; names: Record<string, number> }[] = [];
  trips.forEach((r, i) => {
    for (const [lat, lng, name] of [[r.pickup_lat, r.pickup_lng, r.pickup_address], [r.dropoff_lat, r.dropoff_lng, r.dropoff_address]] as const) {
      const nm = cleanSpotName(name);
      if (!lat || vagueSpot(nm)) continue;
      const g = groups.find((x) => distKm(x, { lat, lng }) < 0.1);
      if (g) { g.uses++; g.names[nm] = (g.names[nm] ?? 0) + 1; } else groups.push({ lat, lng, uses: 1, last: i, names: { [nm]: 1 } });
    }
  });
  return groups.filter((g) => g.uses >= 2)
    .map((g) => ({ lat: g.lat, lng: g.lng, uses: g.uses, last: g.last, mine: true, name: Object.entries(g.names).sort((a, b) => b[1] - a[1])[0]![0] }))
    .sort((a, b) => b.uses - a.uses || a.last - b.last).slice(0, max)
    .map(({ last: _l, ...s }) => s);
}

export const normName = (t?: string | null) => (t || '').toLowerCase().normalize('NFKD').replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();
export const PLACE_ICON: Record<string, string> = { 'Hospital': 'hospital', 'Clinic / hospital': 'hospital', 'Clinic': 'clinic', 'School': 'school', 'Shopping centre': 'shop', 'Shop': 'shop', 'Takeaway': 'food', 'Restaurant / café': 'food', 'Supermarket': 'cart', 'Church': 'church', 'Government office': 'civic', 'Bank / ATM': 'bank', 'Taxi rank': 'taxi', 'Filling station': 'fuel', 'Village / area': 'homes', 'Pharmacy': 'pill', 'Police station': 'police', 'Post office': 'post', 'Hotel / guest house': 'hotel', 'Car wash / garage': 'tools', 'Business': 'office', 'Other': 'pin' };

/** Instant search over our own lists: exact name, then starts-with, then word matches; Umdriveni's own places first. */
export function matchLocal(q: string, list: Spot[]): Spot[] {
  const qq = normName(q);
  if (!qq) return [];
  const words = qq.split(' ');
  return list.map((p) => {
    const hay = normName(`${p.name} ${p.aliases || ''} ${p.category || ''}`), name = normName(p.name), tokens = hay.split(' ');
    let score = 0;
    if (name === qq) score = 100; else if (name.startsWith(qq)) score = 85;
    else if (tokens.some((h) => h.startsWith(qq))) score = 70; else if (hay.includes(qq)) score = 60;
    else if (words.every((w) => tokens.some((h) => h.startsWith(w)))) score = 45;
    else if (words.some((w) => w.length > 2 && tokens.some((h) => h.startsWith(w) || (w.length > 4 && h.includes(w.slice(0, 4)))))) score = 20;
    if (score && p.own) score += 8;
    if (score && p.popular) score += 4;
    return { p, score };
  }).filter((x) => x.score > 0).sort((a, b) => b.score - a.score)
    .map(({ p }) => ({ lat: p.lat, lng: p.lng, name: p.name, sub: p.sub || p.category || '', icon: p.icon || PLACE_ICON[p.category ?? ''] || 'pin', own: p.own }));
}

/** Drop near-duplicates: same name within 300 m, or anything within 50 m. */
export function dedupeSpots(list: Spot[]): Spot[] {
  const out: Spot[] = [];
  for (const x of list) if (!out.some((y) => (y.name.toLowerCase() === x.name.toLowerCase() && distKm(x, y) < 0.3) || distKm(x, y) < 0.05)) out.push(x);
  return out;
}

/** "350 m" / "1.4 km". */
export const distText = (km: number) => (km < 1 ? `${Math.round(km * 1000)} m` : `${km.toFixed(1)} km`);

/** Rough minutes for the driver to reach a point at town speed (30 km/h, roads ~30% longer than a straight line). */
export const etaMins = (from: { lat: number; lng: number }, to: { lat: number; lng: number }) => Math.max(1, Math.round(((distKm(from, to) * 1.3) / 30) * 60));

export const CANCEL_REASONS = ['The driver is taking too long', 'I changed my plans', 'I booked by mistake', 'Wrong pickup or drop-off', 'I found other transport'];
