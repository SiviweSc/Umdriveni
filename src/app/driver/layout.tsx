import type { Metadata, Viewport } from 'next';
import type { ReactNode } from 'react';

export const metadata: Metadata = {
  title: 'Driver',
  manifest: '/manifest.json',
  appleWebApp: { capable: true, title: 'Umdriveni', statusBarStyle: 'default' },
};
export const viewport: Viewport = { width: 'device-width', initialScale: 1, maximumScale: 1, viewportFit: 'cover', themeColor: '#F7F5EF' };

export default function DriverLayout({ children }: { children: ReactNode }) {
  return children;
}
