'use client';
import { Icon } from '@/components/Icon';
import { useEffect, useState, type FormEvent } from 'react';
import { useAdmin } from '@/lib/admin-context';
import { errorText, SUPABASE_URL, supabase } from '@/lib/supabase';
import { must, useData } from '@/lib/use-data';
import { callFn, goToGateway } from '@/lib/api';
import { money2, when } from '@/lib/money';
import { fareExample } from '@/lib/util';
import type { PartnerInvite, Profile, Region, Settings } from '@/lib/database.types';
import { useToast } from '@/components/Toast';
import { Loading } from '@/components/ui';

const FARE_FIELDS: [keyof Settings, string, string, string?][] = [
  ['base_fare', 'Base fare', '0.01'], ['per_km', 'Per kilometre', '0.01'], ['per_min', 'Per minute', '0.01'],
  ['min_fare', 'Minimum fare', '0.01'], ['booking_fee', 'Booking fee', '0.01', 'Optional, added to every trip'],
  ['stop_fee', 'Stop fee', '1', 'Per stop (riders can add up to 2), on top of the extra km. R0 = km only'],
];

export default function SettingsPage() {
  const a = useAdmin();
  if (!a.isOwner) return <p className="muted">Only the Umdriveni office can change settings.</p>;
  if (!a.settings) return <Loading />;
  return (
    <>
      <h2>Rates &amp; settings</h2>
      <FaresForm settings={a.settings} />
      <DispatchPanel settings={a.settings} />
      <SafetyPanel settings={a.settings} />
      <DriverRulesPanel settings={a.settings} />
      <HelpHoursPanel settings={a.settings} />
      <Areas />
      <Partners />
      <PayFastPanel />
      <YocoPanel />
    </>
  );
}

