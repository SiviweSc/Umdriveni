// Types for the Umdriveni Supabase database (project rmvyjmpkkubjynefvutz).
// Generated from the live schema, trimmed to the tables the Next.js screens use so far.
// Regenerate with: npx supabase gen types typescript --project-id rmvyjmpkkubjynefvutz

export type Role = 'rider' | 'driver' | 'admin' | 'partner';
export type RideStatus = 'requested' | 'accepted' | 'arrived' | 'in_progress' | 'completed' | 'cancelled';

export interface Profile {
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

export interface Settings {
  id: number;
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
}

export interface Ride {
  id: string;
  rider_id: string | null;
  driver_id: string | null;
  vehicle_id: string | null;
  region: string | null;
  status: RideStatus;
  payment_method: 'cash' | 'card';
  pickup_address: string;
  dropoff_address: string;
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
  cancelled_by: string | null;
  cancel_reason: string | null;
  requested_at: string;
  completed_at: string | null;
}

export interface DriverStatus {
  driver_id: string;
  online: boolean;
  lat: number | null;
  lng: number | null;
  updated_at: string;
}
