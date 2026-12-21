import type { Metadata, Viewport } from 'next';
import type { ReactNode } from 'react';
import './styles-1.css';
import './styles-2.css';
import { AutoUpdate } from '@/components/AutoUpdate';

// Opening screen: hides once the page has loaded (at least ~1.3 s so the animation reads, at most 7 s)
const BOOT_JS = `(function(){var b=document.getElementById('boot');if(!b)return;var t0=Date.now(),done=false;function hide(){if(done)return;done=true;b.classList.add('out');setTimeout(function(){b.style.display='none'},520)}function go(){setTimeout(hide,Math.max(0,1300-(Date.now()-t0)))}if(document.readyState==='complete')go();else window.addEventListener('load',go);setTimeout(hide,7000)})();`;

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
        <div id="boot" aria-hidden="true" suppressHydrationWarning>
          <div className="boot-stage">
            <div className="boot-pin">
              <span className="boot-ring" /><span className="boot-ring r2" />
              <svg viewBox="0 0 56 56" width="96" height="96"><path d="M28 4c-10.5 0-19 8.2-19 18.4C9 36 28 52 28 52s19-16 19-29.6C47 12.2 38.5 4 28 4Z" fill="#fff"/><path d="M19 27.5v-3.2l2.6-5.4a2 2 0 0 1 1.8-1.1h9.2a2 2 0 0 1 1.8 1.1l2.6 5.4v3.2a1.5 1.5 0 0 1-1.5 1.5H20.5a1.5 1.5 0 0 1-1.5-1.5Z" fill="#1F5A43"/><circle cx="22.8" cy="29.5" r="2.3" fill="#1F5A43"/><circle cx="33.2" cy="29.5" r="2.3" fill="#1F5A43"/><path d="M22.6 23.6h10.8l-1.7-3.6h-7.4l-1.7 3.6Z" fill="#fff"/></svg>
            </div>
            <div className="boot-word">Umdriveni</div>
            <div className="boot-tag">Sterkspruit · Aliwal North</div>
          </div>
          <div className="boot-road">
            <div className="boot-car"><svg viewBox="0 0 64 30" width="58" height="27"><path d="M4 21v-5l6-7c1-1 2-1.5 3.5-1.5h22c1.5 0 2.7.6 3.6 1.6L46 15l11 2.4c2 .4 3 1.8 3 3.6v1.5c0 1-.8 1.5-1.5 1.5H5.5C4.7 24 4 23 4 21Z" fill="#F6C343"/><path d="M14 10h10v5H9.5Zm13 0h8.5c.8 0 1.4.3 1.9.9L41 15H27Z" fill="#1F5A43" opacity=".55"/><circle className="w" cx="16" cy="24" r="4.6" fill="#141816"/><circle className="w" cx="48" cy="24" r="4.6" fill="#141816"/><circle cx="16" cy="24" r="1.8" fill="#ddd"/><circle cx="48" cy="24" r="1.8" fill="#ddd"/><path d="M57 18.5h3" stroke="#fff" strokeWidth="2" strokeLinecap="round"/></svg></div>
            <div className="boot-lane" />
          </div>
          <div className="boot-dots"><i /><i /><i /></div>
        </div>
        <script dangerouslySetInnerHTML={{ __html: BOOT_JS }} />
        <div id="app">{children}</div>
        <AutoUpdate />
      </body>
    </html>
  );
}
