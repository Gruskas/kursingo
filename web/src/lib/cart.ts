'use client';

import { useCallback, useEffect, useState } from 'react';

export const CART_STORAGE_KEY = 'kursingo_cart_v1';
const CART_OWNER_KEY = 'kursingo_cart_owner_v1';
const MAX_CART_ITEMS = 20;

export interface CartItem {
  key: string;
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
}

let hydrated = false;
let itemsCache: CartItem[] = [];
const listeners = new Set<() => void>();

export function cartItemKey(sessionId: string, participantId: string): string {
  return `${sessionId}:${participantId}`;
}

function isFutureIso(iso: string): boolean {
  const ts = Date.parse(iso);
  return Number.isNaN(ts) || ts > Date.now();
}

function readFromStorage(): CartItem[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(CART_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (entry): entry is CartItem =>
          Boolean(entry) &&
          typeof entry === 'object' &&
          typeof (entry as CartItem).sessionId === 'string' &&
          typeof (entry as CartItem).participantId === 'string' &&
          typeof (entry as CartItem).activitySlug === 'string' &&
          typeof (entry as CartItem).priceMinor === 'number' &&
          isFutureIso((entry as CartItem).sessionStartsAt),
      )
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
  input: Omit<CartItem, 'key'>,
): 'added' | 'duplicate' | 'full' {
  ensureHydrated();
  const key = cartItemKey(input.sessionId, input.participantId);
  if (itemsCache.some((existing) => existing.key === key)) {
    return 'duplicate';
  }
  if (itemsCache.length >= MAX_CART_ITEMS) {
    return 'full';
  }
  writeToStorage([...itemsCache, { ...input, key }]);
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
      // Different account signed in on the same browser: clear previous account's cart PII.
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

  return {
    items,
    count: items.length,
    totalMinor,
    currency,
    mounted,
    hasItem,
    addItem: addCartItem,
    removeItem: removeCartItem,
    clear: clearCart,
  };
}
