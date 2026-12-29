'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { ExternalLink, RefreshCw } from 'lucide-react';
import ResourceManager, { money, PageTitle, Pill, Tile } from '@/components/admin/ResourceManager';

// Online tickets are sold by Chale; this page reads their orders API through /api/admin/chale/orders.
// Complimentary guests live in our own ticket_sales table and are listed with the orders, but never counted as sales.
const tabs = ['Overview', 'Orders', 'Ticket Types'] as const;
const REFRESH_MS = 60_000;

// One Chale order, field for field (see lib/chale.ts).
type Order = {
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

type Summary = {
  orders: number;
  paidOrders: number;
  ticketsSold: number;
  revenue: number;
  pendingOrders: number;
  byTicket: { ticket: string; orders: number; tickets: number; revenue: number }[];
};

type Data = { orders: Order[]; summary: Summary; total: number; fetchedAt: string; eventId: string };

const formatDate = (value: string | null) => {
  if (!value) return '—';
  const date = new Date(value.includes('T') ? value : value.replace(' ', 'T'));
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
};

function useChaleOrders() {
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const load = useCallback(async (fresh = false) => {
    setLoading(true);
    try {
      const response = await fetch(`/api/admin/chale/orders${fresh ? '?fresh=1' : ''}`, { cache: 'no-store' });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(body.error || 'Ticket orders could not be loaded.');
      setData(body);
      setError('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Ticket orders could not be loaded.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void Promise.resolve().then(() => load());
    // Chale has no push updates, so refresh while the page is open and visible.
    const timer = setInterval(() => document.visibilityState === 'visible' && load(), REFRESH_MS);
    return () => clearInterval(timer);
  }, [load]);

  return { data, error, loading, refresh: () => load(true) };
}

type TicketType = { id: number; name: string; tier: string };
type Sale = { id: number; receiptCode: string | null; ticketTypeId: number; buyerName: string; buyerEmail: string | null; buyerPhone: string | null; quantity: number; channel: string; status: string };

function useGuests() {
  const [guests, setGuests] = useState<Order[]>([]);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    try {
      const [sales, types] = await Promise.all(
        ['ticket-sales', 'ticket-types'].map(async (resource) => {
          const response = await fetch(`/api/admin/resources/${resource}`, { cache: 'no-store' });
          if (!response.ok) throw new Error();
          return (await response.json()).rows;
        })
      );
      const tiers = new Map((types as TicketType[]).map((type) => [type.id, `${type.name} (${type.tier})`]));
      setGuests(
        (sales as Sale[])
          .filter((sale) => sale.channel === 'Complimentary' && sale.status === 'paid')
          .map((sale) => ({
            orderId: sale.receiptCode ?? `ORD-GUEST-${String(sale.id).padStart(8, '0')}`,
            customerName: sale.buyerName,
            customerEmail: sale.buyerEmail,
            customerPhone: sale.buyerPhone,
            ticketType: tiers.get(sale.ticketTypeId) ?? null,
            quantity: sale.quantity,
            unitPrice: 0,
            discount: 0,
            amountPaid: 0,
            status: 'Confirmed',
            paymentStatus: 'Complimentary',
            datePaid: null,
            ticketLink: null,
            paid: false,
          }))
      );
      setError('');
    } catch {
      setError('Complimentary guests could not be loaded.');
    }
  }, []);

  useEffect(() => {
    void Promise.resolve().then(() => load());
    const timer = setInterval(() => document.visibilityState === 'visible' && load(), REFRESH_MS);
    return () => clearInterval(timer);
  }, [load]);

  return { guests, error, refresh: load };
}

function SourceBar({ data, loading, refresh }: { data: Data | null; loading: boolean; refresh: () => void }) {
  return (
    <div className="mb-4 flex flex-wrap items-center justify-between gap-3 text-sm text-neutral-400">
      <p>
        Online sales from{' '}
        <a href={`https://app.chaleapp.org/checkout/${data?.eventId ?? '259'}`} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 font-semibold text-green-400 hover:text-green-300">
          Chale <ExternalLink className="h-3 w-3" />
        </a>
        {data && <> · updated {formatDate(data.fetchedAt)}</>}
      </p>
      <button
        type="button"
        onClick={refresh}
        disabled={loading}
        className="inline-flex items-center gap-2 rounded-full border border-white/15 px-4 py-2 font-semibold text-white hover:bg-white/10 disabled:opacity-50"
      >
        <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} /> Refresh
      </button>
    </div>
  );
}

