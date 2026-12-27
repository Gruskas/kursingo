'use client';

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { usePathname, useRouter } from 'next/navigation';

import { getJson, postJson } from '@/lib/api';
import { clearCart, syncCartOwner } from '@/lib/cart';
import { trCurrent } from '@/lib/i18n';
import type {
  AccountMode,
  AuthUserResponse,
  SessionStatusResponse,
  SwitchModeRequest,
} from '@/lib/types';

const MODE_STORAGE_KEY = 'kursingo_account_mode';
export const SESSION_CLEARED_EVENT = 'kursingo:session-cleared';

function notifySessionCleared() {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new Event(SESSION_CLEARED_EVENT));
  }
}

export interface ModeMotionState {
  phase: 'idle' | 'leaving' | 'entering';
  target: AccountMode | null;
  originPath: string | null;
}

const IDLE_MOTION: ModeMotionState = {
  phase: 'idle',
  target: null,
  originPath: null,
};

export function modeStageClass(
  motion: ModeMotionState,
  currentPath?: string,
): string {
  if (motion.phase === 'idle' || !motion.target) return '';
  if (motion.phase === 'leaving') {
    // Once the destination route mounts, enter immediately on frame 1 (no flicker).
    if (
      currentPath !== undefined &&
      motion.originPath !== null &&
      currentPath !== motion.originPath
    ) {
      return 'mode-stage-enter';
    }
    return 'mode-stage-leave';
  }
  return 'mode-stage-enter';
}

export function modeNavFadeClass(
  motion: ModeMotionState,
  currentPath?: string,
): string {
  if (motion.phase === 'leaving') {
    if (
      currentPath !== undefined &&
      motion.originPath !== null &&
      currentPath !== motion.originPath
    ) {
      return 'mode-nav-fade-in';
    }
    return 'mode-nav-fade-out';
  }
  if (motion.phase === 'entering') return 'mode-nav-fade-in';
  return '';
}

function loadStoredMode(): AccountMode | null {
  try {
    const raw = localStorage.getItem(MODE_STORAGE_KEY);
    return raw === 'customer' || raw === 'organizer' ? raw : null;
  } catch {
    return null;
  }
}

function saveMode(mode: AccountMode) {
  try {
    localStorage.setItem(MODE_STORAGE_KEY, mode);
  } catch {
    // localStorage may be unavailable (private mode); the in-memory mode still works.
  }
}

function clearStoredMode() {
  try {
    localStorage.removeItem(MODE_STORAGE_KEY);
  } catch {
    // ignore
  }
}

function prefersReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return false;
  }
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function waitMs(ms: number): Promise<void> {
  return new Promise((resolve) => {
    window.setTimeout(resolve, ms);
  });
}

export function userHasOrganizerAccess(
  user: AuthUserResponse | null | undefined,
): boolean {
  return Boolean(
    user?.roles.some((role) => role === 'organizer' || role === 'admin'),
  );
}

function userHasModeRole(user: AuthUserResponse, mode: AccountMode): boolean {
  return mode === 'customer'
    ? user.roles.includes('customer')
    : userHasOrganizerAccess(user);
}

export function defaultModeForUser(
  user: AuthUserResponse,
  stored: AccountMode | null,
): AccountMode {
  if (stored === 'organizer' && userHasOrganizerAccess(user)) return 'organizer';
  if (stored === 'customer') return 'customer';
  if (!user.roles.includes('customer') && userHasOrganizerAccess(user)) {
    return 'organizer';
  }
  return 'customer';
}

export interface SwitchModeOptions {
  navigateTo?: string;
}

interface AuthContextValue {
  user: AuthUserResponse | null;
  loaded: boolean;
  mode: AccountMode;
  switchingMode: boolean;
  transitionTarget: AccountMode | null;
  modeMotion: ModeMotionState;
  hasOrganizerAccess: boolean;
  isLoggedIn: boolean;
  isOrganizerMode: boolean;
  setAuthenticatedUser: (user: AuthUserResponse) => void;
  updateUser: (updater: (user: AuthUserResponse) => AuthUserResponse) => void;
  setMode: (mode: AccountMode) => void;
  clearSession: () => void;
  logout: () => Promise<void>;
  switchMode: (target: AccountMode, options?: SwitchModeOptions) => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const pathname = usePathname();

  const [user, setUser] = useState<AuthUserResponse | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [mode, setModeState] = useState<AccountMode>('customer');
  const [switchingMode, setSwitchingMode] = useState(false);
  const [modeMotion, setModeMotion] = useState<ModeMotionState>(IDLE_MOTION);

  const routeWaitRef = useRef<{
    expectedPath: string;
    resolve: () => void;
  } | null>(null);
  const pathnameRef = useRef(pathname);

  useEffect(() => {
    pathnameRef.current = pathname;
    const pending = routeWaitRef.current;
    if (pending && pathname === pending.expectedPath) {
      routeWaitRef.current = null;
      pending.resolve();
    }
  }, [pathname]);

  const setMode = useCallback((next: AccountMode) => {
    setModeState(next);
    saveMode(next);
  }, []);

