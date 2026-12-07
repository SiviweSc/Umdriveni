// =====================================================================
//  RIDER
// =====================================================================
async function renderRider() {
  shell(`<div class="mapwrap"><div class="map" id="map"></div><aside class="sheet"><div class="sheet-body" id="sheet"></div></aside></div>`,
    'Book a ride', `<button class="circle" id="locBtn" aria-label="My location">${I.locate}</button>`);
  const map = makeMap($('#map'), { noZoom: true });
  const layer = L.layerGroup().addTo(map);
  const carsLayer = L.layerGroup().addTo(map);
  const meLayer = L.layerGroup().addTo(map); // blue "you are here" dot
  // centre pin used when choosing a spot on the map (the map moves under it, like Uber / Bolt)
  $('.mapwrap').insertAdjacentHTML('beforeend', '<div class="centre-pin" id="cpin" hidden><div class="cp-label" id="cpLabel">Move the map</div><div class="cp-pin"></div><div class="cp-shadow"></div></div>');
  const st = { pickup: null, dropoff: null, quote: null, ride: null, tab: 'book', pay: 'cash', pax: 1, forOther: false, forName: '', forPhone: '', outside: false,
    note: '', gps: 'idle', gpsMsg: '', mapPick: null, mapHint: '', carsOnline: 0, useWallet: true, changes: [],
    useReward: true, promo: null, promoOpen: false, promoMsg: '', promoTried: false };
  // one discount per trip: a promo code if the rider applied one, otherwise an invite reward (if they have one)
  const rewardsLeft = () => +(S.rewards?.available || 0);
  const discPct = () => (st.promo ? +st.promo.percent : st.useReward && rewardsLeft() > 0 ? +S.rewards.pct : 0);
  const discUse = () => (st.quote ? discountFor(st.quote.fare, discPct()) : 0);
  // money taken from the wallet for this quote (if the rider chooses to use it), after the discount
  const walletUse = () => (st.useWallet && S.wallet?.balance > 0 && st.quote ? Math.min(S.wallet.balance, st.quote.fare - discUse()) : 0);
  const rideDisc = (r) => +r.discount_amount || 0;
  const rideDue = (r) => Math.max(0, r.est_fare - rideDisc(r) - (+r.wallet_applied || 0));
  const discLabel = (r) => (r.discount_kind === 'promo' ? `${+r.discount_pct}% off with ${r.discount_code}` : `${+r.discount_pct}% invite reward`);
  const onRewards = () => { if (!st.ride && st.tab === 'book' && !st.mapPick) paint(); };
  document.addEventListener('umd:rewards', onRewards); onCleanup(() => document.removeEventListener('umd:rewards', onRewards));
  $('#locBtn').onclick = () => st.gps !== 'busy' && useMyLocation();
  const onTrips = () => { if (!st.ride) { st.tab = 'history'; closeSearch(); exitMapPick(); paint(); } };
  // "Get a ride there" from a Zi Kipani poster
  const onGoto = (e) => {
    const p = e.detail;
    if (st.ride) return toast('Finish your current ride first', true);
    st.tab = 'book'; closeSearch(); exitMapPick();
    const name = p.venue_name || p.title;
    if (st.pickup && distKm(st.pickup, p) < 0.15) return toast(`You're already at ${name} 🎉`);
    choose({ lat: p.lat, lng: p.lng, name }, 'dropoff');
    if (!st.pickup) useMyLocation();
    toast(`Destination set: ${name}`);
  };
  const onPromos = () => { if (!st.ride && !st.mapPick) paint(); };
  document.addEventListener('umd:goto', onGoto); onCleanup(() => document.removeEventListener('umd:goto', onGoto));
  document.addEventListener('umd:promos', onPromos); onCleanup(() => document.removeEventListener('umd:promos', onPromos));
  document.addEventListener('umd:trips', onTrips); onCleanup(() => document.removeEventListener('umd:trips', onTrips));
  const needed = () => (!st.pickup ? 'pickup' : 'dropoff');
  // frequent spots as one-tap chips (this rider's own first, then Sterkspruit-wide); hides the spot you're already at
  const freqChips = () => {
    const f = st.freqAll || { mine: [], all: [] }, out = [];
    for (const x of [...f.mine.map((m) => ({ ...m, mine: true })), ...f.all]) {
      if (out.length >= 6 || !inArea(x) || out.some((o) => distKm(o, x) < 0.1)) continue;
      if ((st.pickup && distKm(st.pickup, x) < 0.15) || (st.dropoff && distKm(st.dropoff, x) < 0.15)) continue;
      out.push(x);
    }
    return out;
  };
  const loadFreq = async (force) => { st.freqAll = await getFrequentSpots(force).catch(() => null); if (!st.ride && st.tab === 'book' && !st.mapPick) paint(); };
  const WORD = { pickup: 'pickup', dropoff: 'destination' };

  // tap a shop / school / clinic icon on the map: ask what to use it for
  addPoiLayer(map, (p) => {
    if (st.ride || st.tab !== 'book' || st.outside === true) return;
    if (st.mapPick) return map.panTo([p.lat, p.lng]);
    const box = document.createElement('div');
    box.className = 'poi-pop';
    box.innerHTML = `<b>${esc(p.icon || '')} ${esc(p.name)}</b>${p.category ? `<div class="tiny muted">${esc(p.category)}</div>` : ''}
      <div class="row" style="gap:6px;margin-top:8px"><button class="btn sm ghost" data-use="pickup">Pickup here</button><button class="btn sm" data-use="dropoff">Go here</button></div>`;
    const pop = L.popup({ closeButton: false, offset: [0, -8], className: 'umd-pop' }).setLatLng([p.lat, p.lng]).setContent(box).openOn(map);
    $$('[data-use]', box).forEach((b) => (b.onclick = () => { map.closePopup(pop); choose({ ...p }, b.dataset.use); }));
  }).catch(() => {});

  // show online cars
  const loadCars = async () => {
    if (st.ride && ACTIVE.includes(st.ride.status) && st.ride.status !== 'requested') return carsLayer.clearLayers();
    const { data } = await sb.from('driver_status').select('lat,lng,online').eq('online', true);
    carsLayer.clearLayers();
    (data || []).filter((d) => d.lat).forEach((d) => L.marker([d.lat, d.lng], { icon: carIcon() }).addTo(carsLayer));
    st.carsOnline = (data || []).length;
    if (st.tab === 'book' && !st.ride) { const el = $('#carsOnline'); if (el) { el.lastChild.textContent = carsText(); el.classList.toggle('green', !!st.carsOnline); el.classList.toggle('live', !!st.carsOnline); } }
  };
  const carsText = () => st.carsOnline ? `${st.carsOnline} car${st.carsOnline > 1 ? 's' : ''} online` : 'No cars online';
  const iv = setInterval(loadCars, 15000); onCleanup(() => clearInterval(iv));

  const fit = () => {
    const pts = [st.pickup, st.dropoff].filter(Boolean);
    const mobile = innerWidth <= 760;
    const sh = $('.sheet')?.offsetHeight || innerHeight * 0.5;
    const pad = mobile ? { paddingTopLeft: [40, 90], paddingBottomRight: [40, Math.min(sh + 24, innerHeight - 200)] } : { paddingTopLeft: [440, 80], paddingBottomRight: [60, 60] };
    if (st.quote?.line) map.fitBounds(L.polyline(st.quote.line).getBounds(), pad);
    else if (pts.length === 2) map.fitBounds(L.latLngBounds(pts.map((x) => [x.lat, x.lng])), pad);
    else if (pts.length === 1) map.setView([pts[0].lat, pts[0].lng], 16);
  };
  const draw = () => {
    layer.clearLayers();
    if (st.mapPick) return; // the centre pin stands in for the marker while choosing
    if (st.pickup) L.marker([st.pickup.lat, st.pickup.lng], { icon: pinIcon('a') }).addTo(layer);
    if (st.dropoff) L.marker([st.dropoff.lat, st.dropoff.lng], { icon: pinIcon('b') }).addTo(layer);
    if (st.quote?.line) L.polyline(st.quote.line, ROUTE_STYLE).addTo(layer);
  };

  // set pickup or destination; works out the price once both are set
  const choose = async (p, which) => {
    if (which === 'pickup' && p) S.me = { lat: p.lat, lng: p.lng };
    if (!inArea(p)) return toast(`That spot is outside the Umdriveni areas (dotted circles: ${areaNames()}).`, true);
    if (which === 'dropoff' && st.pickup && regionOf(st.pickup)?.id !== regionOf(p)?.id) {
      const town = regionOf(st.pickup)?.name || 'your town';
      return toast(`Your pickup is in ${town}, so choose a destination in ${town}. Umdriveni trips stay in one town.`, true);
    }
    if (which === 'pickup') {
      const g = regionOf(p);
      if (g && g.id !== S.region?.id) { setRegion(g); seen('umd_region', g.id); loadFreq(true); }
      if (st.dropoff && regionOf(st.dropoff)?.id !== g?.id) { st.dropoff = null; toast(`Pickup is now in ${g?.name}. Choose a destination in ${g?.name}.`); }
    }
    const other = which === 'pickup' ? st.dropoff : st.pickup;
    if (other && distKm(other, p) < 0.15) return toast(`That's the same place as your ${which === 'pickup' ? 'destination' : 'pickup'}. Choose a different spot.`, true);
    p = { lat: p.lat, lng: p.lng, name: p.name || 'Finding the name…', icon: p.icon };
    st[which] = p; st.quote = null; if (which === 'pickup') st.note = '';
    paint(); draw(); fit();
    if (p.name === 'Finding the name…') { p.name = await placeLabel(p); paint(); }
    addRecent(p);
    if (st.pickup && st.dropoff) {
      const a = st.pickup, b = st.dropoff;
      const q = await priceTrip(a, b);
      if (st.pickup !== a || st.dropoff !== b || st.ride) return; // changed again while the price was loading
      st.quote = q;
      paint(); draw(); fit();
    }
  };

  // ---- "use my location"
  const showMe = (f) => {
    meLayer.clearLayers();
    L.circle([f.lat, f.lng], { radius: Math.min(f.acc, 500), color: '#2D7FF9', weight: 1, fillColor: '#2D7FF9', fillOpacity: 0.12, interactive: false }).addTo(meLayer);
    L.marker([f.lat, f.lng], { icon: L.divIcon({ className: 'me-dot', iconSize: [18, 18] }), interactive: false }).addTo(meLayer);
  };
  const useMyLocation = async (silent = false) => {
    if (st.ride) { if (party?.driver_lat) map.setView([party.driver_lat, party.driver_lng], 16); return; }
    st.gps = 'busy'; st.gpsMsg = ''; if (!st.mapPick) paint(); paintGpsRow();
    try {
      const f = await locateMe((x) => { showMe(x); if (!st.pickup && inArea(x)) map.setView([x.lat, x.lng], 16); });
      showMe(f); st.gps = 'idle'; paintGpsRow();
      { const g = regionOf(f); if (g && g.id !== S.region?.id) { setRegion(g); seen('umd_region', g.id); loadFreq(true); } }
      if (!inArea(f)) { st.outside = true; closeSearch(); paint(); return; } // not in Sterkspruit: offer to book for someone
      st.outside = false; closeSearch();
      if (f.acc > 80) {
        // rough fix (common indoors / on older phones): let them nudge the pin to the exact spot
        enterMapPick('pickup', f, `Your location is only accurate to about ${f.acc > 999 ? '1 km' : f.acc + ' m'}. Move the map so the pin is exactly where the driver should fetch you.`);
      } else {
        await choose({ lat: f.lat, lng: f.lng }, 'pickup');
      }
    } catch (e) {
      st.gps = 'error'; st.gpsMsg = GPS_HELP[e?.code] || GPS_HELP[2];
      if (!silent) toast(st.gpsMsg, true);
      paint(); paintGpsRow();
    }
  };
  const paintGpsRow = () => {
    const row = $('#gpsRow'); if (!row) return;
    row.innerHTML = st.gps === 'busy' ? '<span class="spin"></span><span><b>Finding your location…</b><div class="tiny muted">Stand outside or near a window for a faster fix</div></span>'
      : `<span class="ic">${I.locate}</span><span><b>Use my current location</b>${st.gpsMsg ? `<div class="tiny" style="color:#B3261E">${esc(st.gpsMsg)}</div>` : '<div class="tiny muted">Best when your phone\'s location is on</div>'}</span>`;
  };

  // ---- choose on the map: the map slides under a fixed pin
  let cpT = null;
  const updateCentreLabel = () => {
    const c = map.getCenter(), p = { lat: c.lat, lng: c.lng };
    const lbl = $('#cpLabel'), conf = $('#cpOk');
    if (!inArea(p)) { lbl.textContent = 'Outside the Umdriveni areas'; lbl.classList.add('bad'); if (conf) conf.disabled = true; return; }
    if (st.mapPick === 'dropoff' && st.pickup && regionOf(p)?.id !== regionOf(st.pickup)?.id) { lbl.textContent = `Outside ${regionOf(st.pickup)?.name}: trips stay in one town`; lbl.classList.add('bad'); if (conf) conf.disabled = true; return; }
    lbl.classList.remove('bad'); if (conf) conf.disabled = false;
    lbl.textContent = 'Finding the name…';
    clearTimeout(cpT); cpT = setTimeout(async () => { const n = await placeLabel(p); const cc = map.getCenter(); if (Math.abs(cc.lat - c.lat) < 1e-6 && Math.abs(cc.lng - c.lng) < 1e-6) { lbl.textContent = n; st.mapName = n; } }, 450);
  };
  const onMoveStart = () => { $('#cpin')?.classList.add('lift'); st.mapName = null; };
  const onMoveEnd = () => { $('#cpin')?.classList.remove('lift'); updateCentreLabel(); };
  const enterMapPick = (which, at, hint = '') => {
    closeSearch(); map.closePopup();
    st.mapPick = which; st.mapHint = hint; st.mapName = null;
    const start = at || st[which] || (which === 'dropoff' && st.pickup) || null;
    if (start) map.setView([start.lat, start.lng], Math.max(map.getZoom(), 16));
    $('#cpin').hidden = false; $('#cpin').dataset.k = which === 'pickup' ? 'a' : 'b';
    map.on('movestart', onMoveStart); map.on('moveend', onMoveEnd);
    draw(); paint(); updateCentreLabel();
  };
  const exitMapPick = () => {
    if (!st.mapPick) return;
    st.mapPick = null; $('#cpin').hidden = true;
    map.off('movestart', onMoveStart); map.off('moveend', onMoveEnd);
    draw();
  };
  const confirmMapPick = () => {
    const c = map.getCenter(), which = st.mapPick;
    const p = { lat: c.lat, lng: c.lng, name: st.mapName || undefined };
    exitMapPick();
    choose(p, which).then(() => { if (which === 'pickup' && !st.dropoff) openSearch('dropoff'); });
  };
  // a tap on the map starts "choose on map" at that spot (no more accidental pins)
  map.on('click', (e) => {
    if (st.ride || st.tab !== 'book' || st.outside === true) return;
    if (st.mapPick) return map.panTo(e.latlng);
    enterMapPick(needed(), { lat: e.latlng.lat, lng: e.latlng.lng });
  });

  // ---- full-screen search (keeps results above the phone keyboard)
  let searchEl = null, searchSeq = 0;
  const closeSearch = () => { if (searchEl) { searchEl.remove(); searchEl = null; } };
  const placeRow = (x, i, from) => {
    const d = from && x.lat ? distKm(from, x) : null;
    return `<button class="pl" data-i="${i}"><span class="ic">${esc(x.icon || '📍')}</span><span class="grow"><b>${esc(x.name)}</b>${x.sub || d != null ? `<div class="tiny muted">${esc(x.sub || '')}${x.sub && d != null ? ' · ' : ''}${d != null ? (d < 1 ? Math.round(d * 1000) + ' m' : d.toFixed(1) + ' km') + ' away' : ''}</div>` : ''}</span></button>`;
  };
  // which town the search is in: riders can switch on the pickup step; the destination stays in the pickup's town
  const townBar = (which) => {
    if (REGIONS().length < 2) return '';
    const cur = (which === 'dropoff' && st.pickup ? regionOf(st.pickup) : null) || S.region;
    if (which === 'dropoff' && st.pickup) return `<div class="town-bar"><span class="tiny muted">Places in</span> <b>${esc(cur?.name || '')}</b><span class="tiny muted"> · trips stay in one town</span></div>`;
    return `<div class="town-bar"><span class="tiny muted">Town</span>${REGIONS().map((r) => `<button class="town ${r.id === cur?.id ? 'on' : ''}" data-town="${r.id}">${esc(r.name)}</button>`).join('')}</div>`;
  };
  const openSearch = (which) => {
    closeSearch(); exitMapPick(); map.closePopup();
    const from = which === 'dropoff' ? st.pickup : null;
    searchEl = document.createElement('div');
    searchEl.className = 'search-screen';
    searchEl.innerHTML = `
      <div class="ss-top">
        <button class="circle" id="ssBack" aria-label="Back">${I.back}</button>
        <div class="ss-fields">
          <div class="ss-f ${which === 'pickup' ? 'on' : ''}" data-f="pickup"><span class="pin a"></span>${which === 'pickup' ? `<input id="ssQ" placeholder="${st.forOther ? 'Where should we fetch them?' : 'Where should we fetch you?'}" autocomplete="off" enterkeyhint="search" value="">` : `<span class="ss-v">${esc(st.pickup?.name || 'Set pickup')}</span>`}</div>
          <div class="ss-f ${which === 'dropoff' ? 'on' : ''}" data-f="dropoff"><span class="pin b"></span>${which === 'dropoff' ? '<input id="ssQ" placeholder="Where are you going?" autocomplete="off" enterkeyhint="search" value="">' : `<span class="ss-v">${esc(st.dropoff?.name || 'Where are you going?')}</span>`}</div>
        </div>
      </div>
      <div class="ss-body">
        ${townBar(which)}
        ${which === 'pickup' ? '<button class="pl gps" id="gpsRow"></button>' : ''}
        <button class="pl" id="ssMap"><span class="ic">🗺️</span><span><b>Choose on the map</b><div class="tiny muted">Move the map to put the pin on the exact spot</div></span></button>
        <div id="ssRes"></div>
      </div>`;
    document.body.appendChild(searchEl);
    const q = $('#ssQ', searchEl), res = $('#ssRes', searchEl);
    $('#ssBack', searchEl).onclick = closeSearch;
    $$('[data-f]', searchEl).forEach((f) => f.dataset.f !== which && (f.onclick = () => openSearch(f.dataset.f)));
    $('#ssMap', searchEl).onclick = () => enterMapPick(which);
    $$('[data-town]', searchEl).forEach((b) => (b.onclick = () => {
      const g = regionById(b.dataset.town); if (!g || g.id === S.region?.id) return;
      setRegion(g); seen('umd_region', g.id); loadFreq(true);
      if (st.pickup && regionOf(st.pickup)?.id !== g.id) st.pickup = null;
      if (st.dropoff && regionOf(st.dropoff)?.id !== g.id) st.dropoff = null;
      st.quote = null; draw(); map.setView([g.center_lat, g.center_lng], 14); paint(); openSearch(which);
    }));
    if ($('#gpsRow', searchEl)) { paintGpsRow(); $('#gpsRow', searchEl).onclick = () => st.gps !== 'busy' && useMyLocation(); }
    let list = [];
    const bind = () => $$('[data-i]', res).forEach((b) => (b.onclick = async () => {
      let x = list[b.dataset.i];
      if (x.resolve) { try { x = await x.resolve(); } catch { return toast('Could not find that place. Choose it on the map instead.', true); } }
      closeSearch();
      await choose({ lat: x.lat, lng: x.lng, name: x.name, icon: x.icon }, which);
      if (which === 'pickup' && !st.dropoff) openSearch('dropoff');
    }));
    const showDefault = async () => {
      const other = which === 'pickup' ? st.dropoff : st.pickup;
      const ok = (x) => x.lat && inMyRegion(x) && !(other && distKm(other, x) < 0.15) && !(st[which] && distKm(st[which], x) < 0.05);
      const taken = [];
      const take = (arr) => arr.filter((x) => { if (!ok(x) || taken.some((t) => distKm(t, x) < 0.1)) return false; taken.push(x); return true; });
      const fq = await getFrequentSpots().catch(() => ({ mine: [], all: [] }));
      const sections = [
        ['Your frequent spots', take(fq.mine.map((x) => ({ ...x, icon: '⭐', sub: `You've been here ${x.uses} times` })))],
        ['Recent', take(getRecent().map((r) => ({ ...r, sub: 'Recent' })))],
        [`Frequently used in ${S.region?.name || 'Sterkspruit'}`, take(fq.all.map((x) => ({ ...x, icon: '🔥', sub: timesText(x.uses) })))],
        [`Popular in ${S.region?.name || 'Sterkspruit'}`, take((await getPlaces().catch(() => [])).filter((p) => p.popular && regionOf(p)?.id === S.region?.id).map((p) => ({ ...p, icon: PLACE_ICON[p.category] || '📍', sub: p.category })))],
      ];
      list = []; let html = '';
      for (const [title, items] of sections) {
        if (!items.length) continue;
        html += `<div class="ss-h">${title}</div>` + items.map((x) => placeRow(x, list.push(x) - 1, from)).join('');
      }
      res.innerHTML = html;
      bind();
    };
    let qt;
    q.oninput = () => {
      clearTimeout(qt); const text = q.value.trim(); const seq = ++searchSeq;
      if (text.length < 2) return showDefault();
      qt = setTimeout(async () => {
        list = await searchLocal(text); // instant: our own places, OpenStreetMap places and recent ones
        if (seq !== searchSeq) return;
        res.innerHTML = `${list.map((x, i) => placeRow(x, i, from)).join('')}<div class="ss-more"><span class="spin"></span> Searching more places…</div>`;
        bind();
        const online = await searchOnline(text).catch(() => []);
        if (seq !== searchSeq) return;
        for (const x of online) if (x.resolve || !list.some((y) => y.name.toLowerCase() === x.name.toLowerCase() || (y.lat && distKm(x, y) < 0.05))) list.push(x);
        list = list.slice(0, 12);
        res.innerHTML = list.length ? list.map((x, i) => placeRow(x, i, from)).join('')
          : `<div class="ss-empty"><b>No places called "${esc(text)}" in ${esc(areaNames())}</b><div class="small muted" style="margin:4px 0 10px">Try a shop, school, clinic or village name, or put the pin on the map yourself.</div><button class="btn ghost sm" id="ssMap2">Choose on the map</button></div>`;
        $('#ssMap2', res) && ($('#ssMap2', res).onclick = () => enterMapPick(which));
        bind();
      }, 180);
    };
    showDefault();
    setTimeout(() => q.focus(), 60);
  };
  onCleanup(closeSearch);

  // ---- painting the side sheet
  const paint = () => {
    const el = $('#sheet'); if (!el) return;
    if (st.ride) return paintRide(el);
    if (st.tab === 'history') return paintHistory(el);
    const s = S.settings;
    if (st.outside === true) {
      el.innerHTML = `
        <div class="away">${I.mark}</div>
        <h2 style="margin-top:10px">You're not in an Umdriveni area</h2>
        <p class="muted" style="margin:8px 0 16px;font-weight:600">Umdriveni drives in ${esc(areaNames())}. Would you like to order a ride for a friend or family member who is there?</p>
        <button class="btn block" id="forFriend">Order a ride for someone</button>
        <button class="btn ghost block" style="margin-top:10px" id="notNow">I'm there, set pickup myself</button>`;
      $('#forFriend', el).onclick = () => { st.outside = 'ack'; st.forOther = true; meLayer.clearLayers(); paint(); openSearch('pickup'); };
      $('#notNow', el).onclick = () => { st.outside = 'ack'; meLayer.clearLayers(); paint(); openSearch('pickup'); };
      return;
    }
    if (st.mapPick) {
      const w = st.mapPick;
      el.innerHTML = `
        <h2>${w === 'pickup' ? (st.forOther ? 'Where should we fetch them?' : 'Where should we fetch you?') : 'Where are you going?'}</h2>
        <p class="small muted" style="margin:6px 0 14px">${esc(st.mapHint || 'Move the map until the pin is on the exact spot. Zoom in with two fingers.')}</p>
        <button class="btn block" id="cpOk">Confirm ${WORD[w]}</button>
        <button class="btn ghost block" style="margin-top:8px" id="cpSearch">Search instead</button>`;
      $('#cpOk', el).onclick = confirmMapPick;
      $('#cpSearch', el).onclick = () => openSearch(w);
      updateCentreLabel();
      return;
    }
    const ready = st.pickup && st.dropoff;
    st.freq = freqChips();
    el.innerHTML = `
      <div class="row between"><h2>${ready ? 'Your ride' : 'Where to?'}</h2><span class="pill ${st.carsOnline ? 'green live' : ''}" id="carsOnline"><span class="dot"></span>${carsText()}</span></div>
      ${!ready && S.promos?.length ? `<button class="zk-chip" id="zkBtn"><span class="zk-thumb" style="background-image:url('${esc(promoImg(S.promos[0].image_url))}')"></span><span class="grow"><b>Zi Kipani around you 🎉</b><span class="tiny">${esc(S.promos[0].title)}${S.promos.length > 1 ? ` + ${S.promos.length - 1} more` : ''}</span></span><span class="go">›</span></button>` : ''}
      <div class="locsearch" style="margin-top:14px">
        <button class="loc" data-open="pickup"><span class="pin a"></span><span class="grow"><div class="lbl">Pickup${st.forOther ? ' (for someone else)' : ''}</div>
          <div class="val ${st.pickup ? '' : 'ph'}">${st.pickup ? esc(st.pickup.name) : st.gps === 'busy' ? '<span class="spin"></span> Finding your location…' : 'Set pickup'}</div></span><span class="edit">${st.pickup ? 'Change' : ''}</span></button>
        <button class="loc" data-open="dropoff"><span class="pin b"></span><span class="grow"><div class="lbl">Destination</div>
          <div class="val ${st.dropoff ? '' : 'ph'}">${st.dropoff ? esc(st.dropoff.name) : 'Where are you going?'}</div></span><span class="edit">${st.dropoff ? 'Change' : ''}</span></button>
      </div>
      ${st.gps === 'error' && !st.pickup ? `<p class="tiny" style="color:#B3261E;margin:8px 4px 0">${esc(st.gpsMsg)}</p>` : ''}
      ${!ready && st.freq?.length ? `<div class="ss-h" style="padding:14px 4px 0">Frequent spots</div><div class="chips">${st.freq.map((x, i) => `<button data-fq="${i}">${x.mine ? '⭐' : '🔥'} ${esc(x.name)}</button>`).join('')}</div>` : ''}
      ${!ready ? `<div class="quick">
          ${!st.pickup ? `<button id="qGps">${I.locate}<span>My location</span></button>` : ''}
          <button id="qMap"><span>🗺️</span><span>Pin on map</span></button>
        </div>
        <p class="tiny muted" style="margin:10px 4px 0">From ${money(s.min_fare)} · ${money2(s.per_km)}/km · ${money2(s.per_min)}/min · counted from ${esc(S.region?.name || 'Sterkspruit')} town to your pickup, then to your destination</p>` : ''}
      ${st.quote ? `
        <div class="field" style="margin:12px 0 0"><input class="input" id="note" maxlength="80" placeholder="Note for the driver, e.g. green gate opposite the clinic" value="${esc(st.note)}"></div>
        <div class="fare" style="margin-top:12px">
          <div><div class="lbl">Your fare</div><div class="sub">${st.quote.km.toFixed(1)} km trip${st.quote.approachKm >= 0.5 ? ` + ${st.quote.approachKm.toFixed(1)} km from town to fetch you` : ''} · fixed price, paid upfront</div></div>
          <div class="price">${discUse() ? `<s class="was">${money(st.quote.fare)}</s>` : ''}${money(st.quote.fare - discUse())}</div>
        </div>
        <div class="who">
          <div class="small" style="font-weight:800">Who's riding?</div>
          <div class="seg2"><button data-who="me" class="${st.forOther ? '' : 'on'}">Me</button><button data-who="other" class="${st.forOther ? 'on' : ''}">Someone else</button></div>
          ${st.forOther ? `<div class="grid2 friend">
            <input class="input" id="fName" placeholder="Their name" value="${esc(st.forName)}" autocomplete="off">
            <input class="input" id="fPhone" type="tel" placeholder="Their cellphone" value="${esc(st.forPhone)}" autocomplete="off">
          </div><p class="tiny muted" style="margin:6px 2px 0">The driver will call them on arrival. You can share the live trip with them on WhatsApp.</p>` : ''}
        </div>
        <div class="pax">
          <div><div class="small" style="font-weight:800">Passengers</div><div class="tiny muted">${SIZES[sizeFor(st.pax)].label} car or bigger</div></div>
          <div class="stepper"><button data-pax="-1" aria-label="Fewer passengers" ${st.pax <= 1 ? 'disabled' : ''}>−</button><b>${st.pax}</b><button data-pax="1" aria-label="More passengers" ${st.pax >= 6 ? 'disabled' : ''}>+</button></div>
        </div>
        <div style="margin-top:14px"><div class="small" style="font-weight:800">Payment method</div>
          <div class="paychips">
            <button data-pay="card" class="${st.pay === 'card' ? 'on' : ''}" ${S.cards ? '' : 'disabled'}>Card<small>${S.cards ? 'pay in app' : 'coming soon'}</small></button>
            <button data-pay="cash" class="${st.pay === 'cash' ? 'on' : ''}">Cash<small>pay driver</small></button>
          </div>
          ${S.wallet?.balance > 0 ? `<label class="wallet-use"><input type="checkbox" id="useW" ${st.useWallet ? 'checked' : ''}><span class="grow"><b>Use my Umdriveni wallet</b><span class="tiny muted">${money2(S.wallet.balance)} available</span></span><b>−${money2(walletUse() || Math.min(S.wallet.balance, st.quote.fare))}</b></label>` : ''}
          ${discountBox()}
          <p class="tiny muted" style="margin:8px 2px 0">${payNote()}</p>
          </div></div>
        <div id="slide" style="margin-top:16px"></div>
        <p class="tiny muted" style="margin:8px 2px 0;text-align:center">By sliding you accept this price. A driver then makes their way to you.</p>` :
        (ready ? '<div class="fare" style="margin-top:14px"><div><div class="lbl">Estimated fare</div><div class="sub">Working out your price…</div></div><div class="price"><span class="spin"></span></div></div>' : '')}`;
    $$('[data-open]', el).forEach((b) => (b.onclick = () => openSearch(b.dataset.open)));
    $('#zkBtn', el) && ($('#zkBtn', el).onclick = openZiKipani);
    $$('[data-pay]', el).forEach((b) => (b.onclick = () => { st.pay = b.dataset.pay; paint(); }));
    $$('[data-fq]', el).forEach((b) => (b.onclick = () => { const x = st.freq[b.dataset.fq]; choose({ lat: x.lat, lng: x.lng, name: x.name }, needed()); }));
    $('#qGps', el) && ($('#qGps', el).onclick = () => st.gps !== 'busy' && useMyLocation());
    $('#qMap', el) && ($('#qMap', el).onclick = () => enterMapPick(needed()));
    $('#note', el) && ($('#note', el).oninput = (e) => (st.note = e.target.value));
    $$('[data-pax]', el).forEach((b) => (b.onclick = () => { st.pax = Math.min(6, Math.max(1, st.pax + +b.dataset.pax)); paint(); }));
    $$('[data-who]', el).forEach((b) => (b.onclick = () => { st.forOther = b.dataset.who === 'other'; paint(); }));
    $('#fName', el) && ($('#fName', el).oninput = (e) => (st.forName = e.target.value));
    $('#fPhone', el) && ($('#fPhone', el).oninput = (e) => (st.forPhone = e.target.value));
    $('#useW', el) && ($('#useW', el).onchange = (e) => { st.useWallet = e.target.checked; paint(); });
    $('#useR', el) && ($('#useR', el).onchange = (e) => { st.useReward = e.target.checked; paint(); });
    $('#promoOpen', el) && ($('#promoOpen', el).onclick = () => { st.promoOpen = true; st.promoMsg = ''; paint(); setTimeout(() => $('#promoIn')?.focus(), 50); });
    $('#promoX', el) && ($('#promoX', el).onclick = () => { st.promo = null; st.promoOpen = false; forgetCode(PROMO_KEY); paint(); });
    const applyPromo = async () => {
      const code = cleanCode($('#promoIn', el)?.value);
      if (!code) return;
      $('#promoGo', el).disabled = true;
      const res = await checkPromo(code);
      if (res?.ok) { st.promo = { code: res.code, percent: +res.percent }; st.promoOpen = false; st.promoMsg = ''; toast(res.message); }
      else st.promoMsg = res?.message || 'That code didn\'t work';
      paint();
    };
    $('#promoGo', el) && ($('#promoGo', el).onclick = applyPromo);
    $('#promoIn', el) && ($('#promoIn', el).onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); applyPromo(); } });
    // a promo link (?promo=CODE) opened earlier: try it once a price is showing
    if (st.quote && !st.promo && !st.promoTried && storedPromo()) {
      st.promoTried = true;
      checkPromo(storedPromo()).then((res) => {
        if (res?.ok) { st.promo = { code: res.code, percent: +res.percent }; toast(res.message); }
        else { toast(res?.message || 'That promo code can\'t be used', true); forgetCode(PROMO_KEY); }
        if (!st.ride) paint();
      });
    }
    if ($('#slide', el)) slideToAccept($('#slide', el), `Slide to accept ${money(st.quote.fare - discUse())}`, requestRide);
  };
  const discountBox = () => {
    const d = discUse(), pct = +(S.rewards?.pct || 10);
    let h = '';
    if (st.promo) h += `<div class="wallet-use on"><span class="ic-gift">${I.gift}</span><span class="grow"><b>Promo ${esc(st.promo.code)}</b><span class="tiny muted">${st.promo.percent}% off this trip${rewardsLeft() ? ' · your invite rewards stay for another trip' : ''}</span></span><b>−${money(d)}</b><button class="link small" id="promoX" style="margin-left:8px">Remove</button></div>`;
    else if (rewardsLeft() > 0) h += `<label class="wallet-use"><input type="checkbox" id="useR" ${st.useReward ? 'checked' : ''}><span class="grow"><b>Use an invite reward · ${pct}% off</b><span class="tiny muted">${rewardsLeft()} discounted trip${rewardsLeft() === 1 ? '' : 's'} from friends who joined</span></span><b>−${money(discountFor(st.quote.fare, pct))}</b></label>`;
    if (!st.promo) h += st.promoOpen
      ? `<div class="promo-row"><input class="input" id="promoIn" maxlength="20" placeholder="Promo code" autocomplete="off" autocapitalize="characters" value="${esc(storedPromo())}"><button class="btn sm" id="promoGo">Apply</button></div>
         ${st.promoMsg ? `<p class="tiny" style="color:#B3261E;margin:6px 2px 0">${esc(st.promoMsg)}</p>` : `<p class="tiny muted" style="margin:6px 2px 0">One discount per trip${rewardsLeft() && st.useReward ? ' — a promo code replaces your invite reward on this trip' : ''}.</p>`}`
      : `<button class="link small" id="promoOpen" style="margin-top:8px">Have a promo code?</button>`;
    return h;
  };
  const payNote = () => {
    const w = walletUse(), due = Math.max(0, (st.quote?.fare || 0) - discUse() - w);
    if (w && !due) return `Paid in full from your wallet (${money2(w)}).`;
    const part = w ? `${money2(w)} from your wallet, then ` : '';
    return st.pay === 'card' && S.cards
      ? `${part}${money(due)} by card on ${S.payFn === 'yoco' ? 'Yoco' : 'PayFast'}'s secure page once your driver accepts — before the trip starts.`
      : `${part}${money(due)} cash to your driver at pickup, before the trip starts. No change? It goes to your Umdriveni wallet.`;
  };

  const loadChanges = async () => { st.changes = await pendingChange(); paint(); };
  const paidHow = (r) => {
    const w = +r.wallet_applied || 0;
    const main = r.payment_method === 'card' ? `Card (${S.payFn === 'yoco' ? 'Yoco' : 'PayFast'})` : r.payment_method === 'wallet' ? 'Umdriveni wallet' : 'Cash at pickup';
    const disc = rideDisc(r) ? ` · ${money(rideDisc(r))} off (${discLabel(r)})` : '';
    return (w && r.payment_method !== 'wallet' ? `${main} + ${money2(w)} wallet` : main) + disc;
  };
  // what the rider must do to pay upfront, before the driver starts the trip
  const payPanel = (r) => {
    const w = +r.wallet_applied || 0, due = rideDue(r);
    if (!['requested', 'accepted', 'arrived'].includes(r.status)) return r.status === 'in_progress' ? `<div class="pay-panel ok">${I.shield}<div><b>Trip paid</b><div class="small">${paidHow(r)}</div></div></div>` : '';
    if (!due) return `<div class="pay-panel ok">${I.shield}<div><b>Nothing to pay at pickup</b><div class="small">Covered by your ${w ? 'wallet' : ''}${w && rideDisc(r) ? ' and ' : ''}${rideDisc(r) ? 'discount' : ''}.</div></div></div>`;
    const wl = (rideDisc(r) ? `<div class="tiny" style="margin-top:2px">${money(rideDisc(r))} off — ${esc(discLabel(r))}.</div>` : '') + (w ? `<div class="tiny" style="margin-top:2px">${money2(w)} already paid from your wallet.</div>` : '');
    if (r.payment_method === 'card') {
      if (r.pay_status === 'paid') return `<div class="pay-panel ok">${I.shield}<div><b>Paid by card ✓</b><div class="small">Your driver can start the trip as soon as you're in.</div>${wl}</div></div>`;
      if (st.payConfirming === r.id) return `<div class="pay-panel ok">${I.shield}<div class="grow"><b>Card payment received</b><div class="small">PayFast is confirming it. This takes a few seconds.</div><button class="link small" id="payCheck" style="margin-top:6px">Check now</button></div></div>`;
      if (r.status === 'requested') return `<div class="pay-panel">${I.wallet}<div><b>Pay ${money(due)} by card</b><div class="small">As soon as a driver accepts, before the trip starts.</div>${wl}</div></div>`;
      return `<div class="pay-panel due"><div class="row" style="gap:12px">${I.wallet}<div class="grow"><b>Pay ${money(due)} now</b><div class="small">Your driver can't start the trip until it's paid.</div>${wl}</div></div>
        <button class="btn sun block" style="margin-top:10px" id="payCard">Pay ${money(due)} by card</button>
        ${r.pay_status === 'pending' ? '<button class="btn ghost block" style="margin-top:8px" id="payCheck">I\'ve paid — check again</button>' : ''}
        <button class="link small" style="margin-top:8px" id="toCash">Card not working? Pay cash instead</button></div>`;
    }
    return `<div class="pay-panel ${r.status === 'arrived' ? 'due' : ''}">${I.wallet}<div><b>Have ${money(due)} cash ready</b>
      <div class="small">Pay your driver at pickup, before the trip starts. If they don't have change, the change goes to your Umdriveni wallet.</div>${wl}</div></div>`;
  };
  const requestRide = async (reset) => {
    if (st.forOther && (!st.forName.trim() || st.forPhone.replace(/\D/g, '').length < 9)) { reset(); return toast('Add the passenger\'s name and cellphone number', true); }
    const { data, error } = await sb.rpc('request_ride', {
      p_pickup_lat: st.pickup.lat, p_pickup_lng: st.pickup.lng, p_pickup_address: (st.note.trim() ? `${st.pickup.name} (${st.note.trim()})` : st.pickup.name).slice(0, 200),
      p_dropoff_lat: st.dropoff.lat, p_dropoff_lng: st.dropoff.lng, p_dropoff_address: st.dropoff.name,
      p_distance_km: +st.quote.km.toFixed(2), p_duration_min: +st.quote.min.toFixed(1),
      p_approach_km: +(st.quote.approachKm || 0).toFixed(2), p_approach_min: +(st.quote.approachMin || 0).toFixed(1), p_payment_method: st.pay === 'card' && S.cards ? 'card' : 'cash', p_passengers: st.pax,
      p_for_name: st.forOther ? st.forName.trim() : null, p_for_phone: st.forOther ? st.forPhone.trim() : null,
      p_accept_fare: st.quote.fare, p_use_wallet: walletUse() > 0,
      p_promo_code: st.promo?.code || null, p_use_reward: !st.promo && st.useReward && rewardsLeft() > 0,
    });
    if (error) {
      reset(); toast(errMsg(error), true);
      if (st.promo && /promo code/i.test(errMsg(error))) { st.promo = null; forgetCode(PROMO_KEY); paint(); }
      if (/profile photo/i.test(errMsg(error))) route_();
      return;
    }
    if (data.wallet_applied > 0) loadWallet();
    if (data.discount_kind === 'promo') forgetCode(PROMO_KEY);
    st.promo = null; st.promoOpen = false; st.promoTried = true;
    if (data.discount_kind) loadRewards();
    setRide(data);
    if (!notifOn() && pushSupported && Notification.permission === 'default') enableNotifications().then(() => paint());
  };

  // ---- active ride
  let party = null, partyIv = null, rideChan = null, driverMarker = null;
  const setRide = (ride) => {
    st.ride = ride;
    if (rideChan) sb.removeChannel(rideChan);
    rideChan = sb.channel('ride-' + ride.id)
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'rides', filter: `id=eq.${ride.id}` }, (p) => {
        const prev = st.ride?.status; st.ride = p.new;
        if (prev !== p.new.status) { if (navigator.vibrate) navigator.vibrate(200); toast(STATUS_LABEL[p.new.status]); refreshParty(); if (+p.new.change_credit > 0) loadChanges(); }
        paint();
      }).subscribe();
    onCleanup(() => rideChan && sb.removeChannel(rideChan));
    st.pickup = { lat: ride.pickup_lat, lng: ride.pickup_lng, name: ride.pickup_address };
    st.dropoff = { lat: ride.dropoff_lat, lng: ride.dropoff_lng, name: ride.dropoff_address };
    route(st.pickup, st.dropoff).then((q) => { st.quote = q; draw(); });
    clearInterval(partyIv); partyIv = setInterval(async () => {
      // safety net in case realtime is disconnected
      const { data } = await sb.from('rides').select('*').eq('id', st.ride.id).single();
      if (data && (data.status !== st.ride.status || data.pay_status !== st.ride.pay_status)) { const moved = data.status !== st.ride.status; st.ride = data; if (moved) toast(STATUS_LABEL[data.status]); paint(); }
      refreshParty();
    }, 8000);
    onCleanup(() => clearInterval(partyIv));
    if (ride.status !== 'requested') carsLayer.clearLayers();
    refreshParty(); paint(); draw();
  };
  const refreshParty = async () => {
    if (!st.ride || !st.ride.driver_id) return;
    const { data } = await sb.rpc('ride_party', { p_ride_id: st.ride.id });
    party = data?.[0] || null;
    if (party?.driver_lat) {
      if (!driverMarker) driverMarker = L.marker([party.driver_lat, party.driver_lng], { icon: carIcon() }).addTo(map);
      else driverMarker.setLatLng([party.driver_lat, party.driver_lng]);
    }
    paint();
  };
  const eta = (r) => {
    if (!party?.driver_lat || !['accepted', 'in_progress'].includes(r.status)) return '';
    const to = r.status === 'accepted' ? { lat: r.pickup_lat, lng: r.pickup_lng } : { lat: r.dropoff_lat, lng: r.dropoff_lng };
    const mins = Math.max(1, Math.round((distKm({ lat: party.driver_lat, lng: party.driver_lng }, to) * 1.3 / 30) * 60));
    return `ETA ${mins} min ${r.status === 'accepted' ? 'away' : 'to drop-off'}`;
  };
  const waitIv = setInterval(() => { if (st.ride?.status === 'requested') paint(); }, 30000); onCleanup(() => clearInterval(waitIv));
  const paintRide = (el) => {
    const r = st.ride, idx = ['requested', 'accepted', 'arrived', 'in_progress', 'completed'].indexOf(r.status);
    if (r.status === 'completed') {
      el.innerHTML = `<h2>You've arrived</h2>
        <div class="fare" style="margin:14px 0"><div><div class="lbl">Trip paid</div><div class="sub">${paidHow(r)}</div></div><div class="price">✓ ${money((r.final_fare ?? r.est_fare) - rideDisc(r))}</div></div>
        ${st.changes.map(changeCard).join('')}
        <div style="margin-top:8px"><div class="kv"><span>Distance</span><b>${Number(r.est_distance_km).toFixed(1)} km</b></div>
        <div class="kv"><span>Driver</span><b>${esc(party?.driver_name || '')}</b></div></div>
        ${rateBlock(r)}
        <button class="btn block" style="margin-top:16px" id="done">Continue</button>`;
      bindRate(el, st.ride, paint);
      $('#done', el).onclick = resetBooking;
      bindChange(el, loadChanges);
      return;
    }
    if (r.status === 'cancelled') {
      el.innerHTML = `<h2>Ride cancelled</h2><p class="muted">${r.cancelled_by === 'system' ? 'No driver was available in time. Please try again.' : `This ride was cancelled${r.cancelled_by ? ' by the ' + esc(r.cancelled_by) : ''}.`}</p>
      ${r.cancel_reason && r.cancelled_by !== 'system' ? `<div class="notice" style="margin:10px 0 0">Reason: ${esc(r.cancel_reason)}</div>` : ''}
      ${r.cancelled_by === 'system' ? `<a class="btn wa block" style="margin-top:12px" target="_blank" rel="noopener" href="${waLink(SUPPORT_WA, supportText(r, S.profile.full_name, S.profile.phone))}">${I.wa}WhatsApp Umdriveni to arrange a car</a>` : ''}<button class="btn block" style="margin-top:14px" id="done">Book another ride</button>`;
      $('#done', el).onclick = resetBooking; return;
    }
    el.innerHTML = `
      <span class="pill ${STATUS_PILL[r.status]}"><span class="dot"></span>${STATUS_LABEL[r.status]}</span>
      <div class="steps">${[0, 1, 2, 3].map((i) => `<span class="${i <= idx ? 'on' : ''}"></span>`).join('')}</div>
      <h2 style="margin-top:10px">${r.status === 'requested' ? 'Looking for a nearby car…' : r.status === 'arrived' ? 'Your driver is outside' : r.status === 'in_progress' ? 'Enjoy the ride' : 'Your driver is coming'}</h2>
      ${party?.driver_name ? `
        <div class="driver-card" style="margin-top:14px">${photoOrInitials(party.driver_photo, party.driver_name)}
          <div class="grow"><b>${esc(party.driver_name)}</b><div class="small muted" style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${esc(party.color)} ${esc(party.car)}</div><div style="margin-top:4px"><span class="plate">${esc(party.plate)}</span></div>
            ${eta(r) ? `<div class="eta" style="margin-top:3px">${eta(r)}</div>` : ''}</div>
          ${party.driver_phone ? `<a class="circle green" href="tel:${esc(party.driver_phone)}" aria-label="Call driver">${I.phone}</a><a class="circle green" href="sms:${esc(party.driver_phone)}" aria-label="Message driver">${I.chat}</a>` : ''}</div>` : ''}
      <div style="margin-top:16px">
        <div class="kv"><span>Pickup</span><b>${esc(r.pickup_address)}</b></div>
        <div class="kv"><span>Drop-off</span><b>${esc(r.dropoff_address)}</b></div>
        ${r.for_name ? `<div class="kv"><span>Riding</span><b>${esc(r.for_name)} · ${esc(r.for_phone || '')}</b></div>` : ''}
        <div class="kv"><span>Passengers</span><b>${r.passengers || 1}</b></div>
        <div class="kv"><span>Price</span><b>${rideDisc(r) ? `<s class="was">${money(r.est_fare)}</s> ` : ''}${money(r.est_fare - rideDisc(r))}</b></div>
      </div>
      ${payPanel(r)}
      ${st.changes.map(changeCard).join('')}
      <a class="btn wa block" style="margin-top:14px" target="_blank" rel="noopener" href="${waLink(r.for_phone || '', r.for_name
        ? `Hi ${r.for_name}, I've booked you an Umdriveni ride from ${r.pickup_address} to ${r.dropoff_address}. ${r.payment_method === 'cash' ? `Pay the driver ${money(rideDue(r))} cash at pickup. ` : 'It is already paid. '}Track your driver live here: ${tripLink(r.share_token)}`
        : `I'm on an Umdriveni ride from ${r.pickup_address} to ${r.dropoff_address}. Follow my trip live: ${tripLink(r.share_token)}`)}">${I.wa}Share trip on WhatsApp</a>
      ${r.status === 'requested' && Date.now() - new Date(r.requested_at) > 3 * 60000 ? `<div class="wait-card">
        <b>Waiting too long?</b>
        <div class="small" style="margin:4px 0 10px">WhatsApp the Umdriveni office and we'll let you know as soon as a car is available.</div>
        <a class="btn wa block" target="_blank" rel="noopener" href="${waLink(SUPPORT_WA, supportText(r, S.profile.full_name, S.profile.phone))}">${I.wa}WhatsApp Umdriveni</a>
        <div class="tiny muted" style="margin-top:6px">Requests are cancelled automatically if no driver accepts within 12 minutes.</div>
      </div>` : ''}
      ${r.status === 'requested' ? `<div style="margin-top:12px">${notifyCard('We\'ll tell you the moment a driver accepts, even if you leave the app.')}</div>` : ''}
      ${r.status !== 'in_progress' ? '<button class="btn ghost block" style="margin-top:14px" id="cancel">Cancel ride</button>' : ''}`;
    bindNotify(el, paint);
    bindChange(el, loadChanges);
    $('#payCard', el) && ($('#payCard', el).onclick = (ev) => payByCard(r.id, ev.target, async (ok) => {
      const { data } = await fnCall('payfast', { action: 'verify', ride_id: r.id });
      if (data?.pay_status && st.ride?.id === r.id) Object.assign(st.ride, data);
      if (ok !== false && data?.pay_status !== 'paid') { // paid on PayFast, waiting for its confirmation
        st.payConfirming = r.id; let n = 0;
        const t = setInterval(async () => {
          const { data: v } = await fnCall('payfast', { action: 'verify', ride_id: r.id });
          if (v?.pay_status === 'paid' || ++n > 20 || st.ride?.id !== r.id) { clearInterval(t); st.payConfirming = null; if (v?.pay_status && st.ride?.id === r.id) Object.assign(st.ride, v); if (!st.ride || st.ride.id === r.id) paint(); }
        }, 3000);
      }
      paint();
    }));
    $('#payCheck', el) && ($('#payCheck', el).onclick = async (ev) => { ev.target.disabled = true; const { data } = await yocoCall({ action: 'verify', ride_id: r.id }); if (data?.pay_status) Object.assign(st.ride, data); toast(data?.pay_status === 'paid' ? 'Payment received — thank you!' : 'Not paid yet. If you were charged, it can take a minute to show.', data?.pay_status !== 'paid'); paint(); });
    $('#toCash', el) && ($('#toCash', el).onclick = async () => { const { data, error } = await sb.rpc('switch_to_cash', { p_ride_id: r.id }); if (error) return toast(errMsg(error), true); st.ride = data; toast('Switched to cash — pay your driver at pickup'); paint(); });
    $('#cancel', el) && ($('#cancel', el).onclick = async () => {
      const reason = await askCancelReason('rider');
      if (!reason) return;
      const { data, error } = await sb.rpc('cancel_ride', { p_ride_id: r.id, p_reason: reason });
      if (error) return toast(errMsg(error), true);
      st.ride = data; paint();
    });
  };
  const resetBooking = () => {
    if (rideChan) sb.removeChannel(rideChan); rideChan = null; clearInterval(partyIv);
    if (driverMarker) { driverMarker.remove(); driverMarker = null; }
    Object.assign(st, { ride: null, pickup: null, dropoff: null, quote: null, tab: 'book', forOther: false, forName: '', forPhone: '', note: '', outside: false, changes: [] }); party = null;
    loadWallet().then(() => !st.ride && paint());
    draw(); paint(); loadCars(); useMyLocation(true); loadFreq(true);
  };
  const paintHistory = async (el) => {
    el.innerHTML = `<div class="row"><button class="circle green" id="back" aria-label="Back">${I.back}</button><h2>My trips</h2></div><div id="hl" class="stack" style="margin-top:14px"><p class="muted">Loading…</p></div>`;
    $('#back', el).onclick = () => { st.tab = 'book'; paint(); };
    const { data } = await sb.from('rides').select('*').eq('rider_id', S.profile.id).order('requested_at', { ascending: false }).limit(30);
    $('#hl').innerHTML = (data || []).length ? data.map((r) => `
      <div class="req"><div class="row between"><b>${when(r.requested_at)}</b><span class="pill ${STATUS_PILL[r.status]}">${r.status.replace('_', ' ')}</span></div>
      <div class="small muted" style="margin-top:6px">${esc(r.pickup_address)} → ${esc(r.dropoff_address)}</div>
      <div style="margin-top:6px;font-weight:600">${money((r.final_fare ?? r.est_fare) - rideDisc(r))}${rideDisc(r) ? ` <span class="pill green" style="margin-left:6px">${esc(discLabel(r))}</span>` : ''}${payBadge(r)}</div>

      ${r.status === 'cancelled' && r.cancel_reason ? `<div class="tiny muted" style="margin-top:4px">Cancelled: ${esc(r.cancel_reason)}</div>` : ''}</div>`).join('') : '<p class="muted">No trips yet.</p>';
  };

  // resume an active ride if there is one
  const { data: active } = await sb.from('rides').select('*').eq('rider_id', S.profile.id).in('status', ACTIVE).order('requested_at', { ascending: false }).limit(1);
  allPlaces().catch(() => {}); // warm up the place list for instant search
  loadFreq();
  cardsOn().then((on) => { if (!on && st.pay === 'card') st.pay = 'cash'; if (!st.ride) paint(); });
  loadWallet().then(() => !st.ride && paint());
  loadChanges();
  watchReferrals();
  setTimeout(() => checkRewardNotice().then(() => { if (!st.ride && st.tab === 'book' && !st.mapPick) paint(); }), 1200);
  if (S.payReturn) { // back from the card gateway's payment page
    const pr = S.payReturn; S.payReturn = null;
    await cardsOn();
    const { data: v } = await yocoCall({ action: 'verify', ride_id: pr.ride });
    toast(v?.pay_status === 'paid' ? 'Payment received — your driver can start the trip' : pr.result === 'success' ? 'Payment is being confirmed… tap "check again" in a moment.' : 'Payment not completed. Try again, or switch to cash.', v?.pay_status !== 'paid');
    if (active?.[0]?.id === pr.ride && v?.pay_status) Object.assign(active[0], v);
  }
  if (active?.[0]) setRide(active[0]); else { paint(); useMyLocation(true); }
  loadCars();
}

