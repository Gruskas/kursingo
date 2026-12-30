import type { Metadata } from 'next';

import SearchPageClient from '@/components/SearchPageClient';
import { encodeQuery } from '@/lib/api';
import { fetchApiServer } from '@/lib/seo';
import type { ActivityListResponse, CategorySummary } from '@/lib/types';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Zajęcia i warsztaty — Kursingo',
  description:
    'Wyszukaj zajęcia, kursy i warsztaty w swoim mieście lub online. Filtruj po kategorii, wieku, cenie i dostępności miejsc.',
  alternates: {
    canonical: '/szukaj',
  },
  openGraph: {
    type: 'website',
    title: 'Zajęcia i warsztaty — Kursingo',
    description:
      'Wyszukaj zajęcia, kursy i warsztaty w swoim mieście lub online. Filtruj po kategorii, wieku, cenie i dostępności miejsc.',
    url: '/szukaj',
  },
};

function toUrlSearchParams(
  raw: Record<string, string | string[] | undefined>,
): URLSearchParams {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(raw)) {
    if (typeof value === 'string') {
      params.set(key, value);
    } else if (Array.isArray(value) && typeof value[0] === 'string') {
      params.set(key, value[0]);
    }
  }
  return params;
}

function buildServerApiPath(params: URLSearchParams): string {
  const pairs: Array<[string, string]> = [];
  const q = params.get('q')?.trim();
  const city = params.get('city')?.trim();
  const lat = params.get('lat')?.trim();
  const lon = params.get('lon')?.trim();
  const radius = params.get('radius_km')?.trim();
  const category = params.get('category')?.trim();
  const deliveryMode = params.get('delivery_mode')?.trim();
  const scheduleType = params.get('schedule_type')?.trim();
  const maxPriceRaw = params.get('max_price')?.trim();
  const dayOfWeek = params.get('day_of_week')?.trim();
  const dateFrom = params.get('date_from')?.trim();
  const dateTo = params.get('date_to')?.trim();
  const onlyAvailable = params.get('only_available');
  const sort = params.get('sort')?.trim();
  const age = params.get('age')?.trim();
  const pageRaw = params.get('page');

  if (q) pairs.push(['q', q]);
  if (lat && lon) {
    pairs.push(['lat', lat], ['lon', lon]);
  } else if (city) {
    pairs.push(['city', city]);
  }
  if (radius && ((lat && lon) || city)) pairs.push(['radius_km', radius]);
  if (category) pairs.push(['category', category]);
  if (deliveryMode) pairs.push(['delivery_mode', deliveryMode]);
  if (scheduleType) pairs.push(['schedule_type', scheduleType]);
  if (maxPriceRaw) {
    const num = Number(maxPriceRaw.replace(',', '.'));
    if (Number.isFinite(num) && num >= 0) {
      pairs.push(['max_price_minor', String(Math.round(num * 100))]);
    }
  }
  if (dayOfWeek) pairs.push(['day_of_week', dayOfWeek]);
  if (dateFrom) pairs.push(['date_from', dateFrom]);
  if (dateTo) pairs.push(['date_to', dateTo]);
  if (onlyAvailable === 'true') pairs.push(['only_available', 'true']);
  if (sort) pairs.push(['sort', sort]);
  if (age) pairs.push(['age', age]);

  const pageNum = pageRaw ? Number(pageRaw) : 1;
  const page = Number.isInteger(pageNum) && pageNum > 0 ? pageNum : 1;
  pairs.push(['page', String(page)], ['per_page', '12']);

  return `/api/v1/activities?${encodeQuery(pairs)}`;
}

export default async function Page({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const resolved = await searchParams;
  const urlParams = toUrlSearchParams(resolved);
  const initialQueryKey = urlParams.toString();

  const [initialCategories, initialResponse] = await Promise.all([
    fetchApiServer<CategorySummary[]>('/api/v1/categories', { revalidate: 60 }),
    fetchApiServer<ActivityListResponse>(buildServerApiPath(urlParams)),
  ]);

  return (
    <SearchPageClient
      initialCategories={initialCategories}
      initialResponse={initialResponse}
      initialQueryKey={initialQueryKey}
    />
  );
}
