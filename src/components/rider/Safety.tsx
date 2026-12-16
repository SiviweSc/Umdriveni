'use client';
import { useEffect, useState } from 'react';
import { errorText, supabase } from '@/lib/supabase';
import { waLink } from '@/lib/util';
import type { Profile, Ride } from '@/lib/database.types';
import { useToast } from '@/components/Toast';
import { Icon } from '@/components/Icon';
import type { Party } from './RideView';

const initials = (n?: string | null) => (n || '?').split(/\s+/).map((x) => x[0]).join('').slice(0, 2).toUpperCase();

/** The rider's 4-digit pickup PIN (only the rider can read it). */
export function usePickupPin(rideId: string, on: boolean): string | null {
  const [pin, setPin] = useState<string | null>(null);
  useEffect(() => {
    if (!on) return;
    supabase().from('ride_pins').select('pin').eq('ride_id', rideId).maybeSingle().then(({ data }) => setPin((data as { pin: string } | null)?.pin ?? null));
  }, [rideId, on]);
  return pin;
}

/**
 * "Check before you get in": the driver's photo (tap to enlarge), name, car and plate, big, plus the PIN the driver
 * must type to start the trip. Shown from the moment a driver accepts until the trip starts.
 */
export function SafetyCard({ r, party, pin, eta, unread, onChat }: { r: Ride; party: Party; pin: string | null; eta: string; unread: number; onChat: () => void }) {
  const [zoom, setZoom] = useState(false);
  const before = r.status === 'accepted' || r.status === 'arrived';
  return (
    <div className="safety-card">
      {before && <div className="tiny" style={{ fontWeight: 800, color: 'var(--green-ink)', marginBottom: 8, display: 'flex', gap: 6, alignItems: 'center' }}><Icon name="shield" size={16} /> CHECK BEFORE YOU GET IN</div>}
      <div className="who-row">
        {party.driver_photo
          ? <img src={party.driver_photo} alt={`Photo of ${party.driver_name ?? 'your driver'}`} onClick={() => setZoom(true)} />
          : <span className="avatar initials" style={{ width: 72, height: 72, fontSize: 24 }}>{initials(party.driver_name)}</span>}
        <div className="grow" style={{ minWidth: 0 }}>
          <b style={{ fontSize: 18 }}>{party.driver_name}</b>
          <DriverRating party={party} />
          <div className="small muted">{[party.color, party.car].filter(Boolean).join(' ')}</div>
          {party.plate && <div style={{ marginTop: 6 }}><span className="plate big">{party.plate}</span></div>}
          {eta && <div className="eta" style={{ marginTop: 4 }}>{eta}</div>}
        </div>
      </div>
      <div className="row" style={{ gap: 8, marginTop: 12 }}>
        {party.driver_phone && <a className="btn ghost sm grow" href={`tel:${party.driver_phone}`}><Icon name="phone" size={16} /> Call</a>}
        <button className="btn ghost sm grow chat-btn" style={{ position: 'relative' }} onClick={onChat}><Icon name="chat" size={16} /> Message{unread > 0 && <span className="badge">{unread}</span>}</button>
      </div>
      {before && <p className="tiny muted" style={{ margin: '10px 0 0' }}>Only get in if the face, the car and the number plate match. If anything is different, don&apos;t get in and tap Help.</p>}
      {before && pin && (
        <div className="pin-box">
          <div><b className="small">Your pickup PIN</b><div className="tiny muted">Tell it to your driver when you get in. They can&apos;t start the trip without it.</div></div>
          <span className="pin" aria-label={`PIN ${pin.split('').join(' ')}`}>{pin}</span>
        </div>
      )}
      {zoom && party.driver_photo && (
        <div className="overlay center" onClick={() => setZoom(false)}><img className="photo-zoom" src={party.driver_photo} alt={`Photo of ${party.driver_name ?? 'your driver'}`} /></div>
      )}
    </div>
  );
}

/** Waiting for a female driver (Women's comfort): the rider can let any driver take it. */
export function WomenWait({ r }: { r: Ride }) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  if (!r.women_only || r.status !== 'requested') return null;
  return (
    <div className="women-wait">
      <b className="small">Women&apos;s comfort is on</b>
      <div className="small" style={{ margin: '4px 0 10px' }}>We&apos;re only offering this trip to female drivers. If you&apos;re in a hurry, you can let any driver take it.</div>
      <button className="btn ghost sm" disabled={busy} onClick={async () => {
        setBusy(true);
        const { error } = await supabase().rpc('drop_women_only', { p_ride_id: r.id });
        setBusy(false);
        if (error) return toast(errorText(error), true);
        toast('OK, any nearby driver can take it now');
      }}>Any driver is fine</button>
    </div>
  );
}

