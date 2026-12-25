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
import { usePathname } from 'next/navigation';

import {
  DEFAULT_LOCALE,
  LOCALE_STORAGE_KEY,
  readStoredLocale,
  routeTitleForPath,
  setCurrentLocale,
  trLocale,
  type Locale,
} from '@/lib/i18n';

interface LocaleContextValue {
  locale: Locale;
  /** Reflects the target locale immediately on click so toggle pills slide without delay. */
  displayLocale: Locale;
  isEn: boolean;
  setLocale: (next: Locale) => void;
  tr: (pl: string, en: string) => string;
}

const LocaleContext = createContext<LocaleContextValue | null>(null);

export function LocaleProvider({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const [locale, setLocaleState] = useState<Locale>(DEFAULT_LOCALE);
  const [displayLocale, setDisplayLocale] = useState<Locale>(DEFAULT_LOCALE);
  const targetLocaleRef = useRef<Locale>(DEFAULT_LOCALE);
  const timersRef = useRef<number[]>([]);
  const rafRef = useRef<number | null>(null);

  const clearScheduled = useCallback(() => {
    for (const timer of timersRef.current) {
      window.clearTimeout(timer);
    }
    timersRef.current = [];
    if (rafRef.current !== null) {
      window.cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
  }, []);

  useEffect(() => {
    const initial = readStoredLocale();
    targetLocaleRef.current = initial;
    setCurrentLocale(initial);
    setLocaleState(initial);
    setDisplayLocale(initial);

    const onStorage = (event: StorageEvent) => {
      if (event.key !== LOCALE_STORAGE_KEY) return;
      const next = event.newValue === 'en' ? 'en' : 'pl';
      targetLocaleRef.current = next;
      setCurrentLocale(next);
      setLocaleState(next);
      setDisplayLocale(next);
    };

    window.addEventListener('storage', onStorage);
    return () => {
      window.removeEventListener('storage', onStorage);
      clearScheduled();
      document.documentElement.classList.remove('locale-leaving', 'locale-entering');
    };
  }, [clearScheduled]);

  useEffect(() => {
    const title = routeTitleForPath(pathname, locale);
    if (title) {
      document.title = title;
    }
  }, [pathname, locale]);

  const setLocale = useCallback(
    (next: Locale) => {
      if (next === targetLocaleRef.current) return;
      targetLocaleRef.current = next;
      setDisplayLocale(next);

      const commit = () => {
        setCurrentLocale(next);
        setLocaleState(next);
      };

      if (typeof document === 'undefined' || typeof window === 'undefined') {
        commit();
        return;
      }

      const reducedMotion =
        window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
      if (reducedMotion) {
        clearScheduled();
        document.documentElement.classList.remove('locale-leaving', 'locale-entering');
        commit();
        return;
      }

      clearScheduled();
      const root = document.documentElement;
      root.classList.remove('locale-entering');
      root.classList.add('locale-leaving');

      const tLeave = window.setTimeout(() => {
        commit();
        rafRef.current = window.requestAnimationFrame(() => {
          rafRef.current = null;
          root.classList.remove('locale-leaving');
          root.classList.add('locale-entering');

          const tEnter = window.setTimeout(() => {
            root.classList.remove('locale-entering');
          }, 300);
          timersRef.current.push(tEnter);
        });
      }, 135);
      timersRef.current.push(tLeave);
    },
    [clearScheduled],
  );

  const tr = useCallback(
    (pl: string, en: string) => trLocale(locale, pl, en),
    [locale],
  );

  const value = useMemo<LocaleContextValue>(
    () => ({
      locale,
      displayLocale,
      isEn: locale === 'en',
      setLocale,
      tr,
    }),
    [locale, displayLocale, setLocale, tr],
  );

  return (
    <LocaleContext.Provider value={value}>{children}</LocaleContext.Provider>
  );
}

export function useLocale(): LocaleContextValue {
  const context = useContext(LocaleContext);
  if (!context) {
    throw new Error('useLocale must be used inside LocaleProvider');
  }
  return context;
}
