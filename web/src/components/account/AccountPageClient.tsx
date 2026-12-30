'use client';

import { useCallback, useEffect, useState } from 'react';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import { useRouter } from 'next/navigation';

import { Footer } from '@/components/Footer';
import { ModeSwitcherPill } from '@/components/ModeSwitcherPill';
import { Navbar } from '@/components/Navbar';
import { AccountBookingsTab } from '@/components/account/AccountBookingsTab';
import { LinkButton, composeButtonClasses } from '@/components/design-system/Button';

const AccountPassesTab = dynamic(
  () =>
    import('@/components/account/AccountPassesTab').then(
      (mod) => mod.AccountPassesTab,
    ),
);
const AccountFavoritesTab = dynamic(
  () =>
    import('@/components/account/AccountFavoritesTab').then(
      (mod) => mod.AccountFavoritesTab,
    ),
);
const AccountParticipantsTab = dynamic(
  () =>
    import('@/components/account/AccountParticipantsTab').then(
      (mod) => mod.AccountParticipantsTab,
    ),
);
const AccountProfileTab = dynamic(
  () =>
    import('@/components/account/AccountProfileTab').then(
      (mod) => mod.AccountProfileTab,
    ),
);
import { Card } from '@/components/design-system/Card';
import { Container } from '@/components/design-system/Layout';
import {
  IconCalendar,
  IconCheckCircle,
  IconHeart,
  IconLogOut,
  IconMessage,
  IconSearch,
  IconShieldCheck,
  IconSparkles,
  IconUser,
  IconUsers,
  IconX,
} from '@/components/design-system/icons';
import { errorMessage, getJson } from '@/lib/api';
import { initialOf } from '@/lib/format';
import type {
  BookingListResponse,
  BookingSummary,
  ParticipantDto,
  ParticipantListResponse,
} from '@/lib/types';
import {
  modeNavFadeClass,
  modeStageClass,
  useAuth,
} from '@/providers/AuthProvider';
import { useLocale } from '@/providers/LocaleProvider';

type AccountTab = 'bookings' | 'passes' | 'favorites' | 'participants' | 'profile';

interface AccountCacheEntry {
  userId: string;
  bookings: BookingSummary[];
  participants: ParticipantDto[];
}

let accountCache: AccountCacheEntry | null = null;

if (typeof window !== 'undefined') {
  window.addEventListener('kursingo:session-cleared', () => {
    accountCache = null;
  });
}

