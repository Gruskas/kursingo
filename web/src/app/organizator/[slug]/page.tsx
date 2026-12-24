import { cache } from 'react';
import type { Metadata } from 'next';

import OrganizerPublicProfileClient from '@/components/organizer/OrganizerPublicProfileClient';
import { fetchApiServer, getSiteUrl, safeJsonLd, toAbsoluteUrl } from '@/lib/seo';
import type { PublicOrganizerProfile } from '@/lib/types';

const getOrganizer = cache(
  async (slug: string): Promise<PublicOrganizerProfile | null> =>
    fetchApiServer<PublicOrganizerProfile>(
      `/api/v1/organizers/${encodeURIComponent(slug)}`,
    ),
);

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const profile = await getOrganizer(slug);
  if (!profile) return { title: 'Organizator — Kursingo' };

  const title = `${profile.display_name} — Organizator w Kursingo`;
  const description =
    profile.bio ??
    `Zajęcia, kursy i warsztaty prowadzone przez ${profile.display_name}.`;
  const canonical = `/organizator/${encodeURIComponent(slug)}`;
  const ogImage = toAbsoluteUrl(profile.banner_image_url ?? profile.avatar_url);

  return {
    title,
    description,
    alternates: { canonical },
    openGraph: {
      type: 'website',
      title,
      description,
      url: canonical,
      images: ogImage ? [{ url: ogImage, alt: profile.display_name }] : undefined,
    },
    twitter: {
      card: 'summary_large_image',
      title,
      description,
      images: ogImage ? [ogImage] : undefined,
    },
  };
}

export default async function Page({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const profile = await getOrganizer(slug);

  const jsonLd = profile
    ? (() => {
        const siteUrl = getSiteUrl();
        const url = `${siteUrl}/organizator/${encodeURIComponent(profile.slug)}`;
        const logo = toAbsoluteUrl(profile.avatar_url);
        const schema: Record<string, unknown> = {
          '@context': 'https://schema.org',
          '@type': 'Organization',
          name: profile.display_name,
          description:
            profile.bio ??
            `Zajęcia, kursy i warsztaty prowadzone przez ${profile.display_name}.`,
          url,
        };
        if (logo) schema.logo = logo;
        if (profile.city) {
          schema.address = {
            '@type': 'PostalAddress',
            addressLocality: profile.city,
            addressCountry: 'PL',
          };
        }
        if (profile.reviews_count > 0 && profile.average_rating !== null) {
          schema.aggregateRating = {
            '@type': 'AggregateRating',
            ratingValue: Number(profile.average_rating.toFixed(1)),
            reviewCount: profile.reviews_count,
          };
        }
        return schema;
      })()
    : null;

  return (
    <>
      {jsonLd ? (
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: safeJsonLd(jsonLd) }}
        />
      ) : null}
      <OrganizerPublicProfileClient />
    </>
  );
}
