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
  const [{ data }, { data: { session } }] = await Promise.all([
    sb.from('settings').select('*').eq('id', 1).single(),
    sb.auth.getSession(),
  ]);
  S.settings = data || { currency: 'ZAR', center_lat: -30.5243, center_lng: 27.3669, radius_km: 12, base_fare: 5, per_km: 7.5, per_min: 0.75, min_fare: 25, booking_fee: 0, commission_pct: 25 };
  S.session = session;
  await minSplash;
  sb.auth.onAuthStateChange((evt, session) => {
    const changed = (session?.user?.id || null) !== (S.session?.user?.id || null);
    S.session = session;
    if (evt === 'PASSWORD_RECOVERY') return renderNewPassword();
    if (changed || evt === 'SIGNED_OUT') route_();
  });
  route_();
}

async function route_() {
  runCleanup();
  const trip = new URLSearchParams(location.search).get('trip');
  if (trip) return renderTrip(trip); // shared live-trip page, no sign-in needed
  if (!S.session) {
    S.profile = null;
    return seen('umd_welcomed') ? renderAuth() : renderWelcome();
  }
  let { data: profile } = await sb.from('profiles').select('*').eq('id', S.session.user.id).single();
  if (!profile) { // the sign-up trigger may still be finishing
    await new Promise((r) => setTimeout(r, 800));
    ({ data: profile } = await sb.from('profiles').select('*').eq('id', S.session.user.id).single());
  }
  S.profile = profile;
  if (!profile) return renderMessage('We could not load your account', 'Please sign out and try again.');
  if (!profile.is_active) return renderMessage('Account suspended', 'Your Umdriveni account has been suspended. Contact the Umdriveni office for help.');
  refreshPush();
  if (profile.role === 'driver' && profile.must_change_password) return renderSetPassword();
  if (profile.role !== 'admin' && profile.terms_version !== TERMS_VERSION) return renderTermsGate();
  if (profile.role === 'admin' && !isDesktop()) { S.view = null; return renderAdminMobile(); }
  if (profile.role === 'admin' && new URLSearchParams(location.search).get('alerts')) { adminTab = 'requests'; S.view = 'admin'; history.replaceState(null, '', location.pathname); }
  const def = profile.role === 'admin' ? 'admin' : profile.role === 'driver' ? 'driver' : 'rider';
  if (!S.view || (S.view === 'admin' && profile.role !== 'admin') || (S.view === 'driver' && profile.role !== 'driver')) S.view = def;
  if (S.view === 'admin') return renderAdmin();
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
      <p>Simple rides around Sterkspruit.<br>See your price before you go.</p>
      <button class="btn block" id="go">Get Started</button>
      <button class="btn ghost block" id="drv" style="margin-top:10px">I'm an Umdriveni driver</button>
      <div class="dots"><span class="on"></span><span></span><span></span></div>
    </div>${footer()}</div>`;
  bindFooter();
  $('#go').onclick = () => { seen('umd_welcomed', '1'); renderAuth('register'); };
  $('#drv').onclick = () => { seen('umd_welcomed', '1'); renderAuth('signin', 'driver'); };
}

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
  if (S.view === 'rider') items.push(['trips', 'My trips', () => document.dispatchEvent(new CustomEvent('umd:trips'))]);
  if (p.role === 'admin' && isDesktop()) items.push(['admin', S.view === 'admin' ? 'Request a ride' : 'Admin dashboard', () => { S.view = S.view === 'admin' ? 'rider' : 'admin'; route_(); }]);
  if (pushSupported || isIOS) items.push(['bell', notifOn() ? 'Notifications are on' : 'Turn on notifications', () => !notifOn() && enableNotifications()]);
  if (installPrompt) items.push(['download', 'Install Umdriveni app', async () => { installPrompt.prompt(); installPrompt = null; }]);
  else if (/iphone|ipad/i.test(navigator.userAgent) && !navigator.standalone) items.push(['download', 'Install: tap Share → Add to Home Screen', () => {}]);
  items.push(['out', 'Sign out', async () => { if (p.role === 'driver') await sb.rpc('set_driver_status', { p_online: false }); await sb.auth.signOut(); }]);
  const o = document.createElement('div');
  o.className = 'overlay';
  o.innerHTML = `<div class="menu">
      <div class="row" style="margin-bottom:8px"><div class="avatar">${esc(initials(p.full_name || p.email))}</div>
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
  $('#so') && ($('#so').onclick = () => sb.auth.signOut());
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
  <span>© ${new Date().getFullYear()} Umdriveni · Sterkspruit · ${POWERED}</span>
  <span class="foot-links"><a href="privacy.html">Privacy</a><a href="terms.html">Terms</a><button class="link desk" data-foot="driver">Driver sign in</button><button class="link desk" data-foot="admin">Admin</button></span>
</footer>`;
function bindFooter() {
  $$('[data-foot]').forEach((b) => (b.onclick = () => { seen('umd_welcomed', '1'); renderAuth('signin', b.dataset.foot); }));
}

// who: 'rider' | 'driver' | 'admin'
function renderAuth(mode, who = 'rider') {
  if (who === true) who = 'driver';
  if (who === false || !who) who = 'rider';
  if (who !== 'rider') mode = 'signin'; // drivers and admin can't register in the app
  mode = mode || 'signin';
  const params = new URLSearchParams(location.search);
  const title = who === 'admin' ? 'Admin sign in' : who === 'driver' ? 'Driver sign in' : mode === 'register' ? 'Create your account' : 'Welcome back';
  const sub = who === 'admin' ? 'Manage Umdriveni drivers, cars, rides and rates.'
    : who === 'driver' ? 'Use the email and temporary password the Umdriveni office gave you. You\'ll set your own password next.'
    : mode === 'register' ? 'Register once to start riding around Sterkspruit.' : 'Sign in to request your ride.';
  app.innerHTML = `
  <div class="auth"><div class="auth-card">
    <div class="auth-head"><button class="circle" id="back" aria-label="Back">${I.back}</button></div>
    ${I.mark}
    <h2 style="margin-top:14px">${title}</h2>
    <p class="muted" style="margin:0 0 20px;font-weight:600">${sub}</p>
    ${who === 'rider' ? `<div class="tabs"><button data-m="signin" class="${mode === 'signin' ? 'on' : ''}">Sign in</button><button data-m="register" class="${mode === 'register' ? 'on' : ''}">Register</button></div>` : ''}
    <form id="authForm" autocomplete="on">
      ${mode === 'register' ? `
        <div class="field"><label>Full name</label><input class="input" name="full_name" required autocomplete="name"></div>
        <div class="field"><label>Cellphone number</label><input class="input" name="phone" type="tel" required placeholder="072 123 4567" autocomplete="tel"></div>` : ''}
      <div class="field"><label>Email</label><input class="input" name="email" type="email" required autocomplete="email" inputmode="email" value="${esc(params.get('email') || '')}"></div>
      <div class="field"><label>${who === 'driver' ? 'Password (temporary password the first time)' : 'Password'}</label><input class="input" name="password" type="password" required minlength="6" autocomplete="${mode === 'register' ? 'new-password' : 'current-password'}"></div>
      <div id="authMsg"></div>
      ${mode === 'register' ? '<p class="tiny muted" style="margin:0 2px 12px">By creating an account you agree to the <a href="terms.html" target="_blank">Terms</a> and <a href="privacy.html" target="_blank">Privacy notice</a>.</p>' : ''}
      <button class="btn block" type="submit">${mode === 'register' ? 'Create account' : 'Sign in'}</button>
      ${mode === 'signin' && who !== 'driver' ? '<p class="small" style="text-align:center;margin-top:16px"><button type="button" class="link" id="forgot">Forgot password?</button></p>' : ''}
      ${who === 'driver' ? '<p class="small muted" style="text-align:center;margin-top:16px">Forgot your password? Ask the Umdriveni office to reset it.</p>' : ''}
      <p class="small muted" style="text-align:center;margin-top:18px">${who === 'admin' ? '<button type="button" class="link" id="swap">Back to rider sign in</button>' : who !== 'rider'
        ? 'Not a driver? <button type="button" class="link" id="swap">Ride with Umdriveni</button>'
        : 'Driving for Umdriveni? <button type="button" class="link" id="swap">Driver sign in</button>'}</p>
    </form>
  </div>${footer()}</div>`;
  bindFooter();
  $('#back').onclick = renderWelcome;
  $$('[data-m]').forEach((b) => (b.onclick = () => renderAuth(b.dataset.m, who)));
  $('#swap').onclick = () => renderAuth('signin', who === 'rider' ? 'driver' : 'rider');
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
      } else {
        // create the rider account without any email (no rate limit), then sign straight in
        const { data, error } = await sb.functions.invoke('register', {
          body: { email: f.email.trim(), password: f.password, full_name: f.full_name.trim(), phone: f.phone.trim() },
        });
        if (error || data?.error) {
          let m = data?.error || error?.message;
          try { m = (await error.context.json()).error || m; } catch {}
          throw new Error(m);
        }
        const { error: e2 } = await sb.auth.signInWithPassword({ email: f.email.trim(), password: f.password });
        if (e2) msg('Account created! Please sign in.', 'ok');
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
  $('#so').onclick = () => sb.auth.signOut();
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
      <li><b>Sterkspruit only.</b> Pickups and drop-offs must be inside the service area.</li>
      <li><b>Upfront price, paid in cash</b> to the driver at the end of the trip.</li>
      <li><b>Safety first:</b> check the number plate and driver before you get in; wear a seatbelt; no more passengers than booked.</li>
      <li><b>Respect:</b> no abuse, weapons or illegal goods. Accounts can be suspended.</li>
      <li><b>Your information</b> (name, cellphone, trips and location while booking) is used to run rides and is protected under POPIA.</li>
      ${p.role === 'driver' ? '<li><b>Drivers:</b> keep your licence valid, drive safely and within the law, and collect only the fare shown in the app.</li>' : ''}
    </ul>
    <p class="small" style="margin:12px 0">Read the full <a href="terms.html" target="_blank" rel="noopener" class="link">Terms of use</a> and <a href="privacy.html" target="_blank" rel="noopener" class="link">Privacy notice</a>.</p>
    <label class="agree"><input type="checkbox" name="ok"> <span>I have read and accept the Terms of use and Privacy notice.</span></label>
    <button class="btn block" style="margin-top:16px" disabled id="acc">Accept and continue</button>
    <p class="small" style="text-align:center;margin-top:14px"><button type="button" class="link" id="no">Decline and sign out</button></p>
    <p class="tiny muted" style="text-align:center;margin-top:10px">${POWERED}</p>
  </form></div>`;
  const f = $('#tc');
  f.ok.onchange = () => ($('#acc').disabled = !f.ok.checked);
  $('#no').onclick = () => sb.auth.signOut();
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
    <div class="row" style="margin:12px 0 14px">${photoOrInitials(p.avatar_url, p.full_name)}<div class="grow"><b>${esc(p.full_name || '')}</b><div class="small muted">${esc(p.email)}</div></div></div>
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
    await sb.auth.signOut().catch(() => {});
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
