import pkg from '../../../../package.json';

// The version that is live right now. Open apps compare it with the version they loaded and update themselves.
export const dynamic = 'force-dynamic';
export function GET() {
  return Response.json({ v: pkg.version }, { headers: { 'Cache-Control': 'no-store' } });
}
