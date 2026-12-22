import type { Metadata } from 'next';

import LoginPageClient from '@/components/auth/LoginPageClient';

export const metadata: Metadata = {
  title: 'Zaloguj się — Kursingo',
};

export default function Page() {
  return <LoginPageClient />;
}
