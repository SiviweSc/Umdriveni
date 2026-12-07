// =====================================================================
//  UMDRIVENI — rider, driver and admin web app
// =====================================================================
const { createClient, SUPABASE_URL, SUPABASE_ANON_KEY, VAPID_PUBLIC_KEY } = window.UMD;

const app = document.getElementById('app');
const configured = !SUPABASE_URL.includes('YOUR-PROJECT');
const sb = configured ? createClient(SUPABASE_URL, SUPABASE_ANON_KEY) : null;

const S = { session: null, profile: null, settings: null, view: null, cleanup: [] };
const ACTIVE = ['requested', 'accepted', 'arrived', 'in_progress'];
const STATUS_LABEL = {
  requested: 'Finding your driver', accepted: 'Driver on the way', arrived: 'Driver has arrived',
  in_progress: 'On the trip', completed: 'Trip complete', cancelled: 'Cancelled',
};
const STATUS_PILL = { requested: 'sun', accepted: 'blue', arrived: 'blue', in_progress: 'green', completed: 'green', cancelled: 'red' };

// ---------- icons (simple line icons, drawn here so the app works offline)
const I = {
  mark: `<svg class="mark" viewBox="0 0 56 56" fill="none"><path d="M28 4c-10.5 0-19 8.2-19 18.4C9 36 28 52 28 52s19-16 19-29.6C47 12.2 38.5 4 28 4Z" fill="currentColor" opacity=".14"/><path d="M28 4c-10.5 0-19 8.2-19 18.4C9 36 28 52 28 52s19-16 19-29.6C47 12.2 38.5 4 28 4Z" stroke="currentColor" stroke-width="3"/><path d="M19 27.5v-3.2l2.6-5.4a2 2 0 0 1 1.8-1.1h9.2a2 2 0 0 1 1.8 1.1l2.6 5.4v3.2a1.5 1.5 0 0 1-1.5 1.5H20.5a1.5 1.5 0 0 1-1.5-1.5Z" fill="currentColor"/><circle cx="22.8" cy="29.5" r="2.3" fill="currentColor"/><circle cx="33.2" cy="29.5" r="2.3" fill="currentColor"/><path d="M22.6 23.6h10.8l-1.7-3.6h-7.4l-1.7 3.6Z" fill="#fff"/></svg>`,
  car: `<svg viewBox="0 0 24 24" fill="currentColor"><path d="M5 17v1.5a1.5 1.5 0 0 1-3 0V12l2.2-5.5A2.5 2.5 0 0 1 6.5 5h11a2.5 2.5 0 0 1 2.3 1.5L22 12v6.5a1.5 1.5 0 0 1-3 0V17H5Zm1-6h12l-1.4-3.5a.8.8 0 0 0-.7-.5H8.1a.8.8 0 0 0-.7.5L6 11Zm1.5 4a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3Zm9 0a1.5 1.5 0 1 0 0-3 1.5 1.5 0 0 0 0 3Z"/></svg>`,
  menu: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M4 7h16M4 12h16M4 17h10"/></svg>`,
  back: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="m15 5-7 7 7 7"/></svg>`,
  locate: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linejoin="round"><path d="M3 11 21 3l-8 18-2-8-8-2Z"/></svg>`,
  search: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><circle cx="11" cy="11" r="7"/><path d="m20 20-4-4"/></svg>`,
  phone: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><path d="M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2Z"/></svg>`,
  chat: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><path d="M4 5h16v11H9l-5 4V5Z"/></svg>`,
  shield: `<svg viewBox="0 0 32 32" fill="none"><path d="M16 3 5 7v8c0 7 4.7 12 11 14 6.3-2 11-7 11-14V7L16 3Z" fill="currentColor" opacity=".18" stroke="currentColor" stroke-width="2"/><path d="m11 16 3.5 3.5L21 13" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>`,
  gift: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="8" width="18" height="4" rx="1"/><path d="M12 8v13M19 12v7a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2v-7M7.5 8a2.5 2.5 0 0 1 0-5C10 3 12 8 12 8s2-5 4.5-5a2.5 2.5 0 0 1 0 5"/></svg>`,
  party: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m4 20 4.5-12 7.5 7.5L4 20Z"/><path d="M14 4v.01M19 9v.01M20 3l-2 2M13 9c1-2 3-3 5-3"/></svg>`,
  doc: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8l-5-5Z"/><path d="M14 3v5h5M9 13h6M9 17h6"/></svg>`,
  wallet: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 7a2 2 0 0 1 2-2h12v4"/><path d="M3 7v11a2 2 0 0 0 2 2h15V9H5a2 2 0 0 1-2-2Z"/><circle cx="16.5" cy="14.5" r="1.3" fill="currentColor"/></svg>`,
  trips: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="6" cy="18" r="2.5"/><circle cx="18" cy="6" r="2.5"/><path d="M8.5 18H15a3 3 0 0 0 0-6H9a3 3 0 0 1 0-6h6.5"/></svg>`,
  admin: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="3" width="7" height="9" rx="2"/><rect x="14" y="3" width="7" height="5" rx="2"/><rect x="14" y="12" width="7" height="9" rx="2"/><rect x="3" y="16" width="7" height="5" rx="2"/></svg>`,
  wa: `<svg viewBox="0 0 24 24" fill="currentColor"><path d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2Zm0 18.2a8.2 8.2 0 0 1-4.2-1.2l-.3-.2-3 .8.8-2.9-.2-.3A8.2 8.2 0 1 1 12 20.2Zm4.5-6.1c-.2-.1-1.5-.7-1.7-.8-.2-.1-.4-.1-.6.1l-.8 1c-.1.2-.3.2-.5.1a6.7 6.7 0 0 1-3.3-2.9c-.2-.4.2-.4.7-1.3.1-.2 0-.3 0-.4l-.8-1.8c-.2-.5-.4-.4-.6-.4h-.5a1 1 0 0 0-.7.3 3 3 0 0 0-.9 2.2 5.2 5.2 0 0 0 1.1 2.7 11.9 11.9 0 0 0 4.6 4c1.7.7 2.4.8 3.2.7.5-.1 1.5-.6 1.7-1.2.2-.6.2-1.1.2-1.2-.1-.1-.2-.2-.5-.3Z"/></svg>`,
  id: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="2.5" y="5" width="19" height="14" rx="2.5"/><circle cx="8.5" cy="11" r="2.2"/><path d="M5.5 16c.6-1.6 1.7-2.3 3-2.3s2.4.7 3 2.3M14 10h4.5M14 13.5h3"/></svg>`,
  user: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><circle cx="12" cy="8" r="4"/><path d="M4 21c1.2-4 4.2-6 8-6s6.8 2 8 6"/></svg>`,
  bell: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 16V11a6 6 0 1 1 12 0v5l2 2H4l2-2Zm4 4h4"/></svg>`,
  download: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 4v11m-5-5 5 5 5-5M5 20h14"/></svg>`,
  out: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M15 4h3a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-3M10 8l-4 4 4 4M6 12h10"/></svg>`,
};
// Original welcome illustration: rolling hills, a small town and a car on the road
const WELCOME_ART = `<svg viewBox="0 0 400 330" fill="none" preserveAspectRatio="xMidYMax meet">
  <circle cx="300" cy="80" r="34" fill="#E2ECE5"/>
  <path d="M0 210c50-40 95-58 150-40s95 10 140-25 80-30 110-15v200H0Z" fill="#DCE5D8"/>
  <path d="M0 240c60-30 120-40 190-18s120 6 210-30v138H0Z" fill="#C9D8C4"/>
  <g stroke="#1F5A43" stroke-width="2.4" fill="#F7F5EF">
    <path d="M70 196v-28l18-14 18 14v28Z"/><path d="M106 196v-36h34v36Z"/><path d="M106 160l17-14 17 14"/>
    <path d="M150 196v-46h26v46Z"/><path d="M150 150l13-12 13 12"/><path d="M240 190v-30h40v30Z"/><path d="M240 160l20-16 20 16"/>
    <path d="M292 190v-22h24v22Z"/>
  </g>
  <g fill="#1F5A43"><rect x="83" y="176" width="10" height="20" rx="1"/><rect x="116" y="172" width="8" height="8"/><rect x="159" y="162" width="8" height="8"/><rect x="159" y="178" width="8" height="8"/><rect x="254" y="170" width="10" height="20"/></g>
  <path d="M-10 300c90-20 150-60 230-60s130 20 200 0" stroke="#1F5A43" stroke-width="30" stroke-linecap="round" opacity=".92"/>
  <path d="M-10 300c90-20 150-60 230-60s130 20 200 0" stroke="#F7F5EF" stroke-width="2.5" stroke-dasharray="12 12"/>
  <g transform="translate(160 214)">
    <path d="M6 30v-10l12-16h52l16 16h10a6 6 0 0 1 6 6v4a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2Z" fill="#fff" stroke="#141816" stroke-width="2.6" stroke-linejoin="round"/>
    <path d="M24 8h18v12H14Zm24 0h20l12 12H48Z" fill="#E2ECE5" stroke="#141816" stroke-width="2"/>
    <circle cx="26" cy="34" r="8" fill="#141816"/><circle cx="26" cy="34" r="3" fill="#fff"/><circle cx="82" cy="34" r="8" fill="#141816"/><circle cx="82" cy="34" r="3" fill="#fff"/>
  </g>
  <g stroke="#1F5A43" stroke-width="2" stroke-linecap="round"><path d="M340 230v-30"/><path d="M340 210l-10-8m10 2 9-9"/><path d="M40 250v-24"/><path d="M40 236l-8-7m8 1 7-7"/></g>
</svg>`;