/**
 * Share my trip: the live-tracking link to up to 3 saved trusted contacts in one tap each (WhatsApp), or any app with
 * the phone's share menu. Trusted contacts are saved on the rider's profile.
 */
export function ShareTrip({ text, link, profile, onProfile, onClose }: { text: string; link: string; profile: Profile; onProfile: (p: Partial<Profile>) => void; onClose: () => void }) {
  const toast = useToast();
  const [list, setList] = useState<{ name: string; phone: string }[]>(profile.trusted_contacts ?? []);
  const [adding, setAdding] = useState(!(profile.trusted_contacts ?? []).length);
  const [name, setName] = useState(''), [phone, setPhone] = useState('');
  const save = async (next: { name: string; phone: string }[]) => {
    const { error } = await supabase().rpc('save_trusted_contacts', { p_list: next });
    if (error) return toast(errorText(error), true);
    setList(next); onProfile({ trusted_contacts: next });
  };
  const native = async () => {
    try {
      if (navigator.share) await navigator.share({ title: 'My Umdriveni trip', text, url: link });
      else { await navigator.clipboard.writeText(`${text}`); toast('Link copied'); }
    } catch { /* closed the share menu */ }
  };
  return (
    <div className="overlay" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="menu stack">
        <div className="row between"><h3 style={{ fontSize: 20 }}>Share my trip</h3><button className="circle green" style={{ width: 38, height: 38 }} aria-label="Close" onClick={onClose}>✕</button></div>
        <p className="small muted" style={{ margin: 0 }}>They can follow your car live on a map until you arrive: the driver, car and number plate too. No app needed.</p>
        {list.map((c, i) => (
          <div key={i} className="contact-row">
            <Icon name="user" /><span className="grow"><b>{c.name}</b><div className="tiny muted">{c.phone}</div></span>
            <a className="btn sm wa" target="_blank" rel="noopener" href={waLink(c.phone, text)}>Send</a>
            <button className="link small" aria-label={`Remove ${c.name}`} onClick={() => save(list.filter((_, j) => j !== i))}>Remove</button>
          </div>
        ))}
        {list.length < 3 && (adding ? (
          <form className="stack" style={{ gap: 8 }} onSubmit={(e) => { e.preventDefault(); if (!name.trim() || phone.replace(/\D/g, '').length < 9) return toast('Add a name and cellphone number', true); save([...list, { name: name.trim(), phone: phone.trim() }]).then(() => { setName(''); setPhone(''); setAdding(false); }); }}>
            <b className="small">Add a trusted contact {list.length ? '' : '(family or a friend)'}</b>
            <div className="grid2 tight"><input className="input" placeholder="Name, e.g. Mama" value={name} onChange={(e) => setName(e.target.value)} maxLength={40} /><input className="input" type="tel" placeholder="Cellphone" value={phone} onChange={(e) => setPhone(e.target.value)} /></div>
            <button className="btn sm">Save contact</button>
          </form>
        ) : <button className="link small" style={{ alignSelf: 'flex-start' }} onClick={() => setAdding(true)}>+ Add a trusted contact</button>)}
        <button className="btn ghost block" onClick={native}><Icon name="install" size={18} /> Share another way</button>
      </div>
    </div>
  );
}

/** The driver's average rating from riders: "★ 4.8 · 23 trips", or "New driver" until they have 3 ratings. */
export function DriverRating({ party }: { party: Party }) {
  const n = party.driver_ratings ?? 0, trips = party.driver_trips ?? 0, avg = Number(party.driver_rating);
  if (n < 3 || !avg) return <div className="drv-rating new"><Icon name="star" size={14} /> New driver{trips > 0 ? ` · ${trips} trip${trips === 1 ? '' : 's'}` : ''}</div>;
  return (
    <div className="drv-rating" aria-label={`Rated ${avg.toFixed(1)} out of 5 by ${n} riders`}>
      <span className="stars">{[1, 2, 3, 4, 5].map((i) => <i key={i} className={avg >= i - 0.25 ? 'on' : avg >= i - 0.75 ? 'half' : ''}>★</i>)}</span>
      <b>{avg.toFixed(1)}</b><span className="muted">({n}) · {trips} trips</span>
    </div>
  );
}
