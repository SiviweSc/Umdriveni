// =====================================================================
//  ADMIN
// =====================================================================
const ADMIN_TABS = [['requests', 'Ride requests'], ['overview', 'Overview'], ['live', 'Live map'], ['rides', 'Rides'], ['earnings', 'Partner earnings'], ['drivers', 'Drivers'], ['cars', 'Cars'], ['places', 'Places'], ['riders', 'Riders'], ['applications', 'Driver applications'], ['wallets', 'Wallets'], ['promos', 'Zi Kipani posters'], ['settings', 'Rates & settings']];
let adminTab = 'requests';
// owner (admin) sees everything and can filter by region; a partner company sees only its own region
const PARTNER_TABS = ['earnings', 'requests', 'live', 'rides', 'drivers', 'cars', 'places'];
const isOwner = () => S.profile?.role === 'admin';
const adminRegion = () => (isOwner() ? S.adminRegion || '' : S.profile?.region || '');
const byRegion = (q) => (adminRegion() ? q.eq('region', adminRegion()) : q);   // rides, driver profiles
const inAdminRegion = (p) => !adminRegion() || regionOf(p)?.id === adminRegion();
const regionLabel = () => (adminRegion() ? regionName(adminRegion()) : 'All areas');

function renderAdmin() {
  const p = S.profile;
  const tabs = isOwner() ? ADMIN_TABS : PARTNER_TABS.map((k) => ADMIN_TABS.find(([t]) => t === k));
  if (!isOwner() && !S.partnerStarted) { S.partnerStarted = true; adminTab = 'earnings'; }
  if (!tabs.some(([k]) => k === adminTab)) adminTab = tabs[0][0];
  if (adminRegion()) setRegion(regionById(adminRegion()));
  app.innerHTML = `<div class="admin-shell">
    <header class="admin-top">
      <div class="brand">${I.mark.replace('class="mark"', 'class="mark sm"')}Umdriveni <span class="pill green">${isOwner() ? 'Admin' : esc(regionName(p.region)) + ' partner'}</span></div>
      <div class="row">${isOwner() && REGIONS().length > 1 ? `<label class="region-pick"><span class="tiny muted">Showing</span><select class="input" id="regSel"><option value="">All areas</option>${REGIONS().map((r) => `<option value="${r.id}" ${S.adminRegion === r.id ? 'selected' : ''}>${esc(r.name)}</option>`).join('')}</select></label>` : ''}
        <span class="who small muted">${esc(p.full_name || p.email)}</span><button class="circle" id="menuBtn" aria-label="Menu">${I.menu}</button></div>
    </header>
    <div class="admin"><nav class="side"><a class="new-dash" href="/admin">✨ New dashboard</a>${tabs.map(([k, l]) => `<button data-tab="${k}" class="${adminTab === k ? 'on' : ''}">${k === 'earnings' && !isOwner() ? 'My earnings' : l}</button>`).join('')}<p class="side-foot">${POWERED}</p></nav><main class="main" id="main"></main></div>
  </div>`;
  $('#menuBtn').onclick = openMenu;
  $('#regSel') && ($('#regSel').onchange = (e) => { S.adminRegion = e.target.value; seen('umd_admin_region', S.adminRegion); runCleanup(); renderAdmin(); });
  $$('[data-tab]').forEach((b) => (b.onclick = () => { adminTab = b.dataset.tab; runCleanup(); renderAdmin(); }));
  ({ overview: adminOverview, live: adminLive, rides: adminRides, earnings: adminEarnings, drivers: adminDrivers, cars: adminCars, places: adminPlaces, riders: adminRiders, requests: adminRequests, applications: adminApplications, wallets: adminWallets, promos: adminPromos, settings: adminSettings })[adminTab]($('#main'));
}

