/**
 * The Umdriveni Driver Service Agreement, with the Suspension & Removal Policy as Schedule A.
 * Drivers sign it in the driver app (name, signature, RICA cellphone number, operating licence).
 *
 * Changing the wording? Bump CONTRACT_VERSION. The first driver who signs the new version moves
 * settings.contract_version forward (sign_agreement), and every driver is asked to sign again.
 *
 * Written against the National Land Transport Act 5 of 2009 (as amended by Act 23 of 2023) and the
 * Second National Land Transport Regulations, 2025 (GN 3487, GG 53335, 12 Sept 2025). Have it checked by a lawyer.
 */
export const CONTRACT_VERSION = '2026-12-08';
export const CONTRACT_TITLE = 'Umdriveni Driver Service Agreement';
export const POLICY_TITLE = 'Schedule A: Suspension & Removal Policy';
export const HELP_WHATSAPP = '064 530 9892';

export interface Clause { title: string; points: string[] }

export const CONTRACT_INTRO =
  'This e-hailing service agreement is between Umdriveni, the e-hailing platform of Umvemnyama Group (Sterkspruit, Eastern Cape) ("Umdriveni"), ' +
  'and you, the operator and driver who signs below ("you"). It is the written agreement the e-hailing regulations require between a platform ' +
  'and an operator. Please read it to the end. When you sign, you agree to follow it, and Schedule A, every time you are online or on a trip.';

export const CONTRACT: Clause[] = [
  { title: 'Who we are and how we work together', points: [
    'You are an independent operator, not an employee of Umdriveni. You choose when you go online.',
    'Umdriveni connects you with riders through the app and keeps a commission on each completed trip (currently 25% of the fare; we tell you in the app before it changes).',
    'This agreement is governed by South African law, including the National Land Transport Act 5 of 2009 (as amended by Act 23 of 2023) and the Second National Land Transport Regulations, 2025.',
  ] },
  { title: 'Your e-hailing operating licence (licence conditions)', points: [
    'This agreement only takes effect while you hold a valid e-hailing operating licence, issued by the provincial regulatory entity, that covers the vehicle you drive and the area you work in (Sterkspruit or Aliwal North).',
    'You must keep to every condition on your operating licence: the vehicle, the area, the type of service and its expiry date. Never pick up riders outside the area your licence allows.',
    'Give Umdriveni your operating licence number and expiry date, and a copy when we ask. Renew it before it expires.',
    'Tell the Umdriveni office within 24 hours if your operating licence is suspended, cancelled, changed or expires. Umdriveni must switch off any driver who does not have a valid operating licence. The law does not allow us to let you drive without one.',
    'Only you may drive on your Umdriveni account. If another driver will drive your vehicle, they must be registered with Umdriveni and sign their own agreement first.',
  ] },
  { title: 'Your driver\'s licence, PrDP and record', points: [
    'You must always hold a valid driver\'s licence and a valid Professional Driving Permit (PrDP).',
    'You confirm that there is no pending criminal investigation against you, and you will tell us within 24 hours if you are charged with a crime.',
    'Keep the photo on your profile up to date, so riders can see it is you.',
  ] },
  { title: 'RICA and your phone', points: [
    'The cellphone and SIM card you use for Umdriveni must be RICA-registered in your own name, under the Regulation of Interception of Communications and Provision of Communication-Related Information Act 70 of 2002, and must comply with the Electronic Communications Act.',
    'Never use a SIM card bought informally or on the street, or one registered to someone else. Umdriveni may ask you to prove the RICA registration.',
    'The phone must belong to you, the registered driver. Never let anyone else sign in to your account.',
    'If you change your cellphone number, tell the office within 24 hours and confirm the new RICA-registered number in the app.',
  ] },
  { title: 'Your vehicle', points: [
    'Only drive the vehicle registered with Umdriveni. It must be licensed (valid disc), roadworthy and insured, with a working seatbelt for every passenger.',
    'Keep the car clean inside and out before every shift: no rubbish, no dirty seats, and a fresh smell. No smoking or vaping in the car.',
    'Display the e-hailing sign and the Umdriveni contact number (064 530 9892) on both front doors, and fit a working panic button, as the regulations require.',
    'Umdriveni may check your vehicle at any time.',
  ] },
  { title: 'Safety: zero tolerance', points: [
    'Never drink alcohol or use drugs before or while you are online or driving a rider — not even a little. No open alcohol in the car while you are online.',
    'No friends, family or anyone else may ride with you while you are online or fetching or driving a rider. Never take more people than the booking and your seats allow.',
    'Obey all road rules and speed limits. Don\'t hold your phone while the car is moving. Don\'t drive when you are tired or unwell.',
    'You may refuse a rider if you honestly believe they intend to rob or harm you. Report it to the office straight away.',
  ] },
  { title: 'Respect every rider', points: [
    'Be polite and helpful. Greet the rider and confirm their name.',
    'No harassment, no sexual comments or touching, no threats and no discrimination of any kind.',
    'Keep riders\' information private. Don\'t save their numbers or contact them outside the app after the trip. Lost property goes through the Umdriveni office.',
  ] },
  { title: 'Fares and money', points: [
    'Only charge the price shown in the app. Never ask a rider for extra money.',
    'For cash trips, collect the amount the app shows before you start the trip. Discounts (invite rewards and promo codes) are paid by Umdriveni: you still earn on the full fare.',
    'Settle with Umdriveni as your statement shows: the cash you kept minus your earnings.',
    'Don\'t offer Umdriveni riders private trips outside the app.',
  ] },
  { title: 'Messages, the help line and emergencies', points: [
    'Use the in-app messages to talk to your rider about the trip. Messages are kept for safety and to sort out complaints, and the Umdriveni office can read them.',
    `The Umdriveni help line is WhatsApp ${HELP_WHATSAPP}. It takes messages 24 hours a day, and someone answers during the office hours shown in the app.`,
    'In an emergency call 10111 (police) or 10177 (ambulance) first, then tell the office.',
  ] },
  { title: 'Ratings and complaints', points: [
    'Riders rate you after every trip. The Umdriveni office reads every rating and comment and may contact you about them.',
    'Problems are handled under Schedule A: you are told what is wrong and given time to fix it.',
  ] },
  { title: 'Ending this agreement and reporting to the regulators', points: [
    'You may stop driving with Umdriveni at any time by telling the office. Umdriveni may end this agreement as set out in Schedule A.',
    'When this agreement ends for any reason, Umdriveni reports it within 24 hours to the regulatory entity that issued your operating licence, with a copy to the National Public Transport Regulator (NPTR). Umdriveni also reports suspensions and reinstatements the same way.',
    'You must also tell the regulatory entity that issued your operating licence within 24 hours, and hand in or update your operating licence as the law requires.',
  ] },
  { title: 'Your information', points: [
    'Umdriveni keeps your ID, licences, RICA cellphone number, vehicle details, trips, messages and your location while you are online, to run the service and keep riders safe, under the Protection of Personal Information Act and the Umdriveni privacy notice.',
    'Umdriveni shares your details with the regulators, the police or other authorities when the law requires it.',
  ] },
  { title: 'General', points: [
    'If we change this agreement, the app shows you the new version and asks you to sign again before you go online.',
    'Signing in the app is an electronic signature, which is valid under the Electronic Communications and Transactions Act 25 of 2002.',
  ] },
];

