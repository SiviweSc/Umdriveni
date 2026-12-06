'use client';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';

// Public by design: security comes from the database rules (RLS), not from hiding these.
export const SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL ?? 'https://rmvyjmpkkubjynefvutz.supabase.co';
export const SUPABASE_KEY = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? 'sb_publishable_5ojhJfv3gFAnV1REeLP6jg_Ly89d0Vf';

let client: SupabaseClient | null = null;

/** One browser client. It uses the same storage key as the classic app, so a sign-in is shared between them. */
export function supabase(): SupabaseClient {
  client ??= createClient(SUPABASE_URL, SUPABASE_KEY, { auth: { persistSession: true, autoRefreshToken: true } });
  return client;
}

/** Turn a Supabase or thrown error into a sentence for a toast. */
export function errorText(e: unknown): string {
  if (!e) return 'Something went wrong';
  if (typeof e === 'string') return e;
  if (typeof e === 'object' && 'message' in e && typeof (e as { message: unknown }).message === 'string') return (e as { message: string }).message;
  return 'Something went wrong';
}
