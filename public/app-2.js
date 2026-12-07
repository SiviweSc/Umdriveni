// =====================================================================
//  BOOT, SPLASH, WELCOME
// =====================================================================
let installPrompt = null;
window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); installPrompt = e; });
if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});
const seen = (k, v) => { try { if (v !== undefined) localStorage.setItem(k, v); return localStorage.getItem(k); } catch { return null; } };

async function boot() {
  if (!configured) return renderSetup();
  app.innerHTML = `<div class="splash">${I.mark}<h1>UMDRIVENI</h1><p>Move with confidence</p></div>`;
  const minSplash = new Promise((r) => setTimeout(r, 1100));
  const [{ data }, { data: { session } }, { data: regs }] = await Promise.all([
    sb.from('settings').select('*').eq('id', 1).single(),
    sb.auth.getSession(),
    sb.from('regions').select('*').eq('active', true).order('sort'),
  ]);
  S.settings = data || { currency: 'ZAR', center_lat: -30.5243, center_lng: 27.3669, radius_km: 12, base_fare: 5, per_km: 7.5, per_min: 0.75, min_fare: 25, booking_fee: 0, commission_pct: 25 };
  S.regions = regs || [];
  S.adminRegion = seen('umd_admin_region') || '';
  setRegion(regionById(seen('umd_region')) || S.regions[0]);
  S.session = session;
  if (!S.session && await signInWithSavedLogin()) S.session = (await sb.auth.getSession()).data.session; // signed out? use the saved login
  await minSplash;
  sb.auth.onAuthStateChange((evt, session) => {
    const changed = (session?.user?.id || null) !== (S.session?.user?.id || null);
    S.session = session;
    if (evt === 'PASSWORD_RECOVERY') return renderNewPassword();
    if (changed || evt === 'SIGNED_OUT') route_();
  });
  route_();
}

addEventListener('popstate', () => route_());
async function route_() {
  runCleanup();
  captureCodes(); // ?ref= invite links, ?promo= influencer links
  const pp = new URLSearchParams(location.search);
  if (/^test-/.test(pp.get('pay') || '')) { // back from an admin PayFast test payment
    setTimeout(() => toast(pp.get('pay') === 'test-success' ? 'Test payment done. PayFast confirms it in a few seconds: see Rates & settings → Card payments (PayFast).' : 'Test payment cancelled.', pp.get('pay') !== 'test-success'), 1500);
    history.replaceState(null, '', location.pathname);
  }
  if (pp.get('pay') && pp.get('ride')) { S.payReturn = { ride: pp.get('ride'), result: pp.get('pay') }; history.replaceState(null, '', location.pathname); }
  const trip = new URLSearchParams(location.search).get('trip');
  if (trip) return renderTrip(trip); // shared live-trip page, no sign-in needed
  if (/^\/apply\/?$/.test(location.pathname) || pp.has('apply')) return renderApply(); // apply to drive, no sign-in needed
  if (!S.session && (/^\/partner\/?$/.test(location.pathname) || pp.has('partner'))) return renderAuth('register', 'partner'); // area partner company sign-up
  if (!S.session) {
    S.profile = null; markTestMode();
    if (storedRef() && !seen('umd_welcomed')) { seen('umd_welcomed', '1'); return renderAuth('register'); } // opened a friend's invite link
    return seen('umd_welcomed') ? renderAuth() : renderWelcome();
  }
  let { data: profile } = await sb.from('profiles').select('*').eq('id', S.session.user.id).single();
  if (!profile) { // the sign-up trigger may still be finishing
    await new Promise((r) => setTimeout(r, 800));
    ({ data: profile } = await sb.from('profiles').select('*').eq('id', S.session.user.id).single());
  }
  S.profile = profile;
  markTestMode();
  if (!profile) return renderMessage('We could not load your account', 'Please sign out and try again.');
  if (!profile.is_active) return renderMessage('Account suspended', 'Your Umdriveni account has been suspended. Contact the Umdriveni office for help.');
  refreshPush();
  // the driver app lives at /driver (Next.js); ?classic=driver keeps the old one for now
  if (profile.role === 'driver' && pp.get('classic') !== 'driver' && !S.classicDriver) { location.replace('/driver'); return; }
  if (profile.role === 'driver') S.classicDriver = true;
  if (['driver', 'partner'].includes(profile.role) && profile.must_change_password) return renderSetPassword();
  if (profile.role !== 'admin' && profile.terms_version !== TERMS_VERSION) return renderTermsGate();
  if (/^\/partner\/?$/.test(location.pathname)) history.replaceState(null, '', '/');
  if (profile.role === 'rider' && !profile.avatar_url && !seen('umd_photo_skip_' + profile.id)) return renderPhotoGate();
  { // the dashboard lives at /admin (Next.js). The classic one stays reachable with ?admin=<tab>; ?view=rider lets the owner book a ride.
    const at = pp.get('admin');
    if (pp.get('view') === 'rider' && profile.role === 'admin') { S.view = 'rider'; history.replaceState(null, '', '/'); }
    if (at && ['admin', 'partner'].includes(profile.role)) { S.classicAdmin = true; adminTab = at; S.view = 'admin'; S.partnerStarted = true; history.replaceState(null, '', '/'); if (profile.role === 'admin') return renderAdmin(); }
    else if (['admin', 'partner'].includes(profile.role) && !S.classicAdmin && S.view !== 'rider') { location.replace(pp.get('alerts') ? '/admin/requests' : '/admin'); return; }
  }
  if (profile.role === 'admin' && !isDesktop() && S.view !== 'admin') { S.view = null; return renderAdminMobile(); }
  if (profile.role === 'admin' && new URLSearchParams(location.search).get('alerts')) { adminTab = 'requests'; S.view = 'admin'; history.replaceState(null, '', location.pathname); }
  const def = profile.role === 'admin' ? 'admin' : profile.role === 'driver' ? 'driver' : 'rider';
  if (!S.view || (S.view === 'admin' && profile.role !== 'admin') || (S.view === 'driver' && profile.role !== 'driver')) S.view = def;
  if (S.view === 'admin') return renderAdmin();
  if (profile.region && ['driver', 'partner'].includes(profile.role)) setRegion(regionById(profile.region));
  if (profile.role === 'partner') return renderAdmin();
  setTimeout(() => { loadPromos().catch(() => {}); showPopupPromo().catch(() => {}); }, 1500);
  if (S.view === 'driver') return renderDriver();
  return renderRider();
}

