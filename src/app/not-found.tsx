import { Mark } from '@/components/Mark';

export default function NotFound() {
  return (
    <div className="auth"><div className="auth-card" style={{ textAlign: 'center' }}><Mark />
      <h2 style={{ marginTop: 14 }}>Wrong turn</h2>
      <p className="muted">We couldn&apos;t find that page. Let&apos;s get you back on the road.</p>
      <a className="btn" href="/">Open Umdriveni</a></div></div>
  );
}
