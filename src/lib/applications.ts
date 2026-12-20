/** Driver application stages and the WhatsApp messages sent to applicants at each one. */
import type { DriverApplication } from './database.types';

export type AppStatus = DriverApplication['status'];
export const APP_STATUS: Record<AppStatus, { label: string; tone: string; hint: string }> = {
  new: { label: 'New', tone: 'blue', hint: 'Just applied, nothing sent yet' },
  reviewing: { label: 'Reviewing', tone: 'blue', hint: 'We have it and are looking at it' },
  documents: { label: 'Documents needed', tone: 'amber', hint: 'Something is missing or unclear' },
  interview: { label: 'Interview', tone: 'amber', hint: 'Invited to meet us' },
  approved: { label: 'Successful', tone: 'green', hint: 'Accepted: next, create their driver login' },
  rejected: { label: 'Not successful', tone: 'red', hint: 'Declined' },
};
export const APP_ORDER: AppStatus[] = ['new', 'reviewing', 'documents', 'interview', 'approved', 'rejected'];

export const DOC_OPTIONS = [
  'Copy of your ID', "Driver's licence (both sides)", 'PrDP (professional driving permit)', 'Police clearance certificate',
  'Proof of address (not older than 3 months)', 'CV', 'A clear photo of yourself', 'Vehicle registration papers', 'Roadworthy certificate',
  'Car insurance', 'Operating licence',
];

export interface AppMessageInput {
  name: string;
  status: AppStatus;
  interviewAt?: string | null;
  place?: string | null;
  docs?: string[] | null;
  reason?: string | null;
  hasPrdp?: boolean;
}

const first = (n: string) => (n.trim().split(/\s+/)[0] || 'there');
const fmtWhen = (iso: string) => {
  const d = new Date(iso);
  return {
    day: d.toLocaleDateString('en-ZA', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'Africa/Johannesburg' }),
    time: d.toLocaleTimeString('en-ZA', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'Africa/Johannesburg' }),
  };
};

/** The WhatsApp message for this stage, ready to edit before sending. */
export function applicationMessage(x: AppMessageInput): string {
  const hi = `Hi ${first(x.name)},`;
  const sign = '\n\nUmdriveni Driver Team\nWhatsApp 064 530 9892 · umdriveni.app';
  switch (x.status) {
    case 'reviewing':
      return `${hi} thank you for applying to drive with Umdriveni.\n\nWe've received your application and we're reviewing it now. We'll let you know the next step within 5 working days. You don't need to do anything for now.${sign}`;
    case 'documents': {
      const list = (x.docs ?? []).map((d) => `• ${d}`).join('\n');
      return `${hi} thank you for your application to drive with Umdriveni.\n\nTo carry on, we still need:\n${list}\n\nPlease send clear photos of them here on WhatsApp (all four corners showing). We'll continue as soon as we have them.${sign}`;
    }
    case 'interview': {
      const w = x.interviewAt ? fmtWhen(x.interviewAt) : null;
      const bring = ['your ID', "your driver's licence", ...(x.hasPrdp ? ['your PrDP'] : [])];
      return `${hi} good news! We'd like to meet you for an interview to drive with Umdriveni.\n\n📅 ${w ? `${w.day} at ${w.time}` : 'Date and time to be confirmed'}\n📍 ${x.place?.trim() || 'Place to be confirmed'}\n\nPlease bring ${bring.slice(0, -1).join(', ')}${bring.length > 1 ? ' and ' : ''}${bring[bring.length - 1]} (originals). It takes about 30 minutes.\n\nPlease reply YES to confirm, or let us know if you need another time.${sign}`;
    }
    case 'approved':
      return `${hi} congratulations! 🎉 Your application to drive with Umdriveni was successful.\n\nNext steps:\n1. We'll send you your driver login.\n2. Open umdriveni.app/driver on your phone, sign in and read and sign the driver agreement.\n3. Add your car details and your bank details, and switch on trip alerts.\n\nWelcome to the team. We'll be in touch shortly.${sign}`;
    case 'rejected':
      return `${hi} thank you for your interest in driving with Umdriveni and for the time you took to apply.\n\nUnfortunately your application was not successful this time${x.reason?.trim() ? `: ${x.reason.trim()}` : ''}.\n\nYou're welcome to apply again in future if your circumstances change. We wish you all the best.${sign}`;
    default:
      return `${hi} thank you for applying to drive with Umdriveni. We'll be in touch soon.${sign}`;
  }
}
