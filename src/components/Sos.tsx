'use client';
import { useEffect, useRef, useState } from 'react';
import { errorText, supabase } from '@/lib/supabase';
import { HELP_WA } from '@/lib/help';
import { waLink } from '@/lib/util';

const NUMBERS = [
  { n: '10111', label: 'Police' },
  { n: '10177', label: 'Ambulance' },
  { n: '112', label: 'Any emergency (cellphone)' },
] as const;
const COUNTDOWN = 3;

/**
 * SOS / panic button (National Land Transport Regulations reg 16(1)(m)).
 * Tap → a 3-second countdown you can cancel (stops pocket-dials) → the phone calls the police (10111), and the Umdriveni
 * office gets a push alert with who, which trip and where. "Call now" skips the countdown. While the screen is open the
 * phone keeps sending its location to the office.
 */
export function SosButton({ rideId, who, name, phone, className = '' }: { rideId?: string | null; who: 'rider' | 'driver'; name: string; phone?: string | null; className?: string }) {
  const [open, setOpen] = useState(false);
  return <>
    <button className={`sos-btn ${className}`} aria-label="SOS: call emergency services" onClick={() => setOpen(true)}>SOS</button>
    {open && <SosSheet rideId={rideId} who={who} name={name} phone={phone} onClose={() => setOpen(false)} />}
  </>;
}

export function SosSheet({ rideId, who, name, phone, onClose }: { rideId?: string | null; who: 'rider' | 'driver'; name: string; phone?: string | null; onClose: () => void }) {
  const [left, setLeft] = useState(COUNTDOWN);
  const [called, setCalled] = useState<string | null>(null);
  const [alert, setAlert] = useState<{ id: string } | null>(null);
  const [alertErr, setAlertErr] = useState('');
  const pos = useRef<{ lat: number; lng: number; acc: number } | null>(null);
  const alertRef = useRef<{ id: string } | null>(null);

  // where am I: start straight away so the office gets a position with the alert
  useEffect(() => {
    if (!navigator.geolocation) return;
    let last = 0;
    const w = navigator.geolocation.watchPosition((p) => {
      pos.current = { lat: p.coords.latitude, lng: p.coords.longitude, acc: Math.round(p.coords.accuracy || 0) };
      const a = alertRef.current;
      if (a && Date.now() - last > 20000) { last = Date.now(); supabase().rpc('update_sos_location', { p_id: a.id, p_lat: pos.current.lat, p_lng: pos.current.lng, p_accuracy: pos.current.acc }); }
    }, () => { /* no GPS: the alert still goes, without a position */ }, { enableHighAccuracy: true, maximumAge: 5000 });
    const stop = setTimeout(() => navigator.geolocation.clearWatch(w), 15 * 60000);
    return () => { navigator.geolocation.clearWatch(w); clearTimeout(stop); };
  }, []);

  const raise = async (number: string) => {
    if (alertRef.current) return;
    const p = pos.current;
    const { data, error } = await supabase().rpc('raise_sos', { p_ride_id: rideId ?? null, p_lat: p?.lat ?? null, p_lng: p?.lng ?? null, p_accuracy: p?.acc ?? null, p_called: number });
    if (error) { setAlertErr(errorText(error)); return; }
    alertRef.current = { id: (data as { id: string }).id }; setAlert(alertRef.current);
  };
  const call = (number: string) => {
    setCalled(number);
    raise(number);
    const a = document.createElement('a'); a.href = `tel:${number}`; a.click();
  };

  // the countdown: calls the police when it reaches 0
  useEffect(() => {
    if (called) return;
    if (left <= 0) { call('10111'); return; }
    navigator.vibrate?.(120);
    const t = setTimeout(() => setLeft((n) => n - 1), 1000);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [left, called]);

  const mapLink = () => (pos.current ? `https://maps.google.com/?q=${pos.current.lat.toFixed(6)},${pos.current.lng.toFixed(6)}` : '');
  const officeText = () => `🚨 SOS from ${name}${phone ? ` (${phone})` : ''}, ${who}${rideId ? `, trip ${rideId.slice(0, 8).toUpperCase()}` : ''}. ${called ? `I called ${called}. ` : ''}${mapLink() ? `I'm here: ${mapLink()}` : ''}`;
  const shareText = () => `🚨 I need help. I'm on an Umdriveni ${who === 'driver' ? 'shift' : 'ride'}${mapLink() ? ` and I'm here: ${mapLink()}` : ''}. Please call me.`;

  return (
    <div className="overlay sos-overlay" role="alertdialog" aria-modal="true" aria-label="Emergency">
      <div className="menu sos-sheet">
        {!called ? <>
          <div className="sos-count" aria-live="assertive">{left}</div>
          <h3>Calling the police (10111) in {left} second{left === 1 ? '' : 's'}…</h3>
          <p className="small">The Umdriveni office will get an alert with your location{rideId ? ' and your trip' : ''}.</p>
          <a className="btn red block big" href="tel:10111" onClick={(e) => { e.preventDefault(); call('10111'); }}>Call now</a>
          <button className="btn ghost block" style={{ marginTop: 10 }} onClick={onClose}>Cancel, I&apos;m safe</button>
        </> : <>
          <div className="sos-count small-tick">📞</div>
          <h3>Calling {called}</h3>
          <p className="small">{alert ? <><b>✓ The Umdriveni office has been alerted</b> and can see where you are. Keep this screen open so your location keeps updating.</>
            : alertErr ? <>We couldn&apos;t alert the office ({alertErr}). Use WhatsApp below.</> : 'Alerting the Umdriveni office…'}</p>
          <div className="sos-nums">{NUMBERS.map((x) => <a key={x.n} className="btn red" href={`tel:${x.n}`} onClick={() => { setCalled(x.n); raise(x.n); }}>{x.label}<b>{x.n}</b></a>)}</div>
          <a className="btn wa block" style={{ marginTop: 10 }} target="_blank" rel="noopener" href={waLink(HELP_WA, officeText())}>WhatsApp the office my location</a>
          <a className="btn ghost block" style={{ marginTop: 8 }} target="_blank" rel="noopener" href={waLink('', shareText())}>Send my location to family or a friend</a>
          <button className="btn ghost block" style={{ marginTop: 8 }} onClick={onClose}>Close</button>
        </>}
      </div>
    </div>
  );
}
