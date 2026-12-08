'use client';
import { useEffect, useRef, useState } from 'react';
import { CONTRACT, CONTRACT_INTRO, CONTRACT_TITLE, CONTRACT_VERSION, POLICY, POLICY_INTRO, POLICY_TITLE } from '@/lib/contract';
import { supabase } from '@/lib/supabase';
import type { DriverContract } from '@/lib/database.types';

/** The agreement text (used when signing, in the driver's menu and on the admin driver profile). */
export function ContractText({ compact = false }: { compact?: boolean }) {
  return (
    <div className={`contract${compact ? ' compact' : ''}`}>
      <p className="small" style={{ fontWeight: 600 }}>{CONTRACT_INTRO}</p>
      {CONTRACT.map((c, i) => (
        <section key={c.title}>
          <h4><span>{i + 1}</span>{c.title}</h4>
          <ul>{c.points.map((p) => <li key={p}>{p}</li>)}</ul>
        </section>
      ))}
      <PolicyText />
      <p className="tiny muted">{CONTRACT_TITLE} · version {CONTRACT_VERSION}</p>
    </div>
  );
}

/** Schedule A: the suspension & removal policy (part of the agreement; also shown on its own). */
export function PolicyText() {
  return (
    <div className="policy">
      <h3 style={{ margin: '18px 0 4px', fontSize: 17 }}>{POLICY_TITLE}</h3>
      <p className="small" style={{ fontWeight: 600, margin: '0 0 6px' }}>{POLICY_INTRO}</p>
      {POLICY.map((c) => (
        <section key={c.title}>
          <h4>{c.title}</h4>
          <ul>{c.points.map((p) => <li key={p}>{p}</li>)}</ul>
        </section>
      ))}
    </div>
  );
}

/** A box to sign in with a finger (or mouse). Gives back a PNG data URL, or null when cleared. */
export function SignaturePad({ onChange }: { onChange: (png: string | null) => void }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const drawing = useRef(false), drew = useRef(false), last = useRef<{ x: number; y: number } | null>(null);

  useEffect(() => {
    const c = ref.current!;
    const size = () => {
      const r = c.getBoundingClientRect(), dpr = Math.min(window.devicePixelRatio || 1, 2);
      c.width = Math.round(r.width * dpr); c.height = Math.round(r.height * dpr);
      const g = c.getContext('2d')!;
      g.scale(dpr, dpr); g.lineWidth = 2.4; g.lineCap = 'round'; g.lineJoin = 'round'; g.strokeStyle = '#12291F';
      drew.current = false; onChange(null);
    };
    size();
    window.addEventListener('resize', size);
    return () => window.removeEventListener('resize', size);
  }, [onChange]);

  const pt = (e: React.PointerEvent<HTMLCanvasElement>) => { const r = e.currentTarget.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
  const down = (e: React.PointerEvent<HTMLCanvasElement>) => { e.currentTarget.setPointerCapture(e.pointerId); drawing.current = true; last.current = pt(e); };
  const move = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!drawing.current || !last.current) return;
    const g = e.currentTarget.getContext('2d')!, p = pt(e);
    g.beginPath(); g.moveTo(last.current.x, last.current.y); g.lineTo(p.x, p.y); g.stroke();
    last.current = p; drew.current = true;
  };
  const up = () => {
    if (!drawing.current) return;
    drawing.current = false; last.current = null;
    if (drew.current) onChange(ref.current!.toDataURL('image/png'));
  };
  const clear = () => {
    const c = ref.current!, g = c.getContext('2d')!;
    g.save(); g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, c.width, c.height); g.restore();
    drew.current = false; onChange(null);
  };
  return (
    <div className="sigpad">
      <canvas ref={ref} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} aria-label="Sign here with your finger" />
      <span className="sig-line">Sign here</span>
      <button type="button" className="link small sig-clear" onClick={clear}>Clear</button>
    </div>
  );
}

