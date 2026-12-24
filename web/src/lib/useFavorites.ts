'use client';

import { useCallback, useEffect, useState } from 'react';

import { deleteVoid, getJson, postJson } from '@/lib/api';
import type { FavoriteIdsResponse } from '@/lib/types';
import { useAuth } from '@/providers/AuthProvider';

let cachedUserId: string | null = null;
let cachedIds = new Set<string>();
let inflight: Promise<void> | null = null;
const globalListeners = new Set<() => void>();
const itemListeners = new Map<string, Set<() => void>>();

function notifyAll() {
  globalListeners.forEach((fn) => fn());
  itemListeners.forEach((set) => set.forEach((fn) => fn()));
}

function notifyId(activityId: string) {
  globalListeners.forEach((fn) => fn());
  itemListeners.get(activityId)?.forEach((fn) => fn());
}

async function ensureLoaded(userId: string) {
  if (cachedUserId === userId) return;
  if (inflight) {
    await inflight;
    return;
  }
  cachedUserId = userId;
  inflight = getJson<FavoriteIdsResponse>('/api/v1/favorites/ids')
    .then((res) => {
      cachedIds = new Set(res.activity_ids);
      notifyAll();
    })
    .catch(() => {
      cachedUserId = null;
    })
    .finally(() => {
      inflight = null;
    });
  await inflight;
}

async function toggleFavoriteInternal(
  isLoggedIn: boolean,
  activityId: string,
): Promise<boolean> {
  if (!isLoggedIn) return false;
  const wasFav = cachedIds.has(activityId);
  const next = new Set(cachedIds);
  if (wasFav) {
    next.delete(activityId);
  } else {
    next.add(activityId);
  }
  cachedIds = next;
  notifyId(activityId);

  try {
    if (wasFav) {
      await deleteVoid(`/api/v1/favorites/${activityId}`);
    } else {
      await postJson<undefined, void>(`/api/v1/favorites/${activityId}`);
    }
    return !wasFav;
  } catch {
    // Revert optimistic update on failure
    const reverted = new Set(cachedIds);
    if (wasFav) reverted.add(activityId);
    else reverted.delete(activityId);
    cachedIds = reverted;
    notifyId(activityId);
    return wasFav;
  }
}

/** Subscribes only to favorite state changes for a single activity ID (prevents card-grid re-render fan-out). */
export function useIsFavorite(activityId: string) {
  const { user, isLoggedIn } = useAuth();
  const userId = user?.id ?? null;
  const [, setTick] = useState(0);

  useEffect(() => {
    const listener = () => setTick((t) => t + 1);
    let set = itemListeners.get(activityId);
    if (!set) {
      set = new Set();
      itemListeners.set(activityId, set);
    }
    set.add(listener);
    return () => {
      set?.delete(listener);
      if (set && set.size === 0) {
        itemListeners.delete(activityId);
      }
    };
  }, [activityId]);

  useEffect(() => {
    if (!isLoggedIn || !userId) {
      if (cachedUserId !== null) {
        cachedUserId = null;
        cachedIds = new Set();
        notifyAll();
      }
      return;
    }
    void ensureLoaded(userId);
  }, [isLoggedIn, userId]);

  const toggle = useCallback(
    () => toggleFavoriteInternal(isLoggedIn, activityId),
    [isLoggedIn, activityId],
  );

  return {
    isFavorite: isLoggedIn && cachedIds.has(activityId),
    toggleFavorite: toggle,
  };
}

export function useFavorites() {
  const { user, isLoggedIn } = useAuth();
  const userId = user?.id ?? null;
  const [, setTick] = useState(0);

  useEffect(() => {
    const listener = () => setTick((t) => t + 1);
    globalListeners.add(listener);
    return () => {
      globalListeners.delete(listener);
    };
  }, []);

  useEffect(() => {
    if (!isLoggedIn || !userId) {
      if (cachedUserId !== null) {
        cachedUserId = null;
        cachedIds = new Set();
        notifyAll();
      }
      return;
    }
    void ensureLoaded(userId);
  }, [isLoggedIn, userId]);

  const isFavorite = useCallback(
    (activityId: string) => isLoggedIn && cachedIds.has(activityId),
    [isLoggedIn],
  );

  const toggleFavorite = useCallback(
    (activityId: string) => toggleFavoriteInternal(isLoggedIn, activityId),
    [isLoggedIn],
  );

  return {
    isFavorite,
    toggleFavorite,
  };
}
