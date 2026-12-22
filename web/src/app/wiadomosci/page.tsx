import type { Metadata } from 'next';

import ChatPageClient from '@/components/chat/ChatPageClient';

export const metadata: Metadata = {
  title: 'Wiadomości — Kursingo',
};

export default function Page() {
  return <ChatPageClient />;
}
