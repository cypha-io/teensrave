import 'server-only';
import { getCloudflareContext } from '@opennextjs/cloudflare';

/**
 * Online ticket orders from Chale (app.chaleapp.org), the provider selling TeensRave tickets.
 *
 *   GET https://app.chaleapp.org/api/v1/events/{CHALE_EVENT_ID}/orders?page=N&per_page=M
 *   Header X-API-Key: CHALE_API_KEY  (Worker secret; never sent to the browser)
 *
 * The response is a Laravel paginator: { success, data: { data: [...orders], last_page, total, ... }, meta }.
 * Chale allows 30 requests a minute and a full load takes one request per PER_PAGE orders, so the combined
 * result is reused for FRESH_SECONDS (MIN_REFRESH_SECONDS when someone presses Refresh). It stays in the edge
 * cache for STALE_SECONDS so the last good result can be shown if Chale fails or rate-limits us.
 *
 * Each order is a flat object:
 *   { orderID, customerName, customerEmail, customerPhone, ticketType, quantity, unitPrice, AmountPaid,
 *     status, paymentStatus, date_paid, discount, link }   (link = the customer's ticket on Chale)
 * normalizeOrder() keeps those fields one-to-one (numbers parsed, Chale's "0" placeholder email dropped).
 */

const BASE_URL = 'https://app.chaleapp.org/api/v1';
const PER_PAGE = 200; // the most Chale returns per page
const MAX_PAGES = 50;
const PARALLEL_PAGES = 4;
const FRESH_SECONDS = 5 * 60;
const MIN_REFRESH_SECONDS = 30;
const STALE_SECONDS = 24 * 60 * 60;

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
  ticketLink: string | null;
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

/** Only https links are passed on, since the admin page renders them as anchors. */
const webLink = (value: unknown) => {
  const link = text(value);
  return link && /^https:\/\//i.test(link) ? link : null;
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
    ticketLink: webLink(order.link),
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
  for (let page = 2; page <= pages; page += PARALLEL_PAGES) {
    const batch = Array.from({ length: Math.min(PARALLEL_PAGES, pages - page + 1) }, (_, i) => fetchPage(key, eventId, page + i));
    for (const result of await Promise.all(batch)) raw.push(...result.orders);
  }
  // A sale made while loading shifts the pages, which can repeat an order; count each one once.
  const unique = new Map(raw.map(normalizeOrder).map((order) => [order.orderId, order]));
  const orders = [...unique.values()].sort((a, b) => String(b.datePaid ?? '').localeCompare(String(a.datePaid ?? '')));
  return { orders, summary: summarize(orders), total: first.total, fetchedAt: new Date().toISOString(), eventId };
}

/** All orders for the event, from the edge cache when recent enough (fresh=true asks for newer data). */
export async function getChaleOrders({ fresh = false } = {}): Promise<ChaleResult> {
  const { key, eventId } = settings();
  if (!key) throw new ChaleError('The Chale API key is not configured.', 503);

  const cache = typeof caches !== 'undefined' ? (caches as unknown as { default?: Cache }).default : undefined;
  // Change the version when ChaleResult changes shape, so an old cached result is never served.
  const cacheKey = new Request(`https://cache.teensrave.internal/chale/orders/v2/${encodeURIComponent(eventId)}`);
  const hit = await cache?.match(cacheKey);
  const cached = hit ? ((await hit.json()) as ChaleResult) : null;
  if (cached) {
    const age = (Date.now() - Date.parse(cached.fetchedAt)) / 1000;
    if (age < (fresh ? MIN_REFRESH_SECONDS : FRESH_SECONDS)) return cached;
  }

  let result: ChaleResult;
  try {
    result = await fetchFromChale(key, eventId);
  } catch (error) {
    if (!cached) throw error;
    console.error('Chale orders failed, showing the last good result:', error);
    return cached;
  }
  if (cache) {
    const stored = new Response(JSON.stringify(result), { headers: { 'content-type': 'application/json', 'cache-control': `max-age=${STALE_SECONDS}` } });
    await cache.put(cacheKey, stored).catch(() => {});
  }
  return result;
}
