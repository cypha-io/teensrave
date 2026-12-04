import type { Metadata } from 'next';
import JsonLd from '@/components/JsonLd';
import { pageMetadata, SITE_NAME, SITE_URL, breadcrumbSchema } from '@/lib/seo';
import EventFacts from '@/components/EventFacts';
import PageHero from '@/components/PageHero';
import TicketOptions from '@/components/TicketOptions';
import { getSiteEvent, getTicketPasses } from '@/lib/site-event';

export async function generateMetadata(): Promise<Metadata> {
  const event = await getSiteEvent();
  return pageMetadata({
    title: 'Events & Tickets',
    description: `Find upcoming TeensRave events and get your tickets for ${event.name}, ${event.date} at ${event.venue}.`,
    path: '/events',
  });
}

export const revalidate = 60;

/** "11:00 AM - 10:00 PM" + "2026-12-29" → ISO start/end in Accra time (UTC+0). */
function eventTimes(isoDate: string, label: string) {
  const times = [...label.matchAll(/(\d{1,2})(?::(\d{2}))?\s*(AM|PM)/gi)].map(([, h, m, half]) => {
    const hour = (Number(h) % 12) + (half.toUpperCase() === 'PM' ? 12 : 0);
    return `${String(hour).padStart(2, '0')}:${m ?? '00'}:00+00:00`;
  });
  return {
    startDate: times[0] ? `${isoDate}T${times[0]}` : isoDate,
    endDate: times[1] ? `${isoDate}T${times[1]}` : undefined,
  };
}

export default async function EventsPage() {
  const [event, passes] = await Promise.all([getSiteEvent(), getTicketPasses()]);

  const eventSchema = event.isoDate && {
    '@context': 'https://schema.org',
    '@type': 'Event',
    name: event.name,
    ...eventTimes(event.isoDate, event.time),
    eventStatus: 'https://schema.org/EventScheduled',
    eventAttendanceMode: 'https://schema.org/OfflineEventAttendanceMode',
    location: { '@type': 'Place', name: event.venue, address: { '@type': 'PostalAddress', addressLocality: 'Accra', addressCountry: 'GH' } },
    image: [`${SITE_URL}/3.jpg`, `${SITE_URL}/opengraph-image`],
    description: `${event.name} is ${SITE_NAME}'s festival of music, art and culture for teens, live at ${event.venue}, Accra, on ${event.date}.`,
    organizer: { '@type': 'Organization', name: SITE_NAME, url: SITE_URL },
    performer: { '@type': 'PerformingGroup', name: `${SITE_NAME} artists and DJs` },
    offers: passes.flatMap((pass) =>
      pass.tiers.map(({ tier, amount }) => ({
        '@type': 'Offer',
        name: `${pass.name} - ${tier}`,
        price: amount,
        priceCurrency: 'GHS',
        availability: 'https://schema.org/InStock',
        url: event.ticketUrl,
        validFrom: '2026-11-01',
      }))
    ),
  };

  return (
    <>
      <JsonLd data={breadcrumbSchema('Events & Tickets', '/events')} />
      {eventSchema && <JsonLd data={eventSchema} />}
      <PageHero
        eyebrow={event.name}
        title="Events &"
        outline="Tickets"
        image="/3.jpg"
        cta={{ label: 'Choose Your Ticket', href: '#tickets' }}
      />
      <section className="w-full bg-gradient-to-r from-green-600 via-emerald-500 to-teal-500">
        <EventFacts className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8" />
      </section>
      <TicketOptions passes={passes} ticketUrl={event.ticketUrl} />
    </>
  );
}