// ---------- small helpers
const waLink = (phone, text) => `https://wa.me/${(phone || '').replace(/\D/g, '').replace(/^0/, '27')}?text=${encodeURIComponent(text)}`;
const SUPPORT_WA = '0645309892'; // Umdriveni WhatsApp Business (office)
const SUPPORT_WA_SHOW = '064 530 9892';
const helpLink = (text) => waLink(SUPPORT_WA, text || `Hi Umdriveni, I need help${S.profile?.full_name ? ` (${S.profile.full_name}, ${S.profile.phone || S.profile.email})` : ''}.`);
const supportText = (r, name, phone) => `Hi Umdriveni, I'm waiting for a ride.\n\n📍 Pickup: ${r.pickup_address}\n🏁 Drop-off: ${r.dropoff_address}\n👥 ${r.passengers || 1} passenger(s) · ${money(r.est_fare)}\n🙋 ${r.for_name || name || ''} ${r.for_phone || phone || ''}\n\nTrack: ${tripLink(r.share_token)}`;
const tripLink = (token) => `${location.origin}${location.pathname}?trip=${token}`;
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const money = (n) => 'R' + Number(n || 0).toFixed(2).replace(/\.00$/, '');
const money2 = (n) => 'R' + Number(n || 0).toFixed(2);
const when = (d) => d ? new Date(d).toLocaleString('en-ZA', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '—';
const initials = (n) => (n || '?').trim().split(/\s+/).map((w) => w[0]).slice(0, 2).join('').toUpperCase();
const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
let toastT;
function toast(msg, err = false) {
  const t = document.getElementById('toast');
  t.textContent = msg; t.className = 'show' + (err ? ' err' : '');
  clearTimeout(toastT); toastT = setTimeout(() => (t.className = ''), 3500);
}
const errMsg = (e) => (e?.message || String(e)).replace(/^.*?ERROR:\s*/, '');
function onCleanup(fn) { S.cleanup.push(fn); }
function runCleanup() { S.cleanup.splice(0).forEach((fn) => { try { fn(); } catch {} }); }
function distKm(a, b) {
  const R = 6371, dLat = (b.lat - a.lat) * Math.PI / 180, dLng = (b.lng - a.lng) * Math.PI / 180;
  const x = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * Math.PI / 180) * Math.cos(b.lat * Math.PI / 180) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(x));
}
// ---------- regions (Sterkspruit, Aliwal North…): each has a centre and radius; S.settings centre = the active region
const REGIONS = () => S.regions?.length ? S.regions : [{ id: 'sterkspruit', name: 'Sterkspruit', center_lat: +S.settings.center_lat, center_lng: +S.settings.center_lng, radius_km: +S.settings.radius_km }];
const regionCentre = (r) => ({ lat: +r.center_lat, lng: +r.center_lng });
function regionOf(p) {
  if (!p) return null;
  return REGIONS().filter((r) => distKm(regionCentre(r), p) <= +r.radius_km).sort((a, b) => distKm(regionCentre(a), p) - distKm(regionCentre(b), p))[0] || null;
}
const regionById = (id) => REGIONS().find((r) => r.id === id) || null;
const regionName = (id) => regionById(id)?.name || '—';
const areaNames = () => REGIONS().map((r) => r.name).join(' and ');
function setRegion(r) {
  if (!r) return;
  S.region = r;
  Object.assign(S.settings, { center_lat: +r.center_lat, center_lng: +r.center_lng, radius_km: +r.radius_km });
}
function inArea(p) { return !!regionOf(p); }
// search and picking stay in the rider's town (the area of the pickup / where they are)
const inMyRegion = (p) => !!p && p.lat != null && (!S.region ? inArea(p) : regionOf(p)?.id === S.region.id);
// The driver always sets off from Sterkspruit town, so the price covers town → pickup → drop-off.
const townPoint = (a) => { const r = regionOf(a) || S.region; return r ? regionCentre(r) : { lat: +S.settings.center_lat, lng: +S.settings.center_lng }; };
async function priceTrip(a, b) {
  const town = townPoint(a), near = distKm(town, a) < 0.3;
  const [q, ap] = await Promise.all([route(a, b), near ? Promise.resolve({ km: 0, min: 0 }) : route(town, a)]);
  q.approachKm = ap.km; q.approachMin = ap.min;
  q.fare = fareQuote(q.km + ap.km, q.min + ap.min);
  return q;
}
function fareQuote(km, min) {
  const s = S.settings;
  return Math.round(Math.max(+s.min_fare, +s.base_fare + s.per_km * km + s.per_min * min) + +s.booking_fee);
}

