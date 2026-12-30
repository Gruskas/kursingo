import type { MetadataRoute } from 'next';

import { fetchApiServer, getSiteUrl } from '@/lib/seo';

export const dynamic = 'force-dynamic';

interface SitemapApiResponse {
  activity_slugs: string[];
  organizer_slugs: string[];
}

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const siteUrl = getSiteUrl();

  const entries: MetadataRoute.Sitemap = [
    {
      url: `${siteUrl}/`,
      changeFrequency: 'daily',
      priority: 1,
    },
    {
      url: `${siteUrl}/szukaj`,
      changeFrequency: 'daily',
      priority: 0.9,
    },
    {
      url: `${siteUrl}/dla-organizatorow`,
      changeFrequency: 'weekly',
      priority: 0.8,
    },
    {
      url: `${siteUrl}/regulamin`,
      changeFrequency: 'monthly',
      priority: 0.4,
    },
    {
      url: `${siteUrl}/polityka-prywatnosci`,
      changeFrequency: 'monthly',
      priority: 0.4,
    },
    {
      url: `${siteUrl}/polityka-zwrotow`,
      changeFrequency: 'monthly',
      priority: 0.4,
    },
  ];

  const data = await fetchApiServer<SitemapApiResponse>('/api/v1/sitemap', {
    revalidate: 300,
  });

  if (data) {
    for (const slug of data.activity_slugs) {
      entries.push({
        url: `${siteUrl}/zajecia/${encodeURIComponent(slug)}`,
        changeFrequency: 'weekly',
        priority: 0.8,
      });
    }
    for (const slug of data.organizer_slugs) {
      entries.push({
        url: `${siteUrl}/organizator/${encodeURIComponent(slug)}`,
        changeFrequency: 'weekly',
        priority: 0.7,
      });
    }
  }

  return entries;
}
