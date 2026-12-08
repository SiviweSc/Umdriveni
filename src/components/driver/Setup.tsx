'use client';
import { Icon } from '@/components/Icon';
import { useState, type FormEvent } from 'react';
import { errorText, supabase } from '@/lib/supabase';
import { shrinkImage } from '@/lib/api';
import { memory } from '@/lib/session';
import { initials, SIZES, type CarSize } from '@/lib/util';
import type { DriverProfile, Vehicle } from '@/lib/database.types';
import { useToast } from '@/components/Toast';

async function uploadPhoto(userId: string, file: File, kind: string) {
  const blob = await shrinkImage(file, 900);
  const path = `drivers/${userId}/${kind}-${Date.now()}.jpg`;
  const sb = supabase();
  const { error } = await sb.storage.from('umdriveni').upload(path, blob, { contentType: 'image/jpeg', upsert: false });
  if (error) throw error;
  return sb.storage.from('umdriveni').getPublicUrl(path).data.publicUrl;
}
/** Private documents (the licence): only the driver and the Umdriveni office can open them. */
async function uploadDoc(userId: string, file: File, kind: string) {
  const isPdf = file.type === 'application/pdf';
  if (!isPdf && !file.type.startsWith('image/')) throw new Error('Use a photo or a PDF');
  if (file.size > 10 * 1024 * 1024) throw new Error('File is too big (max 10 MB)');
  const body = isPdf ? file : await shrinkImage(file, 1800);
  const path = `drivers/${userId}/${kind}-${Date.now()}.${isPdf ? 'pdf' : 'jpg'}`;
  const { error } = await supabase().storage.from('umdriveni-docs').upload(path, body, { contentType: isPdf ? 'application/pdf' : 'image/jpeg', upsert: false });
  if (error) throw error;
  return path;
}

/** Step 2: photo, licence, name and phone. Everything is kept as it's typed, so closing the app loses nothing. */
export function ProfileStep({ profile, onDone }: { profile: DriverProfile; onDone: (p: Partial<DriverProfile>) => void }) {
  const toast = useToast();
  const draft = memory.get<{ full_name?: string; phone?: string; license_expiry?: string }>('profile_draft', {});
  const [photo, setPhoto] = useState(profile.avatar_url ?? '');
  const [lic, setLic] = useState(profile.license_path ?? '');
  const [f, setF] = useState({ full_name: draft.full_name ?? profile.full_name ?? '', phone: draft.phone ?? profile.phone ?? '', license_expiry: draft.license_expiry ?? profile.license_expiry ?? '' });
  const [busy, setBusy] = useState('');
  const today = new Date().toISOString().slice(0, 10);
  const set = (k: keyof typeof f, v: string) => { const n = { ...f, [k]: v }; setF(n); memory.set('profile_draft', n); };

  async function pickPhoto(file?: File) {
    if (!file) return; setBusy('photo');
    try { const url = await uploadPhoto(profile.id, file, 'avatar'); setPhoto(url); await supabase().from('profiles').update({ avatar_url: url }).eq('id', profile.id); }
    catch (e) { toast('Photo upload failed: ' + errorText(e), true); }
    setBusy('');
  }
  async function pickLicence(file?: File) {
    if (!file) return; setBusy('lic');
    try { const path = await uploadDoc(profile.id, file, 'licence'); setLic(path); await supabase().from('profiles').update({ license_path: path }).eq('id', profile.id); }
    catch (e) { toast('Licence upload failed: ' + errorText(e), true); }
    setBusy('');
  }
  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!photo) return toast('Please add your photo', true);
    if (!lic) return toast("Please upload your driver's licence", true);
    if (!f.license_expiry || f.license_expiry < today) return toast('Your licence has expired. Please renew it first.', true);
    const upd = { full_name: f.full_name.trim(), phone: f.phone.trim(), avatar_url: photo, license_path: lic, license_expiry: f.license_expiry };
    const { error } = await supabase().from('profiles').update(upd).eq('id', profile.id);
    if (error) return toast(errorText(error), true);
    memory.set('profile_draft', null); onDone(upd);
  }
  return (
    <form onSubmit={submit}>
      <span className="pill green">Step 2 of 3</span>
      <h2 style={{ marginTop: 8 }}>Your driver profile</h2>
      <p className="muted small" style={{ margin: '6px 0 14px' }}>Add your photo and driver&apos;s licence. Riders see your name and photo so they know who&apos;s picking them up.</p>
      <label className="photo-pick">
        <span>{busy === 'photo' ? <div className="avatar xl">…</div> : photo ? <img className="avatar xl photo" src={photo} alt="" /> : <div className="avatar xl">{initials(profile.full_name)}</div>}</span>
        <span><b>{photo ? 'Change photo' : 'Add a clear face photo'}</b><span className="tiny muted" style={{ display: 'block' }}>Take a selfie or choose a picture</span></span>
        <input type="file" accept="image/*" hidden onChange={(e) => pickPhoto(e.target.files?.[0])} />
      </label>
      <label className="photo-pick" style={{ marginTop: 12 }}>
        <span className={`doc-icon ${lic ? 'done' : ''}`}>{busy === 'lic' ? '…' : lic ? '✓' : <Icon name="idcard" />}</span>
        <span><b>{lic ? 'Licence uploaded · change' : "Upload your driver's licence"}</b><span className="tiny muted" style={{ display: 'block' }}>Clear photo of the licence card (or PDF). Only the Umdriveni office can see it.</span></span>
        <input type="file" accept="image/*,application/pdf" hidden onChange={(e) => pickLicence(e.target.files?.[0])} />
      </label>
      <div className="field" style={{ marginTop: 12 }}><label htmlFor="le">Licence expiry date</label><input id="le" className="input" type="date" required min={today} value={f.license_expiry} onChange={(e) => set('license_expiry', e.target.value)} /></div>
      <div className="field"><label htmlFor="fn">Name and surname</label><input id="fn" className="input" required autoComplete="name" value={f.full_name} onChange={(e) => set('full_name', e.target.value)} /></div>
      <div className="field"><label htmlFor="ph">Cellphone number</label><input id="ph" className="input" type="tel" required autoComplete="tel" value={f.phone} onChange={(e) => set('phone', e.target.value)} /></div>
      <p className="tiny muted" style={{ margin: '-4px 2px 12px' }}>Tip: if the photo doesn&apos;t upload, choose an existing picture from your gallery instead of the camera.</p>
      <button className="btn block">Next: add your car</button>
    </form>
  );
}

