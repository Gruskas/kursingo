'use client';

import { useEffect, useState } from 'react';

import { getJson } from '@/lib/api';
import type { ChatStreamEvent, ChatUnreadResponse } from '@/lib/types';

type UnreadListener = (count: number) => void;
type EventListener = (event: ChatStreamEvent) => void;

let source: EventSource | null = null;
let pollHandle: number | null = null;
let subscriberCount = 0;
let unreadTotal = 0;
let unreadLoaded = false;
let inFlightUnread: Promise<void> | null = null;

const unreadListeners = new Set<UnreadListener>();
const eventListeners = new Set<EventListener>();

function emitUnread(next: number) {
  unreadTotal = next;
  unreadLoaded = true;
  unreadListeners.forEach((listener) => listener(next));
}

export function setChatUnreadTotal(next: number) {
  if (Number.isFinite(next) && next >= 0) {
    emitUnread(next);
  }
}

function refreshUnread() {
  if (inFlightUnread) return inFlightUnread;
  inFlightUnread = getJson<ChatUnreadResponse>('/api/v1/chat/unread')
    .then((payload) => {
      emitUnread(payload.unread_total);
    })
    .catch(() => {
      // purely informational
    })
    .finally(() => {
      inFlightUnread = null;
    });
  return inFlightUnread;
}

function startStream() {
  if (typeof window === 'undefined') return;
  if (!source) {
    try {
      source = new EventSource('/api/v1/chat/events');
      source.addEventListener('chat', (rawEvent) => {
        let parsed: ChatStreamEvent;
        try {
          parsed = JSON.parse(
            (rawEvent as MessageEvent<string>).data,
          ) as ChatStreamEvent;
        } catch {
          parsed = { kind: 'sync', thread_id: '' };
        }
        // When `/wiadomosci` has an active listener, let the workspace update unread/threads
        // directly from the SSE payload instead of firing a duplicate GET /chat/unread.
        if (eventListeners.size === 0 || parsed.kind === 'sync') {
          void refreshUnread();
        }
        eventListeners.forEach((listener) => listener(parsed));
      });
    } catch {
      source = null;
    }
  }
  if (pollHandle === null) {
    // Slow fallback poll in case SSE drops temporarily
    pollHandle = window.setInterval(() => {
      void refreshUnread();
    }, 60_000);
  }
}

function stopStreamIfIdle() {
  if (subscriberCount > 0) return;
  if (pollHandle !== null) {
    window.clearInterval(pollHandle);
    pollHandle = null;
  }
  if (source) {
    source.close();
    source = null;
  }
  unreadTotal = 0;
  unreadLoaded = false;
}

export function subscribeChatEvents(listener: EventListener): () => void {
  eventListeners.add(listener);
  subscriberCount += 1;
  startStream();

  return () => {
    eventListeners.delete(listener);
    subscriberCount = Math.max(0, subscriberCount - 1);
    stopStreamIfIdle();
  };
}

export function useChatUnread(enabled: boolean): number {
  const [count, setCount] = useState(() => (enabled ? unreadTotal : 0));

  useEffect(() => {
    if (!enabled) {
      setCount(0);
      return;
    }

    const listener: UnreadListener = (next) => setCount(next);
    unreadListeners.add(listener);
    subscriberCount += 1;
    startStream();

    if (unreadLoaded) {
      setCount(unreadTotal);
    } else {
      void refreshUnread();
    }

    return () => {
      unreadListeners.delete(listener);
      subscriberCount = Math.max(0, subscriberCount - 1);
      stopStreamIfIdle();
    };
  }, [enabled]);

  return enabled ? count : 0;
}