function FaresForm({ settings }: { settings: Settings }) {
  const a = useAdmin();
  const toast = useToast();
  const [v, setV] = useState<Settings>(settings);
  useEffect(() => setV(settings), [settings]);
  const num = (k: keyof Settings) => Number(v[k]) || 0;
  const ex = (km: number, min: number) => fareExample({ base_fare: num('base_fare'), per_km: num('per_km'), per_min: num('per_min'), min_fare: num('min_fare'), booking_fee: num('booking_fee') }, km, min);
  const field = (k: keyof Settings, label: string, step: string, hint?: string) => (
    <div key={k}><label htmlFor={`s-${k}`}>{label}</label>
      <input id={`s-${k}`} className="input" type="number" step={step} value={String(v[k] ?? '')} onChange={(e) => setV({ ...v, [k]: e.target.value as unknown as number })} />
      {hint && <div className="tiny muted" style={{ marginTop: 4 }}>{hint}</div>}</div>
  );
  async function save(e: FormEvent) {
    e.preventDefault();
    const keys: (keyof Settings)[] = ['base_fare', 'per_km', 'per_min', 'min_fare', 'booking_fee', 'commission_pct', 'max_change_credit', 'driver_daily_change_limit', 'stop_fee', 'night_fare_pct', 'night_fare_start', 'night_fare_end', 'van_fare_pct', 'van_from_pax'];
    const row = Object.fromEntries(keys.map((k) => [k, Number(v[k])]));
    if (row.commission_pct! < Math.max(0, ...a.regions.map((r) => r.partner_share_pct))) return toast('Your commission can\'t be lower than a partner\'s share. Lower the partner share first.', true);
    const { error } = await supabase().from('settings').update({ ...row, updated_at: new Date().toISOString() }).eq('id', 1);
    if (error) return toast(errorText(error), true);
    toast('Settings saved'); a.refresh();
  }
  const pct = num('commission_pct');
  return (
    <form onSubmit={save}>
      <div className="panel"><h3>Fares (Rands)</h3>
        <p className="small muted" style={{ margin: '-6px 0 14px' }}>Fare = base + (km × per km) + (minutes × per minute), never below the minimum, plus booking fee. Distance is counted from town to the pickup, then to the destination.</p>
        <div className="grid2">{FARE_FIELDS.map(([k, l, s, h]) => field(k, l, s, h))}</div>
        <div className="notice" style={{ marginTop: 14 }}>Examples: 3 km / 7 min trip = <b>R{ex(3, 7)}</b> (you get {money2(ex(3, 7) * pct / 100)}) · 8 km / 15 min trip = <b>R{ex(8, 15)}</b> (you get {money2(ex(8, 15) * pct / 100)})</div>
      </div>
      <div className="panel"><h3>Late-hours fares</h3>
        <p className="small muted" style={{ margin: '-6px 0 14px' }}>Fares go up by this percentage for pickups in these hours (South African time): there&apos;s more risk and fewer drivers. Riders just see the price for that time; the app doesn&apos;t call it a night fare. Drivers earn their usual share of the higher fare. 0% switches it off.</p>
        <div className="grid2">{field('night_fare_pct', 'Extra at night (%)', '1')}{field('night_fare_start', 'From (hour, 0 to 23)', '1', 'e.g. 21 = from 21:00')}{field('night_fare_end', 'Until (hour, 0 to 23)', '1', 'e.g. 5 = until 05:00')}</div>
        {num('night_fare_pct') > 0 && <div className="notice" style={{ marginTop: 14 }}>Example: a R{ex(3, 7)} trip costs <b>R{Math.round(ex(3, 7) * (1 + num('night_fare_pct') / 100))}</b> from {String(num('night_fare_start')).padStart(2, '0')}:00 to {String(num('night_fare_end')).padStart(2, '0')}:00.</div>}
      </div>
      <div className="panel"><h3>Van fares (big groups)</h3>
        <p className="small muted" style={{ margin: '-6px 0 14px' }}>Rides for this many passengers or more need a van, so the fare goes up by this percentage. Riders see the higher price when they pick the number of passengers. Drivers earn their usual share. 0% switches it off. Late-hours fares are added on top.</p>
        <div className="grid2">{field('van_fare_pct', 'Extra for a van (%)', '1')}{field('van_from_pax', 'From how many passengers', '1', '5 = 5 or 6 passengers')}</div>
        {num('van_fare_pct') > 0 && <div className="notice" style={{ marginTop: 14 }}>Example: a R{ex(3, 7)} trip for {num('van_from_pax')}+ passengers costs <b>R{Math.round(ex(3, 7) * (1 + num('van_fare_pct') / 100))}</b>.</div>}
      </div>
      <div className="panel"><h3>Your share</h3><div className="grid2">{field('commission_pct', 'Umdriveni commission %', '0.5', 'The driver keeps the rest. A partner\'s share comes out of this.')}</div></div>
      <div className="panel"><h3>Wallet change (cash trips)</h3>
        <p className="small muted" style={{ margin: '-6px 0 14px' }}>When a driver has no change, the change goes into the rider&apos;s Umdriveni wallet. The driver keeps the cash and hands it over when you settle up. These limits stop a driver from holding too much.</p>
        <div className="grid2">{field('max_change_credit', 'Most change per trip (R)', '1')}{field('driver_daily_change_limit', 'Most change per driver per day (R)', '1')}</div>
      </div>
      <button className="btn sun">Save settings</button>
    </form>
  );
}

function Areas() {
  const a = useAdmin();
  const toast = useToast();
  async function save(e: FormEvent<HTMLFormElement>, r: Region) {
    e.preventDefault();
    const f = Object.fromEntries(new FormData(e.currentTarget)) as Record<string, string>;
    const row = { name: f.name!.trim(), center_lat: +f.center_lat!, center_lng: +f.center_lng!, radius_km: +f.radius_km!, partner_name: f.partner_name!.trim() || null, partner_share_pct: +f.partner_share_pct! || 0 };
    if (row.partner_share_pct > Number(a.settings?.commission_pct ?? 25)) return toast(`The partner share can't be more than your ${a.settings?.commission_pct}% commission`, true);
    const { error } = await supabase().from('regions').update(row).eq('id', r.id);
    if (error) return toast(errorText(error), true);
    toast(`${row.name} saved`); a.refresh();
  }
  return (
    <div className="panel" style={{ marginTop: 18 }}><h3>Areas</h3>
      <p className="small muted" style={{ margin: '-6px 0 14px' }}>Rides start and end inside one of these circles, in the same town. Drivers only get requests from their own area. The fare is counted from the area&apos;s centre. A partner company that runs an area gets its share of every completed fare there, taken from your commission.</p>
      {a.regions.map((r) => (
        <form key={r.id + r.partner_share_pct + r.name} className="grid3 reg-row" onSubmit={(e) => save(e, r)}>
          <div><label>Name</label><input className="input" name="name" defaultValue={r.name} required /></div>
          <div><label>Centre latitude</label><input className="input" name="center_lat" type="number" step="0.00001" defaultValue={r.center_lat} /></div>
          <div><label>Centre longitude</label><input className="input" name="center_lng" type="number" step="0.00001" defaultValue={r.center_lng} /></div>
          <div><label>Radius (km)</label><input className="input" name="radius_km" type="number" step="0.5" defaultValue={r.radius_km} /></div>
          <div><label>Partner company</label><input className="input" name="partner_name" defaultValue={r.partner_name ?? ''} placeholder="None" /></div>
          <div><label>Partner share (% of each fare)</label><input className="input" name="partner_share_pct" type="number" step="0.5" min="0" max={a.settings?.commission_pct} defaultValue={r.partner_share_pct} /></div>
          <div style={{ alignSelf: 'end' }}><button className="btn sm">Save {r.name}</button></div>
        </form>
      ))}
    </div>
  );
}

