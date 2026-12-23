'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';

import { Footer } from '@/components/Footer';
import { ModeSwitcherPill } from '@/components/ModeSwitcherPill';
import { Navbar } from '@/components/Navbar';
import { Badge } from '@/components/design-system/Badge';
import { LinkButton, composeButtonClasses } from '@/components/design-system/Button';
import { Card } from '@/components/design-system/Card';
import { Container } from '@/components/design-system/Layout';
import {
  IconActivity,
  IconBriefcase,
  IconCalendar,
  IconCheckCircle,
  IconChevronRight,
  IconLayers,
  IconMessage,
  IconPlus,
  IconShieldCheck,
  IconSparkles,
  IconSwitchHorizontal,
  IconUser,
  IconUsers,
  IconX,
} from '@/components/design-system/icons';
import { ActivityEditor } from '@/components/organizer/ActivityEditor';
import {
  ActivitiesCatalogView,
  ActivityWorkspaceView,
} from '@/components/organizer/ActivityPanels';
import { OrganizerProfileView } from '@/components/organizer/ProfileSection';
import { RosterPanel } from '@/components/organizer/RosterPanel';
import {
  activityFormFromSummary,
  activityRequestFromSummary,
  displayInitial,
  hasOrganizerAccess,
  newActivityForm,
  priceLabel,
  statusTone,
  type ActivityForm,
} from '@/components/organizer/shared';
import { ApiError, errorMessage, getJson, putJson } from '@/lib/api';
import { activityStatusLabelPl } from '@/lib/format';
import type {
  ActivityStatusDto,
  CategorySummary,
  OrganizerActivityDetail,
  OrganizerActivityListResponse,
  OrganizerActivitySummary,
  OrganizerProfileDto,
  OrganizerRosterResponse,
} from '@/lib/types';
import {
  modeNavFadeClass,
  modeStageClass,
  useAuth,
} from '@/providers/AuthProvider';

type OrganizerNav = 'overview' | 'activities' | 'roster' | 'profile';

interface OrganizerStudioCache {
  userId: string;
  profile: OrganizerProfileDto;
  activities: OrganizerActivitySummary[];
  categories: CategorySummary[];
}

let organizerStudioCache: OrganizerStudioCache | null = null;

interface LoadIssue {
  unavailable: boolean;
  message: string;
}

function toLoadIssue(error: unknown): LoadIssue {
  return {
    unavailable: error instanceof ApiError && error.status === 503,
    message: errorMessage(error),
  };
}

function GuestPanel() {
  return (
    <Card padding="lg" className="mx-auto max-w-lg text-center">
      <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-brand-100 text-brand-600">
        <IconBriefcase className="h-6 w-6" />
      </div>
      <h1 className="mt-4 font-display text-2xl font-bold tracking-[-0.02em] text-ink">
        Panel organizatora
      </h1>
      <p className="mt-2 text-sm leading-relaxed text-ink-secondary">
        Zaloguj się, aby publikować zajęcia, zarządzać grupami, terminami i listami zapisów.
      </p>
      <div className="mt-6 flex flex-col gap-2.5 sm:flex-row sm:justify-center">
        <LinkButton href="/logowanie" variant="primary" size="md">
          Zaloguj się
        </LinkButton>
        <LinkButton href="/rejestracja" variant="secondary" size="md">
          Załóż darmowe konto
        </LinkButton>
      </div>
    </Card>
  );
}