function renderWelcome() {
  app.innerHTML = `<div class="welcome">
    <picture class="hero">
      <source media="(min-width: 761px)" srcset="images/hero-desktop.jpg">
      <img src="images/hero-mobile.jpg" alt="An Umdriveni car on the road through a village near Sterkspruit, with the mountains behind" fetchpriority="high">
    </picture>
    <div class="copy">
      <h1>Your journey<br>starts here.</h1>
      <p>Simple rides around Sterkspruit and Aliwal North.<br>See your price before you go.</p>
      <button class="btn block" id="go">Get Started</button>
      <button class="btn ghost block" id="drv" style="margin-top:10px">I'm an Umdriveni driver</button>
      <p class="small" style="margin:12px 0 0;text-align:center">Want to drive with us? <a class="link" href="/apply" id="applyLink">Apply to drive</a></p>
      <div class="dots"><span class="on"></span><span></span><span></span></div>
    </div>${footer()}</div>`;
  bindFooter();
  $('#go').onclick = () => { seen('umd_welcomed', '1'); renderAuth('register'); };
  $('#drv').onclick = () => { seen('umd_welcomed', '1'); renderAuth('signin', 'driver'); };
  $('#applyLink').onclick = (e) => { e.preventDefault(); goApply(); };
}
function goApply() { history.pushState(null, '', '/apply'); renderApply(); }

// Map screens (rider + driver): full-screen map, floating buttons, bottom sheet
function shell(inner, title = '', right = '<span style="width:44px"></span>') {
  app.innerHTML = `<div class="shell">
      <div class="float-top">
        <button class="circle" id="menuBtn" aria-label="Menu">${I.menu}</button>
        <div class="title-chip">${I.mark.replace('class="mark"', 'class="mark sm"')}${esc(title || 'Umdriveni')}</div>
        ${right}
      </div>
      ${inner}
    </div>`;
  $('#menuBtn').onclick = openMenu;
}

function openMenu() {
  const p = S.profile;
  const items = [];
  if (p.role !== 'admin') items.push(['user', 'My profile', openProfile]);
  if (S.view === 'rider') items.push(['gift', `Invite friends · ${S.rewards?.pct ?? S.settings?.referral_pct ?? 10}% off${S.rewards?.available ? ` (${S.rewards.available} ready)` : ''}`, openInvite]);
  if (S.view === 'rider') items.push(['trips', 'My trips', () => document.dispatchEvent(new CustomEvent('umd:trips'))]);
  items.push(['party', `Zi Kipani · what's on${S.promos?.length ? ` (${S.promos.length})` : ''}`, openZiKipani]);
  if (p.role !== 'admin') items.push(['wallet', `Umdriveni wallet${S.wallet ? ' · ' + money2(S.wallet.balance) : ''}`, openWallet]);
  if (p.role === 'rider') items.push(['car', 'Apply to drive', goApply]);
  if (p.role !== 'admin') items.push(['wa', `WhatsApp Umdriveni · ${SUPPORT_WA_SHOW}`, () => window.open(helpLink(), '_blank', 'noopener')]);
  if (p.role === 'admin' && isDesktop()) items.push(['admin', S.view === 'admin' ? 'Request a ride' : 'Admin dashboard', () => { S.view = S.view === 'admin' ? 'rider' : 'admin'; route_(); }]);
  if (pushSupported || isIOS) items.push(['bell', notifOn() ? 'Notifications are on' : 'Turn on notifications', () => !notifOn() && enableNotifications()]);
  if (installPrompt) items.push(['download', 'Install Umdriveni app', async () => { installPrompt.prompt(); installPrompt = null; }]);
  else if (/iphone|ipad/i.test(navigator.userAgent) && !navigator.standalone) items.push(['download', 'Install: tap Share → Add to Home Screen', () => {}]);
  items.push(['out', 'Sign out', async () => { if (p.role === 'driver') await sb.rpc('set_driver_status', { p_online: false }); await signOut(); }]);
  const o = document.createElement('div');
  o.className = 'overlay';
  o.innerHTML = `<div class="menu">
      <div class="row" style="margin-bottom:8px">${photoOrInitials(p.avatar_url, p.full_name || p.email)}
        <div class="grow"><b>${esc(p.full_name || 'Umdriveni user')}</b><div class="small muted">${esc(p.phone || p.email)} · ${p.role}</div></div></div>
      ${items.map(([ic, l], i) => `<button class="menu-item" data-i="${i}"><span class="ic">${I[ic]}</span>${esc(l)}</button>`).join('')}
      <p class="menu-foot">${POWERED}<br><a href="privacy.html">Privacy</a> · <a href="terms.html">Terms</a></p>
    </div>`;
  o.onclick = (e) => { if (e.target === o) o.remove(); };
  $$('[data-i]', o).forEach((b) => (b.onclick = () => { o.remove(); items[b.dataset.i][2](); }));
  document.body.appendChild(o);
}