function Partners() {
  const a = useAdmin();
  const toast = useToast();
  const { data, reload } = useData(async () => {
    const sb = supabase();
    const [partners, invites] = await Promise.all([
      sb.from('profiles').select('*').eq('role', 'partner').order('created_at').returns<Profile[]>(),
      sb.from('partner_invites').select('*').order('created_at', { ascending: false }).returns<PartnerInvite[]>(),
    ]);
    return { partners: must(partners), invites: must(invites).filter((i) => !i.used_at) };
  }, []);
  const site = 'https://www.umdriveni.app';
  const inviteText = (i: PartnerInvite) => `Hi ${i.company_name},\n\nYou're invited to run Umdriveni in ${a.regionName(i.region)} as our area partner.\n\nCreate your partner profile here:\n${site}/partner?email=${encodeURIComponent(i.email)}&code=${i.code}\n\nEmail: ${i.email}\nInvite code: ${i.code}\n\nFill in your details and choose your own password. You'll then see your area's ride requests, trips, drivers, cars, places and your earnings.\n\nQuestions? WhatsApp us on 064 530 9892.\n\nUmdriveni`;

  async function invite(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = Object.fromEntries(new FormData(e.currentTarget)) as Record<string, string>;
    const { error } = await supabase().from('partner_invites').upsert({ email: f.email!.trim().toLowerCase(), company_name: f.company_name!.trim(), region: f.region, used_at: null, used_by: null });
    if (error) return toast(errorText(error), true);
    (e.target as HTMLFormElement).reset(); toast('Invite created: send it with Email invite or Copy invite'); reload();
  }
  async function suspend(p: Profile) {
    const { error } = await supabase().from('profiles').update({ is_active: !p.is_active }).eq('id', p.id);
    error ? toast(errorText(error), true) : reload();
  }
  async function cancel(i: PartnerInvite) {
    if (!confirm(`Cancel the invite for ${i.company_name}?`)) return;
    const { error } = await supabase().from('partner_invites').delete().eq('email', i.email);
    error ? toast(errorText(error), true) : reload();
  }
  return (
    <div className="panel"><h3>Partner admins</h3>
      <p className="small muted" style={{ margin: '-6px 0 14px' }}>A partner company runs an area for you. Invite them by email: they open the link, fill in their own details and choose their own password. They then see only their area: ride requests, trips, their earnings, drivers, cars (view only), places (they can add) and the live map.</p>
      {!data ? <Loading /> : (
        <div className="stack">
          {data.partners.map((p) => (
            <div key={p.id} className="kv"><span><b>{p.full_name}</b> · {p.email} · {p.phone}</span>
              <span><span className="pill green">{a.regionName(p.region)}</span> <button className="btn sm ghost" onClick={() => suspend(p)}>{p.is_active ? 'Suspend' : 'Reactivate'}</button></span></div>
          ))}
          {data.invites.map((i) => (
            <div key={i.email} className="kv"><span><b>{i.company_name}</b> · {i.email} · <span className="pill">Invite code {i.code}</span></span>
              <span className="row wrap" style={{ gap: 6, justifyContent: 'flex-end' }}><span className="pill">{a.regionName(i.region)} · waiting to sign up</span>
                <button className="btn sm ghost" onClick={() => { navigator.clipboard.writeText(inviteText(i)); toast('Invite copied: paste it in an email or WhatsApp'); }}>Copy invite</button>
                <a className="btn sm ghost" href={`mailto:${i.email}?subject=${encodeURIComponent('Your Umdriveni partner invite')}&body=${encodeURIComponent(inviteText(i))}`}>Email invite</a>
                <button className="btn sm ghost" onClick={() => cancel(i)}>Cancel</button></span></div>
          ))}
          {!data.partners.length && !data.invites.length && <p className="muted small">No partner admins yet.</p>}
        </div>
      )}
      <form className="grid3" style={{ marginTop: 14 }} onSubmit={invite}>
        <div><label htmlFor="ic">Company name</label><input id="ic" className="input" name="company_name" required /></div>
        <div><label htmlFor="ie">Email</label><input id="ie" className="input" name="email" type="email" required /></div>
        <div><label htmlFor="ir">Area</label><select id="ir" className="input" name="region" defaultValue={a.regions.find((r) => r.id !== 'sterkspruit')?.id}>{a.regions.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}</select></div>
        <div style={{ alignSelf: 'end' }}><button className="btn sun">Create invite</button></div>
      </form>
    </div>
  );
}

