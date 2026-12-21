import type { NextConfig } from 'next';
import pkg from './package.json';

// Umdriveni is fully Next.js since v38: / (welcome, sign in, shared trips), /ride, /driver, /admin, /apply, /partner.
// public/ only holds static files (icons, images, the service worker, the legal pages).
// Content-Security-Policy: the browser only runs code and connects to the places Umdriveni actually uses
// (Supabase, OpenStreetMap services, PayFast, Google Fonts). Anything injected from elsewhere is blocked.
const SUPA = 'https://rmvyjmpkkubjynefvutz.supabase.co wss://rmvyjmpkkubjynefvutz.supabase.co';
const PAYFAST = 'https://www.payfast.co.za https://sandbox.payfast.co.za https://*.payfast.co.za';
const csp = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline' ${PAYFAST} https://esm.sh`,
  `style-src 'self' 'unsafe-inline' https://fonts.googleapis.com ${PAYFAST}`,
  "font-src 'self' data: https://fonts.gstatic.com",
  "img-src 'self' data: blob: https:",
  `connect-src 'self' ${SUPA} https://router.project-osrm.org https://nominatim.openstreetmap.org https://photon.komoot.io https://overpass-api.de https://overpass.kumi.systems ${PAYFAST} https://esm.sh`,
  `frame-src ${PAYFAST}`,
  `form-action 'self' ${PAYFAST}`,
  "frame-ancestors 'self'",
  "base-uri 'self'",
  "object-src 'none'",
  "worker-src 'self'",
  "manifest-src 'self'",
  'upgrade-insecure-requests',
].join('; ');

const securityHeaders = [
  { key: 'Content-Security-Policy', value: csp },
  { key: 'Cross-Origin-Opener-Policy', value: 'same-origin-allow-popups' },
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  { key: 'X-Frame-Options', value: 'SAMEORIGIN' },
  { key: 'Permissions-Policy', value: 'geolocation=(self), camera=(self), microphone=(), payment=(self), usb=(), interest-cohort=()' },
  { key: 'Strict-Transport-Security', value: 'max-age=63072000; includeSubDomains; preload' },
];

const config: NextConfig = {
  reactStrictMode: true,
  // the version this build was made from: the app compares it with /api/version to update itself
  env: { NEXT_PUBLIC_APP_VERSION: pkg.version },
  // short public addresses for the legal pages (Google Play links to https://www.umdriveni.app/privacy)
  async rewrites() {
    return [
      { source: '/privacy', destination: '/privacy.html' },
      { source: '/terms', destination: '/terms.html' },
      { source: '/delete-account', destination: '/delete-account.html' },
      { source: '/delete-data', destination: '/delete-data.html' },
    ];
  },
  poweredByHeader: false,
  async headers() {
    return [
      { source: '/:path*', headers: securityHeaders },
      { source: '/:file*.(html|js|css|json)', headers: [{ key: 'Cache-Control', value: 'public, max-age=0, must-revalidate' }] },
      { source: '/api/version', headers: [{ key: 'Cache-Control', value: 'no-store' }] },
      { source: '/sw.js', headers: [{ key: 'Cache-Control', value: 'no-cache, no-store, must-revalidate' }, { key: 'Service-Worker-Allowed', value: '/' }] },
      { source: '/(icons|images)/:path*', headers: [{ key: 'Cache-Control', value: 'public, max-age=604800' }] },
      { source: '/.well-known/assetlinks.json', headers: [{ key: 'Content-Type', value: 'application/json' }, { key: 'Cache-Control', value: 'public, max-age=300' }] },
    ];
  },
};

export default config;