// ---------- card payments: PayFast or Yoco, whichever the admin switched on (payment_config 'card_provider')
async function fnCall(fn, body) {
  const { data, error } = await sb.functions.invoke(fn, { body });
  let msg = data?.error;
  if (error && !msg) { try { msg = (await error.context.json()).error; } catch { msg = errMsg(error); } }
  return { data, msg };
}
// card calls go to the active gateway's function ("payfast" or "yoco")
const yocoCall = (body) => fnCall(S.payFn || 'payfast', body);
async function cardsOn(force) {
  if (S.cards != null && !force) return S.cards;
  const { data: pf } = await fnCall('payfast', { action: 'status' });
  if (pf?.provider === 'payfast') { S.payFn = 'payfast'; return (S.cards = !!pf.connected); }
  if (pf?.provider === 'off') { S.payFn = 'payfast'; return (S.cards = false); }
  S.payFn = 'yoco'; // 'yoco', or no choice saved yet (Yoco was the first gateway)
  const { data } = await fnCall('yoco', { action: 'status' });
  return (S.cards = !!data?.connected);
}
/** Send the browser to the gateway's secure page. PayFast takes a signed form POST; Yoco a redirect. */
function goToGateway(data) {
  if (data?.redirectUrl) { location.href = data.redirectUrl; return true; }
  if (!data?.url || !data?.fields) return false;
  const f = document.createElement('form');
  f.method = 'POST'; f.action = data.url; f.style.display = 'none';
  for (const [k, v] of data.fields) { const i = document.createElement('input'); i.type = 'hidden'; i.name = k; i.value = v; f.appendChild(i); }
  document.body.appendChild(f); f.submit();
  return true;
}
let pfEngine = null;
const loadPayfastEngine = (src) => (pfEngine ??= new Promise((ok, fail) => {
  if (window.payfast_do_onsite_payment) return ok();
  const s = document.createElement('script'); s.src = src; s.async = true;
  s.onload = () => (window.payfast_do_onsite_payment ? ok() : fail(new Error('PayFast did not load')));
  s.onerror = () => { pfEngine = null; fail(new Error('Could not load PayFast')); };
  document.head.appendChild(s);
}));
// PayFast's window sometimes leaves its frame behind: clear anything PayFast added on top of the app
function closePayfastWindow() {
  document.querySelectorAll('iframe[src*="payfast"]').forEach((f) => {
    let el = f; while (el.parentElement && el.parentElement !== document.body) el = el.parentElement;
    if (el !== document.getElementById('app') && !el.classList?.contains('overlay')) el.remove(); else f.remove();
  });
  document.body.style.overflow = '';
}
/** After PayFast says the payment went through: a success screen for 5 seconds while the payment is confirmed. */
function paymentDone(rideId, amount, onDone) {
  closePayfastWindow();
  const o = document.createElement('div');
  o.className = 'overlay pay-done';
  o.innerHTML = `<div class="menu" style="text-align:center"><div class="pd-tick">✓</div>
    <h3 style="font-size:22px;margin-top:10px">Payment successful</h3>
    <p class="muted" style="margin:6px 0 4px;font-weight:600">${amount ? money2(amount) + ' paid by card. ' : ''}Your driver can start the trip.</p>
    <p class="tiny muted" id="pdState">Confirming with PayFast…</p>
    <div class="pd-bar"><span></span></div></div>`;
  document.body.appendChild(o);
  let paid = false, done = false;
  const check = async () => {
    const { data } = await fnCall('payfast', { action: 'verify', ride_id: rideId });
    if (data?.pay_status === 'paid' && !paid) { paid = true; const st = $('#pdState', o); if (st) st.textContent = 'Confirmed ✓'; }
  };
  check(); const poll = setInterval(check, 1500);
  const finish = () => { if (done) return; done = true; clearInterval(poll); o.remove(); closePayfastWindow(); onDone?.(paid); };
  o.onclick = finish;
  setTimeout(finish, 5000);
}
async function payByCard(rideId, btn, onDone) {
  const label = btn?.textContent || 'Pay by card';
  const reset = () => { if (btn) { btn.disabled = false; btn.textContent = label; } };
  if (btn) { btn.disabled = true; btn.textContent = 'Opening secure payment…'; }
  await cardsOn();
  const { data, msg } = await yocoCall({ action: 'checkout', ride_id: rideId, onsite: true });
  if (msg) { reset(); return toast(msg, true); }
  if (data?.test_paid) { reset(); return paymentDone(rideId, data.amount, onDone); } // QA test account: simulated card payment
  if (data?.onsite && data.uuid) {
    // PayFast Onsite: the card form opens in PayFast's secure window on top of Umdriveni; it tells us when it's done
    try { await loadPayfastEngine(data.engine); }
    catch { if (goToGateway(data.fallback)) return; reset(); return toast('Could not open PayFast. Check your connection and try again.', true); }
    window.payfast_do_onsite_payment({ uuid: data.uuid }, (result) => {
      reset();
      if (result === true) paymentDone(rideId, data.amount, onDone);
      else { closePayfastWindow(); toast('Payment cancelled. You can try again or switch to cash.', true); onDone?.(false); }
    });
    return;
  }
  if (!goToGateway(data)) { reset(); toast('Could not open the payment page', true); }
}
const payBadge = (r) => r.payment_method !== 'card' ? '' : r.pay_status === 'paid'
  ? '<span class="pill green" style="margin-left:6px">✓ Paid by card</span>' : '<span class="pill" style="margin-left:6px">Card · not paid yet</span>';

// ---------- maps
function makeMap(el, opts = {}) {
  const s = S.settings;
  // locked to the Sterkspruit service area: can't pan away or zoom out past the town
  // locked to the service areas (all regions): can't pan far away from them
  const boxes = REGIONS().map((g) => { const r = Number(g.radius_km) + 3, dLat = r / 111, dLng = r / (111 * Math.cos(g.center_lat * Math.PI / 180)); return [[+g.center_lat - dLat, +g.center_lng - dLng], [+g.center_lat + dLat, +g.center_lng + dLng]]; });
  const area = [[Math.min(...boxes.map((b) => b[0][0])), Math.min(...boxes.map((b) => b[0][1]))], [Math.max(...boxes.map((b) => b[1][0])), Math.max(...boxes.map((b) => b[1][1]))]];
  const map = L.map(el, { zoomControl: false, attributionControl: true, maxBounds: area, maxBoundsViscosity: 1, minZoom: 11 })
    .setView([s.center_lat, s.center_lng], opts.zoom || 14);
  // standard OpenStreetMap map (same as openstreetmap.org)
  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a> contributors' }).addTo(map);
  if (!opts.noZoom) L.control.zoom({ position: 'topright' }).addTo(map);
  REGIONS().forEach((g) => L.circle([g.center_lat, g.center_lng], { radius: g.radius_km * 1000, color: '#1F5A43', weight: 1.5, fillColor: '#1F5A43', fillOpacity: 0.03, dashArray: '5 7', interactive: false }).addTo(map));
  setTimeout(() => map.invalidateSize(), 100);
  onCleanup(() => map.remove());
  return map;
}
const carIcon = () => L.divIcon({ className: 'car-icon', html: I.car, iconSize: [34, 34] });
const pinIcon = (k) => L.divIcon({ className: 'pin-icon ' + k, iconSize: [20, 20] });
const ROUTE_STYLE = { color: '#1F5A43', weight: 5, opacity: 0.95, lineCap: 'round', lineJoin: 'round' };

