'use client';
import { DriverApp } from '@/components/driver/DriverApp';
import { ToastProvider } from '@/components/Toast';

export default function DriverPage() {
  return <ToastProvider><DriverApp /></ToastProvider>;
}
