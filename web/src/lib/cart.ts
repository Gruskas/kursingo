'use client';

import { useCallback, useEffect, useState } from 'react';

import type { CancellationPolicyDto } from './types';

export const CART_STORAGE_KEY = 'kursingo_cart_v1';
const CART_OWNER_KEY = 'kursingo_cart_owner_v1';
const MAX_CART_ITEMS = 25;

export type CartItemKind = 'session' | 'series' | 'pass';

export interface CartItem {
  key: string;
  kind: CartItemKind;
  activityId: string;
  activitySlug: string;
  activityTitle: string;
  organizerName: string;
  organizerSlug: string;
  coverImageUrl: string | null;
  groupId: string;
  groupName: string;
  sessionId: string;
  sessionStartsAt: string;
  sessionEndsAt: string;
  participantId: string;
  participantName: string;
  priceMinor: number;
  currency: string;
  /** Only set for `kind === 'series'`. */
  sessionsCount?: number;
  /** Only set for `kind === 'pass'`. */
  passOfferId?: string;
  passSummary?: string;
  cancellationPolicy?: CancellationPolicyDto;
  freeCancellationHours?: number;
}

let hydrated = false;
let itemsCache: CartItem[] = [];
const listeners = new Set<() => void>();

export function cartItemKey(sessionId: string, participantId: string): string {
  return `${sessionId}:${participantId}`;
}

export function seriesCartItemKey(groupId: string, participantId: string): string {
  return `series:${groupId}:${participantId}`;
}

export function passCartItemKey(
  passOfferId: string,
  participantId: string | null | undefined,
): string {
  return `pass:${passOfferId}:${participantId || 'any'}`;
}

function isFutureIso(iso: string): boolean {
  if (!iso) return true;
  const ts = Date.parse(iso);
  return Number.isNaN(ts) || ts > Date.now();
}

function normalizeStoredEntry(raw: unknown): CartItem | null {
  if (!raw || typeof raw !== 'object') return null;
  const entry = raw as Partial<CartItem>;
  const kind: CartItemKind =
    entry.kind === 'series' || entry.kind === 'pass' ? entry.kind : 'session';
  if (typeof entry.priceMinor !== 'number' || typeof entry.currency !== 'string') {
    return null;
  }

  if (kind === 'session') {
    if (
      typeof entry.sessionId !== 'string' ||
      typeof entry.participantId !== 'string' ||
      typeof entry.activitySlug !== 'string' ||
      !isFutureIso(entry.sessionStartsAt ?? '')
    ) {
      return null;
    }
    return {
      ...(entry as CartItem),
      kind: 'session',
      key: entry.key || cartItemKey(entry.sessionId, entry.participantId),
    };
  }

  if (kind === 'series') {
    if (
      typeof entry.groupId !== 'string' ||
      typeof entry.participantId !== 'string' ||
      typeof entry.activitySlug !== 'string'
    ) {
      return null;
    }
    return {
      ...(entry as CartItem),
      kind: 'series',
      key: entry.key || seriesCartItemKey(entry.groupId, entry.participantId),
    };
  }

  if (typeof entry.passOfferId !== 'string') return null;
  return {
    ...(entry as CartItem),
    kind: 'pass',
    key: entry.key || passCartItemKey(entry.passOfferId, entry.participantId),
  };
}

function readFromStorage(): CartItem[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(CART_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed
      .map(normalizeStoredEntry)
      .filter((entry): entry is CartItem => entry !== null)
      .slice(0, MAX_CART_ITEMS);
  } catch {
    return [];
  }
}

function writeToStorage(next: CartItem[]) {
  itemsCache = next;
  if (typeof window !== 'undefined') {
    try {
      if (next.length === 0) {
        window.localStorage.removeItem(CART_STORAGE_KEY);
      } else {
        window.localStorage.setItem(CART_STORAGE_KEY, JSON.stringify(next));
      }
    } catch {
      // ignore quota failures
    }
  }
  listeners.forEach((listener) => listener());
}

function ensureHydrated() {
  if (hydrated || typeof window === 'undefined') return;
  hydrated = true;
  itemsCache = readFromStorage();
  window.addEventListener('storage', (event) => {
    if (event.key !== CART_STORAGE_KEY) return;
    itemsCache = readFromStorage();
    listeners.forEach((listener) => listener());
  });
}

export function addCartItem(
  input: Omit<CartItem, 'key' | 'kind'> & { kind?: 'session' },
): 'added' | 'duplicate' | 'full' {
  ensureHydrated();
  const key = cartItemKey(input.sessionId, input.participantId);
  if (itemsCache.some((existing) => existing.key === key)) {
    return 'duplicate';
  }
  if (itemsCache.length >= MAX_CART_ITEMS) {
    return 'full';
  }
  writeToStorage([...itemsCache, { ...input, kind: 'session', key }]);
  return 'added';
}