type PfStatus = { provider: string; configured: boolean; sandbox: boolean; passphrase: boolean; merchant?: string; lastTest?: { value: string; updated_at: string } | null };
function PayFastPanel() {
  const toast = useToast();
  const { data: d, error, reload } = useData(() => callFn<PfStatus>('payfast', { action: 'status' }), []);
  const which = d ? ({ payfast: 'PayFast', yoco: 'Yoco', off: 'Off (cash only)' } as Record<string, string>)[d.provider] ?? 'Off (cash only)' : '';
  async function use(p: 'payfast' | 'off') {
    if (p === 'off' && !confirm('Switch card payments off? Riders will only see cash.')) return;
    try { await callFn('payfast', { action: 'use', provider: p }); toast(p === 'payfast' ? 'PayFast is now the card gateway' : 'Card payments switched off: cash only'); reload(); }
    catch (e) { toast(errorText(e), true); }
  }
  async function test() {
    try { const r = await callFn<{ url: string; fields: [string, string][] }>('payfast', { action: 'test' }); if (!goToGateway(r)) toast('Could not open PayFast', true); }
    catch (e) { toast(errorText(e), true); }
  }
  return (
    <div className="panel" style={{ marginTop: 18 }}><h3>Card payments (PayFast)</h3>
      {error ? <p className="small muted">{error}</p> : !d ? <Loading /> : <>
        <p className="small" style={{ margin: '-6px 0 10px' }}>Card gateway now: <b>{which}</b></p>
        {!d.configured ? (
          <ol className="small" style={{ margin: '0 0 12px 18px', lineHeight: 1.6 }}>
            <li>Sign in at <a href="https://payfast.io" target="_blank" rel="noopener">payfast.io</a>.</li>
            <li>In PayFast: <b>Settings → Developer Settings</b>, copy the Merchant ID and Merchant Key, and set a Salt Passphrase.</li>
            <li>In Supabase → Edge Functions → <b>Secrets</b>, add PAYFAST_MERCHANT_ID, PAYFAST_MERCHANT_KEY and PAYFAST_PASSPHRASE.</li>
            <li>Come back here, run a R5 test payment, then use PayFast.</li>
          </ol>
        ) : (
          <p className="small" style={{ margin: '0 0 12px' }}>✓ Merchant <b>{d.merchant}</b> · {d.sandbox ? <span className="pill sun">Sandbox: no real money, only admins can pay by card</span> : <span className="pill green">Live</span>}
            {!d.passphrase && <> · <span className="pill red">No passphrase set</span></>}
            <br /><span className="muted">{d.lastTest ? <>Last test: {d.lastTest.value.startsWith('ok') ? '✓ paid and confirmed' : d.lastTest.value} · {when(d.lastTest.updated_at)}</> : 'No test payment yet.'}</span></p>
        )}
        <div className="row wrap" style={{ gap: 8 }}>
          {d.configured && <button className="btn ghost sm" onClick={test}>Run a R5 test payment{d.sandbox ? ' (sandbox)' : ''}</button>}
          {d.configured && d.provider !== 'payfast' && <button className="btn sun sm" onClick={() => use('payfast')}>Use PayFast for card payments</button>}
          {d.provider !== 'off' && <button className="btn ghost sm" onClick={() => use('off')}>Switch card payments off</button>}
        </div>
        <p className="tiny muted" style={{ marginTop: 10 }}>Riders pay in PayFast&apos;s window inside the app. PayFast reports each payment to <code>{SUPABASE_URL}/functions/v1/payfast-itn</code>, which checks the signature, PayFast&apos;s confirmation and the amount before a trip is marked paid.</p>
      </>}
    </div>
  );
}

