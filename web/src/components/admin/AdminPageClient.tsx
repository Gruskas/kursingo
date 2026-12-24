'use client';

import { useCallback, useEffect, useState, type FormEvent } from 'react';
import Link from 'next/link';

import { Footer } from '@/components/Footer';
import { Navbar } from '@/components/Navbar';
import { Badge } from '@/components/design-system/Badge';
import { LinkButton, composeButtonClasses } from '@/components/design-system/Button';
import { Card } from '@/components/design-system/Card';
import { Container } from '@/components/design-system/Layout';
import {
  IconCheckCircle,
  IconPlus,
  IconShieldCheck,
  IconStar,
  IconX,
} from '@/components/design-system/icons';
import { errorMessage, getJson, postJson, putJson } from '@/lib/api';
import { activityStatusLabelPl, formatDateLocalPl } from '@/lib/format';
import { translateCategoryName } from '@/lib/i18n';
import type {
  ActivityStatusDto,
  AdminActivityRow,
  AdminCategoryRow,
  AdminCategoryUpsertRequest,
  AdminOrganizerRow,
  AdminOverviewResponse,
  AdminUserRow,
  ModerationReportDto,
} from '@/lib/types';
import { useAuth } from '@/providers/AuthProvider';
import { useLocale } from '@/providers/LocaleProvider';

type AdminTab =
  | 'overview'
  | 'organizers'
  | 'activities'
  | 'users'
  | 'categories'
  | 'reports';

