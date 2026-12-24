import type { MetadataRoute } from 'next';

import { fetchApiServer, getSiteUrl } from '@/lib/seo';
import type { ActivityListResponse } from '@/lib/types';

export const dynamic = 'force-dynamic';

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const siteUrl = getSiteUrl();
  const now = new Date();

  const entries: MetadataRoute.Sitemap = [
    {
      url: `${siteUrl}/`,
      lastModified: now,
      changeFrequency: 'daily',
      priority: 1,
    },
    {
      url: `${siteUrl}/szukaj`,
      lastModified: now,
      changeFrequency: 'daily',
      priority: 0.9,
    },
    {
      url: `${siteUrl}/dla-organizatorow`,
      lastModified: now,
      changeFrequency: 'weekly',
      priority: 0.8,
    },
  ];

  const list = await fetchApiServer<ActivityListResponse>('/api/v1/activities?per_page=100');
  if (list?.items?.length) {
    const seenOrganizers = new Set<string>();
    for (const activity of list.items) {
      entries.push({
        url: `${siteUrl}/zajecia/${encodeURIComponent(activity.slug)}`,
        lastModified: now,
        changeFrequency: 'weekly',
        priority: 0.8,
      });
      if (activity.organizer_slug && !seenOrganizers.has(activity.organizer_slug)) {
        seenOrganizers.add(activity.organizer_slug);
        entries.push({
          url: `${siteUrl}/organizator/${encodeURIComponent(activity.organizer_slug)}`,
          lastModified: now,
          changeFrequency: 'weekly',
          priority: 0.7,
        });
      }
    }
  }

  return entries;
}
