'use client';
import { useState } from 'react';
import { errorText, supabase } from '@/lib/supabase';
import { useToast } from '@/components/Toast';

/**
 * Riders' and drivers' email addresses are stored masked (th****@gmail.com). The owner can reveal one;
 * every reveal is written to the audit log (admin_audit).
 */
export function MaskedEmail({ userId, masked, canReveal, withMailto = false }: { userId: string; masked: string | null; canReveal: boolean; withMailto?: boolean }) {
  const toast = useToast();
  const [full, setFull] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  if (!masked) return <span className="muted">none</span>;
  const reveal = async () => {
    setBusy(true);
    const { data, error } = await supabase().rpc('reveal_email', { p_user: userId });
    setBusy(false);
    if (error) return toast(errorText(error), true);
    setFull((data as string | null) ?? masked);
  };
  return (
    <span className="row" style={{ gap: 8, display: 'inline-flex', alignItems: 'center', flexWrap: 'wrap' }}>
      <span>{full ?? masked}</span>
      {!full && canReveal && <button className="link small" disabled={busy} onClick={reveal} title="Shows the full address. Each look is logged.">Show</button>}
      {full && withMailto && <a className="btn sm ghost" href={`mailto:${full}`}>Email</a>}
    </span>
  );
}
