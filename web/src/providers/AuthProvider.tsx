'use client';

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from 'react';

import { getJson, postJson } from '@/lib/api';
import type {
  AccountMode,
  AuthUserResponse,
  SessionStatusResponse,
  SwitchModeRequest,
} from '@/lib/types';

const MODE_STORAGE_KEY = 'kurs_account_mode';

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

interface AuthContextValue {
  user: AuthUserResponse | null;
  loaded: boolean;
  mode: AccountMode;
  switchingMode: boolean;
  hasOrganizerAccess: boolean;
  isLoggedIn: boolean;
  isOrganizerMode: boolean;
  setAuthenticatedUser: (user: AuthUserResponse) => void;
  updateUser: (updater: (user: AuthUserResponse) => AuthUserResponse) => void;
  setMode: (mode: AccountMode) => void;
  clearSession: () => void;
  logout: () => Promise<void>;
  switchMode: (target: AccountMode) => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<AuthUserResponse | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [mode, setModeState] = useState<AccountMode>('customer');
  const [switchingMode, setSwitchingMode] = useState(false);

  const setMode = useCallback((next: AccountMode) => {
    setModeState(next);
    saveMode(next);
  }, []);

  const clearSession = useCallback(() => {
    setUser(null);
    setModeState('customer');
    clearStoredMode();
  }, []);

  const setAuthenticatedUser = useCallback(
    (next: AuthUserResponse) => {
      const initialMode = defaultModeForUser(next, loadStoredMode());
      setModeState(initialMode);
      saveMode(initialMode);
      setUser(next);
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
    clearSession();
  }, [clearSession]);

  const switchMode = useCallback(
    async (target: AccountMode) => {
      if (switchingMode) return;
      const currentUser = user;
      if (!currentUser) {
        throw new Error('Wymagane logowanie.');
      }

      if (userHasModeRole(currentUser, target)) {
        setMode(target);
        return;
      }

      setSwitchingMode(true);
      try {
        const updated = await postJson<SwitchModeRequest, AuthUserResponse>(
          '/api/v1/auth/mode',
          { mode: target },
        );
        setUser(updated);
        setMode(target);
      } finally {
        setSwitchingMode(false);
      }
    },
    [setMode, switchingMode, user],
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
