'use client';
import { useEffect, useState } from 'react';
import { supabase } from '@/lib/supabase';
import { Icon } from '@/components/Icon';

type Row = { driver_id: string; name: string; region: string | null; online_since: string | null; on_trip: boolean; me: boolean };
const TOWN: Record<string, string> = { sterkspruit: 'Sterkspruit', aliwal: 'Aliwal North' };
const since = (s: string | null) => s ? new Date(s).toLocaleTimeString('en-ZA', { hour: '2-digit', minute: '2-digit', timeZone: 'Africa/Johannesburg' }) : '';

/** Which drivers are online right now (first names only), so the team can cover the times nobody is. */
export function WhoOnline({ region, refreshKey }: { region?: string | null; refreshKey?: unknown }) {
  const [rows, setRows] = useState<Row[] | null>(null);
  const [all, setAll] = useState(false);
  useEffect(() => {
    let live = true;
    const load = () => supabase().rpc('drivers_online_list').then(({ data }) => { if (live) setRows((data as Row[] | null) ?? []); });
    load();
    const iv = setInterval(load, 60000);
    return () => { live = false; clearInterval(iv); };
  }, [refreshKey]);
  if (!rows) return null;
  const mine = region ? rows.filter((r) => r.region === region) : rows;
  const list = all ? rows : mine;
  const others = rows.length - mine.length;
  const town = region ? TOWN[region] ?? region : '';
  return (
    <div className="who-online">
      <div className="row between">
        <b><Icon name="car" size={18} /> Online now{town && !all ? ` in ${town}` : ''} · {list.length}</b>
        {region && others > 0 && <button className="link tiny" onClick={() => setAll(!all)}>{all ? `Only ${town}` : `All towns (${rows.length})`}</button>}
      </div>
      {list.length === 0
        ? <p className="tiny muted" style={{ margin: '6px 0 0' }}>Nobody is online{town && !all ? ` in ${town}` : ''} right now. Riders get &ldquo;no driver available&rdquo;: go online if you can drive, and tell the group.</p>
        : <div className="who-chips">{list.map((r) => (
            <span key={r.driver_id} className={`who-chip ${r.on_trip ? 'busy' : ''} ${r.me ? 'me' : ''}`}>
              <span className="dot" />{r.me ? 'You' : r.name}
              <small>{r.on_trip ? 'on a trip' : since(r.online_since) ? `since ${since(r.online_since)}` : 'free'}{all && r.region && region !== r.region ? ` · ${TOWN[r.region] ?? r.region}` : ''}</small>
            </span>))}
          </div>}
    </div>
  );
}
