import type { ReactNode } from 'react';
import { RANGES, type RangeKey } from '@/lib/money';

export function Stat({ label, value, highlight = false }: { label: ReactNode; value: ReactNode; highlight?: boolean }) {
  return (
    <div className={highlight ? 'stat hl' : 'stat'}>
      <div className={highlight ? 'tiny' : 'tiny muted'} style={highlight ? { opacity: 0.7 } : undefined}>{label}</div>
      <div className="n">{value}</div>
    </div>
  );
}

export function RangePicker({ value, onChange }: { value: RangeKey; onChange: (k: RangeKey) => void }) {
  return (
    <div className="seg" role="tablist" aria-label="Period">
      {RANGES.map(([k, l]) => <button key={k} role="tab" aria-selected={value === k} className={value === k ? 'on' : ''} onClick={() => onChange(k)}>{l}</button>)}
    </div>
  );
}

export function Loading() { return <p className="muted">Loading…</p>; }
export function ErrorNote({ text }: { text: string }) { return text ? <div className="notice err" role="alert">{text}</div> : null; }

export const STATUS_PILL: Record<string, string> = { scheduled: 'blue', requested: 'sun', accepted: 'blue', arrived: 'blue', in_progress: 'green', completed: 'green', cancelled: 'red' };
