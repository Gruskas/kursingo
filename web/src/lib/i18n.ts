export type Locale = 'pl' | 'en';

export const DEFAULT_LOCALE: Locale = 'pl';
export const LOCALE_STORAGE_KEY = 'kursingo_locale';

export const SITE_TITLE = 'Kursingo — Odkrywaj zajęcia, kursy i warsztaty';
const SITE_TITLE_EN = 'Kursingo — Discover classes, courses and workshops';

export const SITE_DESCRIPTION =
  'Platforma łącząca uczestników i rodziców z organizatorami zajęć, kursów, lekcji oraz warsztatów.';

function normalizeLocale(raw: string | null | undefined): Locale {
  if (!raw) return DEFAULT_LOCALE;
  const lower = raw.trim().toLowerCase();
  if (lower === 'en' || lower.startsWith('en-')) return 'en';
  return 'pl';
}

let activeLocale: Locale = DEFAULT_LOCALE;

export function getCurrentLocale(): Locale {
  return activeLocale;
}

export function setCurrentLocale(next: Locale): void {
  const normalized = normalizeLocale(next);
  activeLocale = normalized;

  if (typeof document !== 'undefined') {
    document.documentElement.lang = normalized;
    try {
      document.cookie = `${LOCALE_STORAGE_KEY}=${normalized}; path=/; max-age=31536000; SameSite=Lax`;
    } catch {
      // ignore cookie failures
    }
  }
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(LOCALE_STORAGE_KEY, normalized);
    } catch {
      // ignore storage failures
    }
  }
}

export function readStoredLocale(): Locale {
  if (typeof window === 'undefined') return DEFAULT_LOCALE;
  try {
    const stored = window.localStorage.getItem(LOCALE_STORAGE_KEY);
    if (stored === 'pl' || stored === 'en') return stored;
  } catch {
    // ignore
  }
  return DEFAULT_LOCALE;
}

export function trLocale(locale: Locale, pl: string, en: string): string {
  return locale === 'en' ? en : pl;
}

export function trCurrent(pl: string, en: string): string {
  return activeLocale === 'en' ? en : pl;
}

const CATEGORY_EN_BY_SLUG: Record<string, { name: string; description: string }> = {
  sport: {
    name: 'Sports & movement',
    description: 'Tennis, swimming, climbing, yoga',
  },
  languages: {
    name: 'Foreign languages',
    description: 'Conversations, exams, 1:1 lessons',
  },
  music: {
    name: 'Music',
    description: 'Piano, guitar, vocals, production',
  },
  dance: {
    name: 'Dance',
    description: 'Contemporary, salsa, hip-hop, ballet',
  },
  art: {
    name: 'Art & crafts',
    description: 'Ceramics, drawing, painting, photo',
  },
  coding: {
    name: 'Technology & science',
    description: 'Programming, robotics, tutoring',
  },
  cooking: {
    name: 'Culinary workshops',
    description: 'World cuisine, baking, coffee',
  },
  kids: {
    name: 'Kids & teens',
    description: 'Creative groups, movement, growth',
  },
};

const CATEGORY_EN_BY_PL_NAME: Record<string, string> = {
  'sport i ruch': 'Sports & movement',
  'języki obce': 'Foreign languages',
  muzyka: 'Music',
  taniec: 'Dance',
  'sztuka i rękodzieło': 'Art & crafts',
  'technologia i nauka': 'Technology & science',
  'warsztaty kulinarne': 'Culinary workshops',
  'dla dzieci i młodzieży': 'Kids & teens',
};

export function translateCategoryName(
  slug: string | null | undefined,
  fallbackName: string,
  locale: Locale = activeLocale,
): string {
  if (locale !== 'en') return fallbackName;
  if (slug) {
    const bySlug = CATEGORY_EN_BY_SLUG[slug.toLowerCase()];
    if (bySlug) return bySlug.name;
  }
  const byPl = CATEGORY_EN_BY_PL_NAME[fallbackName.trim().toLowerCase()];
  return byPl ?? fallbackName;
}

export function translateCategoryDescription(
  slug: string | null | undefined,
  fallbackDescription: string | null | undefined,
  locale: Locale = activeLocale,
): string | null {
  if (!fallbackDescription) return null;
  if (locale !== 'en') return fallbackDescription;
  if (slug) {
    const bySlug = CATEGORY_EN_BY_SLUG[slug.toLowerCase()];
    if (bySlug) return bySlug.description;
  }
  return fallbackDescription;
}

export interface ActivityLanguageOption {
  code: string;
  labelPl: string;
  labelEn: string;
  nativeName: string;
}

export const ACTIVITY_LANGUAGE_OPTIONS: readonly ActivityLanguageOption[] = [
  { code: 'pl', labelPl: 'Polski', labelEn: 'Polish', nativeName: 'Polski' },
  { code: 'en', labelPl: 'Angielski', labelEn: 'English', nativeName: 'English' },
];

export function activityLanguageLabel(
  code: string,
  uiLocale: Locale = activeLocale,
): string {
  const normalized = code.trim().toLowerCase();
  const match = ACTIVITY_LANGUAGE_OPTIONS.find((opt) => opt.code === normalized);
  if (!match) return normalized.toUpperCase();
  const name = uiLocale === 'en' ? match.labelEn : match.labelPl;
  return `${name} (${match.code.toUpperCase()})`;
}

export function routeTitleForPath(pathname: string, locale: Locale): string | null {
  const map: Record<string, [string, string]> = {
    '/': [SITE_TITLE, SITE_TITLE_EN],
    '/szukaj': ['Zajęcia i warsztaty — Kursingo', 'Classes & workshops — Kursingo'],
    '/dla-organizatorow': ['Dla organizatorów — Kursingo', 'For organizers — Kursingo'],
    '/konto': ['Moje konto — Kursingo', 'My account — Kursingo'],
    '/organizer': ['Panel organizatora — Kursingo', 'Organizer studio — Kursingo'],
    '/admin': ['Panel administratora — Kursingo', 'Admin panel — Kursingo'],
    '/logowanie': ['Zaloguj się — Kursingo', 'Log in — Kursingo'],
    '/rejestracja': ['Załóż konto — Kursingo', 'Sign up — Kursingo'],
    '/wiadomosci': ['Wiadomości — Kursingo', 'Messages — Kursingo'],
    '/koszyk': ['Koszyk i płatność — Kursingo', 'Cart & checkout — Kursingo'],
  };
  const entry = map[pathname];
  if (!entry) return null;
  return locale === 'en' ? entry[1] : entry[0];
}
