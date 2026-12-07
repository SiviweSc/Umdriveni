// =====================================================================
//  INVITE A FRIEND · PROMO CODES · TEST ACCOUNTS (rider side)
//  - every account has an invite code; each friend who signs up with it = one trip at 10% off
//    (one discount per trip, paid from Umdriveni's share, the driver still earns on the full fare)
//  - influencer promo codes (e.g. THANDO = 5% off) are typed at booking or opened from a ?promo= link
//  - QA test accounts see a banner and only ever meet other test accounts
// =====================================================================
const REF_KEY = 'umd_ref', PROMO_KEY = 'umd_promo';
const cleanCode = (c) => String(c || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 20);
const inviteLink = (code) => `https://www.umdriveni.app/?ref=${encodeURIComponent(code)}`;
const inviteText = (code) => `Hi! I ride with Umdriveni in ${areaNames()} — safe cars and you see the price before you go. Sign up with my invite code ${code} here: ${inviteLink(code)}`;

/** Keep codes from ?ref= / ?promo= links until they're used (sign-up, booking), then tidy the address bar. */
function captureCodes() {
  const pp = new URLSearchParams(location.search);
  let changed = false;
  if (pp.get('ref')) { seen(REF_KEY, cleanCode(pp.get('ref'))); pp.delete('ref'); changed = true; }
  if (pp.get('promo')) { seen(PROMO_KEY, cleanCode(pp.get('promo'))); pp.delete('promo'); changed = true; }
  if (pp.get('invite')) { S.openInvite = true; pp.delete('invite'); changed = true; }
  if (changed) history.replaceState(null, '', location.pathname + (pp.toString() ? '?' + pp : ''));
}
const storedRef = () => cleanCode(seen(REF_KEY));
const storedPromo = () => cleanCode(seen(PROMO_KEY));
const forgetCode = (k) => { try { localStorage.removeItem(k); } catch {} };

async function loadRewards() {
  if (!S.profile) return null;
  const { data } = await sb.rpc('my_rewards');
  S.rewards = data || null;
  return S.rewards;
}

// ---------- test accounts: a banner so nobody mistakes a QA account for a real one
function markTestMode() {
  const on = !!S.profile?.is_test;
  document.body.classList.toggle('is-test', on);
  let b = document.getElementById('testBanner');
  if (on && !b) {
    b = document.createElement('div');
    b.id = 'testBanner'; b.className = 'test-banner';
    b.textContent = 'TEST ACCOUNT · not real trips';
    b.title = 'QA test account: its trips only meet other test accounts and never count in earnings';
    document.body.appendChild(b);
  } else if (!on && b) b.remove();
}

// ---------- the invite screen
async function openInvite() {
  const o = document.createElement('div');
  o.className = 'overlay';
  o.innerHTML = '<div class="menu invite"><p class="muted">Loading…</p></div>';
  o.onclick = (e) => { if (e.target === o) o.remove(); };
  document.body.appendChild(o);
  const r = await loadRewards();
  if (!r?.ref_code) { o.remove(); return toast('Could not load your invite code. Check your connection.', true); }
  const pct = +r.pct || 10;
  const status = { available: ['green', 'Ready to use'], used: ['', 'Used on a trip'], void: ['warn', 'Not counted'] };
  $('.menu', o).innerHTML = `
    <div class="row between"><h3 style="font-size:20px">Invite friends</h3><button class="circle green" id="ix" aria-label="Close" style="width:38px;height:38px">✕</button></div>
    <div class="invite-hero">
      <div class="big">${pct}% off</div>
      <div>a trip for <b>every friend</b> who signs up with your code</div>
    </div>
    <div class="code-box"><span class="tiny muted">Your invite code</span><b id="myCode">${esc(r.ref_code)}</b></div>
    <a class="btn wa block" id="shareWa" target="_blank" rel="noopener" href="https://wa.me/?text=${encodeURIComponent(inviteText(r.ref_code))}">${I.wa}Share on WhatsApp</a>
    <div class="grid2 tight" style="margin-top:8px">
      <button class="btn ghost" id="copyCode">Copy code</button>
      <button class="btn ghost" id="copyLink">${navigator.share ? 'Share link…' : 'Copy link'}</button>
    </div>
    <div class="cards two" style="margin-top:14px">
      <div class="stat"><div class="tiny muted">Discounted trips ready</div><div class="n">${r.available}</div></div>
      <div class="stat"><div class="tiny muted">Used so far</div><div class="n">${r.used}</div></div>
    </div>
    <div class="how">
      <div><span>1</span>Share your code or link with friends</div>
      <div><span>2</span>They create an Umdriveni account with your code</div>
      <div><span>3</span>We tell you, and your next trip is ${pct}% off — one friend = one discounted trip</div>
    </div>
    <p class="tiny muted" style="margin:8px 2px 0">One discount per trip, applied when you book. If you cancel before the trip starts, you keep the discount. Each friend counts once, and only for a new cellphone number.</p>
    <h4 style="margin:16px 0 6px">Friends who joined (${r.friends.length})</h4>
    <div class="stack">${r.friends.length ? r.friends.map((f) => `<div class="kv"><span>${esc(f.name || 'Friend')}<div class="tiny muted">Joined ${when(f.joined)}${f.void_reason ? ' · ' + esc(f.void_reason) : ''}</div></span>
      <span class="pill ${status[f.status]?.[0] || ''}">${status[f.status]?.[1] || f.status}</span></div>`).join('') : '<p class="small muted">No one yet. Share your code to start saving.</p>'}</div>`;
  $('#ix', o).onclick = () => o.remove();
  const copy = async (text, what) => {
    try { await navigator.clipboard.writeText(text); toast(`${what} copied`); }
    catch { prompt(`Copy your ${what.toLowerCase()}:`, text); }
  };
  $('#copyCode', o).onclick = () => copy(r.ref_code, 'Code');
  $('#copyLink', o).onclick = async () => {
    if (navigator.share) { try { await navigator.share({ title: 'Umdriveni', text: inviteText(r.ref_code) }); } catch {} return; }
    copy(inviteLink(r.ref_code), 'Link');
  };
  if (r.friends.some((f) => !f.seen)) sb.rpc('rewards_seen');
}

