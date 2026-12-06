import type { Ride } from './database.types';

export const money2 = (n: number | null | undefined): string => 'R' + Number(n ?? 0).toFixed(2);
export const money = (n: number | null | undefined): string => money2(n).replace(/\.00$/, '');
export const when = (d: string | null | undefined): string =>
  d ? new Date(d).toLocaleString('en-ZA', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '—';

export type RangeKey = '1' | '7' | '30' | 'month' | '365';
export const RANGES: [RangeKey, string][] = [['1', 'Today'], ['7', '7 days'], ['30', '30 days'], ['month', 'This month'], ['365', '12 months']];

/** Start of a reporting range in local time: today, the last N days, or the 1st of this month. */
export function rangeStart(key: RangeKey, now = new Date()): Date {
  const d = new Date(now);
  d.setHours(0, 0, 0, 0);
  if (key === 'month') d.setDate(1);
  else d.setDate(d.getDate() - (Number(key) - 1));
  return d;
}

const n = (v: number | null | undefined) => Number(v ?? 0) || 0;
const round2 = (v: number) => Math.round(v * 100) / 100;

export interface MoneySplit {
  trips: number;
  fares: number;
  driverEarnings: number;
  partnerShare: number;
  /** Umdriveni's commission after the partner's share has come out of it */
  ownerShare: number;
}

/** Totals for completed rides. The partner's share is paid out of Umdriveni's commission. */
export function splitTotals(rides: Pick<Ride, 'status' | 'final_fare' | 'platform_fee' | 'partner_share' | 'driver_earnings'>[]): MoneySplit {
  const done = rides.filter((r) => r.status === 'completed');
  const sum = (f: (r: (typeof done)[number]) => number) => round2(done.reduce((t, r) => t + f(r), 0));
  return {
    trips: done.length,
    fares: sum((r) => n(r.final_fare)),
    driverEarnings: sum((r) => n(r.driver_earnings)),
    partnerShare: sum((r) => n(r.partner_share)),
    ownerShare: sum((r) => n(r.platform_fee) - n(r.partner_share)),
  };
}

export interface GroupRow { key: string; trips: number; fares: number; share: number }

/** Group completed rides (by driver, by day…) with the partner's share per group, biggest first. */
export function groupShare<T extends Pick<Ride, 'final_fare' | 'partner_share'>>(rides: T[], keyOf: (r: T) => string): GroupRow[] {
  const map = new Map<string, GroupRow>();
  for (const r of rides) {
    const k = keyOf(r);
    const g = map.get(k) ?? { key: k, trips: 0, fares: 0, share: 0 };
    g.trips += 1;
    g.fares = round2(g.fares + n(r.final_fare));
    g.share = round2(g.share + n(r.partner_share));
    map.set(k, g);
  }
  return [...map.values()].sort((a, b) => b.share - a.share || b.trips - a.trips);
}

/** What the database records as the partner's share for a completed fare. */
export const partnerShareOf = (fare: number, pct: number): number => round2((fare * pct) / 100);
