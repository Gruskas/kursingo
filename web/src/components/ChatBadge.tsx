'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';

import { IconMessage } from '@/components/design-system/icons';
import { getJson } from '@/lib/api';
import { unreadLabel } from '@/lib/format';
import type { ChatUnreadResponse } from '@/lib/types';
import { useAuth } from '@/providers/AuthProvider';

export function ChatBadge({ className = '' }: { className?: string }) {
  const { isLoggedIn } = useAuth();
  const [unread, setUnread] = useState(0);

  useEffect(() => {
    if (!isLoggedIn) {
      setUnread(0);
      return;
    }

    let active = true;
    const refresh = () => {
      getJson<ChatUnreadResponse>('/api/v1/chat/unread')
        .then((payload) => {
          if (active) setUnread(payload.unread_total);
        })
        .catch(() => {
          // The badge is purely informational; failures are ignored.
        });
    };

    refresh();
    const handle = window.setInterval(refresh, 15_000);
    return () => {
      active = false;
      window.clearInterval(handle);
    };
  }, [isLoggedIn]);

  if (!isLoggedIn) return null;

  const base =
    'relative inline-flex h-9 w-9 items-center justify-center rounded-full border border-line bg-surface-subtle/70 text-ink-secondary shadow-xs transition-all duration-200 hover:border-brand-300 hover:bg-surface-subtle hover:text-brand-600 focus-ring';

  return (
    <Link
      href="/wiadomosci"
      aria-label="Wiadomości"
      title="Wiadomości"
      className={`${base} ${className}`.trim()}
    >
      <IconMessage className="h-5 w-5" />
      {unread > 0 ? (
        <span className="absolute -right-1 -top-1 inline-flex min-w-[1.125rem] items-center justify-center rounded-full bg-brand-500 px-1 text-[10px] font-bold leading-[1.125rem] text-white">
          {unreadLabel(unread)}
        </span>
      ) : null}
    </Link>
  );
}
