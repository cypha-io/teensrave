import 'server-only';
import { createHmac } from 'node:crypto';
import { getCloudflareContext } from '@opennextjs/cloudflare';

/**
 * Live updates for staff screens through the LiveHub Durable Object (worker/live-hub.mjs).
 *
 * - liveToken() mints a short-lived token a signed-in browser uses to open /api/live (verified in worker/token.mjs).
 * - publishLive(topic) tells every open dashboard that `topic` changed (e.g. 'ticket-sales'); they refetch it.
 *
 * Outside Cloudflare (plain `next build`/scripts) publishing is a no-op.
 */

type DurableObjectNamespace = {
  idFromName(name: string): unknown;
  get(id: unknown): { fetch(input: string, init?: RequestInit): Promise<Response> };
};

const ROOM = 'staff';
const TOKEN_TTL_MS = 10 * 60 * 1000;

export function liveToken(secret: string) {
  const exp = Date.now() + TOKEN_TTL_MS;
  const signature = createHmac('sha256', secret).update(`live|${ROOM}|${exp}`).digest('base64url');
  return `${exp}.${signature}`;
}

export function publishLive(...topics: string[]) {
  try {
    const { env, ctx } = getCloudflareContext();
    const live = (env as { LIVE?: DurableObjectNamespace }).LIVE;
    if (!live) return;
    const body = JSON.stringify({ type: 'changed', topics, at: Date.now() });
    const job = live
      .get(live.idFromName(ROOM))
      .fetch('https://live/publish', { method: 'POST', body })
      .catch((error) => console.error('Live publish failed:', error));
    ctx?.waitUntil?.(job);
  } catch {
    // Not running on Cloudflare.
  }
}
