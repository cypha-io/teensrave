import { isPublicKey, serveObject } from '@/lib/media';

// Public files from R2. Keys are random and never reused, so they can be cached for a year.
export async function GET(request: Request, { params }: { params: Promise<{ key: string[] }> }) {
  const key = (await params).key.join('/');
  if (!isPublicKey(key)) return new Response('Not found', { status: 404 });
  const cache = key.startsWith('site/') || key.startsWith('videos/') ? 'public, max-age=86400' : 'public, max-age=31536000, immutable';
  return serveObject(request, key, cache);
}
