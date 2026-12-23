// Types for the Umdriveni Supabase database (project rmvyjmpkkubjynefvutz).
// Generated from the live schema, trimmed to the tables the Next.js screens use so far.
// Regenerate with: npx supabase gen types typescript --project-id rmvyjmpkkubjynefvutz

export type Role = 'rider' | 'driver' | 'admin' | 'partner' | 'ops';
export type RideStatus = 'scheduled' | 'requested' | 'accepted' | 'arrived' | 'in_progress' | 'completed' | 'cancelled';

export interface Profile {
  gender?: 'female' | 'male' | 'other' | null;
  women_comfort?: boolean;
  trusted_contacts?: { name: string; phone: string }[];
  id: string;
  email: string;
  full_name: string;
  phone: string;
  role: Role;
  region: string | null;
  is_active: boolean;
  must_change_password: boolean;
  onboarded: boolean;
  avatar_url: string | null;
  created_at: string;
  /** QA test account: only meets other test accounts, never counts in earnings */
  is_test: boolean;
  ref_code: string | null;
  referred_by: string | null;
  contract_version: string | null;
  contract_signed_at: string | null;
  operating_licence_no?: string | null;
  operating_licence_expiry?: string | null;
  rica_phone?: string | null;
  rica_confirmed_at?: string | null;
  /** suspended from driving while a notice is open (see driver_cases) */
  suspended?: boolean;
  removed_at?: string | null;
  /** the number confirmed by SMS code, as 27XXXXXXXXX; verified only while it matches `phone` */
  phone_verified?: string | null;
  phone_verified_at?: string | null;
  /** private safety selfie (bucket rider-faces): seen only by the rider's driver and the office */
  face_path?: string | null;
  face_at?: string | null;
  face_live?: boolean | null;
  /** optional ID or passport photo (bucket rider-ids): only the office sees it */
  id_doc_path?: string | null;
  id_doc_type?: 'id' | 'passport' | null;
  id_status?: 'pending' | 'verified' | 'rejected' | null;
  id_submitted_at?: string | null;
  id_reviewed_at?: string | null;
  id_note?: string | null;
}

export interface Region {
  id: string;
  name: string;
  center_lat: number;
  center_lng: number;
  radius_km: number;
  partner_name: string | null;
  partner_share_pct: number;
  active: boolean;
  sort: number;
}

export interface RideStop { lat: number; lng: number; address: string; added?: 'booking' | 'trip'; at?: string }

export interface Settings {
  /** added to the fare for each stop (on top of the extra km) */
  stop_fee?: number;
  id: number;
  /** riders and drivers must confirm their cellphone number by SMS code */
  phone_verify?: boolean;
  night_rule?: boolean; night_start?: number; night_end?: number; night_min_day_trips?: number;
  night_fare_pct?: number; night_fare_start?: number; night_fare_end?: number;
  van_fare_pct?: number; van_from_pax?: number;
  chain_km?: number;
  /** riders must take a live safety selfie before booking */
  face_required?: boolean;
  wait_free_min?: number; wait_per_min?: number; wait_max?: number;
  pickup_pin?: boolean;
  womens_comfort?: boolean;
  block_overdue_days?: number;
  min_daily_trips?: number; min_trips_days?: number[]; offline_after_missed?: number; offline_after_idle_min?: number;
  weekly_pay_min?: number;
  currency: string;
  base_fare: number;
  per_km: number;
  per_min: number;
  min_fare: number;
  booking_fee: number;
  commission_pct: number;
  center_lat: number;
  center_lng: number;
  radius_km: number;
  max_change_credit: number;
  driver_daily_change_limit: number;
  /** % off one trip for each friend who signs up with a rider's invite code */
  referral_pct: number;
  contract_version: string;
  /** drivers must have signed the current contract to go online */
  contract_required: boolean;
  help_open?: string;
  help_close?: string;
  help_days?: number[];
  dispatch_mode?: 'auto' | 'manual';
  offer_seconds?: number;
  dispatch_max_tries?: number;
  whatsapp_offers?: boolean;
  sms_offers?: boolean;
  help_note?: string | null;
}