function renderMessage(title, body) {
  app.innerHTML = `<div class="boot"><div class="auth-card stack" style="text-align:center">
    <div>${I.mark}</div><h2>${esc(title)}</h2><p class="muted">${esc(body)}</p>
    ${sb ? '<button class="btn ghost" id="so">Sign out</button>' : ''}</div></div>`;
  $('#so') && ($('#so').onclick = () => signOut());
}

function renderSetup() {
  renderMessage('Almost ready', 'Open config.js and paste your Supabase project URL and anon key, then reload this page. Full steps are in README.md.');
}

// =====================================================================
//  AUTH  (riders register here; drivers + admin are created by the admin)
// =====================================================================
const isDesktop = () => innerWidth >= 900;
const POWERED = 'Powered by <a href="https://umvemnyama.co.za" target="_blank" rel="noopener" class="pw">Umvemnyama Group</a>';
const footer = () => `<footer class="site-foot">
  <span>© ${new Date().getFullYear()} Umdriveni · Sterkspruit · Aliwal North · ${POWERED}</span>
  <span class="foot-links"><a href="https://wa.me/27645309892" target="_blank" rel="noopener">WhatsApp ${SUPPORT_WA_SHOW}</a><a href="privacy.html">Privacy</a><a href="terms.html">Terms</a><button class="link desk" data-foot="driver">Driver sign in</button><button class="link desk" data-foot="admin">Admin</button></span>
</footer>`;
function bindFooter() {
  $$('[data-foot]').forEach((b) => (b.onclick = () => { seen('umd_welcomed', '1'); renderAuth('signin', b.dataset.foot); }));
}

