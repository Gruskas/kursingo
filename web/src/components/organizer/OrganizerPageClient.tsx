'use client';

import { useEffect, useMemo, useState } from 'react';
import dynamic from 'next/dynamic';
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
  IconCheck,
  IconCheckCircle,
  IconChevronDown,
  IconChevronRight,
  IconCopy,
  IconCreditCard,
  IconExternalLink,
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
import {
  ActivitiesCatalogView,
  ActivityWorkspaceView,
} from '@/components/organizer/ActivityPanels';
import { OrganizationTeamPanel } from '@/components/organizer/OrganizationTeamPanel';
import { PassesAndPromosPanel } from '@/components/organizer/PassesAndPromosPanel';
import { OrganizerProfileView } from '@/components/organizer/ProfileSection';
import { RosterPanel } from '@/components/organizer/RosterPanel';
import { ScheduleCalendarPanel } from '@/components/organizer/ScheduleCalendarPanel';
import {
  RecentActivityCard,
  StudioKpiGrid,
  UpcomingSessionsCard,
} from '@/components/organizer/StudioOverview';
import {
  activityFormFromSummary,
  activityRequestFromSummary,
  newActivityForm,
  priceLabel,
  statusTone,
  type ActivityForm,
} from '@/components/organizer/shared';
import {
  ApiError,
  errorMessage,
  getActiveOrganizerWorkspaceId,
  getJson,
  putJson,
  setActiveOrganizerWorkspaceId,
} from '@/lib/api';
import {
  accountTypeLabel,
  activityStatusLabelPl,
  initialOf,
  memberRoleLabel,
} from '@/lib/format';

const ActivityEditor = dynamic(
  () =>
    import('@/components/organizer/ActivityEditor').then(
      (mod) => mod.ActivityEditor,
    ),
);
import type {
  ActivityStatusDto,
  CategorySummary,
  OrganizerActivityDetail,
  OrganizerActivityListResponse,
  OrganizerActivitySummary,
  OrganizerDashboardResponse,
  OrganizerMemberListResponse,
  OrganizerProfileDto,
  OrganizerRosterResponse,
  OrganizerWorkspaceListResponse,
  OrganizerWorkspaceSummary,
} from '@/lib/types';
import {
  modeNavFadeClass,
  modeStageClass,
  useAuth,
} from '@/providers/AuthProvider';
import { useLocale } from '@/providers/LocaleProvider';

type OrganizerNav =
  | 'overview'
  | 'schedule'
  | 'activities'
  | 'roster'
  | 'commerce'
  | 'team'
  | 'profile';

interface OrganizerStudioCache {
  userId: string;
  workspaceId: string | null;
  profile: OrganizerProfileDto;
  activities: OrganizerActivitySummary[];
  categories: CategorySummary[];
  team: OrganizerMemberListResponse | null;
  workspaces: OrganizerWorkspaceSummary[];
}

let organizerStudioCache: OrganizerStudioCache | null = null;

