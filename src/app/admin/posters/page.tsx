'use client';
import { useState, type FormEvent } from 'react';
import { useAdmin } from '@/lib/admin-context';
import { errorText, supabase } from '@/lib/supabase';
import { must, useData } from '@/lib/use-data';
import { shrinkImage } from '@/lib/api';
import { when } from '@/lib/money';
import { ctaUrl, toLocalInput } from '@/lib/util';
import type { Place, Promo, PromoStats } from '@/lib/database.types';
import { useToast } from '@/components/Toast';
import { ErrorNote, Loading } from '@/components/ui';

/** Poster image URLs are either full URLs or paths inside the app (images/promos/…). */
const img = (u: string) => (/^https?:\/\//.test(u) ? u : '/' + u.replace(/^\//, ''));

export default function PostersPage() {
  const a = useAdmin();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const { data, error, loading, reload } = useData(async () => {
    const sb = supabase();
    const [list, stats, places] = await Promise.all([
      sb.from('promos').select('*').order('created_at', { ascending: false }).returns<Promo[]>(),
      sb.rpc('promo_stats'),
      sb.from('places').select('id,name,lat,lng').eq('active', true).order('name').returns<Pick<Place, 'id' | 'name' | 'lat' | 'lng'>[]>(),
    ]);
    return { list: must(list), stats: new Map(((stats.data ?? []) as PromoStats[]).map((s) => [s.promo_id, s] as const)), places: must(places) };
  }, []);

  async function publish(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget, f = new FormData(form);
    setBusy(true);
    try {
      const file = f.get('img') as File | null;
      if (!file || !file.size) throw new Error('Choose a poster image');
      const starts = new Date(String(f.get('starts_at'))), ends = new Date(String(f.get('ends_at')));
      if (!(ends > starts)) throw new Error('The end must be after the start');
      const blob = await shrinkImage(file, 1600);
      const path = `promos/${Date.now()}.jpg`;
      const sb = supabase();
      const { error: ue } = await sb.storage.from('umdriveni').upload(path, blob, { contentType: 'image/jpeg' });
      if (ue) throw ue;
      const url = sb.storage.from('umdriveni').getPublicUrl(path).data.publicUrl;
      const venue = data?.places.find((p) => p.id === f.get('venue'));
      const cta = ctaUrl(String(f.get('cta') ?? ''));
      const { error: ie } = await sb.from('promos').insert({
        title: String(f.get('title')).trim(), subtitle: String(f.get('subtitle') ?? '').trim() || null, image_url: url,
        venue_name: venue?.name ?? null, lat: venue?.lat ?? null, lng: venue?.lng ?? null,
        starts_at: starts.toISOString(), ends_at: ends.toISOString(), popup: f.get('popup') === 'on', audience: String(f.get('audience')),
        cta_label: cta ? (String(f.get('cta_label') ?? '').trim() || (/wa\.me/.test(cta) ? 'WhatsApp' : 'More info')) : null, cta_url: cta || null,
      });
      if (ie) throw ie;
      toast('Poster published'); form.reset(); reload();
    } catch (err) { toast(errorText(err), true); }
    setBusy(false);
  }
  async function toggle(p: Promo) {
    const { error: e } = await supabase().from('promos').update({ active: !p.active }).eq('id', p.id);
    e ? toast(errorText(e), true) : reload();
  }
  async function remove(p: Promo) {
    if (!confirm(`Delete "${p.title}" and its numbers?`)) return;
    const { error: e } = await supabase().from('promos').delete().eq('id', p.id);
    e ? toast(errorText(e), true) : (toast('Deleted'), reload());
  }

  if (!a.isOwner) return <p className="muted">Only the Umdriveni office can manage posters.</p>;
  const now = Date.now();
  return (
    <>
      <h2>Zi Kipani posters</h2>
      <p className="muted small" style={{ margin: '-10px 0 14px' }}>Each new poster pops up <b>once</b> for every rider and driver the next time they open the app. While it&apos;s running it stays listed under <b>Zi Kipani around you</b>, with a &quot;Get a ride there&quot; button.</p>
      <form className="panel" onSubmit={publish}><h3>Add a poster</h3>
        <div className="grid2">
          <div className="field"><label htmlFor="pt">Title</label><input id="pt" className="input" name="title" required placeholder="e.g. Sip & Paint at The Spot" /></div>
          <div className="field"><label htmlFor="ps">Short line under the title</label><input id="ps" className="input" name="subtitle" placeholder="e.g. Sat 5 Dec · packages from R500" /></div>
          <div className="field"><label htmlFor="pi">Poster image</label><input id="pi" className="input" type="file" name="img" accept="image/*" required /></div>
          <div className="field"><label htmlFor="pv">Venue (for &quot;Get a ride there&quot;)</label><select id="pv" className="input" name="venue" defaultValue=""><option value="">No ride button</option>{data?.places.map((p) => <option key={p.id} value={p.id}>{p.name}{a.regions.length > 1 ? '' : ''}</option>)}</select></div>
          <div className="field"><label htmlFor="pf">Show from</label><input id="pf" className="input" type="datetime-local" name="starts_at" defaultValue={toLocalInput(new Date())} required /></div>
          <div className="field"><label htmlFor="pe">Stop showing after</label><input id="pe" className="input" type="datetime-local" name="ends_at" required /></div>
          <div className="field"><label htmlFor="pcl">Button text (optional)</label><input id="pcl" className="input" name="cta_label" placeholder="WhatsApp to book a table" /></div>
          <div className="field"><label htmlFor="pc">Button link or WhatsApp number (optional)</label><input id="pc" className="input" name="cta" placeholder="064 911 1691 or https://…" /></div>
          <div className="field"><label htmlFor="pa">Who sees it</label><select id="pa" className="input" name="audience" defaultValue="all"><option value="all">Riders and drivers</option><option value="rider">Riders only</option><option value="driver">Drivers only</option></select></div>
          <div className="field"><label>Pop-up</label><label className="check" style={{ marginTop: 6 }}><input type="checkbox" name="popup" defaultChecked /><span>Pop up once for everyone</span></label></div>
        </div>
        <button className="btn sun" disabled={busy}>{busy ? 'Uploading…' : 'Publish poster'}</button>
      </form>
      <ErrorNote text={error} />
      {loading && !data ? <Loading /> : data && (
        <div className="panel"><h3>Posters</h3><div className="stack">
          {data.list.length ? data.list.map((p) => {
            const live = p.active && new Date(p.starts_at).getTime() <= now && (!p.ends_at || new Date(p.ends_at).getTime() > now);
            const s = data.stats.get(p.id) ?? { seen: 0, rides: 0, links: 0, closed: 0 };
            const state = live ? 'Live' : !p.active ? 'Off' : new Date(p.starts_at).getTime() > now ? 'Scheduled' : 'Ended';
            return (
              <div key={p.id} className="promo-row"><img src={img(p.image_url)} alt="" />
                <div className="grow"><b>{p.title}</b> <span className={`pill ${live ? 'green' : ''}`}>{state}</span>
                  <div className="small muted">{p.venue_name ?? 'No venue'} · {when(p.starts_at)} → {p.ends_at ? when(p.ends_at) : 'no end'} · {p.audience === 'all' ? 'everyone' : `${p.audience}s`}{p.popup ? ' · pop-up' : ''}</div>
                  <div className="small" style={{ marginTop: 6 }}><b>{s.seen}</b> people saw it · <b>{s.rides}</b> tapped Get a ride · <b>{s.links}</b> tapped the button · {s.closed} closed it</div></div>
                <div className="row" style={{ gap: 6 }}><button className="btn sm ghost" onClick={() => toggle(p)}>{p.active ? 'Turn off' : 'Turn on'}</button><button className="btn sm ghost" style={{ color: '#B3261E' }} onClick={() => remove(p)}>Delete</button></div>
              </div>
            );
          }) : <p className="muted">No posters yet.</p>}
        </div></div>
      )}
    </>
  );
}
