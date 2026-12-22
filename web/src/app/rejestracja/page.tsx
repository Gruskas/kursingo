import type { Metadata } from 'next';

import RegisterPageClient from '@/components/auth/RegisterPageClient';

export const metadata: Metadata = {
  title: 'Załóż konto — Kursingo',
};

export default function Page() {
  return <RegisterPageClient />;
}
