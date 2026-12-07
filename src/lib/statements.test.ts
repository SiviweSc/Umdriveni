import { describe, expect, it } from 'vitest';
import { addDays, isSunday, settleText, totals, weekStart, type StatementRow } from './statements';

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
    expect(settleText(8)).toBe('Hand over R8.00 to Umdriveni');
    expect(settleText(-22)).toBe('Umdriveni owes you R22.00');
    expect(settleText(0)).toBe('Nothing to settle');
    expect(settleText(8, 'office', 'Kanyiso')).toBe('Kanyiso owes you R8.00');
  });
});