// who: 'rider' | 'driver' | 'admin'
function renderAuth(mode, who = 'rider') {
  if (who === true) who = 'driver';
  if (who === false || !who) who = 'rider';
  if (who !== 'rider' && who !== 'partner') mode = 'signin'; // drivers and admin can't register in the app
  if (who === 'partner') mode = 'register';
  mode = mode || 'signin';
  const params = new URLSearchParams(location.search);
  const title = who === 'partner' ? 'Create your partner profile' : who === 'admin' ? 'Admin sign in' : who === 'driver' ? 'Driver sign in' : mode === 'register' ? 'Create your account' : 'Welcome back';
  const sub = who === 'partner' ? 'For companies that run Umdriveni in an area. Use the email and invite code the Umdriveni office sent you. You\'ll fill in your own details and choose your own password.'
    : who === 'admin' ? 'Manage Umdriveni drivers, cars, rides and rates.'
    : who === 'driver' ? 'Use the email and temporary password the Umdriveni office gave you. You\'ll set your own password next.'
    : mode === 'register' ? `Register once to start riding around ${areaNames()}.` : 'Sign in to request your ride.';
  app.innerHTML = `
  <div class="auth"><div class="auth-card">
    <div class="auth-head"><button class="circle" id="back" aria-label="Back">${I.back}</button></div>
    ${I.mark}
    <h2 style="margin-top:14px">${title}</h2>
    <p class="muted" style="margin:0 0 20px;font-weight:600">${sub}</p>
    ${who === 'rider' ? `<div class="tabs"><button data-m="signin" class="${mode === 'signin' ? 'on' : ''}">Sign in</button><button data-m="register" class="${mode === 'register' ? 'on' : ''}">Register</button></div>` : ''}
    <form id="authForm" autocomplete="on">
      ${mode === 'register' ? `
        <div class="grid2 tight"><div class="field"><label>Name</label><input class="input" name="first_name" required autocomplete="given-name"></div><div class="field"><label>Surname</label><input class="input" name="last_name" required autocomplete="family-name"></div></div>
        <div class="field"><label>Cellphone number</label><input class="input" name="phone" type="tel" required placeholder="072 123 4567" autocomplete="tel"></div>
        <div class="field"><label>Date of birth</label><input class="input" name="date_of_birth" type="date" required max="${adultMaxDate(18)}" min="1920-01-01" autocomplete="bday">
          <div class="tiny muted" style="margin-top:4px">You must be 18 or older to use Umdriveni.</div></div>` : ''}
      <div class="field"><label>Email</label><input class="input" name="email" type="email" required autocomplete="username" inputmode="email" value="${esc(params.get('email') || '')}"></div>
      ${mode === 'register' && who === 'rider' ? `<div class="field"><label>Friend's invite code <span class="muted">(optional)</span></label><input class="input" name="ref_code" maxlength="20" autocomplete="off" style="text-transform:uppercase;letter-spacing:.08em" value="${esc(storedRef())}" placeholder="e.g. THANDOK7QX">
          ${storedRef() ? '<div class="tiny" style="margin-top:4px;color:var(--green);font-weight:700">🎁 You were invited by a friend — they get a discount when you join.</div>' : ''}</div>` : ''}
      ${who === 'partner' ? `<div class="field"><label>Invite code</label><input class="input" name="invite_code" required maxlength="12" autocomplete="off" style="text-transform:uppercase;letter-spacing:.12em" value="${esc(params.get('code') || '')}" placeholder="6 letters / numbers"></div>` : ''}
      <div class="field"><label>${who === 'driver' ? 'Password (temporary password the first time)' : 'Password'}</label><input class="input" name="password" type="password" required minlength="6" autocomplete="${mode === 'register' ? 'new-password' : 'current-password'}"></div>
      <div id="authMsg"></div>
      ${mode === 'register' ? '<p class="tiny muted" style="margin:0 2px 12px">By creating an account you agree to the <a href="terms.html" target="_blank">Terms</a> and <a href="privacy.html" target="_blank">Privacy notice</a>.</p>' : ''}
      <button class="btn block" type="submit">${who === 'partner' ? 'Create partner profile' : mode === 'register' ? 'Create account' : 'Sign in'}</button>
      ${mode === 'signin' && who !== 'driver' ? '<p class="small" style="text-align:center;margin-top:16px"><button type="button" class="link" id="forgot">Forgot password?</button></p>' : ''}
      ${who === 'driver' ? '<p class="small muted" style="text-align:center;margin-top:16px">Forgot your password? Ask the Umdriveni office to reset it.</p><p class="small" style="text-align:center;margin-top:8px">Not driving with us yet? <a class="link" href="/apply" id="applyLink2">Apply to drive</a></p>' : ''}
      <p class="small muted" style="text-align:center;margin-top:18px">${who === 'partner' ? 'Already set up? <button type="button" class="link" id="swap">Sign in</button>' : who === 'admin' ? '<button type="button" class="link" id="swap">Back to rider sign in</button>' : who !== 'rider'
        ? 'Not a driver? <button type="button" class="link" id="swap">Ride with Umdriveni</button>'
        : 'Driving for Umdriveni? <button type="button" class="link" id="swap">Driver sign in</button>'}</p>
    </form>
  </div>${footer()}</div>`;
  bindFooter();
  $('#back').onclick = renderWelcome;
  $$('[data-m]').forEach((b) => (b.onclick = () => renderAuth(b.dataset.m, who)));
  $('#swap').onclick = () => { if (who === 'partner') history.replaceState(null, '', '/'); renderAuth('signin', who === 'rider' ? 'driver' : 'rider'); };
  $('#applyLink2') && ($('#applyLink2').onclick = (e) => { e.preventDefault(); goApply(); });
  const msg = (t, k = '') => ($('#authMsg').innerHTML = `<div class="notice ${k}" style="margin-bottom:14px">${esc(t)}</div>`);
  $('#forgot') && ($('#forgot').onclick = async () => {
    const email = $('input[name=email]').value.trim();
    if (!email) return msg('Type your email above first.');
    const { error } = await sb.auth.resetPasswordForEmail(email, { redirectTo: location.origin + location.pathname });
    error ? msg(errMsg(error), 'err') : msg('Check your email for a link to reset your password.', 'ok');
  });
  $('#authForm').onsubmit = async (e) => {
    e.preventDefault();
    const f = Object.fromEntries(new FormData(e.target));
    const btn = e.target.querySelector('button[type=submit]'); btn.disabled = true;
    try {
      if (mode === 'signin') {
        const { error } = await sb.auth.signInWithPassword({ email: f.email.trim(), password: f.password });
        if (error) throw new Error(error.message === 'Invalid login credentials' ? 'Wrong email or password' : error.message);
        rememberLogin(f.email.trim().toLowerCase(), f.password); // the phone asks "Save password?" for automatic sign-in
      } else {
        if (!f.first_name?.trim() || !f.last_name?.trim()) throw new Error('Please enter your name and surname.');
        if (!f.date_of_birth || ageFrom(f.date_of_birth) < 18) throw new Error('You must be 18 or older to use Umdriveni.');
        f.full_name = `${f.first_name.trim()} ${f.last_name.trim()}`.replace(/\s+/g, ' ');
        // create the rider account without any email (no rate limit), then sign straight in
        const { data, error } = await sb.functions.invoke('register', {
          body: { email: f.email.trim(), password: f.password, full_name: f.full_name.trim(), phone: f.phone.trim(), date_of_birth: f.date_of_birth, ...(who === 'partner' ? { invite_code: (f.invite_code || '').trim() } : { ref_code: cleanCode(f.ref_code) }) },
        });
        if (error || data?.error) {
          let m = data?.error || error?.message;
          try { m = (await error.context.json()).error || m; } catch {}
          throw new Error(m);
        }
        forgetCode(REF_KEY);
        const { error: e2 } = await sb.auth.signInWithPassword({ email: f.email.trim(), password: f.password });
        if (e2) msg('Account created! Please sign in.', 'ok');
        else rememberLogin(f.email.trim().toLowerCase(), f.password, f.full_name);
      }
    } catch (err) { msg(errMsg(err), 'err'); }
    btn.disabled = false;
  };
}

// First sign-in for drivers: replace the temporary password
function renderSetPassword() {
  runCleanup();
  app.innerHTML = `<div class="auth"><form class="auth-card" id="np">
    ${I.mark}
    <div style="margin-top:14px"><span class="pill green">Step 1 of 3</span></div>
    <h2 style="margin-top:10px">Set your own password</h2>
    <p class="muted" style="margin:0 0 18px;font-weight:600">Welcome to Umdriveni, ${esc((S.profile.full_name || '').split(' ')[0] || 'driver')}! Replace the temporary password from the office with one only you know.</p>
    <div class="field"><label>New password</label><input class="input" type="password" name="pw" minlength="8" required autocomplete="new-password" placeholder="At least 8 characters"></div>
    <div class="field"><label>Type it again</label><input class="input" type="password" name="pw2" minlength="8" required autocomplete="new-password"></div>
    <div id="npMsg"></div>
    <button class="btn block">Save password</button>
    <p class="small" style="text-align:center;margin-top:16px"><button type="button" class="link" id="so">Sign out</button></p>
  </form></div>`;
  $('#so').onclick = () => signOut();
  $('#np').onsubmit = async (e) => {
    e.preventDefault();
    const pw = e.target.pw.value;
    const bad = (t) => ($('#npMsg').innerHTML = `<div class="notice err" style="margin-bottom:14px">${esc(t)}</div>`);
    if (pw !== e.target.pw2.value) return bad('The two passwords are not the same');
    if (pw.length < 8) return bad('Use at least 8 characters');
    const btn = e.target.querySelector('.btn'); btn.disabled = true;
    const { error } = await sb.auth.updateUser({ password: pw });
    if (error) { btn.disabled = false; return bad(errMsg(error).includes('different') ? 'Choose a password different from the temporary one' : errMsg(error)); }
    await sb.from('profiles').update({ must_change_password: false }).eq('id', S.profile.id);
    toast('Password saved'); route_();
  };
}