/** Open the signed contract as a clean page and print it (or "Save as PDF" on the phone). */
export function printSignedContract(c: DriverContract, extra?: { rica_phone?: string | null; operating_licence_no?: string | null; operating_licence_expiry?: string | null }) {
  const esc = (s: string) => s.replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]!));
  const signed = new Date(c.signed_at).toLocaleString('en-ZA', { dateStyle: 'long', timeStyle: 'short', timeZone: 'Africa/Johannesburg' });
  const html = `<!doctype html><html><head><meta charset="utf-8"><title>${esc(CONTRACT_TITLE)} - ${esc(c.signed_name)}</title>
<style>body{font:14px/1.5 -apple-system,Segoe UI,Roboto,Arial,sans-serif;color:#12291F;max-width:720px;margin:32px auto;padding:0 20px}
h1{font-size:22px;margin:0}h2{font-size:15px;margin:18px 0 4px}ul{margin:0;padding-left:20px}li{margin:2px 0}.muted{color:#667}
.sign{margin-top:28px;border-top:2px solid #1F5A43;padding-top:14px;page-break-inside:avoid}.sign img{max-width:300px;border-bottom:1px solid #999}
@media print{body{margin:0}button{display:none}}</style></head><body>
<button onclick="print()" style="float:right;padding:8px 14px;border-radius:999px;border:0;background:#1F5A43;color:#fff;font-weight:700">Print / Save as PDF</button>
<h1>${esc(CONTRACT_TITLE)}</h1><p class="muted">Version ${esc(c.version)}</p><p>${esc(CONTRACT_INTRO)}</p>
${CONTRACT.map((x, i) => `<h2>${i + 1}. ${esc(x.title)}</h2><ul>${x.points.map((p) => `<li>${esc(p)}</li>`).join('')}</ul>`).join('')}
<h1 style="font-size:18px;margin-top:26px">${esc(POLICY_TITLE)}</h1><p>${esc(POLICY_INTRO)}</p>
${POLICY.map((x) => `<h2>${esc(x.title)}</h2><ul>${x.points.map((p) => `<li>${esc(p)}</li>`).join('')}</ul>`).join('')}
<div class="sign"><b>Signed electronically by the driver</b><br>Name: ${esc(c.signed_name)}${c.id_number ? `<br>ID number: ${esc(c.id_number)}` : ''}<br>Date: ${esc(signed)}
${extra?.rica_phone ? `<br>RICA-registered cellphone: ${esc(extra.rica_phone)}` : ''}${extra?.operating_licence_no ? `<br>Operating licence: ${esc(extra.operating_licence_no)}${extra.operating_licence_expiry ? ` (expires ${esc(extra.operating_licence_expiry)})` : ''}` : ''}<br>
<img src="${c.signature}" alt="Signature"><p class="muted" style="font-size:12px">Signed in the Umdriveni driver app. Record ${esc(c.id)}.</p></div></body></html>`;
  const w = window.open('', '_blank');
  if (!w) return false;
  w.document.write(html); w.document.close();
  return true;
}

/**
 * The driver's own signed copy: who signed, when, the signature and the full text, with a print / save-as-PDF button.
 * Used in the driver app ("My signed contract") and on the admin driver profile.
 */
export function SignedContract({ driverId, name, onSign }: { driverId: string; name: string; onSign?: () => void }) {
  const [c, setC] = useState<DriverContract | null | undefined>(undefined);
  const [extra, setExtra] = useState<{ rica_phone: string | null; operating_licence_no: string | null; operating_licence_expiry: string | null } | null>(null);
  useEffect(() => {
    supabase().from('driver_contracts').select('*').eq('driver_id', driverId).order('signed_at', { ascending: false }).limit(1)
      .then(({ data }) => setC((data as DriverContract[] | null)?.[0] ?? null));
    supabase().from('profiles').select('rica_phone,operating_licence_no,operating_licence_expiry').eq('id', driverId).maybeSingle()
      .then(({ data }) => setExtra(data as typeof extra));
  }, [driverId]);
  if (c === undefined) return <p className="muted small">Loading…</p>;
  return (
    <>
      {c ? (
        <div className="signed-box">
          <div className="row between wrap" style={{ gap: 8 }}>
            <div><span className="pill green">Signed ✓</span><div className="small" style={{ marginTop: 6 }}><b>{c.signed_name}</b>{c.id_number ? ` · ID ${c.id_number}` : ''}</div>
              <div className="tiny muted">{new Date(c.signed_at).toLocaleString('en-ZA', { dateStyle: 'medium', timeStyle: 'short' })} · version {c.version}{c.version !== CONTRACT_VERSION ? ' (a newer version is waiting to be signed)' : ''}</div>
              {extra?.rica_phone && <div className="tiny muted">RICA cellphone {extra.rica_phone}{extra.operating_licence_no ? ` · operating licence ${extra.operating_licence_no}${extra.operating_licence_expiry ? ` (expires ${extra.operating_licence_expiry})` : ''}` : ' · operating licence not given yet'}</div>}</div>
            <button className="btn sm ghost" onClick={() => printSignedContract(c, extra ?? undefined)}>Download / print</button>
          </div>
          <img className="sig-img" style={{ marginTop: 10 }} src={c.signature} alt={`Signature of ${c.signed_name}`} />
        </div>
      ) : (
        <div className="notice" style={{ marginBottom: 10 }}>{name.split(' ')[0] || 'This driver'} hasn&apos;t signed yet.{onSign && <> <button className="link small" onClick={onSign}>Sign now</button></>}</div>
      )}
      <div className="contract-box" style={{ marginTop: 10 }}><ContractText /></div>
    </>
  );
}
