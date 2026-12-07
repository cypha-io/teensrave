import 'server-only';
import { getCloudflareContext } from '@opennextjs/cloudflare';

/**
 * Online ticket orders from Chale (app.chaleapp.org), the provider selling TeensRave tickets.
 *
 *   GET https://app.chaleapp.org/api/v1/events/{CHALE_EVENT_ID}/orders?page=N&per_page=M
 *   Header X-API-Key: CHALE_API_KEY  (Worker secret; never sent to the browser)
 *
 * The response is a Laravel paginator: { success, data: { data: [...orders], last_page, total, ... }, meta }.
 * Chale allows 30 requests a minute, so the combined result is cached at the edge for CACHE_SECONDS.
 *
 * Each order is a flat object:
 *   { orderID, customerName, customerEmail, customerPhone, ticketType, quantity, unitPrice, AmountPaid,
 *     status, paymentStatus, date_paid, discount }
 * normalizeOrder() keeps those fields one-to-one (numbers parsed, Chale's "0" placeholder email dropped).
 */

const BASE_URL = 'https://app.chaleapp.org/api/v1';
const PER_PAGE = 100;
const MAX_PAGES = 50;
const CACHE_SECONDS = 60;

type Raw = Record<string, unknown>;

export type ChaleOrder = {
  orderId: string;
  customerName: string | null;
  customerEmail: string | null;
  customerPhone: string | null;
  ticketType: string | null;
  quantity: number;
  unitPrice: number;
  discount: number;
  amountPaid: number;
  status: string | null;
  paymentStatus: string | null;
  datePaid: string | null;
  paid: boolean;
};

export type ChaleSummary = {
  orders: number;
  paidOrders: number;
  ticketsSold: number;
  revenue: number;
  pendingOrders: number;
  byTicket: { ticket: string; orders: number; tickets: number; revenue: number }[];
};

export type ChaleResult = { orders: ChaleOrder[]; summary: ChaleSummary; total: number; fetchedAt: string; eventId: string };

export class ChaleError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
  }
}

function settings() {
  let env: Record<string, unknown> = process.env;
  try {
    env = { ...process.env, ...(getCloudflareContext().env as Record<string, unknown>) };
  } catch {
    // not on Cloudflare
  }
  return { key: String(env.CHALE_API_KEY ?? '').trim(), eventId: String(env.CHALE_EVENT_ID ?? '259').trim() };
}

const text = (value: unknown) => (value === undefined || value === null || value === '' || typeof value === 'object' ? null : String(value));
const number = (value: unknown) => {
  const n = typeof value === 'number' ? value : Number(String(value ?? '').replace(/[^0-9.-]/g, ''));
  return Number.isFinite(n) ? n : 0;
};

const PAID = /^(paid|complete|completed|success|successful|succeeded)$/i;
const PENDING = /^(pending|processing|initiated|awaiting.*|unpaid|created|new)$/i;

export function normalizeOrder(order: Raw): ChaleOrder {
  const email = text(order.customerEmail);
  const paymentStatus = text(order.paymentStatus);
  const quantity = number(order.quantity) || 1;
  const unitPrice = number(order.unitPrice);
  const discount = number(order.discount);
  // Revenue is what the buyer paid; if Chale leaves AmountPaid empty, work it out from the price.
  const amountPaid = text(order.AmountPaid) !== null ? number(order.AmountPaid) : Math.max(quantity * unitPrice - discount, 0);
  return {
    orderId: text(order.orderID) ?? crypto.randomUUID(),
    customerName: text(order.customerName),
    // Chale sends "0" when the buyer gave no email.
    customerEmail: email && email.includes('@') ? email : null,
    customerPhone: text(order.customerPhone),
    ticketType: text(order.ticketType),
    quantity,
    unitPrice,
    discount,
    amountPaid,
    status: text(order.status),
    paymentStatus,
    datePaid: text(order.date_paid),
    paid: paymentStatus ? PAID.test(paymentStatus) : false,
  };
}

export function summarize(orders: ChaleOrder[]): ChaleSummary {
  const paid = orders.filter((order) => order.paid);
  const byTicket = new Map<string, { ticket: string; orders: number; tickets: number; revenue: number }>();
  for (const order of paid) {
    const name = order.ticketType ?? 'Unspecified';
    const row = byTicket.get(name) ?? { ticket: name, orders: 0, tickets: 0, revenue: 0 };
    row.orders += 1;
    row.tickets += order.quantity;
    row.revenue += order.amountPaid;
    byTicket.set(name, row);
  }
  return {
    orders: orders.length,
    paidOrders: paid.length,
    ticketsSold: paid.reduce((sum, order) => sum + order.quantity, 0),
    revenue: paid.reduce((sum, order) => sum + order.amountPaid, 0),
    pendingOrders: orders.filter((order) => !order.paid && order.paymentStatus && PENDING.test(order.paymentStatus)).length,
    byTicket: [...byTicket.values()].sort((a, b) => b.revenue - a.revenue),
  };
}

async function fetchPage(key: string, eventId: string, page: number) {
  const response = await fetch(`${BASE_URL}/events/${encodeURIComponent(eventId)}/orders?page=${page}&per_page=${PER_PAGE}`, {
    headers: { 'X-API-Key': key, Accept: 'application/json' },
    signal: AbortSignal.timeout(15_000),
    cache: 'no-store',
  });
  if (response.status === 429) throw new ChaleError('Chale is rate limiting requests. Try again in a minute.', 429);
  if (response.status === 401 || response.status === 403) throw new ChaleError('Chale rejected the API key.', 502);
  if (!response.ok) throw new ChaleError(`Chale returned an error (${response.status}).`, 502);
  const body = (await response.json().catch(() => null)) as { success?: boolean; data?: { data?: Raw[]; last_page?: number; total?: number } } | null;
  if (!body?.data || !Array.isArray(body.data.data)) throw new ChaleError('Chale returned an unexpected response.', 502);
  return { orders: body.data.data, lastPage: Number(body.data.last_page) || 1, total: Number(body.data.total) || body.data.data.length };
}

async function fetchFromChale(key: string, eventId: string): Promise<ChaleResult> {
  const first = await fetchPage(key, eventId, 1);
  const raw = [...first.orders];
  const pages = Math.min(first.lastPage, MAX_PAGES);
  for (let page = 2; page <= pages; page++) raw.push(...(await fetchPage(key, eventId, page)).orders);
  const orders = raw.map(normalizeOrder).sort((a, b) => String(b.datePaid ?? '').localeCompare(String(a.datePaid ?? '')));
  return { orders, summary: summarize(orders), total: first.total, fetchedAt: new Date().toISOString(), eventId };
}

/** All orders for the event, cached at the edge for a minute (pass fresh=true to bypass). */
export async function getChaleOrders({ fresh = false } = {}): Promise<ChaleResult> {
  const { key, eventId } = settings();
  if (!key) throw new ChaleError('The Chale API key is not configured.', 503);

  const cache = typeof caches !== 'undefined' ? (caches as unknown as { default?: Cache }).default : undefined;
  const cacheKey = new Request(`https://cache.teensrave.internal/chale/orders/${encodeURIComponent(eventId)}`);
  if (cache && !fresh) {
    const hit = await cache.match(cacheKey);
    if (hit) return (await hit.json()) as ChaleResult;
  }

  const result = await fetchFromChale(key, eventId);
  if (cache) {
    const stored = new Response(JSON.stringify(result), { headers: { 'content-type': 'application/json', 'cache-control': `max-age=${CACHE_SECONDS}` } });
    await cache.put(cacheKey, stored).catch(() => {});
  }
  return result;
}
