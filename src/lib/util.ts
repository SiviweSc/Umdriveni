import type { Region } from './database.types';

export const esc = (s: unknown) => String(s ?? '');
export const initials = (name?: string | null) => (name || '?').trim().split(/\s+/).slice(0, 2).map((w) => w[0]?.toUpperCase() ?? '').join('') || '?';

/** WhatsApp link to a South African number (072… or 27…), with a message filled in. */
export const waLink = (phone: string | null | undefined, text: string) =>
  `https://wa.me/${(phone || '').replace(/\D/g, '').replace(/^0/, '27')}?text=${encodeURIComponent(text)}`;

export const SIZES = {
  small: { label: 'Small', seats: 2 },
  medium: { label: 'Medium', seats: 4 },
  van: { label: 'Van', seats: 6 },
} as const;
export type CarSize = keyof typeof SIZES;
export const sizeText = (v?: { size?: string | null; seats?: number | null } | null) =>
  v ? `${SIZES[(v.size as CarSize) || 'medium']?.label ?? 'Medium'} · ${v.seats ?? 4} seats` : '';

export const STATUS_LABEL: Record<string, string> = {
  scheduled: 'Booked for later', requested: 'Finding a driver', accepted: 'Driver on the way', arrived: 'Driver has arrived',
  in_progress: 'On the trip', completed: 'Trip complete', cancelled: 'Cancelled',
};
export const ACTIVE = ['requested', 'accepted', 'arrived', 'in_progress'] as const;

export const minsAgo = (d: string, now = Date.now()) => Math.max(0, Math.floor((now - new Date(d).getTime()) / 60000));
export const tempPassword = () => `${['Taxi', 'Road', 'Drive', 'Route', 'Ride', 'Lift'][Math.floor(Math.random() * 6)]}${Math.floor(1000 + Math.random() * 9000)}!`;

export function ageFrom(dob: string, today = new Date()) {
  const d = new Date(dob + 'T00:00:00');
  let a = today.getFullYear() - d.getFullYear();
  if (today.getMonth() < d.getMonth() || (today.getMonth() === d.getMonth() && today.getDate() < d.getDate())) a--;
  return a;
}

/** Great-circle distance in km. */
export function distKm(a: { lat: number; lng: number }, b: { lat: number; lng: number }) {
  const R = 6371, r = Math.PI / 180;
  const dLat = (b.lat - a.lat) * r, dLng = (b.lng - a.lng) * r;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}
/** The area (Sterkspruit, Aliwal North…) a point is in, nearest centre first. */
export function regionOf(p: { lat: number; lng: number }, regions: Region[]): Region | null {
  return regions.filter((r) => r.active !== false && distKm(p, { lat: r.center_lat, lng: r.center_lng }) <= r.radius_km)
    .sort((a, b) => distKm(p, { lat: a.center_lat, lng: a.center_lng }) - distKm(p, { lat: b.center_lat, lng: b.center_lng }))[0] ?? null;
}

