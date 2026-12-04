import 'server-only';
import type { NextRequest } from 'next/server';
import { NextResponse } from 'next/server';
import { getCloudflareContext } from '@opennextjs/cloudflare';

type Limiter = { limit(options: { key: string }): Promise<{ success: boolean }> };

/**
 * Per-IP limit for the public forms (they send email to whatever address is typed in).
 * Uses the FORM_LIMITER binding on Cloudflare; anywhere else nothing is limited.
 * Returns a 429 response when the caller is over the limit, otherwise null.
 */
export async function limitPublicForm(request: NextRequest, form: string): Promise<NextResponse | null> {
  let limiter: Limiter | undefined;
  try {
    limiter = (getCloudflareContext().env as { FORM_LIMITER?: Limiter }).FORM_LIMITER;
  } catch {
    return null;
  }
  if (!limiter) return null;
  const ip = request.headers.get('cf-connecting-ip') || request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'unknown';
  try {
    const { success } = await limiter.limit({ key: `${form}:${ip}` });
    return success ? null : NextResponse.json({ error: 'Too many submissions. Please wait a minute and try again.' }, { status: 429 });
  } catch (error) {
    console.error('Rate limiter failed:', error);
    return null;
  }
}
