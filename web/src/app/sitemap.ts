import type { MetadataRoute } from 'next';

import { fetchApiServer, getSiteUrl } from '@/lib/seo';
import type { ActivityListResponse } from '@/lib/types';

export const dynamic = 'force-dynamic';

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
  ];

  const MAX_SITEMAP_PAGES = 100;
  const seenOrganizers = new Set<string>();

  for (let page = 1; page <= MAX_SITEMAP_PAGES; page += 1) {
    const list = await fetchApiServer<ActivityListResponse>(
      `/api/v1/activities?per_page=48&page=${page}`,
      { revalidate: 300 },
    );
    if (!list?.items?.length) break;

    for (const activity of list.items) {
      entries.push({
        url: `${siteUrl}/zajecia/${encodeURIComponent(activity.slug)}`,
        changeFrequency: 'weekly',
        priority: 0.8,
      });
      if (activity.organizer_slug && !seenOrganizers.has(activity.organizer_slug)) {
        seenOrganizers.add(activity.organizer_slug);
        entries.push({
          url: `${siteUrl}/organizator/${encodeURIComponent(activity.organizer_slug)}`,
          changeFrequency: 'weekly',
          priority: 0.7,
        });
      }
    }

    if (page >= list.total_pages) break;
  }

  return entries;
}
