import { NextRequest, NextResponse } from 'next/server';
import { isPrivateKey, serveObject } from '@/lib/media';
import { sessionFromRequest } from '@/lib/session';

// Private uploads (e.g. media accreditation documents), for admins and staff who can view media requests.
export async function GET(request: NextRequest, { params }: { params: Promise<{ key: string[] }> }) {
  const session = await sessionFromRequest(request);
  if (!session || session.mustChangePassword) return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  if (session.kind !== 'admin' && !session.permissions.includes('media.view')) return NextResponse.json({ error: 'Forbidden' }, { status: 403 });
  const key = (await params).key.join('/');
  if (!isPrivateKey(key)) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  return serveObject(request, key, 'private, no-store', { 'content-disposition': 'attachment' });
}
