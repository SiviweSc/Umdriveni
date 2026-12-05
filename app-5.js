// =====================================================================
//  ADMIN
// =====================================================================
const ADMIN_TABS = [['requests', 'Ride requests'], ['overview', 'Overview'], ['live', 'Live map'], ['rides', 'Rides'], ['drivers', 'Drivers'], ['cars', 'Cars'], ['places', 'Places'], ['riders', 'Riders'], ['applications', 'Driver applications'], ['wallets', 'Wallets'], ['promos', 'Zi Kipani posters'], ['settings', 'Rates & settings']];
let adminTab = 'requests';

function renderAdmin() {
  const p = S.profile;
  app.innerHTML = `<div class="admin-shell">
    <header class="admin-top">
      <div class="brand">${I.mark.replace('class="mark"', 'class="mark sm"')}Umdriveni <span class="pill green">Admin</span></div>
      <div class="row"><span class="who small muted">${esc(p.full_name || p.email)}</span><button class="circle" id="menuBtn" aria-label="Menu">${I.menu}</button></div>
    </header>
    <div class="admin"><nav class="side">${ADMIN_TABS.map(([k, l]) => `<button data-tab="${k}" class="${adminTab === k ? 'on' : ''}">${l}</button>`).join('')}<p class="side-foot">${POWERED}</p></nav><main class="main" id="main"></main></div>
  </div>`;
  $('#menuBtn').onclick = openMenu;
  $$('[data-tab]').forEach((b) => (b.onclick = () => { adminTab = b.dataset.tab; runCleanup(); renderAdmin(); }));
  ({ overview: adminOverview, live: adminLive, rides: adminRides, drivers: adminDrivers, cars: adminCars, places: adminPlaces, riders: adminRiders, requests: adminRequests, applications: adminApplications, wallets: adminWallets, promos: adminPromos, settings: adminSettings })[adminTab]($('#main'));
}

async function adminOverview(m) {
  m.innerHTML = `<h2>Overview</h2><div class="seg" id="range">${[['1', 'Today'], ['7', '7 days'], ['30', '30 days'], ['365', '12 months']].map(([d, l]) => `<button data-d="${d}">${l}</button>`).join('')}</div><div id="ov"><p class="muted">Loading…</p></div>`;
  const load = async (days) => {
    $$('#range button').forEach((b) => b.classList.toggle('on', b.dataset.d === days));
    const since = new Date(); since.setHours(0, 0, 0, 0); since.setDate(since.getDate() - (days - 1));
    const [{ data: rides }, { data: profiles }, { data: status }] = await Promise.all([
      sb.from('rides').select('*').gte('requested_at', since.toISOString()),
      sb.from('profiles').select('id,full_name,role'),
      sb.from('driver_status').select('*').eq('online', true),
    ]);
    const done = (rides || []).filter((r) => r.status === 'completed');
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
        <div class="stat hl"><div class="tiny" style="opacity:.7">Your share (${S.settings.commission_pct}%)</div><div class="n">${money2(sum(done, 'platform_fee'))}</div></div>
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
  m.innerHTML = `<h2>Live map</h2><p class="muted small" style="margin:-10px 0 14px">Car icons = online drivers · green = waiting ride requests · refreshes every 10 seconds</p><div class="adminmap" id="amap"></div><div id="livelist" style="margin-top:16px"></div>`;
  const map = makeMap($('#amap'), { zoom: 13 });
  addPoiLayer(map).catch(() => {});
  const layer = L.layerGroup().addTo(map);
  const load = async () => {
    const [{ data: st }, { data: rides }, { data: profiles }] = await Promise.all([
      sb.from('driver_status').select('*'), sb.from('rides').select('*').in('status', ACTIVE), sb.from('profiles').select('id,full_name').eq('role', 'driver'),
    ]);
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
  m.innerHTML = `<h2>Rides</h2><div class="seg" id="fs">${['all', ...ACTIVE, 'completed', 'cancelled'].map((s) => `<button data-s="${s}">${s.replace('_', ' ')}</button>`).join('')}</div><div class="panel tablewrap" id="rt"></div>`;
  const load = async () => {
    $$('#fs button').forEach((b) => b.classList.toggle('on', b.dataset.s === filter));
    let q = sb.from('rides').select('*').order('requested_at', { ascending: false }).limit(200);
    if (filter !== 'all') q = q.eq('status', filter);
    const [{ data }, { data: profiles }] = await Promise.all([q, sb.from('profiles').select('id,full_name')]);
    const n = Object.fromEntries((profiles || []).map((p) => [p.id, p.full_name]));
    $('#rt').innerHTML = `<table><thead><tr><th>When</th><th>Rider</th><th>Driver</th><th>Route</th><th>Km</th><th>Fare</th><th>Your share</th><th>Status</th><th></th></tr></thead><tbody>
      ${(data || []).map((r) => `<tr><td>${when(r.requested_at)}</td><td>${r.rider_id ? esc(n[r.rider_id] || '') : '<i class="muted">deleted account</i>'}</td><td>${esc(n[r.driver_id] || '—')}</td>
        <td class="small">${esc(r.pickup_address)} → ${esc(r.dropoff_address)}</td><td>${Number(r.est_distance_km).toFixed(1)}</td>
        <td>${money(r.final_fare ?? r.est_fare)}</td><td>${r.platform_fee != null ? money2(r.platform_fee) : '—'}</td>
        <td><span class="pill ${STATUS_PILL[r.status]}">${r.status.replace('_', ' ')}</span>${r.status === 'cancelled' ? `<div class="tiny muted" style="margin-top:4px;max-width:200px">by ${esc(r.cancelled_by || '?')}${r.cancel_reason ? ': ' + esc(r.cancel_reason) : ''}</div>` : ''}</td>
        <td>${ACTIVE.includes(r.status) ? `<button class="btn sm ghost" data-cancel="${r.id}">Cancel</button>` : ''}</td></tr>`).join('') || '<tr><td colspan="9" class="muted">No rides.</td></tr>'}
      </tbody></table>`;
    $$('[data-cancel]').forEach((b) => (b.onclick = async () => { const why = prompt('Cancel this ride? Reason (riders and drivers will see this):', 'Cancelled by the Umdriveni office'); if (why === null) return; const { error } = await sb.rpc('cancel_ride', { p_ride_id: b.dataset.cancel, p_reason: why }); error ? toast(errMsg(error), true) : (toast('Ride cancelled'), load()); }));
  };
  $$('#fs button').forEach((b) => (b.onclick = () => { filter = b.dataset.s; load(); }));
  load();
}

