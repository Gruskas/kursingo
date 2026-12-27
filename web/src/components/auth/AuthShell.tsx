'use client';

import { useState } from 'react';
import Link from 'next/link';

import { LinkButton, composeButtonClasses } from '@/components/design-system/Button';
import { Card } from '@/components/design-system/Card';
import { BrandMark, IconCheckCircle, IconShieldCheck } from '@/components/design-system/icons';
import { useAuth } from '@/providers/AuthProvider';
import { useLocale } from '@/providers/LocaleProvider';

export function inputClasses(hasError: boolean, extraPadding: string): string {
  const border = hasError
    ? 'border-danger-600 focus:border-danger-600'
    : 'border-line-strong hover:border-brand-300 focus:border-brand-500';
  return `h-11 w-full rounded-[var(--radius-control)] border ${border} bg-surface ${extraPadding} text-sm text-ink placeholder:text-ink-muted shadow-xs transition-colors focus-ring`;
}

export function AuthShell({
  heading,
  subtitle,
  maxWidth = 'md',
  children,
}: {
  heading: string;
  subtitle: string;
  maxWidth?: 'md' | 'lg' | 'xl';
  children: React.ReactNode;
}) {
  const { tr } = useLocale();
  const widthClass =
    maxWidth === 'xl' ? 'max-w-xl' : maxWidth === 'lg' ? 'max-w-lg' : 'max-w-md';

  return (
    <div className="relative min-h-screen flex flex-col bg-canvas">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-0 h-[26rem] bg-[radial-gradient(ellipse_60%_50%_at_50%_0%,rgba(109,74,255,0.10),transparent_72%)]"
      />

      <header className="relative px-5 py-5 sm:px-8">
        <div className="flex w-full items-center justify-between px-4 sm:px-6 lg:px-10 xl:px-12">
          <Link href="/" className="inline-flex items-center gap-2.5 rounded-lg focus-ring">
            <BrandMark className="h-8 w-8 shrink-0" />
            <span className="font-display text-lg font-bold tracking-[-0.02em] text-ink">
              Kursingo
            </span>
          </Link>
          <Link
            href="/"
            className="text-sm font-medium text-ink-secondary transition-colors hover:text-ink"
          >
            {tr('Wróć na stronę główną', 'Back to home')}
          </Link>
        </div>
      </header>

      <main className="relative flex flex-1 items-center justify-center px-5 py-10 sm:px-6">
        <div className={`w-full ${widthClass}`}>
          <div className="text-center">
            <h1 className="font-display text-2xl font-bold tracking-[-0.02em] text-ink sm:text-3xl">
              {heading}
            </h1>
            <p className="mt-2 text-sm leading-relaxed text-ink-secondary">{subtitle}</p>
          </div>

          <Card padding="lg" className="mt-7">
            {children}
          </Card>

          <p className="mt-5 flex items-center justify-center gap-1.5 text-center text-xs text-ink-muted">
            <IconShieldCheck className="h-3.5 w-3.5 text-brand-500" />
            {tr(
              'Hasła zabezpieczamy algorytmem Argon2id i sesjami HttpOnly.',
              'Passwords are secured with Argon2id and HttpOnly sessions.',
            )}
          </p>
        </div>
      </main>
    </div>
  );
}

export function AlreadyLoggedInPanel() {
  const auth = useAuth();
  const { tr } = useLocale();
  const [loggingOut, setLoggingOut] = useState(false);

  const onLogout = async () => {
    setLoggingOut(true);
    try {
      await auth.logout();
    } finally {
      setLoggingOut(false);
    }
  };

  return (
    <div className="space-y-5 text-center">
      <div className="mx-auto inline-flex h-12 w-12 items-center justify-center rounded-full bg-success-50 text-success-600">
        <IconCheckCircle className="h-6 w-6" />
      </div>
      <div>
        <p className="text-sm font-semibold text-ink">
          {tr('Jesteś już zalogowany jako', 'You are already logged in as')}{' '}
          {auth.user?.display_name ?? ''}
        </p>
        <p className="mt-1 text-xs text-ink-secondary">{auth.user?.email ?? ''}</p>
      </div>
      <div className="flex flex-col gap-2.5">
        <LinkButton href="/" variant="primary" size="lg" fullWidth>
          {tr('Przejdź na stronę główną', 'Go to home page')}
        </LinkButton>
        <LinkButton href="/konto" variant="secondary" size="md" fullWidth>
          {tr('Moje konto', 'My account')}
        </LinkButton>
        <button
          type="button"
          disabled={loggingOut}
          onClick={onLogout}
          className={composeButtonClasses('ghost', 'sm', true)}
        >
          {loggingOut
            ? tr('Wylogowywanie...', 'Logging out...')
            : tr('Wyloguj się i użyj innego konta', 'Log out and use another account')}
        </button>
      </div>
    </div>
  );
}
