'use client';

import { useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';

import { CartBadge } from '@/components/CartBadge';
import { ChatBadge } from '@/components/ChatBadge';
import { LanguageToggle } from '@/components/LanguageToggle';
import { ThemeToggle } from '@/components/ThemeToggle';
import { composeButtonClasses } from '@/components/design-system/Button';
import { BrandMark, IconMenu, IconX } from '@/components/design-system/icons';
import { initialOf } from '@/lib/format';
import { modeNavFadeClass, useAuth } from '@/providers/AuthProvider';
import { useLocale } from '@/providers/LocaleProvider';

function NavAvatar() {
  const { user } = useAuth();
  if (!user) return null;

  return user.avatar_url ? (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={user.avatar_url}
      alt={user.display_name}
      loading="lazy"
      className="h-8 w-8 shrink-0 rounded-full object-cover"
    />
  ) : (
    <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-brand-100 text-xs font-bold text-brand-700">
      {initialOf(user.display_name)}
    </span>
  );
}

export function Navbar() {
  const auth = useAuth();
  const { tr } = useLocale();
  const pathname = usePathname();
  const router = useRouter();
  const [menuOpen, setMenuOpen] = useState(false);

  const clientNavLinks = [
    { href: '/#kategorie', label: tr('Kategorie', 'Categories') },
    { href: '/#jak-to-dziala', label: tr('Jak to działa', 'How it works') },
    { href: '/dla-organizatorow', label: tr('Dla organizatorów', 'For organizers') },
  ];

  const organizerNavLinks = [
    { href: '/', label: tr('Start', 'Home') },
    { href: '/organizer', label: tr('Studio', 'Studio') },
    { href: '/szukaj', label: tr('Katalog', 'Catalog') },
  ];

  const isOrganizerActive =
    auth.isLoggedIn && auth.isOrganizerMode && auth.hasOrganizerAccess;
  const navLinks = isOrganizerActive ? organizerNavLinks : clientNavLinks;
  const accountHref = isOrganizerActive ? '/organizer' : '/konto';

  const handleLogout = async () => {
    await auth.logout();
    setMenuOpen(false);
    if (pathname.startsWith('/organizer') || pathname.startsWith('/admin')) {
      router.push('/');
    }
  };

  return (
    <header className="sticky top-0 z-30 border-b border-line/80 bg-surface/85 backdrop-blur-md">
      <div className="flex h-16 w-full items-center justify-between gap-4 px-4 sm:px-6 lg:grid lg:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] lg:px-8 xl:px-12">
        <Link href="/" className="flex w-fit min-w-0 items-center gap-2.5 justify-self-start focus-ring rounded-lg">
          <BrandMark className="h-8 w-8 shrink-0" />
          <span className="font-display text-lg font-bold tracking-[-0.02em] text-ink">
            Kursingo
          </span>
        </Link>

        <nav
          aria-label={tr('Nawigacja główna', 'Main navigation')}
          className={`hidden lg:flex items-center justify-self-center gap-5 xl:gap-7 text-sm font-medium text-ink-secondary whitespace-nowrap ${modeNavFadeClass(auth.modeMotion, pathname)}`}
        >
          {navLinks.map((link) => (
            <Link
              key={link.href}
              href={link.href}
              className="transition-colors hover:text-ink"
            >
              {link.label}
            </Link>
          ))}
        </nav>

        <div className="hidden lg:flex min-w-0 max-w-full items-center justify-self-end gap-2 xl:gap-2.5">
          <CartBadge />
          <ChatBadge />
          <LanguageToggle />
          <ThemeToggle />
          {auth.isLoggedIn ? (
            <>
              {auth.user?.roles.includes('admin') ? (
                <Link
                  href="/admin"
                  className={composeButtonClasses('soft', 'sm', false, 'shrink-0 whitespace-nowrap')}
                >
                  Admin
                </Link>
              ) : null}
              <Link
                href={accountHref}
                title={auth.user?.display_name ?? ''}
                className="flex min-w-0 items-center gap-2 rounded-lg p-1 xl:px-2 xl:py-1 text-sm font-medium text-ink transition-colors hover:bg-surface-subtle hover:text-brand-600 focus-ring"
              >
                <NavAvatar />
                <span className="hidden xl:inline max-w-[7.5rem] 2xl:max-w-[9rem] truncate">
                  {auth.user?.display_name ?? ''}
                </span>
              </Link>
              <button
                type="button"
                onClick={handleLogout}
                className={composeButtonClasses('secondary', 'sm', false, 'shrink-0 whitespace-nowrap')}
              >
                {tr('Wyloguj', 'Log out')}
              </button>
            </>
          ) : (
            <>
              <Link
                href="/logowanie"
                className={composeButtonClasses('ghost', 'sm', false, 'shrink-0 whitespace-nowrap')}
              >
                {tr('Zaloguj się', 'Log in')}
              </Link>
              <Link
                href="/rejestracja"
                className={composeButtonClasses('primary', 'sm', false, 'shrink-0 whitespace-nowrap')}
              >
                {tr('Załóż konto', 'Sign up')}
              </Link>
            </>
          )}
        </div>

        <div className="flex items-center gap-2 lg:hidden">
          <CartBadge className="h-10 w-10" />
          <ChatBadge />
          <LanguageToggle className="h-10" />
          <ThemeToggle className="h-10 w-10" />
          <button
            type="button"
            aria-label={
              menuOpen
                ? tr('Zamknij menu', 'Close menu')
                : tr('Otwórz menu', 'Open menu')
            }
            aria-expanded={menuOpen}
            onClick={() => setMenuOpen((open) => !open)}
            className="inline-flex h-10 w-10 items-center justify-center rounded-[var(--radius-control)] border border-line text-ink transition-colors hover:bg-surface-subtle focus-ring"
          >
            {menuOpen ? (
              <IconX className="h-5 w-5" />
            ) : (
              <IconMenu className="h-5 w-5" />
            )}
          </button>
        </div>
      </div>

      {menuOpen ? (
        <div className="border-t border-line bg-surface lg:hidden">
          <div className="flex flex-col gap-1 px-4 py-4 sm:px-6">
            {navLinks.map((link) => (
              <Link
                key={link.href}
                href={link.href}
                onClick={() => setMenuOpen(false)}
                className="rounded-[var(--radius-control)] px-3 py-2.5 text-sm font-medium text-ink-secondary hover:bg-surface-subtle hover:text-ink"
              >
                {link.label}
              </Link>
            ))}
            {auth.isLoggedIn && auth.user?.roles.includes('admin') ? (
              <Link
                href="/admin"
                onClick={() => setMenuOpen(false)}
                className="rounded-[var(--radius-control)] bg-brand-50 px-3 py-2.5 text-sm font-semibold text-brand-700 hover:bg-brand-100"
              >
                {tr('Panel administratora', 'Admin panel')}
              </Link>
            ) : null}
            <div className="mt-3 grid grid-cols-2 gap-2.5 border-t border-line pt-4">
              {auth.isLoggedIn ? (
                <>
                  <Link
                    href={accountHref}
                    onClick={() => setMenuOpen(false)}
                    className="flex items-center gap-2 rounded-[var(--radius-control)] px-2 py-1.5 text-sm font-medium text-ink hover:bg-surface-subtle hover:text-brand-600"
                  >
                    <NavAvatar />
                    <span className="truncate">{auth.user?.display_name ?? ''}</span>
                  </Link>
                  <button
                    type="button"
                    onClick={handleLogout}
                    className={composeButtonClasses('secondary', 'md', true)}
                  >
                    {tr('Wyloguj', 'Log out')}
                  </button>
                </>
              ) : (
                <>
                  <Link
                    href="/logowanie"
                    className={composeButtonClasses('secondary', 'md', true)}
                  >
                    {tr('Zaloguj się', 'Log in')}
                  </Link>
                  <Link
                    href="/rejestracja"
                    className={composeButtonClasses('primary', 'md', true)}
                  >
                    {tr('Załóż konto', 'Sign up')}
                  </Link>
                </>
              )}
            </div>
          </div>
        </div>
      ) : null}
    </header>
  );
}
