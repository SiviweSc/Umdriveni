// =====================================================================
//  SHARED TRIP PAGE  (?trip=<link code>) — opens from WhatsApp, no sign-in
// =====================================================================
async function renderTrip(token) {
  runCleanup();
  app.innerHTML = `<div class="shell">
      <div class="float-top">
        <span style="width:44px"></span>
        <div class="title-chip">${I.mark.replace('class="mark"', 'class="mark sm"')}Live trip</div>
        <span style="width:44px"></span>
      </div>
      <div class="mapwrap"><div class="map" id="map"></div><aside class="sheet"><div class="sheet-body" id="sheet"><p class="muted">Loading trip…</p></div></aside></div>
    </div>`;
  const map = makeMap($('#map'), { noZoom: true });
  const layer = L.layerGroup().addTo(map);
  let car = null, fitted = false, last = '';

  const steps = { requested: 0, accepted: 1, arrived: 2, in_progress: 3, completed: 4 };
  const head = {
    requested: 'Finding a driver…', accepted: 'Driver on the way', arrived: 'Driver has arrived',
    in_progress: 'On the way to drop-off', completed: 'Arrived safely', cancelled: 'Ride cancelled',
  };

  const load = async () => {
    const { data, error } = await sb.rpc('trip_status', { p_token: token });
    const t = data?.[0];
    const el = $('#sheet'); if (!el) return;
    if (error || !t) {
      el.innerHTML = `<h2>Trip not found</h2><p class="muted" style="margin-top:8px">This trip link has expired or is not valid. Trip links work for 24 hours.</p>`;
      return;
    }
    // map
    if (!fitted) {
      L.marker([t.pickup_lat, t.pickup_lng], { icon: pinIcon('a') }).addTo(layer);
      L.marker([t.dropoff_lat, t.dropoff_lng], { icon: pinIcon('b') }).addTo(layer);
      route({ lat: t.pickup_lat, lng: t.pickup_lng }, { lat: t.dropoff_lat, lng: t.dropoff_lng }).then((q) => {
        const pl = L.polyline(q.line, ROUTE_STYLE).addTo(layer);
        const mobile = innerWidth <= 760;
        map.fitBounds(pl.getBounds(), mobile ? { paddingTopLeft: [40, 90], paddingBottomRight: [40, innerHeight * 0.55] } : { paddingTopLeft: [440, 80], paddingBottomRight: [60, 60] });
      });
      fitted = true;
    }
    if (t.driver_lat) {
      if (!car) car = L.marker([t.driver_lat, t.driver_lng], { icon: carIcon() }).addTo(map);
      else car.setLatLng([t.driver_lat, t.driver_lng]);
    } else if (car) { car.remove(); car = null; }

    if (last && last !== t.status && navigator.vibrate) navigator.vibrate(200);
    last = t.status;
    const idx = steps[t.status] ?? 0;
    const target = t.status === 'in_progress' ? { lat: t.dropoff_lat, lng: t.dropoff_lng } : { lat: t.pickup_lat, lng: t.pickup_lng };
    const eta = t.driver_lat && ['accepted', 'in_progress'].includes(t.status)
      ? `ETA ${Math.max(1, Math.round((distKm({ lat: t.driver_lat, lng: t.driver_lng }, target) * 1.3 / 30) * 60))} min` : '';
    el.innerHTML = `
      <span class="pill ${STATUS_PILL[t.status]} ${t.status === 'completed' || t.status === 'cancelled' ? '' : 'live'}"><span class="dot"></span>${STATUS_LABEL[t.status]}</span>
      ${t.status !== 'cancelled' ? `<div class="steps">${[0, 1, 2, 3].map((i) => `<span class="${i < idx || (i === idx && idx > 0) ? 'on' : ''}"></span>`).join('')}</div>` : ''}
      <h2 style="margin-top:10px">${head[t.status] || ''}</h2>
      <p class="muted small" style="margin-top:4px">Umdriveni ride for <b>${esc(t.passenger || 'passenger')}</b> · ${t.passengers} passenger${t.passengers > 1 ? 's' : ''}</p>
      ${t.driver_name ? `
        <div class="driver-card" style="margin-top:14px">${photoOrInitials(t.driver_photo, t.driver_name)}
          <div class="grow"><b>${esc(t.driver_name)}</b><div class="small muted" style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(t.color || '')} ${esc(t.car || '')}</div>
            <div style="margin-top:4px"><span class="plate">${esc(t.plate || '')}</span></div>${eta ? `<div class="eta" style="margin-top:3px">${eta}</div>` : ''}</div>
          ${t.driver_phone ? `<a class="circle green" href="tel:${esc(t.driver_phone)}" aria-label="Call driver">${I.phone}</a>` : ''}</div>` : ''}
      <div style="margin-top:14px">
        <div class="kv"><span>Pickup</span><b>${esc(t.pickup_address)}</b></div>
        <div class="kv"><span>Drop-off</span><b>${esc(t.dropoff_address)}</b></div>
        <div class="kv"><span>${t.status === 'completed' ? 'Paid in cash' : 'Pay driver (cash)'}</span><b>${money(t.fare)}</b></div>
      </div>
      ${t.status === 'arrived' ? `<div class="secure" style="margin-top:12px">${I.shield}<div><b>Check before you get in</b><div class="small">Make sure the number plate is <b>${esc(t.plate || '')}</b> and the driver is ${esc(t.driver_name || '')}.</div></div></div>` : ''}
      <p class="tiny muted" style="margin-top:14px;text-align:center">Updates live · <a href="${location.pathname}" class="link">Get Umdriveni</a><br>${POWERED}</p>`;
  };
  await load();
  const iv = setInterval(load, 8000); onCleanup(() => clearInterval(iv));
}


