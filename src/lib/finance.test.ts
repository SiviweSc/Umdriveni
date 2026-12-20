import { describe, expect, it } from 'vitest';
import { periodRange, pnl, toCsv, type FinanceSummary } from './finance';

const base: FinanceSummary = {
  trips: 8, riders: 5, drivers: 2, bookings: 375, discounts: 5, commission: 93.75, partner_share: 0, driver_earnings: 281.25,
  cash_by_drivers: 380, card_received: 32, wallet_used: 0, change_credit: 37, received_from_drivers: 0, paid_to_drivers: 0,
  expenses: 50, partner_payouts: 0, other_income: 0, owner_drawings: 0, capital: 0, expenses_by_category: { 'Data and airtime': 50 }, by_region: [],
  now_drivers_owe: 93.75, now_owed_to_drivers: 0, now_pending_proofs: 0, now_wallet_liability: 37, now_partner_owed: 0,
};

describe('business finance', () => {
  it('works out net revenue and profit', () => {
    const p = pnl(base);
    expect(p.netRevenue).toBeCloseTo(88.75);
    expect(p.profit).toBeCloseTo(38.75);
  });
  it('gives the right dates for each period', () => {
    expect(periodRange('this_month', '2026-12-10')).toEqual(['2026-12-01', '2026-12-10']);
    expect(periodRange('last_month', '2026-12-10')).toEqual(['2026-11-01', '2026-11-30']);
    expect(periodRange('last_month', '2026-01-05')).toEqual(['2025-12-01', '2025-12-31']);
    expect(periodRange('this_year', '2026-12-10')).toEqual(['2026-01-01', '2026-12-10']);
  });
  it('makes a CSV the accountant can open', () => {
    const csv = toCsv(base, [], [{ entry_date: '2026-12-02', kind: 'expense', category: 'Data and airtime', description: 'Vodacom, "office" data', amount: 50 }], '2026-12-01', '2026-12-10');
    expect(csv).toContain('Net profit,38.75');
    expect(csv).toContain('"Vodacom, ""office"" data"');
  });
});
