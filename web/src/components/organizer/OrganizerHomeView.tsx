'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';

import { Footer } from '@/components/Footer';
import { Navbar } from '@/components/Navbar';
import { Badge } from '@/components/design-system/Badge';
import { LinkButton, composeButtonClasses } from '@/components/design-system/Button';
import { Card } from '@/components/design-system/Card';
import {
  IconActivity,
  IconArrowRight,
  IconBriefcase,
  IconCalendar,
  IconCheckCircle,
  IconChevronRight,
  IconExternalLink,
  IconLayers,
  IconMessage,
  IconPlus,
  IconSearch,
  IconShieldCheck,
  IconSwitchHorizontal,
  IconUser,
  IconUsers,
} from '@/components/design-system/icons';
import { Container } from '@/components/design-system/Layout';
import {
  displayInitial,
  priceLabel,
  statusTone,
} from '@/components/organizer/shared';
import { errorMessage, getJson } from '@/lib/api';
import { activityStatusLabelPl } from '@/lib/format';
import type {
  ChatThreadListResponse,
  ChatThreadSummary,
  OrganizerActivityListResponse,
  OrganizerActivitySummary,
  OrganizerProfileDto,
} from '@/lib/types';
import {
  modeNavFadeClass,
  modeStageClass,
  useAuth,
} from '@/providers/AuthProvider';
import { useLocale } from '@/providers/LocaleProvider';

interface OrganizerHomeCache {
  userId: string;
  profile: OrganizerProfileDto;
  activities: OrganizerActivitySummary[];
  threads: ChatThreadSummary[];
  unreadTotal: number;
}

let organizerHomeCache: OrganizerHomeCache | null = null;