async function route(a, b) {
  try {
    const r = await fetch(`https://router.project-osrm.org/route/v1/driving/${a.lng},${a.lat};${b.lng},${b.lat}?overview=full&geometries=geojson`);
    const j = await r.json();
    if (j.routes?.[0]) {
      const rt = j.routes[0];
      return { km: rt.distance / 1000, min: rt.duration / 60, line: rt.geometry.coordinates.map(([x, y]) => [y, x]) };
    }
  } catch {}
  const km = distKm(a, b) * 1.3; // fallback: straight line + 30%
  return { km, min: (km / 35) * 60, line: [[a.lat, a.lng], [b.lat, b.lng]] };
}
// Street / area name for a point ('' when OpenStreetMap has nothing useful there)
async function reverseGeocode(p) {
  if (window.UMD_GOOGLE) { try { const a = await window.UMD_GOOGLE.address(p); if (a) return a; } catch {} }
  try {
    const r = await fetch(`https://nominatim.openstreetmap.org/reverse?format=json&lat=${p.lat}&lon=${p.lng}&zoom=17`);
    const j = await r.json();
    const a = j.address || {};
    const road = a.road || a.amenity || a.building || a.neighbourhood;
    const area = a.village || a.hamlet || a.suburb || a.town;
    return [road, area && area !== road ? area : null].filter(Boolean).join(', ');
  } catch { return ''; }
}
// The nearest named place (shop, school, clinic…) to a point, and how far it is (km)
async function nearestPlace(p) {
  const list = await allPlaces().catch(() => []);
  let best = null, bd = Infinity;
  for (const x of list) { const d = distKm(p, x); if (d < bd) { bd = d; best = x; } }
  return best ? { place: best, km: bd } : null;
}
// A name people recognise for a pinned spot: "KFC Sterkspruit", "Near Jola Cafe", or the street
async function placeLabel(p) {
  const near = await nearestPlace(p);
  if (near && near.km < 0.04) return near.place.name;
  if (near && near.km < 0.35) return `Near ${near.place.name}`;
  const road = await reverseGeocode(p);
  if (road) return road;
  return near && near.km < 1.5 ? `${(near.km).toFixed(1)} km from ${near.place.name}` : 'Pinned spot, Sterkspruit';
}

// ---------- GPS: keep listening for a few seconds and keep the most accurate fix
// (the first fix on a phone is often 100s of metres out, especially indoors)
function locateMe(onFix, { wantAcc = 25, maxMs = 9000 } = {}) {
  return new Promise((ok, no) => {
    if (!navigator.geolocation) return no({ code: 0 });
    let best = null, lastErr = null, done = false, w = null;
    const finish = () => {
      if (done) return; done = true;
      if (w != null) navigator.geolocation.clearWatch(w); clearTimeout(t);
      best ? ok(best) : no(lastErr || { code: 3 });
    };
    const t = setTimeout(finish, maxMs);
    w = navigator.geolocation.watchPosition((pos) => {
      const f = { lat: pos.coords.latitude, lng: pos.coords.longitude, acc: Math.round(pos.coords.accuracy || 999) };
      if (!best || f.acc < best.acc) { best = f; onFix && onFix(f); }
      if (f.acc <= wantAcc) finish();
    }, (e) => { lastErr = e; if (e.code === 1 || best) finish(); }, { enableHighAccuracy: true, maximumAge: 15000, timeout: maxMs });
  });
}
const GPS_HELP = {
  1: 'Location is blocked for Umdriveni. Allow location in your browser or phone settings, or search for your pickup instead.',
  2: "Your phone can't find its location right now. Search for your pickup, or choose it on the map.",
  3: 'Finding your location took too long. Search for your pickup, or choose it on the map.',
  0: "This phone can't share its location. Search for your pickup, or choose it on the map.",
};

// ---------- frequently used spots: this rider's own (from their trips) and Sterkspruit-wide (all trips)
const cleanSpotName = (n) => (n || '').replace(/\s*\(.*\)\s*$/, '').trim();
const vagueSpot = (n) => !n || /^(pinned|finding)/i.test(n) || /^(sterkspruit|herschel|senqu|aliwal north|maletswai|walter sisulu)(,.*)?$/i.test(n.trim());
let freqCache = null;
async function getFrequentSpots(force = false) {
  if (freqCache && !force && Date.now() - freqCache.t < 10 * 60000) return freqCache;
  const [mineRes, allRes] = await Promise.all([
    sb.from('rides').select('pickup_lat,pickup_lng,pickup_address,dropoff_lat,dropoff_lng,dropoff_address,requested_at')
      .eq('rider_id', S.profile.id).neq('status', 'cancelled').order('requested_at', { ascending: false }).limit(150),
    sb.rpc('frequent_spots', { p_limit: 10 }),
  ]).catch(() => [{}, {}]);
  // group this rider's pickups and drop-offs that are within ~100 m of each other
  const groups = [];
  (mineRes?.data || []).forEach((r, i) => {
    for (const [lat, lng, name] of [[r.pickup_lat, r.pickup_lng, r.pickup_address], [r.dropoff_lat, r.dropoff_lng, r.dropoff_address]]) {
      const nm = cleanSpotName(name); if (!lat || vagueSpot(nm)) continue;
      const g = groups.find((x) => distKm(x, { lat, lng }) < 0.1);
      if (g) { g.uses++; g.names[nm] = (g.names[nm] || 0) + 1; }
      else groups.push({ lat, lng, uses: 1, last: i, names: { [nm]: 1 } });
    }
  });
  const mine = groups.filter((g) => g.uses >= 2)
    .map((g) => ({ lat: g.lat, lng: g.lng, uses: g.uses, last: g.last, name: Object.entries(g.names).sort((a, b) => b[1] - a[1])[0][0] }))
    .sort((a, b) => b.uses - a.uses || a.last - b.last).slice(0, 5);
  const here = (x) => !S.region || regionOf(x)?.id === S.region.id;
  const all = (allRes?.data || []).filter((x) => x.lat && here(x) && !vagueSpot(cleanSpotName(x.name)) && !mine.some((m) => distKm(m, x) < 0.1)).map((x) => ({ ...x, name: cleanSpotName(x.name) }));
  freqCache = { t: Date.now(), mine, all };
  return freqCache;
}
const timesText = (n) => `${n} trip${n === 1 ? '' : 's'}`;

// ---------- places this rider used before (kept on the phone only)
const RECENT_KEY = 'umd_recent_v1';
function getRecent() { try { return JSON.parse(localStorage.getItem(RECENT_KEY) || '[]'); } catch { return []; } }
function addRecent(p) {
  if (!p?.lat || !p.name || /^(pinned spot|near |finding )|^\d.* km from /i.test(p.name)) return;
  const list = getRecent().filter((x) => x.name.toLowerCase() !== p.name.toLowerCase() && distKm(x, p) > 0.05);
  list.unshift({ name: p.name, lat: p.lat, lng: p.lng, icon: p.icon || '🕘' });
  try { localStorage.setItem(RECENT_KEY, JSON.stringify(list.slice(0, 6))); } catch {}
}

// Umdriveni's own list of Sterkspruit places (managed by the admin: shops, malls, clinics…)
let placesCache = null;
async function getPlaces(force = false) {
  if (placesCache && !force) return placesCache;
  const { data } = await sb.from('places').select('*').eq('active', true).order('name');
  placesCache = data || [];
  return placesCache;
}
const normName = (t) => (t || '').toLowerCase().normalize('NFKD').replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();
function matchLocal(q, list) {
  const qq = normName(q); if (!qq) return [];
  const words = qq.split(' ');
  return list.map((p) => {
    const hay = normName(`${p.name} ${p.aliases || ''} ${p.category || ''}`), name = normName(p.name);
    const tokens = hay.split(' ');
    let score = 0;
    if (name === qq) score = 100; else if (name.startsWith(qq)) score = 85;
    else if (tokens.some((h) => h.startsWith(qq))) score = 70; else if (hay.includes(qq)) score = 60;
    else if (words.every((w) => tokens.some((h) => h.startsWith(w)))) score = 45;
    else if (words.some((w) => w.length > 2 && tokens.some((h) => h.startsWith(w) || (w.length > 4 && h.includes(w.slice(0, 4)))))) score = 20;
    if (score && p.own) score += 8; // Umdriveni's own list first
    if (score && p.popular) score += 4;
    return { p, score };
  }).filter((x) => x.score > 0).sort((a, b) => b.score - a.score)
    .map(({ p }) => ({ lat: p.lat, lng: p.lng, name: p.name, sub: p.category || '', icon: p.icon || PLACE_ICON[p.category] || '📍', local: true }));
}