function YocoPanel() {
  const toast = useToast();
  const { data, reload } = useData(() => callFn<{ keySet: boolean; connected: boolean }>('yoco', { action: 'status' }).catch(() => ({ keySet: false, connected: false })), []);
  const [busy, setBusy] = useState(false);
  async function connect() {
    setBusy(true);
    try {
      const r = await callFn<{ live?: boolean }>('yoco', { action: 'setup' });
      await callFn('payfast', { action: 'use', provider: 'yoco' });
      toast(r.live ? 'Yoco connected: card payments are live' : 'Yoco connected (test key: no real money moves)'); reload();
    } catch (e) { toast(errorText(e), true); }
    setBusy(false);
  }
  return (
    <div className="panel"><h3>Card payments (Yoco)</h3>
      {!data ? <Loading /> : !data.keySet
        ? <p className="small muted" style={{ margin: '-6px 0 0' }}>Not switched on. To use Yoco instead of PayFast, add your Yoco secret key in Supabase → Edge Functions → Secrets as <b>YOCO_SECRET_KEY</b>, then press Connect here.</p>
        : <>
          <p className="small" style={{ margin: '-6px 0 12px' }}>{data.connected ? '✓ Connected. Pressing Connect makes Yoco the card gateway again.' : 'Your Yoco key is set. Press Connect so Yoco can tell Umdriveni when a payment goes through.'}</p>
          <button className="btn ghost sm" onClick={connect} disabled={busy}>{busy ? 'Connecting…' : 'Connect Yoco'}</button>
        </>}
    </div>
  );
}

/** The help line: WhatsApp Business takes messages 24/7; these are the hours someone answers (shown in the apps). */
function HelpHoursPanel({ settings }: { settings: Settings }) {
  const a = useAdmin();
  const toast = useToast();
  const [days, setDays] = useState<number[]>(settings.help_days ?? [1, 2, 3, 4, 5, 6, 7]);
  const DAY = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
  async function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = Object.fromEntries(new FormData(e.currentTarget)) as Record<string, string>;
    if (!days.length) return toast('Pick at least one day', true);
    const { error } = await supabase().from('settings').update({ help_open: f.open, help_close: f.close, help_days: [...days].sort(), help_note: f.note?.trim() || null }).eq('id', 1);
    if (error) return toast(errorText(error), true);
    toast('Help line hours saved'); a.refresh();
  }
  return (
    <div className="panel"><h3>Help line hours</h3>
      <p className="small muted" style={{ margin: '-6px 0 12px' }}>Riders and drivers can WhatsApp 064 530 9892 any time, 24/7. These are the hours someone answers. The apps show &quot;answering now&quot; or when you&apos;ll reply. For 24-hour cover, set 00:00 to 23:59. Set the same hours as your WhatsApp Business away message.</p>
      <form className="stack" onSubmit={save}>
        <div className="row wrap" style={{ gap: 6 }}>{DAY.map((d, i) => (
          <label key={d} className={`chip-toggle ${days.includes(i + 1) ? 'on' : ''}`}><input type="checkbox" checked={days.includes(i + 1)} onChange={(e) => setDays(e.target.checked ? [...days, i + 1] : days.filter((x) => x !== i + 1))} />{d}</label>
        ))}</div>
        <div className="row wrap" style={{ gap: 10 }}>
          <div><label htmlFor="ho">From</label><input id="ho" className="input" type="time" name="open" defaultValue={String(settings.help_open ?? '06:00').slice(0, 5)} required /></div>
          <div><label htmlFor="hc">Until</label><input id="hc" className="input" type="time" name="close" defaultValue={String(settings.help_close ?? '22:00').slice(0, 5)} required /></div>
        </div>
        <div><label htmlFor="hn">Note shown in the apps <span className="muted">(optional)</span></label><input id="hn" className="input" name="note" maxLength={160} defaultValue={settings.help_note ?? ''} placeholder="e.g. Closed on Christmas Day" /></div>
        <div><button className="btn">Save hours</button></div>
      </form>
    </div>
  );
}

