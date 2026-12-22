import type { Metadata } from 'next';

import AccountPageClient from '@/components/account/AccountPageClient';

export const metadata: Metadata = {
  title: 'Moje konto — Kursingo',
};

export default function Page() {
  return <AccountPageClient />;
}
