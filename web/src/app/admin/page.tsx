import type { Metadata } from 'next';

import AdminPageClient from '@/components/admin/AdminPageClient';

export const metadata: Metadata = {
  title: 'Panel administratora — Kursingo',
  description: 'Weryfikacja organizatorów, moderacja zajęć, kategorie i zgłoszenia.',
};

export default function Page() {
  return <AdminPageClient />;
}