function ActivateOrganizerPanel() {
  const auth = useAuth();
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const onActivate = async () => {
    setErrorMsg(null);
    try {
      await auth.switchMode('organizer');
    } catch (error) {
      setErrorMsg(errorMessage(error));
    }
  };

  return (
    <Card
      padding="lg"
      className="mx-auto max-w-2xl border-brand-200/80 bg-gradient-to-br from-brand-50/90 via-surface to-surface"
    >
      <div className="flex flex-col items-center text-center">
        <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-brand-500 text-white shadow-card">
          <IconSparkles className="h-7 w-7" />
        </div>
        <h1 className="mt-5 font-display text-2xl font-bold tracking-[-0.025em] text-ink sm:text-3xl">
          Otwórz swoje studio organizatora
        </h1>
        <p className="mt-2 max-w-lg text-sm leading-relaxed text-ink-secondary">
          Aktywuj bezpłatny profil organizatora na istniejącym koncie i zacznij przyjmować zapisy na swoje kursy, lekcje i warsztaty.
        </p>

        <div className="mt-6 grid w-full gap-3 text-left sm:grid-cols-3">
          {[
            ['Pełna kontrola', 'Twórz oferty, ustalaj limity miejsc i zarządzaj harmonogramem z jednego panelu.'],
            ['Grupy i czaty', 'Każda grupa zajęć automatycznie otrzymuje dedykowany czat z uczestnikami.'],
            ['Jedno konto', 'Przełączasz się między trybem klienta i organizatora w dowolnym momencie.'],
          ].map(([title, desc]) => (
            <div
              key={title}
              className="rounded-xl border border-line bg-surface p-3.5 shadow-xs"
            >
              <p className="font-display text-sm font-semibold text-ink">{title}</p>
              <p className="mt-1 text-xs leading-relaxed text-ink-secondary">{desc}</p>
            </div>
          ))}
        </div>

        {errorMsg ? (
          <p role="alert" className="mt-4 text-xs font-medium text-danger-600">
            {errorMsg}
          </p>
        ) : null}

        <div className="mt-7 flex flex-wrap items-center justify-center gap-3">
          <button
            type="button"
            disabled={auth.switchingMode}
            onClick={() => void onActivate()}
            className={composeButtonClasses('primary', 'lg', false)}
          >
            <IconSwitchHorizontal className="h-4 w-4" />
            {auth.switchingMode ? 'Aktywowanie...' : 'Aktywuj konto organizatora'}
          </button>
          <LinkButton href="/konto" variant="secondary" size="lg">
            Wróć do konta klienta
          </LinkButton>
        </div>
      </div>
    </Card>
  );
}

