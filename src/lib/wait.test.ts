import { describe, expect, it } from 'vitest';
import { clock, freeLeft, waitFee } from './wait';

const rule = { free: 3, perMin: 2, max: 40 };
const t0 = Date.parse('2026-12-20T10:00:00Z');
const at = (s: number) => t0 + s * 1000;
describe('waiting fee', () => {
  it('is free for the first minutes', () => {
    expect(waitFee('2026-12-20T10:00:00Z', rule, at(179))).toBe(0);
    expect(waitFee('2026-12-20T10:00:00Z', rule, at(239))).toBe(0);
  });
  it('charges each full minute after the free time, capped', () => {
    expect(waitFee('2026-12-20T10:00:00Z', rule, at(240))).toBe(2);
    expect(waitFee('2026-12-20T10:00:00Z', rule, at(510))).toBe(10);
    expect(waitFee('2026-12-20T10:00:00Z', rule, at(3600))).toBe(40);
  });
  it('is off when the rate is 0', () => expect(waitFee('2026-12-20T10:00:00Z', { ...rule, perMin: 0 }, at(900))).toBe(0));
  it('counts down the free time', () => {
    expect(freeLeft('2026-12-20T10:00:00Z', rule, at(19))).toBe(161);
    expect(clock(161)).toBe('2:41');
  });
});