/** Auto-assign: each request goes to the nearest free driver, one at a time, with an app alert and a WhatsApp message. */
function DispatchPanel({ settings }: { settings: Settings }) {
  const a = useAdmin();
  const toast = useToast();
  const [mode, setMode] = useState(settings.dispatch_mode ?? 'auto');
  const [wa, setWa] = useState<{ status: string | null; error: string | null; at: string } | null>(null);
  useEffect(() => {
    supabase().from('ride_offers').select('whatsapp_status,whatsapp_error,offered_at').not('whatsapp_status', 'is', null).order('offered_at', { ascending: false }).limit(1)
      .then(({ data }) => { const x = (data as { whatsapp_status: string; whatsapp_error: string | null; offered_at: string }[] | null)?.[0]; if (x) setWa({ status: x.whatsapp_status, error: x.whatsapp_error, at: x.offered_at }); });
  }, []);
  // which drivers' phones will ring for a trip offer
  const [phones, setPhones] = useState<{ id: string; name: string; phones: number; real: boolean }[] | null>(null);
  useEffect(() => {
    (async () => {
      const sb = supabase();
      const [{ data: ap }, { data: ds }] = await Promise.all([
        sb.rpc('driver_alert_phones'),
        sb.from('profiles').select('id,full_name,phone,is_test').eq('role', 'driver').eq('is_active', true),
      ]);
      const n = new Map(((ap as { driver_id: string; phones: number }[] | null) ?? []).map((x) => [x.driver_id, x.phones]));
      setPhones(((ds as { id: string; full_name: string; phone: string | null; is_test: boolean }[] | null) ?? [])
        .map((d) => ({ id: d.id, name: d.full_name + (d.is_test ? ' (test)' : ''), phones: n.get(d.id) ?? 0, real: /^0[6-8]\d{8}$|^\+?27[6-8]\d{8}$/.test(String(d.phone ?? '').replace(/\s/g, '')) && !/0000/.test(String(d.phone)) }))
        .sort((a, b) => a.phones - b.phones));
    })();
  }, []);
  async function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = Object.fromEntries(new FormData(e.currentTarget)) as Record<string, string>;
    const secs = Math.round(Number(f.mins) * 60), tries = Math.round(Number(f.tries));
    if (!(secs >= 30 && secs <= 600)) return toast('Time to accept must be between half a minute and 10 minutes', true);
    if (!(tries >= 1 && tries <= 20)) return toast('Drivers to try must be 1 to 20', true);
    const chain = Number(f.chain);
    if (!(chain >= 0 && chain <= 30)) return toast('Next-trip distance must be 0 to 30 km', true);
    const { error } = await supabase().from('settings').update({ dispatch_mode: mode, offer_seconds: secs, dispatch_max_tries: tries, chain_km: chain, whatsapp_offers: f.wa === 'on', sms_offers: f.sms === 'on' }).eq('id', 1);
    if (error) return toast(errorText(error), true);
    toast('Trip assignment saved'); a.refresh();
  }
  return (
    <div className="panel"><h3>Trip assignment</h3>
      <p className="small muted" style={{ margin: '-6px 0 12px' }}>With <b>Auto-assign</b>, each new request goes to the <b>nearest free driver</b> in that town (online, car big enough, not on a trip). Their phone rings with an app alert (plus an SMS backup if their phone has no app alerts, and WhatsApp once it is connected), and they must accept in the app or pass it on. If they pass or don&apos;t answer in time, it goes to the next nearest driver. After the drivers below, or if nobody is free, it opens to all drivers and you get an alert.</p>
      <form className="stack" onSubmit={save}>
        <div className="seg2" style={{ maxWidth: 420 }}>
          <button type="button" className={mode === 'auto' ? 'on' : ''} onClick={() => setMode('auto')}>Auto-assign nearest driver</button>
          <button type="button" className={mode === 'manual' ? 'on' : ''} onClick={() => setMode('manual')}>All drivers see every request</button>
        </div>
        <div className="row wrap" style={{ gap: 10 }}>
          <div><label htmlFor="os">Time to accept (minutes)</label><input id="os" className="input" type="number" name="mins" min={0.5} max={10} step={0.5} defaultValue={(settings.offer_seconds ?? 180) / 60} style={{ width: 140 }} /></div>
          <div><label htmlFor="mt">Drivers to try before opening to all</label><input id="mt" className="input" type="number" name="tries" min={1} max={20} defaultValue={settings.dispatch_max_tries ?? 5} style={{ width: 140 }} /></div>
          <div><label htmlFor="ck">Next trip: pickup within (km of the drop-off)</label><input id="ck" className="input" type="number" name="chain" min={0} max={30} step={0.5} defaultValue={settings.chain_km ?? 3} style={{ width: 140 }} />
            <div className="tiny muted" style={{ maxWidth: 280 }}>A driver already driving a trip can be given the next one if it starts this close to where they drop off. The rider is told the driver is finishing a trip nearby. 0 = off.</div></div>
        </div>
        <label className="agree"><input type="checkbox" name="wa" defaultChecked={settings.whatsapp_offers ?? true} /> <span>Also send the driver a WhatsApp message with the trip</span></label>
        <p className="tiny muted" style={{ margin: 0 }}>WhatsApp status: {!wa ? 'no trip offered yet.' : wa.status === 'sent' ? `working (last message ${new Date(wa.at).toLocaleString('en-ZA')}).`
          : wa.status === 'not_set_up' ? 'not connected yet. Drivers still get the app alert. Add the WhatsApp Cloud API secrets in Supabase to switch it on (see the README).'
          : wa.status === 'failed' ? `last message failed: ${wa.error ?? 'unknown error'}.` : `last: ${wa.status}.`}</p>
        <label className="agree"><input type="checkbox" name="sms" defaultChecked={settings.sms_offers ?? true} /> <span>Send an SMS when the driver&apos;s phone has no app alerts on (backup)</span></label>
        <p className="tiny muted" style={{ margin: 0 }}>SMS uses BulkSMS. It stays off until the BulkSMS secrets are added in Supabase (see the README); each SMS costs about 25c to 35c.</p>
        <div><button className="btn">Save</button></div>
      </form>
      <h4 style={{ margin: '18px 0 6px' }}><Icon name="bell" size={17} /> Driver phones that ring for trips</h4>
      {!phones ? <p className="small muted">Loading…</p> : <div className="stack" style={{ gap: 4 }}>
        {phones.map((d) => <div key={d.id} className="kv"><span>{d.name}</span><b>
          {d.phones > 0 ? <span className="pill green">App alerts on · {d.phones} phone{d.phones > 1 ? 's' : ''}</span> : <span className="pill amber">No app alerts: ask them to tap Allow</span>}
          {!d.real && <span className="pill" style={{ marginLeft: 6 }}>no valid cellphone</span>}</b></div>)}
        <p className="tiny muted">Drivers switch alerts on in the driver app (they now must, before going online). On iPhone they first add Umdriveni to the Home Screen.</p>
      </div>}
    </div>
  );
}