// ---------- First sign-in: accept the Terms of use and Privacy notice
function renderTermsGate() {
  runCleanup();
  const p = S.profile;
  app.innerHTML = `<div class="auth"><form class="auth-card" id="tc">
    ${I.mark}
    <h2 style="margin-top:14px">Before you ${p.role === 'driver' ? 'drive' : 'ride'}</h2>
    <p class="muted" style="margin:0 0 16px;font-weight:600">Please read and accept the Umdriveni terms. The main points:</p>
    <ul class="terms-list">
      <li><b>Sterkspruit and Aliwal North only.</b> Pickups and drop-offs must be inside a service area.</li>
      <li><b>18 or older</b>, with your real name and a photo so drivers recognise you.</li>
      <li><b>Fixed price you accept by sliding</b>, paid upfront at pickup (card in the app or cash) before the trip starts.</li>
      <li><b>No change?</b> It goes to your Umdriveni wallet for your next trip.</li>
      <li><b>Ratings both ways:</b> drivers can rate riders and report no-shows.</li>
      <li><b>Safety first:</b> check the number plate and driver before you get in; wear a seatbelt; no more passengers than booked.</li>
      <li><b>Respect:</b> no abuse, weapons or illegal goods. Accounts can be suspended.</li>
      <li><b>Your information</b> (name, cellphone, trips and location while booking) is used to run rides and is protected under POPIA.</li>
      ${p.role === 'driver' ? '<li><b>Drivers:</b> keep your licence valid, drive safely and within the law, collect only the fare shown in the app before starting the trip, and record the cash you receive honestly. Change put in a rider\'s wallet is handed over to Umdriveni when you settle up.</li>' : ''}
    </ul>
    <p class="small" style="margin:12px 0">Read the full <a href="terms.html" target="_blank" rel="noopener" class="link">Terms of use</a> and <a href="privacy.html" target="_blank" rel="noopener" class="link">Privacy notice</a>.</p>
    <label class="agree"><input type="checkbox" name="ok"> <span>I have read and accept the Terms of use and Privacy notice.</span></label>
    <button class="btn block" style="margin-top:16px" disabled id="acc">Accept and continue</button>
    <p class="small" style="text-align:center;margin-top:14px"><button type="button" class="link" id="no">Decline and sign out</button></p>
    <p class="tiny muted" style="text-align:center;margin-top:10px">${POWERED}</p>
  </form></div>`;
  const f = $('#tc');
  f.ok.onchange = () => ($('#acc').disabled = !f.ok.checked);
  $('#no').onclick = () => signOut();
  f.onsubmit = async (e) => {
    e.preventDefault();
    if (!f.ok.checked) return;
    $('#acc').disabled = true;
    const { error } = await sb.rpc('accept_terms', { p_version: TERMS_VERSION });
    if (error) { $('#acc').disabled = false; return toast(errMsg(error), true); }
    S.profile.terms_version = TERMS_VERSION; S.profile.terms_accepted_at = new Date().toISOString();
    route_();
  };
}

