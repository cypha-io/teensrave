import 'server-only';
import { getCloudflareContext } from '@opennextjs/cloudflare';

/**
 * Transactional email through Cloudflare Email Service, from mail.teensrave.com.
 *
 * On Cloudflare Workers it uses the `send_email` binding EMAIL (see wrangler.jsonc), so no API key is
 * needed. Elsewhere (next dev, scripts) it uses the Email Sending REST API when CLOUDFLARE_ACCOUNT_ID and
 * CLOUDFLARE_EMAIL_TOKEN (a token with "Email Sending: Edit") are set; otherwise emails are only logged.
 *
 * Sending never blocks or fails the request that triggered it: on Workers the send runs in waitUntil.
 */

type Env = {
  EMAIL?: SendEmailBinding;
  EMAIL_FROM?: string;
  EMAIL_REPLY_TO?: string;
  TEAM_EMAIL?: string;
  APP_URL?: string;
  CLOUDFLARE_ACCOUNT_ID?: string;
  CLOUDFLARE_EMAIL_TOKEN?: string;
};

type SendEmailBinding = {
  send(message: { from: { email: string; name: string }; to: string; subject: string; text: string; html: string; replyTo?: string }): Promise<unknown>;
};

export type Email = { to: string; subject: string; text: string; html: string; replyTo?: string };

function context(): { env: Env; waitUntil?: (promise: Promise<unknown>) => void } {
  try {
    const { env, ctx } = getCloudflareContext();
    return { env: { ...(process.env as Env), ...(env as Env) }, waitUntil: ctx?.waitUntil?.bind(ctx) };
  } catch {
    return { env: process.env as Env };
  }
}

const setting = (key: keyof Env) => {
  const value = context().env[key];
  return typeof value === 'string' && value.trim() ? value.trim() : '';
};

export const appUrl = () => (setting('APP_URL') || 'https://teensrave.com').replace(/\/$/, '');
export const teamEmail = () => setting('TEAM_EMAIL');

function sender() {
  const value = setting('EMAIL_FROM') || 'TeensRave <no-reply@mail.teensrave.com>';
  const match = value.match(/^\s*(.*?)\s*<([^>]+)>\s*$/);
  return match ? { email: match[2], name: match[1] || 'TeensRave' } : { email: value, name: 'TeensRave' };
}

const validAddress = (value: string) => /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(value) && value.length <= 254;

async function deliver({ to, subject, text, html, replyTo }: Email) {
  const { env } = context();
  const from = sender();
  const reply = replyTo || setting('EMAIL_REPLY_TO') || undefined;

  if (env.EMAIL) {
    await env.EMAIL.send({ from, to, subject, text, html, replyTo: reply });
    return;
  }

  const account = setting('CLOUDFLARE_ACCOUNT_ID');
  const token = setting('CLOUDFLARE_EMAIL_TOKEN');
  if (!account || !token) {
    console.info(`[email] not configured, would send "${subject}" to ${to}`);
    return;
  }

  const response = await fetch(`https://api.cloudflare.com/client/v4/accounts/${account}/email/sending/send`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ from: { address: from.email, name: from.name }, to: [to], subject, text, html, ...(reply ? { reply_to: reply } : {}) }),
    signal: AbortSignal.timeout(15_000),
    cache: 'no-store',
  });
  const body = (await response.json().catch(() => null)) as { success?: boolean; errors?: { code?: number; message?: string }[] } | null;
  if (!response.ok || !body?.success) {
    throw new Error(`Cloudflare email ${response.status}: ${body?.errors?.map((e) => `${e.code ?? ''} ${e.message ?? ''}`.trim()).join(', ') || 'failed'}`);
  }
}

/** Sends in the background; failures are logged, never thrown. Returns false if the address is unusable. */
export function sendEmail(email: Email): boolean {
  const to = email.to.trim();
  if (!validAddress(to)) return false;
  const job = deliver({ ...email, to }).catch((error) => console.error(`[email] "${email.subject}" to ${to} failed:`, error));
  const { waitUntil } = context();
  if (waitUntil) waitUntil(job);
  return true;
}

/** Sends a notification to the team inbox (TEAM_EMAIL), if one is configured. */
export function notifyTeam(email: Omit<Email, 'to'>) {
  const to = teamEmail();
  if (to) sendEmail({ ...email, to });
}

/** Sends right away and reports whether it worked (for emails the admin needs to know about). */
export async function sendEmailNow(email: Email): Promise<boolean> {
  const to = email.to.trim();
  if (!validAddress(to)) return false;
  try {
    await deliver({ ...email, to });
    return Boolean(context().env.EMAIL || (setting('CLOUDFLARE_ACCOUNT_ID') && setting('CLOUDFLARE_EMAIL_TOKEN')));
  } catch (error) {
    console.error(`[email] "${email.subject}" to ${to} failed:`, error);
    return false;
  }
}