export default function OrganizerPage() {
  const auth = useAuth();
  const router = useRouter();

  useEffect(() => {
    router.prefetch('/konto');
  }, [router]);

  const cachedStudio =
    auth.user && organizerStudioCache?.userId === auth.user.id
      ? organizerStudioCache
      : null;

  const [nav, setNav] = useState<OrganizerNav>('overview');
  const [profile, setProfile] = useState<OrganizerProfileDto | null>(
    () => cachedStudio?.profile ?? null,
  );
  const [activities, setActivities] = useState<OrganizerActivitySummary[]>(
    () => cachedStudio?.activities ?? [],
  );
  const [categories, setCategories] = useState<CategorySummary[]>(
    () => cachedStudio?.categories ?? [],
  );
  const [loading, setLoading] = useState(() => !cachedStudio);
  const [loadError, setLoadError] = useState<LoadIssue | null>(null);
  const [reload, setReload] = useState(0);

  const [editor, setEditor] = useState<ActivityForm | null>(null);
  const [selected, setSelected] = useState<OrganizerActivityDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);

  const [roster, setRoster] = useState<OrganizerRosterResponse | null>(null);
  const [rosterActivityId, setRosterActivityId] = useState<string | null>(null);
  const [rosterLoading, setRosterLoading] = useState(false);
  const [rosterError, setRosterError] = useState<string | null>(null);

  const [statusBusy, setStatusBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ isError: boolean; message: string } | null>(
    null,
  );
  const [initialIntentApplied, setInitialIntentApplied] = useState(false);

  const allowed =
    auth.loaded && Boolean(auth.user) && hasOrganizerAccess(auth.user?.roles);

  useEffect(() => {
    if (!allowed || !auth.user) return;
    if (!auth.isOrganizerMode) auth.setMode('organizer');

    let active = true;
    const userId = auth.user.id;
    setLoadError(null);

    if (organizerStudioCache?.userId === userId) {
      setProfile(organizerStudioCache.profile);
      setActivities(organizerStudioCache.activities);
      setCategories(organizerStudioCache.categories);
      setLoading(false);
    } else if (!profile) {
      setLoading(true);
    }

    Promise.all([
      getJson<OrganizerProfileDto>('/api/v1/organizer/profile'),
      getJson<OrganizerActivityListResponse>('/api/v1/organizer/activities'),
      getJson<CategorySummary[]>('/api/v1/categories'),
    ])
      .then(([loadedProfile, loadedActivities, loadedCategories]) => {
        if (!active) return;
        organizerStudioCache = {
          userId,
          profile: loadedProfile,
          activities: loadedActivities.items,
          categories: loadedCategories,
        };
        setProfile(loadedProfile);
        setActivities(loadedActivities.items);
        setCategories(loadedCategories);
      })
      .catch((error: unknown) => {
        if (active) setLoadError(toLoadIssue(error));
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [allowed, reload]);

  const stats = useMemo(() => {
    const published = activities.filter((a) => a.status === 'published').length;
    const drafts = activities.filter((a) => a.status === 'draft').length;
    const bookings = activities.reduce((sum, a) => sum + a.bookings_count, 0);
    const sessions = activities.reduce((sum, a) => sum + a.upcoming_sessions_count, 0);
    const groups = activities.reduce((sum, a) => sum + a.groups_count, 0);
    return { published, drafts, bookings, sessions, groups };
  }, [activities]);

  const loadRoster = (activityId: string) => {
    setRosterActivityId(activityId);
    setRosterLoading(true);
    setRosterError(null);

    getJson<OrganizerRosterResponse>(
      `/api/v1/organizer/activities/${activityId}/bookings`,
    )
      .then((loaded) => setRoster(loaded))
      .catch((error: unknown) => {
        setRoster(null);
        setRosterError(errorMessage(error));
      })
      .finally(() => setRosterLoading(false));
  };

  const openActivityWorkspace = (activityId: string) => {
    setNav('activities');
    setDetailLoading(true);
    setNotice(null);

    getJson<OrganizerActivityDetail>(`/api/v1/organizer/activities/${activityId}`)
      .then((detail) => setSelected(detail))
      .catch((error: unknown) => {
        setSelected(null);
        setNotice({ isError: true, message: errorMessage(error) });
      })
      .finally(() => setDetailLoading(false));
  };

  const openGlobalRoster = (activityId?: string) => {
    setSelected(null);
    setNav('roster');
    const targetId = activityId ?? rosterActivityId ?? activities[0]?.id ?? null;
    if (targetId) loadRoster(targetId);
  };

  useEffect(() => {
    if (!allowed || loading || initialIntentApplied || !profile) return;
    setInitialIntentApplied(true);

    if (typeof window === 'undefined') return;
    const params = new URLSearchParams(window.location.search);
    const tabParam = params.get('tab');
    const activityParam = params.get('activity');
    const createNew = params.get('new') === '1';

    if (createNew) {
      setEditor(newActivityForm(categories));
      setNav('activities');
      window.history.replaceState(null, '', '/organizer');
      return;
    }

    if (activityParam && activities.some((a) => a.id === activityParam)) {
      openActivityWorkspace(activityParam);
      window.history.replaceState(null, '', '/organizer');
      return;
    }

    if (tabParam === 'activities' || tabParam === 'profile' || tabParam === 'overview') {
      setNav(tabParam);
      window.history.replaceState(null, '', '/organizer');
    } else if (tabParam === 'roster') {
      openGlobalRoster();
      window.history.replaceState(null, '', '/organizer');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [allowed, loading, initialIntentApplied, profile]);

  const startNewActivity = () => {
    setEditor(newActivityForm(categories));
    setNotice(null);
  };

  const startEditActivity = (activity: OrganizerActivitySummary) => {
    setNotice(null);
    if (selected && selected.activity.id === activity.id) {
      setEditor(activityFormFromSummary(selected.activity));
      return;
    }
    getJson<OrganizerActivityDetail>(`/api/v1/organizer/activities/${activity.id}`)
      .then((detail) => setEditor(activityFormFromSummary(detail.activity)))
      .catch((error: unknown) =>
        setNotice({ isError: true, message: errorMessage(error) }),
      );
  };

  const onDetailUpdated = (detail: OrganizerActivityDetail) => {
    setSelected(detail);
    setReload((v) => v + 1);
    if (rosterActivityId === detail.activity.id) {
      loadRoster(detail.activity.id);
    }
  };

  const changeStatus = async (
    activity: OrganizerActivitySummary,
    target: ActivityStatusDto,
  ) => {
    setStatusBusy(activity.id);
    setNotice(null);
    try {
      const detail = await getJson<OrganizerActivityDetail>(
        `/api/v1/organizer/activities/${activity.id}`,
      );
      const payload = activityRequestFromSummary(detail.activity, target);
      const updated = await putJson<typeof payload, OrganizerActivityDetail>(
        `/api/v1/organizer/activities/${activity.id}`,
        payload,
      );
      setNotice({
        isError: false,
        message: `Zmieniono status zajęć „${updated.activity.title}” na ${activityStatusLabelPl(target).toLowerCase()}.`,
      });
      if (selected && selected.activity.id === updated.activity.id) {
        setSelected(updated);
      }
      setReload((v) => v + 1);
    } catch (error) {
      setNotice({ isError: true, message: errorMessage(error) });
    } finally {
      setStatusBusy(null);
    }
  };

  const switchToCustomer = async () => {
    try {
      await auth.switchMode('customer', { navigateTo: '/konto' });
    } catch (error) {
      setNotice({ isError: true, message: errorMessage(error) });
    }
  };

  useEffect(() => {
    if (!notice || notice.isError) return;
    const timer = window.setTimeout(() => setNotice(null), 5_000);
    return () => window.clearTimeout(timer);
  }, [notice]);

  const navItems: Array<{
    id: OrganizerNav;
    label: string;
    shortLabel: string;
    icon: React.ReactNode;
    badge?: number;
  }> = [
    {
      id: 'overview',
      label: 'Przegląd',
      shortLabel: 'Przegląd',
      icon: <IconActivity className="h-4 w-4" />,
    },
    {
      id: 'activities',
      label: 'Zajęcia',
      shortLabel: 'Zajęcia',
      icon: <IconLayers className="h-4 w-4" />,
      badge: activities.length,
    },
    {
      id: 'roster',
      label: 'Zapisy',
      shortLabel: 'Zapisy',
      icon: <IconUsers className="h-4 w-4" />,
      badge: stats.bookings,
    },
    {
      id: 'profile',
      label: 'Profil organizatora',
      shortLabel: 'Profil',
      icon: <IconUser className="h-4 w-4" />,
    },
  ];

  const handleNavClick = (id: OrganizerNav) => {
    setNotice(null);
    if (id === 'roster') {
      openGlobalRoster();
      return;
    }
    setSelected(null);
    setNav(id);
  };

  const profileNeedsPolish = Boolean(profile && (!profile.city || !profile.bio));

  return (
    <div className="min-h-screen flex flex-col bg-canvas">
      <Navbar />
      <main className="flex-1 min-h-[calc(100vh-4rem)] overflow-x-clip py-6 sm:py-10">
        <Container>
          {!auth.loaded ? (
            <div className="grid gap-6 lg:grid-cols-[264px_minmax(0,1fr)]">
              <div className="h-96 animate-pulse rounded-[var(--radius-card)] border border-line bg-surface" />
              <div className="space-y-4">
                <div className="h-28 animate-pulse rounded-[var(--radius-card)] border border-line bg-surface" />
                <div className="h-64 animate-pulse rounded-[var(--radius-card)] border border-line bg-surface" />
              </div>
            </div>
          ) : !auth.user ? (
            <GuestPanel />
          ) : !allowed ? (
            <ActivateOrganizerPanel />
          ) : loadError ? (
            <Card padding="lg" className="mx-auto max-w-xl text-center">
              <h1 className="font-display text-xl font-bold text-ink">
                {loadError.unavailable
                  ? 'Panel wymaga bazy PostgreSQL'
                  : 'Nie udało się wczytać panelu organizatora'}
              </h1>
              <p className="mt-2 text-sm text-ink-secondary">{loadError.message}</p>
              <div className="mt-5 flex justify-center gap-2">
                <button
                  type="button"
                  onClick={() => setReload((v) => v + 1)}
                  className={composeButtonClasses('primary', 'sm', false)}
                >
                  Spróbuj ponownie
                </button>
                <LinkButton href="/konto" variant="secondary" size="sm">
                  Wróć do konta
                </LinkButton>
              </div>
            </Card>
          ) : (
            <div className="grid items-start gap-6 lg:grid-cols-[264px_minmax(0,1fr)] lg:gap-8">
              {/* Left Studio Sidebar */}
              <aside className="space-y-4 lg:sticky lg:top-22">
                <div className="rounded-[var(--radius-card)] border border-line bg-surface p-4 shadow-xs lg:min-h-[26rem]">
                  <div className="flex items-center gap-3">
                    <button
                      type="button"
                      onClick={() => handleNavClick('profile')}
                      title="Profil organizatora"
                      className="relative shrink-0 rounded-full focus-ring cursor-pointer"
                    >
                      {auth.user.avatar_url ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={auth.user.avatar_url}
                          alt={profile?.display_name ?? auth.user.display_name}
                          className="h-12 w-12 rounded-full object-cover"
                        />
                      ) : (
                        <div className="flex h-12 w-12 items-center justify-center rounded-full bg-brand-100 font-display text-base font-bold text-brand-700">
                          {displayInitial(profile?.display_name ?? auth.user.display_name)}
                        </div>
                      )}
                    </button>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <p className="truncate font-display text-sm font-bold text-ink">
                          {profile?.display_name ?? auth.user.display_name}
                        </p>
                        {profile?.verified ? (
                          <IconShieldCheck className="h-3.5 w-3.5 shrink-0 text-success-600" />
                        ) : null}
                      </div>
                      <p className="truncate text-xs text-ink-secondary">
                        {profile?.city ?? auth.user.email}
                      </p>
                    </div>
                  </div>

                  {/* Workspace switcher */}
                  <ModeSwitcherPill
                    activeMode="organizer"
                    pendingMode={auth.transitionTarget}
                    disabled={auth.switchingMode}
                    onSelectCustomer={() => void switchToCustomer()}
                    onSelectOrganizer={() => {}}
                  />

                  {/* Lower sidebar section fades cleanly while header & pill stay pinned */}
                  <div className={modeNavFadeClass(auth.modeMotion, '/organizer')}>
                    <button
                      type="button"
                      disabled={loading}
                      onClick={startNewActivity}
                      className={composeButtonClasses('primary', 'sm', true, 'mt-3')}
                    >
                      <IconPlus className="h-4 w-4" />
                      Nowe zajęcia
                    </button>

                    {/* Desktop Nav */}
                    <nav
                      aria-label="Nawigacja panelu organizatora"
                      className="mt-4 hidden space-y-1 lg:block"
                    >
                      {navItems.map((item) => {
                        const active = nav === item.id;
                        return (
                          <button
                            key={item.id}
                            type="button"
                            onClick={() => handleNavClick(item.id)}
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

                    <div className="mt-4 hidden border-t border-line pt-3 lg:block">
                      <Link
                        href="/wiadomosci"
                        className="flex items-center gap-2.5 rounded-[var(--radius-control)] px-3 py-2 text-xs font-medium text-ink-secondary transition-colors hover:bg-surface-subtle hover:text-ink"
                      >
                        <IconMessage className="h-4 w-4" />
                        Wiadomości i czaty grup
                      </Link>
                    </div>
                  </div>
                </div>
              </aside>

              {/* Main Studio Content */}
              <div className={`min-w-0 space-y-5 ${modeStageClass(auth.modeMotion, '/organizer')}`}>
                {/* Mobile horizontal nav */}
                <div className="grid grid-cols-4 gap-1 rounded-[var(--radius-control)] border border-line bg-surface p-1 shadow-xs lg:hidden">
                  {navItems.map((item) => {
                    const active = nav === item.id;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => handleNavClick(item.id)}
                        className={`inline-flex items-center justify-center gap-1 rounded-lg px-2 py-2 text-xs font-medium transition-colors cursor-pointer ${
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
                      aria-label="Zamknij komunikat"
                      onClick={() => setNotice(null)}
                      className="rounded p-0.5 transition-opacity hover:opacity-70 focus-ring"
                    >
                      <IconX className="h-4 w-4" />
                    </button>
                  </div>
                ) : null}

                {loading || !profile ? (
                  <div className="space-y-4">
                    <div className="h-28 animate-pulse rounded-[var(--radius-card)] border border-line bg-surface" />
                    <div className="h-64 animate-pulse rounded-[var(--radius-card)] border border-line bg-surface" />
                  </div>
                ) : nav === 'overview' ? (
                  <div className="space-y-6">
                    <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
                      <div>
                        <h1 className="font-display text-2xl font-bold tracking-[-0.025em] text-ink">
                          Witaj, {profile.display_name}
                        </h1>
                        <p className="mt-1 text-sm text-ink-secondary">
                          Przegląd Twojej oferty, nadchodzących terminów i zapisów uczestników.
                        </p>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <LinkButton href="/wiadomosci" variant="secondary" size="sm">
                          <IconMessage className="h-4 w-4" />
                          Wiadomości
                        </LinkButton>
                        <button
                          type="button"
                          onClick={startNewActivity}
                          className={composeButtonClasses('primary', 'sm', false)}
                        >
                          <IconPlus className="h-4 w-4" />
                          Nowe zajęcia
                        </button>
                      </div>
                    </div>

                    {/* 4 KPI cards */}
                    <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
                      {[
                        {
                          label: 'Publiczne',
                          value: stats.published,
                          sub: `Prywatne: ${stats.drafts}`,
                          icon: <IconLayers className="h-4 w-4 text-brand-500" />,
                        },
                        {
                          label: 'Łącznie zapisów',
                          value: stats.bookings,
                          sub: 'Na wszystkie zajęcia',
                          icon: <IconUsers className="h-4 w-4 text-success-600" />,
                        },
                        {
                          label: 'Nadchodzące terminy',
                          value: stats.sessions,
                          sub: 'Otwarte do zapisu',
                          icon: <IconCalendar className="h-4 w-4 text-brand-500" />,
                        },
                        {
                          label: 'Aktywne grupy',
                          value: stats.groups,
                          sub: 'Z dedykowanym czatem',
                          icon: <IconMessage className="h-4 w-4 text-ink-muted" />,
                        },
                      ].map((kpi) => (
                        <div
                          key={kpi.label}
                          className="rounded-[var(--radius-card)] border border-line bg-surface p-4 shadow-xs"
                        >
                          <div className="flex items-center justify-between text-xs font-medium text-ink-muted">
                            <span>{kpi.label}</span>
                            {kpi.icon}
                          </div>
                          <p className="mt-2 font-display text-2xl font-bold tabular-nums text-ink">
                            {kpi.value}
                          </p>
                          <p className="mt-0.5 text-xs text-ink-secondary">{kpi.sub}</p>
                        </div>
                      ))}
                    </div>

                    {profileNeedsPolish ? (
                      <Card
                        padding="md"
                        className="border-brand-200/80 bg-gradient-to-r from-brand-50 via-surface to-surface"
                      >
                        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                          <div>
                            <p className="font-display text-sm font-bold text-ink">
                              Uzupełnij wizytówkę organizatora
                            </p>
                            <p className="mt-0.5 text-xs text-ink-secondary">
                              Dodaj opis działalności i miasto — profile z pełnym opisem budują większe zaufanie uczestników.
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={() => setNav('profile')}
                            className={composeButtonClasses('soft', 'sm', false, 'shrink-0')}
                          >
                            Uzupełnij profil
                          </button>
                        </div>
                      </Card>
                    ) : null}

                    <Card padding="md" className="space-y-4">
                      <div className="flex items-center justify-between gap-2">
                        <h2 className="font-display text-base font-bold text-ink">
                          Twoje zajęcia
                        </h2>
                        {activities.length > 0 ? (
                          <button
                            type="button"
                            onClick={() => setNav('activities')}
                            className="text-xs font-semibold text-brand-600 hover:text-brand-700 cursor-pointer"
                          >
                            Zobacz wszystkie ({activities.length})
                          </button>
                        ) : null}
                      </div>

                      {activities.length === 0 ? (
                        <div className="rounded-xl border border-dashed border-line-strong bg-canvas/60 px-6 py-8 text-center">
                          <p className="text-sm font-medium text-ink">
                            Nie masz jeszcze żadnych zajęć
                          </p>
                          <p className="mt-1 text-xs text-ink-secondary">
                            Utwórz swoją pierwszą ofertę w mniej niż 2 minuty.
                          </p>
                          <button
                            type="button"
                            onClick={startNewActivity}
                            className={composeButtonClasses('primary', 'sm', false, 'mt-4')}
                          >
                            <IconPlus className="h-4 w-4" />
                            Dodaj pierwsze zajęcia
                          </button>
                        </div>
                      ) : (
                        <div className="divide-y divide-line">
                          {activities.slice(0, 5).map((act) => (
                            <button
                              key={act.id}
                              type="button"
                              onClick={() => openActivityWorkspace(act.id)}
                              className="flex w-full items-center justify-between gap-4 py-3 text-left transition-colors hover:bg-surface-subtle/50 -mx-2 px-2 rounded-xl cursor-pointer"
                            >
                              <div className="flex min-w-0 items-center gap-3">
                                <div className="h-11 w-14 shrink-0 overflow-hidden rounded-lg bg-brand-100">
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
                                  <div className="flex items-center gap-2">
                                    <p className="truncate text-sm font-semibold text-ink">
                                      {act.title}
                                    </p>
                                    <Badge tone={statusTone(act.status)}>
                                      {activityStatusLabelPl(act.status)}
                                    </Badge>
                                  </div>
                                  <p className="mt-0.5 text-xs text-ink-secondary">
                                    {priceLabel(act)} · {act.groups_count} gr. ·{' '}
                                    {act.upcoming_sessions_count} term. ·{' '}
                                    {act.bookings_count} zap.
                                  </p>
                                </div>
                              </div>
                              <IconChevronRight className="h-4 w-4 shrink-0 text-ink-muted" />
                            </button>
                          ))}
                        </div>
                      )}
                    </Card>
                  </div>
                ) : nav === 'activities' ? (
                  detailLoading ? (
                    <div className="space-y-4">
                      <div className="h-36 animate-pulse rounded-[var(--radius-card)] border border-line bg-surface" />
                      <div className="h-64 animate-pulse rounded-[var(--radius-card)] border border-line bg-surface" />
                    </div>
                  ) : selected ? (
                    <ActivityWorkspaceView
                      detail={selected}
                      roster={roster}
                      rosterLoading={rosterLoading}
                      rosterError={rosterError}
                      statusBusy={statusBusy}
                      onBack={() => setSelected(null)}
                      onEdit={startEditActivity}
                      onStatus={(act, status) => void changeStatus(act, status)}
                      onDetailUpdated={onDetailUpdated}
                      onActivityDeleted={() => {
                        setSelected(null);
                        setReload((v) => v + 1);
                        setNotice({ isError: false, message: 'Zajęcia zostały usunięte.' });
                      }}
                      onRosterUpdated={(updated) => {
                        setRoster(updated);
                        setReload((v) => v + 1);
                      }}
                      onLoadRoster={loadRoster}
                      onNotify={setNotice}
                    />
                  ) : (
                    <ActivitiesCatalogView
                      activities={activities}
                      statusBusy={statusBusy}
                      onNewActivity={startNewActivity}
                      onSelectActivity={openActivityWorkspace}
                      onEditActivity={startEditActivity}
                      onChangeStatus={(act, status) => void changeStatus(act, status)}
                      onOpenRoster={(id) => openGlobalRoster(id)}
                    />
                  )
                ) : nav === 'roster' ? (
                  <RosterPanel
                    roster={roster}
                    loading={rosterLoading}
                    error={rosterError}
                    activities={activities}
                    selectedActivityId={rosterActivityId}
                    onSelectActivity={loadRoster}
                    onRosterUpdated={(updated) => {
                      setRoster(updated);
                      setReload((v) => v + 1);
                    }}
                    onNotify={setNotice}
                  />
                ) : (
                  <OrganizerProfileView
                    profile={profile}
                    email={auth.user.email}
                    avatarUrl={auth.user.avatar_url}
                    onSaved={(updated) => {
                      auth.updateUser((u) => ({
                        ...u,
                        display_name: updated.display_name,
                      }));
                      setProfile(updated);
                      setNotice({
                        isError: false,
                        message: 'Profil organizatora został zapisany.',
                      });
                    }}
                  />
                )}
              </div>
            </div>
          )}
        </Container>
      </main>
      <div className={modeNavFadeClass(auth.modeMotion, '/organizer')}>
        <Footer />
      </div>

      {editor ? (
        <ActivityEditor
          key={editor.id ?? 'new'}
          draft={editor}
          categories={categories}
          onSaved={(detail) => {
            setEditor(null);
            setNotice({
              isError: false,
              message: editor.id
                ? 'Zapisano zmiany w zajęciach.'
                : 'Utworzono nowe zajęcia.',
            });
            setNav('activities');
            onDetailUpdated(detail);
          }}
          onCancel={() => setEditor(null)}
        />
      ) : null}
    </div>
  );
}