/** "064 911 1691" or a link → a usable button URL (WhatsApp for phone numbers). */
export function ctaUrl(input: string): string {
  const v = input.trim();
  if (!v) return '';
  if (/^https?:\/\//i.test(v)) return v;
  const d = v.replace(/\D/g, '').replace(/^0/, '27');
  return d.length >= 10 ? `https://wa.me/${d}` : '';
}

export const toLocalInput = (d: Date | string) => { const x = new Date(d); x.setMinutes(x.getMinutes() - x.getTimezoneOffset()); return x.toISOString().slice(0, 16); };

export function licenceState(d: string | null, now = new Date()): { text: string; tone: '' | 'amber' | 'red' } {
  if (!d) return { text: 'No expiry date', tone: '' };
  const days = Math.round((new Date(d).getTime() - now.getTime()) / 86400000);
  const txt = new Date(d).toLocaleDateString('en-ZA', { day: 'numeric', month: 'short', year: 'numeric' });
  return days < 0 ? { text: `Expired ${txt}`, tone: 'red' } : days < 60 ? { text: `Expires ${txt}`, tone: 'amber' } : { text: `Expires ${txt}`, tone: '' };
}

/** Fare = base + km × per km + min × per min, never below the minimum, plus booking fee (rounded). */
export function fareExample(s: { base_fare: number; per_km: number; per_min: number; min_fare: number; booking_fee: number }, km: number, min: number) {
  return Math.round(Math.max(+s.min_fare, +s.base_fare + +s.per_km * km + +s.per_min * min) + +s.booking_fee);
}

export const PLACE_TYPES = ['Shopping centre', 'Shop', 'Takeaway', 'Restaurant / café', 'Supermarket', 'Clinic / hospital', 'Pharmacy', 'School', 'Church',
  'Government office', 'Bank / ATM', 'Taxi rank', 'Filling station', 'Car wash / garage', 'Hotel / guest house', 'Entertainment / bar', 'Sports / park',
  'Police station', 'Post office', 'Business', 'Village / area', 'Other'];

/** A South African cellphone number as 27XXXXXXXXX, or null (same rule as the database's za_msisdn). */
export function zaMsisdn(phone: string | null | undefined): string | null {
  const d = (phone ?? '').replace(/\D/g, '');
  if (/^0[6-8]\d{8}$/.test(d)) return `27${d.slice(1)}`;
  if (/^27[6-8]\d{8}$/.test(d)) return d;
  return null;
}
/** True when the profile's current number is the one confirmed by SMS code. */
export function phoneVerified(p: { phone?: string | null; phone_verified?: string | null }): boolean {
  return !!p.phone_verified && p.phone_verified === zaMsisdn(p.phone);
}

/** Late-hours percentage for a pickup time (0 outside the hours or when switched off). Same rule as private.night_fare_pct. */
export function nightPct(s: { night_fare_pct?: number | null; night_fare_start?: number | null; night_fare_end?: number | null }, at: Date): number {
  const pct = +(s.night_fare_pct ?? 0), a = +(s.night_fare_start ?? 21), b = +(s.night_fare_end ?? 5);
  if (!(pct > 0) || a === b) return 0;
  const h = +new Intl.DateTimeFormat('en-ZA', { hour: 'numeric', hourCycle: 'h23', timeZone: 'Africa/Johannesburg' }).format(at);
  return (a > b ? h >= a || h < b : h >= a && h < b) ? pct : 0;
}
/** The fare for a pickup time and party size: the day price, raised for a van (big groups) and then for late hours.
 *  Whole rands at each step, in the same order as request_ride. */
export const fareAt = (dayFare: number, s: Parameters<typeof nightPct>[0] & { van_fare_pct?: number | null; van_from_pax?: number | null }, at: Date, pax = 1): number => {
  let f = dayFare;
  const v = +(s.van_fare_pct ?? 0);
  if (v > 0 && pax >= +(s.van_from_pax ?? 5)) f = Math.round(f * (1 + v / 100));
  const p = nightPct(s, at);
  return p ? Math.round(f * (1 + p / 100)) : f;
};

/** New price when a rider adds a stop during a cash trip (same steps as add_ride_stop): the trip's km + the extra km,
 *  priced fresh, + the stop fee per stop, then the trip's own van and late-hours %, never below the current price. */
export function stopFare(r: { est_distance_km: number; est_duration_min?: number | null; approach_km?: number | null; approach_min?: number | null; van_pct?: number | null; night_pct?: number | null; est_fare: number; stops?: unknown[] | null },
  s: { base_fare: number; per_km: number; per_min: number; min_fare: number; booking_fee: number; stop_fee?: number | null }, xkm: number, xmin: number): number {
  const km = +r.est_distance_km + xkm, min = +(r.est_duration_min ?? 0) + Math.max(xmin, xkm * 1.2);
  let f = fareExample(s, km + +(r.approach_km ?? 0), min + +(r.approach_min ?? 0)) + +(s.stop_fee ?? 0) * ((r.stops?.length ?? 0) + 1);
  if (+(r.van_pct ?? 0) > 0) f = Math.round(f * (1 + +r.van_pct! / 100));
  if (+(r.night_pct ?? 0) > 0) f = Math.round(f * (1 + +r.night_pct! / 100));
  return Math.max(f, +r.est_fare);
}