// ---------- Points of interest on the map: hospitals, clinics, schools, shops… (from OpenStreetMap)
const POI_TYPES = [
  [(t) => t.amenity === 'hospital', 'Hospital', '🏥', 13],
  [(t) => ['clinic', 'doctors', 'health_post'].includes(t.amenity) || t.healthcare, 'Clinic', '🩺', 14],
  [(t) => ['school', 'college', 'university', 'kindergarten'].includes(t.amenity), 'School', '🏫', 14],
  [(t) => t.amenity === 'police', 'Police station', '👮', 14],
  [(t) => ['townhall', 'courthouse', 'social_facility', 'community_centre'].includes(t.amenity) || t.office === 'government', 'Government office', '🏛️', 15],
  [(t) => t.amenity === 'pharmacy' || t.shop === 'chemist', 'Pharmacy', '💊', 15],
  [(t) => ['bank', 'atm', 'bureau_de_change'].includes(t.amenity), 'Bank / ATM', '🏦', 15],
  [(t) => t.amenity === 'fuel', 'Filling station', '⛽', 15],
  [(t) => ['bus_station', 'taxi'].includes(t.amenity) || t.highway === 'bus_stop', 'Taxi rank', '🚕', 15],
  [(t) => t.amenity === 'post_office', 'Post office', '📮', 15],
  [(t) => t.shop === 'mall' || t.amenity === 'marketplace', 'Shopping centre', '🛍️', 14],
  [(t) => ['supermarket', 'convenience', 'wholesale'].includes(t.shop), 'Supermarket', '🛒', 15],
  [(t) => ['restaurant', 'fast_food', 'cafe', 'bar', 'pub'].includes(t.amenity), 'Restaurant / café', '🍽️', 16],
  [(t) => t.amenity === 'place_of_worship', 'Church', '⛪', 16],
  [(t) => !!t.shop, 'Shop', '🛍️', 16],
];
const PLACE_ICON = { 'Hospital': '🏥', 'Clinic / hospital': '🏥', 'Clinic': '🩺', 'School': '🏫', 'Shopping centre': '🛍️', 'Shop': '🛍️', 'Takeaway': '🍗', 'Restaurant / café': '🍽️', 'Supermarket': '🛒', 'Church': '⛪', 'Government office': '🏛️', 'Bank / ATM': '🏦', 'Taxi rank': '🚕', 'Filling station': '⛽', 'Village / area': '🏘️', 'Pharmacy': '💊', 'Police station': '👮', 'Post office': '📮', 'Hotel / guest house': '🏨', 'Car wash / garage': '🔧', 'Business': '🏢', 'Other': '📍' };
let poiCache = null;
async function getPOIs() {
  if (poiCache) return poiCache;
  try { const c = JSON.parse(localStorage.getItem('umd_pois_v1') || 'null'); if (c && Date.now() - c.t < 86400000 && c.items?.length) return (poiCache = c.items); } catch {}
  const s = S.settings, r = Number(s.radius_km) + 1, dLat = r / 111, dLng = r / (111 * Math.cos(s.center_lat * Math.PI / 180));
  const bb = [s.center_lat - dLat, s.center_lng - dLng, s.center_lat + dLat, s.center_lng + dLng].join(',');
  const q = `[out:json][timeout:25];(nwr["amenity"~"^(hospital|clinic|doctors|health_post|school|college|university|kindergarten|police|townhall|courthouse|social_facility|community_centre|pharmacy|bank|atm|fuel|bus_station|taxi|post_office|marketplace|restaurant|fast_food|cafe|bar|pub|place_of_worship)$"](${bb});nwr["shop"](${bb});nwr["healthcare"](${bb});nwr["office"="government"](${bb}););out center tags 600;`;
  let json = null;
  for (const url of ['https://overpass-api.de/api/interpreter', 'https://overpass.kumi.systems/api/interpreter']) {
    try { const res = await fetch(url, { method: 'POST', body: 'data=' + encodeURIComponent(q), headers: { 'Content-Type': 'application/x-www-form-urlencoded' } }); if (res.ok) { json = await res.json(); break; } } catch {}
  }
  const items = [];
  for (const e of json?.elements || []) {
    const t = e.tags || {}; const lat = e.lat ?? e.center?.lat, lng = e.lon ?? e.center?.lon;
    if (!lat || !t.name) continue;
    const type = POI_TYPES.find(([f]) => f(t));
    if (!type) continue;
    items.push({ name: t.name, category: type[1], icon: type[2], minZoom: type[3], lat, lng, aliases: [t.brand, t['name:en'], t.operator, t['addr:street']].filter(Boolean).join(', ') });
  }
  poiCache = items;
  try { localStorage.setItem('umd_pois_v1', JSON.stringify({ t: Date.now(), items })); } catch {}
  return items;
}
// all searchable places: Umdriveni's own list first, then OpenStreetMap places
async function allPlaces() {
  const [own, osm] = await Promise.all([getPlaces().catch(() => []), getPOIs().catch(() => [])]);
  const out = own.map((p) => ({ ...p, icon: PLACE_ICON[p.category] || '📍', minZoom: p.popular ? 13 : 15, own: true }));
  for (const p of osm) if (!out.some((o) => o.name.toLowerCase() === p.name.toLowerCase() && distKm(o, p) < 0.3)) out.push(p);
  return out;
}
// show the places on a map as small labelled icons (more appear as you zoom in); tap one to pick it
async function addPoiLayer(map, onPick) {
  const list = await allPlaces();
  const layer = L.layerGroup().addTo(map);
  const draw = () => {
    layer.clearLayers();
    const z = map.getZoom ? map.getZoom() : 15;
    list.filter((p) => z >= p.minZoom).forEach((p) => {
      const m = L.marker([p.lat, p.lng], { icon: L.divIcon({ className: 'poi' + (p.own ? ' own' : ''), html: `<span>${p.icon}</span>${z >= 16 || p.own ? `<b>${esc(p.name)}</b>` : ''}`, iconSize: [26, 26] }) }).addTo(layer);
      m.bindTooltip && m.bindTooltip(`${p.name} · ${p.category}`);
      if (onPick && m.on) m.on('click', (e) => { e.originalEvent && L.DomEvent.stopPropagation(e); onPick({ lat: p.lat, lng: p.lng, name: p.name, icon: p.icon, category: p.category }); });
    });
  };
  draw();
  if (map.on) map.on('zoomend', draw);
  return list;
}

// ---------- "Why are you cancelling?" picker
const CANCEL_REASONS = {
  rider: ['The driver is taking too long', 'I changed my plans', 'I booked by mistake', 'Wrong pickup or drop-off', 'I found other transport'],
  driver: ['The rider is not at the pickup', "I can't reach the rider", 'Problem with my car', "Can't get to the pickup (road / distance)", 'The rider asked me to cancel'],
};
function askCancelReason(who = 'rider') {
  return new Promise((done) => {
    const o = document.createElement('div');
    o.className = 'overlay';
    o.innerHTML = `<form class="menu" id="cx">
      <h3 style="font-size:20px">Why are you cancelling?</h3>
      <p class="small muted" style="margin:4px 0 12px">This helps us improve Umdriveni${who === 'rider' ? ' and lets your driver know' : ' and lets the rider know'}.</p>
      <div class="reasons">${[...CANCEL_REASONS[who], 'Other'].map((r, i) => `<label class="reason"><input type="radio" name="r" value="${esc(r)}" ${i === 0 ? '' : ''}><span>${esc(r)}</span></label>`).join('')}</div>
      <textarea class="input" name="other" rows="2" placeholder="Tell us more (optional, required for Other)" style="margin-top:10px;resize:none"></textarea>
      <button class="btn red block" style="margin-top:14px">Cancel ride</button>
      <button type="button" class="btn ghost block" style="margin-top:8px" id="keep">Keep my ride</button>
    </form>`;
    const close = (v) => { o.remove(); done(v); };
    o.onclick = (e) => { if (e.target === o) close(null); };
    document.body.appendChild(o);
    $('#keep', o).onclick = () => close(null);
    $('#cx', o).onsubmit = (e) => {
      e.preventDefault();
      const r = e.target.r.value, more = e.target.other.value.trim();
      if (!r) return toast('Please choose a reason', true);
      if (r === 'Other' && !more) return toast('Please tell us why', true);
      close(r === 'Other' ? more : more ? `${r} (${more})` : r);
    };
  });
}

