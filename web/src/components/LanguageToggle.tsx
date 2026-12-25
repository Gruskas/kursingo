'use client';

import type { Locale } from '@/lib/i18n';
import { useLocale } from '@/providers/LocaleProvider';

export function LanguageToggle({
  variant = 'navbar',
  className = '',
}: {
  variant?: 'navbar' | 'settings';
  className?: string;
}) {
  const { displayLocale, setLocale, tr } = useLocale();

  const select = (next: Locale) => {
    if (next !== displayLocale) setLocale(next);
  };

  if (variant === 'settings') {
    return (
      <div
        role="group"
        aria-label={tr('Język interfejsu', 'Interface language')}
        className={`relative inline-grid grid-cols-2 rounded-xl border border-line bg-surface-subtle p-1 ${className}`.trim()}
      >
        <span
          aria-hidden="true"
          className={`pointer-events-none absolute inset-y-1 left-1 w-[calc(50%-0.25rem)] rounded-lg bg-surface shadow-xs transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] ${
            displayLocale === 'en' ? 'translate-x-full' : 'translate-x-0'
          }`}
        />
        <button
          type="button"
          onClick={() => select('pl')}
          aria-pressed={displayLocale === 'pl'}
          className={`relative z-10 rounded-lg px-3 py-1.5 text-xs transition-colors duration-200 cursor-pointer focus-ring active:scale-[0.98] ${
            displayLocale === 'pl'
              ? 'font-semibold text-ink'
              : 'font-medium text-ink-secondary hover:text-ink'
          }`}
        >
          Polski (PL)
        </button>
        <button
          type="button"
          onClick={() => select('en')}
          aria-pressed={displayLocale === 'en'}
          className={`relative z-10 rounded-lg px-3 py-1.5 text-xs transition-colors duration-200 cursor-pointer focus-ring active:scale-[0.98] ${
            displayLocale === 'en'
              ? 'font-semibold text-ink'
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
      className={`relative inline-grid h-9 grid-cols-2 items-center rounded-full border border-line bg-surface-subtle/70 p-0.5 text-xs shadow-xs ${className}`.trim()}
    >
      <span
        aria-hidden="true"
        className={`pointer-events-none absolute inset-y-0.5 left-0.5 w-[calc(50%-2px)] rounded-full bg-surface shadow-xs transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] ${
          displayLocale === 'en' ? 'translate-x-full' : 'translate-x-0'
        }`}
      />
      <button
        type="button"
        onClick={() => select('pl')}
        aria-pressed={displayLocale === 'pl'}
        aria-label="Polski"
        className={`relative z-10 inline-flex h-full items-center justify-center rounded-full px-2.5 transition-colors duration-200 cursor-pointer focus-ring active:scale-95 ${
          displayLocale === 'pl'
            ? 'font-semibold text-ink'
            : 'font-medium text-ink-secondary hover:text-ink'
        }`}
      >
        PL
      </button>
      <button
        type="button"
        onClick={() => select('en')}
        aria-pressed={displayLocale === 'en'}
        aria-label="English"
        className={`relative z-10 inline-flex h-full items-center justify-center rounded-full px-2.5 transition-colors duration-200 cursor-pointer focus-ring active:scale-95 ${
          displayLocale === 'en'
            ? 'font-semibold text-ink'
            : 'font-medium text-ink-secondary hover:text-ink'
        }`}
      >
        EN
      </button>
    </div>
  );
}