/** Safety and payment rules: pickup PIN, Women's comfort, blocking overdue drivers. */
function SafetyPanel({ settings }: { settings: Settings }) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  async function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const days = Number(f.get('days'));
    if (!(days >= 0 && days <= 60)) return toast('Days must be 0 to 60', true);
    setBusy(true);
    const { error } = await supabase().from('settings').update({ pickup_pin: f.get('pin') === 'on', womens_comfort: f.get('women') === 'on', block_overdue_days: days }).eq('id', 1);
    setBusy(false);
    if (error) return toast(errorText(error), true);
    toast('Saved. Riders and drivers see the change the next time they open the app.');
  }
  return (
    <div className="panel"><h3>Safety and payment rules</h3>
      <form className="stack" onSubmit={save}>
        <label className="agree"><input type="checkbox" name="pin" defaultChecked={!!settings.pickup_pin} /> <span><b>Pickup PIN.</b> The rider gets a 4-digit PIN; the driver must type it to start the trip, so nobody gets into the wrong car. (Drivers need the latest app.)</span></label>
        <label className="agree"><input type="checkbox" name="women" defaultChecked={!!settings.womens_comfort} /> <span><b>Women&apos;s comfort.</b> Riders can ask for a female driver. Set each driver&apos;s gender on their page (Drivers → driver → Safety).</span></label>
        <div><label htmlFor="bd">Block drivers from going online when they owe more than the weekly minimum for more than (days)</label>
          <input id="bd" className="input" type="number" name="days" min={0} max={60} defaultValue={settings.block_overdue_days ?? 0} style={{ maxWidth: 120 }} />
          <p className="tiny muted" style={{ margin: '4px 0 0' }}>7 = blocked from the Tuesday a week after the payment day they missed. 0 = never block. Sending proof of payment unblocks them straight away.</p></div>
        <div><button className="btn" disabled={busy}>{busy ? 'Saving…' : 'Save'}</button></div>
      </form>
    </div>
  );
}

