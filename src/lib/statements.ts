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
  /** cash collected on these trips for waiting fees riders owed from earlier trips (the driver pays it over) */
  dues_collected?: number;
  /** the driver's share of waiting fees riders paid later (comes off what they pay over) */
  wait_credits?: number;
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
  const keys = ['trips', 'fares', 'discounts', 'cash_kept', 'change_credit', 'card_paid', 'wallet_paid', 'earnings', 'commission', 'partner_share', 'due', 'dues_collected', 'wait_credits'] as const;
  const t = Object.fromEntries(keys.map((k) => [k, r2(rows.reduce((s, r) => s + n(r[k]), 0))])) as Omit<StatementTotals, 'days'>;
  return { ...t, days: new Set(rows.map((r) => r.day)).size };
}

/** "Pay R80.00 to Umdriveni" / "Umdriveni owes you R12.00" / "Nothing to settle". */
export function settleText(due: number, who: 'driver' | 'office' = 'driver', name = 'the driver'): string {
  if (Math.abs(due) < 0.005) return 'Nothing to settle';
  if (who === 'driver') return due > 0 ? `Pay ${money2(due)} to Umdriveni` : `Umdriveni owes you ${money2(-due)}`;
  return due > 0 ? `${name} owes you ${money2(due)}` : `You owe ${name} ${money2(-due)}`;
}

/** One driver's running account with Umdriveni, all time (database function driver_balances). */
export interface Balance {
  driver_id: string;
  trips: number;
  fares: number;
  earnings: number;
  /** Umdriveni's share of the fares (commission) */
  commission: number;
  partner_share: number;
  discounts: number;
  cash_kept: number;
  card_wallet: number;
  /** what the trips say the driver must pay over (cash kept − earnings); below zero means Umdriveni owes the driver */
  due_from_trips: number;
  paid_to_umdriveni: number;
  paid_to_driver: number;
  /** still to settle: more than zero → the driver still owes Umdriveni; below zero → Umdriveni owes the driver */
  balance: number;
  first_trip: string | null;
  last_trip: string | null;
  last_payment_on: string | null;
  last_payment: number | null;
  /** the weekly rule: every Monday, pay what's owed up to Sunday if it's at least weekly_min; less carries over */
  week_start: string;
  due_until: string;
  /** still to pay for this Monday (after payments, incl. ones waiting to be checked) */
  weekly_due: number;
  weekly_min: number;
  must_pay: boolean;
  pay_state: 'clear' | 'carry_over' | 'paid' | 'checking' | 'due_today' | 'overdue';
  /** proofs of payment sent, waiting for the office */
  pending_amount: number;
  /** what this week's trips (since Monday) add so far, paid next Monday */
  this_week: number;
  /** change the driver kept in cash that Umdriveni put into riders' wallets: the driver pays it over */
  change_kept: number;
  /** cash this driver collected for other drivers' waiting fees (riders paying what they owed) */
  dues_collected?: number;
  /** this driver's share of waiting fees riders paid later */
  wait_credits?: number;
}

/**
 * What a driver pays over, line by line. Always adds up to the same total as "cash kept − earnings":
 *   Umdriveni's share + change kept for riders' wallets − paid in the app (Umdriveni has that money) − rider discounts (Umdriveni pays them)
 */
export function payOverLines(x: { commission: number; change: number; appPaid: number; discounts: number; duesIn?: number; waitCredits?: number }): { label: string; amount: number; sign: '' | '+' | '−' }[] {
  const duesIn = x.duesIn ?? 0, wc = x.waitCredits ?? 0;
  return [
    { label: 'Umdriveni’s share of the fares', amount: x.commission, sign: '' },
    ...(x.change > 0.004 ? [{ label: 'Change you kept that went into riders’ wallets', amount: x.change, sign: '+' as const }] : []),
    ...(x.appPaid > 0.004 ? [{ label: 'Riders paid in the app (Umdriveni has this money)', amount: x.appPaid, sign: '−' as const }] : []),
    ...(x.discounts > 0.004 ? [{ label: 'Rider discounts (Umdriveni pays these, not you)', amount: x.discounts, sign: '−' as const }] : []),
    ...(duesIn > 0.004 ? [{ label: 'Cash riders paid for waiting on earlier trips (other drivers’ fees)', amount: duesIn, sign: '+' as const }] : []),
    ...(wc > 0.004 ? [{ label: 'Your share of waiting fees riders paid later', amount: wc, sign: '−' as const }] : []),
  ];
}
export const numBalance = (b: Balance): Balance => ({ ...b, ...Object.fromEntries(Object.entries(b).map(([k, v]) => [k, typeof v === 'string' && /^-?\d+(\.\d+)?$/.test(v) && !/_(on|trip|until|start)$/.test(k) ? Number(v) : v])) });