if (typeof window !== 'undefined') {
  window.addEventListener('kursingo:session-cleared', () => {
    organizerStudioCache = null;
  });
}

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
  const { tr } = useLocale();
  return (
    <Card padding="lg" className="mx-auto max-w-lg text-center">
      <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-brand-100 text-brand-600">
        <IconBriefcase className="h-6 w-6" />
      </div>
      <h1 className="mt-4 font-display text-2xl font-bold tracking-[-0.02em] text-ink">
        {tr('Panel organizatora', 'Organizer studio')}
      </h1>
      <p className="mt-2 text-sm leading-relaxed text-ink-secondary">
        {tr(
          'Zaloguj się, aby publikować zajęcia, zarządzać grupami, terminami i listami zapisów.',
          'Log in to publish activities, manage groups, sessions, and booking rosters.',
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

function ActivateOrganizerPanel() {
  const auth = useAuth();
  const { tr } = useLocale();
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
          {tr('Otwórz swoje studio organizatora', 'Open your organizer studio')}
        </h1>
        <p className="mt-2 max-w-lg text-sm leading-relaxed text-ink-secondary">
          {tr(
            'Aktywuj bezpłatny profil organizatora na istniejącym koncie i zacznij przyjmować zapisy na swoje kursy, lekcje i warsztaty.',
            'Activate a free organizer profile on your existing account and start accepting bookings for your courses, lessons, and workshops.',
          )}
        </p>

        <div className="mt-6 grid w-full gap-3 text-left sm:grid-cols-3">
          {[
            [
              tr('Pełna kontrola', 'Full control'),
              tr(
                'Twórz oferty, ustalaj limity miejsc i zarządzaj harmonogramem z jednego panelu.',
                'Create listings, set seat limits, and manage your schedule from one panel.',
              ),
            ],
            [
              tr('Grupy i czaty', 'Groups & chats'),
              tr(
                'Każda grupa zajęć automatycznie otrzymuje dedykowany czat z uczestnikami.',
                'Every activity group automatically gets a dedicated chat with participants.',
              ),
            ],
            [
              tr('Jedno konto', 'One account'),
              tr(
                'Przełączasz się między trybem klienta i organizatora w dowolnym momencie.',
                'Switch between customer and organizer modes at any time.',
              ),
            ],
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
            {auth.switchingMode
              ? tr('Aktywowanie...', 'Activating...')
              : tr('Aktywuj konto organizatora', 'Activate organizer account')}
          </button>
          <LinkButton href="/konto" variant="secondary" size="lg">
            {tr('Wróć do konta klienta', 'Back to customer account')}
          </LinkButton>
        </div>
      </div>
    </Card>
  );
}

export default function OrganizerPage() {
  const auth = useAuth();
  const { locale, tr } = useLocale();
  const router = useRouter();

  useEffect(() => {
    router.prefetch('/konto');
  }, [router]);

  const [activeWorkspaceId, setActiveWorkspaceId] = useState<string | null>(() =>
    getActiveOrganizerWorkspaceId(),
  );

  const cachedStudio =
    auth.user &&
    organizerStudioCache?.userId === auth.user.id &&
    organizerStudioCache?.workspaceId === activeWorkspaceId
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
  const [team, setTeam] = useState<OrganizerMemberListResponse | null>(
    () => cachedStudio?.team ?? null,
  );
  const [workspaces, setWorkspaces] = useState<OrganizerWorkspaceSummary[]>(
    () => cachedStudio?.workspaces ?? [],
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
  const [dashboard, setDashboard] = useState<OrganizerDashboardResponse | null>(null);
  const [dashboardLoading, setDashboardLoading] = useState(false);
  const [dashboardError, setDashboardError] = useState<string | null>(null);
  const [linkCopied, setLinkCopied] = useState(false);

  const allowed = auth.loaded && Boolean(auth.user) && auth.hasOrganizerAccess;

  useEffect(() => {
    if (!auth.loaded) return;
    if (!allowed || !auth.user) {
      organizerStudioCache = null;
      return;
    }
    if (!auth.isOrganizerMode) auth.setMode('organizer');

    let active = true;
    const userId = auth.user.id;
    setLoadError(null);

    if (
      organizerStudioCache?.userId === userId &&
      organizerStudioCache?.workspaceId === activeWorkspaceId
    ) {
      setProfile(organizerStudioCache.profile);
      setActivities(organizerStudioCache.activities);
      setCategories(organizerStudioCache.categories);
      setTeam(organizerStudioCache.team);
      setWorkspaces(organizerStudioCache.workspaces);
      setLoading(false);
    } else if (!profile) {
      setLoading(true);
    }

    Promise.all([
      getJson<OrganizerProfileDto>('/api/v1/organizer/profile'),
      getJson<OrganizerActivityListResponse>('/api/v1/organizer/activities'),
      getJson<CategorySummary[]>('/api/v1/categories'),
      getJson<OrganizerMemberListResponse>('/api/v1/organizer/team').catch(() => null),
      getJson<OrganizerWorkspaceListResponse>('/api/v1/organizer/workspaces').catch(() => ({
        items: [],
      })),
    ])
      .then(([loadedProfile, loadedActivities, loadedCategories, loadedTeam, loadedWorkspaces]) => {
        if (!active) return;
        const wsItems = loadedWorkspaces.items ?? [];
        if (
          activeWorkspaceId &&
          wsItems.length > 0 &&
          !wsItems.some((w) => w.organizer_id === activeWorkspaceId)
        ) {
          setActiveOrganizerWorkspaceId(null);
          setActiveWorkspaceId(null);
        }
        organizerStudioCache = {
          userId,
          workspaceId: activeWorkspaceId,
          profile: loadedProfile,
          activities: loadedActivities.items,
          categories: loadedCategories,
          team: loadedTeam,
          workspaces: wsItems,
        };
        setProfile(loadedProfile);
        setActivities(loadedActivities.items);
        setCategories(loadedCategories);
        setTeam(loadedTeam);
        setWorkspaces(wsItems);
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
  }, [allowed, reload, activeWorkspaceId]);

  useEffect(() => {
    if (!allowed) return;
    let active = true;
    setDashboardLoading(true);
    setDashboardError(null);

    getJson<OrganizerDashboardResponse>('/api/v1/organizer/dashboard')
      .then((loaded) => {
        if (active) setDashboard(loaded);
      })
      .catch((error: unknown) => {
        if (active) setDashboardError(errorMessage(error));
      })
      .finally(() => {
        if (active) setDashboardLoading(false);
      });

    return () => {
      active = false;
    };
  }, [allowed, reload, activeWorkspaceId]);

  const myRole = team?.my_role ?? profile?.member_role ?? 'owner';
  const canManageCatalog = myRole === 'owner' || myRole === 'manager';
  const teamMembers = team?.items ?? [];

  const switchWorkspace = (nextOrganizerId: string) => {
    setActiveOrganizerWorkspaceId(nextOrganizerId);
    setActiveWorkspaceId(nextOrganizerId);
    organizerStudioCache = null;
    setProfile(null);
    setSelected(null);
    setRoster(null);
    setRosterActivityId(null);
    setDashboard(null);
    setNav('overview');
    setNotice(null);
    setReload((v) => v + 1);
  };

  const copyActivitiesLink = async () => {
    if (!profile?.slug || typeof window === 'undefined') return;
    const url = `${window.location.origin}/organizator/${profile.slug}`;
    try {
      await navigator.clipboard.writeText(url);
      setLinkCopied(true);
      window.setTimeout(() => setLinkCopied(false), 2_000);
    } catch {
      setNotice({
        isError: true,
        message: tr('Nie udało się skopiować linku.', 'Could not copy the link.'),
      });
    }
  };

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
      setEditor(newActivityForm(categories, locale));
      setNav('activities');
      window.history.replaceState(null, '', '/organizer');
      return;
    }

    if (activityParam && activities.some((a) => a.id === activityParam)) {
      openActivityWorkspace(activityParam);
      window.history.replaceState(null, '', '/organizer');
      return;
    }

    if (
      tabParam === 'activities' ||
      tabParam === 'profile' ||
      tabParam === 'overview' ||
      tabParam === 'schedule' ||
      tabParam === 'commerce' ||
      tabParam === 'team'
    ) {
      setNav(tabParam);
      window.history.replaceState(null, '', '/organizer');
    } else if (tabParam === 'roster') {
      openGlobalRoster();
      window.history.replaceState(null, '', '/organizer');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [allowed, loading, initialIntentApplied, profile]);

  const startNewActivity = () => {
    setEditor(newActivityForm(categories, locale));
    setNotice(null);
  };

  const startEditActivity = (activity: OrganizerActivitySummary) => {
    setNotice(null);
    if (selected && selected.activity.id === activity.id) {
      setEditor(activityFormFromSummary(selected.activity, locale));
      return;
    }
    getJson<OrganizerActivityDetail>(`/api/v1/organizer/activities/${activity.id}`)
      .then((detail) => setEditor(activityFormFromSummary(detail.activity, locale)))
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
      const payload = activityRequestFromSummary(activity, target, locale);
      const updated = await putJson<typeof payload, OrganizerActivityDetail>(
        `/api/v1/organizer/activities/${activity.id}`,
        payload,
      );
      setNotice({
        isError: false,
        message: tr(
          `Zmieniono status zajęć „${updated.activity.title}” na ${activityStatusLabelPl(target, 'pl').toLowerCase()}.`,
          `Changed status of "${updated.activity.title}" to ${activityStatusLabelPl(target, 'en').toLowerCase()}.`,
        ),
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
      label: tr('Przegląd', 'Overview'),
      shortLabel: tr('Przegląd', 'Overview'),
      icon: <IconActivity className="h-4 w-4" />,
    },
    {
      id: 'schedule',
      label: tr('Kalendarz', 'Schedule'),
      shortLabel: tr('Kalendarz', 'Schedule'),
      icon: <IconCalendar className="h-4 w-4" />,
      badge: stats.sessions,
    },
    {
      id: 'activities',
      label: tr('Zajęcia', 'Activities'),
      shortLabel: tr('Zajęcia', 'Activities'),
      icon: <IconLayers className="h-4 w-4" />,
      badge: activities.length,
    },
    {
      id: 'roster',
      label: tr('Zapisy', 'Bookings'),
      shortLabel: tr('Zapisy', 'Bookings'),
      icon: <IconUsers className="h-4 w-4" />,
      badge: stats.bookings,
    },
    ...(canManageCatalog
      ? [
          {
            id: 'commerce' as const,
            label: tr('Karnety i rabaty', 'Passes & promos'),
            shortLabel: tr('Karnety', 'Passes'),
            icon: <IconCreditCard className="h-4 w-4" />,
          },
        ]
      : []),
    {
      id: 'team',
      label: tr('Organizacja i zespół', 'Org & team'),
      shortLabel: tr('Zespół', 'Team'),
      icon: <IconBriefcase className="h-4 w-4" />,
      badge: teamMembers.length > 1 ? teamMembers.length : undefined,
    },
    ...(canManageCatalog
      ? [
          {
            id: 'profile' as const,
            label: tr('Profil organizatora', 'Organizer profile'),
            shortLabel: tr('Profil', 'Profile'),
            icon: <IconUser className="h-4 w-4" />,
          },
        ]
      : []),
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
                  ? tr(
                      'Panel wymaga bazy PostgreSQL',
                      'This panel requires a PostgreSQL database',
                    )
                  : tr(
                      'Nie udało się wczytać panelu organizatora',
                      'Could not load the organizer studio',
                    )}
              </h1>
              <p className="mt-2 text-sm text-ink-secondary">{loadError.message}</p>
              <div className="mt-5 flex justify-center gap-2">
                <button
                  type="button"
                  onClick={() => setReload((v) => v + 1)}
                  className={composeButtonClasses('primary', 'sm', false)}
                >
                  {tr('Spróbuj ponownie', 'Try again')}
                </button>
                <LinkButton href="/konto" variant="secondary" size="sm">
                  {tr('Wróć do konta', 'Back to account')}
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
                      title={tr('Profil organizatora', 'Organizer profile')}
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
                          {initialOf(profile?.display_name ?? auth.user.display_name)}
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
                      <div className="mt-1 flex flex-wrap items-center gap-1">
                        {profile?.account_type === 'organization' ? (
                          <span className="inline-flex items-center rounded-full bg-brand-100 px-2 py-0.5 text-[10px] font-semibold text-brand-700">
                            {accountTypeLabel('organization', locale)}
                          </span>
                        ) : null}
                        {myRole !== 'owner' ? (
                          <span className="inline-flex items-center rounded-full bg-surface-subtle px-2 py-0.5 text-[10px] font-semibold text-ink-secondary">
                            {memberRoleLabel(myRole, locale)}
                          </span>
                        ) : null}
                      </div>
                    </div>
                  </div>

                  {/* Organization Workspace Switcher (when user belongs to 2+ organizations/profiles) */}
                  {workspaces.length > 1 ? (
                    <div className="mt-3">
                      <label
                        htmlFor="org-workspace-switcher"
                        className="block text-[10px] font-semibold uppercase tracking-wider text-ink-muted"
                      >
                        {tr('Aktywna przestrzeń', 'Active workspace')}
                      </label>
                      <div className="relative mt-1">
                        <select
                          id="org-workspace-switcher"
                          value={profile?.id ?? activeWorkspaceId ?? workspaces[0]?.organizer_id ?? ''}
                          onChange={(e) => switchWorkspace(e.target.value)}
                          className="h-9 w-full appearance-none rounded-lg border border-line-strong bg-canvas px-2.5 pr-8 text-xs font-semibold text-ink focus:border-brand-500 focus-ring cursor-pointer"
                        >
                          {workspaces.map((ws) => (
                            <option key={ws.organizer_id} value={ws.organizer_id}>
                              {ws.display_name} ({memberRoleLabel(ws.role, locale)})
                            </option>
                          ))}
                        </select>
                        <span className="pointer-events-none absolute right-2.5 top-1/2 -translate-y-1/2 text-ink-muted">
                          <IconChevronDown className="h-3.5 w-3.5" />
                        </span>
                      </div>
                    </div>
                  ) : null}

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
                    {canManageCatalog ? (
                      <button
                        type="button"
                        disabled={loading}
                        onClick={startNewActivity}
                        className={composeButtonClasses('primary', 'sm', true, 'mt-3')}
                      >
                        <IconPlus className="h-4 w-4" />
                        {tr('Nowe zajęcia', 'New activity')}
                      </button>
                    ) : null}

                    {/* Desktop Nav */}
                    <nav
                      aria-label={tr(
                        'Nawigacja panelu organizatora',
                        'Organizer studio navigation',
                      )}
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

                    <div className="mt-4 space-y-0.5 border-t border-line pt-3">
                      <Link
                        href="/wiadomosci"
                        className="flex items-center gap-2.5 rounded-[var(--radius-control)] px-3 py-2 text-xs font-medium text-ink-secondary transition-colors hover:bg-surface-subtle hover:text-ink"
                      >
                        <IconMessage className="h-4 w-4" />
                        {tr('Wiadomości i czaty grup', 'Messages & group chats')}
                      </Link>
                      {profile?.slug ? (
                        <>
                          <Link
                            href={`/organizator/${profile.slug}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="flex items-center gap-2.5 rounded-[var(--radius-control)] px-3 py-2 text-xs font-medium text-ink-secondary transition-colors hover:bg-surface-subtle hover:text-ink"
                          >
                            <IconUser className="h-4 w-4" />
                            <span className="truncate">
                              {tr('Profil publiczny', 'Public profile')}
                            </span>
                            <IconExternalLink className="ml-auto h-3 w-3 shrink-0" />
                          </Link>
                          <button
                            type="button"
                            onClick={() => void copyActivitiesLink()}
                            className={`flex w-full items-center gap-2.5 rounded-[var(--radius-control)] px-3 py-2 text-left text-xs font-medium transition-colors cursor-pointer focus-ring hover:bg-surface-subtle ${
                              linkCopied
                                ? 'text-success-600'
                                : 'text-ink-secondary hover:text-ink'
                            }`}
                          >
                            {linkCopied ? (
                              <IconCheck className="h-4 w-4" />
                            ) : (
                              <IconCopy className="h-4 w-4" />
                            )}
                            <span className="truncate">
                              {linkCopied
                                ? tr('Skopiowano link!', 'Link copied!')
                                : tr('Kopiuj link do zajęć', 'Copy activities link')}
                            </span>
                          </button>
                        </>
                      ) : null}
                    </div>
                  </div>
                </div>
              </aside>

              {/* Main Studio Content */}
              <div className={`min-w-0 space-y-5 ${modeStageClass(auth.modeMotion, '/organizer')}`}>
                {/* Mobile horizontal nav */}
                <div className="flex gap-1 overflow-x-auto rounded-[var(--radius-control)] border border-line bg-surface p-1 shadow-xs lg:hidden">
                  {navItems.map((item) => {
                    const active = nav === item.id;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => handleNavClick(item.id)}
                        className={`inline-flex shrink-0 items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-xs font-medium transition-colors cursor-pointer ${
                          active
                            ? 'bg-brand-500 text-white shadow-xs'
                            : 'text-ink-secondary hover:bg-surface-subtle hover:text-ink'
                        }`}
                      >
                        {item.icon}
                        <span>{item.shortLabel}</span>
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
                      aria-label={tr('Zamknij komunikat', 'Dismiss notification')}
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
                          {tr(`Witaj, ${profile.display_name}`, `Welcome, ${profile.display_name}`)}
                        </h1>
                        <p className="mt-1 text-sm text-ink-secondary">
                          {tr(
                            'Przegląd Twojej oferty, nadchodzących terminów i zapisów uczestników.',
                            'Overview of your listings, upcoming sessions, and participant bookings.',
                          )}
                        </p>
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <LinkButton href="/wiadomosci" variant="secondary" size="sm">
                          <IconMessage className="h-4 w-4" />
                          {tr('Wiadomości', 'Messages')}
                        </LinkButton>
                        {canManageCatalog ? (
                          <button
                            type="button"
                            onClick={startNewActivity}
                            className={composeButtonClasses('primary', 'sm', false)}
                          >
                            <IconPlus className="h-4 w-4" />
                            {tr('Nowe zajęcia', 'New activity')}
                          </button>
                        ) : null}
                      </div>
                    </div>

                    <StudioKpiGrid
                      dashboard={dashboard}
                      loading={dashboardLoading && !dashboard}
                      upcomingSessionsCount={stats.sessions}
                    />

                    {profileNeedsPolish ? (
                      <Card
                        padding="md"
                        className="border-brand-200/80 bg-gradient-to-r from-brand-50 via-surface to-surface"
                      >
                        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                          <div>
                            <p className="font-display text-sm font-bold text-ink">
                              {tr(
                                'Uzupełnij wizytówkę organizatora',
                                'Complete your organizer profile',
                              )}
                            </p>
                            <p className="mt-0.5 text-xs text-ink-secondary">
                              {tr(
                                'Dodaj opis działalności i miasto — profile z pełnym opisem budują większe zaufanie uczestników.',
                                'Add a bio and city — complete profiles build stronger trust with participants.',
                              )}
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={() => setNav('profile')}
                            className={composeButtonClasses('soft', 'sm', false, 'shrink-0')}
                          >
                            {tr('Uzupełnij profil', 'Complete profile')}
                          </button>
                        </div>
                      </Card>
                    ) : null}

                    <div className="grid gap-5 xl:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)]">
                      <UpcomingSessionsCard
                        sessions={dashboard?.upcoming_sessions ?? []}
                        loading={dashboardLoading && !dashboard}
                        error={dashboardError}
                        onOpenRoster={(id) => openGlobalRoster(id)}
                        onOpenActivities={() => setNav('activities')}
                      />
                      <RecentActivityCard
                        events={dashboard?.recent_events ?? []}
                        loading={dashboardLoading && !dashboard}
                        error={dashboardError}
                      />
                    </div>

                    <Card padding="md" className="space-y-4">
                      <div className="flex items-center justify-between gap-2">
                        <h2 className="font-display text-base font-bold text-ink">
                          {tr('Twoje zajęcia', 'Your activities')}
                        </h2>
                        {activities.length > 0 ? (
                          <button
                            type="button"
                            onClick={() => setNav('activities')}
                            className="text-xs font-semibold text-brand-600 hover:text-brand-700 cursor-pointer"
                          >
                            {tr(
                              `Zobacz wszystkie (${activities.length})`,
                              `View all (${activities.length})`,
                            )}
                          </button>
                        ) : null}
                      </div>

                      {activities.length === 0 ? (
                        <div className="rounded-xl border border-dashed border-line-strong bg-canvas/60 px-6 py-8 text-center">
                          <p className="text-sm font-medium text-ink">
                            {tr('Nie masz jeszcze żadnych zajęć', 'You have no activities yet')}
                          </p>
                          <p className="mt-1 text-xs text-ink-secondary">
                            {tr(
                              'Utwórz swoją pierwszą ofertę w mniej niż 2 minuty.',
                              'Create your first listing in under 2 minutes.',
                            )}
                          </p>
                          <button
                            type="button"
                            onClick={startNewActivity}
                            className={composeButtonClasses('primary', 'sm', false, 'mt-4')}
                          >
                            <IconPlus className="h-4 w-4" />
                            {tr('Dodaj pierwsze zajęcia', 'Add your first activity')}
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
                                      {initialOf(act.title)}
                                    </div>
                                  )}
                                </div>
                                <div className="min-w-0">
                                  <div className="flex items-center gap-2">
                                    <p className="truncate text-sm font-semibold text-ink">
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
                              </div>
                              <IconChevronRight className="h-4 w-4 shrink-0 text-ink-muted" />
                            </button>
                          ))}
                        </div>
                      )}
                    </Card>
                  </div>
                ) : nav === 'schedule' ? (
                  <ScheduleCalendarPanel
                    activities={activities}
                    teamMembers={teamMembers}
                    myRole={myRole}
                    onOpenRoster={(id) => openGlobalRoster(id)}
                    onOpenActivity={(id) => openActivityWorkspace(id)}
                    onNotify={setNotice}
                    onScheduleMutated={() => setReload((v) => v + 1)}
                  />
                ) : nav === 'commerce' ? (
                  <PassesAndPromosPanel
                    activities={activities}
                    myRole={myRole}
                    onNotify={setNotice}
                  />
                ) : nav === 'team' ? (
                  <OrganizationTeamPanel
                    profile={profile}
                    team={team}
                    loading={loading}
                    onTeamChanged={(updatedTeam) => {
                      setTeam(updatedTeam);
                      if (organizerStudioCache) {
                        organizerStudioCache = { ...organizerStudioCache, team: updatedTeam };
                      }
                    }}
                    onProfileChanged={(updatedProfile) => {
                      setProfile(updatedProfile);
                      organizerStudioCache = null;
                      setReload((v) => v + 1);
                    }}
                    onNotify={setNotice}
                  />
                ) : nav === 'activities' ? (
                  detailLoading ? (
                    <div className="space-y-4">
                      <div className="h-36 animate-pulse rounded-[var(--radius-card)] border border-line bg-surface" />
                      <div className="h-64 animate-pulse rounded-[var(--radius-card)] border border-line bg-surface" />
                    </div>
                  ) : selected ? (
                    <ActivityWorkspaceView
                      detail={selected}
                      teamMembers={teamMembers}
                      canManageCatalog={canManageCatalog}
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
                        setNotice({
                          isError: false,
                          message: tr('Zajęcia zostały usunięte.', 'Activity has been deleted.'),
                        });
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
                      canManageCatalog={canManageCatalog}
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
                    publishedCount={stats.published}
                    activitiesCount={activities.length}
                    onAvatarChanged={(updatedUser) => auth.updateUser(() => updatedUser)}
                    onNotify={setNotice}
                    onSaved={(updated) => {
                      const activeWs = workspaces.find((w) => w.organizer_id === updated.id);
                      if (
                        (!activeWs || activeWs.is_owner) &&
                        updated.account_type !== 'organization'
                      ) {
                        auth.updateUser((u) => ({
                          ...u,
                          display_name: updated.display_name,
                        }));
                      }
                      setProfile(updated);
                      organizerStudioCache = null;
                      setReload((v) => v + 1);
                      setNotice({
                        isError: false,
                        message: tr(
                          'Profil organizatora został zapisany.',
                          'Organizer profile saved.',
                        ),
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
                ? tr('Zapisano zmiany w zajęciach.', 'Activity changes saved.')
                : tr('Utworzono nowe zajęcia.', 'New activity created.'),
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
