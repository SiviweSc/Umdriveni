import { describe, expect, it } from 'vitest';
import { addDays, isSunday, settleText, totals, weekStart, type StatementRow, balanceText, payOverLines } from './statements';

const row = (o: Partial<StatementRow>): StatementRow => ({
  driver_id: 'd1', day: '2026-12-06', trips: 1, fares: 52, discounts: 0, cash_kept: 52, change_credit: 0, card_paid: 0, wallet_paid: 0,
  earnings: 39, commission: 13, partner_share: 0, due: 13, ...o,
});

describe('statement weeks', () => {
  it('weeks run Monday to Sunday', () => {
    expect(weekStart('2026-12-06')).toBe('2026-11-30'); // Sunday → the Monday before
    expect(weekStart('2026-11-30')).toBe('2026-11-30'); // Monday stays
    expect(weekStart('2026-12-02')).toBe('2026-11-30');
  });
  it('knows Sunday', () => { expect(isSunday('2026-12-06')).toBe(true); expect(isSunday('2026-12-05')).toBe(false); });
  it('adds days across months', () => expect(addDays('2026-11-30', -1)).toBe('2026-11-29'));
});

describe('statement totals', () => {
  it('adds up the days and what is due', () => {
    // a cash trip: driver kept R47 (rider had R5 off), earned R39 → hands over R8; a card trip: kept nothing, earned R30 → owed R30
    const t = totals([row({ cash_kept: 47, discounts: 5, due: 8 }), row({ day: '2026-12-05', cash_kept: 0, card_paid: 40, fares: 40, earnings: 30, due: -30 })]);
    expect(t).toMatchObject({ trips: 2, days: 2, fares: 92, cash_kept: 47, earnings: 69, due: -22, discounts: 5 });
  });
  it('says who pays whom', () => {
    expect(settleText(8)).toBe('Pay R8.00 to Umdriveni');
    expect(balanceText(82.25)).toBe('You owe Umdriveni R82.25');
    expect(balanceText(-5)).toBe('Umdriveni owes you R5.00');
    expect(balanceText(0)).toBe('You’re all paid up');
    expect(balanceText(10, 'office', 'Kanyiso')).toBe('Kanyiso still owes R10.00');
    expect(settleText(-22)).toBe('Umdriveni owes you R22.00');
    expect(settleText(0)).toBe('Nothing to settle');
    expect(settleText(8, 'office', 'Kanyiso')).toBe('Kanyiso owes you R8.00');
  });
});

describe('what a driver pays over', () => {
  it('adds up to cash kept − earnings, with the wallet change as its own line', () => {
    // Kanyiso's real trips: share 82.25, change kept 37, card trip 32, discount 5 → 82.25
    const lines = payOverLines({ commission: 82.25, change: 37, appPaid: 32, discounts: 5 });
    const sum = lines.reduce((s, l) => s + (l.sign === '−' ? -l.amount : l.amount), 0);
    expect(sum).toBeCloseTo(82.25);
    expect(lines.map((l) => l.label)).toContain('Change you kept that went into riders’ wallets');
    expect(payOverLines({ commission: 10, change: 0, appPaid: 0, discounts: 0 })).toHaveLength(1);
  });
});

describe('waiting fees paid later', () => {
  it('pay-over lines still add up to cash kept minus earnings', () => {
    // driver who collected R10 owed for another driver's wait on a R50 cash trip: cash 60, earnings 37.50 → pays over 22.50
    const a = payOverLines({ commission: 12.5, change: 0, appPaid: 0, discounts: 0, duesIn: 10 });
    expect(a.reduce((s, l) => s + (l.sign === '−' ? -l.amount : l.amount), 0)).toBe(22.5);
    // driver who waited: R60 card trip (earned 45, Umdriveni holds 60) plus 7.50 share of the R10 fee → Umdriveni owes 52.50
    const b = payOverLines({ commission: 15, change: 0, appPaid: 60, discounts: 0, waitCredits: 7.5 });
    expect(b.reduce((s, l) => s + (l.sign === '−' ? -l.amount : l.amount), 0)).toBe(-52.5);
  });
});