export interface DriverPayment {
  id: string;
  driver_id: string;
  direction: 'to_umdriveni' | 'to_driver';
  amount: number;
  method: 'eft' | 'cash_deposit' | 'cash' | 'card' | 'other';
  paid_on: string;
  reference: string | null;
  note: string | null;
  created_at: string;
  voided_at: string | null;
  void_reason: string | null;
  status: 'pending' | 'confirmed' | 'rejected';
  proof_path: string | null;
  submitted_by_driver: boolean;
  reject_reason: string | null;
}
export const METHOD_LABEL: Record<DriverPayment['method'], string> = { eft: 'Bank transfer (EFT)', cash_deposit: 'Cash deposit at a bank', cash: 'Cash to the office', card: 'Card', other: 'Other' };

/** Next Monday after the given day (or the same day if it's Monday and inclusive). */
export const nextMonday = (s: string): string => addDays(weekStart(s), 7);

/** The weekly payment-day line, for the driver or the office. */
export function payDayText(b: Balance, who: 'driver' | 'office' = 'driver'): { title: string; sub: string; tone: 'ok' | 'due' | 'late' | 'info' } {
  const min = money2(b.weekly_min), mon = dayLabel(b.week_start, { weekday: 'long', day: 'numeric', month: 'short' });
  const next = dayLabel(nextMonday(b.week_start), { weekday: 'long', day: 'numeric', month: 'short' });
  switch (b.pay_state) {
    case 'due_today': return { tone: 'due', title: who === 'driver' ? `Payment day: pay ${money2(b.weekly_due)} today` : `Due today · ${money2(b.weekly_due)}`, sub: `Umdriveni’s share up to Sunday. Then upload your proof of payment.` };
    case 'overdue': return { tone: 'late', title: who === 'driver' ? `Overdue: ${money2(b.weekly_due)} was due on ${mon}` : `Overdue · ${money2(b.weekly_due)}`, sub: 'Please pay as soon as you can and upload your proof of payment.' };
    case 'checking': return { tone: 'info', title: who === 'driver' ? 'Paid · the office is checking your proof' : `Proof sent · ${money2(b.pending_amount)} to check`, sub: 'It counts as soon as the office confirms it.' };
    case 'paid': return { tone: 'ok', title: who === 'driver' ? `Paid for ${mon}` : `Paid ${mon}`, sub: `Next payment day: ${next}.` };
    case 'carry_over': return { tone: 'info', title: who === 'driver' ? 'Under R' + Math.round(b.weekly_min) + ' · carries over' : 'Carries over', sub: `You owe less than ${min} up to Sunday, so it moves to next week. Payment day is every Monday once you owe ${min} or more. Next: ${next}.` };
    default: return { tone: 'ok', title: who === 'driver' ? 'Nothing due this Monday' : 'Nothing due', sub: `Next payment day: ${next}.` };
  }
}

/** The headline for the running balance, from the driver's side or the office's. */
export function balanceText(balance: number, who: 'driver' | 'office' = 'driver', name = 'The driver'): string {
  if (Math.abs(balance) < 0.005) return who === 'driver' ? 'You’re all paid up' : 'All paid up';
  if (who === 'driver') return balance > 0 ? `You owe Umdriveni ${money2(balance)}` : `Umdriveni owes you ${money2(-balance)}`;
  return balance > 0 ? `${name} still owes ${money2(balance)}` : `You owe ${name} ${money2(-balance)}`;
}

/** The statement as a WhatsApp message to the driver: the period, then where the account stands overall. */
export function statementMessage(name: string, title: string, t: StatementTotals, bal?: Balance | null): string {
  const lines = [
    `Hi ${name.split(' ')[0] || 'there'}, your Umdriveni statement for ${title}:`,
    '',
    `Trips: ${t.trips}`,
    `Riders paid: ${money2(t.fares)}`,
    `Your earnings: ${money2(t.earnings)}`,
    '',
    'What you pay over:',
    ...payOverLines({ commission: t.commission, change: t.change_credit, appPaid: t.card_paid + t.wallet_paid, discounts: t.discounts, duesIn: t.dues_collected, waitCredits: t.wait_credits }).map((l) => `${l.sign ? l.sign + ' ' : ''}${l.label}: ${money2(l.amount)}`),
    `= For this period: ${settleText(t.due)}`,
    ...(bal ? ['', 'Your account so far:', `Umdriveni's share from all your trips: ${money2(Math.max(0, bal.due_from_trips))}`,
      `You've paid: ${money2(bal.paid_to_umdriveni)}${bal.paid_to_driver ? ` · Umdriveni paid you ${money2(bal.paid_to_driver)}` : ''}`,
      `Still to pay: ${bal.balance > 0.005 ? money2(bal.balance) : bal.balance < -0.005 ? `nothing, Umdriveni owes you ${money2(-bal.balance)}` : 'nothing, all paid up'}`] : []),
    '',
    'Questions? WhatsApp the office on 064 530 9892.',
  ];
  return lines.join('\n');
}
