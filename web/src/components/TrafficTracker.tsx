'use client';

import { useEffect, useRef } from 'react';
import { usePathname } from 'next/navigation';

import { useAuth } from '@/providers/AuthProvider';

const VISITOR_ID_STORAGE_KEY = 'kursingo_vid';
const HEARTBEAT_INTERVAL_MS = 45_000;
const VISIBILITY_HEARTBEAT_GAP_MS = 30_000;
const DUPLICATE_PAGEVIEW_GUARD_MS = 2_000;

function isExcludedPath(pathname: string): boolean {
  return (
    pathname === '/admin' ||
    pathname.startsWith('/admin/') ||
    pathname.startsWith('/api/') ||
    pathname.startsWith('/_next/') ||
    pathname.startsWith('/uploads/')
  );
}

function generateVisitorId(): string {
  const alphabet = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789_-';
  try {
    const bytes = new Uint8Array(24);
    crypto.getRandomValues(bytes);
    let out = '';
    for (const byte of bytes) {
      out += alphabet[byte % alphabet.length];
    }
    return out;
  } catch {
    return `v_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 14)}`;
  }
}

function getOrCreateVisitorId(fallbackRef: { current: string | null }): string {
  if (fallbackRef.current) return fallbackRef.current;

  try {
    const existing = window.localStorage.getItem(VISITOR_ID_STORAGE_KEY);
    if (existing && /^[a-zA-Z0-9_-]{8,64}$/.test(existing)) {
      fallbackRef.current = existing;
      return existing;
    }
    const created = generateVisitorId();
    window.localStorage.setItem(VISITOR_ID_STORAGE_KEY, created);
    fallbackRef.current = created;
    return created;
  } catch {
    try {
      const existing = window.sessionStorage.getItem(VISITOR_ID_STORAGE_KEY);
      if (existing && /^[a-zA-Z0-9_-]{8,64}$/.test(existing)) {
        fallbackRef.current = existing;
        return existing;
      }
      const created = generateVisitorId();
      window.sessionStorage.setItem(VISITOR_ID_STORAGE_KEY, created);
      fallbackRef.current = created;
      return created;
    } catch {
      const created = generateVisitorId();
      fallbackRef.current = created;
      return created;
    }
  }
}

function sendTrafficEvent(payload: {
  kind: 'pageview' | 'heartbeat';
  path: string;
  referrer?: string;
  visitor_id: string;
}) {
  if (typeof window === 'undefined') return;
  const isWebdriver = Boolean(
    typeof navigator !== 'undefined' &&
      (navigator as Navigator & { webdriver?: boolean }).webdriver,
  );
  const viewportWidth =
    typeof window.innerWidth === 'number' && window.innerWidth > 0
      ? Math.round(window.innerWidth)
      : undefined;

  void fetch('/api/v1/traffic/event', {
    method: 'POST',
    credentials: 'same-origin',
    keepalive: true,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      kind: payload.kind,
      path: payload.path,
      referrer: payload.referrer,
      visitor_id: payload.visitor_id,
      source: 'client',
      is_webdriver: isWebdriver,
      suspected_bot: false,
      viewport_width: viewportWidth,
    }),
  }).catch(() => {
    // Telemetry is best-effort and must never surface errors to visitors.
  });
}

/**
 * Lightweight, privacy-first site traffic & live-presence tracker.
 *
 * - Records human pageviews on initial load and App Router client navigations.
 * - Sends periodic heartbeats while the tab is visible so the admin console can
 *   display accurate "currently browsing" counts and active pages.
 * - Excludes `/admin/*` so administrator activity in the console never skews traffic.
 */
export function TrafficTracker() {
  const pathname = usePathname();
  const auth = useAuth();

  const visitorIdRef = useRef<string | null>(null);
  const hasTrackedInitialRef = useRef(false);
  const lastPageviewRef = useRef<{ path: string; at: number } | null>(null);
  const lastHeartbeatAtRef = useRef<number>(0);
  const prevAuthUserIdRef = useRef<string | null | undefined>(undefined);

  // Track pageviews on route changes.
  useEffect(() => {
    if (!pathname || isExcludedPath(pathname)) return;

    const now = Date.now();
    const last = lastPageviewRef.current;
    if (last && last.path === pathname && now - last.at < DUPLICATE_PAGEVIEW_GUARD_MS) {
      return;
    }
    lastPageviewRef.current = { path: pathname, at: now };
    lastHeartbeatAtRef.current = now;

    const visitorId = getOrCreateVisitorId(visitorIdRef);
    const referrer = !hasTrackedInitialRef.current
      ? document.referrer || undefined
      : undefined;
    hasTrackedInitialRef.current = true;

    sendTrafficEvent({
      kind: 'pageview',
      path: pathname,
      referrer,
      visitor_id: visitorId,
    });
  }, [pathname]);

  // Immediately refresh active-session auth state when the user logs in or logs out.
  useEffect(() => {
    if (!auth.loaded) return;
    const currentUserId = auth.user?.id ?? null;
    if (prevAuthUserIdRef.current === undefined) {
      prevAuthUserIdRef.current = currentUserId;
      return;
    }
    if (prevAuthUserIdRef.current === currentUserId) return;
    prevAuthUserIdRef.current = currentUserId;

    if (!pathname || isExcludedPath(pathname)) return;
    const visitorId = getOrCreateVisitorId(visitorIdRef);
    lastHeartbeatAtRef.current = Date.now();
    sendTrafficEvent({
      kind: 'heartbeat',
      path: pathname,
      visitor_id: visitorId,
    });
  }, [auth.loaded, auth.user?.id, pathname]);

  // Keep live presence fresh while the browser tab stays open and visible.
  useEffect(() => {
    if (!pathname || isExcludedPath(pathname)) return;

    const sendHeartbeat = () => {
      if (document.visibilityState !== 'visible') return;
      const visitorId = getOrCreateVisitorId(visitorIdRef);
      lastHeartbeatAtRef.current = Date.now();
      sendTrafficEvent({
        kind: 'heartbeat',
        path: pathname,
        visitor_id: visitorId,
      });
    };

    const intervalId = window.setInterval(sendHeartbeat, HEARTBEAT_INTERVAL_MS);

    const onVisibilityChange = () => {
      if (
        document.visibilityState === 'visible' &&
        Date.now() - lastHeartbeatAtRef.current >= VISIBILITY_HEARTBEAT_GAP_MS
      ) {
        sendHeartbeat();
      }
    };

    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      window.clearInterval(intervalId);
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, [pathname]);

  return null;
}