async function adminOverview(m) {
  m.innerHTML = `<h2>Overview · ${esc(regionLabel())}</h2><div class="seg" id="range">${[['1', 'Today'], ['7', '7 days'], ['30', '30 days'], ['365', '12 months']].map(([d, l]) => `<button data-d="${d}">${l}</button>`).join('')}</div><div id="ov"><p class="muted">Loading…</p></div>`;
  const load = async (days) => {
    $$('#range button').forEach((b) => b.classList.toggle('on', b.dataset.d === days));
    const since = new Date(); since.setHours(0, 0, 0, 0); since.setDate(since.getDate() - (days - 1));
    let [{ data: rides }, { data: profiles }, { data: status }] = await Promise.all([
      byRegion(sb.from('rides').select('*').gte('requested_at', since.toISOString())),
      sb.from('profiles').select('id,full_name,role,region'),
      sb.from('driver_status').select('*').eq('online', true),
    ]);
    const regDrivers = new Set((profiles || []).filter((p) => p.role === 'driver' && (!adminRegion() || p.region === adminRegion())).map((p) => p.id));
    status = (status || []).filter((s) => regDrivers.has(s.driver_id));
    const done = (rides || []).filter((r) => r.status === 'completed' && !r.is_test); // QA test trips never count
    const sum = (a, k) => a.reduce((s, r) => s + Number(r[k] || 0), 0);
    const names = Object.fromEntries((profiles || []).map((p) => [p.id, p.full_name]));
    const byDriver = {};
    done.forEach((r) => {
      const d = (byDriver[r.driver_id] ||= { trips: 0, cash: 0, change: 0, earn: 0, other: 0 }); d.trips++;
      d.cash += +r.cash_received || 0; d.change += +r.change_credit || 0; d.earn += +r.driver_earnings || 0;
      if (r.payment_method !== 'cash' || +r.wallet_applied) d.other += 1;
    });
    const cardDone = done.filter((r) => r.payment_method === 'card');
    const walletUsed = sum(done, 'wallet_applied');
    const cancelled = (rides || []).filter((r) => r.status === 'cancelled').length;
    const ratings = done.filter((r) => r.rider_rating);
    $('#ov').innerHTML = `
      <div class="cards">
        <div class="stat hl"><div class="tiny" style="opacity:.7">Your share (${S.settings.commission_pct}%${sum(done, 'partner_share') ? ' less partner share' : ''})</div><div class="n">${money2(sum(done, 'platform_fee') - sum(done, 'partner_share') - sum(done, 'discount_amount'))}</div></div>
        ${sum(done, 'partner_share') ? `<div class="stat"><div class="tiny muted">Partner share${adminRegion() ? ` (${esc(regionName(adminRegion()))} ${regionById(adminRegion())?.partner_share_pct || 0}%)` : ''}</div><div class="n">${money2(sum(done, 'partner_share'))}</div></div>` : ''}
        <div class="stat"><div class="tiny muted">Total fares</div><div class="n">${money2(sum(done, 'final_fare'))}</div></div>
        <div class="stat"><div class="tiny muted">Driver earnings</div><div class="n">${money2(sum(done, 'driver_earnings'))}</div></div>
        <div class="stat"><div class="tiny muted">Completed trips</div><div class="n">${done.length}</div></div>
        <div class="stat"><div class="tiny muted">Cancelled</div><div class="n">${cancelled}</div></div>
        <div class="stat"><div class="tiny muted">Drivers online</div><div class="n">${(status || []).length}</div></div>
        <div class="stat"><div class="tiny muted">Registered riders</div><div class="n">${(profiles || []).filter((p) => p.role === 'rider').length}</div></div>
        <div class="stat"><div class="tiny muted">Avg rating</div><div class="n">${ratings.length ? (sum(ratings, 'rider_rating') / ratings.length).toFixed(1) + '★' : '—'}</div></div>
      </div>
      <div class="cards" style="margin-top:12px">
        <div class="stat"><div class="tiny muted">Card payments (Yoco)</div><div class="n">${money2(sum(cardDone, 'paid_amount'))}</div></div>
        <div class="stat"><div class="tiny muted">Paid from rider wallets</div><div class="n">${money2(walletUsed)}</div></div>
        <div class="stat"><div class="tiny muted">Change sent to wallets</div><div class="n">${money2(sum(done, 'change_credit'))}</div></div></div>
      <div class="panel"><h3>Settling up with drivers</h3><p class="small muted" style="margin:-6px 0 12px">Each driver keeps the cash they collect (including any change they put in a rider's wallet instead of giving it back). Card and wallet money comes to you. So: <b>cash kept − driver earnings</b> = what the driver hands over. A negative number means you pay the driver. This keeps wallet change fair: the driver who kept the extra cash pays it in, and the driver who later carries that rider gets paid in full.</p>
        <div class="tablewrap"><table><thead><tr><th>Driver</th><th>Trips</th><th>Cash kept</th><th>…of which wallet change</th><th>Driver earnings</th><th>Balance</th></tr></thead><tbody>
        ${Object.entries(byDriver).map(([id, d]) => { const bal = d.cash - d.earn; return `<tr><td>${esc(names[id] || '—')}</td><td>${d.trips}</td><td>${money2(d.cash)}</td><td>${d.change ? money2(d.change) : '—'}</td><td>${money2(d.earn)}</td><td><b>${bal >= 0 ? `Driver owes you ${money2(bal)}` : `You owe driver ${money2(-bal)}`}</b></td></tr>`; }).join('') || '<tr><td colspan="6" class="muted">No completed trips in this period.</td></tr>'}
        </tbody></table></div></div>`;
  };
  $$('#range button').forEach((b) => (b.onclick = () => load(b.dataset.d)));
  load('1');
}

