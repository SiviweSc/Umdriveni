// Driver statements: what each driver did per day and what is due between them and Umdriveni.
// The numbers come from the database function driver_statements(p_from, p_to, p_driver).
import { money2 } from './money';

export interface StatementRow {
  driver_id: string;
  day: string; // YYYY-MM-DD, South African day
  trips: number;
  fares: number;
  discounts: number;
  cash_kept: number;
  change_credit: number;
  card_paid: number;
  wallet_paid: number;
  earnings: number;
  commission: number;
  partner_share: number;
  /** cash kept − earnings: positive → the driver hands over to Umdriveni; negative → Umdriveni pays the driver */
  due: number;
}
export type StatementTotals = Omit<StatementRow, 'driver_id' | 'day'> & { days: number };

const SA = 'Africa/Johannesburg';
/** Today's date in South Africa as YYYY-MM-DD (the day the statements use). */
export function saDate(d = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: SA, year: 'numeric', month: '2-digit', day: '2-digit' }).format(d);
}
const parse = (s: string) => new Date(s + 'T12:00:00Z');
const fmt = (d: Date) => d.toISOString().slice(0, 10);
export const addDays = (s: string, n: number): string => { const d = parse(s); d.setUTCDate(d.getUTCDate() + n); return fmt(d); };
/** Monday of the week the day is in (weeks run Monday to Sunday; the recap goes out on Sunday night). */
export const weekStart = (s: string): string => addDays(s, -((parse(s).getUTCDay() + 6) % 7));
export const isSunday = (s: string): boolean => parse(s).getUTCDay() === 0;
export const dayLabel = (s: string, opts: Intl.DateTimeFormatOptions = { weekday: 'short', day: 'numeric', month: 'short' }) =>
  parse(s).toLocaleDateString('en-ZA', { ...opts, timeZone: 'UTC' });

const n = (v: unknown) => Number(v ?? 0) || 0;
const r2 = (v: number) => Math.round(v * 100) / 100;
export function totals(rows: StatementRow[]): StatementTotals {
  const keys = ['trips', 'fares', 'discounts', 'cash_kept', 'change_credit', 'card_paid', 'wallet_paid', 'earnings', 'commission', 'partner_share', 'due'] as const;
  const t = Object.fromEntries(keys.map((k) => [k, r2(rows.reduce((s, r) => s + n(r[k]), 0))])) as Omit<StatementTotals, 'days'>;
  return { ...t, days: new Set(rows.map((r) => r.day)).size };
}

/** "Hand over R80.00 to Umdriveni" / "Umdriveni owes you R12.00" / "Nothing to settle". */
export function settleText(due: number, who: 'driver' | 'office' = 'driver', name = 'the driver'): string {
  if (Math.abs(due) < 0.005) return 'Nothing to settle';
  if (who === 'driver') return due > 0 ? `Hand over ${money2(due)} to Umdriveni` : `Umdriveni owes you ${money2(-due)}`;
  return due > 0 ? `${name} owes you ${money2(due)}` : `You owe ${name} ${money2(-due)}`;
}

/** The statement as a WhatsApp message to the driver. */
export function statementMessage(name: string, title: string, t: StatementTotals): string {
  const lines = [
    `Hi ${name.split(' ')[0] || 'there'}, your Umdriveni statement for ${title}:`,
    '',
    `🚗 Trips: ${t.trips}`,
    `💰 Fares: ${money2(t.fares)}`,
    ...(t.discounts ? [`🎁 Rider discounts (paid by Umdriveni): ${money2(t.discounts)}`] : []),
    `💵 Cash you kept: ${money2(t.cash_kept)}${t.change_credit ? ` (incl. ${money2(t.change_credit)} change put in riders' wallets)` : ''}`,
    ...(t.card_paid || t.wallet_paid ? [`💳 Paid to Umdriveni by card/wallet: ${money2(t.card_paid + t.wallet_paid)}`] : []),
    `✅ You earned: ${money2(t.earnings)}`,
    '',
    `➡️ ${settleText(t.due)}`,
    '',
    'Questions? WhatsApp the office on 064 530 9892.',
  ];
  return lines.join('\n');
}
