import type { Metadata, Viewport } from 'next';
import { Apply } from '@/components/home/Apply';

export const metadata: Metadata = {
  metadataBase: new URL('https://www.umdriveni.app'),
  title: { absolute: 'Drive with Umdriveni — apply to drive in Sterkspruit and Aliwal North' },
  description: 'Earn by giving safe rides around Sterkspruit and Aliwal North. Apply online with your licence and documents; successful applicants are invited for an interview.',
  robots: { index: true, follow: true },
  alternates: { canonical: '/apply' },
  openGraph: { title: 'Drive with Umdriveni', description: 'Apply to drive in Sterkspruit and Aliwal North.', url: '/apply', images: ['/images/og-image.jpg'] },
};
export const viewport: Viewport = { width: 'device-width', initialScale: 1, themeColor: '#F7F5EF' };

export default function ApplyPage() {
  return <Apply />;
}
