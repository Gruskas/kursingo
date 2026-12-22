import type { Metadata } from 'next';

import SearchPageClient from '@/components/SearchPageClient';

export const metadata: Metadata = {
  title: 'Zajęcia i warsztaty — Kursingo',
};

export default function Page() {
  return <SearchPageClient />;
}
