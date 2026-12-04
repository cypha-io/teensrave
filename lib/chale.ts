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
 * Chale hasn't documented an order's fields, so normalizeOrder() reads the common names and keeps the
 * original object in `raw` (shown in the admin page) until the real shape is confirmed.
 */

const BASE_URL = 'https://app.chaleapp.org/api/v1';
const PER_PAGE = 100;
const MAX_PAGES = 50;
const CACHE_SECONDS = 60;

type Raw = Record<string, unknown>;

export type ChaleOrder = {
  id: string;
  reference: string | null;
  buyerName: string | null;
  email: string | null;
  phone: string | null;
  ticket: string | null;
  quantity: number;
  amount: number;
  currency: string;
  status: string | null;
  paid: boolean;
  createdAt: string | null;
  raw: Raw;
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

/** First non-empty value among dotted paths, e.g. pick(o, 'customer.email', 'email'). */
function pick(source: Raw, ...paths: string[]): unknown {
  for (const path of paths) {
    let value: unknown = source;
    for (const part of path.split('.')) value = value && typeof value === 'object' ? (value as Raw)[part] : undefined;
    if (value !== undefined && value !== null && value !== '') return value;
  }
  return undefined;
}

const text = (value: unknown) => (value === undefined || value === null || value === '' ? null : typeof value === 'object' ? null : String(value));
const number = (value: unknown) => {
  const n = typeof value === 'number' ? value : Number(String(value ?? '').replace(/[^0-9.-]/g, ''));
  return Number.isFinite(n) ? n : 0;
};

const PAID = /^(paid|complete|completed|success|successful|succeeded|confirmed|approved|fulfilled)$/i;
const PENDING = /^(pending|processing|initiated|awaiting.*|unpaid|created|new)$/i;

/** Line items, if the order lists tickets individually. */
function lineItems(order: Raw): Raw[] {
  const list = pick(order, 'items', 'order_items', 'tickets', 'ticket_items', 'line_items', 'attendees');
  return Array.isArray(list) ? (list.filter((item) => item && typeof item === 'object') as Raw[]) : [];
}

export function normalizeOrder(order: Raw): ChaleOrder {
  const items = lineItems(order);
  const itemTickets = items.map((item) => text(pick(item, 'ticket.name', 'ticket_type.name', 'ticket_name', 'ticket_type', 'name', 'title'))).filter(Boolean);
  const itemQuantity = items.reduce((sum, item) => sum + (number(pick(item, 'quantity', 'qty')) || 1), 0);

  const status = text(pick(order, 'payment_status', 'status', 'state', 'payment.status'));
  const firstName = text(pick(order, 'first_name', 'customer.first_name', 'user.first_name'));
  const lastName = text(pick(order, 'last_name', 'customer.last_name', 'user.last_name'));

  return {
    id: text(pick(order, 'id', 'order_id', 'uuid', 'reference', 'order_number')) ?? crypto.randomUUID(),
    reference: text(pick(order, 'reference', 'order_number', 'order_no', 'code', 'ref', 'transaction_reference', 'transaction_id')),
    buyerName:
      text(pick(order, 'customer_name', 'buyer_name', 'full_name', 'name', 'customer.name', 'buyer.name', 'user.name')) ??
      ([firstName, lastName].filter(Boolean).join(' ') || null),
    email: text(pick(order, 'email', 'customer_email', 'buyer_email', 'customer.email', 'buyer.email', 'user.email')),
    phone: text(pick(order, 'phone', 'phone_number', 'customer_phone', 'msisdn', 'mobile', 'customer.phone', 'buyer.phone', 'user.phone')),
    ticket:
      text(pick(order, 'ticket_name', 'ticket.name', 'ticket_type.name', 'ticket_type', 'ticket_category', 'package.name')) ??
      ([...new Set(itemTickets)].join(', ') || null),
    quantity: number(pick(order, 'quantity', 'qty', 'tickets_count', 'ticket_count', 'number_of_tickets')) || itemQuantity || 1,
    amount: number(pick(order, 'total', 'total_amount', 'amount', 'grand_total', 'amount_paid', 'total_price', 'price')),
    currency: text(pick(order, 'currency', 'currency_code')) ?? 'GHS',
    status,
    paid: status ? PAID.test(status) : Boolean(pick(order, 'paid_at', 'is_paid')),
    createdAt: text(pick(order, 'paid_at', 'created_at', 'createdAt', 'date', 'ordered_at')),
    raw: order,
  };
}

export function summarize(orders: ChaleOrder[]): ChaleSummary {
  const paid = orders.filter((order) => order.paid);
  const byTicket = new Map<string, { ticket: string; orders: number; tickets: number; revenue: number }>();
  for (const order of paid) {
    const name = order.ticket ?? 'Unspecified';
    const row = byTicket.get(name) ?? { ticket: name, orders: 0, tickets: 0, revenue: 0 };
    row.orders += 1;
    row.tickets += order.quantity;
    row.revenue += order.amount;
    byTicket.set(name, row);
  }
  return {
    orders: orders.length,
    paidOrders: paid.length,
    ticketsSold: paid.reduce((sum, order) => sum + order.quantity, 0),
    revenue: paid.reduce((sum, order) => sum + order.amount, 0),
    pendingOrders: orders.filter((order) => !order.paid && order.status && PENDING.test(order.status)).length,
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
  const orders = raw.map(normalizeOrder).sort((a, b) => String(b.createdAt ?? '').localeCompare(String(a.createdAt ?? '')));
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
