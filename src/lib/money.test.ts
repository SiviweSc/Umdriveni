import { describe, expect, it } from 'vitest';
import { groupShare, money, money2, partnerShareOf, rangeStart, splitTotals } from './money';

const ride = (o: Partial<Parameters<typeof splitTotals>[0][number]> = {}) => ({
  status: 'completed' as const, final_fare: 100, platform_fee: 25, partner_share: 5, driver_earnings: 75, ...o,
});

describe('money formatting', () => {
  it('shows rand with cents', () => { expect(money2(41)).toBe('R41.00'); expect(money2(null)).toBe('R0.00'); });
  it('drops .00 for whole fares', () => { expect(money(41)).toBe('R41'); expect(money(41.5)).toBe('R41.50'); });
});

describe('partner share', () => {
  it('is 5% of the fare for Aliwal North', () => { expect(partnerShareOf(100, 5)).toBe(5); expect(partnerShareOf(87.4, 5)).toBe(4.37); });
  it('comes out of the owner commission, not the driver', () => {
    const t = splitTotals([ride(), ride({ final_fare: 60, platform_fee: 15, partner_share: 3, driver_earnings: 45 })]);
    expect(t).toEqual({ trips: 2, fares: 160, driverEarnings: 120, partnerShare: 8, discounts: 0, ownerShare: 32 });
    expect(t.ownerShare + t.partnerShare + t.driverEarnings).toBe(t.fares);
  });
  it('ignores cancelled and active rides', () => {
    const t = splitTotals([ride(), ride({ status: 'cancelled' as never }), ride({ status: 'in_progress' as never })]);
    expect(t.trips).toBe(1);
  });
  it('Sterkspruit rides with no partner keep the full commission', () => {
    expect(splitTotals([ride({ partner_share: 0 })]).ownerShare).toBe(25);
  });
});

describe('discounts', () => {
  it('invite rewards and promo codes come out of the owner share, not the driver or partner', () => {
    // R52 fare, 10% invite reward = R5 off: rider pays R47, driver still earns R39, owner keeps R13 − R5 = R8
    const t = splitTotals([ride({ final_fare: 52, platform_fee: 13, driver_earnings: 39, partner_share: 0, discount_amount: 5 })]);
    expect(t).toMatchObject({ fares: 52, driverEarnings: 39, discounts: 5, ownerShare: 8 });
    // Aliwal North: R100 fare, 5% promo = R5 off, partner 5% = R5 → owner R25 − R5 − R5 = R15
    const a = splitTotals([ride({ final_fare: 100, platform_fee: 25, driver_earnings: 75, partner_share: 5, discount_amount: 5 })]);
    expect(a).toMatchObject({ partnerShare: 5, discounts: 5, ownerShare: 15, driverEarnings: 75 });
  });
  it('QA test trips never count', () => {
    expect(splitTotals([ride({ is_test: true }), ride({})]).trips).toBe(1);
  });
});

describe('grouping', () => {
  it('totals per driver, biggest share first', () => {
    const rows = groupShare([{ d: 'a', final_fare: 100, partner_share: 5 }, { d: 'b', final_fare: 300, partner_share: 15 }, { d: 'a', final_fare: 40, partner_share: 2 }], (r) => r.d);
    expect(rows).toEqual([{ key: 'b', trips: 1, fares: 300, share: 15 }, { key: 'a', trips: 2, fares: 140, share: 7 }]);
  });
});

describe('ranges', () => {
  const now = new Date(2026, 11, 6, 15, 30);
  it('today starts at midnight', () => expect(rangeStart('1', now)).toEqual(new Date(2026, 11, 6)));
  it('7 days includes today', () => expect(rangeStart('7', now)).toEqual(new Date(2026, 10, 30)));
  it('this month starts on the 1st', () => expect(rangeStart('month', now)).toEqual(new Date(2026, 11, 1)));
});
