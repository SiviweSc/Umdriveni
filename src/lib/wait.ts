// Waiting fee (like Uber's paid wait time): free minutes after the driver arrives, then a rate per full minute, capped.
// Same rule as the database's wait_fee_now(); the database's figure is the one charged.
export type WaitRule = { free: number; perMin: number; max: number };

export const waitRuleOf = (s: { wait_free_min?: number | null; wait_per_min?: number | string | null; wait_max?: number | string | null } | null | undefined): WaitRule =>
  ({ free: Number(s?.wait_free_min ?? 3), perMin: Number(s?.wait_per_min ?? 0), max: Number(s?.wait_max ?? 40) });

/** Seconds waited since the driver arrived. */
export const waitedSecs = (arrivedAt: string | null | undefined, now = Date.now()) => (arrivedAt ? Math.max(0, Math.floor((now - Date.parse(arrivedAt)) / 1000)) : 0);

/** The fee so far, in rand. */
export function waitFee(arrivedAt: string | null | undefined, rule: WaitRule, now = Date.now()): number {
  if (!arrivedAt || rule.perMin <= 0) return 0;
  const mins = Math.floor(waitedSecs(arrivedAt, now) / 60) - rule.free;
  return Math.min(rule.max, Math.max(0, mins) * rule.perMin);
}

/** Seconds of free waiting left (0 once the fee is running). */
export const freeLeft = (arrivedAt: string | null | undefined, rule: WaitRule, now = Date.now()) => Math.max(0, rule.free * 60 - waitedSecs(arrivedAt, now));

export const clock = (secs: number) => `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, '0')}`;
