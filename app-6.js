const tempPassword = () => {
  const w = ['Taxi', 'Road', 'Drive', 'Route', 'Ride', 'Lift'][Math.floor(Math.random() * 6)];
  return `${w}${Math.floor(1000 + Math.random() * 9000)}!`;
};
async function adminCall(body) {
  const { data, error } = await sb.functions.invoke('admin-users', { body });
  if (error) {
    let m = error.message;
    try { const j = await error.context.json(); m = j.error || m; } catch {}
    throw new Error(m);
  }
  if (data?.error) throw new Error(data.error);
  return data;
}

const licExpiry = (d) => {
  if (!d) return '<span class="muted">No expiry date</span>';
  const days = Math.round((new Date(d) - new Date()) / 86400000);
  const txt = new Date(d).toLocaleDateString('en-ZA', { day: 'numeric', month: 'short', year: 'numeric' });
  return days < 0 ? `<span class="pill red">Expired ${txt}</span>` : days < 60 ? `<span class="pill amber">Expires ${txt}</span>` : `<span class="muted">Expires ${txt}</span>`;
};
async function adminDrivers(m) {
  const [{ data: drivers }, { data: cars }, { data: status }] = await Promise.all([
    sb.from('profiles').select('*').eq('role', 'driver').order('full_name'),
    sb.from('vehicles').select('*').order('plate'),
    sb.from('driver_status').select('*'),
  ]);
  const online = Object.fromEntries((status || []).map((s) => [s.driver_id, s.online]));
  const carOf = (id) => (cars || []).find((c) => c.driver_id === id);
  const appUrl = location.origin + location.pathname;
  const loginMsg = (name, email, pw) => `Hi ${name}, welcome to Umdriveni! Your driver login:\n\nWebsite: ${appUrl}\nEmail: ${email}\nTemporary password: ${pw}\n\nOpen the link on your phone, tap "I'm an Umdriveni driver", sign in, then set your own password, add your photo and your car.`;
  const stage = (d) => !d.is_active ? '<span class="pill red">Suspended</span>'
    : d.must_change_password ? '<span class="pill amber">Not signed in yet</span>'
    : !d.onboarded ? '<span class="pill amber">Setting up</span>'
    : online[d.id] ? '<span class="pill green"><span class="dot"></span>Online</span>' : '<span class="pill">Offline</span>';

  m.innerHTML = `<h2>Drivers</h2>
    <div class="panel"><h3>Add a driver</h3>
      <p class="small muted" style="margin:-6px 0 14px">Drivers can't sign up in the app. Create their login here and send it to them. On first sign-in they set their own password, add their photo and their car (Small, Medium or Van).</p>
      <form id="addDrv" class="grid2">
        <div><label>Full name</label><input class="input" name="full_name" required></div>
        <div><label>Email</label><input class="input" name="email" type="email" required></div>
        <div><label>Cellphone</label><input class="input" name="phone" type="tel" required placeholder="072 123 4567"></div>
        <div><label>Temporary password</label><div class="row"><input class="input" name="password" required minlength="8" value="${tempPassword()}"><button type="button" class="btn sm ghost" id="regen">New</button></div></div>
        <div style="align-self:end"><button class="btn">Create driver login</button></div>
      </form><div id="newDrv"></div></div>
    <div class="panel tablewrap"><h3>Drivers (${(drivers || []).length})</h3><table><thead><tr><th></th><th>Name</th><th>Phone</th><th>Email</th><th>Licence</th><th>Car</th><th>Status</th><th></th></tr></thead><tbody>
      ${(drivers || []).map((d) => { const c = carOf(d.id); return `<tr>
        <td>${photoOrInitials(d.avatar_url, d.full_name, 'avatar sm')}</td>
        <td><b>${esc(d.full_name)}</b></td><td>${esc(d.phone)}</td><td>${esc(d.email)}</td>
        <td>${d.license_path ? `<button class="link small" data-lic="${esc(d.license_path)}">View licence</button><div class="tiny">${licExpiry(d.license_expiry)}</div>` : '<span class="muted small">Not uploaded</span>'}</td>
        <td>${c ? `<div class="row" style="gap:8px">${c.photo_url ? `<img class="car-thumb" src="${esc(c.photo_url)}" alt="">` : ''}<div><span class="plate">${esc(c.plate)}</span><div class="tiny muted">${esc(c.color)} ${esc(c.make)} ${esc(c.model)} · ${sizeText(c)}</div></div></div>` : '<span class="muted">Not added yet</span>'}</td>
        <td>${stage(d)}</td>
        <td class="row" style="gap:6px;justify-content:flex-end"><button class="btn sm ghost" data-reset="${d.id}" data-name="${esc(d.full_name)}" data-email="${esc(d.email)}" data-phone="${esc(d.phone)}">Reset password</button>
          <button class="btn sm ghost" data-susp="${d.id}" data-a="${d.is_active}">${d.is_active ? 'Suspend' : 'Reactivate'}</button></td></tr>`; }).join('') || '<tr><td colspan="8" class="muted">No drivers yet. Create a driver login above.</td></tr>'}
    </tbody></table></div>`;

  const showLogin = (name, email, phone, pw, title) => {
    const text = loginMsg(name, email, pw);
    $('#newDrv').innerHTML = `<div class="notice ok" style="margin-top:14px">
      <b>${esc(title)}</b><div style="margin-top:8px;font-family:ui-monospace,monospace;font-size:13px">Email: ${esc(email)}<br>Temporary password: ${esc(pw)}</div>
      <div class="row wrap" style="margin-top:10px"><a class="btn sm wa" target="_blank" rel="noopener" href="${waLink(phone, text)}">${I.wa}Send on WhatsApp</a>
      <button class="btn sm ghost" id="copyLogin">Copy message</button></div></div>`;
    $('#copyLogin').onclick = () => { navigator.clipboard.writeText(text); toast('Copied'); };
    $('#newDrv').scrollIntoView({ behavior: 'smooth', block: 'center' });
  };

  $$('[data-lic]').forEach((b) => (b.onclick = async () => {
    const w = window.open('', '_blank');
    const { data, error } = await sb.storage.from('umdriveni-docs').createSignedUrl(b.dataset.lic, 300);
    if (error || !data?.signedUrl) { w && w.close(); return toast('Could not open the licence: ' + errMsg(error || 'not found'), true); }
    if (w) w.location = data.signedUrl; else location.href = data.signedUrl;
  }));
  $('#regen').onclick = () => ($('#addDrv').password.value = tempPassword());
  $('#addDrv').onsubmit = async (e) => {
    e.preventDefault();
    const f = Object.fromEntries(new FormData(e.target));
    const btn = e.target.querySelector('.btn:not(.ghost)'); btn.disabled = true; btn.textContent = 'Creating…';
    try {
      await adminCall({ action: 'create_user', role: 'driver', full_name: f.full_name.trim(), email: f.email.trim(), phone: f.phone.trim(), password: f.password });
      toast('Driver login created');
      await adminDrivers(m);
      showLogin(f.full_name.trim(), f.email.trim().toLowerCase(), f.phone.trim(), f.password, `Login created for ${f.full_name.trim()}. Send it to them:`);
    } catch (err) { toast(errMsg(err), true); btn.disabled = false; btn.textContent = 'Create driver login'; }
  };
  $$('[data-reset]').forEach((b) => (b.onclick = async () => {
    const pw = tempPassword();
    if (!confirm(`Reset ${b.dataset.name}'s password to a new temporary password? They will have to set their own again when they sign in.`)) return;
    try {
      await adminCall({ action: 'set_password', user_id: b.dataset.reset, password: pw });
      await adminDrivers(m);
      showLogin(b.dataset.name, b.dataset.email, b.dataset.phone, pw, `New temporary password for ${b.dataset.name}:`);
    } catch (err) { toast(errMsg(err), true); }
  }));
  $$('[data-susp]').forEach((b) => (b.onclick = async () => {
    const active = b.dataset.a === 'true';
    const { error } = await sb.from('profiles').update({ is_active: !active }).eq('id', b.dataset.susp);
    if (error) return toast(errMsg(error), true);
    if (active) await sb.from('driver_status').update({ online: false }).eq('driver_id', b.dataset.susp);
    adminDrivers(m);
  }));
}

