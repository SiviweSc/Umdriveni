'use client';
import type { FormEvent } from 'react';
import { useAdmin } from '@/lib/admin-context';
import { errorText, supabase } from '@/lib/supabase';
import { must, useData } from '@/lib/use-data';
import { SIZES, sizeText } from '@/lib/util';
import type { Profile, Vehicle } from '@/lib/database.types';
import { useToast } from '@/components/Toast';
import { ErrorNote, Loading } from '@/components/ui';

export default function CarsPage() {
  const a = useAdmin();
  const toast = useToast();
  const own = a.isOwner;

  const { data, error, loading, reload } = useData(async () => {
    const sb = supabase();
    let dq = sb.from('profiles').select('id,full_name,region').eq('role', 'driver').order('full_name');
    if (a.region) dq = dq.eq('region', a.region);
    const [cars, drivers] = await Promise.all([sb.from('vehicles').select('*').order('created_at').returns<Vehicle[]>(), dq.returns<Pick<Profile, 'id' | 'full_name' | 'region'>[]>()]);
    const ds = must(drivers), mine = new Set(ds.map((d) => d.id));
    const list = must(cars).filter((c) => !a.region || (c.driver_id ? mine.has(c.driver_id) : own));
    return { cars: list, drivers: ds };
  }, [a.region]);

  async function add(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = Object.fromEntries(new FormData(e.currentTarget)) as Record<string, string>;
    const { error: err } = await supabase().from('vehicles').insert({ make: f.make!.trim(), model: f.model!.trim(), color: f.color!.trim(), plate: f.plate!.trim().toUpperCase(), size: f.size });
    if (err) return toast(errorText(err), true);
    toast('Car added'); (e.target as HTMLFormElement).reset(); reload();
  }
  async function assign(car: Vehicle, driverId: string) {
    const sb = supabase();
    if (driverId) await sb.from('vehicles').update({ driver_id: null }).eq('driver_id', driverId); // one car per driver
    const { error: err } = await sb.from('vehicles').update({ driver_id: driverId || null }).eq('id', car.id);
    err ? toast(errorText(err), true) : toast(driverId ? 'Driver assigned' : 'Driver removed from car'); reload();
  }
  async function toggle(car: Vehicle) {
    const { error: err } = await supabase().from('vehicles').update({ is_active: !car.is_active }).eq('id', car.id);
    err ? toast(errorText(err), true) : toast(car.is_active ? `${car.plate} taken off the road` : `${car.plate} back on the road`); reload();
  }

  return (
    <>
      <h2>Cars · {a.regionLabel}</h2>
      {!own && <p className="small muted" style={{ margin: '-10px 0 14px' }}>The cars your drivers use. Check each car is roadworthy. To add a car or change who drives it, contact the Umdriveni office.</p>}
      {own && (
        <div className="panel"><h3>Add a car</h3>
          <form className="grid2" onSubmit={add}>
            <div><label htmlFor="cm">Make</label><input id="cm" className="input" name="make" required placeholder="Toyota" /></div>
            <div><label htmlFor="cmo">Model</label><input id="cmo" className="input" name="model" required placeholder="Corolla Quest" /></div>
            <div><label htmlFor="cc">Colour</label><input id="cc" className="input" name="color" placeholder="White" /></div>
            <div><label htmlFor="cp">Number plate</label><input id="cp" className="input" name="plate" required placeholder="ABC 123 EC" /></div>
            <div><label htmlFor="cs">Size</label><select id="cs" className="input" name="size" defaultValue="medium">{Object.entries(SIZES).map(([k, s]) => <option key={k} value={k}>{s.label} · {s.seats} passengers</option>)}</select></div>
            <div style={{ alignSelf: 'end' }}><button className="btn sun">Add car</button></div>
          </form>
        </div>
      )}
      <ErrorNote text={error} />
      {loading && !data ? <Loading /> : data && (
        <div className="panel tablewrap"><h3>Fleet ({data.cars.length})</h3>
          <table><thead><tr><th>Plate</th><th>Car</th><th>Size</th><th>Driver</th><th>Active</th><th /></tr></thead><tbody>
            {data.cars.length ? data.cars.map((c) => (
              <tr key={c.id}>
                <td><span className="plate">{c.plate}</span></td>
                <td>{c.photo_url && <img className="car-thumb" src={c.photo_url} alt="" style={{ verticalAlign: 'middle', marginRight: 8 }} />}{c.color} {c.make} {c.model}</td>
                <td>{sizeText(c)}</td>
                <td>{own
                  ? <select className="input" style={{ padding: 7 }} value={c.driver_id ?? ''} onChange={(e) => assign(c, e.target.value)} aria-label={`Driver for ${c.plate}`}><option value="">— none —</option>{data.drivers.map((d) => <option key={d.id} value={d.id}>{d.full_name}</option>)}</select>
                  : data.drivers.find((d) => d.id === c.driver_id)?.full_name ?? <span className="muted">—</span>}</td>
                <td>{c.is_active ? <span className="pill green">Active</span> : <span className="pill red">Off road</span>}</td>
                <td>{own && <button className="btn sm ghost" onClick={() => toggle(c)}>{c.is_active ? 'Take off road' : 'Put on road'}</button>}</td>
              </tr>
            )) : <tr><td colSpan={6} className="muted">No cars yet. Drivers add their own car after they register{own ? ', or add one here' : ''}.</td></tr>}
          </tbody></table>
        </div>
      )}
    </>
  );
}
