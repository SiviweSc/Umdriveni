'use client';
import { GoConsole } from '@/components/go/GoConsole';
import { ToastProvider } from '@/components/Toast';

/** Dispatch console for the office (super admin, operations managers). Link only: not linked from the app. */
export default function GoPage() {
  return <ToastProvider><GoConsole /></ToastProvider>;
}
