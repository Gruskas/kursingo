'use client';

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from 'react';

export type Language = 'pl' | 'en';

const LANGUAGE_STORAGE_KEY = 'kurs_language';

const messages = {
  pl: {
    'nav.categories': 'Kategorie',
    'nav.howItWorks': 'Jak to działa',
    'nav.forOrganizers': 'Dla organizatorów',
    'nav.start': 'Start',
    'nav.studio': 'Studio',
    'nav.bookings': 'Zapisy',
    'nav.catalog': 'Katalog',
    'nav.main': 'Nawigacja główna',
    'nav.openMenu': 'Otwórz menu',
    'nav.closeMenu': 'Zamknij menu',
    'nav.admin': 'Admin',
    'nav.logout': 'Wyloguj',
    'nav.login': 'Zaloguj się',
    'nav.register': 'Załóż konto',
    'language.changeToEnglish': 'Change language to English',
    'language.changeToPolish': 'Zmień język na polski',
    'footer.description':
      'Nowoczesna platforma do odkrywania, rezerwowania i zarządzania zajęciami, kursami oraz warsztatami — stacjonarnie i online.',
    'footer.discover': 'Odkrywaj',
    'footer.allActivities': 'Wszystkie zajęcia',
    'footer.sports': 'Sport i ruch',
    'footer.languages': 'Języki obce',
    'footer.music': 'Muzyka i taniec',
    'footer.forOrganizers': 'Dla organizatorów',
    'footer.becomeOrganizer': 'Jak zostać organizatorem',
    'footer.steps': 'Jak to działa krok po kroku',
    'footer.tools': 'Narzędzia i grupy',
    'footer.organizerPanel': 'Panel organizatora',
    'footer.platform': 'Platforma',
    'footer.howItWorks': 'Jak to działa',
    'footer.categories': 'Kategorie zajęć',
    'footer.parents': 'Dla rodziców',
    'footer.privacy': 'Bezpieczeństwo i prywatność',
    'footer.rights': 'Wszelkie prawa zastrzeżone.',
    'footer.tagline': 'Zajęcia, kursy i warsztaty — stacjonarnie i online.',
  },
  en: {
    'nav.categories': 'Categories',
    'nav.howItWorks': 'How it works',
    'nav.forOrganizers': 'For organizers',
    'nav.start': 'Home',
    'nav.studio': 'Studio',
    'nav.bookings': 'Bookings',
    'nav.catalog': 'Catalog',
    'nav.main': 'Main navigation',
    'nav.openMenu': 'Open menu',
    'nav.closeMenu': 'Close menu',
    'nav.admin': 'Admin',
    'nav.logout': 'Log out',
    'nav.login': 'Log in',
    'nav.register': 'Create account',
    'language.changeToEnglish': 'Change language to English',
    'language.changeToPolish': 'Change language to Polish',
    'footer.description':
      'A modern platform to discover, book, and manage classes, courses, and workshops — in person and online.',
    'footer.discover': 'Discover',
    'footer.allActivities': 'All activities',
    'footer.sports': 'Sports and movement',
    'footer.languages': 'Languages',
    'footer.music': 'Music and dance',
    'footer.forOrganizers': 'For organizers',
    'footer.becomeOrganizer': 'How to become an organizer',
    'footer.steps': 'How it works, step by step',
    'footer.tools': 'Tools and groups',
    'footer.organizerPanel': 'Organizer dashboard',
    'footer.platform': 'Platform',
    'footer.howItWorks': 'How it works',
    'footer.categories': 'Activity categories',
    'footer.parents': 'For parents',
    'footer.privacy': 'Safety and privacy',
    'footer.rights': 'All rights reserved.',
    'footer.tagline': 'Classes, courses, and workshops — in person and online.',
  },
} as const;

type MessageKey = keyof typeof messages.pl;

interface LanguageContextValue {
  language: Language;
  setLanguage: (language: Language) => void;
  t: (key: MessageKey) => string;
}

const LanguageContext = createContext<LanguageContextValue | null>(null);

function isLanguage(value: string | null): value is Language {
  return value === 'pl' || value === 'en';
}

export function LanguageProvider({
  children,
}: {
  children: React.ReactNode;
}) {
  const [language, setLanguageState] = useState<Language>('pl');

  useEffect(() => {
    let storedLanguage: string | null = null;
    try {
      storedLanguage = window.localStorage.getItem(LANGUAGE_STORAGE_KEY);
    } catch {
      // localStorage may be unavailable; keep the default language.
    }
    if (isLanguage(storedLanguage)) setLanguageState(storedLanguage);
  }, []);

  useEffect(() => {
    document.documentElement.lang = language;
  }, [language]);

  const setLanguage = useCallback((nextLanguage: Language) => {
    setLanguageState(nextLanguage);
    try {
      window.localStorage.setItem(LANGUAGE_STORAGE_KEY, nextLanguage);
    } catch {
      // The current page still changes language when storage is unavailable.
    }
  }, []);

  const value = useMemo<LanguageContextValue>(
    () => ({
      language,
      setLanguage,
      t: (key) => messages[language][key],
    }),
    [language, setLanguage],
  );

  return (
    <LanguageContext.Provider value={value}>
      {children}
    </LanguageContext.Provider>
  );
}

export function useLanguage(): LanguageContextValue {
  const context = useContext(LanguageContext);
  if (!context) {
    throw new Error('useLanguage must be used inside LanguageProvider');
  }
  return context;
}
