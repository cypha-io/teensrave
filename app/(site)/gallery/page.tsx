import JsonLd from '@/components/JsonLd';
import type { Metadata } from 'next';
import { pageMetadata, breadcrumbSchema } from '@/lib/seo';
import CtaBand from '@/components/CtaBand';
import GallerySection from '@/components/GallerySection';
import PageHero from '@/components/PageHero';

export const metadata: Metadata = pageMetadata({
  title: "Gallery",
  description: "Photos from TeensRave festivals in Accra: the performers, the crowd, the lights and the unforgettable moments from Ghana's biggest teen music event.",
  path: "/gallery",
});
export const revalidate = 60;

export default function GalleryPage() {
  return (
    <>
      <JsonLd data={breadcrumbSchema('Gallery', '/gallery')} />
      <PageHero
        title="The"
        outline="Gallery"
        image="/2.jpg"
        text="Explore the vibrant energy and unforgettable moments from TeensRave events."
        cta={{ label: 'View Photos', href: '#photos' }}
      />
      <GallerySection />
      <CtaBand />
    </>
  );
}
