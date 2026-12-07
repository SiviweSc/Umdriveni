// =====================================================================
//  DRIVER
// =====================================================================
async function renderDriver() {
  shell(`<div class="mapwrap"><div class="map" id="map"></div><aside class="sheet"><div class="sheet-body" id="sheet"></div></aside></div>`,
    'Driver', `<button class="circle" id="locBtn" aria-label="My location">${I.locate}</button>`);
  const map = makeMap($('#map'), { noZoom: true });
  $('#locBtn').onclick = () => st.me && map.setView([st.me.lat, st.me.lng], 16);
  addPoiLayer(map).catch(() => {});
  const layer = L.layerGroup().addTo(map);
  const st = { online: false, me: null, vehicle: null, trip: null, open: [], earnings: null, party: null, badges: {}, cashIn: null };
  let meMarker = null, watchId = null, lastSent = 0;

  const [{ data: v }, { data: ds }] = await Promise.all([
    sb.from('vehicles').select('*').eq('driver_id', S.profile.id).limit(1),
    sb.from('driver_status').select('*').eq('driver_id', S.profile.id).maybeSingle(),
  ]);
  st.vehicle = v?.[0] || null;
  st.online = !!ds?.online;

  const sendLocation = async (force = false) => {
    if (!st.me || (!force && Date.now() - lastSent < 10000)) return;
    lastSent = Date.now();
    await sb.rpc('set_driver_status', { p_online: st.online, p_lat: st.me.lat, p_lng: st.me.lng });
  };
  const startGps = () => {
    if (!navigator.geolocation || watchId !== null) return;
    watchId = navigator.geolocation.watchPosition((pos) => {
      st.me = { lat: pos.coords.latitude, lng: pos.coords.longitude };
      if (!meMarker) { meMarker = L.marker([st.me.lat, st.me.lng], { icon: carIcon() }).addTo(map); map.setView([st.me.lat, st.me.lng], 15); }
      else meMarker.setLatLng([st.me.lat, st.me.lng]);
      sendLocation();
    }, () => toast('Turn on location so riders can find you', true), { enableHighAccuracy: true, maximumAge: 5000 });
  };
  const stopGps = () => { if (watchId !== null) navigator.geolocation.clearWatch(watchId); watchId = null; };
  onCleanup(stopGps);
  startGps();

  const loadTrip = async () => {
    const { data } = await sb.from('rides').select('*').eq('driver_id', S.profile.id).in('status', ['accepted', 'arrived', 'in_progress']).limit(1);
    st.trip = data?.[0] || null;
    st.party = null;
    if (st.trip) { const { data: p } = await sb.rpc('ride_party', { p_ride_id: st.trip.id }); st.party = p?.[0] || null; }
  };
  const loadOpen = async () => {
    const before = new Set(st.open.map((r) => r.id));
    // only fresh requests (older ones were most likely abandoned)
    const since = new Date(Date.now() - 15 * 60000).toISOString();
    const { data } = await sb.from('rides').select('*').eq('status', 'requested').gte('requested_at', since).order('requested_at');
    st.open = data || [];
    const ids = [...st.open.map((r) => r.id), st.trip?.id].filter((id) => id && !st.badges[id]);
    await Promise.all(ids.map(async (id) => { const { data: b } = await sb.rpc('rider_badge', { p_ride_id: id }); if (b?.[0]) st.badges[id] = b[0]; }));
    if (st.online && st.open.some((r) => !before.has(r.id))) { if (navigator.vibrate) navigator.vibrate([200, 100, 200]); beep(); }
  };
  const loadEarnings = async () => {
    const since = new Date(); since.setDate(since.getDate() - 6); since.setHours(0, 0, 0, 0);
    const { data } = await sb.from('rides').select('final_fare,driver_earnings,platform_fee,completed_at,payment_method,pay_status,cash_received,change_credit').eq('driver_id', S.profile.id).eq('status', 'completed').gte('completed_at', since.toISOString());
    const today = new Date().toDateString();
    const t = (data || []).filter((r) => new Date(r.completed_at).toDateString() === today);
    const sum = (a, k) => a.reduce((s, r) => s + Number(r[k] || 0), 0);
    st.earnings = { todayTrips: t.length, today: sum(t, 'driver_earnings'), todayCash: sum(t, 'cash_received'), todayChange: sum(t, 'change_credit'),
      week: sum(data || [], 'driver_earnings'), weekTrips: (data || []).length };
    st.earnings.todayOwe = st.earnings.todayCash - st.earnings.today; // + you hand this to Umdriveni, − Umdriveni pays you
  };

  const drawMap = () => {
    layer.clearLayers();
    if (st.trip) {
      L.marker([st.trip.pickup_lat, st.trip.pickup_lng], { icon: pinIcon('a') }).addTo(layer);
      L.marker([st.trip.dropoff_lat, st.trip.dropoff_lng], { icon: pinIcon('b') }).addTo(layer);
    } else if (st.online) {
      st.open.forEach((r) => L.marker([r.pickup_lat, r.pickup_lng], { icon: pinIcon('a') }).addTo(layer).bindTooltip(money(r.est_fare)));
    }
  };

  const paint = () => {
    const el = $('#sheet'); if (!el) return;
    const e = st.earnings || {};
    if (!S.profile.onboarded && !st.profileSaved) return paintProfileForm(el);
    if (!st.vehicle || st.editCar || !S.profile.onboarded) return paintCarForm(el);
    if (!st.vehicle.is_active) {
      el.innerHTML = `<h2>Hi ${esc(S.profile.full_name.split(' ')[0] || 'driver')}</h2><div class="notice" style="margin-top:14px">Your car (${esc(st.vehicle.plate)}) has been taken off the road by the Umdriveni office. Contact them to get back on the road.</div>`;
      return;
    }
    if (st.trip) return paintTrip(el);
    el.innerHTML = `
      <div class="row between"><h2>Hi ${esc(S.profile.full_name.split(' ')[0] || 'driver')}</h2><span class="plate">${esc(st.vehicle.plate)}</span></div>
      <p class="muted small">${esc(st.vehicle.color)} ${esc(st.vehicle.make)} ${esc(st.vehicle.model)} · ${sizeText(st.vehicle)} · <button class="link small" id="editCar">Edit car</button></p>
      ${notifyCard('Get an alert for every new ride request, even when the app is closed.')}
      <button class="big-toggle ${st.online ? 'on' : 'off'}" id="tog" style="margin-top:12px">${st.online ? 'Go offline' : 'Go online'}</button>
      <div class="grid2" style="margin-top:14px">
        <div class="stat"><div class="tiny muted">Today (${e.todayTrips || 0} trips)</div><div class="n" style="font-size:22px">${money2(e.today)}</div></div>
        <div class="stat"><div class="tiny muted">Last 7 days (${e.weekTrips || 0})</div><div class="n" style="font-size:22px">${money2(e.week)}</div></div>
      </div>
      ${e.todayTrips ? `<p class="tiny muted" style="margin-top:8px">Cash you kept today ${money2(e.todayCash)}${e.todayChange ? ` (incl. ${money2(e.todayChange)} wallet change)` : ''} · ${e.todayOwe >= 0 ? `hand over to Umdriveni <b>${money2(e.todayOwe)}</b>` : `Umdriveni owes you <b>${money2(-e.todayOwe)}</b>`}</p>` : ''}
      ${st.cardWait ? `<div class="notice" style="margin-top:12px" id="cardWait">${st.cardWait.pay_status === 'paid'
        ? `<b>✓ Card payment received</b> · ${money(st.cardWait.paid_amount ?? st.cardWait.final_fare)} for ${esc(st.cardWait.pickup_address)} <button class="link small" id="cwOk">OK</button>`
        : `<b>Waiting for card payment</b> · ${money(st.cardWait.final_fare)} from the rider. If their card doesn't work, take cash. <button class="link small" id="cwCheck">Check</button> · <button class="link small" id="cwOk">Dismiss</button>`}</div>` : ''}
      <h3 style="margin-top:20px;font-size:18px">${st.online ? `Ride requests (${st.open.length})` : 'You are offline'}</h3>
      <div class="stack" style="margin-top:10px">
        ${!st.online ? '<p class="muted small">Go online to start receiving ride requests.</p>' :
          st.open.length ? st.open.map((r) => `
          <div class="req">
            <div class="row between"><b style="font-size:20px">${money(r.est_fare)}</b><span class="small muted">${st.me ? distKm(st.me, { lat: r.pickup_lat, lng: r.pickup_lng }).toFixed(1) + ' km away' : ''}</span></div>
            <div class="small" style="margin-top:6px"><span class="pin a" style="display:inline-block;width:8px;height:8px;border-radius:50%;background:var(--green)"></span> ${esc(r.pickup_address)}</div>
            <div class="small"><span style="display:inline-block;width:8px;height:8px;background:var(--ink)"></span> ${esc(r.dropoff_address)}</div>
            ${st.badges[r.id] ? `<div class="row" style="gap:10px;margin-top:8px">${photoOrInitials(st.badges[r.id].photo, st.badges[r.id].first_name, 'avatar sm')}<div class="tiny"><b>${esc(st.badges[r.id].first_name || 'Rider')}</b><br>${badgeLine(st.badges[r.id])}</div></div>` : ''}
            ${r.for_name ? `<div class="tiny" style="margin-top:4px;font-weight:700;color:var(--green)">For ${esc(r.for_name)}</div>` : ''}
            <div class="tiny muted" style="margin-top:4px">${r.passengers || 1} passenger${(r.passengers || 1) > 1 ? 's' : ''} · ${Number(r.est_distance_km).toFixed(1)} km trip${+r.approach_km >= 0.5 ? ` + ${Number(r.approach_km).toFixed(1)} km from town` : ''} · requested ${when(r.requested_at)}</div>
            <button class="btn sun block" style="margin-top:10px" data-accept="${r.id}">Accept</button>
          </div>`).join('') : '<p class="muted small">Waiting for requests… keep this page open.</p>'}
      </div>`;
    $('#editCar', el).onclick = () => { st.editCar = true; paint(); };
    bindNotify(el, paint);
    $('#cwOk', el) && ($('#cwOk', el).onclick = () => { st.cardWait = null; paint(); });
    $('#cwCheck', el) && ($('#cwCheck', el).onclick = async () => {
      const { data } = await yocoCall({ action: 'verify', ride_id: st.cardWait.id });
      if (data?.pay_status) st.cardWait = { ...st.cardWait, ...data };
      toast(data?.pay_status === 'paid' ? 'Card payment received' : 'Not paid yet', data?.pay_status !== 'paid'); paint();
    });
    $('#tog', el).onclick = async () => {
      if (!st.online && !notifOn() && pushSupported && Notification.permission === 'default') await enableNotifications();
      st.online = !st.online;
      if (st.online) startGps();
      const { error } = await sb.rpc('set_driver_status', { p_online: st.online, p_lat: st.me?.lat ?? null, p_lng: st.me?.lng ?? null });
      if (error) { st.online = !st.online; return toast(errMsg(error), true); }
      toast(st.online ? 'You are online' : 'You are offline');
      await loadOpen(); paint(); drawMap();
    };
    $$('[data-accept]', el).forEach((b) => (b.onclick = async () => {
      b.disabled = true;
      const { error } = await sb.rpc('accept_ride', { p_ride_id: b.dataset.accept });
      if (error) { toast(errMsg(error), true); await loadOpen(); return paint(); }
      toast('Ride accepted — head to pickup'); await loadTrip(); paint(); drawMap(); sendLocation(true);
    }));
  };

  const paintProfileForm = (el) => {
    const p = S.profile; let photo = p.avatar_url || ''; let lic = p.license_path || '';
    const draft = (() => { try { return JSON.parse(sessionStorage.getItem('umd_prof') || '{}'); } catch { return {}; } })();
    const today = new Date().toISOString().slice(0, 10);
    el.innerHTML = `
      <span class="pill green">Step 2 of 3</span>
      <h2 style="margin-top:8px">Your driver profile</h2>
      <p class="muted small" style="margin:6px 0 14px">Add your photo and driver's licence. Riders see your name and photo so they know who's picking them up.</p>
      <form id="profForm">
        <label class="photo-pick">
          <span id="pPrev">${photoOrInitials(photo, p.full_name, 'avatar xl')}</span>
          <span><b>${photo ? 'Change photo' : 'Add a clear face photo'}</b><span class="tiny muted" style="display:block">Take a selfie or choose a picture</span></span>
          <input type="file" accept="image/*" id="pFile" hidden>
        </label>
        <label class="photo-pick" style="margin-top:12px">
          <span id="lPrev" class="doc-icon ${lic ? 'done' : ''}">${lic ? '✓' : I.id}</span>
          <span><b>${lic ? 'Licence uploaded · change' : "Upload your driver's licence"}</b><span class="tiny muted" style="display:block">Clear photo of the licence card (or PDF). Only the Umdriveni office can see it.</span></span>
          <input type="file" accept="image/*,application/pdf" id="lFile" hidden>
        </label>
        <div class="field" style="margin-top:12px"><label>Licence expiry date</label><input class="input" type="date" name="license_expiry" required min="${today}" value="${esc(draft.license_expiry || p.license_expiry || '')}"></div>
        <div class="field"><label>Full name</label><input class="input" name="full_name" required value="${esc(draft.full_name || p.full_name || '')}"></div>
        <div class="field"><label>Cellphone number</label><input class="input" name="phone" type="tel" required value="${esc(draft.phone || p.phone || '')}"></div>
        <p class="tiny muted" style="margin:-4px 2px 12px">Tip: if the photo doesn't upload, choose an existing picture from your gallery instead of the camera.</p>
        <button class="btn block">Next: add your car</button>
      </form>`;
    $('#pFile', el).onchange = async (e) => {
      const f = e.target.files[0]; if (!f) return;
      $('#pPrev', el).innerHTML = '<div class="avatar xl">…</div>';
      try {
        photo = await uploadPhoto(f, 'avatar'); $('#pPrev', el).innerHTML = photoOrInitials(photo, '', 'avatar xl');
        await sb.from('profiles').update({ avatar_url: photo }).eq('id', p.id); S.profile.avatar_url = photo; // saved straight away
      }
      catch (err) { toast('Photo upload failed: ' + errMsg(err), true); $('#pPrev', el).innerHTML = photoOrInitials('', p.full_name, 'avatar xl'); }
    };
    $('#lFile', el).onchange = async (e) => {
      const f = e.target.files[0]; if (!f) return;
      const box = $('#lPrev', el); box.className = 'doc-icon'; box.textContent = '…';
      try {
        lic = await uploadDoc(f, 'licence'); box.className = 'doc-icon done'; box.textContent = '✓'; box.nextElementSibling.querySelector('b').textContent = 'Licence uploaded · change';
        await sb.from('profiles').update({ license_path: lic }).eq('id', p.id); S.profile.license_path = lic; // saved straight away
      }
      catch (err) { toast('Licence upload failed: ' + errMsg(err), true); box.innerHTML = I.id; }
    };
    $('#profForm', el).oninput = () => { try { sessionStorage.setItem('umd_prof', JSON.stringify(Object.fromEntries(new FormData($('#profForm', el))))); } catch {} };
    $('#profForm', el).onsubmit = async (e) => {
      e.preventDefault();
      if (!photo) return toast('Please add your photo', true);
      if (!lic) return toast("Please upload your driver's licence", true);
      const f = Object.fromEntries(new FormData(e.target));
      if (!f.license_expiry || f.license_expiry < today) return toast('Your licence has expired. Please renew it first.', true);
      const upd = { full_name: f.full_name.trim(), phone: f.phone.trim(), avatar_url: photo, license_path: lic, license_expiry: f.license_expiry };
      const { error } = await sb.from('profiles').update(upd).eq('id', p.id);
      if (error) return toast(errMsg(error), true);
      Object.assign(S.profile, upd);
      try { sessionStorage.removeItem('umd_prof'); } catch {}
      st.profileSaved = true; paint();
    };
  };
  const paintCarForm = (el) => {
    const v = st.vehicle || {}; let size = v.size || 'medium';
    let carPhoto = v.photo_url || (() => { try { return sessionStorage.getItem('umd_carphoto') || ''; } catch { return ''; } })();
    const onboarding = !S.profile.onboarded;
    el.innerHTML = `
      ${onboarding ? '<span class="pill green">Step 3 of 3</span>' : ''}
      <h2 style="margin-top:${onboarding ? 8 : 0}px">${st.vehicle && !onboarding ? 'Edit your car' : 'Your car'}</h2>
      <p class="muted small" style="margin:6px 0 14px">${onboarding ? 'Add the car you drive. Riders see the photo, colour and number plate.' : 'Riders see these details when you pick them up.'}</p>
      <form id="carForm">
        <label class="photo-pick car">
          <span id="cPrev">${carPhoto ? `<img class="car-photo" src="${esc(carPhoto)}" alt="Car">` : `<span class="car-photo empty">${I.car}</span>`}</span>
          <span><b>${carPhoto ? 'Change car photo' : 'Add a photo of your car'}</b><span class="tiny muted" style="display:block">Side view with the number plate visible</span></span>
          <input type="file" accept="image/*" id="cFile" hidden>
        </label>
        <div style="height:12px"></div>
        <label>Car size</label>
        <div class="sizes">${Object.entries(SIZES).map(([k, s]) => `<button type="button" class="size ${k === size ? 'on' : ''}" data-size="${k}">${I.car}<b>${s.label}</b><span>${s.seats} passengers</span><small>${s.eg}</small></button>`).join('')}</div>
        <div class="grid2" style="margin-top:14px">
          <div class="field"><label>Make</label><input class="input" name="make" required placeholder="Toyota" value="${esc(v.make || '')}"></div>
          <div class="field"><label>Model</label><input class="input" name="model" required placeholder="Corolla" value="${esc(v.model || '')}"></div>
          <div class="field"><label>Colour</label><input class="input" name="color" placeholder="White" value="${esc(v.color || '')}"></div>
          <div class="field"><label>Number plate</label><input class="input" name="plate" required placeholder="ABC 123 EC" autocapitalize="characters" value="${esc(v.plate || '')}"></div>
        </div>
        <button class="btn block">${onboarding ? 'Finish setup' : st.vehicle ? 'Save car' : 'Add car'}</button>
        ${st.vehicle && !onboarding ? '<button type="button" class="btn ghost block" style="margin-top:10px" id="cancelCar">Cancel</button>' : ''}
      </form>`;
    $('#cFile', el).onchange = async (e) => {
      const f = e.target.files[0]; if (!f) return;
      $('#cPrev', el).innerHTML = '<span class="car-photo empty">…</span>';
      try {
        carPhoto = await uploadPhoto(f, 'car'); $('#cPrev', el).innerHTML = `<img class="car-photo" src="${esc(carPhoto)}" alt="Car">`;
        try { sessionStorage.setItem('umd_carphoto', carPhoto); } catch {}
        if (st.vehicle) await sb.rpc('set_my_car_photo', { p_url: carPhoto });
      }
      catch (err) { toast('Photo upload failed: ' + errMsg(err), true); $('#cPrev', el).innerHTML = `<span class="car-photo empty">${I.car}</span>`; }
    };
    $$('[data-size]', el).forEach((b) => (b.onclick = () => { size = b.dataset.size; $$('[data-size]', el).forEach((x) => x.classList.toggle('on', x === b)); }));
    $('#cancelCar', el) && ($('#cancelCar', el).onclick = () => { st.editCar = false; paint(); });
    $('#carForm', el).onsubmit = async (e) => {
      e.preventDefault();
      if (!carPhoto) return toast('Please add a photo of your car', true);
      const f = Object.fromEntries(new FormData(e.target));
      const btn = e.target.querySelector('.btn'); btn.disabled = true;
      const { data, error } = await sb.rpc('register_my_vehicle', { p_make: f.make, p_model: f.model, p_color: f.color, p_plate: f.plate, p_size: size });
      btn.disabled = false;
      if (error) return toast(errMsg(error), true);
      await sb.rpc('set_my_car_photo', { p_url: carPhoto }); data.photo_url = carPhoto;
      try { sessionStorage.removeItem('umd_carphoto'); } catch {}
      if (!S.profile.onboarded) { await sb.from('profiles').update({ onboarded: true }).eq('id', S.profile.id); S.profile.onboarded = true; toast('All set! You can go online now.'); }
      else toast('Car saved');
      st.vehicle = data; st.editCar = false; await loadOpen(); paint();
    };
  };
  const paintTrip = (el) => {
    const r = st.trip, p = st.party || {};
    const target = r.status === 'in_progress' ? { lat: r.dropoff_lat, lng: r.dropoff_lng } : { lat: r.pickup_lat, lng: r.pickup_lng };
    const nav = `https://www.google.com/maps/dir/?api=1&destination=${target.lat},${target.lng}&travelmode=driving`;
    const w = (+r.wallet_applied || 0) + (+r.discount_amount || 0), due = Math.max(0, r.est_fare - w); // Umdriveni pays the driver any discount
    const cardPending = r.payment_method === 'card' && due > 0 && r.pay_status !== 'paid';
    const cash = r.payment_method === 'cash' && due > 0;
    const cashIn = st.cashIn ?? due, change = Math.max(0, Math.round((cashIn - due) * 100) / 100);
    const payBox = r.status === 'in_progress' ? '' : !due
      ? `<div class="pay-panel ok">${I.shield}<div><b>Paid from the rider's wallet</b><div class="small">Nothing to collect.</div></div></div>`
      : r.payment_method === 'card'
        ? (r.pay_status === 'paid'
          ? `<div class="pay-panel ok">${I.shield}<div><b>Paid by card ✓ ${money(r.paid_amount ?? due)}</b><div class="small">Don't take cash for this trip.</div></div></div>`
          : `<div class="pay-panel due">${I.wallet}<div class="grow"><b>Waiting for card payment · ${money(due)}</b><div class="small">The rider pays in their app. You can start once it's paid. If their card doesn't work, they can switch to cash.</div>
              <button class="link small" id="chk" style="margin-top:6px">Check payment</button></div></div>`)
        : `<div class="pay-panel ${r.status === 'arrived' ? 'due' : ''}">${I.wallet}<div class="grow"><b>Collect ${money(due)} cash before you start</b>
            ${w ? `<div class="tiny">${money2(w)} already paid from the rider's wallet.</div>` : ''}
            ${r.status === 'arrived' ? `<div class="small" style="margin-top:8px;font-weight:700">Cash you received</div>
            <div class="cash-row"><span class="r">R</span><input class="input" id="cashIn" type="number" inputmode="decimal" min="${due}" step="1" value="${cashIn}"></div>
            <div class="chips" style="margin-top:6px">${[...new Set([due, 50, 100, 200].filter((n) => n >= due))].slice(0, 4).map((n) => `<button data-cash="${n}" class="${+cashIn === n ? 'on' : ''}">${n === due ? 'Exact' : 'R' + n}</button>`).join('')}</div>
            ${change > 0 ? `<div class="notice" style="margin-top:8px">No change? <b>${money2(change)}</b> goes to the rider's Umdriveni wallet (they confirm it). You keep the cash, so it's added to what you hand over to Umdriveni. Give change in cash if you can.</div>` : ''}` : ''}
          </div></div>`;
    const next = r.status === 'accepted' ? ['arrived', "I've arrived"] : r.status === 'arrived' ? ['start', due && r.payment_method === 'cash' ? `Cash received · Start trip` : 'Start trip'] : ['completed', 'Complete trip'];
    el.innerHTML = `
      <span class="pill ${STATUS_PILL[r.status]}"><span class="dot"></span>${r.status === 'accepted' ? 'Go to pickup' : r.status === 'arrived' ? 'Waiting for rider' : 'Trip in progress'}</span>
      <div class="driver-card" style="margin-top:14px">${photoOrInitials(r.for_name ? '' : p.rider_photo, p.for_name || p.rider_name)}
        <div class="grow"><b>${esc(p.for_name || p.rider_name || 'Rider')}</b><div class="small muted">${esc(p.for_phone || p.rider_phone || '')}</div>
          ${p.for_name ? `<div class="tiny muted" style="margin-top:2px">Booked by ${esc(p.rider_name)} · ${esc(p.rider_phone || '')}</div>` : ''}
          ${st.badges[r.id] ? `<div class="tiny" style="margin-top:3px">${badgeLine(st.badges[r.id])}</div>` : ''}</div>
        ${(p.for_phone || p.rider_phone) ? `<a class="circle green" href="tel:${esc(p.for_phone || p.rider_phone)}" aria-label="Call passenger">${I.phone}</a><a class="circle green" href="sms:${esc(p.for_phone || p.rider_phone)}" aria-label="Message passenger">${I.chat}</a>` : ''}</div>
      ${p.rider_photo && !r.for_name ? '<p class="tiny muted" style="margin:6px 2px 0">Check the rider matches their photo before they get in.</p>' : ''}
      <div style="margin-top:14px">
        <div class="kv"><span>Pickup</span><b>${esc(r.pickup_address)}</b></div>
        <div class="kv"><span>Drop-off</span><b>${esc(r.dropoff_address)}</b></div>
        <div class="kv"><span>Passengers</span><b>${r.passengers || 1}</b></div>
        <div class="kv"><span>Fare (fixed, paid upfront)</span><b>${money(r.est_fare)}</b></div>
      </div>
      ${payBox}
      <a class="btn ghost block" style="margin-top:14px" href="${nav}" target="_blank" rel="noopener">Navigate to ${r.status === 'in_progress' ? 'drop-off' : 'pickup'}</a>
      <button class="btn ${next[0] === 'completed' ? 'green' : 'sun'} block" style="margin-top:10px" id="next" ${next[0] === 'start' && cardPending ? 'disabled' : ''}>${next[1]}</button>
      ${r.status !== 'in_progress' ? `<button class="btn ghost block" style="margin-top:10px;color:var(--red)" id="cancel">${r.status === 'arrived' ? 'Rider didn\'t show up / cancel' : 'Cancel trip'}</button>` : ''}`;
    $('#cashIn', el) && ($('#cashIn', el).oninput = (e) => { st.cashIn = +e.target.value || 0; clearTimeout(st.cashT); st.cashT = setTimeout(() => { paint(); const i = $('#cashIn'); if (i) { i.focus(); i.setSelectionRange?.(99, 99); } }, 500); });
    $$('[data-cash]', el).forEach((b) => (b.onclick = () => { st.cashIn = +b.dataset.cash; paint(); }));
    $('#chk', el) && ($('#chk', el).onclick = async () => {
      const { data } = await yocoCall({ action: 'verify', ride_id: r.id });
      if (data?.pay_status) Object.assign(st.trip, data);
      toast(data?.pay_status === 'paid' ? 'Card payment received' : 'Not paid yet', data?.pay_status !== 'paid'); paint();
    });
    $('#next', el).onclick = async (ev) => {
      ev.target.disabled = true;
      let res;
      if (next[0] === 'start') {
        if (cash && (st.cashIn ?? due) < due) { ev.target.disabled = false; return toast(`Collect at least ${money(due)} before starting`, true); }
        if (cash && !confirm(`You received ${money2(st.cashIn ?? due)} cash for a ${money(due)} fare${change > 0 ? `.\n\n${money2(change)} change will go to the rider's Umdriveni wallet` : ''}.\n\nStart the trip?`)) { ev.target.disabled = false; return; }
        res = await sb.rpc('start_trip', { p_ride_id: r.id, p_cash_received: cash ? (st.cashIn ?? due) : null });
      } else res = await sb.rpc('advance_ride', { p_ride_id: r.id, p_status: next[0] });
      const { data, error } = res;
      if (error) { ev.target.disabled = false; return toast(errMsg(error), true); }
      st.cashIn = null;
      if (data.status === 'completed') {
        toast(`Trip complete — you earned ${money2(data.driver_earnings)}`);
        st.trip = null; await Promise.all([loadOpen(), loadEarnings()]);
        paint(); drawMap();
        return rateRider(data.id, p.rider_name);
      }
      if (data.status === 'in_progress') toast(data.change_credit > 0 ? `Trip started · ${money2(data.change_credit)} change sent to the rider's wallet` : 'Trip started');
      st.trip = data;
      paint(); drawMap();
    };
    $('#cancel', el) && ($('#cancel', el).onclick = async () => {
      const reason = await askCancelReason('driver');
      if (!reason) return;
      const { error } = await sb.rpc('cancel_ride', { p_ride_id: r.id, p_reason: reason });
      if (error) return toast(errMsg(error), true);
      const waited = r.status === 'arrived';
      st.trip = null; st.cashIn = null; await loadOpen(); paint(); drawMap();
      if (waited) rateRider(r.id, p.rider_name, true);
    });
  };
  const badgeLine = (b) => [
    b.rating ? `<span style="color:#B7791F;font-weight:800">★ ${b.rating}</span> (${b.ratings})` : '<span class="muted">New rider</span>',
    b.trips ? `${b.trips} trip${b.trips > 1 ? 's' : ''}` : '',
    b.no_shows ? `<span style="color:#B3261E;font-weight:800">${b.no_shows} no-show${b.no_shows > 1 ? 's' : ''}</span>` : '',
  ].filter(Boolean).join(' · ');
  // the driver rates the rider after a trip, or after a no-show
  const rateRider = (rideId, name, noShow = false) => {
    let stars = noShow ? 1 : 5, flag = noShow ? 'no_show' : null;
    const o = document.createElement('div'); o.className = 'overlay';
    const draw = () => {
      o.innerHTML = `<div class="menu">
        <h3 style="font-size:20px">${noShow ? 'What happened?' : `Rate ${esc((name || 'the rider').split(' ')[0])}`}</h3>
        <p class="small muted" style="margin:4px 0 12px">Ratings help other drivers know who is serious about their ride.</p>
        <div class="stars">${[1, 2, 3, 4, 5].map((n) => `<button data-s="${n}" class="${stars >= n ? 'on' : ''}" aria-label="${n} star${n > 1 ? 's' : ''}">★</button>`).join('')}</div>
        <div class="chips" style="margin-top:12px">${[['no_show', 'Didn\'t show up'], ['not_serious', 'Not a real request / testing'], ['rude', 'Rude or unsafe'], ['other', 'Other problem']].map(([k, l]) => `<button data-f="${k}" class="${flag === k ? 'on' : ''}">${l}</button>`).join('')}</div>
        <button class="btn block" style="margin-top:16px" id="rs">Save rating</button>
        <button class="btn ghost block" style="margin-top:8px" id="rk">Skip</button></div>`;
      $$('[data-s]', o).forEach((b) => (b.onclick = () => { stars = +b.dataset.s; draw(); }));
      $$('[data-f]', o).forEach((b) => (b.onclick = () => { flag = flag === b.dataset.f ? null : b.dataset.f; draw(); }));
      $('#rk', o).onclick = () => o.remove();
      $('#rs', o).onclick = async () => {
        const { error } = await sb.rpc('rate_rider', { p_ride_id: rideId, p_rating: stars, p_flag: flag });
        if (error) return toast(errMsg(error), true);
        o.remove(); toast('Thanks — rating saved');
      };
    };
    draw(); document.body.appendChild(o);
  };

  // realtime: new requests, rider cancellations
  const chan = sb.channel('driver-feed')
    .on('postgres_changes', { event: '*', schema: 'public', table: 'rides' }, async (p) => {
      if (st.cardWait && p.new?.id === st.cardWait.id && p.new.pay_status !== st.cardWait.pay_status) {
        st.cardWait = { ...st.cardWait, ...p.new };
        if (p.new.pay_status === 'paid') { if (navigator.vibrate) navigator.vibrate([100, 60, 100]); toast(`Card payment received: ${money(p.new.paid_amount ?? p.new.final_fare)}`); loadEarnings(); }
      }
      if (st.trip && p.new?.id === st.trip.id && p.new.status !== 'cancelled') {
        if (p.new.pay_status === 'paid' && st.trip.pay_status !== 'paid') { if (navigator.vibrate) navigator.vibrate([100, 60, 100]); toast(`Card payment received: ${money(p.new.paid_amount ?? p.new.est_fare)} — you can start the trip`); }
        if (p.new.payment_method !== st.trip.payment_method && p.new.payment_method === 'cash') toast('The rider switched to cash');
        st.trip = { ...st.trip, ...p.new };
      }
      if (st.trip && p.new?.id === st.trip.id && p.new.status === 'cancelled') { toast('The rider cancelled this trip' + (p.new.cancel_reason ? `: ${p.new.cancel_reason}` : ''), true); st.trip = null; }
      await loadOpen(); paint(); drawMap();
    }).subscribe();
  onCleanup(() => sb.removeChannel(chan));
  const iv = setInterval(async () => { await Promise.all([loadOpen(), st.trip ? loadTrip() : null]); paint(); drawMap(); sendLocation(true); }, 15000);
  onCleanup(() => clearInterval(iv));

  await Promise.all([loadTrip(), loadOpen(), loadEarnings()]);
  paint(); drawMap();
}

function beep() {
  try {
    const ctx = new (window.AudioContext || window.webkitAudioContext)();
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.frequency.value = 880; o.connect(g); g.connect(ctx.destination); g.gain.value = 0.15;
    o.start(); o.stop(ctx.currentTime + 0.25);
  } catch {}
}

