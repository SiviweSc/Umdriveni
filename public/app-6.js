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
    byRegion(sb.from('profiles').select('*').eq('role', 'driver').order('full_name')),
    sb.from('vehicles').select('*').order('plate'),
    sb.from('driver_status').select('*'),
  ]);
  const own = isOwner(), showReg = own && !adminRegion() && REGIONS().length > 1;
  const online = Object.fromEntries((status || []).map((s) => [s.driver_id, s.online]));
  const carOf = (id) => (cars || []).find((c) => c.driver_id === id);
  const appUrl = location.origin + location.pathname;
  const loginMsg = (name, email, pw) => `Hi ${name}, welcome to Umdriveni! Your driver login:\n\nWebsite: ${appUrl}\nEmail: ${email}\nTemporary password: ${pw}\n\nOpen the link on your phone, tap "I'm an Umdriveni driver", sign in, then set your own password, add your photo and your car.`;
  const stage = (d) => !d.is_active ? '<span class="pill red">Suspended</span>'
    : d.must_change_password ? '<span class="pill amber">Not signed in yet</span>'
    : !d.onboarded ? '<span class="pill amber">Setting up</span>'
    : online[d.id] ? '<span class="pill green"><span class="dot"></span>Online</span>' : '<span class="pill">Offline</span>';

  m.innerHTML = `<h2>Drivers · ${esc(regionLabel())}</h2>
    ${own ? '' : `<p class="small muted" style="margin:-10px 0 14px">The drivers in ${esc(regionName(S.profile.region))}. Check each driver's licence and car before they take trips. To add or suspend a driver, contact the Umdriveni office.</p>`}
    <div class="panel" ${own ? '' : 'style="display:none"'}><h3>Add a driver</h3>
      <p class="small muted" style="margin:-6px 0 14px">Drivers can't sign up in the app. Create their login here and send it to them. On first sign-in they set their own password, add their photo and their car (Small, Medium or Van).</p>
      <form id="addDrv" class="grid2">
        <div><label>Full name</label><input class="input" name="full_name" required></div>
        <div><label>Email</label><input class="input" name="email" type="email" required></div>
        <div><label>Cellphone</label><input class="input" name="phone" type="tel" required placeholder="072 123 4567"></div>
        <div><label>Temporary password</label><div class="row"><input class="input" name="password" required minlength="8" value="${tempPassword()}"><button type="button" class="btn sm ghost" id="regen">New</button></div></div>
        <div><label>Area</label><select class="input" name="region">${REGIONS().map((r) => `<option value="${r.id}" ${(adminRegion() || S.region?.id) === r.id ? 'selected' : ''}>${esc(r.name)}</option>`).join('')}</select></div>
        <div style="align-self:end"><button class="btn">Create driver login</button></div>
      </form><div id="newDrv"></div></div>
    <div class="panel tablewrap"><h3>Drivers (${(drivers || []).length})</h3><table><thead><tr><th></th><th>Name</th>${showReg ? '<th>Area</th>' : ''}<th>Phone</th><th>Email</th><th>Licence</th><th>Car</th><th>Status</th><th></th></tr></thead><tbody>
      ${(drivers || []).map((d) => { const c = carOf(d.id); return `<tr>
        <td>${photoOrInitials(d.avatar_url, d.full_name, 'avatar sm')}</td>
        <td><b>${esc(d.full_name)}</b></td>${showReg ? `<td>${own ? `<select class="input" style="padding:6px" data-reg="${d.id}">${REGIONS().map((r) => `<option value="${r.id}" ${d.region === r.id ? 'selected' : ''}>${esc(r.name)}</option>`).join('')}</select>` : esc(regionName(d.region))}</td>` : ''}<td>${esc(d.phone)}</td><td>${esc(d.email)}</td>
        <td>${d.license_path ? `<button class="link small" data-lic="${esc(d.license_path)}">View licence</button><div class="tiny">${licExpiry(d.license_expiry)}</div>` : '<span class="muted small">Not uploaded</span>'}</td>
        <td>${c ? `<div class="row" style="gap:8px">${c.photo_url ? `<img class="car-thumb" src="${esc(c.photo_url)}" alt="">` : ''}<div><span class="plate">${esc(c.plate)}</span><div class="tiny muted">${esc(c.color)} ${esc(c.make)} ${esc(c.model)} · ${sizeText(c)}</div></div></div>` : '<span class="muted">Not added yet</span>'}</td>
        <td>${stage(d)}</td>
        <td class="row" style="gap:6px;justify-content:flex-end">${own ? `<button class="btn sm ghost" data-reset="${d.id}" data-name="${esc(d.full_name)}" data-email="${esc(d.email)}" data-phone="${esc(d.phone)}">Reset password</button>
          <button class="btn sm ghost" data-susp="${d.id}" data-a="${d.is_active}">${d.is_active ? 'Suspend' : 'Reactivate'}</button>` : ''}</td></tr>`; }).join('') || '<tr><td colspan="8" class="muted">No drivers yet. Create a driver login above.</td></tr>'}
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
      await adminCall({ action: 'create_user', role: 'driver', full_name: f.full_name.trim(), email: f.email.trim(), phone: f.phone.trim(), password: f.password, region: f.region });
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
  $$('[data-reg]').forEach((s) => (s.onchange = async () => {
    const { error } = await sb.from('profiles').update({ region: s.value }).eq('id', s.dataset.reg);
    error ? toast(errMsg(error), true) : toast(`Driver moved to ${regionName(s.value)}`);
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
  let [{ data: cars }, { data: drivers }] = await Promise.all([
    sb.from('vehicles').select('*').order('created_at'),
    byRegion(sb.from('profiles').select('id,full_name,region').eq('role', 'driver').order('full_name')),
  ]);
  const own = isOwner(), mine = new Set((drivers || []).map((d) => d.id));
  if (adminRegion()) cars = (cars || []).filter((c) => mine.has(c.driver_id) || (own && !c.driver_id));
  m.innerHTML = `<h2>Cars · ${esc(regionLabel())}</h2>
    <div class="panel" ${own ? '' : 'style="display:none"'}><h3>Add a car</h3><form id="car" class="grid2">
      <div><label>Make</label><input class="input" name="make" required placeholder="Toyota"></div>
      <div><label>Model</label><input class="input" name="model" required placeholder="Corolla Quest"></div>
      <div><label>Colour</label><input class="input" name="color" placeholder="White"></div>
      <div><label>Number plate</label><input class="input" name="plate" required placeholder="ABC 123 EC"></div>
      <div><label>Size</label><select class="input" name="size">${Object.entries(SIZES).map(([k, s]) => `<option value="${k}" ${k === 'medium' ? 'selected' : ''}>${s.label} · ${s.seats} passengers</option>`).join('')}</select></div>
      <div style="align-self:end"><button class="btn sun">Add car</button></div></form></div>
    <div class="panel tablewrap"><h3>Fleet (${(cars || []).length})</h3><table><thead><tr><th>Plate</th><th>Car</th><th>Size</th><th>Driver</th><th>Active</th><th></th></tr></thead><tbody>
      ${(cars || []).map((c) => `<tr><td><span class="plate">${esc(c.plate)}</span></td><td>${esc(c.color)} ${esc(c.make)} ${esc(c.model)}</td><td>${sizeText(c)}</td>
        <td><select class="input" style="padding:7px" data-assign="${c.id}" ${own ? '' : 'disabled'}><option value="">— none —</option>${(drivers || []).map((d) => `<option value="${d.id}" ${c.driver_id === d.id ? 'selected' : ''}>${esc(d.full_name)}</option>`).join('')}</select></td>
        <td>${c.is_active ? '<span class="pill green">Active</span>' : '<span class="pill red">Off road</span>'}</td>
        <td>${own ? `<button class="btn sm ghost" data-act="${c.id}" data-a="${c.is_active}">${c.is_active ? 'Take off road' : 'Put on road'}</button>` : ''}</td></tr>`).join('') || '<tr><td colspan="6" class="muted">No cars yet. Drivers add their own car after they register, or add one here.</td></tr>'}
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
      <div class="panel"><h3>Wallet change (cash trips)</h3><p class="small muted" style="margin:-6px 0 14px">When a driver has no change, the change goes into the rider's Umdriveni wallet. The driver keeps the cash and hands it over when you settle up. These limits stop a driver from holding too much.</p>
        <div class="grid2">${f('max_change_credit', 'Most change per trip (R)', '1')}${f('driver_daily_change_limit', 'Most change per driver per day (R)', '1')}</div></div>
      <button class="btn sun">Save settings</button>
    </form>
    <div class="panel" style="margin-top:18px" id="regPanel"></div>
    <div class="panel" id="partnerPanel"></div>
    <div class="panel" style="margin-top:18px" id="payfastPanel"><h3>Card payments (PayFast)</h3><p class="small muted">Checking…</p></div>
    <div class="panel" id="yocoPanel"><h3>Card payments (Yoco)</h3><p class="small muted">Checking…</p></div>`;
  const yocoPanel = async () => {
    const { data } = await yocoCall({ action: 'status' });
    const box = $('#yocoPanel'); if (!box) return;
    box.innerHTML = `<h3>Card payments (Yoco)</h3>` + (!data?.keySet
      ? `<p class="small muted" style="margin:-6px 0 0">Not switched on. Add your Yoco secret key in Supabase → Edge Functions → Secrets as <b>YOCO_SECRET_KEY</b>, then come back here and press Connect.</p>`
      : data.connected
        ? `<p class="small" style="margin:-6px 0 12px">✓ Connected. Riders can choose <b>Card</b> and pay on Yoco's secure page once a driver accepts, before the trip starts. Money goes to your Yoco account.</p><button class="btn ghost" id="yocoSetup">Reconnect</button>`
        : `<p class="small muted" style="margin:-6px 0 12px">Your Yoco key is set. Press Connect so Yoco can tell Umdriveni when a payment goes through.</p><button class="btn sun" id="yocoSetup">Connect Yoco</button>`);
    $('#yocoSetup') && ($('#yocoSetup').onclick = async (ev) => {
      ev.target.disabled = true; ev.target.textContent = 'Connecting…';
      const r = await yocoCall({ action: 'setup' });
      if (r.msg) { toast(r.msg, true); ev.target.disabled = false; ev.target.textContent = 'Connect Yoco'; return; }
      await fnCall('payfast', { action: 'use', provider: 'yoco' });
      S.cards = null; S.payFn = 'yoco'; toast(r.data?.live ? 'Yoco connected — card payments are live' : 'Yoco connected (test key — no real money moves)'); yocoPanel(); payfastPanel();
    });
  };
  const payfastPanel = async () => {
    const { data: d, msg } = await fnCall('payfast', { action: 'status' });
    const box = $('#payfastPanel'); if (!box) return;
    if (msg) { box.innerHTML = `<h3>Card payments (PayFast)</h3><p class="small muted">${esc(msg)}</p>`; return; }
    const which = { payfast: 'PayFast', yoco: 'Yoco', off: 'Off (cash only)' }[d.provider] || 'Yoco (default)';
    const steps = `<ol class="small" style="margin:0 0 12px 18px;line-height:1.6">
        <li>Sign up or sign in at <a href="https://payfast.io" target="_blank" rel="noopener">payfast.io</a> (merchant account, verified with your bank details).</li>
        <li>In PayFast: <b>Settings → Developer Settings</b>, copy the <b>Merchant ID</b> and <b>Merchant Key</b>, and set a <b>Salt Passphrase</b>.</li>
        <li>In Supabase → Edge Functions → <b>Secrets</b>, add <b>PAYFAST_MERCHANT_ID</b>, <b>PAYFAST_MERCHANT_KEY</b> and <b>PAYFAST_PASSPHRASE</b>. To test first with a free <a href="https://sandbox.payfast.co.za" target="_blank" rel="noopener">sandbox account</a>, use its details and also add <b>PAYFAST_MODE</b> = <b>sandbox</b>.</li>
        <li>Come back here, press <b>Run a R5 test payment</b>, then <b>Use PayFast</b>.</li></ol>`;
    box.innerHTML = `<h3>Card payments (PayFast)</h3>
      <p class="small" style="margin:-6px 0 10px">Card gateway now: <b>${which}</b></p>
      ${!d.configured ? `<p class="small muted" style="margin:0 0 8px">PayFast isn't set up yet:</p>${steps}`
        : `<p class="small" style="margin:0 0 12px">✓ Merchant <b>${esc(d.merchant)}</b> · ${d.sandbox ? '<span class="pill sun">Sandbox: no real money, only admins can pay by card</span>' : '<span class="pill green">Live</span>'}${d.passphrase ? '' : ' · <span class="pill red">No passphrase set: add PAYFAST_PASSPHRASE</span>'}
          ${d.lastTest ? `<br><span class="muted">Last test: ${d.lastTest.value.startsWith('ok') ? '✓ paid and confirmed' : esc(d.lastTest.value)} · ${when(d.lastTest.updated_at)}</span>` : '<br><span class="muted">No test payment yet.</span>'}</p>`}
      <div class="row wrap" style="gap:8px">
        ${d.configured ? `<button class="btn ghost sm" id="pfTest">Run a R5 test payment${d.sandbox ? ' (sandbox)' : ''}</button>` : ''}
        ${d.configured && d.provider !== 'payfast' ? '<button class="btn sun sm" id="pfUse">Use PayFast for card payments</button>' : ''}
        ${d.provider !== 'off' ? '<button class="btn ghost sm" id="pfOff">Switch card payments off</button>' : ''}
      </div>
      <p class="tiny muted" style="margin-top:10px">PayFast tells Umdriveni about each payment at <code>${esc(SUPABASE_URL)}/functions/v1/payfast-itn</code>; every notification is checked (signature, PayFast confirmation, amount) before a trip is marked paid.</p>`;
    $('#pfTest') && ($('#pfTest').onclick = async (ev) => {
      ev.target.disabled = true;
      const r = await fnCall('payfast', { action: 'test' });
      if (r.msg || !goToGateway(r.data)) { ev.target.disabled = false; toast(r.msg || 'Could not open PayFast', true); }
    });
    const use = (p) => async () => { const r = await fnCall('payfast', { action: 'use', provider: p }); if (r.msg) return toast(r.msg, true); S.cards = null; await cardsOn(true); toast(p === 'payfast' ? 'PayFast is now the card gateway' : 'Card payments switched off: cash only'); payfastPanel(); };
    $('#pfUse') && ($('#pfUse').onclick = use('payfast'));
    $('#pfOff') && ($('#pfOff').onclick = () => confirm('Switch card payments off? Riders will only see cash.') && use('off')());
  };
  payfastPanel();
  yocoPanel();
  regionsPanel();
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

// ---------- Driver applications (from the public /apply page)
const APP_STATUS = { new: ['New', 'blue'], interview: ['Interview', 'amber'], approved: ['Approved', 'green'], rejected: ['Not successful', 'red'] };
const APP_FILES = { cv: 'CV', id_copy: 'ID copy', licence: 'Licence', police_clearance: 'Police clearance', prdp: 'PrDP', photo: 'Photo' };
async function adminApplications(m) {
  m.innerHTML = `<h2>Driver applications</h2><p class="muted small" style="margin:-10px 0 14px">From the Apply to drive page: <a class="link" href="/apply" target="_blank">${location.host}/apply</a>. Documents open for 5 minutes when you click them.</p>
    <div class="seg" id="af">${[['all', 'All'], ['new', 'New'], ['interview', 'Interview'], ['approved', 'Approved'], ['rejected', 'Not successful']].map(([k, l]) => `<button data-f="${k}">${l}</button>`).join('')}</div><div id="al" style="margin-top:14px"><p class="muted">Loading…</p></div>`;
  let filter = 'new';
  const load = async () => {
    $$('#af button').forEach((b) => b.classList.toggle('on', b.dataset.f === filter));
    let q = sb.from('driver_applications').select('*').order('created_at', { ascending: false }).limit(200);
    if (filter !== 'all') q = q.eq('status', filter);
    const { data, error } = await q;
    if (error) return ($('#al').innerHTML = `<div class="notice err">${esc(errMsg(error))}</div>`);
    $('#al').innerHTML = (data || []).map((a) => `<div class="panel app-card">
      <div class="row between" style="align-items:flex-start;gap:12px"><div><b style="font-size:17px">${esc(a.full_name)}</b> <span class="pill ${APP_STATUS[a.status][1]}">${APP_STATUS[a.status][0]}</span>
        <div class="small muted">${esc(a.area || '')} · applied ${when(a.created_at)} · age ${a.date_of_birth ? ageFrom(a.date_of_birth) : '—'}</div></div>
        <div class="row" style="gap:8px"><a class="btn sm ghost" href="tel:${esc(a.phone)}">${esc(a.phone)}</a><a class="btn sm ghost" href="mailto:${esc(a.email)}">Email</a></div></div>
      <div class="grid3 small" style="margin-top:10px">
        <div><span class="muted">ID</span><br>${esc(a.id_number || '—')}</div>
        <div><span class="muted">Licence</span><br>Code ${esc(a.licence_code || '—')} · expires ${esc(a.licence_expiry || '—')}</div>
        <div><span class="muted">PrDP</span><br>${a.has_prdp ? `Yes · expires ${esc(a.prdp_expiry || '—')}` : 'No'}</div>
        <div><span class="muted">Driving</span><br>${a.years_driving ?? '—'} years · ${esc(a.availability || '')}</div>
        <div><span class="muted">Own car</span><br>${a.has_car ? esc(a.car_details || 'Yes') : 'No'}</div>
        <div><span class="muted">Languages</span><br>${esc(a.languages || '—')}</div>
        <div><span class="muted">Criminal record</span><br>${a.criminal_record ? `<b style="color:#B3261E">Yes</b> — ${esc(a.criminal_details || '')}` : 'No'}</div>
        <div><span class="muted">Emergency contact</span><br>${esc(a.emergency_name || '—')} · ${esc(a.emergency_phone || '')}</div>
        <div><span class="muted">Reference</span><br>${esc(a.reference_name || '—')} · ${esc(a.reference_phone || '')}</div>
      </div>
      ${a.experience ? `<p class="small" style="margin:10px 0 0"><span class="muted">Experience:</span> ${esc(a.experience)}</p>` : ''}
      <p class="small" style="margin:6px 0 0"><span class="muted">Address:</span> ${esc(a.address || '—')}</p>
      <div class="chips" style="margin-top:10px">${Object.entries(APP_FILES).filter(([k]) => a.files?.[k]).map(([k, l]) => `<button data-doc="${esc(a.files[k])}">${I.doc} ${l}</button>`).join('')}</div>
      <div class="row" style="gap:8px;margin-top:12px;flex-wrap:wrap">
        <select class="input" data-st="${a.id}" style="max-width:220px">${Object.entries(APP_STATUS).map(([k, [l]]) => `<option value="${k}" ${a.status === k ? 'selected' : ''}>${l}</option>`).join('')}</select>
        <input class="input grow" data-note="${a.id}" placeholder="Notes (interview date, outcome…)" value="${esc(a.admin_notes || '')}">
        <button class="btn sm" data-save="${a.id}">Save</button>
        ${a.status === 'approved' ? `<button class="btn sm sun" data-create="${a.id}">Create driver login</button>` : ''}
      </div></div>`).join('') || '<p class="muted">No applications here yet.</p>';
    $$('[data-doc]').forEach((b) => (b.onclick = async () => {
      const w = window.open('', '_blank');
      const { data: s, error } = await sb.storage.from('driver-applications').createSignedUrl(b.dataset.doc, 300);
      if (error) { w && w.close(); return toast(errMsg(error), true); }
      if (w) w.location = s.signedUrl; else location.href = s.signedUrl;
    }));
    $$('[data-save]').forEach((b) => (b.onclick = async () => {
      const id = b.dataset.save;
      const { error } = await sb.from('driver_applications').update({ status: $(`[data-st="${id}"]`).value, admin_notes: $(`[data-note="${id}"]`).value.trim() || null }).eq('id', id);
      if (error) return toast(errMsg(error), true);
      toast('Saved'); load();
    }));
    $$('[data-create]').forEach((b) => (b.onclick = () => {
      const a = data.find((x) => x.id === b.dataset.create);
      adminTab = 'drivers'; runCleanup(); renderAdmin();
      setTimeout(() => { const f = document.querySelector('#main form'); if (!f) return; if (f.full_name) f.full_name.value = a.full_name; if (f.email) f.email.value = a.email; if (f.phone) f.phone.value = a.phone; toast('Details filled in — check them and create the login'); }, 400);
    }));
  };
  $$('#af button').forEach((b) => (b.onclick = () => { filter = b.dataset.f; load(); }));
  load();
}

// ---------- Wallets: change disputes and manual adjustments
async function adminWallets(m) {
  m.innerHTML = `<h2>Wallets</h2><p class="muted small" style="margin:-10px 0 14px">Change from cash trips that riders haven't confirmed or say is wrong, plus every rider's balance.</p><div id="wl"><p class="muted">Loading…</p></div>`;
  const load = async () => {
    const [{ data: tx }, { data: profiles }] = await Promise.all([
      sb.from('wallet_tx').select('*').order('created_at', { ascending: false }).limit(1000),
      sb.from('profiles').select('id,full_name,phone,role'),
    ]);
    const names = Object.fromEntries((profiles || []).map((p) => [p.id, p]));
    const open = (tx || []).filter((t) => ['pending', 'disputed'].includes(t.status));
    const bal = {};
    (tx || []).filter((t) => t.status === 'confirmed').forEach((t) => (bal[t.user_id] = (bal[t.user_id] || 0) + +t.amount));
    const rows = Object.entries(bal).filter(([, v]) => Math.abs(v) > 0.001).sort((a, b) => b[1] - a[1]);
    $('#wl').innerHTML = `
      <div class="panel"><h3>Needs attention (${open.length})</h3>
        <div class="tablewrap"><table><thead><tr><th>When</th><th>Rider</th><th>Driver</th><th>Change</th><th>Details</th><th>Status</th><th></th></tr></thead><tbody>
        ${open.map((t) => `<tr><td>${when(t.created_at)}</td><td>${esc(names[t.user_id]?.full_name || '—')}<div class="tiny muted">${esc(names[t.user_id]?.phone || '')}</div></td><td>${esc(names[t.driver_id]?.full_name || '—')}</td><td><b>${money2(t.amount)}</b></td><td class="small">${esc(t.note || '')}</td>
          <td><span class="pill ${t.status === 'disputed' ? 'red' : 'amber'}">${t.status === 'disputed' ? 'Rider says wrong' : 'Waiting for rider'}</span></td>
          <td style="white-space:nowrap"><button class="btn sm green" data-ok="${t.id}">Confirm</button> <button class="btn sm ghost" data-void="${t.id}">Cancel it</button></td></tr>`).join('') || '<tr><td colspan="7" class="muted">Nothing to check.</td></tr>'}
        </tbody></table></div></div>
      <div class="panel"><h3>Add or remove wallet money</h3><form id="adj" class="grid3">
        <select class="input" name="user" required><option value="">Choose rider…</option>${(profiles || []).filter((p) => p.role === 'rider').sort((a, b) => (a.full_name || '').localeCompare(b.full_name || '')).map((p) => `<option value="${p.id}">${esc(p.full_name || p.phone || p.id)}</option>`).join('')}</select>
        <input class="input" name="amount" type="number" step="0.01" required placeholder="Amount, e.g. 20 or -20">
        <input class="input" name="note" placeholder="Reason" required>
        <button class="btn sun">Save</button></form></div>
      <div class="panel"><h3>Rider balances</h3><div class="tablewrap"><table><thead><tr><th>Rider</th><th>Phone</th><th>Balance</th></tr></thead><tbody>
        ${rows.map(([id, v]) => `<tr><td>${esc(names[id]?.full_name || '—')}</td><td>${esc(names[id]?.phone || '')}</td><td><b>${money2(v)}</b></td></tr>`).join('') || '<tr><td colspan="3" class="muted">No wallet balances yet.</td></tr>'}
      </tbody></table></div></div>`;
    const act = async (action, id) => { const { error } = await sb.rpc('admin_wallet', { p_action: action, p_tx_id: id }); if (error) return toast(errMsg(error), true); toast(action === 'confirm' ? 'Added to the rider\'s wallet' : 'Cancelled — not added'); load(); };
    $$('[data-ok]').forEach((b) => (b.onclick = () => act('confirm', b.dataset.ok)));
    $$('[data-void]').forEach((b) => (b.onclick = () => confirm('Cancel this change credit? The rider will not get it.') && act('void', b.dataset.void)));
    $('#adj').onsubmit = async (e) => {
      e.preventDefault(); const f = e.target;
      const { error } = await sb.rpc('admin_wallet', { p_action: 'adjust', p_user: f.user.value, p_amount: +f.amount.value, p_note: f.note.value.trim() });
      if (error) return toast(errMsg(error), true);
      toast('Wallet updated'); load();
    };
  };
  load();
}

// ---------- Zi Kipani posters (adverts): pop up once per person after sign-in, then listed in the app
async function adminPromos(m) {
  const toLocal = (d) => { const x = new Date(d); x.setMinutes(x.getMinutes() - x.getTimezoneOffset()); return x.toISOString().slice(0, 16); };
  const places = await allPlaces().catch(() => []);
  m.innerHTML = `<h2>Zi Kipani posters</h2>
    <p class="muted small" style="margin:-10px 0 14px">Each new poster pops up <b>once</b> for every rider and driver the next time they open the app — after that it never pops up again for them, even if they just close it. While it's running it stays listed under <b>Zi Kipani around you</b>, with a "Get a ride there" button.</p>
    <form id="pf" class="panel"><h3>Add a poster</h3>
      <div class="grid2">
        <div class="field"><label>Title</label><input class="input" name="title" required placeholder="e.g. Sip & Paint at The Spot"></div>
        <div class="field"><label>Short line under the title</label><input class="input" name="subtitle" placeholder="e.g. Sat 5 Dec · packages from R500"></div>
        <div class="field"><label>Poster image</label><input class="input" type="file" name="img" accept="image/*" required></div>
        <div class="field"><label>Venue (for "Get a ride there")</label><select class="input" name="venue"><option value="">No ride button</option>${places.sort((a, b) => a.name.localeCompare(b.name)).map((x, i) => `<option value="${places.indexOf(x)}">${esc(x.name)}</option>`).join('')}</select></div>
        <div class="field"><label>Show from</label><input class="input" type="datetime-local" name="starts_at" value="${toLocal(new Date())}" required></div>
        <div class="field"><label>Stop showing after</label><input class="input" type="datetime-local" name="ends_at" required></div>
        <div class="field"><label>Button text (optional)</label><input class="input" name="cta_label" placeholder="WhatsApp to book a table"></div>
        <div class="field"><label>Button link or WhatsApp number (optional)</label><input class="input" name="cta" placeholder="064 911 1691 or https://…"></div>
        <div class="field"><label>Who sees it</label><select class="input" name="audience"><option value="all">Riders and drivers</option><option value="rider">Riders only</option><option value="driver">Drivers only</option></select></div>
        <div class="field"><label>Pop-up</label><label class="check" style="margin-top:6px"><input type="checkbox" name="popup" checked><span>Pop up once for everyone</span></label></div>
      </div>
      <button class="btn sun" id="pfGo">Publish poster</button>
    </form>
    <div id="pl"><p class="muted">Loading…</p></div>`;
  const load = async () => {
    const [{ data: list }, { data: stats }] = await Promise.all([
      sb.from('promos').select('*').order('created_at', { ascending: false }), sb.rpc('promo_stats'),
    ]);
    const st = Object.fromEntries((stats || []).map((x) => [x.promo_id, x]));
    const now = Date.now();
    $('#pl').innerHTML = `<div class="panel"><h3>Posters</h3><div class="stack">${(list || []).map((p) => {
      const live = p.active && new Date(p.starts_at) <= now && (!p.ends_at || new Date(p.ends_at) > now);
      const s = st[p.id] || { seen: 0, rides: 0, links: 0, closed: 0 };
      return `<div class="promo-row"><img src="${esc(promoImg(p.image_url))}" alt="">
        <div class="grow"><b>${esc(p.title)}</b> <span class="pill ${live ? 'green' : ''}">${live ? 'Live' : !p.active ? 'Off' : new Date(p.starts_at) > now ? 'Scheduled' : 'Ended'}</span>
          <div class="small muted">${esc(p.venue_name || 'No venue')} · ${when(p.starts_at)} → ${p.ends_at ? when(p.ends_at) : 'no end'} · ${p.audience === 'all' ? 'everyone' : p.audience + 's'}${p.popup ? ' · pop-up' : ''}</div>
          <div class="small" style="margin-top:6px"><b>${s.seen}</b> people saw it · <b>${s.rides}</b> tapped Get a ride · <b>${s.links}</b> tapped the button · ${s.closed} closed it</div></div>
        <div class="row" style="gap:6px"><button class="btn sm ghost" data-tog="${p.id}" data-on="${p.active ? 1 : 0}">${p.active ? 'Turn off' : 'Turn on'}</button><button class="btn sm ghost" data-del="${p.id}" style="color:#B3261E">Delete</button></div></div>`;
    }).join('') || '<p class="muted">No posters yet.</p>'}</div></div>`;
    $$('[data-tog]').forEach((b) => (b.onclick = async () => { const { error } = await sb.from('promos').update({ active: b.dataset.on !== '1' }).eq('id', b.dataset.tog); if (error) return toast(errMsg(error), true); load(); }));
    $$('[data-del]').forEach((b) => (b.onclick = async () => { if (!confirm('Delete this poster and its numbers?')) return; const { error } = await sb.from('promos').delete().eq('id', b.dataset.del); if (error) return toast(errMsg(error), true); toast('Deleted'); load(); }));
  };
  $('#pf').onsubmit = async (e) => {
    e.preventDefault();
    const f = e.target, btn = $('#pfGo'); btn.disabled = true; btn.textContent = 'Uploading…';
    try {
      const file = f.img.files[0]; if (!file) throw new Error('Choose a poster image');
      const blob = await shrinkImage(file, 1600);
      const path = `promos/${Date.now()}.jpg`;
      const { error: ue } = await sb.storage.from('umdriveni').upload(path, blob, { contentType: 'image/jpeg' });
      if (ue) throw ue;
      const url = sb.storage.from('umdriveni').getPublicUrl(path).data.publicUrl;
      const v = f.venue.value !== '' ? places[+f.venue.value] : null;
      let cta = f.cta.value.trim();
      if (cta && !/^https?:\/\//.test(cta)) { const d = cta.replace(/\D/g, '').replace(/^0/, '27'); cta = d.length >= 10 ? `https://wa.me/${d}` : ''; }
      const row = { title: f.title.value.trim(), subtitle: f.subtitle.value.trim() || null, image_url: url,
        venue_name: v?.name || null, lat: v?.lat ?? null, lng: v?.lng ?? null,
        starts_at: new Date(f.starts_at.value).toISOString(), ends_at: new Date(f.ends_at.value).toISOString(),
        popup: f.popup.checked, audience: f.audience.value, cta_label: cta ? (f.cta_label.value.trim() || (/wa\.me/.test(cta) ? 'WhatsApp' : 'More info')) : null, cta_url: cta || null };
      if (new Date(row.ends_at) <= new Date(row.starts_at)) throw new Error('The end must be after the start');
      const { error } = await sb.from('promos').insert(row);
      if (error) throw error;
      toast('Poster published'); f.reset(); load();
    } catch (err) { toast(errMsg(err), true); }
    btn.disabled = false; btn.textContent = 'Publish poster';
  };
  load();
}


