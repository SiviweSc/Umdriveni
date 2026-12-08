'use client';
import { useEffect } from 'react';
import { supabase } from '@/lib/supabase';
import { Auth } from '@/components/home/Account';
import { ToastProvider } from '@/components/Toast';

/** Area partner companies create their profile here with the office's invite code, then go to /admin. */
export default function PartnerPage() {
  useEffect(() => {
    const sb = supabase();
    sb.auth.getSession().then(({ data }) => { if (data.session) location.replace('/admin'); });
    const { data } = sb.auth.onAuthStateChange((e) => { if (e === 'SIGNED_IN') location.replace('/admin'); });
    return () => data.subscription.unsubscribe();
  }, []);
  return <ToastProvider><Auth who="partner" /></ToastProvider>;
}