export interface Ride {
  women_only?: boolean;
  /** cash tip for the driver, outside the fare */
  tip_amount?: number | null;
  tip_at?: string | null;
  id: string;
  rider_id: string | null;
  driver_id: string | null;
  vehicle_id: string | null;
  region: string | null;
  status: RideStatus;
  scheduled_for?: string | null;
  kind?: 'ride' | 'delivery';
  order_id?: string | null;
  payment_method: 'cash' | 'card';
  pickup_address: string;
  dropoff_address: string;
  /** up to 2 stops between pickup and destination, in order */
  stops?: RideStop[] | null;
  /** cash still to collect at the drop-off for a stop added after the trip started */
  stop_cash_due?: number | null;
  est_distance_km: number;
  est_fare: number;
  final_fare: number | null;
  platform_fee: number | null;
  partner_share: number;
  driver_earnings: number | null;
  cash_received: number | null;
  change_credit: number;
  wallet_applied: number;
  paid_amount: number | null;
  rider_rating: number | null;
  /** the driver's rating of the rider */
  driver_rating: number | null;
  rider_flag: string | null;
  /** the rider's comment about the driver */
  rider_comment: string | null;
  /** the driver's comment about the rider */
  driver_comment: string | null;
  feedback_status: 'open' | 'resolved' | null;
  feedback_note: string | null;
  feedback_resolved_at: string | null;
  /** paid by Umdriveni out of its share; the rider pays est_fare − discount_amount − wallet_applied */
  discount_amount: number;
  discount_pct: number | null;
  discount_kind: 'referral' | 'promo' | null;
  discount_code: string | null;
  is_test: boolean;
  cancelled_by: string | null;
  cancel_reason: string | null;
  requested_at: string;
  completed_at: string | null;
  pickup_lat: number;
  pickup_lng: number;
  dropoff_lat: number;
  dropoff_lng: number;
  est_duration_min?: number | null;
  approach_km?: number | null; approach_min?: number | null; van_pct?: number | null; night_pct?: number | null;
  passengers?: number | null;
  for_name?: string | null;
  for_phone?: string | null;
  share_token?: string | null;
  pay_status?: string | null;
  paid_at?: string | null;
  cancelled_at?: string | null;
  accepted_at?: string | null;
  arrived_at?: string | null;
  started_at?: string | null;
  /** waiting fee charged when the trip started (free minutes, then a rate per minute) */
  wait_fee?: number | null;
  wait_on_account?: boolean;
  /** a next trip lined up for a driver who is still driving this ride: they come straight after it */
  queued_after?: string | null;
  dues_collected?: number;
  /** 'auto' = being offered to one driver at a time; 'open' = any driver can accept */
  dispatch_status?: 'auto' | 'open' | null;
  offer_driver_id?: string | null;
  offer_expires_at?: string | null;
}

export interface DriverStatus {
  driver_id: string;
  online: boolean;
  lat: number | null;
  lng: number | null;
  updated_at: string;
  is_test: boolean;
}

export interface DriverProfile extends Profile {
  license_path: string | null;
  license_expiry: string | null;
}

export interface Vehicle {
  id: string;
  driver_id: string | null;
  make: string;
  model: string;
  color: string;
  plate: string;
  size: 'small' | 'medium' | 'van';
  seats: number;
  is_active: boolean;
  photo_url: string | null;
  created_at: string;
}

export interface Place {
  id: string;
  name: string;
  category: string;
  aliases: string;
  lat: number;
  lng: number;
  popular: boolean;
  active: boolean;
  created_at: string;
  added_by?: string | null; added_by_name?: string | null;
}

export interface Promo {
  id: string;
  title: string;
  subtitle: string | null;
  image_url: string;
  venue_name: string | null;
  lat: number | null;
  lng: number | null;
  starts_at: string;
  ends_at: string | null;
  popup: boolean;
  audience: 'all' | 'rider' | 'driver';
  cta_label: string | null;
  cta_url: string | null;
  active: boolean;
  sort: number;
  created_at: string;
}

export interface PromoStats { promo_id: string; seen: number; rides: number; links: number; closed: number }

export interface WalletTx {
  id: string;
  user_id: string;
  driver_id: string | null;
  ride_id: string | null;
  amount: number;
  kind: string;
  status: 'pending' | 'confirmed' | 'disputed' | 'void';
  note: string | null;
  created_at: string;
  resolved_at: string | null;
}

export interface DriverApplication {
  id: string;
  created_at: string;
  status: 'new' | 'reviewing' | 'interview' | 'documents' | 'approved' | 'rejected';
  full_name: string;
  id_number: string | null;
  date_of_birth: string | null;
  phone: string;
  email: string;
  address: string | null;
  area: string | null;
  licence_code: string | null;
  licence_expiry: string | null;
  has_prdp: boolean | null;
  prdp_expiry: string | null;
  years_driving: number | null;
  has_car: boolean | null;
  car_details: string | null;
  availability: string | null;
  languages: string | null;
  experience: string | null;
  criminal_record: boolean | null;
  criminal_details: string | null;
  emergency_name: string | null;
  emergency_phone: string | null;
  reference_name: string | null;
  reference_phone: string | null;
  admin_notes: string | null;
  interview_at: string | null;
  interview_place: string | null;
  docs_needed: string[] | null;
  reject_reason: string | null;
  updates: { status: string; at: string; by: string | null; message: string | null }[];
  last_update_at: string | null;
  files: Record<string, string>;
}

export interface PartnerInvite { email: string; region: string; company_name: string; code: string; created_at: string; used_at: string | null; used_by: string | null }

export interface RideFull extends Ride {
  pickup_lat: number;
  pickup_lng: number;
  dropoff_lat: number;
  dropoff_lng: number;
  passengers: number;
  for_name: string | null;
  for_phone: string | null;
  cancelled_at: string | null;
}

export interface PromoCode {
  code: string;
  influencer: string;
  contact: string | null;
  percent: number;
  uses_per_rider: number;
  max_uses: number | null;
  active: boolean;
  starts_at: string;
  ends_at: string | null;
  notes: string | null;
  created_at: string;
}
export interface PromoCodeStats { code: string; trips: number; booked: number; discount: number; fares: number; riders: number }

export interface Referral {
  id: string;
  referrer_id: string;
  friend_id: string;
  status: 'available' | 'used' | 'void';
  void_reason: string | null;
  ride_id: string | null;
  used_at: string | null;
  created_at: string;
}

export interface DriverContract {
  id: string;
  driver_id: string;
  version: string;
  signed_name: string;
  id_number: string | null;
  signature: string;
  signed_at: string;
}

export type InboxMessage = { id: string; title: string; body: string; image_url: string | null; link_url: string | null; link_label: string | null; created_at: string; read: boolean };
