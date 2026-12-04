import { NextRequest, NextResponse } from 'next/server';
import { liveToken } from '@/lib/live';
import { sessionFromRequest } from '@/lib/session';

// Short-lived token for the live-updates WebSocket (/api/live), for signed-in staff.
export async function GET(request: NextRequest) {
  const session = await sessionFromRequest(request);
  if (!session || session.mustChangePassword) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  const secret = process.env.JWT_SECRET;
  if (!secret) return NextResponse.json({ error: 'Live updates are not configured' }, { status: 503 });
  return NextResponse.json({ token: liveToken(secret) }, { headers: { 'cache-control': 'no-store' } });
}
