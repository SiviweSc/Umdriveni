// v12: operations managers get office alerts (their links forward to /go); card riders get "pay now" when a driver accepts or arrives.
// Umdriveni "notify" function: called by the database when a ride is requested, offered to a driver, opened to all,
// or changes status. Sends phone notifications (web push) and, for trip offers, a WhatsApp message to the driver,
// plus an SMS when no app alert reached the driver's phone.
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";
import webpush from "npm:web-push@3.6.7";

const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
const money = (n: number) => "R" + Math.round(Number(n || 0));
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { "Content-Type": "application/json" } });

// ---------- WhatsApp (Meta WhatsApp Cloud API). Set these secrets in Supabase → Edge Functions → Secrets:
//   WHATSAPP_TOKEN            permanent access token (system user) with whatsapp_business_messaging
//   WHATSAPP_PHONE_NUMBER_ID  the sending number's Phone number ID (not the phone number itself)
//   WHATSAPP_OFFER_TEMPLATE   approved Utility template name (default: umdriveni_trip_offer)
//   WHATSAPP_TEMPLATE_LANG    its language code (default: en)
// The template body must have 6 variables: {{1}} driver first name, {{2}} pickup, {{3}} drop-off, {{4}} fare,
// {{5}} distance to the pickup, {{6}} seconds to answer. Without the secrets the offer still goes out as an app alert.
const za = (p?: string | null) => {
  const d = String(p || "").replace(/\D/g, "");
  if (/^0\d{9}$/.test(d)) return "27" + d.slice(1);
  if (/^27\d{9}$/.test(d)) return d;
  return null;
};
async function sendWhatsAppOffer(to: string, vars: string[]): Promise<{ status: string; error?: string }> {
  const token = Deno.env.get("WHATSAPP_TOKEN"), phoneId = Deno.env.get("WHATSAPP_PHONE_NUMBER_ID");
  if (!token || !phoneId) return { status: "not_set_up" };
  const res = await fetch(`https://graph.facebook.com/v21.0/${phoneId}/messages`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      messaging_product: "whatsapp", to, type: "template",
      template: {
        name: Deno.env.get("WHATSAPP_OFFER_TEMPLATE") || "umdriveni_trip_offer",
        language: { code: Deno.env.get("WHATSAPP_TEMPLATE_LANG") || "en" },
        components: [{ type: "body", parameters: vars.map((text) => ({ type: "text", text: text.replace(/[\n\t]+/g, " ").replace(/ {4,}/g, " ").slice(0, 200) })) }],
      },
    }),
  }).catch((e) => ({ ok: false, json: async () => ({ error: { message: String(e) } }) } as unknown as Response));
  if (res.ok) return { status: "sent" };
  const j = await res.json().catch(() => ({}));
  return { status: "failed", error: String(j?.error?.message ?? res.status).slice(0, 300) };
}

// ---------- SMS backup (BulkSMS, bulksms.com). Secrets: BULKSMS_TOKEN_ID and BULKSMS_TOKEN_SECRET (an API token from
// bulksms.com → Settings → API Tokens). Used for a trip offer when the driver's phone has no app alerts switched on.
async function sendSms(to: string, text: string): Promise<{ status: string; error?: string }> {
  const id = Deno.env.get("BULKSMS_TOKEN_ID"), secret = Deno.env.get("BULKSMS_TOKEN_SECRET");
  if (!id || !secret) return { status: "not_set_up" };
  const res = await fetch("https://api.bulksms.com/v1/messages", {
    method: "POST",
    headers: { Authorization: "Basic " + btoa(`${id}:${secret}`), "Content-Type": "application/json" },
    body: JSON.stringify({ to: "+" + to, body: text.slice(0, 300) }),
  }).catch((e) => ({ ok: false, text: async () => String(e) } as unknown as Response));
  if (res.ok) return { status: "sent" };
  return { status: "failed", error: (await res.text().catch(() => "")).slice(0, 300) || String(res.status) };
}
const short = (s: string, n: number) => (s.length > n ? s.slice(0, n - 3) + "..." : s);
const inTime = (secs: number) => (secs >= 90 ? `${Math.round(secs / 60)} minutes` : `${secs} seconds`);