export const POLICY_INTRO =
  'This policy explains what happens when something is wrong. You will always be told what the problem is and why, ' +
  'you can explain your side in the app, and in most cases you get 14 days to fix it before your account is closed.';

export const POLICY: Clause[] = [
  { title: 'A1. You get a written notice', points: [
    'If we find a problem, we send you a notice in the driver app (and a phone notification). It says what is wrong, why, what you need to do, and the date you must fix it by: 14 days from the notice.',
    'You can reply to the notice in the app to explain your side or show us it is fixed. You can also WhatsApp the office on ' + HELP_WHATSAPP + '.',
  ] },
  { title: 'A2. Three kinds of notice', points: [
    'Fix-it notice — you may keep driving while you fix it. For example: a dirty car, low ratings, late arrivals, or a rider complaint about service.',
    'Suspension notice — you may not drive until it is fixed, because the law does not allow it. For example: no valid operating licence, driver\'s licence or PrDP, a car that is not roadworthy, licensed or insured, or a phone that is not RICA-registered in your name.',
    'Serious safety suspension — you are suspended straight away while we investigate. For example: alcohol or drugs, violence or threats, sexual misconduct, dangerous driving, fraud, or carrying unregistered passengers. You are still told the reasons and can respond.',
  ] },
  { title: 'A3. The 14 days to fix it', points: [
    'Fix the problem within 14 days and send proof (for example a photo of your renewed licence) through the app reply or on WhatsApp.',
    'We check it within 2 working days. When it is fixed we close the notice and, if you were suspended, you can go online again.',
    'You get a reminder in the app every day until the notice is closed.',
  ] },
  { title: 'A4. Removal', points: [
    'If the problem is not fixed after 14 days, your driver account may be closed. You get the decision and the reasons in writing.',
    'For a serious safety matter, your account may be closed before the 14 days are up if our investigation confirms it. You will have had the chance to give your side first.',
  ] },
  { title: 'A5. We tell the regulators', points: [
    'Every suspension, reinstatement and removal is reported within 24 hours to the regulatory entity that issued your operating licence, with a copy to the National Public Transport Regulator (NPTR). The law gives 48 hours; Umdriveni does it within 24.',
    'The report includes your name, operating licence number, vehicle, the reason and the date.',
  ] },
  { title: 'A6. Asking for a review', points: [
    'If your account is closed and you believe it was wrong, ask for a review within 7 days by WhatsApp to ' + HELP_WHATSAPP + '. The owner of Umdriveni reviews it and replies within 7 days.',
  ] },
  { title: 'A7. Records', points: [
    'We keep every notice, your replies, the decision and the regulator reports for at least 3 years.',
  ] },
];

/** The whole agreement and policy as plain text (for copying or a WhatsApp message). */
export function contractText(): string {
  const block = (cs: Clause[], num = true) => cs.flatMap((c, i) => [`${num ? `${i + 1}. ` : ''}${c.title}`, ...c.points.map((p) => `   • ${p}`), '']);
  return [CONTRACT_TITLE + ` (version ${CONTRACT_VERSION})`, '', CONTRACT_INTRO, '', ...block(CONTRACT), POLICY_TITLE, '', POLICY_INTRO, '', ...block(POLICY, false)].join('\n');
}
