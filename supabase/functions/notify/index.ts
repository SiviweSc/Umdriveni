// Umdriveni "notify" function: called by the database when a ride is requested or changes status.
// Sends a phone notification (web push) to the right people.
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "npm:@supabase/supabase-js@2";
import webpush from "npm:web-push@3.6.7";

const sb = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
const money = (n: number) => "R" + Math.round(Number(n || 0));
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { "Content-Type": "application/json" } });

Deno.serve(async (req) => {
  if (req.method !== "POST") return json({ error: "POST only" }, 405);
  let body: { ride_id?: string; event?: string; secret?: string; referral_id?: string; messages?: { user_id: string; title: string; body: string; tag?: string; url?: string }[] };
  try { body = await req.json(); } catch { return json({ error: "bad json" }, 400); }

  // only the database knows the secret
  const { data: cfg } = await sb.rpc("push_config", { p_secret: body.secret ?? "" });
  const keys = cfg?.[0];
  if (!keys?.vapid_private) return json({ error: "forbidden" }, 403);
  webpush.setVapidDetails(keys.vapid_subject, keys.vapid_public, keys.vapid_private);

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
    const pct = Number(s?.referral_pct ?? 10);
    const n = count ?? 1;
    const payload = { title: `🎉 ${first} joined Umdriveni with your code`, body: `You've got ${pct}% off your next trip${n > 1 ? ` — ${n} discounted trips waiting` : ""}. It's applied when you book.`, tag: `ref-${body.referral_id}`, url: "./?invite=1" };
    const { data: subs } = await sb.from("push_subscriptions").select("id,endpoint,p256dh,auth").eq("user_id", ref.referrer_id);
    let sent = 0;
    await Promise.all((subs ?? []).map(async (x) => {
      try { await webpush.sendNotification({ endpoint: x.endpoint, keys: { p256dh: x.p256dh, auth: x.auth } }, JSON.stringify(payload), { TTL: 3600 }); sent++; }
      catch (e) { const code = (e as { statusCode?: number }).statusCode; if (code === 404 || code === 410) await sb.from("push_subscriptions").delete().eq("id", x.id); }
    }));
    return json({ sent });
  }

  // nightly driver statements / weekly recap (built by the database: private.statement_messages)
  if (body.event === "push_batch") {
    const msgs = (body.messages ?? []).slice(0, 2000);
    const ids = [...new Set(msgs.map((m) => m.user_id))];
    if (!ids.length) return json({ sent: 0 });
    const { data: subs } = await sb.from("push_subscriptions").select("id,user_id,endpoint,p256dh,auth").in("user_id", ids);
    let sent = 0;
    await Promise.all(msgs.flatMap((m) => (subs ?? []).filter((x) => x.user_id === m.user_id).map(async (x) => {
      try {
        await webpush.sendNotification({ endpoint: x.endpoint, keys: { p256dh: x.p256dh, auth: x.auth } },
          JSON.stringify({ title: m.title, body: m.body, tag: m.tag ?? "statement", url: m.url ?? "./" }), { TTL: 43200 });
        sent++;
      } catch (e) { const code = (e as { statusCode?: number }).statusCode; if (code === 404 || code === 410) await sb.from("push_subscriptions").delete().eq("id", x.id); }
    })));
    return json({ sent });
  }

  const { data: ride } = await sb.from("rides").select("*").eq("id", body.ride_id).single();
  if (!ride) return json({ error: "ride not found" }, 404);

  let userIds: string[] = [];
  let msg = { title: "Umdriveni", body: "", tag: `ride-${ride.id}`, url: "./" };
  const route = `${ride.pickup_address || "Pickup"} → ${ride.dropoff_address || "Drop-off"}`;

  if (body.event === "requested") {
    // online, active drivers whose car is big enough
    const { data: online } = await sb.from("driver_status").select("driver_id").eq("online", true);
    const ids = (online ?? []).map((d) => d.driver_id);
    if (ids.length) {
      const [{ data: cars }, { data: active }] = await Promise.all([
        sb.from("vehicles").select("driver_id,seats").in("driver_id", ids).eq("is_active", true).gte("seats", ride.passengers),
        // test rides only reach test drivers, real rides only real drivers
        sb.from("profiles").select("id").in("id", ids).eq("is_active", true).eq("role", "driver").eq("is_test", !!ride.is_test),
      ]);
      const ok = new Set((active ?? []).map((p) => p.id));
      userIds = (cars ?? []).map((c) => c.driver_id).filter((id) => ok.has(id));
    }
    msg = { ...msg, title: `New ride request · ${money(ride.est_fare)}`, body: `${route} · ${ride.passengers} passenger${ride.passengers > 1 ? "s" : ""}`, tag: "new-ride" };
  } else if (["accepted", "arrived", "completed"].includes(body.event!)) {
    userIds = [ride.rider_id];
    let car = "";
    if (ride.driver_id) {
      const [{ data: d }, { data: v }] = await Promise.all([
        sb.from("profiles").select("full_name").eq("id", ride.driver_id).single(),
        ride.vehicle_id ? sb.from("vehicles").select("make,model,color,plate").eq("id", ride.vehicle_id).single() : Promise.resolve({ data: null }),
      ]);
      car = [d?.full_name, v ? `${v.color} ${v.make} ${v.model}`.trim() : "", v?.plate].filter(Boolean).join(" · ");
    }
    if (body.event === "accepted") msg = { ...msg, title: "Your ride is ready — driver on the way", body: car || route };
    if (body.event === "arrived") msg = { ...msg, title: "Your driver has arrived", body: car ? `Look for ${car}` : "Your driver is outside" };
    if (body.event === "completed") msg = { ...msg, title: "Trip complete", body: "Thanks for riding with Umdriveni. Tap to rate your driver." };
  } else if (body.event === "cancelled") {
    if (ride.cancelled_by === "rider" && ride.driver_id) userIds = [ride.driver_id];
    else if (ride.cancelled_by !== "rider") userIds = [ride.rider_id];
    const why = ride.cancel_reason ? ` Reason: ${ride.cancel_reason}` : "";
    msg = { ...msg, title: "Ride cancelled",
      body: ride.cancelled_by === "rider" ? `The rider cancelled: ${route}.${why}`
        : ride.cancelled_by === "system" ? "No driver was available in time. Please try again."
        : `Your driver cancelled the ride.${why} Please request again.` };
  }

  // admin alerts: every new request, and requests that expired with no driver
  let adminMsg: typeof msg | null = null;
  if (ride.is_test) { /* QA test trips don't alert the office */ }
  else if (body.event === "requested") {
    const { data: rp } = await sb.from("profiles").select("full_name,phone").eq("id", ride.rider_id).single();
    adminMsg = { title: `🚕 New ride request · ${money(ride.est_fare)}`,
      body: `${route} · ${ride.passengers} pax · ${ride.for_name || rp?.full_name || "Rider"} ${ride.for_phone || rp?.phone || ""}. Tap to send it to a driver.`,
      tag: `admin-${ride.id}`, url: "./?alerts=1" };
  } else if (body.event === "cancelled" && ride.cancelled_by === "system") {
    adminMsg = { title: "⚠️ Ride request expired", body: `No driver accepted: ${route}. Consider contacting the rider.`, tag: `admin-${ride.id}`, url: "./?alerts=1" };
  }
  let adminIds: string[] = [];
  if (adminMsg) {
    const { data: admins } = await sb.from("profiles").select("id").eq("role", "admin").eq("is_active", true);
    adminIds = (admins ?? []).map((a) => a.id);
  }

  const sendTo = async (ids: string[], payload: typeof msg) => {
    if (!ids.length) return 0;
    const { data: subs } = await sb.from("push_subscriptions").select("id,endpoint,p256dh,auth").in("user_id", ids);
    let n = 0;
    await Promise.all((subs ?? []).map(async (s) => {
      try {
        await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, JSON.stringify(payload), { TTL: 600, urgency: "high" });
        n++;
      } catch (e) {
        const code = (e as { statusCode?: number }).statusCode;
        if (code === 404 || code === 410) await sb.from("push_subscriptions").delete().eq("id", s.id); // phone unsubscribed
        else console.error("push failed", code, (e as Error).message);
      }
    }));
    return n;
  };
  const sent = await sendTo(userIds, msg);
  const admin_sent = adminMsg ? await sendTo(adminIds, adminMsg) : 0;
  return json({ sent, admin_sent });
});