async function adminLive(m) {
  m.innerHTML = `<h2>Live map · ${esc(regionLabel())}</h2><p class="muted small" style="margin:-10px 0 14px">Car icons = online drivers · green = waiting ride requests · refreshes every 10 seconds</p><div class="adminmap" id="amap"></div><div id="livelist" style="margin-top:16px"></div>`;
  const map = makeMap($('#amap'), { zoom: 13 });
  addPoiLayer(map).catch(() => {});
  const layer = L.layerGroup().addTo(map);
  const load = async () => {
    let [{ data: st }, { data: rides }, { data: profiles }] = await Promise.all([
      sb.from('driver_status').select('*'), byRegion(sb.from('rides').select('*').in('status', ACTIVE)), byRegion(sb.from('profiles').select('id,full_name,region').eq('role', 'driver')),
    ]);
    const mine = new Set((profiles || []).map((p) => p.id));
    st = (st || []).filter((d) => mine.has(d.driver_id));
    const names = Object.fromEntries((profiles || []).map((p) => [p.id, p.full_name]));
    layer.clearLayers();
    (st || []).filter((d) => d.online && d.lat).forEach((d) => L.marker([d.lat, d.lng], { icon: carIcon() }).addTo(layer).bindTooltip(names[d.driver_id] || 'Driver'));
    (rides || []).filter((r) => r.status === 'requested').forEach((r) => L.marker([r.pickup_lat, r.pickup_lng], { icon: pinIcon('a') }).addTo(layer).bindTooltip('Waiting · ' + money(r.est_fare)));
    $('#livelist') && ($('#livelist').innerHTML = `<div class="panel"><h3>Active rides (${(rides || []).length})</h3>${(rides || []).map((r) => `<div class="kv"><span>${esc(r.pickup_address)} → ${esc(r.dropoff_address)}</span><span class="pill ${STATUS_PILL[r.status]}">${STATUS_LABEL[r.status]}${r.driver_id ? ' · ' + esc(names[r.driver_id] || '') : ''}</span></div>`).join('') || '<p class="muted small">No active rides.</p>'}</div>`);
  };
  load();
  const iv = setInterval(load, 10000); onCleanup(() => clearInterval(iv));
}

