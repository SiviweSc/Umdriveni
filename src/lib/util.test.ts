import { describe, expect, it } from 'vitest';
import { ageFrom, ctaUrl, distKm, fareExample, licenceState, minsAgo, regionOf, sizeText, waLink , fareAt } from './util';
import type { Region } from './database.types';

const REGIONS: Region[] = [
  { id: 'sterkspruit', name: 'Sterkspruit', center_lat: -30.5243, center_lng: 27.3669, radius_km: 30, partner_name: null, partner_share_pct: 0, active: true, sort: 1 },
  { id: 'aliwal', name: 'Aliwal North', center_lat: -30.69417, center_lng: 26.70972, radius_km: 15, partner_name: 'TT Mantutle Enterprises', partner_share_pct: 5, active: true, sort: 2 },
];

describe('areas', () => {
  it('Sterkspruit town is in Sterkspruit', () => expect(regionOf({ lat: -30.525, lng: 27.37 }, REGIONS)?.id).toBe('sterkspruit'));
  it('Aliwal North KFC area is in Aliwal North', () => expect(regionOf({ lat: -30.6935, lng: 26.7105 }, REGIONS)?.id).toBe('aliwal'));
  it('Bloemfontein is outside', () => expect(regionOf({ lat: -29.1, lng: 26.2 }, REGIONS)).toBeNull());
  it('distance is about right', () => expect(Math.round(distKm({ lat: -30.5243, lng: 27.3669 }, { lat: -30.69417, lng: 26.70972 }))).toBe(66));
});

describe('helpers', () => {
  it('WhatsApp link uses +27', () => expect(waLink('064 530 9892', 'Hi')).toBe('https://wa.me/27645309892?text=Hi'));
  it('button link: phone → WhatsApp, URL kept, junk dropped', () => {
    expect(ctaUrl('064 911 1691')).toBe('https://wa.me/27649111691');
    expect(ctaUrl('https://thespot.co.za')).toBe('https://thespot.co.za');
    expect(ctaUrl('call us')).toBe('');
  });
  it('car size text', () => expect(sizeText({ size: 'van', seats: 6 })).toBe('Van · 6 seats'));
  it('age counts birthdays', () => { expect(ageFrom('2000-12-07', new Date(2026, 11, 6))).toBe(25); expect(ageFrom('2000-12-06', new Date(2026, 11, 6))).toBe(26); });
  it('minutes ago', () => expect(minsAgo(new Date(Date.now() - 5 * 60000 - 1000).toISOString())).toBe(5));
  it('licence expiry warnings', () => {
    const now = new Date(2026, 11, 6);
    expect(licenceState('2026-12-01', now).tone).toBe('red');
    expect(licenceState('2027-01-15', now).tone).toBe('amber');
    expect(licenceState('2028-06-01', now).tone).toBe('');
  });
  it('fare example uses the minimum', () => {
    const s = { base_fare: 20, per_km: 8.5, per_min: 0.75, min_fare: 25, booking_fee: 0 };
    expect(fareExample(s, 0.2, 1)).toBe(25);
    expect(fareExample(s, 3, 7)).toBe(51);
  });
});

import { phoneVerified, zaMsisdn } from './util';
describe('phone verification', () => {
  it('reads South African cellphone numbers', () => {
    expect(zaMsisdn('076 356 3162')).toBe('27763563162');
    expect(zaMsisdn('+27 66 559 8461')).toBe('27665598461');
    expect(zaMsisdn('021 555 1234')).toBeNull();
    expect(zaMsisdn('')).toBeNull();
  });
  it('is verified only while the number matches', () => {
    expect(phoneVerified({ phone: '0763563162', phone_verified: '27763563162' })).toBe(true);
    expect(phoneVerified({ phone: '0763563163', phone_verified: '27763563162' })).toBe(false);
    expect(phoneVerified({ phone: '0763563162', phone_verified: null })).toBe(false);
  });
});

describe('late-hours fares', () => {
  const s = { night_fare_pct: 30, night_fare_start: 21, night_fare_end: 5 };
  const sa = (h: number) => new Date(Date.UTC(2026, 11, 20, (h - 2 + 24) % 24, 30)); // South Africa is UTC+2
  it('raises the fare only in the late hours', () => {
    expect(fareAt(60, s, sa(20))).toBe(60);
    expect(fareAt(60, s, sa(21))).toBe(78);
    expect(fareAt(65, s, sa(2))).toBe(85);
    expect(fareAt(60, s, sa(5))).toBe(60);
    expect(fareAt(60, { ...s, night_fare_pct: 0 }, sa(23))).toBe(60);
  });
});

describe('van fares', () => {
  const s = { van_fare_pct: 25, van_from_pax: 5, night_fare_pct: 30, night_fare_start: 21, night_fare_end: 5 };
  const day = new Date(Date.UTC(2026, 11, 20, 10)), night = new Date(Date.UTC(2026, 11, 20, 21));
  it('charges more for 5+ passengers, then adds late hours', () => {
    expect(fareAt(60, s, day, 4)).toBe(60);
    expect(fareAt(60, s, day, 5)).toBe(75);
    expect(fareAt(60, s, night, 6)).toBe(98);
  });
});
