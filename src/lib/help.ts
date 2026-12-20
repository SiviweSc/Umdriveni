// The help line: the WhatsApp Business number takes messages 24/7; settings.help_* are the hours someone answers.
export const HELP_WA = '0645309892';
export const HELP_WA_SHOW = '064 530 9892';
const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

export interface HelpHours { help_open?: string | null; help_close?: string | null; help_days?: number[] | null; help_note?: string | null }

/** Is someone answering now? `now` is for tests; it defaults to the current South African time. */
export function helpStatus(s: HelpHours | null | undefined, now = new Date()): { isOpen: boolean; hours: string; next: string } {
  const open = String(s?.help_open || '06:00').slice(0, 5), close = String(s?.help_close || '22:00').slice(0, 5);
  const days = (s?.help_days?.length ? s.help_days : [1, 2, 3, 4, 5, 6, 7]).map(Number);
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: 'Africa/Johannesburg', weekday: 'short', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
    .formatToParts(now).map((p) => [p.type, p.value]));
  const dow = DAYS.indexOf(parts.weekday!) + 1, t = `${parts.hour}:${parts.minute}`;
  const allDay = open === '00:00' && (close === '23:59' || close === '00:00');
  const isOpen = days.includes(dow) && (allDay || (t >= open && t < close));
  const dayText = days.length === 7 ? 'Every day' : days.map((d) => DAYS[d - 1]).join(', ');
  const hours = allDay ? `${dayText}, 24 hours` : `${dayText}, ${open}–${close}`;
  let next = '';
  if (!isOpen) {
    for (let i = 0; i < 8; i++) {
      const d = ((dow - 1 + i) % 7) + 1;
      if (days.includes(d) && (i > 0 || t < open)) { next = i === 0 ? `today at ${open}` : i === 1 ? `tomorrow at ${open}` : `${DAYS[d - 1]} at ${open}`; break; }
    }
  }
  return { isOpen, hours, next };
}
