import { describe, expect, it } from 'vitest';
import { applicationMessage } from './applications';

describe('application WhatsApp messages', () => {
  it('lists the documents needed', () => {
    const m = applicationMessage({ name: 'Sipho Dlamini', status: 'documents', docs: ['Copy of your ID', 'PrDP (professional driving permit)'] });
    expect(m).toContain('Hi Sipho,');
    expect(m).toContain('• Copy of your ID\n• PrDP');
  });
  it('gives the interview day, time and place in SA time', () => {
    const m = applicationMessage({ name: 'Ayanda', status: 'interview', interviewAt: '2026-12-14T08:00:00Z', place: 'Umdriveni office, Main Rd', hasPrdp: true });
    expect(m).toContain('Monday, 14 December at 10:00');
    expect(m).toContain('Umdriveni office, Main Rd');
    expect(m).toContain("your ID, your driver's licence and your PrDP");
  });
  it('adds the reason when an application is not successful', () => {
    expect(applicationMessage({ name: 'Lwazi', status: 'rejected', reason: 'we need drivers with 3+ years of experience' })).toContain('not successful this time: we need drivers');
    expect(applicationMessage({ name: 'Lwazi', status: 'rejected' })).toContain('not successful this time.');
  });
});
