'use client';
import { Icon } from '@/components/Icon';
import { useState } from 'react';
import { errorText, supabase } from '@/lib/supabase';
import { enableNotifications, isIOS, isStandalone, notificationsOn, pushSupported } from '@/lib/session';
import { useToast } from '@/components/Toast';

/** Can this phone get trip alerts? 'on' · 'ask' (not decided yet) · 'blocked' (said no) · 'install' (iPhone, not on the home screen) · 'none' (browser can't). */
export function alertState(): 'on' | 'ask' | 'blocked' | 'install' | 'none' {
  if (isIOS() && !isStandalone()) return 'install';
  if (!pushSupported()) return 'none';
  if (notificationsOn()) return 'on';
  return Notification.permission === 'denied' ? 'blocked' : 'ask';
}

/** Send myself a test alert (proves the whole path: database → push service → this phone). */
export function TestAlertButton({ className = 'btn sm ghost' }: { className?: string }) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  return (
    <button className={className} disabled={busy} onClick={async () => {
      setBusy(true);
      const { error } = await supabase().rpc('send_test_push');
      setBusy(false);
      if (error) return toast(errorText(error), true);
      toast('Test alert sent. It should pop up in a few seconds. If it doesn\'t, alerts are not reaching this phone.');
    }}>{busy ? 'Sending…' : <><Icon name="bell" size={16} /> Send me a test alert</>}</button>
  );
}

/**
 * Drivers must have trip alerts on to go online: a trip is offered to one driver at a time, and they have 3 minutes to
 * answer. This sheet switches alerts on, or explains how to unblock them.
 */
export function AlertsSheet({ onReady, onSkip, onClose }: { onReady: () => void; onSkip?: () => void; onClose: () => void }) {
  const [state, setState] = useState(alertState());
  const [msg, setMsg] = useState('');
  const android = typeof navigator !== 'undefined' && /android/i.test(navigator.userAgent);
  const turnOn = async () => {
    const m = await enableNotifications();
    const s = alertState(); setState(s);
    if (!m && s === 'on') onReady(); else setMsg(m);
  };
  return (
    <div className="overlay" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="menu">
        <h3 style={{ fontSize: 21 }}><Icon name="bell" size={22} /> Turn on trip alerts</h3>
        <p className="small" style={{ margin: '6px 0 14px' }}>New trips are offered to <b>the nearest driver first</b>, and you have <b>3 minutes</b> to accept. The alert rings on your phone even when Umdriveni is closed or the screen is off. Without it, trips go to other drivers.</p>
        {state === 'ask' && <button className="btn block big" onClick={turnOn}>Allow alerts</button>}
        {state === 'blocked' && <>
          <div className="notice err" style={{ marginBottom: 12 }}>This phone has <b>blocked</b> Umdriveni alerts. Unblock them:</div>
          {android ? <ol className="steps-list small">
            <li>Tap the <b>lock</b> <Icon name="lock" size={14} /> (or ⓘ) left of the address at the top of Chrome.</li>
            <li>Tap <b>Permissions</b> (or <b>Site settings</b>) → <b>Notifications</b> → <b>Allow</b>.</li>
            <li>Come back here and tap <b>I&apos;ve allowed them</b>.</li>
          </ol> : <ol className="steps-list small">
            <li>Open your browser&apos;s settings → <b>Site settings</b> → <b>Notifications</b>.</li>
            <li>Find <b>umdriveni.app</b> and set it to <b>Allow</b>.</li>
            <li>Come back here and tap <b>I&apos;ve allowed them</b>.</li>
          </ol>}
          <button className="btn block" onClick={turnOn}>I&apos;ve allowed them</button>
        </>}
        {state === 'install' && <>
          <div className="notice" style={{ marginBottom: 12 }}>On iPhone, alerts only work when Umdriveni is on your <b>Home Screen</b>:</div>
          <ol className="steps-list small">
            <li>In Safari tap <b>Share</b> (the square with an arrow).</li>
            <li>Tap <b>Add to Home Screen</b>, then <b>Add</b>.</li>
            <li>Open Umdriveni from the new icon, sign in, and tap <b>Allow alerts</b>.</li>
          </ol>
        </>}
        {state === 'none' && <div className="notice" style={{ marginBottom: 12 }}>This browser can&apos;t show alerts. Open <b>umdriveni.app/driver</b> in <b>Google Chrome</b> on this phone.</div>}
        {state === 'on' && <><div className="notice ok" style={{ marginBottom: 10 }}>✓ Alerts are on for this phone.</div>
          {android && <p className="tiny muted" style={{ margin: '0 0 10px' }}>Tip: give trip alerts a ringtone. When the test alert arrives, press and hold it → settings <Icon name="settings" size={13} /> → <b>Sound</b> → pick a loud ringtone, and switch on <b>Override Do Not Disturb</b> if you see it.</p>}<TestAlertButton className="btn ghost block" /><button className="btn block" style={{ marginTop: 8 }} onClick={onReady}>Go online</button></>}
        {msg && state !== 'on' && <p className="tiny" style={{ color: '#B3261E', marginTop: 8 }}>{msg}</p>}
        {onSkip && (state === 'install' || state === 'none') && <button className="btn ghost block" style={{ marginTop: 10 }} onClick={onSkip}>Go online anyway (keep this screen open)</button>}
        <button className="link small" style={{ display: 'block', margin: '12px auto 0' }} onClick={onClose}>Not now</button>
      </div>
    </div>
  );
}
