/**
 * The Umdriveni driver agreement. Drivers sign it in the driver app before they can go online.
 * Changing the wording? Bump CONTRACT_VERSION here AND settings.contract_version in the database
 * (update settings set contract_version = '…'), and every driver is asked to sign the new version.
 */
export const CONTRACT_VERSION = '2026-12-06';
export const CONTRACT_TITLE = 'Umdriveni Driver Agreement';

export interface Clause { title: string; points: string[] }

export const CONTRACT_INTRO =
  'This agreement is between Umdriveni, a service of Umvemnyama Group (Sterkspruit, Eastern Cape), and you, the driver who signs below. ' +
  'Please read it carefully. When you sign, you promise to follow it every time you are online or on a trip.';

export const CONTRACT: Clause[] = [
  { title: 'How we work together', points: [
    'You are an independent driver, not an employee of Umdriveni. You choose when you go online.',
    'Umdriveni connects you with riders through the app and keeps a commission on each completed trip (currently 25% of the fare; we tell you in the app before it changes).',
  ] },
  { title: 'Your licence and documents', points: [
    'You must always have a valid driver\'s licence and, where the law requires it, a valid Professional Driving Permit (PrDP).',
    'Your car must be licensed (valid disc), roadworthy and insured.',
    'Tell the Umdriveni office within 24 hours if your licence or PrDP is suspended or expires, if you are in an accident, or if you are charged with a crime.',
  ] },
  { title: 'Your car must always be clean and safe', points: [
    'Keep the car clean inside and out before every shift: no rubbish, no dirty seats, and a fresh smell.',
    'Every passenger must have a working seatbelt. Tyres, brakes, lights, indicators and wipers must work properly.',
    'Only drive the car registered with Umdriveni. Umdriveni may check your car at any time.',
    'No smoking or vaping in the car.',
  ] },
  { title: 'Zero tolerance: no alcohol or drugs', points: [
    'Never drink alcohol or use drugs before or while you are online or driving a rider — not even a little. The legal limit is not good enough for Umdriveni.',
    'No open alcohol in the car while you are online.',
    'Breaking this rule means immediate suspension and may end this agreement.',
  ] },
  { title: 'Only your riders in the car', points: [
    'No friends, family or anyone else may ride with you while you are online or fetching or driving a rider.',
    'Never take more people than the booking and your car\'s seats allow.',
    'Don\'t run your own errands or stop along the way unless the rider asks you to.',
  ] },
  { title: 'Drive safely', points: [
    'Obey all road rules and speed limits. No racing or reckless driving.',
    'Don\'t hold your phone while the car is moving. Use it in a holder, for navigation only.',
    'Don\'t drive when you are tired or unwell.',
  ] },
  { title: 'Respect every rider', points: [
    'Be polite and helpful. Greet the rider, confirm their name, and help with bags.',
    'No harassment, no sexual comments or touching, no threats and no discrimination of any kind.',
    'Keep riders\' information private. Don\'t save their numbers or contact them after the trip. Lost property goes through the Umdriveni office.',
  ] },
  { title: 'Fares and money', points: [
    'Only charge the price shown in the app. Never ask a rider for extra money.',
    'For cash trips, collect the amount the app shows before you start the trip. Discounts (invite rewards and promo codes) are paid by Umdriveni: you still earn on the full fare.',
    'Settle with the Umdriveni office as the app shows: the cash you collected minus your earnings.',
    'Don\'t offer Umdriveni riders private trips outside the app.',
  ] },
  { title: 'Accepting and cancelling rides', points: [
    'Only accept a ride you will really do, and go straight to the pickup.',
    'Wait for the rider at the pickup and call them if you can\'t find them. Only cancel for a real reason, and give it in the app.',
  ] },
  { title: 'Ratings and complaints', points: [
    'Riders rate you after every trip. The Umdriveni office reads every rating and comment and may contact you about them.',
    'Low ratings or serious complaints can lead to coaching, suspension or removal from Umdriveni.',
  ] },
  { title: 'Accidents and emergencies', points: [
    'If there is an accident, stop, make sure everyone is safe, call 10111 (police) or 10177 (ambulance) if needed, and tell the Umdriveni office straight away.',
    'You are responsible for your car, its insurance, and any traffic fines you get.',
  ] },
  { title: 'Suspension and ending this agreement', points: [
    'Umdriveni may suspend you straight away if you break the rules on alcohol and drugs, passengers, safety or respect, or if a rider\'s safety is at risk.',
    'You may stop driving with Umdriveni at any time by telling the office. Umdriveni may end this agreement by telling you in the app or on WhatsApp.',
  ] },
  { title: 'Your information', points: [
    'Umdriveni keeps your ID, licence, car details, trips and your location while you are online, to run the service and keep riders safe, as set out in the Umdriveni privacy notice.',
  ] },
  { title: 'General', points: [
    'South African law applies to this agreement.',
    'If we change this agreement, the app shows you the new version and asks you to sign again before you go online.',
    'Signing in the app is an electronic signature, which is valid under the Electronic Communications and Transactions Act 25 of 2002.',
  ] },
];

/** The whole agreement as plain text (for copying or a WhatsApp message). */
export function contractText(): string {
  return [CONTRACT_TITLE + ` (version ${CONTRACT_VERSION})`, '', CONTRACT_INTRO, '',
    ...CONTRACT.flatMap((c, i) => [`${i + 1}. ${c.title}`, ...c.points.map((p) => `   • ${p}`), ''])].join('\n');
}