// ---------- "your friend joined" — on opening the app, and live while it's open
async function checkRewardNotice() {
  const r = await loadRewards().catch(() => null);
  if (S.openInvite) { S.openInvite = false; return openInvite(); }
  const fresh = (r?.friends || []).filter((f) => !f.seen && f.status !== 'void');
  if (fresh.length) showJoined(fresh.map((f) => f.name || 'A friend'), r);
}
function showJoined(names, r) {
  const pct = +r?.pct || 10, n = +r?.available || names.length;
  const who = names.length === 1 ? esc(names[0]) : names.length === 2 ? `${esc(names[0])} and ${esc(names[1])}` : `${esc(names[0])} and ${names.length - 1} others`;
  const o = document.createElement('div');
  o.className = 'overlay';
  o.innerHTML = `<div class="menu" style="text-align:center">
    <div style="font-size:46px">🎉</div>
    <h3 style="font-size:22px;margin-top:6px">${who} joined with your code!</h3>
    <p class="muted" style="margin:8px 0 14px;font-weight:600">You have <b>${n} trip${n === 1 ? '' : 's'} with ${pct}% off</b>. It's applied when you book.</p>
    <button class="btn block" id="jOk">Great</button>
    <button class="btn ghost block" style="margin-top:8px" id="jMore">Invite more friends</button></div>`;
  document.body.appendChild(o);
  if (navigator.vibrate) navigator.vibrate([80, 60, 80]);
  sb.rpc('rewards_seen');
  $('#jOk', o).onclick = () => { o.remove(); document.dispatchEvent(new CustomEvent('umd:rewards')); };
  $('#jMore', o).onclick = () => { o.remove(); openInvite(); };
}
function watchReferrals() {
  if (!S.profile) return;
  const ch = sb.channel('refs-' + S.profile.id)
    .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'referrals', filter: `referrer_id=eq.${S.profile.id}` }, () => checkRewardNotice())
    .subscribe();
  onCleanup(() => sb.removeChannel(ch));
}

// ---------- discounts at booking
/** What the database will take off: whole rands, at least R1, never more than the fare. */
const discountFor = (fare, pct) => (pct > 0 && fare > 0 ? Math.min(fare, Math.max(1, Math.round((fare * pct) / 100))) : 0);
async function checkPromo(code) {
  const { data, error } = await sb.rpc('check_promo', { p_code: code });
  if (error) return { ok: false, message: errMsg(error) };
  return data;
}

// ---------- rate your driver, with a comment
function rateBlock(r) {
  const s = r.rider_rating || 0;
  return `<p class="small" style="margin-top:14px;font-weight:800">Rate your driver</p>
    <div class="stars">${[1, 2, 3, 4, 5].map((n) => `<button data-star="${n}" class="${s >= n ? 'on' : ''}" aria-label="${n} star${n > 1 ? 's' : ''}">★</button>`).join('')}</div>
    ${s ? (r.rider_comment ? `<p class="tiny muted" style="margin:8px 2px 0">Thanks — your comment was sent to the Umdriveni office.</p>`
      : `<textarea class="input" id="rateC" rows="2" maxlength="500" style="margin-top:10px" placeholder="${s <= 3 ? 'What went wrong? The Umdriveni office reads every comment.' : 'Anything to add? (optional)'}"></textarea>
         <button class="btn ghost sm" style="margin-top:8px" id="rateSend">Send comment</button>`) : ''}`;
}
function bindRate(el, r, repaint) {
  $$('[data-star]', el).forEach((b) => (b.onclick = async () => {
    const { error } = await sb.rpc('rate_ride', { p_ride_id: r.id, p_rating: +b.dataset.star });
    if (error) return toast(errMsg(error), true);
    r.rider_rating = +b.dataset.star; repaint(); toast('Thanks for rating!');
  }));
  $('#rateSend', el) && ($('#rateSend', el).onclick = async (e) => {
    const c = $('#rateC', el).value.trim();
    if (!c) return toast('Type your comment first', true);
    e.target.disabled = true;
    const { error } = await sb.rpc('rate_ride', { p_ride_id: r.id, p_rating: r.rider_rating, p_comment: c });
    if (error) { e.target.disabled = false; return toast(errMsg(error), true); }
    r.rider_comment = c; repaint(); toast('Comment sent — thank you');
  });
}