// ---------- Areas (regions) and partner companies
async function regionsPanel() {
  const [{ data: regs }, { data: partners }] = await Promise.all([
    sb.from('regions').select('*').order('sort'),
    sb.from('profiles').select('*').eq('role', 'partner').order('created_at'),
  ]);
  const box = $('#regPanel'); if (!box) return;
  box.innerHTML = `<h3>Areas</h3><p class="small muted" style="margin:-6px 0 14px">Rides start inside one of these circles. Drivers only get ride requests from their own area. The driver drives out from the area's centre, so that's where the fare is counted from. A partner company that runs an area gets its share of every completed fare there, taken from your commission.</p>
    ${(regs || []).map((r) => `<form class="grid3 reg-row" data-rid="${r.id}">
      <div><label>Name</label><input class="input" name="name" value="${esc(r.name)}" required></div>
      <div><label>Centre latitude</label><input class="input" name="center_lat" type="number" step="0.00001" value="${r.center_lat}"></div>
      <div><label>Centre longitude</label><input class="input" name="center_lng" type="number" step="0.00001" value="${r.center_lng}"></div>
      <div><label>Radius (km)</label><input class="input" name="radius_km" type="number" step="0.5" value="${r.radius_km}"></div>
      <div><label>Partner company</label><input class="input" name="partner_name" value="${esc(r.partner_name || '')}" placeholder="None"></div>
      <div><label>Partner share (% of each fare)</label><input class="input" name="partner_share_pct" type="number" step="0.5" min="0" max="${S.settings.commission_pct}" value="${r.partner_share_pct}"></div>
      <div style="align-self:end"><button class="btn sm">Save ${esc(r.name)}</button></div></form>`).join('')}`;
  $$('.reg-row', box).forEach((f) => (f.onsubmit = async (e) => {
    e.preventDefault();
    const v = Object.fromEntries(new FormData(f));
    const row = { name: v.name.trim(), center_lat: +v.center_lat, center_lng: +v.center_lng, radius_km: +v.radius_km, partner_name: v.partner_name.trim() || null, partner_share_pct: +v.partner_share_pct || 0 };
    if (row.partner_share_pct > +S.settings.commission_pct) return toast(`The partner share can't be more than your ${S.settings.commission_pct}% commission`, true);
    const { error } = await sb.from('regions').update(row).eq('id', f.dataset.rid);
    if (error) return toast(errMsg(error), true);
    Object.assign(regionById(f.dataset.rid) || {}, row); toast('Area saved');
  }));
  const pbox = $('#partnerPanel');
  const { data: invites } = await sb.from('partner_invites').select('*').order('created_at', { ascending: false });
  const site = 'https://www.umdriveni.app';
  const inviteText = (i) => `Hi ${i.company_name},\n\nYou're invited to run Umdriveni in ${regionName(i.region)} as our area partner.\n\nCreate your partner profile here:\n${site}/partner?email=${encodeURIComponent(i.email)}&code=${i.code}\n\nEmail: ${i.email}\nInvite code: ${i.code}\n\nFill in your details and choose your own password. You'll then see your area's ride requests, trips, drivers, cars, places and your earnings.\n\nQuestions? WhatsApp us on 064 530 9892.\n\nUmdriveni`;
  pbox.innerHTML = `<h3>Partner admins</h3><p class="small muted" style="margin:-6px 0 14px">A partner company runs an area for you. Invite them by email: they open the link, fill in their own details and choose their own password. After that they see only their area: ride requests, trips, their earnings, drivers, cars (view only), places (they can add) and the live map. No riders, money settings, wallets, posters or other areas.</p>
    <div class="stack">${(partners || []).map((p) => `<div class="kv"><span><b>${esc(p.full_name)}</b> · ${esc(p.email)} · ${esc(p.phone || '')}</span><span><span class="pill green">${esc(regionName(p.region))}</span> <button class="btn sm ghost" data-psusp="${p.id}" data-a="${p.is_active}">${p.is_active ? 'Suspend' : 'Reactivate'}</button></span></div>`).join('')}
      ${(invites || []).filter((i) => !i.used_at).map((i) => `<div class="kv"><span><b>${esc(i.company_name)}</b> · ${esc(i.email)} · <span class="pill">Invite code ${esc(i.code)}</span></span><span><span class="pill">${esc(regionName(i.region))} · waiting to sign up</span> <button class="btn sm ghost" data-icopy="${esc(i.email)}">Copy invite</button> <a class="btn sm ghost" href="mailto:${esc(i.email)}?subject=${encodeURIComponent('Your Umdriveni partner invite')}&body=${encodeURIComponent(inviteText(i))}">Email invite</a> <button class="btn sm ghost" data-idel="${esc(i.email)}">Cancel</button></span></div>`).join('')}
      ${!(partners || []).length && !(invites || []).some((i) => !i.used_at) ? '<p class="muted small">No partner admins yet.</p>' : ''}</div>
    <form id="addInvite" class="grid3" style="margin-top:14px">
      <div><label>Company name</label><input class="input" name="company_name" required></div>
      <div><label>Email</label><input class="input" name="email" type="email" required></div>
      <div><label>Area</label><select class="input" name="region">${(regs || []).map((r) => `<option value="${r.id}" ${r.id === 'aliwal' ? 'selected' : ''}>${esc(r.name)}</option>`).join('')}</select></div>
      <div style="align-self:end"><button class="btn sun">Create invite</button></div></form>`;
  $$('[data-psusp]', pbox).forEach((b) => (b.onclick = async () => { const { error } = await sb.from('profiles').update({ is_active: b.dataset.a !== 'true' }).eq('id', b.dataset.psusp); if (error) return toast(errMsg(error), true); regionsPanel(); }));
  $$('[data-icopy]', pbox).forEach((b) => (b.onclick = () => { navigator.clipboard.writeText(inviteText(invites.find((i) => i.email === b.dataset.icopy))); toast('Invite copied: paste it in an email or WhatsApp'); }));
  $$('[data-idel]', pbox).forEach((b) => (b.onclick = async () => { if (!confirm('Cancel this invite?')) return; const { error } = await sb.from('partner_invites').delete().eq('email', b.dataset.idel); error ? toast(errMsg(error), true) : regionsPanel(); }));
  $('#addInvite').onsubmit = async (e) => {
    e.preventDefault();
    const f = Object.fromEntries(new FormData(e.target));
    const { error } = await sb.from('partner_invites').upsert({ email: f.email.trim().toLowerCase(), company_name: f.company_name.trim(), region: f.region, used_at: null, used_by: null });
    if (error) return toast(errMsg(error), true);
    await regionsPanel(); toast('Invite created: send it with Email invite or Copy invite');
  };
}