function tabFromHash(): AccountTab {
  if (typeof window === 'undefined') return 'bookings';
  const hash = window.location.hash.replace(/^#/, '').toLowerCase();
  if (hash === 'karnety' || hash === 'passes' || hash === 'faktury') return 'passes';
  if (hash === 'ulubione' || hash === 'favorites') return 'favorites';
  if (hash === 'uczestnicy' || hash === 'participants') return 'participants';
  if (hash === 'profil' || hash === 'profile') return 'profile';
  return 'bookings';
}

function hashForTab(tab: AccountTab): string {
  if (tab === 'passes') return '#karnety';
  if (tab === 'favorites') return '#ulubione';
  if (tab === 'participants') return '#uczestnicy';
  if (tab === 'profile') return '#profil';
  return '#rezerwacje';
}

function GuestPanel() {
  const { tr } = useLocale();
  return (
    <Card padding="lg" className="mx-auto max-w-lg text-center">
      <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-brand-100 text-brand-600">
        <IconSparkles className="h-6 w-6" />
      </div>
      <h1 className="mt-4 font-display text-2xl font-bold tracking-[-0.02em] text-ink">
        {tr('Zaloguj się na swoje konto', 'Log in to your account')}
      </h1>
      <p className="mt-2 text-sm leading-relaxed text-ink-secondary">
        {tr(
          'Sprawdzaj swoje rezerwacje, zarządzaj profilami uczestników i przechodź szybko do czatu z organizatorami.',
          'View your bookings, manage participant profiles, and jump straight into chats with organizers.',
        )}
      </p>
      <div className="mt-6 flex flex-col gap-2.5 sm:flex-row sm:justify-center">
        <LinkButton href="/logowanie" variant="primary" size="md">
          {tr('Zaloguj się', 'Log in')}
        </LinkButton>
        <LinkButton href="/rejestracja" variant="secondary" size="md">
          {tr('Załóż darmowe konto', 'Create a free account')}
        </LinkButton>
      </div>
    </Card>
  );
}

export default function AccountPage() {
  const auth = useAuth();
  const { tr } = useLocale();
  const router = useRouter();

  const cachedForUser =
    auth.user && accountCache?.userId === auth.user.id ? accountCache : null;

  const [activeTab, setActiveTab] = useState<AccountTab>('bookings');
  const [bookings, setBookings] = useState<BookingSummary[]>(
    () => cachedForUser?.bookings ?? [],
  );
  const [bookingsLoading, setBookingsLoading] = useState(() => !cachedForUser);
  const [bookingsError, setBookingsError] = useState<string | null>(null);

  const [participants, setParticipants] = useState<ParticipantDto[]>(
    () => cachedForUser?.participants ?? [],
  );
  const [participantsLoading, setParticipantsLoading] = useState(
    () => !cachedForUser,
  );
  const [participantsError, setParticipantsError] = useState<string | null>(null);

  const [reloadTick, setReloadTick] = useState(0);
  const [loggingOut, setLoggingOut] = useState(false);
  const [notice, setNotice] = useState<{ isError: boolean; message: string } | null>(
    null,
  );

  useEffect(() => {
    setActiveTab(tabFromHash());
    const onHashChange = () => setActiveTab(tabFromHash());
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, []);

  useEffect(() => {
    if (!notice || notice.isError) return;
    const timer = window.setTimeout(() => setNotice(null), 5_000);
    return () => window.clearTimeout(timer);
  }, [notice]);

  const selectTab = (tab: AccountTab) => {
    setActiveTab(tab);
    setNotice(null);
    if (typeof window !== 'undefined') {
      window.history.replaceState(null, '', `/konto${hashForTab(tab)}`);
    }
  };

  const authUserId = auth.user?.id ?? null;

  useEffect(() => {
    if (!auth.loaded) return;
    if (!authUserId) {
      accountCache = null;
      return;
    }
    const controller = new AbortController();
    const userId = authUserId;
    const hasWarmCache = accountCache?.userId === userId;

    if (hasWarmCache && accountCache) {
      setBookings(accountCache.bookings);
      setParticipants(accountCache.participants);
      setBookingsLoading(false);
      setParticipantsLoading(false);
    } else {
      setBookingsLoading(true);
      setParticipantsLoading(true);
    }

    setBookingsError(null);
    setParticipantsError(null);

    Promise.all([
      getJson<BookingListResponse>('/api/v1/bookings', {
        signal: controller.signal,
      })
        .then((res) => {
          if (!controller.signal.aborted) {
            setBookings(res.items);
            accountCache = {
              userId,
              bookings: res.items,
              participants:
                accountCache?.userId === userId ? accountCache.participants : [],
            };
          }
        })
        .catch((err) => {
          if (err instanceof DOMException && err.name === 'AbortError') return;
          if (!controller.signal.aborted) setBookingsError(errorMessage(err));
        })
        .finally(() => {
          if (!controller.signal.aborted) setBookingsLoading(false);
        }),
      getJson<ParticipantListResponse>('/api/v1/participants', {
        signal: controller.signal,
      })
        .then((res) => {
          if (!controller.signal.aborted) {
            setParticipants(res.items);
            accountCache = {
              userId,
              bookings:
                accountCache?.userId === userId ? accountCache.bookings : [],
              participants: res.items,
            };
          }
        })
        .catch((err) => {
          if (err instanceof DOMException && err.name === 'AbortError') return;
          if (!controller.signal.aborted) setParticipantsError(errorMessage(err));
        })
        .finally(() => {
          if (!controller.signal.aborted) setParticipantsLoading(false);
        }),
    ]);

    return () => {
      controller.abort();
    };
  }, [auth.loaded, authUserId, reloadTick]);

  useEffect(() => {
    router.prefetch('/organizer');
  }, [router]);

  const handleSwitchToOrganizer = useCallback(async () => {
    try {
      await auth.switchMode('organizer', { navigateTo: '/organizer' });
    } catch (err) {
      setNotice({ isError: true, message: errorMessage(err) });
    }
  }, [auth]);

  const handleLogout = async () => {
    setLoggingOut(true);
    accountCache = null;
    await auth.logout();
    setLoggingOut(false);
    router.push('/');
  };

  const activeBookingsCount = bookings.filter(
    (b) => b.status === 'confirmed' && !b.archived_at,
  ).length;

  const navItems: Array<{
    id: AccountTab;
    label: string;
    shortLabel: string;
    icon: React.ReactNode;
    badge?: number;
  }> = [
    {
      id: 'bookings',
      label: tr('Rezerwacje', 'Bookings'),
      shortLabel: tr('Rezerwacje', 'Bookings'),
      icon: <IconCalendar className="h-4 w-4" />,
      badge: activeBookingsCount,
    },
    {
      id: 'passes',
      label: tr('Karnety i faktury', 'Passes & invoices'),
      shortLabel: tr('Karnety', 'Passes'),
      icon: <IconSparkles className="h-4 w-4" />,
    },
    {
      id: 'favorites',
      label: tr('Ulubione i kolejka', 'Favorites & waitlist'),
      shortLabel: tr('Ulubione', 'Favorites'),
      icon: <IconHeart className="h-4 w-4" />,
    },
    {
      id: 'participants',
      label: tr('Uczestnicy', 'Participants'),
      shortLabel: tr('Uczestnicy', 'Participants'),
      icon: <IconUsers className="h-4 w-4" />,
      badge: participants.length,
    },
    {
      id: 'profile',
      label: tr('Profil i ustawienia', 'Profile & settings'),
      shortLabel: tr('Profil', 'Profile'),
      icon: <IconUser className="h-4 w-4" />,
    },
  ];

  return (
    <div className="min-h-screen flex flex-col bg-canvas">
      <Navbar />
      <main className="flex-1 min-h-[calc(100vh-4rem)] overflow-x-clip py-6 sm:py-10">
        <Container>
          {!auth.loaded ? (
            <div className="grid gap-6 lg:grid-cols-[264px_minmax(0,1fr)]">
              <div className="h-80 animate-pulse rounded-[var(--radius-card)] border border-line bg-surface" />
              <div className="space-y-4">
                <div className="h-24 animate-pulse rounded-[var(--radius-card)] border border-line bg-surface" />
                <div className="h-56 animate-pulse rounded-[var(--radius-card)] border border-line bg-surface" />
              </div>
            </div>
          ) : !auth.user ? (
            <GuestPanel />
          ) : (
            <div className="grid items-start gap-6 lg:grid-cols-[264px_minmax(0,1fr)] lg:gap-8">
              {/* Left Sidebar */}
              <aside className="space-y-4 lg:sticky lg:top-22">
                <div className="rounded-[var(--radius-card)] border border-line bg-surface p-4 shadow-xs lg:min-h-[26rem]">
                  <div className="flex items-center gap-3">
                    <button
                      type="button"
                      onClick={() => selectTab('profile')}
                      title={tr('Edytuj zdjęcie profilowe', 'Edit profile photo')}
                      className="relative shrink-0 rounded-full focus-ring cursor-pointer"
                    >
                      {auth.user.avatar_url ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={auth.user.avatar_url}
                          alt={auth.user.display_name}
                          className="h-12 w-12 rounded-full object-cover"
                        />
                      ) : (
                        <div className="flex h-12 w-12 items-center justify-center rounded-full bg-brand-100 font-display text-base font-bold text-brand-700">
                          {initialOf(auth.user.display_name)}
                        </div>
                      )}
                    </button>
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-display text-sm font-bold text-ink">
                        {auth.user.display_name}
                      </p>
                      <p className="truncate text-xs text-ink-secondary">
                        {auth.user.email}
                      </p>
                    </div>
                  </div>

                  {/* Workspace switcher */}
                  <ModeSwitcherPill
                    activeMode="customer"
                    pendingMode={auth.transitionTarget}
                    disabled={auth.switchingMode}
                    onSelectCustomer={() => auth.setMode('customer')}
                    onSelectOrganizer={() => void handleSwitchToOrganizer()}
                  />

                  {/* Lower sidebar section fades cleanly while header & pill stay pinned */}
                  <div className={modeNavFadeClass(auth.modeMotion, '/konto')}>
                    {/* Desktop sidebar nav */}
                    <nav
                      aria-label={tr('Nawigacja konta', 'Account navigation')}
                      className="mt-4 hidden space-y-1 lg:block"
                    >
                      {navItems.map((item) => {
                        const active = activeTab === item.id;
                        return (
                          <button
                            key={item.id}
                            type="button"
                            onClick={() => selectTab(item.id)}
                            className={`flex w-full items-center justify-between gap-2 rounded-[var(--radius-control)] px-3 py-2.5 text-sm font-medium transition-colors cursor-pointer focus-ring ${
                              active
                                ? 'bg-brand-50 text-brand-700 dark:bg-brand-100/70'
                                : 'text-ink-secondary hover:bg-surface-subtle hover:text-ink'
                            }`}
                          >
                            <span className="flex items-center gap-2.5">
                              {item.icon}
                              {item.label}
                            </span>
                            {typeof item.badge === 'number' && item.badge > 0 ? (
                              <span
                                className={`inline-flex min-w-5 items-center justify-center rounded-full px-1.5 py-0.5 text-[11px] font-semibold tabular-nums ${
                                  active
                                    ? 'bg-brand-500 text-white'
                                    : 'bg-surface-subtle text-ink-secondary'
                                }`}
                              >
                                {item.badge}
                              </span>
                            ) : null}
                          </button>
                        );
                      })}
                    </nav>

                    <div className="mt-4 hidden space-y-1 border-t border-line pt-3 lg:block">
                      {auth.user.roles.includes('admin') ? (
                        <Link
                          href="/admin"
                          className="flex items-center gap-2.5 rounded-[var(--radius-control)] px-3 py-2 text-xs font-semibold text-brand-600 transition-colors hover:bg-brand-50"
                        >
                          <IconShieldCheck className="h-4 w-4" />
                          {tr('Panel administratora', 'Admin panel')}
                        </Link>
                      ) : null}
                      <Link
                        href="/wiadomosci"
                        className="flex items-center gap-2.5 rounded-[var(--radius-control)] px-3 py-2 text-xs font-medium text-ink-secondary transition-colors hover:bg-surface-subtle hover:text-ink"
                      >
                        <IconMessage className="h-4 w-4" />
                        {tr('Wiadomości', 'Messages')}
                      </Link>
                      <Link
                        href="/szukaj"
                        className="flex items-center gap-2.5 rounded-[var(--radius-control)] px-3 py-2 text-xs font-medium text-ink-secondary transition-colors hover:bg-surface-subtle hover:text-ink"
                      >
                        <IconSearch className="h-4 w-4" />
                        {tr('Przeglądaj zajęcia', 'Browse activities')}
                      </Link>
                      <button
                        type="button"
                        disabled={loggingOut}
                        onClick={() => void handleLogout()}
                        className="flex w-full items-center gap-2.5 rounded-[var(--radius-control)] px-3 py-2 text-xs font-medium text-ink-secondary transition-colors hover:bg-danger-50 hover:text-danger-600 focus-ring cursor-pointer"
                      >
                        <IconLogOut className="h-4 w-4" />
                        {loggingOut
                          ? tr('Wylogowywanie...', 'Logging out...')
                          : tr('Wyloguj się', 'Log out')}
                      </button>
                    </div>
                  </div>
                </div>

                {!auth.hasOrganizerAccess ? (
                  <div className="hidden rounded-[var(--radius-card)] border border-brand-200/80 bg-gradient-to-br from-brand-50 via-surface to-surface p-4 shadow-xs lg:block">
                    <p className="font-display text-sm font-semibold text-ink">
                      {tr('Prowadzisz zajęcia?', 'Do you run classes?')}
                    </p>
                    <p className="mt-1 text-xs leading-relaxed text-ink-secondary">
                      {tr(
                        'Dodawaj oferty, grupy i przyjmuj zapisy online w jednym miejscu.',
                        'Publish offers, manage groups, and accept online bookings in one place.',
                      )}
                    </p>
                    <button
                      type="button"
                      disabled={auth.switchingMode}
                      onClick={() => void handleSwitchToOrganizer()}
                      className={composeButtonClasses('soft', 'sm', true, 'mt-3 text-xs')}
                    >
                      {auth.switchingMode
                        ? tr('Aktywowanie...', 'Activating...')
                        : tr('Utwórz konto organizatora', 'Create an organizer account')}
                    </button>
                  </div>
                ) : null}
              </aside>

              {/* Main Workspace */}
              <div className={`min-w-0 space-y-5 ${modeStageClass(auth.modeMotion, '/konto')}`}>
                {/* Mobile horizontal tab bar */}
                <div className="grid grid-cols-5 gap-1 rounded-[var(--radius-control)] border border-line bg-surface p-1 shadow-xs lg:hidden">
                  {navItems.map((item) => {
                    const active = activeTab === item.id;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => selectTab(item.id)}
                        className={`inline-flex items-center justify-center gap-1.5 rounded-lg px-2 py-2 text-xs font-medium transition-colors cursor-pointer ${
                          active
                            ? 'bg-brand-500 text-white shadow-xs'
                            : 'text-ink-secondary hover:bg-surface-subtle hover:text-ink'
                        }`}
                      >
                        {item.icon}
                        <span className="truncate">{item.shortLabel}</span>
                      </button>
                    );
                  })}
                </div>

                {notice ? (
                  <div
                    role={notice.isError ? 'alert' : 'status'}
                    className={`flex items-start justify-between gap-3 rounded-[var(--radius-card)] border px-4 py-3 text-sm font-medium ${
                      notice.isError
                        ? 'border-danger-600/20 bg-danger-50 text-danger-600'
                        : 'border-success-600/20 bg-success-50 text-success-600'
                    }`}
                  >
                    <span className="flex items-start gap-2">
                      {!notice.isError ? (
                        <IconCheckCircle className="mt-0.5 h-4 w-4 shrink-0" />
                      ) : null}
                      {notice.message}
                    </span>
                    <button
                      type="button"
                      aria-label={tr('Zamknij komunikat', 'Dismiss notice')}
                      onClick={() => setNotice(null)}
                      className="rounded p-0.5 transition-opacity hover:opacity-70 focus-ring"
                    >
                      <IconX className="h-4 w-4" />
                    </button>
                  </div>
                ) : null}

                {activeTab === 'bookings' ? (
                  <AccountBookingsTab
                    bookings={bookings}
                    loading={bookingsLoading}
                    error={bookingsError}
                    participantCount={participants.length}
                    onReload={() => setReloadTick((v) => v + 1)}
                    onBookingUpdated={(updated) =>
                      setBookings((prev) => {
                        const next = prev.map((item) =>
                          item.id === updated.id ? updated : item,
                        );
                        if (accountCache && accountCache.userId === authUserId) {
                          accountCache = { ...accountCache, bookings: next };
                        }
                        return next;
                      })
                    }
                    onBookingRemoved={(removedId) =>
                      setBookings((prev) => {
                        const next = prev.filter((item) => item.id !== removedId);
                        if (accountCache && accountCache.userId === authUserId) {
                          accountCache = { ...accountCache, bookings: next };
                        }
                        return next;
                      })
                    }
                    onNotify={setNotice}
                  />
                ) : activeTab === 'passes' ? (
                  <AccountPassesTab />
                ) : activeTab === 'favorites' ? (
                  <AccountFavoritesTab onNotify={setNotice} />
                ) : activeTab === 'participants' ? (
                  <AccountParticipantsTab
                    participants={participants}
                    loading={participantsLoading}
                    error={participantsError}
                    onReload={() => setReloadTick((v) => v + 1)}
                    onParticipantsChange={setParticipants}
                    onNotify={setNotice}
                  />
                ) : (
                  <AccountProfileTab onNotify={setNotice} />
                )}
              </div>
            </div>
          )}
        </Container>
      </main>
      <div className={modeNavFadeClass(auth.modeMotion, '/konto')}>
        <Footer />
      </div>
    </div>
  );
}
