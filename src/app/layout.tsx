import type { Metadata, Viewport } from 'next';
import type { ReactNode } from 'react';
import './styles-1.css';
import './styles-2.css';

export const metadata: Metadata = {
  title: { default: 'Umdriveni', template: '%s · Umdriveni' },
  description: 'Umdriveni — rides around Sterkspruit and Aliwal North.',
  robots: { index: false, follow: false }, // app screens are private; / and /apply say index themselves
  icons: { icon: '/favicon.svg' },
};

export const viewport: Viewport = { width: 'device-width', initialScale: 1, themeColor: '#F7F5EF' };

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en-ZA">
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="" />
        {/* eslint-disable-next-line @next/next/no-page-custom-font */}
        <link href="https://fonts.googleapis.com/css2?family=Manrope:wght@500;600;700;800&display=swap" rel="stylesheet" />
      </head>
      <body>
        <div id="app">{children}</div>
      </body>
    </html>
  );
}