function Overview({ data }: { data: Data }) {
  const { summary } = data;
  return (
    <>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Tile label="Tickets sold" value={summary.ticketsSold.toLocaleString()} detail={`${summary.paidOrders} paid orders`} />
        <Tile label="Revenue" value={money(summary.revenue)} detail="Paid orders only" />
        <Tile label="All orders" value={summary.orders.toLocaleString()} detail="Including unpaid" />
        <Tile label="Pending orders" value={summary.pendingOrders.toLocaleString()} detail="Awaiting payment" />
      </div>

      <div className="mt-4 overflow-x-auto rounded-[2rem] border border-white/10 bg-white/5">
        <table className="w-full text-left text-sm">
          <thead>
            <tr className="border-b border-white/10 text-xs font-semibold text-neutral-400">
              {['Ticket', 'Paid orders', 'Tickets sold', 'Revenue'].map((heading) => (
                <th key={heading} className="px-5 py-3 whitespace-nowrap">{heading}</th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-white/10 text-neutral-200">
            {summary.byTicket.map((row) => (
              <tr key={row.ticket}>
                <td className="px-5 py-3 font-semibold whitespace-nowrap text-white">{row.ticket}</td>
                <td className="px-5 py-3">{row.orders.toLocaleString()}</td>
                <td className="px-5 py-3">{row.tickets.toLocaleString()}</td>
                <td className="px-5 py-3">{money(row.revenue)}</td>
              </tr>
            ))}
          </tbody>
          {summary.byTicket.length > 1 && (
            <tfoot>
              <tr className="border-t border-white/10 font-semibold text-white">
                <td className="px-5 py-3">Total</td>
                <td className="px-5 py-3">{summary.paidOrders.toLocaleString()}</td>
                <td className="px-5 py-3">{summary.ticketsSold.toLocaleString()}</td>
                <td className="px-5 py-3">{money(summary.revenue)}</td>
              </tr>
            </tfoot>
          )}
        </table>
        {summary.byTicket.length === 0 && <p className="px-5 py-12 text-center text-sm text-neutral-400">No paid orders on Chale yet.</p>}
      </div>
    </>
  );
}

const columns: { label: string; cell: (order: Order) => React.ReactNode; className?: string }[] = [
  { label: 'Order ID', cell: (o) => o.orderId, className: 'font-mono text-xs' },
  { label: 'Customer', cell: (o) => o.customerName ?? '—', className: 'font-semibold text-white' },
  { label: 'Email', cell: (o) => o.customerEmail ?? '—' },
  { label: 'Phone', cell: (o) => o.customerPhone ?? '—' },
  { label: 'Ticket type', cell: (o) => o.ticketType ?? '—' },
  { label: 'Qty', cell: (o) => o.quantity },
  { label: 'Unit price', cell: (o) => money(o.unitPrice) },
  { label: 'Discount', cell: (o) => money(o.discount) },
  { label: 'Amount paid', cell: (o) => money(o.amountPaid), className: 'font-semibold text-white' },
  { label: 'Status', cell: (o) => (o.status ? <Pill value={o.status} /> : '—') },
  { label: 'Payment', cell: (o) => (o.paymentStatus ? <Pill value={o.paymentStatus.toLowerCase()} /> : '—') },
  { label: 'Date paid', cell: (o) => formatDate(o.datePaid) },
  {
    label: 'Ticket link',
    cell: (o) =>
      o.ticketLink ? (
        <a
          href={o.ticketLink}
          target="_blank"
          rel="noopener noreferrer"
          aria-label={`Download ticket for ${o.customerName ?? o.orderId}`}
          className="inline-flex items-center gap-1 font-semibold text-green-400 hover:text-green-300"
        >
          Download ticket <ExternalLink className="h-3 w-3" />
        </a>
      ) : (
        '—'
      ),
  },
];

function Orders({ data, guests }: { data: Data | null; guests: Order[] }) {
  const orders = useMemo(() => [...guests, ...(data?.orders ?? [])], [data, guests]);
  const total = guests.length + (data?.total ?? 0);
  const [query, setQuery] = useState('');
  const [status, setStatus] = useState('all');
  const [ticketType, setTicketType] = useState('all');

  const unique = (values: (string | null)[]) => [...new Set(values.filter(Boolean))] as string[];
  const statuses = useMemo(() => unique(orders.map((order) => order.paymentStatus)), [orders]);
  const ticketTypes = useMemo(() => unique(orders.map((order) => order.ticketType)), [orders]);
  const visible = useMemo(() => {
    const term = query.trim().toLowerCase();
    return orders.filter(
      (order) =>
        (status === 'all' || order.paymentStatus === status) &&
        (ticketType === 'all' || order.ticketType === ticketType) &&
        (!term || [order.orderId, order.customerName, order.customerEmail, order.customerPhone].some((value) => value?.toLowerCase().includes(term)))
    );
  }, [orders, query, status, ticketType]);

  const selectClass = 'rounded-full border border-white/15 bg-white/5 px-4 py-2 text-sm text-white focus:border-green-500 focus:outline-none';

  return (
    <>
      <div className="mb-4 flex flex-wrap gap-3">
        <input
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search name, email, phone or order ID"
          aria-label="Search orders"
          className="min-w-0 flex-1 rounded-full border border-white/15 bg-white/5 px-4 py-2 text-sm text-white placeholder-neutral-500 focus:border-green-500 focus:outline-none"
        />
        <select value={ticketType} onChange={(e) => setTicketType(e.target.value)} aria-label="Filter by ticket type" className={selectClass}>
          <option value="all">All ticket types</option>
          {ticketTypes.map((value) => (
            <option key={value} value={value}>{value}</option>
          ))}
        </select>
        <select value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Filter by payment status" className={selectClass}>
          <option value="all">All payment statuses</option>
          {statuses.map((value) => (
            <option key={value} value={value}>{value}</option>
          ))}
        </select>
      </div>

      <div className="overflow-x-auto rounded-[2rem] border border-white/10 bg-white/5">
        <table className="w-full text-left text-sm">
          <thead>
            <tr className="border-b border-white/10 text-xs font-semibold text-neutral-400">
              {columns.map((column) => (
                <th key={column.label} className="px-5 py-3 whitespace-nowrap">{column.label}</th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-white/10 text-neutral-200">
            {visible.map((order) => (
              <tr key={order.orderId}>
                {columns.map((column) => (
                  <td key={column.label} className={`px-5 py-3 whitespace-nowrap ${column.className ?? ''}`}>{column.cell(order)}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
        {visible.length === 0 && (
          <p className="px-5 py-12 text-center text-sm text-neutral-400">{orders.length === 0 ? 'No orders yet.' : 'No orders match your search.'}</p>
        )}
      </div>
      <p className="mt-3 text-xs text-neutral-400">
        {visible.length.toLocaleString()} of {total.toLocaleString()} orders
        {total > orders.length && ` (latest ${orders.length.toLocaleString()} loaded)`}
      </p>
    </>
  );
}

export default function TicketsPage() {
  const [tab, setTab] = useState<(typeof tabs)[number]>('Overview');
  const { data, error, loading, refresh } = useChaleOrders();
  const { guests, error: guestError, refresh: refreshGuests } = useGuests();

  return (
    <div>
      <PageTitle title="Tickets" />
      <div className="mb-6 flex flex-wrap gap-1" role="tablist">
        {tabs.map((name) => (
          <button
            key={name}
            role="tab"
            aria-selected={tab === name}
            onClick={() => setTab(name)}
            className={`rounded-full px-4 py-2 text-sm font-semibold transition-colors ${
              tab === name ? 'bg-gradient-to-br from-green-600 via-emerald-500 to-teal-500 text-white' : 'text-neutral-400 hover:bg-white/10 hover:text-white'
            }`}
          >
            {name}
          </button>
        ))}
      </div>

      {tab === 'Ticket Types' ? (
        <>
          <p className="mb-4 text-sm text-neutral-400">These are the ticket options and prices shown on the website. Sales happen on Chale.</p>
          <ResourceManager resource="ticket-types" />
        </>
      ) : (
        <>
          <SourceBar data={data} loading={loading} refresh={() => { void refresh(); void refreshGuests(); }} />
          {error && <p role="alert" className="mb-4 rounded-2xl border border-red-500/30 bg-red-500/10 p-4 text-red-300">{error}</p>}
          {guestError && tab === 'Orders' && <p role="alert" className="mb-4 rounded-2xl border border-red-500/30 bg-red-500/10 p-4 text-red-300">{guestError}</p>}
          {!data && !error && <p className="text-neutral-400">Loading orders from Chale…</p>}
          {data && tab === 'Overview' && <Overview data={data} />}
          {(data || guests.length > 0) && tab === 'Orders' && <Orders data={data} guests={guests} />}
        </>
      )}
    </div>
  );
}