// =====================================================================
//  ADMIN: PLACES — Umdriveni's own list of Sterkspruit shops, plazas, clinics…
// =====================================================================
const PLACE_TYPES = ['Shopping centre', 'Shop', 'Takeaway', 'Restaurant / café', 'Supermarket', 'Clinic / hospital', 'Pharmacy', 'School', 'Church', 'Government office', 'Bank / ATM', 'Taxi rank', 'Filling station', 'Car wash / garage', 'Hotel / guest house', 'Entertainment / bar', 'Sports / park', 'Police station', 'Post office', 'Business', 'Village / area', 'Other'];
async function adminPlaces(m) {
  const list = (await getPlaces(true).then(() => sb.from('places').select('*').order('name')).then((r) => r.data || [])).filter(inAdminRegion);
  let pin = null, editId = null;
  m.innerHTML = `<h2>Places · ${esc(regionLabel())} <span class="pill">${list.length}</span></h2>
    <p class="muted small" style="margin:-10px 0 16px">Riders can search these by name (for example "KFC" or "plaza"). Popular places also show as one-tap shortcuts when booking.</p>
    <div class="places-grid">
      <div class="panel" style="margin:0"><h3 id="pTitle">Add a place</h3>
        <p class="small muted" style="margin:-6px 0 10px">1. Click the exact spot on the map. 2. Fill in the name. 3. Save.</p>
        <div class="adminmap" id="pmap" style="height:340px"></div>
        <form id="pForm" style="margin-top:14px">
          <div class="grid2">
            <div><label>Name</label><input class="input" name="name" required placeholder="e.g. Sterkspruit Plaza"></div>
            <div><label>Type</label><select class="input" name="category">${PLACE_TYPES.map((t) => `<option>${t}</option>`).join('')}</select></div>
          </div>
          <div class="field" style="margin-top:12px"><label>Other names people use <span class="muted">(optional, comma separated)</span></label><input class="input" name="aliases" placeholder="e.g. the mall, Boxer, Pep"></div>
          <label class="row" style="gap:8px;font-weight:600"><input type="checkbox" name="popular" checked> Show as a quick pick when booking</label>
          <div id="pinInfo" class="tiny muted" style="margin:10px 0">No pin yet: click the map.</div>
          <div class="row"><button class="btn">Save place</button><button type="button" class="btn ghost" id="pCancel" style="display:none">Cancel edit</button></div>
        </form>
      </div>
      <div class="panel tablewrap" style="margin:0"><h3>Saved places (${list.length})</h3>
        <input class="input" id="pSearch" placeholder="Filter…" style="margin-bottom:10px">
        <table><thead><tr><th>Name</th><th>Type</th><th>Quick pick</th><th></th></tr></thead><tbody id="pRows"></tbody></table>
      </div>
    </div>`;
  const map = makeMap($('#pmap'), { zoom: 15 });
  const layer = L.layerGroup().addTo(map);
  const marker = L.layerGroup().addTo(map);
  list.forEach((p) => L.marker([p.lat, p.lng], { icon: pinIcon('b') }).addTo(layer).bindTooltip(p.name));
  const setPin = (lat, lng) => {
    pin = { lat, lng }; marker.clearLayers();
    L.marker([lat, lng], { icon: pinIcon('a') }).addTo(marker);
    $('#pinInfo').textContent = `Pin at ${lat.toFixed(5)}, ${lng.toFixed(5)}`;
  };
  map.on('click', (e) => setPin(e.latlng.lat, e.latlng.lng));
  const form = $('#pForm');
  const resetForm = () => { editId = null; pin = null; marker.clearLayers(); form.reset(); $('#pTitle').textContent = 'Add a place'; $('#pCancel').style.display = 'none'; $('#pinInfo').textContent = 'No pin yet: click the map.'; };
  $('#pCancel').onclick = resetForm;
  const rows = (q = '') => {
    q = q.toLowerCase();
    $('#pRows').innerHTML = list.filter((p) => `${p.name} ${p.aliases} ${p.category}`.toLowerCase().includes(q)).map((p) => `<tr>
      <td><b>${esc(p.name)}</b>${p.aliases ? `<div class="tiny muted">${esc(p.aliases)}</div>` : ''}${p.active ? '' : ' <span class="pill red">Hidden</span>'}</td>
      <td class="small">${esc(p.category)}</td><td>${p.popular ? '✓' : ''}</td>
      <td class="row" style="gap:6px;justify-content:flex-end"><button class="btn sm ghost" data-edit="${p.id}">Edit</button>${isOwner() ? `<button class="btn sm ghost" data-del="${p.id}">Delete</button>` : ''}</td></tr>`).join('') || '<tr><td colspan="4" class="muted">No places yet.</td></tr>';
    $$('[data-edit]').forEach((b) => (b.onclick = () => {
      const p = list.find((x) => x.id === b.dataset.edit); editId = p.id;
      form.name.value = p.name; form.category.value = p.category; form.aliases.value = p.aliases; form.popular.checked = p.popular;
      setPin(p.lat, p.lng); map.setView([p.lat, p.lng], 17);
      $('#pTitle').textContent = `Edit ${p.name}`; $('#pCancel').style.display = '';
    }));
    $$('[data-del]').forEach((b) => (b.onclick = async () => {
      const p = list.find((x) => x.id === b.dataset.del);
      if (!confirm(`Delete ${p.name}?`)) return;
      const { error } = await sb.from('places').delete().eq('id', p.id);
      if (error) return toast(errMsg(error), true);
      toast('Place deleted'); adminPlaces(m);
    }));
  };
  $('#pSearch').oninput = (e) => rows(e.target.value); rows();
  form.onsubmit = async (e) => {
    e.preventDefault();
    if (!pin) return toast('Click the map to put the pin on the exact spot', true);
    if (!inArea(pin)) return toast(`That spot is outside the Umdriveni areas (${areaNames()})`, true);
    if (S.profile.role === 'partner' && regionOf(pin)?.id !== S.profile.region) return toast(`You can only add places in ${regionName(S.profile.region)}`, true);
    const row = { name: form.name.value.trim(), category: form.category.value, aliases: form.aliases.value.trim(), popular: form.popular.checked, lat: pin.lat, lng: pin.lng, active: true };
    const { error } = editId ? await sb.from('places').update(row).eq('id', editId) : await sb.from('places').insert(row);
    if (error) return toast(errMsg(error), true);
    toast(editId ? 'Place updated' : 'Place added'); placesCache = null; adminPlaces(m);
  };
}


