import type { Metadata, Viewport } from 'next';
import { Home } from '@/components/home/Home';
import { ToastProvider } from '@/components/Toast';

const TITLE = 'Umdriveni — Safe, affordable rides in Sterkspruit and Aliwal North';
const SHORT = 'Book a ride around Sterkspruit and Aliwal North. See your price first, track your driver live, pay cash or card.';
export const metadata: Metadata = {
  metadataBase: new URL('https://www.umdriveni.app'),
  title: { absolute: TITLE },
  description: "Umdriveni is Sterkspruit and Aliwal North's own ride app. Book a car around town, see your price before you go, track your driver live and pay cash or card. Powered by Umvemnyama Group.",
  keywords: ['Umdriveni', 'Sterkspruit taxi', 'Sterkspruit ride', 'Sterkspruit transport', 'e-hailing Sterkspruit', 'Aliwal North taxi', 'Aliwal North ride', 'Senqu', 'Walter Sisulu', 'Eastern Cape ride app'],
  authors: [{ name: 'Umvemnyama Group' }],
  robots: { index: true, follow: true },
  alternates: { canonical: '/' },
  manifest: '/manifest.json',
  icons: { icon: [{ url: '/favicon.ico', sizes: '48x48' }, { url: '/favicon.svg', type: 'image/svg+xml' }, { url: '/icons/favicon-32.png', sizes: '32x32', type: 'image/png' }], apple: '/icons/apple-touch-icon.png' },
  appleWebApp: { capable: true, title: 'Umdriveni', statusBarStyle: 'default' },
  applicationName: 'Umdriveni',
  formatDetection: { telephone: false },
  openGraph: { type: 'website', siteName: 'Umdriveni', title: TITLE, description: SHORT, url: '/', locale: 'en_ZA',
    images: [{ url: '/images/og-image.jpg', width: 1200, height: 630, alt: 'Umdriveni car on a road near Sterkspruit' }] },
  twitter: { card: 'summary_large_image', title: TITLE, description: SHORT, images: ['/images/og-image.jpg'] },
};
export const viewport: Viewport = { width: 'device-width', initialScale: 1, maximumScale: 1, userScalable: false, viewportFit: 'cover', themeColor: '#F7F5EF' };

const LD = {
  "@context": "https://schema.org",
  "@type": "TaxiService",
  "name": "Umdriveni",
  "description": "Ride-hailing service operating in Sterkspruit and Aliwal North, Eastern Cape. Upfront fares, live driver tracking, cash payment.",
  "url": "https://www.umdriveni.app/",
  "image": "https://www.umdriveni.app/images/og-image.jpg",
  "logo": "https://www.umdriveni.app/icons/icon-512.png",
  "telephone": "+27645309892",
  "contactPoint": {
    "@type": "ContactPoint",
    "telephone": "+27645309892",
    "contactType": "customer service",
    "availableLanguage": [
      "en",
      "xh",
      "st"
    ]
  },
  "areaServed": [
    {
      "@type": "City",
      "name": "Sterkspruit",
      "containedInPlace": {
        "@type": "State",
        "name": "Eastern Cape"
      }
    },
    {
      "@type": "City",
      "name": "Aliwal North",
      "containedInPlace": {
        "@type": "State",
        "name": "Eastern Cape"
      }
    }
  ],
  "provider": {
    "@type": "Organization",
    "name": "Umvemnyama Group"
  },
  "paymentAccepted": "Cash, Credit Card",
  "currenciesAccepted": "ZAR"
};

/** umdriveni.app: welcome, sign in / register, shared trip links, then on to /ride, /driver or /admin. */
export default function Page() {
  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(LD) }} />
      <section className="sr-only">
        <h1>Umdriveni — rides around Sterkspruit and Aliwal North</h1>
        <p>Book a car anywhere in Sterkspruit or Aliwal North, see your fare before you go, track your driver live and pay cash or card. Ride for yourself or book for family and friends.</p>
      </section>
      <ToastProvider><Home /></ToastProvider>
    </>
  );
}