export function OrganizerHomeView() {
  const auth = useAuth();
  const { locale, tr } = useLocale();
  const cached =
    auth.user && organizerHomeCache?.userId === auth.user.id
      ? organizerHomeCache
      : null;

  const [profile, setProfile] = useState<OrganizerProfileDto | null>(
    () => cached?.profile ?? null,
  );
  const [activities, setActivities] = useState<OrganizerActivitySummary[]>(
    () => cached?.activities ?? [],
  );
  const [threads, setThreads] = useState<ChatThreadSummary[]>(
    () => cached?.threads ?? [],
  );
  const [unreadTotal, setUnreadTotal] = useState(() => cached?.unreadTotal ?? 0);
  const [loading, setLoading] = useState(() => !cached);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [reloadTick, setReloadTick] = useState(0);
  const [switchError, setSwitchError] = useState<string | null>(null);

  useEffect(() => {
    const userId = auth.user?.id;
    if (!userId) return;

    let active = true;
    setLoadError(null);
    if (organizerHomeCache?.userId === userId) {
      setProfile(organizerHomeCache.profile);
      setActivities(organizerHomeCache.activities);
      setThreads(organizerHomeCache.threads);
      setUnreadTotal(organizerHomeCache.unreadTotal);
      setLoading(false);
    } else {
      setLoading(true);
    }

    Promise.all([
      getJson<OrganizerProfileDto>('/api/v1/organizer/profile'),
      getJson<OrganizerActivityListResponse>('/api/v1/organizer/activities'),
      getJson<ChatThreadListResponse>('/api/v1/chat/threads').catch(() => null),
    ])
      .then(([loadedProfile, loadedActivities, loadedChats]) => {
        if (!active) return;
        const nextThreads = loadedChats ? loadedChats.items.slice(0, 3) : [];
        const nextUnread = loadedChats ? loadedChats.unread_total : 0;
        organizerHomeCache = {
          userId,
          profile: loadedProfile,
          activities: loadedActivities.items,
          threads: nextThreads,
          unreadTotal: nextUnread,
        };
        setProfile(loadedProfile);
        setActivities(loadedActivities.items);
        if (loadedChats) {
          setThreads(nextThreads);
          setUnreadTotal(nextUnread);
        }
      })
      .catch((error: unknown) => {
        if (active) setLoadError(errorMessage(error));
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [auth.user?.id, reloadTick]);

  const stats = useMemo(() => {
    const published = activities.filter((a) => a.status === 'published').length;
    const drafts = activities.filter((a) => a.status === 'draft').length;
    const bookings = activities.reduce((sum, a) => sum + a.bookings_count, 0);
    const sessions = activities.reduce((sum, a) => sum + a.upcoming_sessions_count, 0);
    const groups = activities.reduce((sum, a) => sum + a.groups_count, 0);
    return { published, drafts, bookings, sessions, groups };
  }, [activities]);

  const sortedActivities = useMemo(() => {
    return [...activities].sort((a, b) => {
      if (a.status === 'published' && b.status !== 'published') return -1;
      if (b.status === 'published' && a.status !== 'published') return 1;
      return b.updated_at.localeCompare(a.updated_at);
    });
  }, [activities]);

  const profileComplete = Boolean(profile?.city && profile?.bio);
  const hasActivities = activities.length > 0;
  const hasPublished = stats.published > 0;
  const showChecklist = !loading && !loadError && (!profileComplete || !hasActivities || !hasPublished);

  const displayName =
    profile?.display_name ?? auth.user?.display_name ?? tr('Organizatorze', 'Organizer');

  const handleSwitchToCustomer = async () => {
    setSwitchError(null);
    try {
      await auth.switchMode('customer');
    } catch (err) {
      setSwitchError(errorMessage(err));
    }
  };

  return (
    <div className="min-h-screen flex flex-col bg-canvas">
      <Navbar />
      <main className={`flex-1 min-h-[calc(100vh-4rem)] overflow-x-clip ${modeStageClass(auth.modeMotion, '/')}`}>
        {/* Organizer Home Hero */}
        <section className="relative overflow-hidden border-b border-line bg-surface">
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 top-0 h-[24rem] bg-[radial-gradient(ellipse_75%_55%_at_50%_0%,rgba(109,74,255,0.12),transparent_72%)] dark:bg-[radial-gradient(ellipse_75%_55%_at_50%_0%,rgba(120,88,255,0.22),transparent_72%)]"
          />

          <Container className="relative py-10 sm:py-12 lg:py-14">
            <div className="flex flex-col gap-6 lg:flex-row lg:items-end lg:justify-between">
              <div className="max-w-2xl">
                <div className="flex flex-wrap items-center gap-2">
                  <Badge tone="brand">
                    <IconBriefcase className="h-3.5 w-3.5" />
                    {tr('Strona główna organizatora', 'Organizer home')}
                  </Badge>
                  {profile?.verified ? (
                    <Badge tone="success">
                      <IconShieldCheck className="h-3.5 w-3.5" />
                      {tr('Zweryfikowany profil', 'Verified profile')}
                    </Badge>
                  ) : null}
                </div>

                <h1 className="mt-4 font-display text-2xl font-bold tracking-[-0.025em] text-ink sm:text-4xl">
                  {tr(`Witaj, ${displayName}`, `Welcome, ${displayName}`)}
                </h1>
                <p className="mt-2.5 text-sm leading-relaxed text-ink-secondary sm:text-base">
                  {loading
                    ? tr(
                        'Ładowanie podsumowania Twojego studia organizatora...',
                        'Loading your organizer studio summary...',
                      )
                    : activities.length > 0
                      ? tr(
                          `Masz obecnie ${stats.published} publicznych ofert, ${stats.sessions} nadchodzących terminów oraz ${stats.bookings} zapisów uczestników.`,
                          `You currently have ${stats.published} public listings, ${stats.sessions} upcoming sessions, and ${stats.bookings} participant bookings.`,
                        )
                      : tr(
                          'Twoje centrum organizatora jest gotowe. Dodaj swoją pierwszą ofertę zajęć, utwórz grupy i zacznij przyjmować zapisy.',
                          'Your organizer hub is ready. Add your first activity listing, create groups, and start taking bookings.',
                        )}
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2.5">
                <LinkButton href="/organizer?new=1" variant="primary" size="md">
                  <IconPlus className="h-4 w-4" />
                  {tr('Nowe zajęcia', 'New activity')}
                </LinkButton>
                <LinkButton href="/organizer" variant="secondary" size="md">
                  {tr('Otwórz pełne studio', 'Open full studio')}
                  <IconArrowRight className="h-4 w-4" />
                </LinkButton>
                {profile?.slug ? (
                  <Link
                    href={`/organizator/${profile.slug}`}
                    className={composeButtonClasses('ghost', 'md', false)}
                  >
                    {tr('Wizytówka', 'Public profile')}
                    <IconExternalLink className="h-3.5 w-3.5" />
                  </Link>
                ) : null}
              </div>
            </div>

            {/* 4 KPI cards */}
            <div className="mt-8 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              {loading ? (
                Array.from({ length: 4 }, (_, idx) => (
                  <div
                    key={idx}
                    className="h-28 animate-pulse rounded-[var(--radius-card)] border border-line bg-surface-subtle"
                  />
                ))
              ) : (
                <>
                  <Link
                    href="/organizer?tab=activities"
                    className="group rounded-[var(--radius-card)] border border-line bg-canvas/70 p-4 shadow-xs transition-all hover:border-brand-300 hover:bg-surface focus-ring"
                  >
                    <div className="flex items-center justify-between text-xs font-medium text-ink-muted">
                      <span>{tr('Publiczne zajęcia', 'Public activities')}</span>
                      <IconLayers className="h-4 w-4 text-brand-500" />
                    </div>
                    <p className="mt-2 font-display text-2xl font-bold tabular-nums text-ink group-hover:text-brand-600 transition-colors">
                      {stats.published}
                    </p>
                    <p className="mt-0.5 text-xs text-ink-secondary">
                      {tr(`Prywatne szkice: ${stats.drafts}`, `Private drafts: ${stats.drafts}`)}
                    </p>
                  </Link>

                  <Link
                    href="/organizer?tab=roster"
                    className="group rounded-[var(--radius-card)] border border-line bg-canvas/70 p-4 shadow-xs transition-all hover:border-brand-300 hover:bg-surface focus-ring"
                  >
                    <div className="flex items-center justify-between text-xs font-medium text-ink-muted">
                      <span>{tr('Łącznie zapisów', 'Total bookings')}</span>
                      <IconUsers className="h-4 w-4 text-success-600" />
                    </div>
                    <p className="mt-2 font-display text-2xl font-bold tabular-nums text-ink group-hover:text-brand-600 transition-colors">
                      {stats.bookings}
                    </p>
                    <p className="mt-0.5 text-xs text-ink-secondary">
                      {tr(`Aktywne grupy: ${stats.groups}`, `Active groups: ${stats.groups}`)}
                    </p>
                  </Link>

                  <Link
                    href="/organizer?tab=activities"
                    className="group rounded-[var(--radius-card)] border border-line bg-canvas/70 p-4 shadow-xs transition-all hover:border-brand-300 hover:bg-surface focus-ring"
                  >
                    <div className="flex items-center justify-between text-xs font-medium text-ink-muted">
                      <span>{tr('Nadchodzące terminy', 'Upcoming sessions')}</span>
                      <IconCalendar className="h-4 w-4 text-brand-500" />
                    </div>
                    <p className="mt-2 font-display text-2xl font-bold tabular-nums text-ink group-hover:text-brand-600 transition-colors">
                      {stats.sessions}
                    </p>
                    <p className="mt-0.5 text-xs text-ink-secondary">
                      {tr('Otwarte do rezerwacji', 'Open for booking')}
                    </p>
                  </Link>

                  <Link
                    href="/wiadomosci"
                    className="group rounded-[var(--radius-card)] border border-line bg-canvas/70 p-4 shadow-xs transition-all hover:border-brand-300 hover:bg-surface focus-ring"
                  >
                    <div className="flex items-center justify-between text-xs font-medium text-ink-muted">
                      <span>{tr('Wiadomości', 'Messages')}</span>
                      <IconMessage className="h-4 w-4 text-brand-500" />
                    </div>
                    <p className="mt-2 font-display text-2xl font-bold tabular-nums text-ink group-hover:text-brand-600 transition-colors">
                      {unreadTotal}
                    </p>
                    <p className="mt-0.5 text-xs text-ink-secondary">
                      {unreadTotal > 0
                        ? tr('Nieprzeczytane w czatach', 'Unread in chats')
                        : tr('Wszystkie przeczytane', 'All caught up')}
                    </p>
                  </Link>
                </>
              )}
            </div>
          </Container>
        </section>

        {/* Main Organizer Content */}
        <section className="py-8 sm:py-10">
          <Container className="space-y-6">
            {loadError ? (
              <Card padding="lg" className="text-center">
                <p className="font-display text-lg font-semibold text-ink">
                  {tr(
                    'Nie udało się wczytać danych organizatora',
                    'Could not load organizer data',
                  )}
                </p>
                <p className="mt-1 text-sm text-ink-secondary">{loadError}</p>
                <div className="mt-5 flex justify-center gap-2">
                  <button
                    type="button"
                    onClick={() => setReloadTick((v) => v + 1)}
                    className={composeButtonClasses('primary', 'sm', false)}
                  >
                    {tr('Spróbuj ponownie', 'Try again')}
                  </button>
                  <LinkButton href="/organizer" variant="secondary" size="sm">
                    {tr('Przejdź do studia', 'Go to studio')}
                  </LinkButton>
                </div>
              </Card>
            ) : null}

            {/* Onboarding Checklist */}
            {showChecklist ? (
              <Card
                padding="md"
                className="border-brand-200/80 bg-gradient-to-r from-brand-50/90 via-surface to-surface"
              >
                <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
                  <div>
                    <p className="text-xs font-semibold uppercase tracking-[0.08em] text-brand-600">
                      {tr('Pierwsze kroki', 'Getting started')}
                    </p>
                    <h2 className="mt-1 font-display text-base font-bold text-ink">
                      {tr(
                        'Dokończ konfigurację swojego konta organizatora',
                        'Finish setting up your organizer account',
                      )}
                    </h2>
                  </div>
                  <div className="grid gap-2.5 sm:grid-cols-3">
                    {[
                      {
                        done: profileComplete,
                        label: tr('Uzupełnij wizytówkę', 'Complete public profile'),
                        href: '/organizer?tab=profile',
                      },
                      {
                        done: hasActivities,
                        label: tr('Dodaj pierwsze zajęcia', 'Add your first activity'),
                        href: '/organizer?new=1',
                      },
                      {
                        done: hasPublished,
                        label: tr('Opublikuj ofertę', 'Publish your listing'),
                        href: '/organizer?tab=activities',
                      },
                    ].map((step) => (
                      <Link
                        key={step.label}
                        href={step.href}
                        className={`flex items-center gap-2 rounded-xl border px-3.5 py-2.5 text-xs font-semibold transition-colors ${
                          step.done
                            ? 'border-success-600/25 bg-success-50/70 text-success-600'
                            : 'border-line bg-surface text-ink hover:border-brand-300 hover:text-brand-600'
                        }`}
                      >
                        <IconCheckCircle
                          className={`h-4 w-4 shrink-0 ${
                            step.done ? 'text-success-600' : 'text-ink-muted'
                          }`}
                        />
                        <span>{step.label}</span>
                      </Link>
                    ))}
                  </div>
                </div>
              </Card>
            ) : null}

            <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1.45fr)_minmax(0,1fr)]">
              {/* Left: Activities overview */}
              <Card padding="lg" className="space-y-5">
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <h2 className="font-display text-lg font-bold text-ink">
                      {tr('Twoje zajęcia', 'Your activities')}
                    </h2>
                    <p className="mt-0.5 text-xs text-ink-secondary">
                      {tr(
                        'Kliknij ofertę, aby zarządzać grupami, terminami i listą uczestników.',
                        'Click a listing to manage groups, sessions, and the participant roster.',
                      )}
                    </p>
                  </div>
                  {activities.length > 0 ? (
                    <Link
                      href="/organizer?tab=activities"
                      className="inline-flex items-center gap-1 text-xs font-semibold text-brand-600 hover:text-brand-700 shrink-0"
                    >
                      {tr(`Wszystkie (${activities.length})`, `All (${activities.length})`)}
                      <IconArrowRight className="h-3.5 w-3.5" />
                    </Link>
                  ) : null}
                </div>

                {loading ? (
                  <div className="space-y-3">
                    {[1, 2, 3].map((k) => (
                      <div
                        key={k}
                        className="h-18 animate-pulse rounded-xl border border-line bg-surface-subtle"
                      />
                    ))}
                  </div>
                ) : sortedActivities.length === 0 ? (
                  <div className="rounded-2xl border border-dashed border-line-strong bg-canvas/60 px-6 py-10 text-center">
                    <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-brand-100 text-brand-600">
                      <IconLayers className="h-6 w-6" />
                    </div>
                    <p className="mt-4 font-display text-base font-semibold text-ink">
                      {tr('Nie masz jeszcze żadnych zajęć', 'You have no activities yet')}
                    </p>
                    <p className="mx-auto mt-1 max-w-sm text-sm text-ink-secondary">
                      {tr(
                        'Utwórz pierwszą ofertę — możesz zapisać ją najpierw jako prywatny szkic i opublikować po dodaniu zdjęć oraz terminów.',
                        'Create your first listing — save it as a private draft at first and publish after adding photos and sessions.',
                      )}
                    </p>
                    <div className="mt-5 flex flex-wrap justify-center gap-2.5">
                      <LinkButton href="/organizer?new=1" variant="primary" size="sm">
                        <IconPlus className="h-4 w-4" />
                        {tr('Dodaj pierwsze zajęcia', 'Add your first activity')}
                      </LinkButton>
                      <LinkButton href="/dla-organizatorow" variant="secondary" size="sm">
                        {tr('Zobacz poradnik', 'View guide')}
                      </LinkButton>
                    </div>
                  </div>
                ) : (
                  <div className="divide-y divide-line">
                    {sortedActivities.slice(0, 6).map((act) => (
                      <div
                        key={act.id}
                        className="flex items-center justify-between gap-3 py-3.5 first:pt-1 last:pb-1"
                      >
                        <Link
                          href={`/organizer?activity=${act.id}`}
                          className="group flex min-w-0 flex-1 items-center gap-3.5 rounded-xl focus-ring"
                        >
                          <div className="h-12 w-16 shrink-0 overflow-hidden rounded-lg bg-brand-100">
                            {act.cover_image_url ? (
                              // eslint-disable-next-line @next/next/no-img-element
                              <img
                                src={act.cover_image_url}
                                alt={act.title}
                                className="h-full w-full object-cover"
                              />
                            ) : (
                              <div className="flex h-full w-full items-center justify-center font-display text-sm font-bold text-brand-700">
                                {displayInitial(act.title)}
                              </div>
                            )}
                          </div>
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-2">
                              <p className="truncate text-sm font-semibold text-ink group-hover:text-brand-600 transition-colors">
                                {act.title}
                              </p>
                              <Badge tone={statusTone(act.status)}>
                                {activityStatusLabelPl(act.status, locale)}
                              </Badge>
                            </div>
                            <p className="mt-0.5 text-xs text-ink-secondary">
                              {priceLabel(act, locale)} ·{' '}
                              {tr(
                                `${act.groups_count} gr. · ${act.upcoming_sessions_count} term. · ${act.bookings_count} zap.`,
                                `${act.groups_count} grp · ${act.upcoming_sessions_count} sess · ${act.bookings_count} bk`,
                              )}
                            </p>
                          </div>
                        </Link>

                        <div className="flex shrink-0 items-center gap-1.5">
                          {act.status === 'published' ? (
                            <Link
                              href={`/zajecia/${act.slug}`}
                              title={tr('Podgląd strony oferty', 'Preview listing page')}
                              aria-label={tr(
                                `Podgląd oferty ${act.title}`,
                                `Preview listing ${act.title}`,
                              )}
                              className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-line text-ink-secondary transition-colors hover:border-brand-300 hover:text-brand-600 focus-ring"
                            >
                              <IconExternalLink className="h-3.5 w-3.5" />
                            </Link>
                          ) : null}
                          <Link
                            href={`/organizer?activity=${act.id}`}
                            aria-label={tr(
                              `Zarządzaj ofertą ${act.title}`,
                              `Manage listing ${act.title}`,
                            )}
                            className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-ink-muted transition-colors hover:bg-surface-subtle hover:text-ink focus-ring"
                          >
                            <IconChevronRight className="h-4 w-4" />
                          </Link>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </Card>

              {/* Right column: Quick shortcuts, recent messages, switch mode */}
              <div className="space-y-6">
                <Card padding="md" className="space-y-4">
                  <h2 className="font-display text-base font-bold text-ink">
                    {tr('Szybkie narzędzia studia', 'Quick studio tools')}
                  </h2>
                  <div className="grid grid-cols-2 gap-2.5">
                    {[
                      {
                        href: '/organizer?tab=activities',
                        icon: <IconLayers className="h-4 w-4 text-brand-500" />,
                        title: tr('Zajęcia i grupy', 'Activities & groups'),
                        sub: tr('Oferty i terminy', 'Listings & sessions'),
                      },
                      {
                        href: '/organizer?tab=roster',
                        icon: <IconUsers className="h-4 w-4 text-brand-500" />,
                        title: tr('Lista zapisów', 'Bookings roster'),
                        sub: tr('Obecność i statusy', 'Attendance & statuses'),
                      },
                      {
                        href: '/wiadomosci',
                        icon: <IconMessage className="h-4 w-4 text-brand-500" />,
                        title: tr('Czaty grup', 'Group chats'),
                        sub:
                          unreadTotal > 0
                            ? tr(`${unreadTotal} nieprzeczytane`, `${unreadTotal} unread`)
                            : tr('Kontakt z grupą', 'Group messaging'),
                      },
                      {
                        href: '/organizer?tab=profile',
                        icon: <IconUser className="h-4 w-4 text-brand-500" />,
                        title: tr('Wizytówka', 'Public profile'),
                        sub: tr('Opis, miasto i link', 'Bio, city & link'),
                      },
                    ].map((tile) => (
                      <Link
                        key={tile.title}
                        href={tile.href}
                        className="group rounded-xl border border-line bg-canvas/70 p-3.5 transition-all hover:border-brand-300 hover:bg-surface focus-ring"
                      >
                        <div className="flex items-center justify-between">
                          <span className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-brand-100">
                            {tile.icon}
                          </span>
                          <IconChevronRight className="h-3.5 w-3.5 text-ink-muted transition-transform group-hover:translate-x-0.5 group-hover:text-brand-600" />
                        </div>
                        <p className="mt-3 font-display text-sm font-semibold text-ink">
                          {tile.title}
                        </p>
                        <p className="mt-0.5 text-xs text-ink-secondary">{tile.sub}</p>
                      </Link>
                    ))}
                  </div>
                </Card>

                {/* Recent chats */}
                <Card padding="md" className="space-y-4">
                  <div className="flex items-center justify-between gap-2">
                    <h2 className="font-display text-base font-bold text-ink">
                      {tr('Ostatnie rozmowy', 'Recent conversations')}
                    </h2>
                    <Link
                      href="/wiadomosci"
                      className="text-xs font-semibold text-brand-600 hover:text-brand-700"
                    >
                      {tr('Otwórz czat', 'Open chat')}
                    </Link>
                  </div>

                  {loading ? (
                    <div className="space-y-2.5">
                      {[1, 2].map((k) => (
                        <div
                          key={k}
                          className="h-14 animate-pulse rounded-xl border border-line bg-surface-subtle"
                        />
                      ))}
                    </div>
                  ) : threads.length === 0 ? (
                    <p className="rounded-xl border border-line bg-canvas/60 px-4 py-5 text-xs leading-relaxed text-ink-secondary">
                      {tr(
                        'Gdy uczestnicy zapiszą się na zajęcia lub wyślą wiadomość prywatną, ostatnie wątki pojawią się tutaj.',
                        'When participants book an activity or send a direct message, your recent threads will appear here.',
                      )}
                    </p>
                  ) : (
                    <div className="space-y-2">
                      {threads.map((thread) => {
                        const title =
                          thread.kind === 'direct'
                            ? thread.direct_peer_name ?? thread.activity_title
                            : thread.group_name
                              ? `${thread.activity_title} · ${thread.group_name}`
                              : thread.activity_title;
                        return (
                          <Link
                            key={thread.id}
                            href="/wiadomosci"
                            className="flex items-start justify-between gap-3 rounded-xl border border-line bg-canvas/60 px-3.5 py-2.5 transition-colors hover:border-brand-300 hover:bg-surface focus-ring"
                          >
                            <div className="min-w-0">
                              <p className="truncate text-xs font-semibold text-ink">
                                {title}
                              </p>
                              <p className="mt-0.5 truncate text-xs text-ink-secondary">
                                {thread.last_message?.body ??
                                  tr(
                                    'Rozpocznij rozmowę z grupą',
                                    'Start a conversation with the group',
                                  )}
                              </p>
                            </div>
                            {thread.unread_count > 0 ? (
                              <span className="inline-flex min-w-5 shrink-0 items-center justify-center rounded-full bg-brand-500 px-1.5 py-0.5 text-[11px] font-semibold text-white tabular-nums">
                                {thread.unread_count}
                              </span>
                            ) : null}
                          </Link>
                        );
                      })}
                    </div>
                  )}
                </Card>

                {/* Client mode / resources utility card */}
                <Card padding="md" className="bg-surface-subtle/50 space-y-3">
                  <div className="flex items-center gap-2 text-xs font-semibold text-ink">
                    <IconActivity className="h-4 w-4 text-brand-500" />
                    <span>{tr('Przydatne linki', 'Useful links')}</span>
                  </div>
                  <p className="text-xs leading-relaxed text-ink-secondary">
                    {tr(
                      'Możesz w każdej chwili sprawdzić publiczny katalog zajęć albo przełączyć się na widok klienta, aby zapisać się na inne kursy.',
                      'You can browse the public activity catalog at any time or switch to customer view to book other courses.',
                    )}
                  </p>
                  {switchError ? (
                    <p role="alert" className="text-xs font-medium text-danger-600">
                      {switchError}
                    </p>
                  ) : null}
                  <div className="flex flex-wrap gap-2 pt-1">
                    <LinkButton href="/szukaj" variant="secondary" size="sm">
                      <IconSearch className="h-3.5 w-3.5" />
                      {tr('Podgląd katalogu', 'Browse catalog')}
                    </LinkButton>
                    <LinkButton href="/dla-organizatorow" variant="ghost" size="sm">
                      {tr('Jak to działa', 'How it works')}
                    </LinkButton>
                    <button
                      type="button"
                      disabled={auth.switchingMode}
                      onClick={() => void handleSwitchToCustomer()}
                      className={composeButtonClasses('soft', 'sm', false)}
                    >
                      <IconSwitchHorizontal className="h-3.5 w-3.5" />
                      {auth.switchingMode
                        ? tr('Przełączanie...', 'Switching...')
                        : tr('Widok klienta', 'Customer view')}
                    </button>
                  </div>
                </Card>
              </div>
            </div>
          </Container>
        </section>
      </main>
      <div className={modeNavFadeClass(auth.modeMotion, '/')}>
        <Footer />
      </div>
    </div>
  );
}
