import JsonLd from '@/components/JsonLd';
import type { Metadata } from 'next';
import { pageMetadata, breadcrumbSchema } from '@/lib/seo';
import { Newspaper } from 'lucide-react';
import ComingSoon from '@/components/ComingSoon';
import PageHero from '@/components/PageHero';

export const metadata: Metadata = pageMetadata({
  title: "News",
  description: "The latest TeensRave news: line-up announcements, ticket drops, artist spotlights and behind-the-scenes updates from Ghana's teen music festival.",
  path: "/news",
});

export default function NewsPage() {
  return (
    <>
      <JsonLd data={breadcrumbSchema('News', '/news')} />
      <PageHero compact title="Latest" outline="News" image="/bg.jpg" />
      <ComingSoon
        icon={Newspaper}
        text="Our news section is currently under development. Stay tuned for the latest updates, announcements, and behind-the-scenes content from TeensRave."
      />
    </>
  );
}