async function adminCars(m) {
  const [{ data: cars }, { data: drivers }] = await Promise.all([
    sb.from('vehicles').select('*').order('created_at'),
    sb.from('profiles').select('id,full_name').eq('role', 'driver').order('full_name'),
  ]);
  m.innerHTML = `<h2>Cars</h2>
    <div class="panel"><h3>Add a car</h3><form id="car" class="grid2">
      <div><label>Make</label><input class="input" name="make" required placeholder="Toyota"></div>
      <div><label>Model</label><input class="input" name="model" required placeholder="Corolla Quest"></div>
      <div><label>Colour</label><input class="input" name="color" placeholder="White"></div>
      <div><label>Number plate</label><input class="input" name="plate" required placeholder="ABC 123 EC"></div>
      <div><label>Size</label><select class="input" name="size">${Object.entries(SIZES).map(([k, s]) => `<option value="${k}" ${k === 'medium' ? 'selected' : ''}>${s.label} · ${s.seats} passengers</option>`).join('')}</select></div>
      <div style="align-self:end"><button class="btn sun">Add car</button></div></form></div>
    <div class="panel tablewrap"><h3>Fleet (${(cars || []).length})</h3><table><thead><tr><th>Plate</th><th>Car</th><th>Size</th><th>Driver</th><th>Active</th><th></th></tr></thead><tbody>
      ${(cars || []).map((c) => `<tr><td><span class="plate">${esc(c.plate)}</span></td><td>${esc(c.color)} ${esc(c.make)} ${esc(c.model)}</td><td>${sizeText(c)}</td>
        <td><select class="input" style="padding:7px" data-assign="${c.id}"><option value="">— none —</option>${(drivers || []).map((d) => `<option value="${d.id}" ${c.driver_id === d.id ? 'selected' : ''}>${esc(d.full_name)}</option>`).join('')}</select></td>
        <td>${c.is_active ? '<span class="pill green">Active</span>' : '<span class="pill red">Off road</span>'}</td>
        <td><button class="btn sm ghost" data-act="${c.id}" data-a="${c.is_active}">${c.is_active ? 'Take off road' : 'Put on road'}</button></td></tr>`).join('') || '<tr><td colspan="6" class="muted">No cars yet. Drivers add their own car after they register, or add one here.</td></tr>'}
    </tbody></table></div>`;
  $('#car').onsubmit = async (e) => {
    e.preventDefault();
    const f = Object.fromEntries(new FormData(e.target));
    const { error } = await sb.from('vehicles').insert({ make: f.make.trim(), model: f.model.trim(), color: f.color.trim(), plate: f.plate.trim().toUpperCase(), size: f.size });
    if (error) return toast(errMsg(error), true);
    toast('Car added'); adminCars(m);
  };
  $$('[data-assign]').forEach((s) => (s.onchange = async () => {
    if (s.value) await sb.from('vehicles').update({ driver_id: null }).eq('driver_id', s.value); // one car per driver
    const { error } = await sb.from('vehicles').update({ driver_id: s.value || null }).eq('id', s.dataset.assign);
    error ? toast(errMsg(error), true) : toast('Driver assigned'); adminCars(m);
  }));
  $$('[data-act]').forEach((b) => (b.onclick = async () => { await sb.from('vehicles').update({ is_active: b.dataset.a !== 'true' }).eq('id', b.dataset.act); adminCars(m); }));
}