export function addSeriesCartItem(input: {
  activityId: string;
  activitySlug: string;
  activityTitle: string;
  organizerName: string;
  organizerSlug: string;
  coverImageUrl: string | null;
  groupId: string;
  groupName: string;
  participantId: string;
  participantName: string;
  priceMinor: number;
  currency: string;
  sessionsCount: number;
  cancellationPolicy?: CancellationPolicyDto;
  freeCancellationHours?: number;
}): 'added' | 'duplicate' | 'full' {
  ensureHydrated();
  const key = seriesCartItemKey(input.groupId, input.participantId);
  if (itemsCache.some((existing) => existing.key === key)) {
    return 'duplicate';
  }
  if (itemsCache.length >= MAX_CART_ITEMS) {
    return 'full';
  }
  // Remove individual session entries for the same group + participant to avoid checkout conflict.
  const cleaned = itemsCache.filter(
    (item) =>
      !(
        item.kind === 'session' &&
        item.groupId === input.groupId &&
        item.participantId === input.participantId
      ),
  );
  writeToStorage([
    ...cleaned,
    {
      ...input,
      kind: 'series',
      key,
      sessionId: '',
      sessionStartsAt: '',
      sessionEndsAt: '',
    },
  ]);
  return 'added';
}

export function addPassCartItem(input: {
  passOfferId: string;
  passTitle: string;
  passSummary: string;
  activityId?: string | null;
  activitySlug?: string | null;
  organizerName: string;
  organizerSlug: string;
  coverImageUrl?: string | null;
  participantId?: string | null;
  participantName?: string | null;
  priceMinor: number;
  currency: string;
}): 'added' | 'duplicate' | 'full' {
  ensureHydrated();
  const key = passCartItemKey(input.passOfferId, input.participantId);
  if (itemsCache.some((existing) => existing.key === key)) {
    return 'duplicate';
  }
  if (itemsCache.length >= MAX_CART_ITEMS) {
    return 'full';
  }
  writeToStorage([
    ...itemsCache,
    {
      key,
      kind: 'pass',
      activityId: input.activityId ?? '',
      activitySlug: input.activitySlug ?? '',
      activityTitle: input.passTitle,
      organizerName: input.organizerName,
      organizerSlug: input.organizerSlug,
      coverImageUrl: input.coverImageUrl ?? null,
      groupId: '',
      groupName: '',
      sessionId: '',
      sessionStartsAt: '',
      sessionEndsAt: '',
      participantId: input.participantId ?? '',
      participantName: input.participantName ?? '',
      priceMinor: input.priceMinor,
      currency: input.currency,
      passOfferId: input.passOfferId,
      passSummary: input.passSummary,
    },
  ]);
  return 'added';
}

export function removeCartItem(key: string) {
  ensureHydrated();
  const next = itemsCache.filter((item) => item.key !== key);
  if (next.length !== itemsCache.length) {
    writeToStorage(next);
  }
}

export function syncCartOwner(userId: string | null) {
  if (typeof window === 'undefined') return;
  ensureHydrated();
  try {
    const previousOwner = window.localStorage.getItem(CART_OWNER_KEY);
    if (!userId) {
      window.localStorage.removeItem(CART_OWNER_KEY);
      if (itemsCache.length > 0) {
        writeToStorage([]);
      }
      return;
    }
    if (previousOwner && previousOwner !== userId) {
      if (itemsCache.length > 0) {
        writeToStorage([]);
      }
    }
    window.localStorage.setItem(CART_OWNER_KEY, userId);
  } catch {
    // ignore storage failures
  }
}

export function clearCart() {
  ensureHydrated();
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.removeItem(CART_OWNER_KEY);
    } catch {
      // ignore storage failures
    }
  }
  if (itemsCache.length > 0) {
    writeToStorage([]);
  }
}

export function useCart() {
  const [, setTick] = useState(0);
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    ensureHydrated();
    setMounted(true);
    const listener = () => setTick((t) => t + 1);
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  }, []);

  const items = mounted ? itemsCache : [];
  const totalMinor = items.reduce((acc, item) => acc + item.priceMinor, 0);
  const currency = items[0]?.currency ?? 'PLN';

  const hasItem = useCallback(
    (sessionId: string, participantId: string) =>
      mounted &&
      itemsCache.some((item) => item.key === cartItemKey(sessionId, participantId)),
    [mounted],
  );

  const hasSeries = useCallback(
    (groupId: string, participantId: string) =>
      mounted &&
      itemsCache.some((item) => item.key === seriesCartItemKey(groupId, participantId)),
    [mounted],
  );

  const hasPass = useCallback(
    (passOfferId: string, participantId?: string | null) =>
      mounted &&
      itemsCache.some((item) => item.key === passCartItemKey(passOfferId, participantId)),
    [mounted],
  );

  return {
    items,
    count: items.length,
    totalMinor,
    currency,
    mounted,
    hasItem,
    hasSeries,
    hasPass,
    addItem: addCartItem,
    addSeries: addSeriesCartItem,
    addPass: addPassCartItem,
    removeItem: removeCartItem,
    clear: clearCart,
  };
}