  const clearSession = useCallback(() => {
    clearCart();
    setUser(null);
    setModeState('customer');
    clearStoredMode();
    notifySessionCleared();
  }, []);

  const setAuthenticatedUser = useCallback(
    (next: AuthUserResponse) => {
      syncCartOwner(next.id);
      const initialMode = defaultModeForUser(next, loadStoredMode());
      setModeState(initialMode);
      saveMode(initialMode);
      setUser((prev) => {
        if (prev && prev.id !== next.id) {
          notifySessionCleared();
        }
        return next;
      });
    },
    [],
  );

  const updateUser = useCallback(
    (updater: (user: AuthUserResponse) => AuthUserResponse) => {
      setUser((current) => (current ? updater(current) : current));
    },
    [],
  );

  const logout = useCallback(async () => {
    try {
      await postJson<undefined, void>('/api/v1/auth/logout');
    } catch {
      // A failed logout still clears the local session.
    }
    clearCart();
    clearSession();
  }, [clearSession]);

  const switchMode = useCallback(
    async (target: AccountMode, options?: SwitchModeOptions) => {
      if (switchingMode) return;
      const currentUser = user;
      if (!currentUser) {
        throw new Error(trCurrent('Wymagane logowanie.', 'Sign-in required.'));
      }

      const navigateTo = options?.navigateTo;
      const normalizedNavPath = navigateTo ? navigateTo.split('?')[0] : null;
      const hasRole = userHasModeRole(currentUser, target);
      const alreadyInTarget = mode === target && hasRole;

      if (alreadyInTarget) {
        if (navigateTo && normalizedNavPath !== pathnameRef.current) {
          router.push(navigateTo);
        }
        return;
      }

      setSwitchingMode(true);

      if (prefersReducedMotion()) {
        try {
          if (!hasRole) {
            const updated = await postJson<SwitchModeRequest, AuthUserResponse>(
              '/api/v1/auth/mode',
              { mode: target },
            );
            setUser(updated);
          }
          setMode(target);
          if (navigateTo && normalizedNavPath !== pathnameRef.current) {
            router.push(navigateTo);
          }
        } finally {
          setSwitchingMode(false);
        }
        return;
      }

      try {
        const originPath = pathnameRef.current;
        // Start sliding pill + leaving content immediately while any API call runs.
        setModeMotion({ phase: 'leaving', target, originPath });

        const apiPromise = hasRole
          ? Promise.resolve<AuthUserResponse | null>(null)
          : postJson<SwitchModeRequest, AuthUserResponse>('/api/v1/auth/mode', {
              mode: target,
            });

        const [, updatedUser] = await Promise.all([waitMs(130), apiPromise]);

        if (updatedUser) {
          setUser(updatedUser);
        }

        const shouldNavigate = Boolean(
          navigateTo &&
            normalizedNavPath &&
            normalizedNavPath !== pathnameRef.current,
        );

        if (shouldNavigate && navigateTo && normalizedNavPath) {
          const routeArrived = new Promise<void>((resolve) => {
            routeWaitRef.current = { expectedPath: normalizedNavPath, resolve };
          });
          setMode(target);
          router.push(navigateTo);
          await Promise.race([routeArrived, waitMs(1200)]);
          routeWaitRef.current = null;
          setModeMotion({ phase: 'entering', target, originPath: null });
        } else {
          if (typeof window !== 'undefined') {
            window.scrollTo({ top: 0, behavior: 'auto' });
          }
          setMode(target);
          setModeMotion({ phase: 'entering', target, originPath: null });
        }

        await waitMs(330);
      } finally {
        routeWaitRef.current = null;
        setModeMotion(IDLE_MOTION);
        setSwitchingMode(false);
      }
    },
    [mode, router, setMode, switchingMode, user],
  );

  useEffect(() => {
    let cancelled = false;

    getJson<SessionStatusResponse>('/api/v1/auth/session')
      .then((payload) => {
        if (cancelled) return;
        if (payload.user) {
          setAuthenticatedUser(payload.user);
        } else {
          clearSession();
        }
      })
      .catch(() => {
        if (!cancelled) clearSession();
      })
      .finally(() => {
        if (!cancelled) setLoaded(true);
      });

    return () => {
      cancelled = true;
    };
  }, [clearSession, setAuthenticatedUser]);

  const value = useMemo<AuthContextValue>(
    () => ({
      user,
      loaded,
      mode,
      switchingMode,
      transitionTarget: modeMotion.target,
      modeMotion,
      hasOrganizerAccess: userHasOrganizerAccess(user),
      isLoggedIn: Boolean(user),
      isOrganizerMode: mode === 'organizer',
      setAuthenticatedUser,
      updateUser,
      setMode,
      clearSession,
      logout,
      switchMode,
    }),
    [
      user,
      loaded,
      mode,
      switchingMode,
      modeMotion,
      setAuthenticatedUser,
      updateUser,
      setMode,
      clearSession,
      logout,
      switchMode,
    ],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used inside AuthProvider');
  }
  return context;
}