// ---------- My profile (riders and drivers)
function openProfile() {
  const p = S.profile;
  const o = document.createElement('div');
  o.className = 'overlay';
  o.innerHTML = `<form class="menu" id="pf" autocomplete="on">
    <div class="row between"><h3 style="font-size:20px">My profile</h3><button type="button" class="circle green" id="pfx" aria-label="Close" style="width:38px;height:38px">✕</button></div>
    <div class="row" style="margin:12px 0 14px"><span id="pfPhoto">${photoOrInitials(p.avatar_url, p.full_name)}</span><div class="grow"><b>${esc(p.full_name || '')}</b><div class="small muted">${esc(p.email)}</div>
      ${p.role === 'rider' ? '<label class="link small" style="cursor:pointer">Change photo<input type="file" accept="image/*" id="pfPic" hidden></label>' : ''}</div></div>
    <div class="field"><label>Full name</label><input class="input" name="full_name" required value="${esc(p.full_name || '')}" autocomplete="name"></div>
    <div class="field"><label>Cellphone number</label><input class="input" name="phone" type="tel" required value="${esc(p.phone || '')}" autocomplete="tel"></div>
    <div class="field"><label>Email</label><input class="input" value="${esc(p.email)}" disabled><div class="tiny muted" style="margin-top:4px">To change your email, contact the Umdriveni office.</div></div>
    <details class="pwbox"><summary>Change password</summary>
      <div class="field" style="margin-top:10px"><label>New password</label><input class="input" type="password" name="pw" minlength="8" autocomplete="new-password" placeholder="At least 8 characters"></div>
      <div class="field"><label>Type it again</label><input class="input" type="password" name="pw2" minlength="8" autocomplete="new-password"></div>
    </details>
    <button class="btn block" style="margin-top:14px">Save changes</button>
    <p class="tiny muted" style="text-align:center;margin-top:12px"><a href="privacy.html" target="_blank" class="link">Privacy</a> · <button type="button" class="link" id="pfdel" style="color:#B3261E">Delete my account</button></p>
  </form>`;
  const close = () => o.remove();
  o.onclick = (e) => { if (e.target === o) close(); };
  document.body.appendChild(o);
  $('#pfx', o).onclick = close;
  $('#pfdel', o).onclick = () => { close(); confirmDeleteAccount(); };
  $('#pfPic', o) && ($('#pfPic', o).onchange = async (e) => {
    const f = e.target.files[0]; if (!f) return;
    $('#pfPhoto', o).innerHTML = '<div class="avatar"><span class="spin"></span></div>';
    try { const url = await uploadPhoto(f, 'avatar'); await sb.from('profiles').update({ avatar_url: url }).eq('id', p.id); S.profile.avatar_url = url; $('#pfPhoto', o).innerHTML = photoOrInitials(url, p.full_name); toast('Photo updated'); }
    catch (err) { toast('Photo upload failed: ' + errMsg(err), true); $('#pfPhoto', o).innerHTML = photoOrInitials(p.avatar_url, p.full_name); }
  });
  $('#pf', o).onsubmit = async (e) => {
    e.preventDefault();
    const f = e.target, name = f.full_name.value.trim(), phone = f.phone.value.trim();
    if (phone.replace(/\D/g, '').length < 9) return toast('Enter a valid cellphone number', true);
    if (f.pw.value || f.pw2.value) {
      if (f.pw.value.length < 8) return toast('Password must be at least 8 characters', true);
      if (f.pw.value !== f.pw2.value) return toast('The two passwords are not the same', true);
    }
    const btn = f.querySelector('.btn'); btn.disabled = true;
    const { error } = await sb.from('profiles').update({ full_name: name, phone }).eq('id', p.id);
    if (error) { btn.disabled = false; return toast(errMsg(error), true); }
    if (f.pw.value) {
      const { error: e2 } = await sb.auth.updateUser({ password: f.pw.value });
      if (e2) { btn.disabled = false; return toast('Profile saved, but password not changed: ' + (errMsg(e2).includes('different') ? 'choose a different password' : errMsg(e2)), true); }
    }
    Object.assign(S.profile, { full_name: name, phone });
    toast(f.pw.value ? 'Profile and password saved' : 'Profile saved'); close();
  };
}

// Permanent account deletion (required by Google Play and POPIA)
function confirmDeleteAccount() {
  const o = document.createElement('div');
  o.className = 'overlay';
  o.innerHTML = `<form class="menu" id="dl">
    <h3 style="font-size:20px">Delete your account?</h3>
    <p class="small" style="margin:10px 0">This permanently deletes your Umdriveni account, your profile and any photos or documents you uploaded. You will be signed out and cannot undo this.</p>
    <p class="tiny muted" style="margin-bottom:12px">Trip records (date, route and fare) are kept for our accounts but no longer linked to your name or number.</p>
    <div class="field"><label>Type DELETE to confirm</label><input class="input" name="c" autocomplete="off" autocapitalize="characters" required></div>
    <button class="btn block" style="background:#B3261E;border-color:#B3261E">Delete my account</button>
    <button type="button" class="btn ghost block" id="dlx" style="margin-top:8px">Keep my account</button>
  </form>`;
  document.body.appendChild(o);
  const close = () => o.remove();
  $('#dlx', o).onclick = close;
  $('#dl', o).onsubmit = async (e) => {
    e.preventDefault();
    if (e.target.c.value.trim().toUpperCase() !== 'DELETE') return toast('Type DELETE to confirm', true);
    const btn = e.target.querySelector('.btn'); btn.disabled = true; btn.textContent = 'Deleting…';
    const { data, error } = await sb.functions.invoke('delete-account', { body: { confirm: 'DELETE' } });
    let msg = data?.error;
    if (error && !msg) { try { msg = (await error.context.json()).error; } catch { msg = errMsg(error); } }
    if (msg) { btn.disabled = false; btn.textContent = 'Delete my account'; return toast(msg, true); }
    close();
    await signOut().catch(() => {});
    toast('Your account has been deleted');
  };
}

function renderNewPassword() {
  runCleanup();
  app.innerHTML = `<div class="auth"><form class="auth-card stack" id="np">${I.mark}<h2>Set a new password</h2>
    <input class="input" type="password" name="pw" minlength="6" required placeholder="New password">
    <button class="btn block">Save password</button></form></div>`;
  $('#np').onsubmit = async (e) => {
    e.preventDefault();
    const { error } = await sb.auth.updateUser({ password: e.target.pw.value });
    if (error) return toast(errMsg(error), true);
    toast('Password updated'); route_();
  };
}

