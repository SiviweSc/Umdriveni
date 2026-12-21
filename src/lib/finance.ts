/** Umdriveni's business books: periods, profit and loss, and the accountant's CSV. */
import { addDays } from './statements';

export type Period = 'this_month' | 'last_month' | 'this_year' | 'all' | 'custom';

export interface FinanceSummary {
  trips: number; riders: number; drivers: number;
  bookings: number; discounts: number; commission: number; partner_share: number; driver_earnings: number;
  cash_by_drivers: number; card_received: number; wallet_used: number; change_credit: number;
  received_from_drivers: number; paid_to_drivers: number;
  expenses: number; partner_payouts: number; other_income: number; owner_drawings: number; capital: number;
  expenses_by_category: Record<string, number>;
  by_region: { region: string; trips: number; bookings: number; commission: number; partner_share: number; discounts: number }[];
  now_drivers_owe: number; now_owed_to_drivers: number; now_pending_proofs: number; now_wallet_liability: number; now_partner_owed: number;
}
export interface MonthRow {
  month: string; trips: number; bookings: number; commission: number; partner_share: number; discounts: number;
  net_revenue: number; expenses: number; other_income: number; profit: number; received_from_drivers: number; paid_to_drivers: number;
}

export const ENTRY_KINDS = { expense: 'Expense', partner_payout: 'Partner payout', other_income: 'Other income', owner_drawing: 'Owner drawing', capital: 'Money put in' } as const;
export const EXPENSE_CATEGORIES = [
  'Data and airtime', 'Marketing and posters', 'Software and hosting', 'SMS and WhatsApp', 'Card payment fees', 'Bank charges',
  'Fuel and transport', 'Office and rent', 'Salaries and wages', 'Driver incentives', 'Licences and permits', 'Insurance',
  'Professional fees (accountant, legal)', 'Equipment', 'Other',
];

/** First and last day of a period, in SA dates (YYYY-MM-DD). */
export function periodRange(p: Exclude<Period, 'custom'>, today: string): [string, string] {
  const y = today.slice(0, 4), m = today.slice(0, 7);
  if (p === 'this_month') return [`${m}-01`, today];
  if (p === 'last_month') {
    const firstThis = `${m}-01`, lastPrev = addDays(firstThis, -1);
    return [`${lastPrev.slice(0, 7)}-01`, lastPrev];
  }
  if (p === 'this_year') return [`${y}-01-01`, today];
  return ['2024-01-01', today];
}

export function pnl(s: FinanceSummary) {
  const netRevenue = s.commission - s.partner_share - s.discounts;
  const profit = netRevenue + s.other_income - s.expenses;
  const cashMovement = s.card_received + s.received_from_drivers + s.other_income + s.capital - s.paid_to_drivers - s.partner_payouts - s.expenses - s.owner_drawings;
  return { netRevenue, profit, cashMovement, margin: s.commission > 0 ? Math.round((profit / s.commission) * 100) : null };
}

export const monthLabel = (m: string) => new Date(`${m.slice(0, 7)}-01T12:00:00`).toLocaleDateString('en-ZA', { month: 'short', year: 'numeric' });

const cell = (v: unknown) => {
  const t = typeof v === 'number' ? v.toFixed(2) : String(v ?? '');
  return /[",\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t;
};

/** One CSV with the period's P&L, the entries, and the 12 months: open in Excel or send to the accountant. */
export function toCsv(s: FinanceSummary, months: MonthRow[], entries: { entry_date: string; kind: keyof typeof ENTRY_KINDS; category: string; description: string | null; amount: number }[], from: string, to: string): string {
  const p = pnl(s);
  const rows: unknown[][] = [
    [`Umdriveni business finance ${from} to ${to}`], [],
    ['Profit and loss', 'Amount (R)'],
    ['Rider fares (bookings)', s.bookings], ['Drivers’ earnings', -s.driver_earnings], ['Umdriveni commission', s.commission],
    ['Partner share', -s.partner_share], ['Rider discounts and invite rewards', -s.discounts], ['Umdriveni net revenue', p.netRevenue],
    ['Other income', s.other_income], ['Expenses', -s.expenses],
    ...Object.entries(s.expenses_by_category ?? {}).map(([c, v]) => [`  ${c}`, -Number(v)]),
    ['Net profit', p.profit], [],
    ['Money in and out', 'Amount (R)'],
    ['Card payments received', s.card_received], ['Received from drivers', s.received_from_drivers], ['Paid out to drivers', -s.paid_to_drivers],
    ['Paid to area partners', -s.partner_payouts], ['Owner drawings', -s.owner_drawings], ['Money put in', s.capital], ['Net cash movement', p.cashMovement], [],
    ['Owed right now', 'Amount (R)'],
    ['Drivers owe Umdriveni', s.now_drivers_owe], ['Umdriveni owes drivers', s.now_owed_to_drivers], ['Area partners’ share not paid', Math.max(0, s.now_partner_owed)],
    ['Rider wallet credit', s.now_wallet_liability], [],
    ['Entries', '', '', '', ''], ['Date', 'Type', 'Category', 'Description', 'Amount (R)'],
    ...entries.map((e) => [e.entry_date, ENTRY_KINDS[e.kind], e.category, e.description ?? '', e.amount]), [],
    ['Month', 'Trips', 'Fares', 'Commission', 'Partner share', 'Discounts', 'Net revenue', 'Expenses', 'Profit', 'From drivers', 'To drivers'],
    ...months.map((m) => [m.month.slice(0, 7), m.trips, m.bookings, m.commission, m.partner_share, m.discounts, m.net_revenue, m.expenses, m.profit, m.received_from_drivers, m.paid_to_drivers]),
  ];
  return rows.map((r) => r.map(cell).join(',')).join('\n');
}
