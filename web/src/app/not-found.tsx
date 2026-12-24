'use client';

import { LinkButton } from '@/components/design-system/Button';
import { useLocale } from '@/providers/LocaleProvider';

export default function NotFound() {
  const { tr } = useLocale();

  return (
    <main className="flex min-h-screen items-center justify-center px-6">
      <div className="max-w-md text-center">
        <p className="text-sm font-semibold text-brand-500">404</p>
        <h1 className="mt-2 font-display text-2xl font-semibold tracking-tight text-ink">
          {tr('Nie znaleziono strony', 'Page not found')}
        </h1>
        <p className="mt-2 text-sm text-ink-secondary">
          {tr(
            'Sprawdź adres URL lub wróć na stronę główną.',
            'Check the URL or go back to the home page.',
          )}
        </p>
        <div className="mt-6 flex justify-center">
          <LinkButton href="/" variant="primary" size="md">
            {tr('Wróć na stronę główną', 'Back to home')}
          </LinkButton>
        </div>
      </div>
    </main>
  );
}
