'use client';
import type { ReactNode } from 'react';
import { AdminProvider } from '@/lib/admin-context';
import { AdminShell } from '@/components/AdminShell';
import { ToastProvider } from '@/components/Toast';

export default function AdminLayout({ children }: { children: ReactNode }) {
  return (
    <ToastProvider>
      <AdminProvider>
        <AdminShell>{children}</AdminShell>
      </AdminProvider>
    </ToastProvider>
  );
}
