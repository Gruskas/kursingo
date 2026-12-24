'use client';

import { IconMoon, IconSun } from '@/components/design-system/icons';
import { useLocale } from '@/providers/LocaleProvider';
import { useTheme } from '@/providers/ThemeProvider';

export function ThemeToggle({ className = '' }: { className?: string }) {
  const { isDark, toggleFrom } = useTheme();
  const { tr } = useLocale();

  const base =
    'relative inline-flex h-9 w-9 items-center justify-center rounded-full border border-line bg-surface-subtle/70 text-ink-secondary shadow-xs transition-all duration-200 hover:border-brand-300 hover:bg-surface-subtle hover:text-brand-600 active:scale-95 cursor-pointer focus-ring';

  return (
    <button
      type="button"
      onClick={(event) => toggleFrom(event.currentTarget, event.clientX, event.clientY)}
      aria-label={
        isDark
          ? tr('Włącz tryb jasny', 'Switch to light mode')
          : tr('Włącz tryb ciemny', 'Switch to dark mode')
      }
      aria-pressed={isDark}
      title={
        isDark
          ? tr('Przełącz na tryb jasny', 'Switch to light mode')
          : tr('Przełącz na tryb ciemny', 'Switch to dark mode')
      }
      className={`${base} ${className}`.trim()}
    >
      <span className="pointer-events-none relative flex h-4.5 w-4.5 items-center justify-center">
        <IconMoon className="h-[18px] w-[18px] transition-all duration-300 scale-100 rotate-0 opacity-100 dark:scale-0 dark:-rotate-90 dark:opacity-0" />
        <IconSun className="absolute h-[18px] w-[18px] text-warning-600 transition-all duration-300 scale-0 rotate-90 opacity-0 dark:scale-100 dark:rotate-0 dark:opacity-100" />
      </span>
    </button>
  );
}
