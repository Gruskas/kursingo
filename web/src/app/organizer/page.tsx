import type { Metadata } from 'next';

import OrganizerPageClient from '@/components/organizer/OrganizerPageClient';

export const metadata: Metadata = {
  title: 'Panel organizatora — Kursingo',
};

export default function Page() {
  return <OrganizerPageClient />;
}