async function adminRides(m) {
  let filter = 'all';
  m.innerHTML = `<h2>Rides · ${esc(regionLabel())}</h2><div id="rsum"></div><div class="seg" id="fs">${['all', ...ACTIVE, 'completed', 'cancelled'].map((s) => `<button data-s="${s}">${s.replace('_', ' ')}</button>`).join('')}</div><div class="panel tablewrap" id="rt"></div>`;
  const load = async () => {
    $$('#fs button').forEach((b) => b.classList.toggle('on', b.dataset.s === filter));
    let q = byRegion(sb.from('rides').select('*').order('requested_at', { ascending: false }).limit(200));
    if (filter !== 'all') q = q.eq('status', filter);
    const [{ data }, { data: profiles }] = await Promise.all([q, sb.from('profiles').select('id,full_name')]);
    const n = Object.fromEntries((profiles || []).map((p) => [p.id, p.full_name]));
    const done = (data || []).filter((r) => r.status === 'completed');
    const share = done.reduce((t, r) => t + (+r.partner_share || 0), 0);
    $('#rsum').innerHTML = !isOwner() ? `<div class="cards" style="margin-bottom:14px"><div class="stat hl"><div class="tiny" style="opacity:.7">Your share (${regionById(S.profile.region)?.partner_share_pct || 0}% of fares)</div><div class="n">${money2(share)}</div></div>
      <div class="stat"><div class="tiny muted">Completed trips (latest 200)</div><div class="n">${done.length}</div></div><div class="stat"><div class="tiny muted">Total fares</div><div class="n">${money2(done.reduce((t, r) => t + (+r.final_fare || 0), 0))}</div></div></div>` : '';
    const showReg = isOwner() && !adminRegion() && REGIONS().length > 1;
    $('#rt').innerHTML = `<table><thead><tr><th>When</th>${showReg ? '<th>Area</th>' : ''}<th>Rider</th><th>Driver</th><th>Route</th><th>Km</th><th>Fare</th><th>${isOwner() ? 'Your share' : 'Partner share'}</th><th>Status</th><th></th></tr></thead><tbody>
      ${(data || []).map((r) => `<tr><td>${when(r.requested_at)}</td>${showReg ? `<td><span class="pill">${esc(regionName(r.region))}</span></td>` : ''}<td>${r.rider_id ? esc(n[r.rider_id] || '') : '<i class="muted">deleted account</i>'}</td><td>${esc(n[r.driver_id] || '—')}</td>
        <td class="small">${esc(r.pickup_address)} → ${esc(r.dropoff_address)}</td><td>${Number(r.est_distance_km).toFixed(1)}</td>
        <td>${money(r.final_fare ?? r.est_fare)}</td><td>${isOwner() ? (r.platform_fee != null ? money2(r.platform_fee - (+r.partner_share || 0)) : '—') : (r.status === 'completed' ? money2(r.partner_share) : '—')}</td>
        <td><span class="pill ${STATUS_PILL[r.status]}">${r.status.replace('_', ' ')}</span>${r.status === 'cancelled' ? `<div class="tiny muted" style="margin-top:4px;max-width:200px">by ${esc(r.cancelled_by || '?')}${r.cancel_reason ? ': ' + esc(r.cancel_reason) : ''}</div>` : ''}</td>
        <td>${ACTIVE.includes(r.status) ? `<button class="btn sm ghost" data-cancel="${r.id}">Cancel</button>` : ''}</td></tr>`).join('') || '<tr><td colspan="9" class="muted">No rides.</td></tr>'}
      </tbody></table>`;
    $$('[data-cancel]').forEach((b) => (b.onclick = async () => { const why = prompt('Cancel this ride? Reason (riders and drivers will see this):', 'Cancelled by the Umdriveni office'); if (why === null) return; const { error } = await sb.rpc('cancel_ride', { p_ride_id: b.dataset.cancel, p_reason: why }); error ? toast(errMsg(error), true) : (toast('Ride cancelled'), load()); }));
  };
  $$('#fs button').forEach((b) => (b.onclick = () => { filter = b.dataset.s; load(); }));
  load();
}