Deno.serve(async (req) => {
  if (req.method !== "POST") return json({ error: "POST only" }, 405);
  let body: { ride_id?: string; event?: string; secret?: string; referral_id?: string; offer_id?: string; whatsapp?: boolean; tries?: number; by_office?: boolean;
    messages?: { user_id: string; title: string; body: string; tag?: string; url?: string }[] };
  try { body = await req.json(); } catch { return json({ error: "bad json" }, 400); }

  // only the database knows the secret
  const { data: cfg } = await sb.rpc("push_config", { p_secret: body.secret ?? "" });
  const keys = cfg?.[0];
  if (!keys?.vapid_private) return json({ error: "forbidden" }, 403);
  webpush.setVapidDetails(keys.vapid_subject, keys.vapid_public, keys.vapid_private);

  const sendTo = async (ids: string[], payload: Record<string, unknown>, ttl = 600) => {
    if (!ids.length) return 0;
    const { data: subs } = await sb.from("push_subscriptions").select("id,endpoint,p256dh,auth").in("user_id", ids);
    let n = 0;
    await Promise.all((subs ?? []).map(async (s) => {
      try {
        await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, JSON.stringify(payload), { TTL: ttl, urgency: "high" });
        n++;
      } catch (e) {
        const code = (e as { statusCode?: number }).statusCode;
        if (code === 404 || code === 410) await sb.from("push_subscriptions").delete().eq("id", s.id); // phone unsubscribed
        else console.error("push failed", code, (e as Error).message);
      }
    }));
    return n;
  };
  // the office: the super admin and operations managers both get ride-request alerts
  const admins = async () => ((await sb.from("profiles").select("id").in("role", ["admin", "ops"]).eq("is_active", true)).data ?? []).map((a) => a.id);

  // a friend signed up with someone's invite code: tell the person who invited them
  if (body.event === "referral") {
    const { data: ref } = await sb.from("referrals").select("referrer_id,friend_id,status").eq("id", body.referral_id).maybeSingle();
    if (!ref || ref.status === "void") return json({ sent: 0 });
    const [{ data: f }, { data: s }, { count }] = await Promise.all([
      sb.from("profiles").select("full_name").eq("id", ref.friend_id).single(),
      sb.from("settings").select("referral_pct").eq("id", 1).single(),
      sb.from("referrals").select("id", { count: "exact", head: true }).eq("referrer_id", ref.referrer_id).eq("status", "available"),
    ]);
    const first = String(f?.full_name || "Your friend").trim().split(/\s+/)[0];
    const pct = Number(s?.referral_pct ?? 10), n = count ?? 1;
    const sent = await sendTo([ref.referrer_id], { title: `🎉 ${first} joined Umdriveni with your code`, body: `You've got ${pct}% off your next trip${n > 1 ? ` — ${n} discounted trips waiting` : ""}. It's applied when you book.`, tag: `ref-${body.referral_id}`, url: "/ride?invite=1" }, 3600);
    return json({ sent });
  }

  // statements, case reminders, chat, SOS… (messages built by the database)
  if (body.event === "push_batch") {
    const msgs = (body.messages ?? []).slice(0, 2000);
    const ids = [...new Set(msgs.map((m) => m.user_id))];
    if (!ids.length) return json({ sent: 0 });
    const { data: subs } = await sb.from("push_subscriptions").select("id,user_id,endpoint,p256dh,auth").in("user_id", ids);
    let sent = 0;
    await Promise.all(msgs.flatMap((m) => (subs ?? []).filter((x) => x.user_id === m.user_id).map(async (x) => {
      try {
        await webpush.sendNotification({ endpoint: x.endpoint, keys: { p256dh: x.p256dh, auth: x.auth } },
          JSON.stringify({ title: m.title, body: m.body, tag: m.tag ?? "statement", url: m.url ?? "/" }), { TTL: 43200, urgency: "high" });
        sent++;
      } catch (e) { const code = (e as { statusCode?: number }).statusCode; if (code === 404 || code === 410) await sb.from("push_subscriptions").delete().eq("id", x.id); }
    })));
    return json({ sent });
  }

  const { data: ride } = await sb.from("rides").select("*").eq("id", body.ride_id).single();
  if (!ride) return json({ error: "ride not found" }, 404);
  const route = `${ride.pickup_address || "Pickup"} → ${ride.dropoff_address || "Drop-off"}`;
  const auto = body.event === "requested" ? (await sb.from("settings").select("dispatch_mode").eq("id", 1).single()).data?.dispatch_mode !== "manual" : false;
  // auto mode, and no driver was free at all: the "open" event already told everyone
  if (body.event === "requested" && auto && ride.dispatch_status === "open") return json({ skipped: "opened straight away" });
  const pax = `${ride.passengers} passenger${ride.passengers > 1 ? "s" : ""}`;

  // ---------- the driver hasn't answered yet: ring the phone again (app alert only, no repeat WhatsApp/SMS)
  if (body.event === "offer_remind") {
    const { data: offer } = await sb.from("ride_offers").select("*").eq("id", body.offer_id).single();
    if (!offer || offer.status !== "pending") return json({ skipped: "offer no longer pending" });
    const secs = Math.max(10, Math.round((new Date(offer.expires_at).getTime() - Date.now()) / 1000));
    const sent = await sendTo([offer.driver_id], {
      title: `⏰ Still waiting for you · ${money(ride.est_fare)}`,
      body: `${route}. ${inTime(secs)} left to accept or pass, then it goes to the next driver.`,
      tag: "new-ride", url: `/driver?offer=${ride.id}`,
    }, Math.min(secs, 600));
    return json({ sent });
  }

  // ---------- a trip offered to one driver (auto-dispatch): app alert + WhatsApp (+ SMS if no app alert got through)
  if (body.event === "offer") {
    const { data: offer } = await sb.from("ride_offers").select("*").eq("id", body.offer_id).single();
    if (!offer || offer.status !== "pending") return json({ skipped: "offer no longer pending" });
    const secs = Math.max(10, Math.round((new Date(offer.expires_at).getTime() - Date.now()) / 1000));
    const km = offer.distance_km != null ? `${Number(offer.distance_km).toFixed(1)} km` : "near";
    const sent = await sendTo([offer.driver_id], {
      title: `🚕 Trip for you · ${money(ride.est_fare)} · ${km} away`,
      body: `${route} · ${pax}. Accept within ${inTime(secs)} or pass it to another driver.`,
      tag: "new-ride", url: `/driver?offer=${ride.id}`,
    }, Math.min(secs, 600));
    let wa: { status: string; error?: string } = { status: "off" };
    if (body.whatsapp !== false) {
      const { data: d } = await sb.from("profiles").select("full_name,phone").eq("id", offer.driver_id).single();
      const to = za(d?.phone);
      wa = !to ? { status: "no_phone" } : await sendWhatsAppOffer(to, [
        String(d?.full_name || "driver").trim().split(/\s+/)[0], ride.pickup_address || "Pickup", ride.dropoff_address || "Drop-off",
        money(ride.est_fare), km, String(secs),
      ]);
    }
    // no app alert reached the driver: SMS as a backup
    let sms: { status: string; error?: string } = { status: sent ? "not_needed" : "off" };
    if (!sent) {
      const { data: st } = await sb.from("settings").select("sms_offers").eq("id", 1).single();
      if (st?.sms_offers !== false) {
        const { data: d } = await sb.from("profiles").select("phone").eq("id", offer.driver_id).single();
        const to = za(d?.phone);
        sms = !to ? { status: "no_phone" } : await sendSms(to,
          `Umdriveni: trip for you ${money(ride.est_fare)}, ${short(ride.pickup_address || "pickup", 40)} to ${short(ride.dropoff_address || "drop-off", 40)}, ${km} away. Open the app within ${inTime(secs)} to accept or pass: umdriveni.app/driver`);
      }
    }
    await sb.from("ride_offers").update({ whatsapp_status: wa.status, whatsapp_error: wa.error ?? null, push_sent: sent, sms_status: sms.status, sms_error: sms.error ?? null }).eq("id", offer.id);
    return json({ sent, whatsapp: wa.status, sms: sms.status });
  }

  // ---------- nobody nearby took it: open to every suitable driver, and tell the office
  if (body.event === "open" || (body.event === "requested" && !auto)) {
    let ids: string[] = [];
    const { data: online } = await sb.from("driver_status").select("driver_id").eq("online", true);
    const onl = (online ?? []).map((d) => d.driver_id);
    if (onl.length) {
      const [{ data: cars }, { data: active }, { data: busy }] = await Promise.all([
        sb.from("vehicles").select("driver_id,seats").in("driver_id", onl).eq("is_active", true).gte("seats", ride.passengers),
        // test rides only reach test drivers, real rides only real drivers; same area only
        sb.from("profiles").select("id,region,gender").in("id", onl).eq("is_active", true).eq("role", "driver").eq("is_test", !!ride.is_test),
        sb.from("rides").select("driver_id").in("driver_id", onl).in("status", ["accepted", "arrived", "in_progress"]),
      ]);
      // Women's comfort: only female drivers
      const ok = new Set((active ?? []).filter((p) => (!ride.region || p.region === ride.region) && (!ride.women_only || p.gender === "female")).map((p) => p.id));
      const b = new Set((busy ?? []).map((x) => x.driver_id));
      ids = (cars ?? []).map((c) => c.driver_id).filter((id) => ok.has(id) && !b.has(id));
    }
    const sent = await sendTo(ids, { title: `New ride request · ${money(ride.est_fare)}`, body: `${route} · ${pax}.${ride.women_only ? " Women's comfort (female driver)." : ""} First to accept gets it.`, tag: "new-ride", url: "/driver" });
    let admin_sent = 0;
    if (!ride.is_test) {
      const { data: rp } = await sb.from("profiles").select("full_name,phone").eq("id", ride.rider_id).single();
      const who = `${ride.for_name || rp?.full_name || "Rider"} ${ride.for_phone || rp?.phone || ""}`.trim();
      admin_sent = await sendTo(await admins(), body.event === "open"
        ? { title: body.by_office ? "Request opened to all drivers" : `⚠️ No nearby driver took a trip · ${money(ride.est_fare)}`,
            body: `${route} · ${who}. ${body.by_office ? "" : `Tried ${body.tries ?? 0} driver${body.tries === 1 ? "" : "s"}. `}Now open to all ${ids.length} online driver${ids.length === 1 ? "" : "s"}. Tap to assign one.`,
            tag: `admin-${ride.id}`, url: "/admin/requests" }
        : { title: `🚕 New ride request · ${money(ride.est_fare)}`, body: `${route} · ${pax} · ${who}. Tap to send it to a driver.`, tag: `admin-${ride.id}`, url: "/admin/requests" });
    }
    return json({ sent, admin_sent });
  }

  // ---------- auto-dispatched request: the office just gets a heads-up (the driver offer goes separately)
  if (body.event === "requested") {
    if (ride.is_test) return json({ sent: 0 });
    const { data: rp } = await sb.from("profiles").select("full_name,phone").eq("id", ride.rider_id).single();
    const admin_sent = await sendTo(await admins(), { title: `🚕 New ride request · ${money(ride.est_fare)}`,
      body: `${route} · ${pax} · ${ride.for_name || rp?.full_name || "Rider"}. Offering it to the nearest driver now.`, tag: `admin-${ride.id}`, url: "/admin/requests" });
    return json({ admin_sent });
  }

  // ---------- status changes: tell the rider (or the driver when the rider cancels)
  let userIds: string[] = [];
  let msg = { title: "Umdriveni", body: "", tag: `ride-${ride.id}`, url: "/ride" };
  if (["accepted", "arrived", "completed"].includes(body.event!)) {
    userIds = [ride.rider_id];
    let car = "";
    if (ride.driver_id) {
      const [{ data: d }, { data: v }] = await Promise.all([
        sb.from("profiles").select("full_name").eq("id", ride.driver_id).single(),
        ride.vehicle_id ? sb.from("vehicles").select("make,model,color,plate").eq("id", ride.vehicle_id).single() : Promise.resolve({ data: null }),
      ]);
      car = [d?.full_name, v ? `${v.color} ${v.make} ${v.model}`.trim() : "", v?.plate].filter(Boolean).join(" · ");
    }
    const cardDue = ride.payment_method === "card" && ride.pay_status !== "paid"
      ? Math.round((Number(ride.est_fare) - Number(ride.discount_amount || 0) - Number(ride.wallet_applied || 0)) * 100) / 100 : 0;
    if (body.event === "accepted") msg = cardDue >= 5
      ? { ...msg, title: `Driver on the way — pay ${money(cardDue)} now`, body: `Tap to pay by card so your driver can start the trip. ${car}`.trim() }
      : { ...msg, title: "Your ride is ready — driver on the way", body: car || route };
    if (body.event === "arrived") msg = cardDue >= 5
      ? { ...msg, title: `Your driver is outside — pay ${money(cardDue)}`, body: "Tap to pay by card. Your driver can't start until it's paid, or switch to cash." }
      : { ...msg, title: "Your driver has arrived", body: car ? `Look for ${car}` : "Your driver is outside" };
    if (body.event === "completed") msg = { ...msg, title: "Trip complete", body: "Thanks for riding with Umdriveni. Tap to rate your driver." };
  } else if (body.event === "cancelled") {
    if (ride.cancelled_by === "rider" && ride.driver_id) { userIds = [ride.driver_id]; msg.url = "/driver"; }
    else if (ride.cancelled_by !== "rider") userIds = [ride.rider_id];
    // a driver who only had the offer also hears that it's gone
    if (ride.cancelled_by === "rider" && !ride.driver_id) {
      const { data: o } = await sb.from("ride_offers").select("driver_id").eq("ride_id", ride.id).eq("status", "cancelled").order("offered_at", { ascending: false }).limit(1);
      if (o?.[0] && Date.now() - new Date(ride.cancelled_at).getTime() < 120000) { userIds = [o[0].driver_id]; msg.url = "/driver"; }
    }
    const why = ride.cancel_reason ? ` Reason: ${ride.cancel_reason}` : "";
    msg = { ...msg, title: "Ride cancelled",
      body: ride.cancelled_by === "rider" ? `The rider cancelled: ${route}.${why}`
        : ride.cancelled_by === "system" ? "No driver was available in time. Please try again."
        : `Your driver cancelled the ride.${why} Please request again.` };
  }
  const sent = await sendTo(userIds, msg);
  let admin_sent = 0;
  if (!ride.is_test && body.event === "cancelled" && ride.cancelled_by === "system") {
    admin_sent = await sendTo(await admins(), { title: "⚠️ Ride request expired", body: `No driver accepted: ${route}. Consider contacting the rider.`, tag: `admin-${ride.id}`, url: "/admin/requests" });
  }
  return json({ sent, admin_sent });
});
