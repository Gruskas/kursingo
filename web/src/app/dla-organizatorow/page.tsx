import type { Metadata } from 'next';

import { ForOrganizersPageClient } from '@/components/organizer/ForOrganizersPageClient';

export const metadata: Metadata = {
  title: 'Dla organizatorów — Kursingo',
  description:
    'Dowiedz się, jak krok po kroku działa prowadzenie zajęć, kursów i warsztatów na Kursingo. Publikuj oferty, zarządzaj grupami, zapisami i czatami w jednym miejscu.',
};

export default function ForOrganizersPage() {
  return <ForOrganizersPageClient />;
}