// ---------- Partner earnings: what the area's partner company makes (its % of every completed fare)
async function adminEarnings(m) {
  const own = isOwner();
  const regs = REGIONS().filter((r) => +r.partner_share_pct > 0 && (!adminRegion() || r.id === adminRegion()));
  if (!regs.length) { m.innerHTML = `<h2>Partner earnings</h2><p class="muted">No area has a partner share yet. Set one under Rates &amp; settings → Areas.</p>`; return; }
  const reg = regs.find((r) => r.id === (S.earnReg || regs[0].id)) || regs[0];
  const RANGES = [['1', 'Today'], ['7', '7 days'], ['30', '30 days'], ['month', 'This month'], ['365', '12 months']];
  m.innerHTML = `<h2>${own ? 'Partner earnings' : 'My earnings'} · ${esc(reg.name)}</h2>
    <p class="muted small" style="margin:-10px 0 14px">${esc(reg.partner_name || 'The partner')} earns <b>${reg.partner_share_pct}%</b> of every completed trip's fare in ${esc(reg.name)}${own ? `, taken out of your ${S.settings.commission_pct}% commission` : ''}. Cancelled trips earn nothing.</p>
    ${own && regs.length > 1 ? `<div class="seg" id="ereg">${regs.map((r) => `<button data-r="${r.id}" class="${r.id === reg.id ? 'on' : ''}">${esc(r.name)}</button>`).join('')}</div>` : ''}
    <div class="seg" id="erange">${RANGES.map(([d, l]) => `<button data-d="${d}">${l}</button>`).join('')}</div><div id="eout"><p class="muted">Loading…</p></div>`;
  $$('#ereg button').forEach((b) => (b.onclick = () => { S.earnReg = b.dataset.r; adminEarnings(m); }));
  const load = async (d) => {
    $$('#erange button').forEach((b) => b.classList.toggle('on', b.dataset.d === d));
    const since = new Date(); since.setHours(0, 0, 0, 0);
    if (d === 'month') since.setDate(1); else since.setDate(since.getDate() - (+d - 1));
    const [{ data: rides }, { data: drivers }] = await Promise.all([
      sb.from('rides').select('id,driver_id,final_fare,partner_share,completed_at,requested_at,status').eq('region', reg.id).eq('status', 'completed').gte('requested_at', since.toISOString()).order('requested_at', { ascending: false }).limit(2000),
      sb.from('profiles').select('id,full_name').eq('role', 'driver').eq('region', reg.id),
    ]);
    const rs = rides || [], sum = (a, k) => a.reduce((t, r) => t + (+r[k] || 0), 0);
    const names = Object.fromEntries((drivers || []).map((x) => [x.id, x.full_name]));
    const byDriver = {}, byDay = {};
    rs.forEach((r) => {
      const a = (byDriver[r.driver_id] ||= { trips: 0, fares: 0, share: 0 }); a.trips++; a.fares += +r.final_fare || 0; a.share += +r.partner_share || 0;
      const day = new Date(r.completed_at || r.requested_at).toLocaleDateString('en-ZA', { weekday: 'short', day: 'numeric', month: 'short' });
      const b = (byDay[day] ||= { trips: 0, share: 0 }); b.trips++; b.share += +r.partner_share || 0;
    });
    const share = sum(rs, 'partner_share');
    $('#eout').innerHTML = `<div class="cards">
        <div class="stat hl"><div class="tiny" style="opacity:.7">${own ? 'Partner earned' : 'You earned'}</div><div class="n">${money2(share)}</div></div>
        <div class="stat"><div class="tiny muted">Completed trips</div><div class="n">${rs.length}</div></div>
        <div class="stat"><div class="tiny muted">Total fares</div><div class="n">${money2(sum(rs, 'final_fare'))}</div></div>
        <div class="stat"><div class="tiny muted">Average per trip</div><div class="n">${rs.length ? money2(share / rs.length) : '—'}</div></div></div>
      <div class="grid2" style="margin-top:14px;align-items:start">
        <div class="panel tablewrap" style="margin:0"><h3>By driver</h3><table><thead><tr><th>Driver</th><th>Trips</th><th>Fares</th><th>${own ? 'Partner share' : 'Your share'}</th></tr></thead><tbody>
          ${Object.entries(byDriver).sort((a, b) => b[1].share - a[1].share).map(([id, a]) => `<tr><td>${esc(names[id] || 'Driver')}</td><td>${a.trips}</td><td>${money2(a.fares)}</td><td><b>${money2(a.share)}</b></td></tr>`).join('') || '<tr><td colspan="4" class="muted">No completed trips in this period.</td></tr>'}</tbody></table></div>
        <div class="panel tablewrap" style="margin:0"><h3>By day</h3><table><thead><tr><th>Day</th><th>Trips</th><th>${own ? 'Partner share' : 'Your share'}</th></tr></thead><tbody>
          ${Object.entries(byDay).map(([dname, b]) => `<tr><td>${esc(dname)}</td><td>${b.trips}</td><td><b>${money2(b.share)}</b></td></tr>`).join('') || '<tr><td colspan="3" class="muted">—</td></tr>'}</tbody></table></div></div>`;
  };
  $$('#erange button').forEach((b) => (b.onclick = () => load(b.dataset.d)));
  load('month');
}