// ---------- Terms acceptance
const TERMS_VERSION = '2026-12-05';

// Place search inside Sterkspruit. Local places answer instantly; OpenStreetMap / Google results come after.
async function searchLocal(q) {
  const fq = freqCache || { mine: [], all: [] };
  const list = [...fq.mine.map((r) => ({ ...r, icon: '⭐', category: 'Your frequent spot', own: true })), ...getRecent().map((r) => ({ ...r, category: 'Recent', own: true })), ...fq.all.map((r) => ({ ...r, icon: '🔥', category: 'Frequently used' })), ...(await allPlaces().catch(() => []))];
  const out = [];
  for (const x of matchLocal(q, list.filter(inMyRegion))) if (!out.some((y) => y.name.toLowerCase() === x.name.toLowerCase() && distKm(x, y) < 0.3)) out.push(x);
  return out.slice(0, 8);
}
async function searchPlaces(q) {
  const local = await searchLocal(q);
  const online = await searchOnline(q).catch(() => []);
  const out = [...local];
  for (const x of online) if (x.resolve || !out.some((y) => y.name.toLowerCase() === x.name.toLowerCase() || (y.lat && distKm(x, y) < 0.05))) out.push(x);
  return out.slice(0, 10);
}
async function searchOnline(q) {
  if (window.UMD_GOOGLE) { try { return await window.UMD_GOOGLE.search(q, S.settings); } catch (e) { console.warn('Google search failed, using OpenStreetMap', e); } }
  const s = S.settings, d = 0.15;
  const vb = [s.center_lng - d, s.center_lat + d, s.center_lng + d, s.center_lat - d].join(',');
  const nominatim = fetch(`https://nominatim.openstreetmap.org/search?format=json&limit=8&bounded=1&countrycodes=za&viewbox=${vb}&q=${encodeURIComponent(q)}`)
    .then((r) => r.json()).then((a) => a.map((x) => ({ lat: +x.lat, lng: +x.lon, name: x.display_name.split(',').slice(0, 2).join(',').trim(), sub: (x.type || '').replace(/_/g, ' '), icon: '📍' }))).catch(() => []);
  const bbox = [s.center_lng - d, s.center_lat - d, s.center_lng + d, s.center_lat + d].join(',');
  const photon = fetch(`https://photon.komoot.io/api/?q=${encodeURIComponent(q)}&lat=${s.center_lat}&lon=${s.center_lng}&bbox=${bbox}&limit=8&lang=en`)
    .then((r) => r.json()).then((j) => (j.features || []).map((f) => {
      const p = f.properties || {};
      return { lat: f.geometry.coordinates[1], lng: f.geometry.coordinates[0], name: [p.name || p.street, p.street && p.name ? p.street : null, p.district || p.locality || p.city || S.region?.name || 'Sterkspruit'].filter(Boolean).join(', '), sub: (p.osm_value || '').replace(/_/g, ' '), icon: '📍' };
    })).catch(() => []);
  const all = [...(await nominatim), ...(await photon)].filter(inMyRegion);
  const out = [];
  for (const x of all) if (!out.some((y) => y.name.toLowerCase() === x.name.toLowerCase() || distKm(x, y) < 0.05)) out.push(x);
  return out.slice(0, 8);
}

// ---------- photo upload (resized on the phone first, so uploads are small and quick)
// Low-memory resize: the phone decodes the photo straight to a small size (big camera photos
// otherwise use a lot of memory and Android Chrome may reload the page).
async function shrinkImage(file, max = 900) {
  if (file.size < 350 * 1024 && file.type === 'image/jpeg') return file; // already small
  let src = null;
  try {
    if ('createImageBitmap' in window) {
      const probe = await createImageBitmap(file, { resizeWidth: 64, resizeQuality: 'low' }).catch(() => null); // tiny decode to learn the shape
      if (probe) {
        const portrait = probe.height > probe.width; probe.close?.();
        src = await createImageBitmap(file, portrait ? { resizeHeight: max, resizeQuality: 'medium' } : { resizeWidth: max, resizeQuality: 'medium' });
      }
    }
  } catch { src = null; }
  if (!src) src = await new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => no(new Error('Could not read that photo')); i.src = URL.createObjectURL(file); });
  const w = src.width, h = src.height, k = Math.min(1, max / Math.max(w, h));
  const c = document.createElement('canvas'); c.width = Math.round(w * k); c.height = Math.round(h * k);
  c.getContext('2d').drawImage(src, 0, 0, c.width, c.height);
  if (src.close) src.close(); else if (src.src) URL.revokeObjectURL(src.src);
  const blob = await new Promise((ok) => c.toBlob(ok, 'image/jpeg', 0.8));
  c.width = c.height = 0; // free the canvas memory
  return blob;
}
async function uploadPhoto(file, kind) {
  const blob = await shrinkImage(file);
  const path = `drivers/${S.profile.id}/${kind}-${Date.now()}.jpg`;
  const { error } = await sb.storage.from('umdriveni').upload(path, blob, { contentType: 'image/jpeg', upsert: false });
  if (error) throw error;
  return sb.storage.from('umdriveni').getPublicUrl(path).data.publicUrl;
}
// private documents (driver's licence): only the driver and the admin can open them
async function uploadDoc(file, kind) {
  const isPdf = file.type === 'application/pdf';
  if (!isPdf && !file.type.startsWith('image/')) throw new Error('Use a photo or a PDF');
  if (file.size > 10 * 1024 * 1024) throw new Error('File is too big (max 10 MB)');
  const body = isPdf ? file : await shrinkImage(file, 1800);
  const path = `drivers/${S.profile.id}/${kind}-${Date.now()}.${isPdf ? 'pdf' : 'jpg'}`;
  const { error } = await sb.storage.from('umdriveni-docs').upload(path, body, { contentType: isPdf ? 'application/pdf' : 'image/jpeg', upsert: false });
  if (error) throw error;
  return path;
}
const photoOrInitials = (url, name, cls = 'avatar') => url ? `<img class="${cls} photo" src="${esc(url)}" alt="${esc(name || '')}">` : `<div class="${cls}">${esc(initials(name))}</div>`;

// ---------- car sizes
const SIZES = { small: { label: 'Small', seats: 2, eg: 'e.g. Picanto, Spark' }, medium: { label: 'Medium', seats: 4, eg: 'e.g. Corolla, Polo' }, van: { label: 'Van', seats: 6, eg: 'e.g. Avanza, Quantum' } };
const sizeFor = (n) => (n <= 2 ? 'small' : n <= 4 ? 'medium' : 'van');
const sizeText = (v) => v ? `${SIZES[v.size || 'medium'].label} · ${v.seats} seats` : '';

