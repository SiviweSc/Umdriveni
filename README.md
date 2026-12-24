# Umdriveni

> **Since v38 Umdriveni is 100% Next.js 16 + TypeScript.** The classic app (public/index.html + app-1…8.js) is retired;
> `public/` only holds static files (icons, images, `sw.js`, the legal pages and `config.js` for delete-account.html).
> Deploy on Vercel as a **Next.js** project (`vercel.json` sets this). Locally: `npm ci`, then
> `npm run dev` (http://localhost:3000), `npm test`, `npm run typecheck`, `npm run build`.

# Umdriveni — rides in Sterkspruit

A web app with three sides:

- **Riders** register once, sign in, pick a pickup and drop-off on the map, see the upfront price, request a car and track the driver live.
- **Drivers** (invite only) go online, get ride requests with a sound, accept, navigate with Google Maps, and mark *Arrived → Start trip → Complete trip*. They see what they earned and what they owe Umdriveni.
- **Admin** (you) sees your share of every fare, cash owed per driver, a live map, all rides, drivers and invites, cars, riders, and can change the rates, your commission % and the service area.

Rides can only start and end inside a 12 km circle around Sterkspruit (changeable in *Rates & settings*). Payment is cash to the driver.

## Pricing (defaults, all editable in admin)

| Item | Default | Source |
|---|---|---|
| Base fare | R5.00 | Uber SA uberX |
| Per km | R7.50 | Uber SA uberX |
| Per minute | R0.75 | Uber SA uberX |
| Minimum fare | R25 | Uber SA uberX |
| Your commission | 25% | about what Uber takes |

Fare = base + km × per-km + minutes × per-minute, never below the minimum, rounded to the nearest rand. The rider is shown the price before booking and pays that price. If a trip takes more than 1.5× the expected time, it is re-priced on the real minutes.

## Status

Supabase is already connected: project **umdriveni** (`rmvyjmpkkubjynefvutz`, EU West), database set up, keys in `config.js`.
Remaining: host the folder (step 5), set the Site URL (step 4), register, and become admin (step 6).

## Setup (about 15 minutes)

1. **Create a Supabase project** at supabase.com (free tier is fine to start).
2. In Supabase → **SQL Editor**, paste the whole of `supabase/schema.sql` and press **Run**.
3. In Supabase → **Project Settings → API**, copy the *Project URL* and *anon / publishable key* into `config.js`.
4. In Supabase → **Authentication → URL Configuration**, set *Site URL* to where the app will live (e.g. `https://umdriveni.co.za`).
5. **Host the folder** (it's plain HTML/JS, no build step): drag it into Vercel, Netlify or any web host.
6. (Already done for this project.) To make another admin, run in the SQL Editor:
   ```sql
   update public.profiles set role = 'admin' where email = 'you@example.com';
   ```
   Sign out and back in: you'll see the Admin dashboard.
7. In Admin → **Cars**, add your 2 cars.
8. In Admin → **Drivers & invites**, invite each driver (name, email, phone, car). Send them the link by WhatsApp. They register with that same email and become a driver with that car.

## Works like an app on phones

- First launch shows a splash screen, then a welcome screen, then register / sign in.
- The site is installable: on Android Chrome use *Menu → Install Umdriveni app* (also in the app's own menu); on iPhone Safari tap *Share → Add to Home Screen*. It then opens full-screen with its own icon, like a native app.
- Needs HTTPS (Vercel/Netlify give this automatically) for install and GPS to work.

## Good to know

- Supabase asks new users to confirm their email by default. To let people sign in straight away, turn off *Confirm email* in Authentication → Providers → Email.
- Drivers must keep the Umdriveni page open with location on while online. Add it to the phone home screen for an app-like feel.
- Maps use the standard OpenStreetMap map (tile.openstreetmap.org — free for light use, must show the © OpenStreetMap credit, which the app does), routes use the free OSRM demo server, place search uses Nominatim. These are fine for a small town; for heavy traffic later, switch to a paid routing/maps service.
- All money and ride changes run inside the database, so nobody can change a fare, accept a ride twice, or make themselves admin from the browser.

## Car sizes, drivers and notifications (update 2)

- Drivers add their own car after registering: **Small (2 passengers)**, **Medium (4)** or **Van (6)**. Riders choose how many people are travelling, and only drivers whose car fits see (and can accept) the request. Fares are the same for every size.
- Driver sign-in on phones: the welcome screen has an **"I'm an Umdriveni driver"** button; the sign-in page also has a "Driver sign in" link.
- Phone notifications: drivers get "New ride request" alerts; riders get "driver on the way", "driver has arrived" and "trip complete". Sent by the `notify` Supabase function (already deployed), triggered by the database.
- iPhone: notifications only work after *Share → Add to Home Screen* and opening Umdriveni from the home screen (iOS 16.4+).

## Update 6 (ride requests + WhatsApp)

- Requests nobody accepts are cancelled automatically after **12 minutes** (database timer, every minute). The rider is told no driver was available and gets a WhatsApp button to the office.
- **Admin alerts:** every new request is sent as a phone notification to the admin (turn on notifications on the admin's Ride requests screen). Expired requests also alert the admin.
- **Ride requests screen** (admin on a phone, and the first tab on a computer): each waiting request with a countdown, Call / WhatsApp the passenger, and for each free driver whose car fits: **WhatsApp** (ride details pre-filled) or **Assign** (gives the ride straight to that driver; rider and driver are notified).
- Riders waiting more than 3 minutes see **"Waiting too long? WhatsApp Umdriveni"** (064 530 9892) with their ride details and live trip link pre-filled.

## Update 5 (launch polish)

- Everyone (riders and drivers) must accept the Terms of use and Privacy notice the first time they sign in (and again if the terms version changes: `TERMS_VERSION` in `app-1.js`).
- Riders and drivers must give a reason when cancelling; the other side is told the reason, and Admin → Rides shows who cancelled and why.
- Menu → **My profile**: change name, cellphone and password.
- Hospitals, clinics, schools, shops, taxi ranks, banks, filling stations and more appear as icons on the map (from OpenStreetMap, refreshed daily), together with your Admin → Places. Tap an icon to use it as pickup or destination; they are also searchable ("hospital", "school", "KFC").
- Drivers can only sign in with the login sent by the admin (no driver registration).

## Soft-launch checklist

Done in the app:
- Favicon (browser tab, phone home screen, install icon), social preview image for WhatsApp/Facebook links (`images/og-image.jpg`)
- SEO: title, description, link-preview tags, Google business details (TaxiService in Sterkspruit), `robots.txt`, `sitemap.xml`; shared trip links are kept out of Google
- "Powered by Umvemnyama Group" on welcome, sign-in, menu, trip page and admin
- Privacy notice (POPIA) and Terms of use pages, linked from the footer and the Register form; 404 page
- `vercel.json`: security headers and caching so every new version reaches phones straight away
- Drivers only see ride requests from the last 15 minutes; riders waiting over 10 minutes are told no driver has accepted yet

Do in Supabase (one-time, dashboard only):
1. **Authentication → URL Configuration:** Site URL = `https://umdriveniapp.vercel.app`, and add it to Redirect URLs (password-reset emails link here).
2. **Authentication → Sign In / Providers → Email:** turn off *Confirm email*.
3. Optional: **Authentication → Password security:** turn on leaked-password protection (if your plan has it).

After publishing:
- Submit `https://umdriveniapp.vercel.app/sitemap.xml` in Google Search Console.
- Admin → Places: add Sterkspruit Plaza, KFC, Jola Cafe, taxi rank, hospital, clinics, schools, banks.
- Do a real test ride on two phones (one rider, one driver) before announcing.
- Have the Privacy notice and Terms checked by someone with legal knowledge; they are a sensible starting point, not legal advice.

## Drivers and admin (update 4)

- **Drivers can't sign up in the app.** In Admin → Drivers, the admin enters name, email, cellphone and a temporary password, and sends the login by WhatsApp with one tap. (Created by the `admin-users` Supabase function.)
- First driver sign-in: **1) set own password → 2) profile: face photo, driver's licence (photo or PDF) + expiry date, name, cellphone → 3) car: photo, size (Small 2 / Medium 4 / Van 6), make, model, colour, plate.** Only then can they go online. Riders see the driver's photo.
- The licence is stored privately (only the driver and the admin can open it); Admin → Drivers has *View licence* and warns when a licence expires within 60 days or has expired.
- Admin can reset a driver's password (new temporary one) and suspend drivers.
- **Admin is desktop only**, through the *Admin* link in the footer at the bottom of the page. On a phone, an admin account only sees a "use a computer" message.

## Riding for someone else, sharing, Sterkspruit-only map (update 3)

- The map is locked to Sterkspruit: you can't scroll away or zoom out past the service area.
- If a rider's phone location is outside Sterkspruit, the app asks whether they want to **order a ride for someone** there. Any rider can also choose *Who's riding? → Someone else* and enter that person's name and cellphone. The driver sees and calls the passenger, plus who booked it.
- **Share trip on WhatsApp** sends a live trip link (`?trip=…`) that works without signing in: driver name, car, number plate, live position and ETA. Links expire after 24 hours and never show the booker's details.
- Place search inside Sterkspruit checks **Umdriveni's own Places list first** (Admin → Places: click the map, name the shop, save), then OpenStreetMap (Nominatim + Photon). Places marked *quick pick* show as one-tap shortcuts when booking.

## Google Maps (optional)

Paste a key into `GOOGLE_MAPS_KEY` in `config.js` and the app switches to Google maps, Google place search and Google street addresses. Leave it empty (the default) to use the standard OpenStreetMap map, as on openstreetmap.org. If Google fails to load, the app falls back automatically.

1. Go to console.cloud.google.com, create a project (e.g. "Umdriveni") and add a billing account.
2. Under *APIs & Services → Library*, enable **Maps JavaScript API**, **Places API (New)** and **Geocoding API**.
3. Under *Credentials → Create credentials → API key*, restrict the key to *Websites* and add your site address (e.g. `https://umdriveni.vercel.app/*`), and restrict it to those three APIs.
4. Paste the key into `config.js`. In Google Cloud, set a budget alert (e.g. R200) so you're warned before any charge.

Routes and distances still come from the free OSRM service, so fares don't depend on the Google key.

## Sign-up without email confirmation

In Supabase: *Authentication → Sign In / Providers → Email* → turn off **Confirm email** → Save. New riders are then signed straight in after registering.

## Files

- `privacy.html`, `terms.html`, `404.html`, `legal.css` — launch pages
- `favicon.ico`, `favicon.svg`, `robots.txt`, `sitemap.xml`, `vercel.json` — favicon, SEO, hosting settings
- `index.html` — loads `styles-1.css`, `styles-2.css` and `app-1.js` … `app-7.js` in order (the app, split into parts)
- `maps-google.js` — Google Maps adapter (only used when a key is set)
- `images/` — welcome hero images (desktop + mobile)
- `sw.js`, `manifest.json`, `icons/` — install-as-app + notifications
- `config.js` — your Supabase keys
- `supabase/schema.sql` + `migration_2_car_sizes_and_push.sql` + `migration_3_friend_rides_and_sharing.sql` — database (already applied to the live project)
- `supabase/functions/notify/` — the notification sender (already deployed)

## Google Play (Android app)
- Built as a Trusted Web Activity with PWABuilder from https://umdriveniapp.vercel.app. Package ID: `za.co.umvemnyama.umdriveni`.
- `.well-known/assetlinks.json` proves the website owns the app. It lists the upload key fingerprint; add Google's App signing key fingerprint after the first Play upload.
- Account deletion (Google Play requirement): in-app (Menu → My profile → Delete my account) and on `delete-account.html`. Backend: `supabase/functions/delete-account` + `supabase/migration_4_account_deletion.sql`.
- Full step-by-step guide: "Umdriveni on Google Play — publishing guide" doc.

## Location picking (v18)
- Pickup and destination open a full-screen search (results stay above the phone keyboard). Own places and recent places show instantly; OpenStreetMap results follow.
- "Use my current location" listens to GPS for up to 9 seconds and keeps the most accurate fix. If it is rougher than 80 m, the rider nudges a centre pin to the exact spot.
- "Choose on the map": the map moves under a fixed pin, which shows the nearest place name ("Near KFC Sterkspruit"). A tap on the map starts this mode instead of dropping a pin straight away.
- Tapping a shop, school or clinic icon offers "Pickup here" / "Go here".
- Optional note for the driver ("green gate opposite the clinic") is added to the pickup address.
- Frequent spots (v19): ⭐ the rider's own places (2+ trips, from their history) and 🔥 Sterkspruit-wide spots (2+ trips in 120 days, `frequent_spots()` in the database). Shown as one-tap chips on the booking card and at the top of search.

## Fares counted from Sterkspruit town (v21)
The driver always sets off from Sterkspruit town (the service-area centre in Admin → Settings), so the price covers
town → pickup → drop-off: `fare_quote(approach km + trip km, approach min + trip min)`.
Pickups within 300 m of the centre have no approach part. The app sends the road distance for both legs; the database
(`request_ride`, migration 6) never charges less than the straight line and stores `approach_km` / `approach_min` on each ride.

## Card payments with Yoco (v22)
Riders choose **Card** or **Cash** when booking. Card riders pay the final fare on Yoco's secure checkout page when the trip ends.
- Edge function `yoco` (JWT): `status`, `setup` (admin: registers the webhook and stores its secret), `checkout`, `verify`.
- Edge function `yoco-webhook` (no JWT, Standard Webhooks signature check): marks rides `pay_status = 'paid'`.
- Migration 7 adds `pay_status`, `paid_at`, `paid_amount`, `yoco_checkout_id` to rides and the server-only `payment_config` table.
- Switch on: Supabase → Edge Functions → Secrets → `YOCO_SECRET_KEY` = your Yoco secret key, then Admin → Settings → Connect Yoco.
- Card money lands in the Umdriveni Yoco account; Admin → Overview shows what you owe each driver for card trips against what they owe you for cash trips.

## v23: upfront payment, wallet, ratings, rider photos, driver applications
- **18+ riders:** the Register form asks for date of birth; the `register` edge function refuses anyone under 18.
- **Rider photo:** riders must add a face photo before booking (shown to drivers at pickup and on ride requests).
- **Slide to accept:** the rider slides "Slide to accept R…" to book. `request_ride` needs `p_accept_fare` and refuses if the price changed.
- **Pay upfront at pickup:** the driver can't start the trip until it's paid. Card: rider pays on Yoco once a driver accepts (or switches to cash). Cash: the driver enters the cash received and taps Start (`start_trip`). The fare is fixed (no slow-trip top-up).
- **Wallet (`wallet_tx`):** if the driver has no change, the change goes to the rider's wallet as *pending*; the rider confirms it (or disputes it → Admin → Wallets). Riders can pay from the wallet when booking; wallet money comes back if a ride is cancelled before it starts, and a card payment for a cancelled ride goes to the wallet.
  Limits (Admin → Rates & settings): most change per trip (default R100) and per driver per day (default R300).
  Settling up (Admin → Overview): driver hands over *cash kept − driver earnings*. Change a driver put in a wallet is part of the cash they kept, so they pay it in; the driver who later carries that rider gets their full earnings.
- **Drivers rate riders** (after a trip, or after a no-show) and see each rider's rating, trips and no-shows before accepting.
- **Apply to drive:** public page at `/apply` → `driver-apply` edge function → `driver_applications` table + private `driver-applications` bucket. Admin → Driver applications lists them with document downloads, status and notes, and "Create driver login" once approved. Applicants must be 21+.
- Terms page redesigned with icons; terms version bumped to 2026-12-05 (everyone accepts once more).

## Zi Kipani posters (v24)
- Admin → **Zi Kipani posters**: upload a poster, pick a venue (adds "Get a ride there"), set start/end, optional WhatsApp/link button, audience.
- Each poster pops up **once** per person after sign-in (`next_popup`); it's recorded as seen the moment it shows (`promo_views`), so closing it means it never pops up again.
- While running, posters are listed under **Zi Kipani around you** (rider booking screen + menu). Numbers per poster: seen, closed, Get a ride taps, button taps.
- Migration 9: `promos`, `promo_views`, `promo_seen()`, `next_popup()`, `promo_stats()`, admin upload policy for `umdriveni/promos/`.

## v25: Aliwal North, partner admins, area filter

- **Areas** (`regions` table, migration 10): Sterkspruit (30 km) and Aliwal North (15 km around -30.6942, 26.7097). A ride's area is set from its pickup; the fare's "drive out" leg is counted from that area's centre. Drivers have an area and only get ride requests from it. The rider app switches area from GPS or the chosen pickup.
- **Owner view**: Admin header has a *Showing: All areas / Sterkspruit / Aliwal North* picker. Overview, live map, rides, requests, drivers, cars and places filter by it; with "All areas" the rides and drivers tables show an Area column, and you can move a driver between areas.
- **Partner admin** (role `partner`): Admin → Rates & settings → *Partner admins* creates the login (via `admin-users`). A partner sees only their area: ride requests, live map, rides (with their share), drivers, cars (view only) and places (can add/edit, not delete). No riders, money settings, wallets, posters or applications. Database rules enforce this (RLS + `my_region()`).
- **Partner share**: 5 % (TT Mantutle Enterprises, from v26) of each completed Aliwal North fare (`rides.partner_share`), taken out of Umdriveni's 25 % commission. Change it under *Areas*.
- **Places**: `private.import_osm_places(response_id)` (migration 11) imports named OpenStreetMap places (schools, churches, shops, garages, filling stations, bars, clinics, parks…) from an Overpass response fetched with pg_net, skipping duplicates and anything outside the areas.
- Sign-up asks for **name and surname** separately (stored together as `full_name`). The Apply-to-drive form no longer asks for a police clearance certificate (the criminal record question and check consent stay).

## v26: partner sign-up, partner earnings, optional rider photo

- **Partner invites** (migration 12, `partner_invites`): Rates & settings → *Partner admins* → *Create invite* (company, email, area). It makes an invite code; send it with *Email invite* or *Copy invite*. The company opens `/partner?email=…&code=…`, fills in name, surname, cellphone, date of birth and their own password, and lands in their partner dashboard. The `register` function checks the email + code, and `handle_new_user` makes the account a partner for that area. The code is needed because sign-up doesn't verify email ownership.
- **My earnings** tab for partners (owners see it as *Partner earnings*): their % of completed fares for today / 7 days / 30 days / this month / 12 months, by driver and by day.
- **Rider photo is optional**: the photo screen has *Take a selfie*, *Choose from gallery* and *Skip for now*; `request_ride` no longer requires a photo. Riders can add one later under Profile.
- Aliwal North: TT Mantutle Enterprises, 5 % of each fare out of Umdriveni's 25 %.


## v27: Next.js + TypeScript foundation (screen-by-screen rebuild)

- **Stack**: Next.js 16 (App Router, Turbopack), React 19, TypeScript (strict, `noUncheckedIndexedAccess`), Supabase JS v2, Vitest. Same Supabase project, database rules and server functions.
- **Layout**: `public/` = the classic app, unchanged URLs (`/`, `/apply`, `/partner`, `/terms.html` …, rewrites in `next.config.ts`). `src/app/admin` = the new dashboard at **/admin**. `src/lib` = typed database models (`database.types.ts`), Supabase client, money maths (`money.ts`, unit-tested in `money.test.ts`), admin session/area context.
- **Moved so far**: Overview, Partner earnings / My earnings, Rides (with search). The other admin screens open in the classic admin (`/?admin=<tab>`), which now has a **✨ New dashboard** link back.
- The sign-in is shared: both use the same Supabase session in the browser, so nobody signs in twice.
- Security headers (HSTS, nosniff, frame, permissions) are set in `next.config.ts`.
- **Next to move**: Ride requests + Live map → Drivers / Cars / Places → Settings / Wallets / Posters / Applications → driver app → rider app. When a screen moves, delete it from the classic `app-*.js`.

## v28: WhatsApp Business

- The office WhatsApp is now the **WhatsApp Business number 064 530 9892** (`SUPPORT_WA` in `public/app-1.js`). It replaces the old personal number everywhere: "WhatsApp Umdriveni" on a waiting or cancelled ride, a new **WhatsApp Umdriveni** menu item for riders, drivers and partners, the site footer, the apply-to-drive thank-you page, partner invites, Terms, Privacy, Delete account and the search listing (schema.org telephone).

## v29: PayFast card payments

- **Functions**: `payfast` (status / checkout / verify / use / test) and `payfast-itn` (PayFast's notify URL, public). Helpers in `pf.ts` (PHP-style URL encoding + MD5 signature, fields in PayFast's order).
- **Flow**: the rider picks Card → once a driver accepts, *Pay by card* asks `payfast` for a signed form → the browser POSTs it to PayFast's secure page → PayFast sends an ITN to `payfast-itn` → it checks the signature (with the passphrase), asks PayFast to confirm (`/eng/query/validate` → VALID), checks the merchant and that the amount is the trip's amount, and only on `COMPLETE` marks the trip paid. Every ITN is logged in `payfast_itn` (admins can read it). The rider comes back to `/?pay=success&ride=…`.
- **Choosing the gateway**: `payment_config.card_provider` = `payfast` | `yoco` | `off`, set from Admin → Rates & settings → Card payments. Yoco stays available.
- **Secrets** (Supabase → Edge Functions → Secrets): `PAYFAST_MERCHANT_ID`, `PAYFAST_MERCHANT_KEY`, `PAYFAST_PASSPHRASE`, and `PAYFAST_MODE=sandbox` while testing with a sandbox.payfast.co.za account. On the sandbox only admins can pay by card. PayFast's old shared sandbox merchant (10000100) rejects signed requests now, so you need your own (free) sandbox account to test.
- Migration: `rides.pay_provider`, `rides.pay_ref`, table `payfast_itn`; `protect_payment_cols` also guards the new columns.

## v30: PayFast in-app payment window, one town per trip

- **PayFast Onsite**: `payfast` checkout with `onsite: true` asks PayFast (`/onsite/process`) for a payment id (no return/cancel URLs, so PayFast reports back to the app). The app loads `https://www.payfast.co.za/onsite/engine.js` and calls `payfast_do_onsite_payment({uuid}, cb)`: PayFast's card form opens in a window over Umdriveni. When `cb(true)` fires the app shows **Payment successful** for 5 seconds (closes any PayFast frame left behind), polls until the ITN marks the trip paid, then closes. `cb(false)` = cancelled. Falls back to the old redirect if onsite isn't available (e.g. sandbox).
- **One town per trip**: search, frequent/popular spots and online results only show places in the rider's town (`inMyRegion`). The pickup search has a **Town: Sterkspruit / Aliwal North** switch; the destination must be in the pickup's town (also enforced in `request_ride`).

## v31: whole admin dashboard on Next.js

- Every admin screen is now a typed React page under `src/app/admin`: ride requests (live via Supabase Realtime, sound on new requests, WhatsApp/assign), overview, partner earnings, live map (Leaflet), rides, drivers, cars, places (map pin + edit), riders, driver applications, wallets, Zi Kipani posters and rates & settings (fares, areas, partner invites, PayFast, Yoco).
- Partners get the same pages limited to their area (earnings, requests, live map, rides, drivers, cars view-only, places add/edit); owner-only pages say so. The database rules (RLS) still enforce this.
- Owners and partners who sign in on the classic app are sent to `/admin` (requests alerts go to `/admin/requests`). The classic dashboard stays at `/?admin=requests` as a fallback; **Book a ride** in the header opens the rider app (`/?view=rider`).
- Shared code: `src/lib/util.ts` (areas, WhatsApp links, fare example, licence warnings; unit-tested), `src/lib/api.ts` (edge functions, private files, image shrink), `src/components/LeafletMap.tsx`, `src/components/Toast.tsx`.
- Next to move: the driver app, then the rider app.

## v32: driver app on Next.js, staying signed in

- **/driver** is the driver app (`src/components/driver`): sign in, set own password, terms, profile + licence, car, go online/offline with GPS, live ride requests (sound + vibration), accept, trip (navigate, arrived, card/cash payment with change to wallet, start, complete, cancel with reason), rate the rider, earnings and settling-up line. Drivers who open umdriveni.app are sent to /driver; the old one stays at `/?classic=driver`.
- **Picks up where the driver left off**: the session stays on the phone (Supabase refreshes it); online status, the current trip and the driver's position come back from the database; the cash typed in for a trip, unfinished profile/car forms and a rating still to give are kept on the phone (`memory` in `src/lib/session.ts`). The screen stays on while online (Wake Lock), and everything reloads when the app comes back to the front.
- **Saved logins / automatic sign-in**: after a typed sign-in (or setting a new password) drivers are asked "Save your login on this phone?"; Yes stores it in the phone's password manager (Credential Management API, Chrome/Android). If the session is ever lost, the saved login signs them straight back in. Riders get the same in the classic app (the phone offers to save the password; `signInWithSavedLogin` on start). On iPhone, Safari's own Save Password prompt does this (forms use `autocomplete="username"/"current-password"`). Signing out stops automatic sign-in (`preventSilentAccess`).

## v33 — invite a friend, promo codes, driver contract, profiles & ratings, QA test accounts
- **Invite a friend:** every account has an invite code (rider menu → Invite friends: WhatsApp share, copy code/link `?ref=CODE`).
  Each friend who signs up with it = one trip at `settings.referral_pct` (10%) off. One discount per trip, chosen at booking.
  A friend whose cellphone number already had an account is recorded but not counted. Cancelled before the trip starts → reward comes back.
  The inviter gets a push notification and an in-app "🎉 X joined" pop-up (table `referrals`, realtime).
- **Promo codes** (`promo_codes`, admin → Invites & promo codes): e.g. THANDO = 5% off, per-rider and total limits, end date, pause.
  Riders type it under "Have a promo code?" or open `?promo=CODE`. Results per code via `promo_code_stats()`.
- **Who pays:** `rides.discount_amount` comes out of the owner's share only. `est_fare`, `driver_earnings` (75%) and `partner_share` stay on the full fare;
  the rider pays `est_fare − discount_amount − wallet_applied` (start_trip, payfast, payfast-itn and yoco all use this).
- **Driver contract** (`src/lib/contract.ts`, `driver_contracts`, `sign_contract`): drivers sign with name + finger signature in /driver.
  `settings.contract_required` (Drivers page switch) makes the database refuse going online / accepting without it. Changing the text: bump
  `CONTRACT_VERSION` and `settings.contract_version`.
- **Ratings & comments:** riders and drivers can add a comment; 1–2★ (or 3★ with a comment, or a rude/other flag) opens `feedback_status='open'`.
  Admin: /admin/feedback, /admin/drivers/[id], /admin/riders/[id]; "Mark as dealt with" → `resolve_feedback()`.
- **QA test accounts:** `profiles.is_test`. Test riders' rides only reach test drivers (RLS, accept_ride, assign_ride, notify), test cars are hidden from real
  riders, card payments are simulated, no office alerts, and test trips never count in earnings. Toggle on any driver/rider profile.

## v34 — driver statements, signed contracts on profiles, invite poster
- **Statements:** `driver_statements(from, to, driver?)` (see supabase/migrations/20261206b_driver_statements.sql). Driver app → "My statements"
  (today / this week / last week, day by day), and a "Your week is done" card on Sundays. Admin → Driver statements (daily or weekly, WhatsApp each driver).
  pg_cron `umdriveni-statements` pushes every driver who worked their statement at 22:00 SAST, plus the weekly recap on Sundays; the owner gets the totals.
  Due = cash kept − earnings (`cash_kept()` treats old cash trips with no amount recorded as paid in full).
- **Signed contracts:** stored in `driver_contracts`; shown with the signature on the driver's "My signed contract" and the admin driver profile,
  with Download / print (save as PDF).
- **Contract prompt:** drivers who haven't signed see the contract every time they open the app and can "Skip for now" (plus a reminder on the home screen)
  until the owner switches on "Require a signed contract".
- **Invite poster:** `public/images/promos/invite-friends.jpg`, a one-time pop-up for riders (promos.min_app = 34, `next_popup_v`), with an
  "Invite friends now" button that opens the invite screen. Shown once per rider; after closing it stays under Zi Kipani only.

## v35 — help line, trip chat, driver service agreement, suspension policy, regulator reports
- **Help line:** WhatsApp Business 064 530 9892 takes messages 24/7; `settings.help_open/help_close/help_days/help_note` are the hours someone
  answers (Rates & settings → Help line hours). Rider menu and driver home → "Help & support": answering-now status, WhatsApp, call,
  safety report, lost property, 10111 / 10177 / 112. (`public/app-8.js` helpStatus/openHelp, `src/lib/help.ts`, `src/components/driver/Support.tsx`.)
- **Trip chat:** `messages` table + `send_message` / `read_messages`. Only the trip's rider and driver (and the office) can read it; open during the
  trip and 2 hours after (lost property). Push notification + in-app toast + unread badge. Office reads it from Rides → 💬.
- **Driver Service Agreement** (`src/lib/contract.ts`, version 2026-12-08) with **Schedule A: Suspension & Removal Policy**: operating licence
  conditions, RICA, reporting terminations within 24 hours (to the licensing regulatory entity, copy NPTR), 14 days to fix before removal.
  Signed with `sign_agreement` (also records RICA cellphone + operating licence). Public copy at /driver-agreement.
- **Notices** (`driver_cases`): admin driver profile → Send a notice (fix-it, suspension, serious safety). Driver sees it, can reply, gets daily
  reminders (pg_cron `umdriveni-case-reminders`, 08:00). Fixed / withdrawn / removed (removal only after 14 days, except serious safety).
- **Regulator reports** (`regulator_reports`, due 24 h): created automatically on suspension, reinstatement and removal. Admin → Driver compliance:
  email the regulator (pre-filled), copy, mark sent; open notices; each driver's operating licence / RICA / agreement status; regulator contacts.
- Live migrations: help_chat_cases_a, help_chat_cases_b, sign_agreement_advances_version (file: supabase/migrations/20261208_help_chat_cases.sql).

## v36 — rider Help centre: self-service before an agent
- Menu → **Help** (no phone number up front). Choose a trip (last 3, "See all trips") or browse topics
  (Account, Payments/wallet/change, Invites & promo codes, Booking).
- Trip help shows the trip card (route, driver, car + plate, fare, payment, rating, trip ref) and trip-specific answers:
  lost item → **Message your driver** in-app; fare → fixed-fare breakdown; payment → card/cash/change explanation; feedback → stars + comment
  (`rate_ride`, ≤2★ opens a feedback case); cancelled trips → reason, not-charged explanation.
- Every answer ends "Did this sort it out?" — only **No, I still need help** opens *Talk to the office*: hours status, "Tell us what happened"
  (required), then WhatsApp with topic, trip ref, route, fare and payment prefilled.
- **Safety is never gated**: emergency numbers + direct WhatsApp/call to the office from Help home and every trip.
- Live migration `chat_lost_item_24h`: rider↔driver chat now stays open 24 h after a completed trip (2 h after a cancelled one).

## v37 — driver earnings chip + map follow; rider app on Next.js (stage 1)
- **Driver** (`/driver`): the top centre chip shows **today's earnings** ("R162.30 · Today · 3 trips"); tap it for today's statement.
  The map zooms in to street level (17) on the driver's own car (bigger, pulsing marker) and keeps following them, centred in the part of
  the map the bottom sheet doesn't cover. Dragging the map stops following; the ⌖ button turns it back on.
- **Rider app at `/ride`** (Next.js + TypeScript), side by side with the classic one at `/` — riders are **not** sent there yet, so it can be
  tested first. Covers: my location (best-of-several GPS fixes, rough fix → move the pin), search (frequent / recent / popular / our places /
  OpenStreetMap / online), choose on the map with the centre pin, one town per trip, fixed fare (town → pickup → destination), note for the
  driver, someone else riding, passengers, cash or card, wallet, invite reward or promo code (one discount per trip), slide to accept,
  live trip (realtime + 8 s safety net, driver on the map, ETA, call, chat with unread badge, PayFast Onsite / Yoco card payment, switch to
  cash, share trip, cancel with a reason), arrived (rate + comment, lost-item chat for 24 h, change to confirm), My trips, Wallet,
  Invite friends and the self-service Help centre.
- Still in the classic app (the rider app links there): sign up / sign in, terms, profile photo and **My profile**, Zi Kipani posters,
  the outside-the-area welcome and map place icons. `/?next=ride` sends a rider back to `/ride` once they're signed in.
- New shared code: `src/lib/rider.ts` (pure, unit-tested in `rider.test.ts`), `src/lib/places.ts` (routing, places, search, GPS),
  `src/lib/pay.ts` (card gateway), `src/components/rider/*`. `ChatSheet` now takes `role="rider"`.
- **Next step**: move sign-in / sign-up, terms, profile and posters to Next.js, then send riders from `/` to `/ride` and retire the classic app.

## v38 — whole app on Next.js, classic app retired, SOS / panic button
- **Routes**: `/` welcome, sign in / register (invite codes), forgot / new password, rider terms + photo, shared live trips (`/?trip=`);
  then riders → `/ride`, drivers → `/driver`, office and partners → `/admin`. `/apply` (apply to drive), `/partner` (partner sign-up).
  Old links still work: `?ref`, `?promo`, `?invite=1`, `?pay=…&ride=…` (card returns), `?alerts=1`, `?view=rider`, `?apply`, `?partner`.
- **Rider app** now also has My profile (photo, name, phone, password, delete account), Zi Kipani posters + the once-only pop-up,
  shop / clinic / school icons on the map, Install app, Apply to drive.
- **SOS** (`src/components/Sos.tsx`, regulation 16(1)(m)): red SOS button on the driver map (always) and the rider map during a trip,
  plus in the menu and Help → Safety. Tap → 3-second countdown (Cancel, I'm safe / Call now) → the phone calls **10111**, and
  `raise_sos()` records who, which trip and where (`sos_alerts`) and pushes every admin and the area's partner. The phone keeps sending
  its position (`update_sos_location`) while the screen is open; extra buttons for 10177, 112, WhatsApp the office, send location to family.
  **Admin → SOS alerts** (`/admin/sos`): open alerts with map, call / WhatsApp the person, call the other party, Google Maps,
  Mark dealt with (`resolve_sos`). While any alert is open, every admin page shows a flashing banner and rings every 4 seconds.
- `sw.js` v38: network-first, offline fallback, no classic files; SOS notifications vibrate hard and stay on screen.
- Live migrations: `sos_alerts` (table, RLS, raise_sos, update_sos_location, resolve_sos, realtime).

## v44.1 — Privacy Policy for Google Play, account deletion fixed

- **Privacy Policy** at **https://www.umdriveni.app/privacy** (public, no login, plain web page; `/privacy.html` still works). It covers everything the app collects now (location, face photo, trips, payments, chat, SOS, trusted contacts, Women's comfort, driver licences, bank details, proofs of payment, applications), the phone permissions, purposes and POPIA lawful basis, every type of party we share with (trip partner, trusted contacts, area partners, Supabase, Vercel, Google FCM/Fonts, Meta WhatsApp, BulkSMS, PayFast, Yoco, OpenStreetMap services, authorities), transfers abroad, security, retention, deletion, rights, children (18+), device storage and contact. Linked from sign-up, profile, driver help, the footer, terms and the sitemap.
- Short links: `/privacy`, `/terms`, `/delete-account`.
- **Account deletion fixed**: the database step `prepare_account_deletion` was missing, so deleting an account failed. It now exists: trips and payments are kept without the person's name, chat messages they sent and applications with their email are deleted, and the delete-account function also removes bank letters and proofs of payment.
- **Drivers can delete their account in the app**: Help & support → Delete my account (Google Play requires in-app deletion for every account type).

## v44 — grouped admin menu, rider safety, Women's comfort, overdue block

**Admin menu** is grouped by job: Overview and SOS at the top, then Live operations (requests, live map, rides), Drivers (all drivers, applications, compliance, cars, ratings), Money (business finance, driver statements & payments, partner earnings, rider wallets), Riders & marketing, Setup. Groups open and close (remembered on that computer); the group of the current page is always open. Badges: open SOS, new applications, proofs of payment to check. On phones the menu stays one scrolling row.

**Switch these on in Admin → Setup → Rates & settings → Safety and payment rules, after uploading this version** (they are off until then, so older apps keep working):
- **Pickup PIN** — every ride gets a 4-digit PIN (`ride_pins`, readable only by the rider). The rider sees it on the "Check before you get in" card; the driver types it to start the trip (`start_trip(p_ride_id, p_cash_received, p_pin)`); 5 wrong tries lock it. Rides booked for someone else: the WhatsApp to the passenger includes the PIN.
- **Women's comfort** — riders tick "Women's comfort" when booking (saved on their profile, copied onto the ride by trigger `rides_a_women_only`). Only drivers with gender Female (set on the driver's page → Safety) are offered it, see it, get the alert or can accept it. The rider can tap "Any driver is fine" (`drop_women_only`).
- **Block overdue drivers** — days (7 recommended). A driver who still owes the weekly minimum from a payment day more than that many days ago can't go online or accept trips, isn't offered trips, and is taken offline every 30 minutes if needed (`private.pay_blocked`). Sending proof of payment unblocks them straight away; a rejected proof blocks again.

**Rider safety screen** — "Check before you get in": big driver photo (tap to enlarge), name, car, large number plate, Call / Message, the PIN, and what to do if anything doesn't match. **Share my trip live**: up to 3 trusted contacts saved (`save_trusted_contacts`), one tap each on WhatsApp, or any app via the phone's share menu. The live tracking page already shows the driver, car, plate and car on the map.

## v43 — R200 payment rule enforced, business finance, applicant updates on WhatsApp

**Payments only from R200** — the "I've paid · upload proof" button only appears once a driver owes the weekly minimum (R200, after proofs still waiting to be checked). Below that they see "Nothing to pay yet. You owe R… Payments are made once you owe R200 or more". `submit_payment_proof` refuses it in the database too, and a payment must be at least R200. The office can still record any amount.

**Admin → Business finance** (owner only; `finance_summary`, `finance_months`, `finance_entries`):
- Period: this month, last month, this year, all time or chosen dates.
- Profit and loss: fares → minus driver earnings = commission → minus partner share and discounts = Umdriveni net revenue → plus other income, minus expenses (by category) = net profit.
- Money in and out: card payments, received from drivers, paid out to drivers, paid to partners, expenses, owner drawings, money put in.
- Owed right now: drivers owe Umdriveni, proofs to check, Umdriveni owes drivers, partners' unpaid share, rider wallet credit.
- Payouts to make: drivers Umdriveni owes (Pay out → records the payment and shows their bank details) and the area partners' share (Record payout).
- Expenses, other income, partner payouts, owner drawings and money put in, with receipts (private bucket `finance-receipts`); cancel with a reason, never deleted.
- By area, last 12 months, and **Download for the accountant (CSV)**.

**Driver applications** — stages: New, Reviewing, Documents needed, Interview, Successful, Not successful. **Update applicant** picks the stage, fills in the interview date, time and place, ticks the documents needed or adds a reason, writes the WhatsApp message (editable) and opens WhatsApp with it ready to send. Every update is kept on the application (`update_application`, `updates`).

## v42 — clear driver statements, payments recorded, bank details

**How the money works** (unchanged): drivers keep the cash riders pay them. For each trip, *cash collected − driver earnings* is Umdriveni's share the driver pays over (below zero = Umdriveni owes the driver, e.g. card/wallet trips).

**New: payments and the running balance (all time)**
- `driver_payments` table: every payment a driver makes to Umdriveni (or Umdriveni makes to a driver), with date, method (EFT, cash, card, other), reference and note. Recorded by the office with `record_driver_payment` (owner/admin, or the area partner); the driver gets a notification. Mistakes are cancelled with `void_driver_payment` (kept, with the reason, in the audit log), never deleted.
- `driver_balances(p_driver)`: per driver, all time: trips, fares, earnings, Umdriveni share, share to pay over, share paid, paid to the driver, **still owed**, last payment.
- **Admin → Driver statements** opens on *All time & payments*: drivers still owe you, share paid so far, Umdriveni share all trips, your share all time; one row per driver with **Record payment** and **WhatsApp**; the list of payments recorded (owner can cancel one). Daily and weekly views now also show each driver's all-time *still owed*.
- **Driver app → My statement & payments**: top: "You owe Umdriveni R32.25" (or "Umdriveni owes you", or "You're all paid up") with share / paid / still to pay. Then Today, This week, Last week, All time: riders paid → your earnings (%) and Umdriveni's share → cash collected / paid in the app → what that period adds. Then the payments list.
- Nightly statement push now ends with the running balance ("In total you still owe Umdriveni R82.25."). The owner's nightly message adds "Drivers still owe R… in total". Fixed: the nightly job errored on weekdays with trips (a Sunday-only variable), so statements weren't being sent.

**Change kept for riders' wallets is paid over too**
- When a rider pays cash with a bigger note and the change goes into their Umdriveni wallet, the driver keeps that change in cash, and Umdriveni owes it to the rider. It was already part of the total (cash kept − earnings) but hidden inside "cash you kept". Statements now show it as its own line everywhere: *Umdriveni's share + change you kept for riders' wallets − paid in the app − rider discounts = to pay over* (`payOverLines`, tested to add up). `driver_balances` returns `change_kept`; Admin shows *Umdriveni share*, *Change kept (wallets)* and *To pay over* columns; nightly messages say "(incl. R16.00 change you kept for riders' wallets)".

**Weekly payment day and proof of payment**
- Rule: every **Monday**, a driver pays Umdriveni's share for all trips up to Sunday if it's **R200 or more** (Admin → Driver statements → Weekly payment rule; `settings.weekly_pay_min`). Less than that carries over to the next week. This week's trips are paid next Monday.
- `driver_balances` now also returns `weekly_due`, `must_pay`, `pay_state` (clear · carry_over · due_today · overdue · checking · paid), `pending_amount`, `this_week`.
- Drivers tap **I've paid · upload proof** (statement, or the red/amber card on their home screen on payment day): amount, date, how they paid, reference and a screenshot/photo/PDF of the receipt (private bucket `driver-pop`). It's saved as *pending* (`submit_payment_proof`) and the office is notified.
- Office: **Proof of payment to check** on Driver statements → View proof → **Confirm** (amount can be corrected) or **Reject** with a reason (`review_driver_payment`). Only confirmed payments count. The driver is told either way.
- Reminders (pg_cron, SA time): Mon 07:00 "Payment day · please pay R…" and Mon 17:00 reminder to drivers who still owe ≥ R200 for last week; Tue 08:00 "Overdue" to those drivers and a list to the owner.
- Set **Umdriveni bank account for drivers to pay into** under Weekly payment rule; drivers see it when they upload proof.

**New: drivers' bank details**
- Drivers add them in the app (home card "Add your bank details", or My statement & payments → My bank account): holder, bank (universal branch code filled in), account number typed twice, branch code, type, optional proof (private bucket `driver-banking`).
- Stored in `driver_bank_accounts`; drivers see their own (number masked), the owner sees full details on the driver's page (Money panel → Show details) or when recording a payment to a driver. Every look is logged in `admin_audit`. Partners never see bank details. Any change by the driver clears "checked" until the office checks it again (**Mark as checked**).

## v41 — trip alerts ring like a phone call

- **Driver, app open:** an offered trip rings with a telephone ring (ring-ring, pause) and vibrates until they accept, pass, or the 3 minutes run out. "Silence the ring" stops the sound only. A new open-to-all request rings twice.
- **Office, any admin screen:** a new ride request rings and shows a dark banner with **Answer** (opens Ride requests) and **Silence**. It stops by itself when a driver takes the trip. An open SOS plays a siren instead (it takes priority).
- **App closed (push):** trip and office alerts now vibrate in a long ring pattern and stay on screen until tapped. If the driver hasn't answered, the phone is alerted again after 1 and 2 minutes (`ride_offers.reminders`, sent by the 15-second dispatch tick; no repeat WhatsApp/SMS).
- Browsers can't play a custom sound from a closed app, so the phone uses its notification sound. On Android, give it a ringtone: press and hold an Umdriveni alert → settings → Sound.
- **Icons:** every emoji in the app's screens is now a green line icon (`src/components/Icon.tsx`): menu, frequent spots, My location / Pin on map, search results and map pins, payment panels, call/message buttons, driver and office screens. Places saved on phones before this update still show the right icon. Messages that leave the app (WhatsApp, push titles, statements) keep their emoji.
- **SOS button:** no more 3-second countdown. Tapping SOS asks "Are you in danger?" and the rider or driver must **slide right** to call 10111, so a mistaken or pocket tap dials nobody and doesn't alert the office. A half slide springs back. "Cancel, I'm safe" closes it.
- **SOS siren:** stops when you open the SOS page or tap **Silence siren** on the red banner; it rings again only for a new SOS. SOS alerts with no known area now show under every area filter (they were hidden when an area was selected, so they could not be marked dealt with), and new alerts take the area from the person's GPS when there is no trip or home area.
- Phones only play sound after one tap on the page; the ringtone unlocks on the first tap after opening the app.

## v40 — 3-minute offers, driver alerts that actually reach the phone, security hardening

**Trip offers**
- Each driver now gets **3 minutes** to accept or pass (Admin → Settings → Trip assignment, in minutes). Requests expire after 12 minutes, so about 3 drivers are tried before the trip opens to everyone.
- The offer screen shows a m:ss countdown and rings every 3 s for the first 30 s, then every 10 s.

**How drivers hear about a trip (WhatsApp not connected yet)**
1. **App alert (web push)** — works today on **Android Chrome**, even with the app closed. On **iPhone** only after *Share → Add to Home Screen* and opening it from the icon.
   Drivers must now switch alerts on before they can go online; if the phone blocked them, the app shows how to unblock (lock icon → Permissions → Notifications → Allow). There is a **Send me a test alert** button.
2. **SMS backup (BulkSMS)** — sent only when no app alert reached the driver. Create an account at bulksms.com, buy credits, make an API token (Settings → API Tokens), then in Supabase → Edge Functions → Secrets add `BULKSMS_TOKEN_ID` and `BULKSMS_TOKEN_SECRET`. Toggle: Admin → Settings → "Send an SMS…".
3. **WhatsApp** — needs `WHATSAPP_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID` and an approved Utility template `umdriveni_trip_offer` (see v39).
- Admin → Settings lists every driver and whether their phone rings; Admin → Requests shows per offer: phones rung, SMS, WhatsApp.

**Security**
- Riders' and drivers' email addresses are stored **masked** in profiles (th******@gmail.com); the real address stays only in Supabase Auth. Owners can tap **Show** on a rider's page; every look is logged in `admin_audit`.
- Signed-out visitors can call only a handful of harmless database functions; staff-only functions are blocked for riders/drivers.
- Riders no longer see driver ids or exact live positions: the map uses `cars_online()` (positions rounded to ~100 m).
- Car details are visible only to the driver, the office, the area partner and the rider of a trip with that car.
- Sign-up: rate-limited per IP (5 per hour), bot honeypot, passwords 8–72 characters.
- Website: Content-Security-Policy (only Supabase, OpenStreetMap services, PayFast and Google Fonts are allowed), no `X-Powered-By`, stricter Permissions-Policy, HSTS, no framing.
- **To do in Supabase:** Authentication → Settings → turn on *Leaked password protection*.

## v39 — auto-assign trips to the nearest driver (+ WhatsApp)
- **How it works:** a new request is offered to the **nearest free driver** in that town (online, active, not suspended,
  contract signed, car big enough, not on a trip, not holding another offer; fresh GPS first). They get a ringing app alert
  (full-screen offer with a countdown) and a **WhatsApp message**, and must **Accept** in the app or **Pass to another driver**.
  No answer within `offer_seconds` (default 90) → next nearest. After `dispatch_max_tries` (default 5) or when nobody is free,
  the request **opens to all drivers** and the office gets an alert. Going offline passes the offer on.
- **Office:** Ride requests shows "Offered to Kanyiso (1.9 km) · 54 s left · WhatsApp sent", who passed / didn't answer, and
  buttons **Next driver** / **Open to all**, plus Assign as before. Rates & settings → **Trip assignment**: auto / all drivers,
  seconds to accept, drivers to try, WhatsApp on/off and whether WhatsApp is working.
- **WhatsApp** goes through the Meta WhatsApp Cloud API from the `notify` function (v8). Add these Supabase secrets:
  `WHATSAPP_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID`, optionally `WHATSAPP_OFFER_TEMPLATE` (default `umdriveni_trip_offer`) and
  `WHATSAPP_TEMPLATE_LANG` (default `en`). The template is a **Utility** template with 6 variables:
  > Hi {{1}}, you have a new Umdriveni trip: {{2}} to {{3}}, {{4}}, {{5}} from you. Open the Umdriveni driver app now to
  > accept it or pass it to another driver. It moves to the next driver in {{6}} seconds. https://www.umdriveni.app/driver
  Until then offers go out as app alerts only (`ride_offers.whatsapp_status = 'not_set_up'`).

## v44.2 — Delete some of your data
- New public page `/delete-data` (Google Play "partial data deletion" URL): form stores requests in `data_requests` via `submit_data_request` (anon, rate-limited); only owners can read/update.
- Admin → People → Data deletion requests: matches the account, WhatsApp/email to confirm, mark done or declined with a note.
- Links from delete-account, privacy policy (section 8) and sitemap.

## v45 — Operations managers, dispatch console, cash tips, card payments fixed + saved cards
- **Operations manager role (`ops`)**: Admin → People → Operations team creates logins (`admin-users` v5: `create_user` role ops, `set_active`). Ops can read rides, drivers, driver status, cars and offers (RLS `*_ops_read`), and can `assign_ride` / `redispatch_ride`. No money, settings or admin screens: signing in anywhere sends them to `/go`.
- **Dispatch console `/go`** (link only, not shown in the app; noindex): for the super admin and ops on a phone. Requests (offer status, timers, assign / offer to nearest / open to all), On trips, Drivers (online/free/busy, call/WhatsApp). New requests ring until handled, vibrate and notify; push alerts via `notify` v12 (office = admin + ops).
- **Cash tips**: `rides.tip_amount`, `add_tip()` (rider, during the trip or within 24 h of finishing, R0–R500). 100% to the driver, outside the fare and commission; the driver gets a push and sees it on the trip.
- **Card payments**: diagnosis showed riders never started a payment after the driver accepted (the Pay button was easy to miss). Now a pay sheet pops up the moment a driver accepts or arrives, and the rider gets a "pay now" push. `payfast` v7: `save` (PayFast tokenization, `subscription_type=2`; token stored server-side in `saved_cards` by `payfast-itn` v7), `charge_saved` (ad hoc charge, one tap), every step logged in `pay_attempts` (`log_pay()` from the app). Riders remove a saved card from the pay sheet or booking screen.
- PayFast: saving cards needs **Tokenization / Adhoc payments enabled** on the PayFast account and a passphrase. If it isn't enabled, payments still work, just without saving.

## v45.1 — Animated opening screen
- `#boot` splash in `src/app/layout.tsx` (pure HTML/CSS, shows before any JavaScript loads): pin drops in with pulse rings, name fades up, a car drives along a moving road, loading dots. Hides after page load (at least 1.3 s, at most 7 s); respects reduced-motion.
- v45.1.1: network failures ("Failed to send a request to the Edge Function", "Failed to fetch") now show a clear "check your mobile data" message.

## v45.2 — Driver rules + card window fix
- **Driver rules** (Admin → Settings → Driver rules; 0 switches a rule off): minimum **2 trips a day** (checked 23:45, warning push, "3 warnings this week → office will contact you"; quiet days with <5 requests in the area skipped; never auto-suspends); **missed 2 trip requests in a row → offline**; **app closed 30 min → offline** (never during a trip). Every event is in `driver_rule_events`. Drivers see progress, the rules and why they were set offline on their home screen; /go Drivers tab shows trips today, missed requests, times set offline and warnings.
- Driver heartbeat now uses `driver_ping()` (never switches a driver online), so automatic offline sticks. **Old app versions undo it**: upload this version.
- **Card window**: PayFast's script load times out after 8 s; if its window hasn't appeared in ~5 s the rider goes to PayFast's own payment page; the window is forced above the app's sheets and the pay sheet closes when it opens. New log steps: app:engine-ready, app:window-opened, app:window-missing.

## v45.3 — Friendly daily minimum + today's money on /go
- The 2-trips-a-day minimum is now a **friendly request**: drivers who did fewer get a kind thank-you note at 23:45 asking for at least 2 trips a day. No warnings, nothing happens to their account. (Missed-requests and app-closed auto-offline rules unchanged.)
- **/go "Today R" tab (super admin only)**: what Umdriveni made today (same sum as Admin → Finance: commission − partner share − discounts), fares, drivers' earnings, card vs cash, cash tips, and each driver's trips, fares, earnings and Umdriveni's share. Follows the area filter. Operations managers don't see it.

## v45.4 — Card payments on PayFast's own page
- PayFast's in-app (Onsite) window hung on iPhones (log: checkout:onsite, then nothing from the phone), so riders now always pay on **PayFast's own secure page** (`checkout` with `onsite: false`) and come back to `/?pay=success&ride=…`, which confirms the payment and shows the trip. Admins booking as riders also come back to the trip.
- `payfast` v8: "Save my card" is only offered while PayFast accepts tokenization (any `checkout:save-refused` in the last 6 h hides it); on the redirect path the server probes first so PayFast's page never errors.

## v45.5 — Apps update themselves
- `/api/version` (no-store) returns the live `package.json` version; every build carries its own (`NEXT_PUBLIC_APP_VERSION`). `AutoUpdate` (in the root layout) checks on open, whenever the app comes back to the screen, and every 3 minutes; when a newer version is live it refreshes the service worker and reloads (not while typing, at most once per 2 minutes so it can't loop). **Always bump `version` in package.json when you release.**

## v45.6 — Card payments hardened
- `record_card_payment()` (called by `payfast-itn` v8 for every confirmed PayFast payment, locks the trip): normal → paid; same notification again → ignored; **second payment** for a paid trip → `double_payment` issue; paid on PayFast while switching to cash and the trip hadn't started → back to a card trip (driver told not to take cash); trip already **started with cash** → `paid_twice` issue; payment lands after the trip was **cancelled** → into the rider's wallet (same policy as `refund_wallet_on_cancel`). Wrong amount / unknown trip → issue, never marked paid. If recording fails the ITN answers 500 so PayFast retries.
- `payment_issues` (owner only) + push to the owner; **Admin → Card payments** (`/admin/payments`): issues with *Put in rider's wallet* / *I refunded it on PayFast* / *No action needed* (`resolve_payment_issue`), card trips stuck waiting for payment > 20 min, last 30 days of card payments with PayFast numbers, rejected PayFast messages.
- Driver gets a push the moment the rider pays ("Don't take cash"); rider is told when a cancelled paid trip's money goes to their wallet; coming back from PayFast the app keeps checking for up to a minute until the payment is confirmed.

## v45.7 — 20-minute requests + "no drivers available"
- Requests nobody accepts are cancelled after **20 minutes** (was 12): `expire_ride_requests` ("No driver accepted within 20 minutes"), `dispatch_next` keeps offering for the whole 20 minutes, rider/admin/console texts updated.
- `drivers_available(lat, lng)` → `{ online, free }` within 40 km of the pickup (fresh GPS, active, real drivers). Riders see **"No drivers available right now"** (none online) or **"All our drivers are busy right now"** (online but all on trips) on the booking screen before they slide, and while waiting ("Waiting for a driver to come online…"). They can still request.

## v45.8 — Finding-a-driver animation
- `Searching` in RideView while a request waits: radar around the pickup pin (pings + sweep), cars driving in, rotating line (Checking drivers near you → Sending your request → Waiting for a driver to accept), wait timer "1:25 · up to 20 min", and the next progress bar shimmers. Calmer sand-coloured version with no cars when no drivers are online. Respects reduced motion.

## v45.9 — Book for later + driver ratings
- **Book for later**: "When? Now / Later" on the booking screen (today + 6 days, every 15 min from 05:00 to 22:45, at least 30 min ahead; max 3 booked rides, none within 30 min of each other). `request_ride(..., p_scheduled_for)` saves status `scheduled` with `scheduled_for` and the fixed price; no driver or office alerts yet (`rides_notify` now uses the inserted status). `private.release_scheduled()` (cron every minute) turns rides due within 15 min into normal requests (`requested_at = now()`, dispatch starts, office alerted, rider told "Finding your driver for your 07:30 ride"); the open app switches to the trip. Riders see "Booked for later" on the home screen with Cancel (free; wallet money returned by the existing trigger). The dispatch console (/go → Requests) lists booked rides.
- **Driver ratings**: `ride_party` now returns `driver_rating`, `driver_ratings`, `driver_trips` (completed real trips; ratings riders gave). The rider's driver card shows the stars, e.g. ★★★★★ 4.8 (23) · 61 trips, or "New driver" until 3 ratings.

## v49.4 — Stops on a trip
- Live map shows riders: the rider app sends its location (`rider_ping`, kept in `rider_presence`, latest only) once when it finds the rider and every ~20 s while they have a trip. Admin → Live map draws riders seen in the last 10 minutes (`live_riders`, office and own-town partners only): amber = on a trip (name, status, route), purple = in the app with no trip.
- Driver directions (`components/driver/Navigator.tsx`): open by themselves when a trip is accepted (to the pickup) and when it starts (via the stops to the drop-off). OSRM route with steps drawn on the map, the next turn with distance, time/km left and arrival time, all steps, optional voice prompts (en-ZA, at ~300 m and at the turn), re-routes when 50 m off the route or every 30 s; the map follows the car while directions are on. Buttons open the same trip in Google Maps (with stops as waypoints) or Waze (next destination). Closing the banner leaves "Directions to …" + Google Maps / Waze on the trip screen.
- GPS pickup: the pin drops as soon as the phone has a fix within 60 m, then moves quietly as the fix sharpens (up to 15 s, aiming for 12 m, fresh fixes only), unless the rider picked another pickup meanwhile. A note under the pickup shows "Pinned where you are · accurate to X m" (amber "rough" above 40 m) with **Adjust pin**; only a fix worse than 150 m forces the rider to place the pin. Tapping Pickup still opens search to change it. GPS pins are named by the street they're on (plus "near <place>"), and aren't saved to recents.
- Admin → Riders: filter All / Verified (number + selfie) / ID checked / ID waiting for review / Not verified yet, with counts, and a Verified column (same rule as the rider badge).
- Booking: "+ Add a stop" under the destination (up to 2). The route and price go pickup → stop 1 → stop 2 → destination; `request_ride(p_stops jsonb)` counts the km through every stop (never less than the straight line) and adds `settings.stop_fee` per stop (default R0). Card trips pay the full price upfront.
- During a trip (requested, driver coming, arrived or in the car): "+ Add a stop" on the ride screen for **cash** trips only, while there are fewer than 2 stops. The rider sees the extra km and new price and accepts it; `add_ride_stop()` re-prices from the trip's km + the extra leg (the trip's own van / late-hours %), never lower. Card and wallet trips are refused ("paid upfront").
- A stop added after the trip started: cash was already taken at pickup, so the difference goes into `rides.stop_cash_due`; the driver is told to collect it at the drop-off, and completing the trip adds it to `cash_received`.
- Driver: push + in-app alert when a stop is added, stops on the offer, trip screen and map, and "Navigate" goes through the stops. Office: stops on the rides lists and Go console; Stop fee in Rates.

## v49.3 — Drivers add places
- Driver app home: "Add a place to the map" opens a full-screen map with a fixed pin; the driver types the name and type and taps Add this place. Riders cannot add places.
- Saved only through `add_place()` (role driver/admin/partner, not suspended, inside a town area, 3–60 letters, max 5 a day, same name within 300 m reuses the existing place). Places go live straight away (not quick picks) with `added_by` / `added_by_name`. Drivers cannot edit or delete places (RLS: admin only; Delete button is owner-only).
- Admin → Places: "Added by drivers" filter and an "Added by driver" tag with the driver's name and date.

## v49.2 — Back-to-back trips
- A driver who is already driving a trip (rider in the car) can take ONE next trip if its pickup is within `settings.chain_km` (default 3 km, 0 = off) of their drop-off. `rides.queued_after` points at the current trip; `private.chain_from()` decides. Auto-dispatch offers to such drivers too, ranked by "to my drop-off + on to the pickup", so a closer free driver still comes first. The office can line up a next trip at any distance (`assign_ride`, Go console picker).
- The next trip can't be marked arrived or started until the current one ends; when it ends (or is cancelled) `rides_release_queued` clears the link and the next trip becomes the current one.
- Driver: "NEXT TRIP FOR YOU" offer during a trip, and a Next trip card on the trip screen. Rider: "Your driver is finishing a trip nearby and will come straight to you after that."

## v49.1 — Rider Inbox, optional ID verification
- **Inbox:** the office sends messages (title, text, optional picture and button) to all riders, one town or one rider from Admin → Rider inbox (`inbox_messages`, `inbox_reads`, `my_inbox()`, `inbox_read()`, `inbox_stats()`). Riders see an Inbox tile with a red dot (also on the menu button) until read.
- **Verify your identity (optional):** Account → "Verify your identity" or Personal info → Identity verification. Riders choose SA ID or passport and send a photo (private bucket `rider-ids`, office only; `submit_id_doc`). The office accepts or rejects on the rider's page (`review_id_doc`), which also tells the rider in their Inbox. Accepted riders get "ID checked" (account chips, driver's rider line).

## v49.0 — Rider account like Uber, gender, Verified badge
- The rider menu is now an Account screen: name, rating, **Verified** badge (number confirmed by SMS + safety selfie), photo; tiles for Help, Wallet, Safety · SOS, My trips; "Manage your account"; a "Get verified" card while something is missing; then the rest of the menu. `my_rider_summary()`.
- Personal info: big photo, name, **gender** (Woman / Man / Other / Prefer not to say; `profiles_gender_check`), phone with a green tick when verified, email, safety selfie status, password.
- Drivers see "✓ Verified" on the rider's line (`rider_badge.verified`).

## v48.6 — Dark selfies are refused
- The safety selfie measures the light on the face (or the whole picture when the face check isn't available). Too dark (average brightness under 70/255), too bright (over 235) or flat (covered lens) → the photo isn't taken and the rider is told to find light. `lightOf()` in `SafetySelfie.tsx`.

## v48.5 — Safety selfie full size
- Tap/click any safety selfie (admin rider page, driver's offer and trip card) to see it full size; tap outside, ✕ or Esc to close. Bigger thumbnail on the admin rider page.

## v48.4 — Rides list shows pickup time
- Admin → Rides: booked-for-later rides show the pickup day and time under the status, plus cash/card, number of people and who it's for.

## v48.3 — Add places from insights
- Rider insights → "Searched but not chosen": each search has "+ Add to map", which opens Places with the name filled in (`/admin/places?add=…`).
- Places: paste a Google Maps link to drop the pin on the place's exact point.

## v48.2 — Van fares
- Rides for `settings.van_from_pax` (default 5) or more passengers cost `van_fare_pct` % more (admin → Rates & settings → Van fares; 0 = off). `request_ride` applies it before the late-hours rate and stores `rides.van_pct`; the app shows the same price (`fareAt(..., pax)`).

## v48.1 — Late-hours fares, rider insights
- **Late-hours fares** (admin → Rates & settings): `settings.night_fare_pct` / `night_fare_start` / `night_fare_end` (default 21 to 5, 0% = off). `request_ride` raises the fare for the pickup time (`private.night_fare_pct`, booked rides use their booked time) and stores `rides.night_pct`. The app shows the same price (`fareAt` in `lib/util.ts`) without calling it a night fare. Drivers earn their usual share.
- **Rider insights** moved to Riders & marketing. Now about riders: riders in the app by hour and by day × hour, prices checked, places searched and not found, trips priced but not booked, booking rate by price band, returning riders, drinks interest. `app_resume` counts riders coming back to the app after 10+ minutes.

## v48.0 — Waiting fee on account, who's online, usage insights
- **Waiting fee on a card trip with no cash:** the driver ticks "Rider has no cash: add to their account" at Start trip. Table `rider_dues` holds it (status owed → collected / waived). The rider sees it at booking, can only book with cash until it's paid, and pays it in cash at pickup of the next ride (`start_trip` adds it and won't start without it; `rides.dues_collected`). Only when it's collected is the waiting driver credited 75% (`driver_share`) and Umdriveni 25% (`platform_fee`, plus partner share): in `driver_balances` (`wait_credits`, `dues_collected`), `driver_statements`, `balance_of`, `finance_summary`, `finance_months`. The driver statement lists "Waiting fee · trip <date>". The office can waive a fee on the rider's page. `start_trip` now has a 4th argument `p_wait_on_account`.
- **Drivers online now:** drivers see the first names of everyone online (their town, or all towns), and who's on a trip (`drivers_online_list`).
- **Insights (admin → Live operations → Insights):** light event tracking (`app_events`, `track` function, `lib/track.ts`): app opens, place searches and searches with no pick, prices seen, bookings and booking errors, drivers going online, sign-up steps, drinks. `insights(days, region)` gives the booking funnel, what happened after booking, busy hours, unmet demand by hour, a day × hour heatmap, top pickups/destinations, searched-but-not-found places, cancel reasons and the new-rider funnel. Test accounts are left out.

## v47.2 — Sign in with a verified cellphone number
- Riders can type their email OR their verified cellphone number on the sign-in screen, with the same password. Edge function `phone-login` finds the account behind the verified number (the email never reaches the phone), signs in server-side and returns the session; 5 wrong tries per number lock it for 15 minutes. Saved logins work with numbers too (`signInAny` in `lib/session.ts`).
- Settings now: 5 free waiting minutes, night rides after 2 daytime rides.
- Later: sign in with an SMS code (no password), an email code, or Google.

## v47.1 — Rider safety: night rule, safety selfie, waiting fee
- **Night rule** (`settings.night_rule`, `night_start` 23, `night_end` 5, `night_min_day_trips` 3): riders can't book (or schedule) rides in the night window until they have completed 3 daytime rides. `my_night_status()` feeds a once-per-open popup and a night banner on the rider home.
- **Safety selfie** (`settings.face_required`): riders take one live selfie with the front camera (no gallery). MediaPipe Face Landmarker checks one centred face and a blink (`face_live`); if it can't load, a plain camera photo is taken and marked for the office to check by eye. Stored privately in bucket `rider-faces`; only the rider, drivers on/offered their trip and the office can open it. Shown to drivers on requests and on the trip. Admin → rider: view and "Ask for a new selfie" (`reset_face_photo`). It is not the profile picture.
- **Waiting fee** (`wait_free_min` 3, `wait_per_min` (0 = off), `wait_max` 40): after the driver taps "I've arrived", free minutes, then a rate per full minute, capped; charged at Start trip (`rides.wait_fee`), always in cash (added to the cash fare; collected separately on card rides), and part of the fare commission is worked on. Live clocks for driver and rider.

## v47.0 — Phone number verification (SMS code)
- Riders confirm their cellphone number with a 6-digit SMS code (SMSPortal). Everyone who signed up before sees "please confirm your number" on their next open; new sign-ups and anyone who changes number get it too. Drivers (vetted in person), admins and ops are exempt.
- Switched on by `settings.phone_verify` (off until the SMSPortal keys are saved and tested). While on, `request_ride` and `place_order` refuse unverified riders.
- Edge function `phone-otp` (send / verify). Codes are hashed, expire in 10 minutes, 5 wrong tries max, 1 send a minute, 5 a day per person, 6 a day per number, 800 a day in total. A number verified on one account can't be verified on another. QA test accounts use code 123456 and no SMS is sent.
- Secrets: `SMSPORTAL_CLIENT_ID`, `SMSPORTAL_API_SECRET`.

## v46.3 — December drinks pop-up
- Shown once per phone (until 31 Jan 2027) on the rider home screen when The Spot has drinks: "Order drinks" opens the shop, "Maybe later" closes it. Carries the 18+ and drink-responsibly line.

## v46.2.3 — All 22 drinks have photos; Tequila Sunrise and Extreme are R30 (R31.50 to customers). Placeholder drawings removed.

## v46.2.2 — 10 more drink photos (Savanna ×2, Breezer ×2, Bernini Classic, Flying Fish, Corona, Sol, Stella, Ice Tropez)

## v46.2.1 — Real drink photos
- Photos supplied by the owner for Castle Lite, Heineken, Windhoek, Black Label, Castle Milk Stout, Brutal Fruit, Chillers Punch Ice and Extreme (`public/shops/items/*.jpg`); white backgrounds blend into the card.

## v46.2 — The Spot menu + R1.50 markup
- 22 drinks loaded (Beer, Ciders & coolers, Wine). Customer price = The Spot's price + R1.50.
- `shop_items.shop_price` keeps The Spot's own price; `orders.shop_total` is what's owed to them. The WhatsApp message to The Spot shows their prices, and Admin → Drinks shows the markup and the amount owed separately.
- Drink pictures are generic can/bottle drawings in `public/shops/items/` (no brand artwork). Swap any of them for a real photo in Admin → Drinks.

## v46.1.1 — The Spot logo
- The Spot's logo and cover live in `public/shops/` and show on the home card, "Shops near you", the shop card and the shop page.

## v46.1 — Shops like Uber Eats
- The drinks card opens a full shopping screen: "Deliver to", a search bar (drinks and shops), category tabs, "Shops near you" (round logos with minutes), shop cards with cover picture, delivery fee and time, "On special" and a row per category.
- Each shop has its own page: search the shop, Deals and Sort by, sections per category in a 2-column grid with photo, price (red with the old price and "% off" when on special), 18+ tag and a round + button that turns into − 1 +.
- One basket (one shop at a time) with a "View basket" bar; the basket sheet has the delivery fee, 18+ tick and card payment as before.
- Admin → Drinks: item photos, "was price" for specials, shop logo, cover picture, short line and preparation minutes. Pictures go to storage under `shop/`.
- The Spot's WhatsApp is set (076 356 3162), so "Send to the shop" opens their chat directly.

## v46.0 — Drinks from The Spot (card only, delivered by our drivers)
- **Riders:** a "Drinks from The Spot" card on the home screen opens the menu (by category), cart, delivery fee (priced like a ride from The Spot to the rider) and total. Alcohol needs an 18+ tick. Payment is card only on PayFast; the order tracker shows every step and the driver.
- **Office (/go → Drinks):** paid orders ring. "Send to the shop" opens WhatsApp with the order written out (to The Spot's number once it's set), "Ready · get a driver" creates the delivery trip and sends it to drivers (or assign one). Cancel refunds to the wallet or on PayFast.
- **Drivers:** "🍹 Delivery for you" offers; the trip screen lists the items, says it's already paid (take no money), "I'm at The Spot" → "Collected · start delivery" → ID check for alcohol → "Delivered". "Couldn't deliver" (no ID, nobody home…) returns the drinks; the driver still earns the delivery.
- **Admin → Money → Drinks · The Spot:** WhatsApp number, hours, pause switch, commission %, the menu (add / edit / hide) and what's owed to The Spot for the last 31 days.
- Database: `shops`, `shop_items`, `orders`; `rides.kind` ('ride' | 'delivery') and `rides.order_id`; PayFast `ord-` payments.

## v45.10 — "Later" like the big apps
- A **Later** button beside "Where to?" (and a "Plan ahead? Reserve a ride" card on the home screen) opens **"When do you want to be picked up?"**: day chips, 15-minute time buttons, the chosen time in big type, and what booking ahead gives you (price locked, driver found 15 minutes before, free to cancel until a driver accepts). "I need a ride now" switches back.
- With a time set the sheet says **Reserve a trip**, the Later button shows the time, the booking screen shows "Pickup Tomorrow 07:30 · Change", and the slider reads "Slide to reserve · R53". Replaces the Now/Later switch from v45.9.
