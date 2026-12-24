'use client';

import { useLanguage } from '@/providers/LanguageProvider';

export function LanguageToggle({ className = '' }: { className?: string }) {
  const { language, setLanguage, t } = useLanguage();
  const nextLanguage = language === 'pl' ? 'en' : 'pl';

  return (
    <button
      type="button"
      onClick={() => setLanguage(nextLanguage)}
      aria-label={t(
        nextLanguage === 'en'
          ? 'language.changeToEnglish'
          : 'language.changeToPolish',
      )}
      title={t(
        nextLanguage === 'en'
          ? 'language.changeToEnglish'
          : 'language.changeToPolish',
      )}
      className={`inline-flex h-9 min-w-9 items-center justify-center rounded-full border border-line bg-surface-subtle/70 px-2 text-xs font-semibold text-ink-secondary shadow-xs transition-colors hover:border-brand-300 hover:bg-surface-subtle hover:text-brand-600 focus-ring ${className}`.trim()}
    >
      {nextLanguage.toUpperCase()}
    </button>
  );
}