// ---------- phone notifications (web push)
const isIOS = /iphone|ipad|ipod/i.test(navigator.userAgent);
const isStandalone = matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
const pushSupported = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
const b64ToBytes = (b) => { const p = '='.repeat((4 - (b.length % 4)) % 4); const r = atob((b + p).replace(/-/g, '+').replace(/_/g, '/')); return Uint8Array.from([...r].map((c) => c.charCodeAt(0))); };
async function subscribePush() {
  const reg = await navigator.serviceWorker.ready;
  let sub = await reg.pushManager.getSubscription();
  if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64ToBytes(VAPID_PUBLIC_KEY) });
  const j = sub.toJSON();
  const { error } = await sb.rpc('save_push_subscription', { p_endpoint: j.endpoint, p_p256dh: j.keys.p256dh, p_auth: j.keys.auth });
  if (error) throw error;
}
async function enableNotifications() {
  if (isIOS && !isStandalone) { toast('On iPhone: tap Share → Add to Home Screen, open Umdriveni from there, then turn on notifications.'); return false; }
  if (!pushSupported) { toast('This browser does not support notifications', true); return false; }
  const perm = await Notification.requestPermission();
  if (perm !== 'granted') { toast('Notifications are blocked. Allow them in your browser settings.', true); return false; }
  try { await subscribePush(); toast('Notifications on'); return true; } catch (e) { toast('Could not turn on notifications: ' + errMsg(e), true); return false; }
}
// quietly refresh the subscription when permission was given before
function refreshPush() { if (pushSupported && Notification.permission === 'granted' && location.protocol === 'https:') subscribePush().catch(() => {}); }
const notifOn = () => pushSupported && Notification.permission === 'granted';
function notifyCard(text) {
  if (notifOn() || (pushSupported && Notification.permission === 'denied')) return '';
  if (!pushSupported && !isIOS) return '';
  return `<div class="notify-card"><span class="ic">${I.bell}</span><div class="grow"><b>Turn on notifications</b><div class="small">${text}</div></div><button class="btn sm" data-notify>Allow</button></div>`;
}
function bindNotify(root, after) { $$('[data-notify]', root).forEach((b) => (b.onclick = async () => { await enableNotifications(); after && after(); })); }



// ---------- age (riders 18+, drivers 21+)
function adultMaxDate(years) { const d = new Date(); d.setFullYear(d.getFullYear() - years); return d.toISOString().slice(0, 10); }
function ageFrom(iso) {
  const d = new Date(iso + 'T00:00:00'), t = new Date();
  let a = t.getFullYear() - d.getFullYear();
  if (t.getMonth() < d.getMonth() || (t.getMonth() === d.getMonth() && t.getDate() < d.getDate())) a--;
  return a;
}

// ---------- Umdriveni wallet (change from cash trips, refunds)
async function loadWallet() {
  const { data } = await sb.rpc('my_wallet');
  S.wallet = data?.[0] ? { balance: +data[0].balance, pending: +data[0].pending } : { balance: 0, pending: 0 };
  return S.wallet;
}
async function pendingChange() {
  const { data } = await sb.from('wallet_tx').select('*').eq('user_id', S.profile.id).eq('status', 'pending').eq('kind', 'change_credit').order('created_at', { ascending: false }).limit(3);
  return data || [];
}
// the rider confirms change a driver added to their wallet
function changeCard(tx) {
  return `<div class="change-card" data-tx="${tx.id}">
    <div class="row" style="gap:12px;align-items:flex-start"><span class="ic">${I.wallet}</span>
      <div class="grow"><b>${money2(tx.amount)} change for your wallet</b>
        <div class="small" style="margin-top:2px">${esc(tx.note || '')}. Is that right?</div></div></div>
    <div class="grid2" style="margin-top:10px"><button class="btn sm green" data-chg="yes">Yes, add it</button><button class="btn sm ghost" data-chg="no">That's not right</button></div>
  </div>`;
}
function bindChange(root, after) {
  $$('[data-tx]', root).forEach((card) => $$('[data-chg]', card).forEach((b) => (b.onclick = async () => {
    const ok = b.dataset.chg === 'yes';
    const { error } = await sb.rpc('confirm_change', { p_tx_id: card.dataset.tx, p_ok: ok });
    if (error) return toast(errMsg(error), true);
    toast(ok ? 'Added to your Umdriveni wallet' : 'Thanks — the Umdriveni office will look into it');
    await loadWallet(); after && after();
  })));
}
async function openWallet() {
  await loadWallet();
  const { data: txs } = await sb.from('wallet_tx').select('*').or(`user_id.eq.${S.profile.id}`).order('created_at', { ascending: false }).limit(30);
  const pend = (txs || []).filter((t) => t.status === 'pending' && t.kind === 'change_credit');
  const label = { change_credit: 'Change from a cash trip', ride_payment: 'Paid for a trip', refund: 'Refund', admin_adjust: 'From the Umdriveni office' };
  const o = document.createElement('div');
  o.className = 'overlay';
  o.innerHTML = `<div class="menu">
    <div class="row between"><h3 style="font-size:20px">Umdriveni wallet</h3><button class="circle green" id="wx" aria-label="Close" style="width:38px;height:38px">✕</button></div>
    <div class="wallet-hero"><div class="tiny">Balance</div><div class="n">${money2(S.wallet.balance)}</div>
      ${S.wallet.pending > 0 ? `<div class="tiny">${money2(S.wallet.pending)} waiting for you to confirm</div>` : ''}</div>
    <p class="small muted" style="margin:10px 2px">When a driver has no change for your cash, the change goes here. It's used automatically on your next trip — you choose when you book.</p>
    ${pend.map(changeCard).join('')}
    <div class="stack" style="margin-top:10px">${(txs || []).map((t) => `<div class="kv"><span>${esc(label[t.kind] || t.kind)}<div class="tiny muted">${when(t.created_at)}${t.status !== 'confirmed' ? ' · ' + t.status : ''}</div></span><b style="color:${t.amount < 0 ? 'var(--ink)' : 'var(--green)'}">${t.amount < 0 ? '−' : '+'}${money2(Math.abs(t.amount))}</b></div>`).join('') || '<p class="muted small">No wallet activity yet.</p>'}</div>
  </div>`;
  o.onclick = (e) => { if (e.target === o) o.remove(); };
  document.body.appendChild(o);
  $('#wx', o).onclick = () => o.remove();
  bindChange(o, () => { o.remove(); openWallet(); });
}

// ---------- slide to accept (the rider accepts the fare before a driver is sent)
function slideToAccept(el, text, onDone) {
  el.innerHTML = `<div class="slider" role="slider" aria-label="${esc(text)}" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0" tabindex="0">
    <span class="slider-text">${esc(text)}</span><span class="slider-knob"><svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6"/></svg></span></div>`;
  const track = $('.slider', el), knob = $('.slider-knob', el);
  let x0 = null, max = 0, x = 0, done = false;
  const set = (v) => { x = Math.max(0, Math.min(max, v)); knob.style.transform = `translateX(${x}px)`; track.style.setProperty('--p', max ? x / max : 0); track.setAttribute('aria-valuenow', Math.round(max ? (x / max) * 100 : 0)); };
  const finish = () => { done = true; track.classList.add('done'); set(max); onDone(() => { done = false; track.classList.remove('done'); set(0); }); };
  knob.onpointerdown = (e) => { if (done) return; max = track.clientWidth - knob.offsetWidth - 8; x0 = e.clientX - x; knob.setPointerCapture(e.pointerId); };
  knob.onpointermove = (e) => { if (x0 !== null) set(e.clientX - x0); };
  knob.onpointerup = knob.onpointercancel = () => { if (x0 === null) return; x0 = null; if (x >= max * 0.9) finish(); else set(0); };
  track.onkeydown = (e) => { if (!done && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); max = track.clientWidth - knob.offsetWidth - 8; finish(); } };
}