// ---------- Riders add a photo so drivers can recognise them at pickup
function renderPhotoGate() {
  runCleanup();
  let url = '';
  app.innerHTML = `<div class="auth"><div class="auth-card">
    ${I.mark}
    <h2 style="margin-top:14px">Add your photo</h2>
    <p class="muted" style="margin:0 0 18px;font-weight:600">Your driver sees your photo when they arrive, so they know it's you. It's optional: you can skip it and add one later under Profile.</p>
    <div class="photo-pick"><span id="pp">${photoOrInitials('', S.profile.full_name, 'avatar xl')}</span>
      <div class="row" style="gap:8px;margin-top:12px;justify-content:center;flex-wrap:wrap">
        <label class="btn ghost sm">📷 Take a selfie<input type="file" accept="image/*" capture="user" class="pf" hidden></label>
        <label class="btn ghost sm">🖼️ Choose from gallery<input type="file" accept="image/*" class="pf" hidden></label>
      </div></div>
    <ul class="tips small muted"><li>Show your face clearly</li><li>No sunglasses, no group photos</li></ul>
    <button class="btn block" id="go" disabled>Continue</button>
    <button class="btn block ghost" id="skip" style="margin-top:10px">Skip for now</button>
    <p class="small" style="text-align:center;margin-top:16px"><button type="button" class="link" id="so">Sign out</button></p>
  </div></div>`;
  $('#so').onclick = () => signOut();
  $('#skip').onclick = () => { seen('umd_photo_skip_' + S.profile.id, '1'); route_(); };
  $$('.pf').forEach((inp) => (inp.onchange = async (e) => {
    const f = e.target.files[0]; if (!f) return;
    $('#pp').innerHTML = '<div class="avatar xl"><span class="spin"></span></div>'; $('#go').disabled = true;
    try { url = await uploadPhoto(f, 'avatar'); $('#pp').innerHTML = photoOrInitials(url, '', 'avatar xl'); $('#go').disabled = false; }
    catch (err) { toast('Photo upload failed: ' + errMsg(err), true); $('#pp').innerHTML = photoOrInitials('', S.profile.full_name, 'avatar xl'); }
  }));
  $('#go').onclick = async () => {
    $('#go').disabled = true;
    const { error } = await sb.from('profiles').update({ avatar_url: url }).eq('id', S.profile.id);
    if (error) { $('#go').disabled = false; return toast(errMsg(error), true); }
    S.profile.avatar_url = url; toast('Photo saved'); route_();
  };
}

