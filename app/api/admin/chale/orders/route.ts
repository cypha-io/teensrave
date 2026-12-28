import { NextRequest, NextResponse } from 'next/server';
import { ChaleError, getChaleOrders } from '@/lib/chale';
import { sessionFromRequest } from '@/lib/session';

// Online ticket orders from Chale, for admins and staff with tickets access (also enforced in proxy.ts).
// Results are reused for five minutes, or 30 seconds with ?fresh=1 (the Refresh button); see lib/chale.ts.
export async function GET(request: NextRequest) {
  const session = await sessionFromRequest(request);
  if (!session || session.mustChangePassword) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  if (session.kind !== 'admin' && !session.permissions.includes('tickets.view')) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });

  try {
    const result = await getChaleOrders({ fresh: request.nextUrl.searchParams.get('fresh') === '1' });
    return NextResponse.json(result, { headers: { 'cache-control': 'private, no-store' } });
  } catch (error) {
    if (error instanceof ChaleError) return NextResponse.json({ error: error.message }, { status: error.status });
    console.error('Chale orders failed:', error);
    return NextResponse.json({ error: 'Ticket orders could not be loaded from Chale.' }, { status: 502 });
  }
}
