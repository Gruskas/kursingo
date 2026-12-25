'use client';

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from 'react';

interface ThemeBridge {
  isDark: () => boolean;
  toggle: (
    el: HTMLElement | null,
    fallbackX?: number,
    fallbackY?: number,
  ) => boolean;
}

declare global {
  interface Window {
    __kursingoTheme?: ThemeBridge;
  }
}

interface ThemeContextValue {
  isDark: boolean;
  toggleFrom: (el: HTMLElement | null, x: number, y: number) => void;
}

const ThemeContext = createContext<ThemeContextValue | null>(null);

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const [isDark, setIsDark] = useState(false);

  useEffect(() => {
    const dark =
      window.__kursingoTheme?.isDark() ??
      document.documentElement.classList.contains('dark');
    setIsDark(dark);
  }, []);

  const toggleFrom = useCallback(
    (el: HTMLElement | null, x: number, y: number) => {
      const next = window.__kursingoTheme?.toggle(el, x, y);
      setIsDark(
        typeof next === 'boolean'
          ? next
          : document.documentElement.classList.contains('dark'),
      );
    },
    [],
  );

  const value = useMemo(() => ({ isDark, toggleFrom }), [isDark, toggleFrom]);

  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme(): ThemeContextValue {
  const context = useContext(ThemeContext);
  if (!context) {
    throw new Error('useTheme must be used inside ThemeProvider');
  }
  return context;
}

