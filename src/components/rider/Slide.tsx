'use client';
import { useRef, useState, type KeyboardEvent, type PointerEvent } from 'react';

/** Slide to confirm (the fare, or an emergency call). `onDone(reset)`: call reset() if the booking failed so the rider can slide again. */
export function SlideToAccept({ text, onDone, doneText = 'Requesting…', variant = '' }: { text: string; onDone: (reset: () => void) => void; doneText?: string; variant?: '' | 'red' }) {
  const track = useRef<HTMLDivElement>(null), knob = useRef<HTMLSpanElement>(null);
  const [x, setX] = useState(0), [done, setDone] = useState(false);
  const drag = useRef<{ x0: number; max: number } | null>(null);
  const max = () => (track.current && knob.current ? track.current.clientWidth - knob.current.offsetWidth - 8 : 0);
  const finish = () => { setDone(true); setX(max()); onDone(() => { setDone(false); setX(0); }); };
  const down = (e: PointerEvent<HTMLSpanElement>) => { if (done) return; drag.current = { x0: e.clientX - x, max: max() }; e.currentTarget.setPointerCapture(e.pointerId); };
  const move = (e: PointerEvent) => { const d = drag.current; if (d) setX(Math.max(0, Math.min(d.max, e.clientX - d.x0))); };
  const up = () => { const d = drag.current; if (!d) return; drag.current = null; if (x >= d.max * 0.9) finish(); else setX(0); };
  const key = (e: KeyboardEvent) => { if (!done && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); finish(); } };
  const m = max();
  return (
    <div ref={track} className={`slider${variant ? ' ' + variant : ''}${done ? ' done' : ''}`} data-done={doneText} role="slider" aria-label={text} aria-valuemin={0} aria-valuemax={100}
      aria-valuenow={m ? Math.round((x / m) * 100) : 0} tabIndex={0} onKeyDown={key} style={{ ['--p' as string]: m ? x / m : 0 }}>
      <span className="slider-text">{text}</span>
      <span ref={knob} className="slider-knob" style={{ transform: `translateX(${x}px)` }} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}>
        <svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M5 12h14M13 6l6 6-6 6" /></svg>
      </span>
    </div>
  );
}