const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
/** Driver rules: daily minimum trips, automatic offline. */
function DriverRulesPanel({ settings }: { settings: Settings }) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const [days, setDays] = useState<number[]>(settings.min_trips_days ?? [1, 2, 3, 4, 5, 6, 7]);
  async function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const min = Number(f.get('min')), missed = Number(f.get('missed')), idle = Number(f.get('idle'));
    if (!(min >= 0 && min <= 30)) return toast('Minimum trips must be 0 to 30', true);
    if (!(missed >= 0 && missed <= 10)) return toast('Missed requests must be 0 to 10', true);
    if (!(idle >= 0 && idle <= 600)) return toast('Minutes must be 0 to 600', true);
    setBusy(true);
    const { error } = await supabase().from('settings').update({ min_daily_trips: min, min_trips_days: [...days].sort(), offline_after_missed: missed, offline_after_idle_min: idle }).eq('id', 1);
    setBusy(false);
    if (error) return toast(errorText(error), true);
    toast('Driver rules saved');
  }
  return (
    <div className="panel"><h3>Driver rules</h3>
      <p className="small muted" style={{ margin: '-6px 0 12px' }}>Drivers see these rules and their progress on their home screen. Set a number to 0 to switch that rule off.</p>
      <form className="stack" onSubmit={save}>
        <div><label htmlFor="mn">Trips a day we ask each driver for</label>
          <input id="mn" className="input" type="number" name="min" min={0} max={30} defaultValue={settings.min_daily_trips ?? 2} style={{ maxWidth: 120 }} />
          <div className="row wrap" style={{ gap: 6, marginTop: 8 }}>{DAYS.map((d, i) => <button type="button" key={d} className={`chip ${days.includes(i + 1) ? 'on' : ''}`} onClick={() => setDays(days.includes(i + 1) ? days.filter((x) => x !== i + 1) : [...days, i + 1])}>{d}</button>)}</div>
          <p className="tiny muted" style={{ margin: '4px 0 0' }}>A friendly request, not a rule. At 23:45 on the days chosen, a driver who did fewer gets a kind thank-you note asking for at least this many trips. No warnings, nothing happens to their account. Quiet days (fewer than 5 requests in their area) are skipped.</p></div>
        <div><label htmlFor="ms">Set a driver offline after missing this many trip requests in a row</label>
          <input id="ms" className="input" type="number" name="missed" min={0} max={10} defaultValue={settings.offline_after_missed ?? 2} style={{ maxWidth: 120 }} /></div>
        <div><label htmlFor="id">Set a driver offline when their app has been closed for (minutes)</label>
          <input id="id" className="input" type="number" name="idle" min={0} max={600} defaultValue={settings.offline_after_idle_min ?? 30} style={{ maxWidth: 120 }} />
          <p className="tiny muted" style={{ margin: '4px 0 0' }}>A driver on a trip is never set offline. They get a notification telling them why.</p></div>
        <div><button className="btn" disabled={busy}>{busy ? 'Saving…' : 'Save'}</button></div>
      </form>
    </div>
  );
}
