'use client';

import { IconGlobe } from '@/components/design-system/icons';
import type { Locale } from '@/lib/i18n';
import { useLocale } from '@/providers/LocaleProvider';

export function LanguageToggle({
  variant = 'navbar',
  className = '',
}: {
  variant?: 'navbar' | 'footer' | 'settings';
  className?: string;
}) {
  const { locale, setLocale, tr } = useLocale();

  const select = (next: Locale) => {
    if (next !== locale) setLocale(next);
  };

  if (variant === 'footer') {
    return (
      <div
        role="group"
        aria-label={tr('Wybierz język', 'Choose language')}
        className={`inline-flex items-center gap-1.5 rounded-full border border-line bg-canvas px-2.5 py-1 text-xs font-medium text-ink-secondary ${className}`.trim()}
      >
        <IconGlobe className="h-3.5 w-3.5 text-ink-muted" />
        <button
          type="button"
          onClick={() => select('pl')}
          aria-pressed={locale === 'pl'}
          className={`rounded-full px-1.5 py-0.5 transition-colors cursor-pointer focus-ring ${
            locale === 'pl'
              ? 'bg-brand-500 text-white font-semibold'
              : 'text-ink-secondary hover:text-ink'
          }`}
        >
          PL
        </button>
        <span className="text-ink-muted/60" aria-hidden="true">
          /
        </span>
        <button
          type="button"
          onClick={() => select('en')}
          aria-pressed={locale === 'en'}
          className={`rounded-full px-1.5 py-0.5 transition-colors cursor-pointer focus-ring ${
            locale === 'en'
              ? 'bg-brand-500 text-white font-semibold'
              : 'text-ink-secondary hover:text-ink'
          }`}
        >
          EN
        </button>
        <span className="ml-0.5 text-ink-muted">· PLN</span>
      </div>
    );
  }

  if (variant === 'settings') {
    return (
      <div
        role="group"
        aria-label={tr('Język interfejsu', 'Interface language')}
        className={`inline-flex rounded-xl border border-line bg-surface-subtle p-1 ${className}`.trim()}
      >
        <button
          type="button"
          onClick={() => select('pl')}
          aria-pressed={locale === 'pl'}
          className={`rounded-lg px-3 py-1.5 text-xs transition-all cursor-pointer focus-ring ${
            locale === 'pl'
              ? 'bg-surface font-semibold text-ink shadow-xs'
              : 'font-medium text-ink-secondary hover:text-ink'
          }`}
        >
          Polski (PL)
        </button>
        <button
          type="button"
          onClick={() => select('en')}
          aria-pressed={locale === 'en'}
          className={`rounded-lg px-3 py-1.5 text-xs transition-all cursor-pointer focus-ring ${
            locale === 'en'
              ? 'bg-surface font-semibold text-ink shadow-xs'
              : 'font-medium text-ink-secondary hover:text-ink'
          }`}
        >
          English (EN)
        </button>
      </div>
    );
  }

  return (
    <div
      role="group"
      aria-label={tr('Zmień język', 'Switch language')}
      title={tr('Zmień język (PL / EN)', 'Switch language (PL / EN)')}
      className={`inline-flex h-9 items-center rounded-full border border-line bg-surface-subtle/70 p-0.5 text-xs shadow-xs ${className}`.trim()}
    >
      <button
        type="button"
        onClick={() => select('pl')}
        aria-pressed={locale === 'pl'}
        aria-label="Polski"
        className={`inline-flex h-full items-center justify-center rounded-full px-2.5 transition-all duration-150 cursor-pointer focus-ring ${
          locale === 'pl'
            ? 'bg-surface font-semibold text-ink shadow-xs'
            : 'font-medium text-ink-secondary hover:text-ink'
        }`}
      >
        PL
      </button>
      <button
        type="button"
        onClick={() => select('en')}
        aria-pressed={locale === 'en'}
        aria-label="English"
        className={`inline-flex h-full items-center justify-center rounded-full px-2.5 transition-all duration-150 cursor-pointer focus-ring ${
          locale === 'en'
            ? 'bg-surface font-semibold text-ink shadow-xs'
            : 'font-medium text-ink-secondary hover:text-ink'
        }`}
      >
        EN
      </button>
    </div>
  );
}
