import { describe, expect, it } from 'vitest';
import { helpStatus } from './help';

// 08 Dec 2026 is a Tuesday. South Africa is UTC+2.
const at = (utc: string) => new Date(utc);

describe('help line hours', () => {
  it('is open during the hours', () => {
    expect(helpStatus({ help_open: '06:00', help_close: '22:00' }, at('2026-12-08T10:00:00Z'))).toMatchObject({ isOpen: true, hours: 'Every day, 06:00–22:00' });
  });
  it('is closed at night and says when it opens', () => {
    expect(helpStatus({ help_open: '06:00', help_close: '22:00' }, at('2026-12-08T21:30:00Z'))).toMatchObject({ isOpen: false, next: 'tomorrow at 06:00' }); // 23:30 SAST
    expect(helpStatus({ help_open: '06:00', help_close: '22:00' }, at('2026-12-08T02:00:00Z'))).toMatchObject({ isOpen: false, next: 'today at 06:00' }); // 04:00 SAST
  });
  it('respects the days', () => {
    expect(helpStatus({ help_open: '08:00', help_close: '17:00', help_days: [1, 2, 3, 4, 5] }, at('2026-12-12T10:00:00Z'))).toMatchObject({ isOpen: false, next: 'Mon at 08:00' }); // Saturday
  });
  it('can be 24 hours', () => {
    expect(helpStatus({ help_open: '00:00', help_close: '23:59' }, at('2026-12-08T01:00:00Z'))).toMatchObject({ isOpen: true, hours: 'Every day, 24 hours' });
  });
});