async function adminRiders(m) {
  const [{ data: riders }, { data: rides }] = await Promise.all([
    sb.from('profiles').select('*').in('role', ['rider', 'admin']).order('created_at', { ascending: false }),
    sb.from('rides').select('rider_id,status'),
  ]);
  const trips = {}; (rides || []).forEach((r) => { if (r.status === 'completed') trips[r.rider_id] = (trips[r.rider_id] || 0) + 1; });
  m.innerHTML = `<h2>Riders</h2><input class="input" id="rs" placeholder="Search name, phone or email" style="max-width:360px;margin-bottom:14px"><div class="panel tablewrap"><table><thead><tr><th>Name</th><th>Phone</th><th>Email</th><th>Joined</th><th>Trips</th><th>Status</th><th></th></tr></thead><tbody id="rb"></tbody></table></div>`;
  const draw = (q = '') => {
    q = q.toLowerCase();
    $('#rb').innerHTML = (riders || []).filter((r) => [r.full_name, r.phone, r.email].join(' ').toLowerCase().includes(q)).map((r) => `<tr>
      <td><b>${esc(r.full_name)}</b>${r.role === 'admin' ? ' <span class="pill sun">admin</span>' : ''}</td><td>${esc(r.phone)}</td><td>${esc(r.email)}</td><td>${when(r.created_at)}</td><td>${trips[r.id] || 0}</td>
      <td>${r.is_active ? '<span class="pill green">Active</span>' : '<span class="pill red">Suspended</span>'}</td>
      <td>${r.id !== S.profile.id ? `<button class="btn sm ghost" data-susp="${r.id}" data-a="${r.is_active}">${r.is_active ? 'Suspend' : 'Reactivate'}</button>` : ''}</td></tr>`).join('') || '<tr><td colspan="7" class="muted">No riders.</td></tr>';
    $$('[data-susp]').forEach((b) => (b.onclick = async () => { await sb.from('profiles').update({ is_active: b.dataset.a !== 'true' }).eq('id', b.dataset.susp); adminRiders(m); }));
  };
  $('#rs').oninput = (e) => draw(e.target.value); draw();
}

