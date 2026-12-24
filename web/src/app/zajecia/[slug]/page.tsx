import { cache } from 'react';
import type { Metadata } from 'next';
import { notFound } from 'next/navigation';

import ActivityDetailPageClient from '@/components/activity/ActivityDetailPageClient';
import { fetchApiServer, getSiteUrl, safeJsonLd, toAbsoluteUrl } from '@/lib/seo';
import type { ActivityDetail } from '@/lib/types';

const getActivity = cache(async (slug: string): Promise<ActivityDetail | null> =>
  fetchApiServer<ActivityDetail>(`/api/v1/activities/${encodeURIComponent(slug)}`),
);

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const activity = await getActivity(slug);
  if (!activity) return { title: 'Zajęcia — Kursingo' };

  const title = `${activity.title} — Kursingo`;
  const description = activity.summary;
  const canonical = `/zajecia/${encodeURIComponent(slug)}`;
  const ogImage = toAbsoluteUrl(activity.cover_image_url);

  return {
    title,
    description,
    alternates: { canonical },
    openGraph: {
      type: 'website',
      title,
      description,
      url: canonical,
      images: ogImage ? [{ url: ogImage, alt: activity.title }] : undefined,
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
  const activity = await getActivity(slug);
  if (!activity) notFound();

  const hasOpenSeats = activity.groups.some((group) =>
    group.upcoming_sessions.some((session) => session.seats_left > 0),
  );

  const jsonLd = (() => {
    const siteUrl = getSiteUrl();
    const url = `${siteUrl}/zajecia/${encodeURIComponent(activity.slug)}`;
    const image = toAbsoluteUrl(activity.cover_image_url);
    const schema: Record<string, unknown> = {
      '@context': 'https://schema.org',
      '@type': 'Course',
      name: activity.title,
      description: activity.summary,
      url,
      provider: {
        '@type': 'Organization',
        name: activity.organizer.display_name,
        url: `${siteUrl}/organizator/${encodeURIComponent(activity.organizer.slug)}`,
      },
      offers: {
        '@type': 'Offer',
        price: (activity.price_minor / 100).toFixed(2),
        priceCurrency: activity.currency,
        availability: hasOpenSeats
          ? 'https://schema.org/InStock'
          : 'https://schema.org/SoldOut',
        url,
      },
    };
    if (image) schema.image = image;
    if (
      activity.reviews_count != null &&
      activity.reviews_count > 0 &&
      activity.average_rating != null
    ) {
      schema.aggregateRating = {
        '@type': 'AggregateRating',
        ratingValue: Number(activity.average_rating.toFixed(1)),
        reviewCount: activity.reviews_count,
      };
    }
    return schema;
  })();

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: safeJsonLd(jsonLd) }}
      />
      <ActivityDetailPageClient initialDetail={activity} />
    </>
  );
}
