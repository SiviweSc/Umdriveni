'use client';
import Link from 'next/link';
import { useState, type FormEvent } from 'react';
import { useAdmin } from '@/lib/admin-context';
import { errorText, supabase } from '@/lib/supabase';
import { must, useData } from '@/lib/use-data';
import { money2, when } from '@/lib/money';
import { waLink } from '@/lib/util';
import type { PromoCode, PromoCodeStats, Referral } from '@/lib/database.types';
import { useToast } from '@/components/Toast';
import { ErrorNote, Loading, Stat } from '@/components/ui';

const APP = 'https://www.umdriveni.app';
const promoLink = (code: string) => `${APP}/?promo=${code}`;
const cleanCode = (s: string) => s.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 20);
const influencerText = (p: PromoCode) =>
  `Hi ${p.influencer.split(' ')[0]}! Your Umdriveni promo code is ${p.code}: your followers get ${p.percent}% off their trip${p.uses_per_rider > 1 ? ` (up to ${p.uses_per_rider} trips each)` : ''}.\n\n` +
  `Share this:\n"Ride with Umdriveni in Sterkspruit and Aliwal North and get ${p.percent}% off with my code ${p.code} 🚗 ${promoLink(p.code)}"\n\n` +
  `The code is applied automatically when they open the link, or they can type ${p.code} under "Have a promo code?" when booking.`;