async function adminSettings(m) {
  const s = S.settings;
  const f = (k, l, step = '0.01', hint = '') => `<div><label>${l}</label><input class="input" name="${k}" type="number" step="${step}" value="${s[k]}">${hint ? `<div class="tiny muted" style="margin-top:4px">${hint}</div>` : ''}</div>`;
  m.innerHTML = `<h2>Rates & settings</h2>
    <form id="sf">
      <div class="panel"><h3>Fares (Rands)</h3><p class="small muted" style="margin:-6px 0 14px">Fare = base + (km × per km) + (minutes × per minute), never below the minimum, plus booking fee. Defaults follow Uber South Africa's uberX rates.</p>
        <div class="grid2">${f('base_fare', 'Base fare')}${f('per_km', 'Per kilometre')}${f('per_min', 'Per minute')}${f('min_fare', 'Minimum fare')}${f('booking_fee', 'Booking fee', '0.01', 'Optional, added to every trip')}</div>
        <div id="example" class="notice" style="margin-top:14px"></div></div>
      <div class="panel"><h3>Your share</h3><div class="grid2">${f('commission_pct', 'Umdriveni commission %', '0.5', 'Uber takes about 25%. The driver keeps the rest.')}</div></div>
      <div class="panel"><h3>Service area</h3><p class="small muted" style="margin:-6px 0 14px">Rides can only start and end inside this circle around Sterkspruit.</p>
        <div class="grid2">${f('center_lat', 'Centre latitude', '0.0001')}${f('center_lng', 'Centre longitude', '0.0001')}${f('radius_km', 'Radius (km)', '0.5')}</div></div>
      <button class="btn sun">Save settings</button>
    </form>`;
  const example = () => {
    const v = Object.fromEntries(new FormData($('#sf'))); const n = (k) => +v[k] || 0;
    const ex = (km, min) => Math.round(Math.max(n('min_fare'), n('base_fare') + n('per_km') * km + n('per_min') * min) + n('booking_fee'));
    const a = ex(3, 7), b = ex(8, 15);
    $('#example').innerHTML = `Examples: 3 km / 7 min trip = <b>R${a}</b> (you get R${(a * n('commission_pct') / 100).toFixed(2)}) · 8 km / 15 min trip = <b>R${b}</b> (you get R${(b * n('commission_pct') / 100).toFixed(2)})`;
  };
  $('#sf').oninput = example; example();
  $('#sf').onsubmit = async (e) => {
    e.preventDefault();
    const v = Object.fromEntries(Object.entries(Object.fromEntries(new FormData(e.target))).map(([k, x]) => [k, +x]));
    v.updated_at = new Date().toISOString();
    const { data, error } = await sb.from('settings').update(v).eq('id', 1).select().single();
    if (error) return toast(errMsg(error), true);
    S.settings = data; toast('Settings saved');
  };
}
