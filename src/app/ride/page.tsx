'use client';
import { RiderApp } from '@/components/rider/RiderApp';
import { ToastProvider } from '@/components/Toast';

export default function RidePage() {
  return <ToastProvider><RiderApp /></ToastProvider>;
}
