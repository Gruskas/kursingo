import HomePageClient, { type ClientHomeCache } from '@/components/HomePageClient';
import { fetchApiServer } from '@/lib/seo';
import type { ActivityListResponse, CategorySummary } from '@/lib/types';

export const dynamic = 'force-dynamic';

export default async function HomePage() {
  const [categories, list] = await Promise.all([
    fetchApiServer<CategorySummary[]>('/api/v1/categories', { revalidate: 60 }),
    fetchApiServer<ActivityListResponse>('/api/v1/activities?per_page=24', {
      revalidate: 30,
    }),
  ]);

  const initialData: ClientHomeCache | null =
    categories && list
      ? {
          categories,
          activities: list.items,
          availableCities: list.available_cities,
          totalActivities: list.total,
        }
      : null;

  return <HomePageClient initialData={initialData} />;
}