// =====================================================================
//  ADMIN: RIDE REQUESTS — see every waiting request, WhatsApp a driver or assign the ride
//  (works on a phone too, so the admin can act from anywhere)
// =====================================================================
const minsAgo = (d) => Math.max(0, Math.floor((Date.now() - new Date(d)) / 60000));
async function renderRequestsInto(box) {
  const appUrl = location.origin + location.pathname;
  let known = null;
  const load = async () => {
    const since = new Date(Date.now() - 3 * 3600000).toISOString();
    const [{ data: rides }, { data: drivers }, { data: cars }, { data: status }, { data: busy }] = await Promise.all([
      byRegion(sb.from('rides').select('*').gte('requested_at', since).in('status', ['requested', 'cancelled']).order('requested_at', { ascending: false })),
      byRegion(sb.from('profiles').select('id,full_name,phone,is_active,onboarded,region').eq('role', 'driver').eq('is_active', true)),
      sb.from('vehicles').select('*').eq('is_active', true),
      sb.from('driver_status').select('*'),
      sb.from('rides').select('driver_id').in('status', ['accepted', 'arrived', 'in_progress']),
    ]);
    const waiting = (rides || []).filter((r) => r.status === 'requested');
    const expired = (rides || []).filter((r) => r.status === 'cancelled' && r.cancelled_by === 'system').slice(0, 5);
    const ids = new Set(waiting.map((r) => r.id));
    if (known && [...ids].some((id) => !known.has(id))) { beep(); if (navigator.vibrate) navigator.vibrate([200, 100, 200]); toast('New ride request'); }
    known = ids;
    const riderIds = [...new Set([...waiting, ...expired].map((r) => r.rider_id))];
    const { data: riders } = riderIds.length ? await sb.from('profiles').select('id,full_name,phone').in('id', riderIds) : { data: [] };
    const who = Object.fromEntries((riders || []).map((p) => [p.id, p]));
    const online = Object.fromEntries((status || []).map((s) => [s.driver_id, s.online]));
    const busyIds = new Set((busy || []).map((b) => b.driver_id));
    const carOf = (id) => (cars || []).find((c) => c.driver_id === id);
    const fitFor = (r) => (drivers || []).filter((d) => d.onboarded && carOf(d.id) && carOf(d.id).seats >= (r.passengers || 1) && !busyIds.has(d.id))
      .sort((a, b) => (online[b.id] ? 1 : 0) - (online[a.id] ? 1 : 0));
    const passenger = (r) => ({ name: r.for_name || who[r.rider_id]?.full_name || 'Rider', phone: r.for_phone || who[r.rider_id]?.phone || '' });
    const driverText = (d, r) => `Hi ${d.full_name.split(' ')[0]}, Umdriveni ride request:\n\n📍 Pickup: ${r.pickup_address}\n🏁 Drop-off: ${r.dropoff_address}\n👥 ${r.passengers || 1} passenger(s) · 💵 ${money(r.est_fare)} cash\n🙋 ${passenger(r).name} ${passenger(r).phone}\n\nPlease open Umdriveni and accept it: ${appUrl}`;
    box.innerHTML = `
      ${notifyCard('Get a phone alert for every new ride request, even when Umdriveni is closed.')}
      <h3 style="margin:16px 0 10px">${waiting.length ? `Waiting for a driver (${waiting.length})` : 'No rides waiting right now'}</h3>
      ${waiting.length ? '' : '<p class="small muted">New requests appear here straight away. Requests nobody accepts are cancelled after 12 minutes.</p>'}
      <div class="stack">${waiting.map((r) => { const p = passenger(r); const fit = fitFor(r); const left = Math.max(0, 12 - minsAgo(r.requested_at)); return `
        <div class="req alert">
          <div class="row between"><b style="font-size:20px">${money(r.est_fare)}</b><span class="pill ${left <= 4 ? 'red' : 'amber'}">Waiting ${minsAgo(r.requested_at)} min · ${left} min left</span></div>
          <div class="small" style="margin-top:8px"><b>From:</b> ${esc(r.pickup_address)}<br><b>To:</b> ${esc(r.dropoff_address)}</div>
          <div class="tiny muted" style="margin-top:4px">${r.passengers || 1} passenger${(r.passengers || 1) > 1 ? 's' : ''} · ${Number(r.est_distance_km).toFixed(1)} km${r.for_name ? ` · booked by ${esc(who[r.rider_id]?.full_name || '')}` : ''}</div>
          <div class="row wrap" style="margin-top:10px;gap:6px">
            <span class="small" style="font-weight:700">${esc(p.name)}</span>
            ${p.phone ? `<a class="btn sm ghost" href="tel:${esc(p.phone)}">Call</a><a class="btn sm wa" target="_blank" rel="noopener" href="${waLink(p.phone, `Hi ${p.name}, this is Umdriveni. We're finding you a driver for your ride from ${r.pickup_address} to ${r.dropoff_address}.`)}">${I.wa}WhatsApp</a>` : ''}
          </div>
          <div class="small" style="font-weight:800;margin-top:12px">Send to a driver</div>
          ${fit.length ? fit.map((d) => `<div class="drv-row">
              <span class="grow"><b>${esc(d.full_name)}</b> <span class="tiny ${online[d.id] ? '' : 'muted'}">${online[d.id] ? '● online' : 'offline'}</span><div class="tiny muted">${esc(carOf(d.id).plate)} · ${sizeText(carOf(d.id))}</div></span>
              <a class="btn sm wa" target="_blank" rel="noopener" href="${waLink(d.phone, driverText(d, r))}">${I.wa}</a>
              <button class="btn sm" data-assign="${r.id}" data-driver="${d.id}" data-name="${esc(d.full_name)}">Assign</button>
            </div>`).join('') : '<p class="tiny muted">No free driver with a big enough car. Contact the rider.</p>'}
        </div>`; }).join('')}</div>
      ${expired.length ? `<h3 style="margin:20px 0 10px">Expired with no driver (last 3 hours)</h3><div class="stack">${expired.map((r) => { const p = passenger(r); return `
        <div class="req"><div class="row between"><b>${esc(r.pickup_address)} → ${esc(r.dropoff_address)}</b><span class="tiny muted">${when(r.requested_at)}</span></div>
          <div class="row wrap" style="margin-top:8px;gap:6px"><span class="small">${esc(p.name)} ${esc(p.phone)}</span>
          ${p.phone ? `<a class="btn sm wa" target="_blank" rel="noopener" href="${waLink(p.phone, `Hi ${p.name}, this is Umdriveni. Sorry, no driver was free for your ride from ${r.pickup_address}. A driver is available now, please request again: ${appUrl}`)}">${I.wa}Tell rider a car is free</a>` : ''}</div></div>`; }).join('')}</div>` : ''}`;
    bindNotify(box, load);
    $$('[data-assign]', box).forEach((b) => (b.onclick = async () => {
      if (!confirm(`Give this ride to ${b.dataset.name}? The rider and driver will be notified.`)) return;
      b.disabled = true;
      const { error } = await sb.rpc('assign_ride', { p_ride_id: b.dataset.assign, p_driver_id: b.dataset.driver });
      if (error) { b.disabled = false; return toast(errMsg(error), true); }
      toast(`Ride assigned to ${b.dataset.name}`); load();
    }));
  };
  await load();
  const ch = sb.channel('admin-requests').on('postgres_changes', { event: '*', schema: 'public', table: 'rides' }, () => load()).subscribe();
  onCleanup(() => sb.removeChannel(ch));
  const iv = setInterval(load, 20000); onCleanup(() => clearInterval(iv));
}

async function adminRequests(m) {
  m.innerHTML = `<h2>Ride requests · ${esc(regionLabel())}</h2><p class="muted small" style="margin:-10px 0 14px">Every waiting request, with one-tap WhatsApp to a driver or assign it directly.</p><div id="reqbox" style="max-width:720px"></div>`;
  await renderRequestsInto($('#reqbox'));
}

// Admin on a phone: ride-request alerts (the full dashboard stays on a computer)
async function renderAdminMobile() {
  runCleanup();
  app.innerHTML = `<div class="admin-shell">
    <header class="admin-top">
      <div class="brand">${I.mark.replace('class="mark"', 'class="mark sm"')}Umdriveni <span class="pill green">Admin</span></div>
      <button class="circle" id="menuBtn" aria-label="Menu">${I.menu}</button>
    </header>
    <main class="main"><h2>Ride requests</h2><div id="reqbox"></div>
      <p class="tiny muted" style="margin-top:20px;text-align:center">The full admin dashboard (drivers, cars, places, rates) is on a computer: open this site and use <b>Admin</b> at the bottom.<br>${POWERED}</p></main>
  </div>`;
  $('#menuBtn').onclick = openMenu;
  await renderRequestsInto($('#reqbox'));
}

boot();