// ---------- Zi Kipani: event posters / adverts (pop-up once per person, then listed under "Zi Kipani around you")
const promoImg = (u) => (/^https?:\/\//.test(u) ? u : new URL(u, location.origin + '/').href);
const promoWhen = (p) => p.ends_at ? `Until ${new Date(p.ends_at).toLocaleString('en-ZA', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}` : '';
async function loadPromos() {
  const { data } = await sb.from('promos').select('*').order('sort', { ascending: false }).order('created_at', { ascending: false });
  S.promos = (data || []).filter((p) => (p.audience === 'all' || p.audience === S.profile?.role) && (p.min_app || 0) <= APP_V);
  document.dispatchEvent(new CustomEvent('umd:promos'));
  return S.promos;
}
function promoAct(p, action) {
  sb.rpc('promo_seen', { p_promo: p.id, p_action: action }).then(() => {}, () => {});
  try { localStorage.setItem('umd_promo_' + p.id, '1'); } catch {}
}
function promoRide(p) {
  promoAct(p, 'ride');
  if (S.view !== 'rider') { S.view = 'rider'; route_().then(() => setTimeout(() => document.dispatchEvent(new CustomEvent('umd:goto', { detail: p })), 1500)); return; }
  document.dispatchEvent(new CustomEvent('umd:goto', { detail: p }));
}
const APP_V = 34; // posters can need this app version (promos.min_app)
const isInviteLink = (u) => /^https:\/\/(www\.)?umdriveni\.app\/?\?invite=1$/.test(u || '');
function promoButtons(p) {
  return `<div class="promo-actions">
    ${p.lat != null && S.profile?.role !== 'driver' ? `<button class="btn" data-pride>${I.car}Get a ride there</button>` : ''}
    ${isInviteLink(p.cta_url) ? `<button class="btn" data-pinvite>${I.gift}${esc(p.cta_label || 'Invite friends')}</button>` : p.cta_url ? `<a class="btn ghost" data-plink href="${esc(p.cta_url)}" target="_blank" rel="noopener">${/wa\.me|whatsapp/i.test(p.cta_url) ? I.wa : ''}${esc(p.cta_label || 'More info')}</a>` : ''}
  </div>`;
}
// shows the newest poster this person hasn't seen yet — once only, even if they just close it
async function showPopupPromo() {
  if (S.popupChecked || !S.profile || S.profile.role === 'admin') return;
  S.popupChecked = true;
  let { data, error } = await sb.rpc('next_popup_v', { p_app: APP_V });
  if (error) ({ data } = await sb.rpc('next_popup'));
  const p = data?.[0];
  if (!p) return;
  try { if (localStorage.getItem('umd_promo_' + p.id)) { promoAct(p, 'seen'); return; } } catch {}
  promoAct(p, 'seen'); // counts as shown straight away, so it never pops up again
  const o = document.createElement('div');
  o.className = 'overlay promo-pop';
  o.innerHTML = `<div class="promo-card" role="dialog" aria-modal="true" aria-label="${esc(p.title)}">
    <button class="promo-x" aria-label="Close">✕</button>
    <div class="promo-tag">${p.lat == null && !p.venue_name ? 'From Umdriveni' : 'Zi Kipani · around you'}</div>
    <img src="${esc(promoImg(p.image_url))}" alt="${esc(p.title)}">
    <div class="promo-body"><b>${esc(p.title)}</b>${p.subtitle ? `<div class="small muted">${esc(p.subtitle)}</div>` : ''}${promoButtons(p)}</div>
  </div>`;
  const close = (action = 'closed') => { promoAct(p, action); o.remove(); };
  o.onclick = (e) => { if (e.target === o) close(); };
  $('.promo-x', o).onclick = () => close();
  $('[data-pride]', o) && ($('[data-pride]', o).onclick = () => { o.remove(); promoRide(p); });
  $('[data-plink]', o) && ($('[data-plink]', o).onclick = () => close('link'));
  $('[data-pinvite]', o) && ($('[data-pinvite]', o).onclick = () => { close('link'); openInvite(); });
  document.body.appendChild(o);
}
async function openZiKipani() {
  const list = S.promos || (await loadPromos());
  const o = document.createElement('div');
  o.className = 'overlay';
  o.innerHTML = `<div class="menu zk">
    <div class="row between"><div><h3 style="font-size:22px">Zi Kipani 🎉</h3><div class="small muted">What's happening around you — tap Get a ride there</div></div><button class="circle green" id="zkx" aria-label="Close" style="width:38px;height:38px">✕</button></div>
    <div class="stack" style="margin-top:14px">${list.map((p) => `<div class="zk-card" data-pid="${p.id}">
        <img src="${esc(promoImg(p.image_url))}" alt="${esc(p.title)}" loading="lazy">
        <div class="zk-body"><b>${esc(p.title)}</b>
          ${p.venue_name ? `<div class="small">📍 ${esc(p.venue_name)}${S.me && p.lat != null ? ` · ${distKm(S.me, p).toFixed(1)} km` : ''}</div>` : ''}
          ${p.subtitle ? `<div class="tiny muted">${esc(p.subtitle)}</div>` : ''}
          ${promoWhen(p) ? `<div class="tiny muted">${promoWhen(p)}</div>` : ''}
          ${promoButtons(p)}</div></div>`).join('') || '<p class="muted">Nothing on right now — check again soon.</p>'}</div>
  </div>`;
  o.onclick = (e) => { if (e.target === o) o.remove(); };
  document.body.appendChild(o);
  $('#zkx', o).onclick = () => o.remove();
  $$('[data-pid]', o).forEach((c) => {
    const p = list.find((x) => x.id === c.dataset.pid);
    $('[data-pride]', c) && ($('[data-pride]', c).onclick = () => { o.remove(); promoRide(p); });
    $('[data-plink]', c) && ($('[data-plink]', c).onclick = () => promoAct(p, 'link'));
    $('[data-pinvite]', c) && ($('[data-pinvite]', c).onclick = () => { promoAct(p, 'link'); o.remove(); openInvite(); });
    $('img', c).onclick = () => { const v = document.createElement('div'); v.className = 'overlay promo-pop'; v.innerHTML = `<div class="promo-card"><button class="promo-x" aria-label="Close">✕</button><img src="${esc(promoImg(p.image_url))}" alt="${esc(p.title)}"></div>`; v.onclick = () => v.remove(); document.body.appendChild(v); };
  });
}


// ---------- staying signed in: save the login in the phone's password manager and use it to sign back in
const canSaveLogin = () => 'PasswordCredential' in window && !!navigator.credentials;
async function rememberLogin(email, password, name) {
  if (!canSaveLogin()) return; // iPhone: Safari offers "Save Password" from the form itself
  try { await navigator.credentials.store(new PasswordCredential({ id: email, password, name: name || email })); } catch {}
}
async function signInWithSavedLogin() {
  if (!canSaveLogin()) return false;
  try {
    const c = await navigator.credentials.get({ password: true, mediation: 'silent' });
    if (!c?.password) return false;
    const { error } = await sb.auth.signInWithPassword({ email: c.id, password: c.password });
    return !error;
  } catch { return false; }
}
async function signOut() {
  try { await navigator.credentials?.preventSilentAccess(); } catch {}
  return sb.auth.signOut();
}
