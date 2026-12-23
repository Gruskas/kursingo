'use client';

import { useCallback, useEffect, useState } from 'react';

import { deleteVoid, getJson, postJson } from '@/lib/api';
import type { FavoriteIdsResponse } from '@/lib/types';
import { useAuth } from '@/providers/AuthProvider';

let cachedUserId: string | null = null;
let cachedIds = new Set<string>();
let inflight: Promise<void> | null = null;
const listeners = new Set<() => void>();

function notifyAll() {
  listeners.forEach((fn) => fn());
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

export function useFavorites() {
  const { user, isLoggedIn } = useAuth();
  const [, setTick] = useState(0);

  useEffect(() => {
    const listener = () => setTick((t) => t + 1);
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  }, []);

  useEffect(() => {
    if (!isLoggedIn || !user) {
      if (cachedUserId !== null) {
        cachedUserId = null;
        cachedIds = new Set();
        notifyAll();
      }
      return;
    }
    void ensureLoaded(user.id);
  }, [isLoggedIn, user]);

  const isFavorite = useCallback(
    (activityId: string) => isLoggedIn && cachedIds.has(activityId),
    [isLoggedIn],
  );

  const toggleFavorite = useCallback(
    async (activityId: string): Promise<boolean> => {
      if (!isLoggedIn) return false;
      const wasFav = cachedIds.has(activityId);
      const next = new Set(cachedIds);
      if (wasFav) {
        next.delete(activityId);
      } else {
        next.add(activityId);
      }
      cachedIds = next;
      notifyAll();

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
        notifyAll();
        return wasFav;
      }
    },
    [isLoggedIn],
  );

  return {
    favoriteIds: cachedIds,
    isFavorite,
    toggleFavorite,
  };
}