export default function AdminPageClient() {
  const auth = useAuth();
  const { locale, tr } = useLocale();
  const isAdmin = Boolean(auth.user?.roles.includes('admin'));

  const [tab, setTab] = useState<AdminTab>('overview');
  const [overview, setOverview] = useState<AdminOverviewResponse | null>(null);
  const [organizers, setOrganizers] = useState<AdminOrganizerRow[]>([]);
  const [activities, setActivities] = useState<AdminActivityRow[]>([]);
  const [users, setUsers] = useState<AdminUserRow[]>([]);
  const [categories, setCategories] = useState<AdminCategoryRow[]>([]);
  const [reports, setReports] = useState<ModerationReportDto[]>([]);

  const [loading, setLoading] = useState(true);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ isError: boolean; message: string } | null>(
    null,
  );

  // Category create form
  const [catSlug, setCatSlug] = useState('');
  const [catName, setCatName] = useState('');
  const [catIcon, setCatIcon] = useState('grid');
  const [catDesc, setCatDesc] = useState('');
  const [catOrder, setCatOrder] = useState('10');

  const loadAll = useCallback(async (signal?: AbortSignal) => {
    setLoading(true);
    try {
      const [ov, orgs, acts, usrs, cats, reps] = await Promise.all([
        getJson<AdminOverviewResponse>('/api/v1/admin/overview', { signal }),
        getJson<AdminOrganizerRow[]>('/api/v1/admin/organizers', { signal }),
        getJson<AdminActivityRow[]>('/api/v1/admin/activities', { signal }),
        getJson<AdminUserRow[]>('/api/v1/admin/users', { signal }),
        getJson<AdminCategoryRow[]>('/api/v1/admin/categories', { signal }),
        getJson<ModerationReportDto[]>('/api/v1/admin/reports', { signal }),
      ]);
      if (signal?.aborted) return;
      setOverview(ov);
      setOrganizers(orgs);
      setActivities(acts);
      setUsers(usrs);
      setCategories(cats);
      setReports(reps);
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') return;
      setNotice({ isError: true, message: errorMessage(err) });
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }, []);

  const refreshActiveTab = useCallback(async () => {
    const ovPromise = getJson<AdminOverviewResponse>('/api/v1/admin/overview').then(
      setOverview,
    );
    const tabPromise =
      tab === 'organizers'
        ? getJson<AdminOrganizerRow[]>('/api/v1/admin/organizers').then(setOrganizers)
        : tab === 'activities'
          ? getJson<AdminActivityRow[]>('/api/v1/admin/activities').then(setActivities)
          : tab === 'users'
            ? getJson<AdminUserRow[]>('/api/v1/admin/users').then(setUsers)
            : tab === 'categories'
              ? getJson<AdminCategoryRow[]>('/api/v1/admin/categories').then(
                  setCategories,
                )
              : tab === 'reports'
                ? getJson<ModerationReportDto[]>('/api/v1/admin/reports').then(
                    setReports,
                  )
                : Promise.resolve();
    await Promise.all([ovPromise, tabPromise]);
  }, [tab]);

  useEffect(() => {
    if (!auth.loaded || !isAdmin) return;
    const controller = new AbortController();
    void loadAll(controller.signal);
    return () => controller.abort();
  }, [auth.loaded, isAdmin, loadAll]);

  const runAction = async (key: string, fn: () => Promise<void>, successMsg: string) => {
    setBusyKey(key);
    setNotice(null);
    try {
      await fn();
      setNotice({ isError: false, message: successMsg });
      await refreshActiveTab();
    } catch (err) {
      setNotice({ isError: true, message: errorMessage(err) });
    } finally {
      setBusyKey(null);
    }
  };

  const onCreateCategory = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    await runAction(
      'create-cat',
      async () => {
        const payload: AdminCategoryUpsertRequest = {
          slug: catSlug.trim().toLowerCase(),
          name: catName.trim(),
          icon_key: catIcon.trim() || 'grid',
          description: catDesc.trim() || null,
          sort_order: Number(catOrder) || 0,
          is_active: true,
        };
        await postJson<AdminCategoryUpsertRequest, AdminCategoryRow[]>(
          '/api/v1/admin/categories',
          payload,
        );
        setCatSlug('');
        setCatName('');
        setCatDesc('');
      },
      tr('Dodano nową kategorię.', 'New category added.'),
    );
  };

  const tabs: Array<{ id: AdminTab; label: string; count?: number }> = [
    { id: 'overview', label: tr('Przegląd', 'Overview') },
    { id: 'organizers', label: tr('Organizatorzy', 'Organizers'), count: organizers.length },
    { id: 'activities', label: tr('Zajęcia', 'Activities'), count: activities.length },
    { id: 'users', label: tr('Użytkownicy', 'Users'), count: users.length },
    { id: 'categories', label: tr('Kategorie', 'Categories'), count: categories.length },
    {
      id: 'reports',
      label: tr('Zgłoszenia', 'Reports'),
      count: reports.filter((r) => r.status === 'open').length,
    },
  ];

  return (
    <div className="min-h-screen flex flex-col bg-canvas">
      <Navbar />
      <main className="flex-1 py-8 sm:py-10">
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
                  'Ten panel jest dostępny wyłącznie dla kont z uprawnieniami administratora.',
                  'This panel is available only to accounts with administrator privileges.',
                )}
              </p>
              <div className="mt-5 flex justify-center">
                <LinkButton href="/" variant="primary" size="md">
                  {tr('Wróć na stronę główną', 'Back to home')}
                </LinkButton>
              </div>
            </Card>
          ) : (
            <div className="space-y-6">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
                <div>
                  <p className="text-xs font-semibold uppercase tracking-[0.08em] text-brand-600">
                    {tr('Moderacja i zarządzanie', 'Moderation & management')}
                  </p>
                  <h1 className="mt-1 font-display text-2xl font-bold tracking-[-0.025em] text-ink sm:text-3xl">
                    {tr('Panel administratora', 'Admin panel')}
                  </h1>
                </div>
                <button
                  type="button"
                  onClick={() => void loadAll()}
                  className={composeButtonClasses('secondary', 'sm', false)}
                >
                  {tr('Odśwież dane', 'Refresh data')}
                </button>
              </div>

              <div className="flex flex-wrap gap-1.5 rounded-[var(--radius-control)] border border-line bg-surface p-1.5 shadow-xs">
                {tabs.map((item) => {
                  const active = tab === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => setTab(item.id)}
                      className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold transition-colors cursor-pointer ${
                        active
                          ? 'bg-brand-500 text-white shadow-xs'
                          : 'text-ink-secondary hover:bg-surface-subtle hover:text-ink'
                      }`}
                    >
                      <span>{item.label}</span>
                      {typeof item.count === 'number' && item.count > 0 ? (
                        <span
                          className={`rounded-full px-1.5 py-0.5 text-[10px] tabular-nums ${
                            active
                              ? 'bg-white/20 text-white'
                              : 'bg-surface-subtle text-ink-secondary'
                          }`}
                        >
                          {item.count}
                        </span>
                      ) : null}
                    </button>
                  );
                })}
              </div>

              {notice ? (
                <div
                  role={notice.isError ? 'alert' : 'status'}
                  className={`flex items-center justify-between gap-3 rounded-[var(--radius-card)] border px-4 py-3 text-sm font-medium ${
                    notice.isError
                      ? 'border-danger-600/20 bg-danger-50 text-danger-600'
                      : 'border-success-600/20 bg-success-50 text-success-600'
                  }`}
                >
                  <span className="inline-flex items-center gap-2">
                    {!notice.isError ? <IconCheckCircle className="h-4 w-4" /> : null}
                    {notice.message}
                  </span>
                  <button
                    type="button"
                    onClick={() => setNotice(null)}
                    aria-label={tr('Zamknij powiadomienie', 'Dismiss notice')}
                    className="cursor-pointer"
                  >
                    <IconX className="h-4 w-4" />
                  </button>
                </div>
              ) : null}

              {loading && !overview ? (
                <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                  {[1, 2, 3, 4].map((k) => (
                    <div
                      key={k}
                      className="h-28 animate-pulse rounded-[var(--radius-card)] bg-surface"
                    />
                  ))}
                </div>
              ) : tab === 'overview' && overview ? (
                <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                  {[
                    [
                      tr('Użytkownicy', 'Users'),
                      overview.users_count,
                      tr(
                        `Aktywnych: ${overview.active_users_count}`,
                        `Active: ${overview.active_users_count}`,
                      ),
                    ],
                    [
                      tr('Organizatorzy', 'Organizers'),
                      overview.organizers_count,
                      tr(
                        `Zweryfikowanych: ${overview.verified_organizers_count}`,
                        `Verified: ${overview.verified_organizers_count}`,
                      ),
                    ],
                    [
                      tr('Zajęcia publiczne', 'Public activities'),
                      overview.published_activities_count,
                      tr(
                        `Szkice: ${overview.draft_activities_count}`,
                        `Drafts: ${overview.draft_activities_count}`,
                      ),
                    ],
                    [
                      tr('Rezerwacje', 'Bookings'),
                      overview.bookings_count,
                      tr(
                        `Opinie: ${overview.reviews_count}`,
                        `Reviews: ${overview.reviews_count}`,
                      ),
                    ],
                    [
                      tr('Otwarte zgłoszenia', 'Open reports'),
                      overview.open_reports_count,
                      tr('Wymagają decyzji moderatora', 'Require moderator review'),
                    ],
                  ].map(([label, val, sub]) => (
                    <Card key={String(label)} padding="md">
                      <p className="text-xs font-medium text-ink-muted">{label}</p>
                      <p className="mt-2 font-display text-3xl font-bold tabular-nums text-ink">
                        {val}
                      </p>
                      <p className="mt-1 text-xs text-ink-secondary">{sub}</p>
                    </Card>
                  ))}
                </div>
              ) : tab === 'organizers' ? (
                <Card padding="none" className="overflow-x-auto">
                  <table className="min-w-full text-left text-xs">
                    <thead className="bg-surface-subtle/80 text-[11px] uppercase tracking-wider text-ink-muted">
                      <tr>
                        <th className="px-4 py-3 font-semibold">
                          {tr('Organizator', 'Organizer')}
                        </th>
                        <th className="px-4 py-3 font-semibold">
                          {tr('Miasto', 'City')}
                        </th>
                        <th className="px-4 py-3 font-semibold">
                          {tr('Oferty', 'Listings')}
                        </th>
                        <th className="px-4 py-3 font-semibold">
                          {tr('Weryfikacja', 'Verification')}
                        </th>
                        <th className="px-4 py-3 font-semibold text-right">
                          {tr('Akcja', 'Action')}
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-line bg-surface">
                      {organizers.map((org) => (
                        <tr key={org.id}>
                          <td className="px-4 py-3">
                            <Link
                              href={`/organizator/${org.slug}`}
                              className="font-semibold text-ink hover:text-brand-600"
                            >
                              {org.display_name}
                            </Link>
                            <p className="text-[11px] text-ink-muted">{org.email}</p>
                          </td>
                          <td className="px-4 py-3 text-ink-secondary">
                            {org.city ?? '—'}
                          </td>
                          <td className="px-4 py-3 tabular-nums text-ink">
                            {org.activities_count}
                          </td>
                          <td className="px-4 py-3">
                            <Badge tone={org.verified ? 'success' : 'neutral'}>
                              {org.verified
                                ? tr('Zweryfikowany', 'Verified')
                                : tr('Oczekuje', 'Pending')}
                            </Badge>
                          </td>
                          <td className="px-4 py-3 text-right">
                            <button
                              type="button"
                              disabled={busyKey === `org-${org.id}`}
                              onClick={() =>
                                void runAction(
                                  `org-${org.id}`,
                                  () =>
                                    putJson(`/api/v1/admin/organizers/${org.id}/verify`, {
                                      value: !org.verified,
                                    }),
                                  org.verified
                                    ? tr(
                                        'Cofnięto weryfikację organizatora.',
                                        'Organizer verification revoked.',
                                      )
                                    : tr(
                                        'Zweryfikowano organizatora.',
                                        'Organizer verified.',
                                      ),
                                )
                              }
                              className={composeButtonClasses(
                                org.verified ? 'secondary' : 'primary',
                                'sm',
                                false,
                                'h-8 px-3 text-xs',
                              )}
                            >
                              {org.verified
                                ? tr('Cofnij', 'Revoke')
                                : tr('Zweryfikuj', 'Verify')}
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </Card>
              ) : tab === 'activities' ? (
                <Card padding="none" className="overflow-x-auto">
                  <table className="min-w-full text-left text-xs">
                    <thead className="bg-surface-subtle/80 text-[11px] uppercase tracking-wider text-ink-muted">
                      <tr>
                        <th className="px-4 py-3 font-semibold">
                          {tr('Zajęcia', 'Activity')}
                        </th>
                        <th className="px-4 py-3 font-semibold">
                          {tr('Kategoria', 'Category')}
                        </th>
                        <th className="px-4 py-3 font-semibold">
                          {tr('Zapisy / Opinie', 'Bookings / Reviews')}
                        </th>
                        <th className="px-4 py-3 font-semibold">
                          {tr('Status', 'Status')}
                        </th>
                        <th className="px-4 py-3 font-semibold text-right">
                          {tr('Wyróżnienie', 'Featured')}
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-line bg-surface">
                      {activities.map((act) => (
                        <tr key={act.id}>
                          <td className="px-4 py-3">
                            <Link
                              href={`/zajecia/${act.slug}`}
                              className="font-semibold text-ink hover:text-brand-600"
                            >
                              {act.title}
                            </Link>
                            <p className="text-[11px] text-ink-muted">
                              {act.organizer_name}
                            </p>
                          </td>
                          <td className="px-4 py-3 text-ink-secondary">
                            {translateCategoryName(null, act.category_name, locale)}
                          </td>
                          <td className="px-4 py-3 tabular-nums text-ink-secondary">
                            {act.bookings_count} / {act.reviews_count}
                          </td>
                          <td className="px-4 py-3">
                            <select
                              value={act.status}
                              disabled={busyKey === `act-st-${act.id}`}
                              onChange={(event) => {
                                const nextStatus = event.target.value as ActivityStatusDto;
                                void runAction(
                                  `act-st-${act.id}`,
                                  () =>
                                    putJson(`/api/v1/admin/activities/${act.id}/status`, {
                                      status: nextStatus,
                                    }),
                                  `${tr('Zmieniono status na', 'Status changed to')} ${activityStatusLabelPl(nextStatus, locale)}.`,
                                );
                              }}
                              className="h-8 rounded-lg border border-line-strong bg-canvas px-2 text-xs text-ink"
                            >
                              <option value="published">{tr('Publiczne', 'Public')}</option>
                              <option value="draft">{tr('Szkic', 'Draft')}</option>
                              <option value="archived">{tr('Archiwum', 'Archived')}</option>
                            </select>
                          </td>
                          <td className="px-4 py-3 text-right">
                            <button
                              type="button"
                              disabled={busyKey === `act-f-${act.id}`}
                              onClick={() =>
                                void runAction(
                                  `act-f-${act.id}`,
                                  () =>
                                    putJson(`/api/v1/admin/activities/${act.id}/featured`, {
                                      value: !act.is_featured,
                                    }),
                                  act.is_featured
                                    ? tr('Usunięto wyróżnienie.', 'Removed featured status.')
                                    : tr('Wyróżniono ofertę.', 'Activity marked as featured.'),
                                )
                              }
                              className={composeButtonClasses(
                                act.is_featured ? 'primary' : 'secondary',
                                'sm',
                                false,
                                'h-8 px-2.5 text-xs',
                              )}
                            >
                              <IconStar className="h-3.5 w-3.5" />
                              {act.is_featured
                                ? tr('Wyróżnione', 'Featured')
                                : tr('Wyróżnij', 'Feature')}
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </Card>
              ) : tab === 'users' ? (
                <Card padding="none" className="overflow-x-auto">
                  <table className="min-w-full text-left text-xs">
                    <thead className="bg-surface-subtle/80 text-[11px] uppercase tracking-wider text-ink-muted">
                      <tr>
                        <th className="px-4 py-3 font-semibold">
                          {tr('Użytkownik', 'User')}
                        </th>
                        <th className="px-4 py-3 font-semibold">
                          {tr('Role', 'Roles')}
                        </th>
                        <th className="px-4 py-3 font-semibold">
                          {tr('Dołączył', 'Joined')}
                        </th>
                        <th className="px-4 py-3 font-semibold">
                          {tr('Status', 'Status')}
                        </th>
                        <th className="px-4 py-3 font-semibold text-right">
                          {tr('Akcja', 'Action')}
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-line bg-surface">
                      {users.map((u) => (
                        <tr key={u.id}>
                          <td className="px-4 py-3">
                            <p className="font-semibold text-ink">{u.display_name}</p>
                            <p className="text-[11px] text-ink-muted">{u.email}</p>
                          </td>
                          <td className="px-4 py-3">
                            <div className="flex flex-wrap gap-1">
                              {u.roles.map((r) => (
                                <Badge key={r} tone="outline">
                                  {r}
                                </Badge>
                              ))}
                            </div>
                          </td>
                          <td className="px-4 py-3 text-ink-secondary tabular-nums">
                            {formatDateLocalPl(u.created_at, locale)}
                          </td>
                          <td className="px-4 py-3">
                            <Badge tone={u.is_active ? 'success' : 'neutral'}>
                              {u.is_active
                                ? tr('Aktywny', 'Active')
                                : tr('Zablokowany', 'Suspended')}
                            </Badge>
                          </td>
                          <td className="px-4 py-3 text-right">
                            {u.id !== auth.user?.id ? (
                              <button
                                type="button"
                                disabled={busyKey === `usr-${u.id}`}
                                onClick={() =>
                                  void runAction(
                                    `usr-${u.id}`,
                                    () =>
                                      putJson(`/api/v1/admin/users/${u.id}/active`, {
                                        value: !u.is_active,
                                      }),
                                    u.is_active
                                      ? tr(
                                          'Konto zostało zablokowane i wylogowane.',
                                          'Account suspended and signed out.',
                                        )
                                      : tr(
                                          'Konto zostało odblokowane.',
                                          'Account reactivated.',
                                        ),
                                  )
                                }
                                className={composeButtonClasses(
                                  'secondary',
                                  'sm',
                                  false,
                                  'h-8 px-3 text-xs',
                                )}
                              >
                                {u.is_active
                                  ? tr('Zablokuj', 'Suspend')
                                  : tr('Odblokuj', 'Unblock')}
                              </button>
                            ) : (
                              <span className="text-[11px] text-ink-muted">
                                {tr('Twoje konto', 'Your account')}
                              </span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </Card>
              ) : tab === 'categories' ? (
                <div className="space-y-5">
                  <Card padding="md">
                    <h2 className="font-display text-base font-semibold text-ink">
                      {tr('Dodaj kategorię', 'Add category')}
                    </h2>
                    <form
                      onSubmit={onCreateCategory}
                      className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-5"
                    >
                      <input
                        type="text"
                        required
                        placeholder={tr('Slug (np. photography)', 'Slug (e.g. photography)')}
                        value={catSlug}
                        onChange={(e) => setCatSlug(e.target.value)}
                        className="h-10 rounded-[var(--radius-control)] border border-line-strong bg-canvas px-3 text-xs text-ink"
                      />
                      <input
                        type="text"
                        required
                        placeholder={tr('Nazwa (np. Fotografia)', 'Name (e.g. Photography)')}
                        value={catName}
                        onChange={(e) => setCatName(e.target.value)}
                        className="h-10 rounded-[var(--radius-control)] border border-line-strong bg-canvas px-3 text-xs text-ink"
                      />
                      <input
                        type="text"
                        placeholder={tr('Ikona (np. palette, code)', 'Icon (e.g. palette, code)')}
                        value={catIcon}
                        onChange={(e) => setCatIcon(e.target.value)}
                        className="h-10 rounded-[var(--radius-control)] border border-line-strong bg-canvas px-3 text-xs text-ink"
                      />
                      <input
                        type="text"
                        placeholder={tr('Krótki opis', 'Short description')}
                        value={catDesc}
                        onChange={(e) => setCatDesc(e.target.value)}
                        className="h-10 rounded-[var(--radius-control)] border border-line-strong bg-canvas px-3 text-xs text-ink"
                      />
                      <div className="flex gap-2">
                        <input
                          type="number"
                          value={catOrder}
                          onChange={(e) => setCatOrder(e.target.value)}
                          className="h-10 w-16 rounded-[var(--radius-control)] border border-line-strong bg-canvas px-2 text-xs text-ink"
                          title={tr('Kolejność', 'Sort order')}
                        />
                        <button
                          type="submit"
                          disabled={busyKey === 'create-cat'}
                          className={composeButtonClasses('primary', 'sm', true)}
                        >
                          <IconPlus className="h-4 w-4" />
                          {tr('Dodaj', 'Add')}
                        </button>
                      </div>
                    </form>
                  </Card>

                  <Card padding="none" className="overflow-x-auto">
                    <table className="min-w-full text-left text-xs">
                      <thead className="bg-surface-subtle/80 text-[11px] uppercase tracking-wider text-ink-muted">
                        <tr>
                          <th className="px-4 py-3 font-semibold">
                            {tr('Nazwa / Slug', 'Name / Slug')}
                          </th>
                          <th className="px-4 py-3 font-semibold">
                            {tr('Ikona', 'Icon')}
                          </th>
                          <th className="px-4 py-3 font-semibold">
                            {tr('Zajęcia', 'Activities')}
                          </th>
                          <th className="px-4 py-3 font-semibold">
                            {tr('Status', 'Status')}
                          </th>
                          <th className="px-4 py-3 font-semibold text-right">
                            {tr('Akcja', 'Action')}
                          </th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-line bg-surface">
                        {categories.map((cat) => (
                          <tr key={cat.id}>
                            <td className="px-4 py-3">
                              <p className="font-semibold text-ink">
                                {translateCategoryName(cat.slug, cat.name, locale)}
                              </p>
                              <p className="text-[11px] text-ink-muted">{cat.slug}</p>
                            </td>
                            <td className="px-4 py-3 text-ink-secondary">{cat.icon_key}</td>
                            <td className="px-4 py-3 tabular-nums text-ink">
                              {cat.activity_count}
                            </td>
                            <td className="px-4 py-3">
                              <Badge tone={cat.is_active ? 'success' : 'neutral'}>
                                {cat.is_active
                                  ? tr('Aktywna', 'Active')
                                  : tr('Ukryta', 'Hidden')}
                              </Badge>
                            </td>
                            <td className="px-4 py-3 text-right">
                              <button
                                type="button"
                                disabled={busyKey === `cat-${cat.id}`}
                                onClick={() =>
                                  void runAction(
                                    `cat-${cat.id}`,
                                    () =>
                                      putJson(`/api/v1/admin/categories/${cat.id}`, {
                                        slug: cat.slug,
                                        icon_key: cat.icon_key,
                                        sort_order: cat.sort_order,
                                        is_active: !cat.is_active,
                                        name: cat.name,
                                        description: cat.description,
                                      }),
                                    cat.is_active
                                      ? tr('Ukryto kategorię.', 'Category hidden.')
                                      : tr('Aktywowano kategorię.', 'Category activated.'),
                                  )
                                }
                                className={composeButtonClasses(
                                  'secondary',
                                  'sm',
                                  false,
                                  'h-8 px-3 text-xs',
                                )}
                              >
                                {cat.is_active
                                  ? tr('Ukryj', 'Hide')
                                  : tr('Aktywuj', 'Activate')}
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </Card>
                </div>
              ) : (
                <div className="space-y-3">
                  {reports.length === 0 ? (
                    <Card padding="lg" className="text-center">
                      <p className="text-sm text-ink-secondary">
                        {tr('Brak zgłoszeń do moderacji.', 'No moderation reports.')}
                      </p>
                    </Card>
                  ) : (
                    reports.map((report) => (
                      <Card key={report.id} padding="md">
                        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                          <div className="space-y-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <Badge
                                tone={
                                  report.status === 'open'
                                    ? 'warning'
                                    : report.status === 'resolved'
                                      ? 'success'
                                      : 'neutral'
                                }
                              >
                                {report.status === 'open'
                                  ? tr('Otwarte', 'Open')
                                  : report.status === 'resolved'
                                    ? tr('Rozwiązane', 'Resolved')
                                    : tr('Odrzucone', 'Dismissed')}
                              </Badge>
                              <Badge tone="outline">{report.target_type}</Badge>
                              <span className="text-xs text-ink-muted">
                                {formatDateLocalPl(report.created_at, locale)} ·{' '}
                                {tr('zgłosił(a):', 'reported by:')} {report.reporter_name} (
                                {report.reporter_email})
                              </span>
                            </div>
                            {report.target_preview ? (
                              <p className="text-xs text-ink-secondary">
                                {tr('Podgląd:', 'Preview:')}{' '}
                                <strong className="text-ink">{report.target_preview}</strong>
                              </p>
                            ) : null}
                            <p className="text-sm text-ink">{report.reason}</p>
                          </div>

                          {report.status === 'open' ? (
                            <div className="flex shrink-0 items-center gap-2">
                              <button
                                type="button"
                                disabled={busyKey === `rep-${report.id}`}
                                onClick={() =>
                                  void runAction(
                                    `rep-${report.id}`,
                                    () =>
                                      putJson(`/api/v1/admin/reports/${report.id}`, {
                                        status: 'resolved',
                                        resolution_note: tr(
                                          'Zweryfikowano przez administratora',
                                          'Verified by administrator',
                                        ),
                                      }),
                                    tr(
                                      'Oznaczono zgłoszenie jako rozwiązane.',
                                      'Report marked as resolved.',
                                    ),
                                  )
                                }
                                className={composeButtonClasses('primary', 'sm', false)}
                              >
                                {tr('Rozwiąż', 'Resolve')}
                              </button>
                              <button
                                type="button"
                                disabled={busyKey === `rep-${report.id}`}
                                onClick={() =>
                                  void runAction(
                                    `rep-${report.id}`,
                                    () =>
                                      putJson(`/api/v1/admin/reports/${report.id}`, {
                                        status: 'dismissed',
                                        resolution_note: tr(
                                          'Odrzucono przez administratora',
                                          'Dismissed by administrator',
                                        ),
                                      }),
                                    tr('Odrzucono zgłoszenie.', 'Report dismissed.'),
                                  )
                                }
                                className={composeButtonClasses('secondary', 'sm', false)}
                              >
                                {tr('Odrzuć', 'Dismiss')}
                              </button>
                            </div>
                          ) : null}
                        </div>
                      </Card>
                    ))
                  )}
                </div>
              )}
            </div>
          )}
        </Container>
      </main>
      <Footer />
    </div>
  );
}
