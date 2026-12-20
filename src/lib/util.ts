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