/** Step 3 (and "Edit car" later): the car riders will look for. */
export function CarStep({ profile, vehicle, onboarding, onDone, onCancel }: { profile: DriverProfile; vehicle: Vehicle | null; onboarding: boolean; onDone: (v: Vehicle) => void; onCancel?: () => void }) {
  const toast = useToast();
  const [size, setSize] = useState<CarSize>(vehicle?.size ?? 'medium');
  const [photo, setPhoto] = useState(vehicle?.photo_url ?? memory.get('car_photo', ''));
  const [busy, setBusy] = useState('');
  async function pick(file?: File) {
    if (!file) return; setBusy('photo');
    try { const url = await uploadPhoto(profile.id, file, 'car'); setPhoto(url); memory.set('car_photo', url); if (vehicle) await supabase().rpc('set_my_car_photo', { p_url: url }); }
    catch (e) { toast('Photo upload failed: ' + errorText(e), true); }
    setBusy('');
  }
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!photo) return toast('Please add a photo of your car', true);
    const f = Object.fromEntries(new FormData(e.currentTarget)) as Record<string, string>;
    setBusy('save');
    const sb = supabase();
    const { data, error } = await sb.rpc('register_my_vehicle', { p_make: f.make, p_model: f.model, p_color: f.color, p_plate: f.plate, p_size: size });
    if (error) { setBusy(''); return toast(errorText(error), true); }
    await sb.rpc('set_my_car_photo', { p_url: photo });
    memory.set('car_photo', null);
    if (onboarding) { await sb.from('profiles').update({ onboarded: true }).eq('id', profile.id); toast('All set! You can go online now.'); } else toast('Car saved');
    setBusy(''); onDone({ ...(data as Vehicle), photo_url: photo });
  }
  return (
    <form onSubmit={submit}>
      {onboarding && <span className="pill green">Step 3 of 3</span>}
      <h2 style={{ marginTop: onboarding ? 8 : 0 }}>{vehicle && !onboarding ? 'Edit your car' : 'Your car'}</h2>
      <p className="muted small" style={{ margin: '6px 0 14px' }}>{onboarding ? 'Add the car you drive. Riders see the photo, colour and number plate.' : 'Riders see these details when you pick them up.'}</p>
      <label className="photo-pick car">
        <span>{busy === 'photo' ? <span className="car-photo empty">…</span> : photo ? <img className="car-photo" src={photo} alt="Car" /> : <span className="car-photo empty"><Icon name="car" size={28} /></span>}</span>
        <span><b>{photo ? 'Change car photo' : 'Add a photo of your car'}</b><span className="tiny muted" style={{ display: 'block' }}>Side view with the number plate visible</span></span>
        <input type="file" accept="image/*" hidden onChange={(e) => pick(e.target.files?.[0])} />
      </label>
      <div style={{ height: 12 }} />
      <label>Car size</label>
      <div className="sizes">
        {(Object.entries(SIZES) as [CarSize, (typeof SIZES)[CarSize]][]).map(([k, s]) => (
          <button key={k} type="button" className={`size ${k === size ? 'on' : ''}`} onClick={() => setSize(k)}><b>{s.label}</b><span>{s.seats} passengers</span></button>
        ))}
      </div>
      <div className="grid2" style={{ marginTop: 14 }}>
        <div className="field"><label htmlFor="mk">Make</label><input id="mk" className="input" name="make" required placeholder="Toyota" defaultValue={vehicle?.make} /></div>
        <div className="field"><label htmlFor="md">Model</label><input id="md" className="input" name="model" required placeholder="Corolla" defaultValue={vehicle?.model} /></div>
        <div className="field"><label htmlFor="co">Colour</label><input id="co" className="input" name="color" placeholder="White" defaultValue={vehicle?.color} /></div>
        <div className="field"><label htmlFor="pl">Number plate</label><input id="pl" className="input" name="plate" required placeholder="ABC 123 EC" autoCapitalize="characters" defaultValue={vehicle?.plate} /></div>
      </div>
      <button className="btn block" disabled={busy === 'save'}>{onboarding ? 'Finish setup' : vehicle ? 'Save car' : 'Add car'}</button>
      {vehicle && !onboarding && <button type="button" className="btn ghost block" style={{ marginTop: 10 }} onClick={onCancel}>Cancel</button>}
    </form>
  );
}