/** Invite-a-friend settings and results, and promo codes for influencers. Every discount comes out of the owner's share. */
export default function PromoCodesPage() {
  const a = useAdmin();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const [code, setCode] = useState('');

  const { data, error, loading, reload } = useData(async () => {
    const sb = supabase();
    const [codes, stats, refs] = await Promise.all([
      sb.from('promo_codes').select('*').order('created_at', { ascending: false }).returns<PromoCode[]>(),
      sb.rpc('promo_code_stats'),
      sb.from('referrals').select('*').order('created_at', { ascending: false }).limit(5000).returns<Referral[]>(),
    ]);
    const r = must(refs);
    const top = new Map<string, { joined: number; used: number }>();
    for (const x of r) { const t = top.get(x.referrer_id) ?? { joined: 0, used: 0 }; if (x.status !== 'void') t.joined++; if (x.status === 'used') t.used++; top.set(x.referrer_id, t); }
    const ids = [...top.keys()];
    const { data: people } = ids.length ? await sb.from('profiles').select('id,full_name').in('id', ids) : { data: [] };
    const { data: refRides } = await sb.from('rides').select('discount_amount').eq('discount_kind', 'referral').eq('status', 'completed').eq('is_test', false).returns<{ discount_amount: number }[]>();
    return {
      codes: must(codes), stats: new Map(((must(stats) ?? []) as PromoCodeStats[]).map((s) => [s.code, s] as const)), refs: r,
      top: [...top].filter(([, t]) => t.joined > 0).sort((x, y) => y[1].joined - x[1].joined).slice(0, 15),
      names: new Map((people ?? []).map((x: { id: string; full_name: string }) => [x.id, x.full_name])),
      refDiscount: (refRides ?? []).reduce((s, x) => s + (Number(x.discount_amount) || 0), 0),
    };
  }, []);

  if (!a.isOwner) return <p className="muted">Only the Umdriveni office manages promo codes.</p>;

  async function saveReferralPct(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const pct = Number(new FormData(e.currentTarget).get('pct'));
    if (!(pct >= 0 && pct <= 50)) return toast('Use a number from 0 to 50', true);
    const { error: er } = await supabase().from('settings').update({ referral_pct: pct }).eq('id', 1);
    if (er) return toast(errorText(er), true);
    toast(pct ? `Invite reward is now ${pct}% off` : 'Invite rewards switched off'); a.refresh();
  }
  async function create(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = Object.fromEntries(new FormData(e.currentTarget)) as Record<string, string>;
    const c = cleanCode(f.code ?? '');
    if (c.length < 3) return toast('The code needs at least 3 letters or numbers', true);
    setBusy(true);
    const { error: er } = await supabase().from('promo_codes').insert({
      code: c, influencer: f.influencer!.trim(), contact: f.contact?.trim() || null, percent: Number(f.percent), uses_per_rider: Number(f.uses_per_rider) || 1,
      max_uses: f.max_uses ? Number(f.max_uses) : null, ends_at: f.ends_at ? new Date(f.ends_at + 'T23:59:59').toISOString() : null, notes: f.notes?.trim() || null, created_by: a.profile?.id,
    });
    setBusy(false);
    if (er) return toast(er.code === '23505' ? 'That code already exists. Pick another.' : errorText(er), true);
    toast(`Promo code ${c} created`); setCode(''); (e.target as HTMLFormElement).reset(); reload();
  }
  async function toggle(p: PromoCode) {
    const { error: er } = await supabase().from('promo_codes').update({ active: !p.active }).eq('code', p.code);
    if (er) return toast(errorText(er), true);
    toast(p.active ? `${p.code} paused` : `${p.code} is live again`); reload();
  }
  const copy = (t: string, what: string) => navigator.clipboard.writeText(t).then(() => toast(`${what} copied`), () => toast('Could not copy', true));

  const pct = a.settings?.referral_pct ?? 10;
  const refAvail = data?.refs.filter((r) => r.status === 'available').length ?? 0;
  const refUsed = data?.refs.filter((r) => r.status === 'used').length ?? 0;
  const refVoid = data?.refs.filter((r) => r.status === 'void').length ?? 0;

  return (
    <>
      <h2>Invites &amp; promo codes</h2>
      <p className="muted small" style={{ margin: '-10px 0 14px' }}>Every discount here comes out of <b>your</b> share. Drivers always earn on the full fare, and the Aliwal partner&apos;s share is not touched. One discount per trip.</p>
      <ErrorNote text={error} />
      {loading && !data ? <Loading /> : data && (
        <>
          <div className="panel"><h3>Invite a friend</h3>
            <p className="small muted" style={{ margin: '-6px 0 12px' }}>Every account has its own invite code (in the rider menu: &quot;Invite friends&quot;). Each friend who signs up with it gives the inviter one trip at this discount. A friend whose cellphone number already had an account doesn&apos;t count.</p>
            <form className="row wrap" style={{ gap: 10, alignItems: 'end' }} onSubmit={saveReferralPct}>
              <div><label htmlFor="rp">Discount per friend</label><div className="row" style={{ gap: 6 }}><input id="rp" className="input" style={{ width: 90 }} name="pct" type="number" min={0} max={50} step={1} defaultValue={pct} /><b>% off one trip</b></div></div>
              <button className="btn sm">Save</button>
            </form>
            <div className="cards" style={{ marginTop: 14 }}>
              <Stat label="Friends who joined" value={data.refs.length - refVoid} />
              <Stat label="Discounted trips waiting" value={refAvail} />
              <Stat label="Used on trips" value={refUsed} />
              <Stat label="Cost to you so far" value={money2(data.refDiscount)} />
              <Stat label="Not counted (same number)" value={refVoid} />
            </div>
            {data.top.length > 0 && <div className="tablewrap"><table><thead><tr><th>Top inviters</th><th>Friends joined</th><th>Rewards used</th></tr></thead><tbody>
              {data.top.map(([id, t]) => <tr key={id}><td><Link className="link" href={`/admin/riders/${id}`}>{data.names.get(id) ?? 'Rider'}</Link></td><td>{t.joined}</td><td>{t.used}</td></tr>)}
            </tbody></table></div>}
          </div>

          <div className="panel"><h3>Create a promo code for an influencer</h3>
            <form className="grid2" onSubmit={create}>
              <div><label htmlFor="pc">Code</label><input id="pc" className="input" name="code" required value={code} onChange={(e) => setCode(cleanCode(e.target.value))} placeholder="e.g. THANDO" style={{ textTransform: 'uppercase', letterSpacing: '.08em' }} /></div>
              <div><label htmlFor="pi">Influencer&apos;s name</label><input id="pi" className="input" name="influencer" required placeholder="Thando Mkontwana" /></div>
              <div><label htmlFor="pp">Discount</label><div className="row" style={{ gap: 6 }}><input id="pp" className="input" name="percent" type="number" min={1} max={50} step={1} defaultValue={5} required /><b>%</b></div></div>
              <div><label htmlFor="pw">Their WhatsApp number</label><input id="pw" className="input" name="contact" type="tel" placeholder="072 123 4567" /></div>
              <div><label htmlFor="pu">Trips per rider</label><input id="pu" className="input" name="uses_per_rider" type="number" min={1} max={20} defaultValue={1} /></div>
              <div><label htmlFor="pm">Most trips in total <span className="muted">(optional)</span></label><input id="pm" className="input" name="max_uses" type="number" min={1} placeholder="No limit" /></div>
              <div><label htmlFor="pe">Ends on <span className="muted">(optional)</span></label><input id="pe" className="input" name="ends_at" type="date" /></div>
              <div><label htmlFor="pn">Notes <span className="muted">(optional)</span></label><input id="pn" className="input" name="notes" placeholder="e.g. paid R200 per month" /></div>
              <div style={{ alignSelf: 'end' }}><button className="btn" disabled={busy}>{busy ? 'Creating…' : 'Create code'}</button></div>
            </form>
          </div>

          <div className="panel tablewrap"><h3>Promo codes ({data.codes.length})</h3>
            <table><thead><tr><th>Code</th><th>Influencer</th><th>Off</th><th>Trips done</th><th>Riders</th><th>Fares</th><th>Discount (your cost)</th><th>Status</th><th>Share</th></tr></thead><tbody>
              {data.codes.length ? data.codes.map((p) => {
                const s = data.stats.get(p.code);
                const ended = p.ends_at && new Date(p.ends_at) < new Date();
                return (
                  <tr key={p.code}>
                    <td><b style={{ letterSpacing: '.06em' }}>{p.code}</b>{p.notes && <div className="tiny muted">{p.notes}</div>}</td>
                    <td>{p.influencer}{p.contact && <div className="tiny muted">{p.contact}</div>}</td>
                    <td>{p.percent}%<div className="tiny muted">{p.uses_per_rider} trip{p.uses_per_rider > 1 ? 's' : ''}/rider{p.max_uses ? ` · max ${p.max_uses}` : ''}</div></td>
                    <td>{s?.trips ?? 0}{s && s.booked > s.trips && <div className="tiny muted">+{s.booked - s.trips} booked</div>}</td>
                    <td>{s?.riders ?? 0}</td>
                    <td>{money2(s?.fares ?? 0)}</td>
                    <td>{money2(s?.discount ?? 0)}</td>
                    <td>{!p.active ? <span className="pill">Paused</span> : ended ? <span className="pill amber">Ended {when(p.ends_at)}</span> : <span className="pill green">Live</span>}
                      <div><button className="link small" onClick={() => toggle(p)}>{p.active ? 'Pause' : 'Make live'}</button></div></td>
                    <td><div className="row wrap" style={{ gap: 6 }}>
                      <button className="btn sm ghost" onClick={() => copy(promoLink(p.code), 'Link')}>Copy link</button>
                      {p.contact ? <a className="btn sm wa" target="_blank" rel="noopener" href={waLink(p.contact, influencerText(p))}>Send to {p.influencer.split(' ')[0]}</a>
                        : <button className="btn sm ghost" onClick={() => copy(influencerText(p), 'Message')}>Copy message</button>}
                    </div></td>
                  </tr>
                );
              }) : <tr><td colSpan={9} className="muted">No promo codes yet. Create one above.</td></tr>}
            </tbody></table>
            <p className="tiny muted" style={{ marginTop: 10 }}>The link ({APP}/?promo=CODE) fills the code in automatically when the rider books. QA test trips are not counted here.</p>
          </div>
        </>
      )}
    </>
  );
}