// ---------- Apply to drive (public page: /apply)
function renderApply() {
  runCleanup();
  const yn = (name, label) => `<div class="field"><label>${label}</label><div class="seg2 yn"><label><input type="radio" name="${name}" value="yes" required><span>Yes</span></label><label><input type="radio" name="${name}" value="no"><span>No</span></label></div></div>`;
  const file = (name, label, hint, docs) => `<label class="upload"><span class="ic">${I.doc || I.user}</span><span class="grow"><b>${label}</b><span class="tiny muted">${hint}</span><span class="tiny fname" data-fname="${name}"></span></span>
      <input type="file" name="${name}" accept="${docs ? '.pdf,.doc,.docx,image/*' : '.pdf,image/*'}" ${['prdp'].includes(name) ? '' : 'required'}><span class="btn sm ghost">Choose</span></label>`;
  app.innerHTML = `<div class="apply">
    <header class="apply-head">
      <a href="/" class="row" id="home" style="gap:8px;text-decoration:none">${I.mark.replace('class="mark"', 'class="mark sm"')}<b>Umdriveni</b></a>
    </header>
    <section class="apply-hero">
      <h1>Drive with Umdriveni</h1>
      <p>Earn by giving safe rides around Sterkspruit and Aliwal North. Fill in the form and upload your documents. If your application is successful, we'll call you for an <b>interview</b>.</p>
      <div class="apply-steps"><span><b>1</b>Apply online</span><span><b>2</b>We check your documents</span><span><b>3</b>Interview</span><span><b>4</b>Start driving</span></div>
    </section>
    <form id="ap" class="apply-form" novalidate>
      <input type="text" name="website" tabindex="-1" autocomplete="off" class="hp" aria-hidden="true">
      <h3>About you</h3>
      <div class="grid2">
        <div class="field"><label>Name</label><input class="input" name="first_name" required autocomplete="given-name"></div>
        <div class="field"><label>Surname</label><input class="input" name="last_name" required autocomplete="family-name"></div>
        <div class="field"><label>ID number</label><input class="input" name="id_number" required inputmode="numeric" maxlength="13" pattern="\\d{13}" placeholder="13 digits"></div>
        <div class="field"><label>Date of birth</label><input class="input" type="date" name="date_of_birth" required max="${adultMaxDate(21)}" min="1940-01-01"><div class="tiny muted" style="margin-top:4px">You must be 21 or older.</div></div>
        <div class="field"><label>Cellphone number</label><input class="input" type="tel" name="phone" required autocomplete="tel" placeholder="072 123 4567"></div>
        <div class="field"><label>Email</label><input class="input" type="email" name="email" required autocomplete="email"></div>
        <div class="field"><label>Village or area</label><input class="input" name="area" required placeholder="e.g. Tienbank, Herschel"></div>
      </div>
      <div class="field"><label>Home address</label><input class="input" name="address" required autocomplete="street-address"></div>
      <div class="field"><label>Languages you speak</label><input class="input" name="languages" placeholder="e.g. isiXhosa, Sesotho, English"></div>

      <h3>Licence and driving</h3>
      <div class="grid2">
        <div class="field"><label>Licence code</label><select class="input" name="licence_code" required><option value="">Choose…</option><option>B</option><option>EB</option><option>C1</option><option>EC1</option><option>C</option><option>EC</option></select></div>
        <div class="field"><label>Licence expiry date</label><input class="input" type="date" name="licence_expiry" required></div>
        <div class="field"><label>Years driving</label><input class="input" type="number" name="years_driving" min="0" max="60" required></div>
        <div class="field"><label>PrDP expiry (if you have one)</label><input class="input" type="date" name="prdp_expiry"></div>
      </div>
      ${yn('has_prdp', 'Do you have a Professional Driving Permit (PrDP)?')}
      ${yn('has_car', 'Do you have your own car?')}
      <div class="field"><label>Car details (if you have one)</label><input class="input" name="car_details" placeholder="Make, model, year, colour, plate"></div>
      <div class="field"><label>When can you drive?</label><select class="input" name="availability" required><option value="">Choose…</option><option>Full-time</option><option>Part-time (weekdays)</option><option>Weekends</option><option>Nights</option><option>Any time</option></select></div>
      <div class="field"><label>Driving experience</label><textarea class="input" name="experience" rows="3" placeholder="Taxi, e-hailing, deliveries, company driver… tell us briefly"></textarea></div>

      <h3>Criminal record and background check</h3>
      ${yn('criminal_record', 'Have you ever been convicted of a criminal offence?')}
      <div class="field" id="crimeBox" hidden><label>Please give details</label><textarea class="input" name="criminal_details" rows="3" placeholder="What, when, and the outcome"></textarea></div>
      <label class="check"><input type="checkbox" name="background_consent" required><span>I agree that Umdriveni may check my criminal record, driving record and the documents I upload.</span></label>

      <h3>Emergency contact and reference</h3>
      <div class="grid2">
        <div class="field"><label>Emergency contact name</label><input class="input" name="emergency_name" required></div>
        <div class="field"><label>Emergency contact number</label><input class="input" type="tel" name="emergency_phone" required></div>
        <div class="field"><label>Reference name (not family)</label><input class="input" name="reference_name"></div>
        <div class="field"><label>Reference number</label><input class="input" type="tel" name="reference_phone"></div>
      </div>

      <h3>Documents</h3>
      <p class="small muted" style="margin:-4px 0 10px">PDF or clear photos, up to 10 MB each.</p>
      <div class="stack">
        ${file('cv', 'Your CV', 'PDF, Word or photo', true)}
        ${file('id_copy', 'Copy of your ID', 'Both sides of a smart ID card')}
        ${file('licence', "Driver's licence", 'Front and back')}
        ${file('prdp', 'PrDP (optional)', 'If you have one')}
        ${file('photo', 'A photo of yourself', 'Clear face, no sunglasses')}
      </div>

      <label class="check" style="margin-top:16px"><input type="checkbox" name="declaration" required><span>The information I gave is true. I understand that a false answer means my application is cancelled.</span></label>
      <p class="tiny muted" style="margin:8px 2px 0">We use your information only to assess your application. See our <a href="privacy.html" target="_blank">Privacy notice</a>.</p>
      <div id="apMsg"></div>
      <button class="btn block" style="margin-top:14px" id="apGo">Submit application</button>
    </form>
    ${footer()}
  </div>`;
  bindFooter();
  $('#home').onclick = (e) => { e.preventDefault(); history.pushState(null, '', '/'); route_(); };
  const form = $('#ap');
  form.addEventListener('change', (e) => {
    if (e.target.name === 'criminal_record') $('#crimeBox').hidden = e.target.value !== 'yes';
    if (e.target.type === 'file') { const f = e.target.files[0]; const n = $(`[data-fname="${e.target.name}"]`); n.textContent = f ? `✓ ${f.name}` : ''; }
  });
  const msg = (t, k = 'err') => { $('#apMsg').innerHTML = `<div class="notice ${k}" style="margin-top:14px">${esc(t)}</div>`; $('#apMsg').scrollIntoView({ block: 'center', behavior: 'smooth' }); };
  form.onsubmit = async (e) => {
    e.preventDefault();
    const bad = [...form.elements].find((el) => el.willValidate && !el.checkValidity());
    if (bad) {
      const what = (bad.closest('.upload')?.querySelector('b') || bad.closest('.field')?.querySelector('label') || bad.closest('.check'))?.textContent?.trim();
      bad.focus(); return msg(what ? `Please complete: ${what.length > 70 ? what.slice(0, 70) + '…' : what}` : 'Please complete all the required fields');
    }
    if (ageFrom(form.date_of_birth.value) < 21) return msg('You need to be 21 or older to drive for Umdriveni.');
    const fd = new FormData(form);
    fd.set('full_name', `${form.first_name.value.trim()} ${form.last_name.value.trim()}`);
    fd.delete('first_name'); fd.delete('last_name');
    // shrink big photos before sending
    for (const k of ['id_copy', 'licence', 'prdp', 'photo', 'cv']) {
      const f = fd.get(k);
      if (f instanceof File && f.size) {
        if (f.size > 10 * 1024 * 1024 && !f.type.startsWith('image/')) return msg(`${k.replace('_', ' ')} is too big (max 10 MB)`);
        if (f.type.startsWith('image/') && f.size > 1.5 * 1024 * 1024) fd.set(k, new File([await shrinkImage(f, 1800)], k + '.jpg', { type: 'image/jpeg' }));
      }
    }
    const btn = $('#apGo'); btn.disabled = true; btn.textContent = 'Sending your application…';
    const { data, error } = await sb.functions.invoke('driver-apply', { body: fd });
    let m = data?.error;
    if (error && !m) { try { m = (await error.context.json()).error; } catch { m = errMsg(error); } }
    if (m) { btn.disabled = false; btn.textContent = 'Submit application'; return msg(m); }
    form.outerHTML = `<div class="apply-done">${I.shield}<h2>Thank you — we've got your application</h2>
      <p>We'll check your documents and criminal record. If your application is successful, we'll contact you on ${esc(fd.get('phone'))} to set up an <b>interview</b>.</p>
      <p class="small muted">Questions? WhatsApp us on <a href="https://wa.me/27645309892" target="_blank" rel="noopener">${SUPPORT_WA_SHOW}</a>.</p>
      <a class="btn" href="/">Back to Umdriveni</a></div>`;
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };
}
