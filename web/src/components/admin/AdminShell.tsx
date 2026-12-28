'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';

import { Footer } from '@/components/Footer';
import { Navbar } from '@/components/Navbar';
import { LinkButton } from '@/components/design-system/Button';
import { Card } from '@/components/design-system/Card';
import { Container } from '@/components/design-system/Layout';
import { IconShieldCheck } from '@/components/design-system/icons';
import { getAdminOverview } from '@/lib/admin';
import { useAuth } from '@/providers/AuthProvider';
import { useLocale } from '@/providers/LocaleProvider';

interface NavItem {
  href: string;
  label: string;
  badge?: number;
  liveCount?: number;
  exact?: boolean;
}

export function AdminShell({ children }: { children: React.ReactNode }) {
  const auth = useAuth();
  const { tr } = useLocale();
  const pathname = usePathname();
  const router = useRouter();
  const isAdmin = Boolean(auth.user?.roles.includes('admin'));

  const [badges, setBadges] = useState<{
    openReports: number;
    pendingOrganizers: number;
    activeHumansNow: number;
  }>({
    openReports: 0,
    pendingOrganizers: 0,
    activeHumansNow: 0,
  });

  useEffect(() => {
    if (!auth.loaded || !isAdmin) return;
    const controller = new AbortController();
    void getAdminOverview('7d', controller.signal)
      .then((ov) => {
        if (!controller.signal.aborted) {
          setBadges({
            openReports: ov.open_reports_count,
            pendingOrganizers: ov.pending_organizers_count,
            activeHumansNow: ov.active_humans_now ?? 0,
          });
        }
      })
      .catch(() => {
        // Non-fatal sidebar badge refresh
      });
    return () => controller.abort();
  }, [auth.loaded, isAdmin, pathname]);

  const navItems: NavItem[] = [
    { href: '/admin', label: tr('Pulpit', 'Dashboard'), exact: true },
    {
      href: '/admin/ruch',
      label: tr('Ruch na stronie', 'Site traffic'),
      liveCount: badges.activeHumansNow,
    },
    {
      href: '/admin/zgloszenia',
      label: tr('Kolejka moderacji', 'Moderation queue'),
      badge: badges.openReports,
    },
    {
      href: '/admin/organizatorzy',
      label: tr('Organizatorzy', 'Organizers'),
      badge: badges.pendingOrganizers,
    },
    { href: '/admin/uzytkownicy', label: tr('Użytkownicy', 'Users') },
    { href: '/admin/zajecia', label: tr('Oferty', 'Activities') },
    { href: '/admin/platnosci', label: tr('Płatności i zamówienia', 'Payments & orders') },
    { href: '/admin/opinie', label: tr('Opinie', 'Reviews') },
    { href: '/admin/kategorie', label: tr('Kategorie', 'Categories') },
    { href: '/admin/dziennik', label: tr('Dziennik audytu', 'Audit log') },
  ];

  const isActive = (item: NavItem) =>
    item.exact ? pathname === item.href : pathname === item.href || pathname.startsWith(`${item.href}/`);

  const activeNavHref =
    navItems.find((item) => isActive(item))?.href ?? '/admin';

  return (
    <div className="min-h-screen flex flex-col bg-canvas">
      <Navbar />
      <main className="flex-1 py-6 sm:py-8">
        <Container>
          {!auth.loaded ? (
            <div className="h-64 animate-pulse rounded-[var(--radius-card)] bg-surface" />
          ) : !auth.user || !isAdmin ? (
            <Card padding="lg" className="mx-auto max-w-lg text-center">
              <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-brand-100 text-brand-600">
                <IconShieldCheck className="h-6 w-6" />
              </div>
              <h1 className="mt-4 font-display text-2xl font-bold text-ink">
                {tr('Brak dostępu', 'Access denied')}
              </h1>
              <p className="mt-2 text-sm text-ink-secondary">
                {tr(
                  'Ten panel jest dostępny wyłącznie dla kont z uprawnieniami administratora. Każda operacja jest autoryzowana po stronie serwera.',
                  'This console is strictly restricted to administrator accounts. Every action is enforced server-side.',
                )}
              </p>
              <div className="mt-5 flex flex-wrap justify-center gap-2.5">
                {!auth.user ? (
                  <LinkButton href="/logowanie" variant="primary" size="md">
                    {tr('Zaloguj się', 'Log in')}
                  </LinkButton>
                ) : null}
                <LinkButton href="/" variant={auth.user ? 'primary' : 'secondary'} size="md">
                  {tr('Wróć na stronę główną', 'Back to home')}
                </LinkButton>
              </div>
            </Card>
          ) : (
            <div className="grid gap-6 lg:grid-cols-[240px_minmax(0,1fr)]">
              {/* Mobile section selector */}
              <div className="lg:hidden">
                <label className="block text-xs font-semibold uppercase tracking-wider text-ink-muted">
                  {tr('Sekcja panelu administratora', 'Admin console section')}
                </label>
                <select
                  value={activeNavHref}
                  onChange={(e) => router.push(e.target.value)}
                  className="mt-1.5 h-10 w-full rounded-[var(--radius-control)] border border-line-strong bg-surface px-3 text-sm font-medium text-ink"
                >
                  {navItems.map((item) => (
                    <option key={item.href} value={item.href}>
                      {item.label}
                      {item.badge && item.badge > 0 ? ` (${item.badge})` : ''}
                      {item.liveCount && item.liveCount > 0 ? ` (${item.liveCount} online)` : ''}
                    </option>
                  ))}
                </select>
              </div>

              {/* Desktop sidebar */}
              <aside className="hidden lg:block">
                <div className="sticky top-22 rounded-[var(--radius-card)] border border-line bg-surface p-3 shadow-xs">
                  <div className="mb-3 flex items-center gap-2 border-b border-line px-2 pb-3">
                    <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-brand-100 text-brand-600">
                      <IconShieldCheck className="h-4 w-4" />
                    </div>
                    <div className="min-w-0">
                      <p className="text-xs font-bold text-ink">
                        {tr('Konsola admina', 'Admin console')}
                      </p>
                      <p className="truncate text-[11px] text-ink-muted">
                        {auth.user.email}
                      </p>
                    </div>
                  </div>
                  <nav
                    aria-label={tr('Nawigacja panelu administratora', 'Admin navigation')}
                    className="space-y-1"
                  >
                    {navItems.map((item) => {
                      const active = isActive(item);
                      return (
                        <Link
                          key={item.href}
                          href={item.href}
                          aria-current={active ? 'page' : undefined}
                          className={`flex items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-xs font-semibold transition-colors ${
                            active
                              ? 'bg-brand-500 text-white shadow-xs'
                              : 'text-ink-secondary hover:bg-surface-subtle hover:text-ink'
                          }`}
                        >
                          <span className="truncate">{item.label}</span>
                          {item.liveCount && item.liveCount > 0 ? (
                            <span
                              className={`inline-flex items-center gap-1 rounded-full px-1.5 py-0.5 text-[10px] tabular-nums ${
                                active
                                  ? 'bg-white/20 text-white'
                                  : 'bg-success-50 text-success-600'
                              }`}
                            >
                              <span className="h-1.5 w-1.5 rounded-full bg-current animate-pulse" />
                              {item.liveCount}
                            </span>
                          ) : item.badge && item.badge > 0 ? (
                            <span
                              className={`rounded-full px-1.5 py-0.5 text-[10px] tabular-nums ${
                                active
                                  ? 'bg-white/20 text-white'
                                  : 'bg-warning-50 text-warning-600'
                              }`}
                            >
                              {item.badge}
                            </span>
                          ) : null}
                        </Link>
                      );
                    })}
                  </nav>
                </div>
              </aside>

              <div className="min-w-0">{children}</div>
            </div>
          )}
        </Container>
      </main>
      <Footer />
    </div>
  );
}
