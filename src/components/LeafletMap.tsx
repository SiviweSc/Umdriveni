'use client';
import { useEffect, useRef } from 'react';
import type * as Leaflet from 'leaflet';
import 'leaflet/dist/leaflet.css';

export type LeafletNS = typeof Leaflet;

const CAR_SVG = '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M5 17v1.5a1.5 1.5 0 0 1-3 0V12l2.2-5.5A2.5 2.5 0 0 1 6.5 5h11a2.5 2.5 0 0 1 2.3 1.5L22 12v6.5a1.5 1.5 0 0 1-3 0V17H5Zm1-6h12l-1.4-3.5a.8.8 0 0 0-.7-.5H8.1a.8.8 0 0 0-.7.5L6 11Zm1.5 4a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3Zm9 0a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3Z"/></svg>';
/** A car marker. `me` = the driver's own car: bigger, with a pulsing ring so it's easy to spot. */
export const carIcon = (L: LeafletNS, me = false) => me
  ? L.divIcon({ className: 'car-icon me', html: `<span class="pulse"></span>${CAR_SVG}`, iconSize: [44, 44] })
  : L.divIcon({ className: 'car-icon', html: CAR_SVG, iconSize: [34, 34] });
export const pinIcon = (L: LeafletNS, k: 'a' | 'b') => L.divIcon({ className: `pin-icon ${k}`, iconSize: [20, 20] });

/**
 * An OpenStreetMap map. Leaflet only runs in the browser, so it's loaded after the page mounts.
 * `onReady` gets the map and Leaflet once; return a cleanup function if you start timers.
 */
export function LeafletMap({ center, zoom = 13, height, onReady, circles = [], className = 'adminmap', zoomControl = true }: {
  center: [number, number];
  className?: string;
  zoomControl?: boolean;
  zoom?: number;
  height?: number | string;
  circles?: { lat: number; lng: number; km: number }[];
  onReady: (map: Leaflet.Map, L: LeafletNS) => void | (() => void);
}) {
  const el = useRef<HTMLDivElement>(null);
  const ready = useRef(onReady);
  ready.current = onReady;

  useEffect(() => {
    let map: Leaflet.Map | null = null, stop: void | (() => void);
    let dead = false;
    import('leaflet').then((mod) => {
      const L = (mod as unknown as { default?: LeafletNS }).default ?? (mod as unknown as LeafletNS);
      if (dead || !el.current) return;
      map = L.map(el.current, { zoomControl, attributionControl: true }).setView(center, zoom);
      L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
        maxZoom: 19, attribution: '© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a> contributors',
      }).addTo(map);
      for (const c of circles) L.circle([c.lat, c.lng], { radius: c.km * 1000, color: '#1F5A43', weight: 1.5, dashArray: '6 6', fill: false, interactive: false }).addTo(map);
      stop = ready.current(map, L);
    });
    return () => { dead = true; if (typeof stop === 'function') stop(); map?.remove(); };
    // the map is created once; callers redraw through the map they get in onReady
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [center[0], center[1]]);

  return <div ref={el} className={className} style={height ? { height } : undefined} />;
}
