import { describe, expect, it } from 'vitest';
import { cleanCode, dedupeSpots, discountFor, distText, etaMins, matchLocal, myFrequentSpots, rideDue, townPoint, vagueSpot } from './rider';
import type { Region } from './database.types';

const sterk: Region = { id: 'sterkspruit', name: 'Sterkspruit', center_lat: -30.5243, center_lng: 27.3669, radius_km: 25, partner_name: null, partner_share_pct: 0, active: true, sort: 1 };
const aliwal: Region = { id: 'aliwal', name: 'Aliwal North', center_lat: -30.6935, center_lng: 26.7105, radius_km: 15, partner_name: 'TT', partner_share_pct: 5, active: true, sort: 2 };

describe('discountFor', () => {
  it('rounds to whole rands, at least R1, never more than the fare', () => {
    expect(discountFor(45, 10)).toBe(5); // 4.5 → 5
    expect(discountFor(41, 5)).toBe(2);
    expect(discountFor(8, 5)).toBe(1);
    expect(discountFor(10, 200)).toBe(10);
    expect(discountFor(45, 0)).toBe(0);
  });
});

describe('rideDue', () => {
  it('takes off the discount and the wallet, never below zero', () => {
    expect(rideDue({ est_fare: 45, discount_amount: 5, wallet_applied: 10 })).toBe(30);
    expect(rideDue({ est_fare: 45, discount_amount: 5, wallet_applied: 60 })).toBe(0);
  });
});

describe('codes and names', () => {
  it('cleans promo codes', () => expect(cleanCode(' thando-5 ')).toBe('THANDO5'));
  it('treats town names and pins as vague', () => {
    expect(vagueSpot('Sterkspruit')).toBe(true);
    expect(vagueSpot('Pinned spot, Sterkspruit')).toBe(true);
    expect(vagueSpot('Boxer Superstore')).toBe(false);
  });
});

describe('townPoint', () => {
  it('starts from the centre of the town the pickup is in', () => {
    expect(townPoint({ lat: -30.69, lng: 26.71 }, [sterk, aliwal], sterk)).toEqual({ lat: aliwal.center_lat, lng: aliwal.center_lng });
    expect(townPoint({ lat: -30.53, lng: 27.37 }, [sterk, aliwal], null)).toEqual({ lat: sterk.center_lat, lng: sterk.center_lng });
  });
});

describe('myFrequentSpots', () => {
  const trip = (a: [number, number, string], b: [number, number, string]) => ({ pickup_lat: a[0], pickup_lng: a[1], pickup_address: a[2], dropoff_lat: b[0], dropoff_lng: b[1], dropoff_address: b[2] });
  it('groups places used twice or more and names them by the most used name', () => {
    const spots = myFrequentSpots([
      trip([-30.5200, 27.3600, 'Home (blue gate)'], [-30.5300, 27.3700, 'Boxer Superstore']),
      trip([-30.5300, 27.3701, 'Boxer'], [-30.5200, 27.3601, 'Home']),
      trip([-30.5300, 27.3700, 'Boxer Superstore'], [-30.5400, 27.3800, 'Clinic']),
    ]);
    expect(spots.map((s) => s.name)).toEqual(['Boxer Superstore', 'Home']);
    expect(spots[0]!.uses).toBe(3);
  });
});

describe('matchLocal', () => {
  const list = [
    { lat: -30.52, lng: 27.36, name: 'Boxer Superstore', category: 'Supermarket' },
    { lat: -30.53, lng: 27.37, name: 'Sterkspruit Hospital', category: 'Hospital', own: true },
    { lat: -30.54, lng: 27.38, name: 'Jola Cafe', category: 'Restaurant / café', aliases: 'Jola' },
  ];
  it('finds by start of name, word, alias or category', () => {
    expect(matchLocal('box', list)[0]!.name).toBe('Boxer Superstore');
    expect(matchLocal('hosp', list)[0]!.name).toBe('Sterkspruit Hospital');
    expect(matchLocal('jola', list)[0]!.name).toBe('Jola Cafe');
    expect(matchLocal('supermarket', list)[0]!.name).toBe('Boxer Superstore');
    expect(matchLocal('zzz', list)).toEqual([]);
  });
});

describe('helpers', () => {
  it('dedupes places', () => expect(dedupeSpots([{ lat: 1, lng: 1, name: 'A' }, { lat: 1.0001, lng: 1, name: 'a' }, { lat: 2, lng: 2, name: 'B' }]).length).toBe(2));
  it('formats distances', () => { expect(distText(0.35)).toBe('350 m'); expect(distText(1.44)).toBe('1.4 km'); });
  it('estimates minutes', () => expect(etaMins({ lat: -30.52, lng: 27.36 }, { lat: -30.52, lng: 27.36 })).toBe(1));
});
