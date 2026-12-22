import type { Metadata } from 'next';

import ActivityDetailPageClient from '@/components/activity/ActivityDetailPageClient';
import type { ActivityDetail } from '@/lib/types';

const API_ORIGIN = process.env.API_ORIGIN || 'http://127.0.0.1:8080';

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;

  try {
    const response = await fetch(`${API_ORIGIN}/api/v1/activities/${encodeURIComponent(slug)}`, {
      cache: 'no-store',
    });
    if (!response.ok) return { title: 'Zajęcia — Kursingo' };
    const activity = (await response.json()) as ActivityDetail;
    return {
      title: `${activity.title} — Kursingo`,
      description: activity.summary,
    };
  } catch {
    return { title: 'Zajęcia — Kursingo' };
  }
}

export default function Page() {
  return <ActivityDetailPageClient />;
}
