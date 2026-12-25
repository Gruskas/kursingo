'use client';

import { Suspense, useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';

import {
  AdminFeedbackBanner,
  type AdminNotice,
} from '@/components/admin/AdminFeedbackBanner';
import { AdminPagination } from '@/components/admin/AdminPagination';
import { ActivityStatusBadge } from '@/components/admin/AdminStatusBadge';
import { Badge } from '@/components/design-system/Badge';
import { composeButtonClasses } from '@/components/design-system/Button';
import { Card } from '@/components/design-system/Card';
import { IconStar } from '@/components/design-system/icons';
import { listAdminActivities, setAdminActivityFeatured } from '@/lib/admin';
import { errorMessage } from '@/lib/api';
import { formatPriceMinor } from '@/lib/format';
import { translateCategoryName } from '@/lib/i18n';
import type { AdminActivityRow, AdminPageResponse } from '@/lib/types';
import { useLocale } from '@/providers/LocaleProvider';

function ActivitiesListContent() {
  const { locale, tr } = useLocale();
  const router = useRouter();
  const searchParams = useSearchParams();

  const status = searchParams.get('status') ?? 'all';
  const featured = searchParams.get('featured') ?? 'all';
  const reported = searchParams.get('reported') ?? 'all';
  const q = searchParams.get('q') ?? '';
  const page = Number(searchParams.get('page') ?? '1') || 1;
  const pageSize = Number(searchParams.get('page_size') ?? '25') || 25;

  const [searchInput, setSearchInput] = useState(q);
  const [data, setData] = useState<AdminPageResponse<AdminActivityRow> | null>(null);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [notice, setNotice] = useState<AdminNotice | null>(null);

  const updateUrl = useCallback(
    (patch: Record<string, string | number | null>) => {
      const next = new URLSearchParams(searchParams.toString());
      for (const [k, v] of Object.entries(patch)) {
        if (v === null || String(v).trim() === '') next.delete(k);
        else next.set(k, String(v));
      }
      router.push(`/admin/zajecia?${next.toString()}`);
    },
    [router, searchParams],
  );

  useEffect(() => {
    setSearchInput(q);
  }, [q]);

  const load = useCallback(
    async (signal?: AbortSignal) => {
      setLoading(true);
      try {
        const res = await listAdminActivities(
          {
            status: status === 'all' ? undefined : status,
            featured: featured === 'all' ? undefined : featured,
            reported: reported === 'true' ? 'true' : undefined,
            q: q || undefined,
            page,
            page_size: pageSize,
          },
          signal,
        );
        if (!signal?.aborted) {
          setData(res);
          setNotice(null);
        }
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        setNotice({ isError: true, message: errorMessage(err) });
      } finally {
        if (!signal?.aborted) setLoading(false);
      }
    },
    [status, featured, reported, q, page, pageSize],
  );

  useEffect(() => {
    const controller = new AbortController();
    void load(controller.signal);
    return () => controller.abort();
  }, [load]);

  const toggleFeatured = async (act: AdminActivityRow) => {
    setBusyId(act.id);
    setNotice(null);
    try {
      await setAdminActivityFeatured(act.id, { value: !act.is_featured });
      setNotice({
        isError: false,
        message: act.is_featured
          ? tr('Usunięto wyróżnienie oferty.', 'Removed featured status.')
          : tr('Wyróżniono ofertę.', 'Marked activity as featured.'),
      });
      await load();
    } catch (err) {
      setNotice({ isError: true, message: errorMessage(err) });
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.08em] text-brand-600">
            {tr('Moderacja katalogu', 'Catalog moderation')}
          </p>
          <h1 className="mt-1 font-display text-2xl font-bold text-ink">
            {tr('Oferty zajęć', 'Activities')}
          </h1>
        </div>
        <button
          type="button"
          onClick={() => void load()}
          className={composeButtonClasses('secondary', 'sm', false)}
        >
          {tr('Odśwież', 'Refresh')}
        </button>
      </div>

      <Card padding="md">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            updateUrl({ q: searchInput.trim() || null, page: 1 });
          }}
          className="grid gap-3 sm:grid-cols-5"
        >
          <input
            type="search"
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            placeholder={tr('Tytuł, organizator lub miasto...', 'Title, organizer, or city...')}
            className="h-9 rounded-[var(--radius-control)] border border-line-strong bg-canvas px-3 text-xs text-ink sm:col-span-2"
          />
          <select
            value={status}
            onChange={(e) => updateUrl({ status: e.target.value, page: 1 })}
            className="h-9 rounded-[var(--radius-control)] border border-line-strong bg-canvas px-2.5 text-xs text-ink"
          >
            <option value="all">{tr('Wszystkie statusy', 'All statuses')}</option>
            <option value="published">{tr('Publiczne', 'Public')}</option>
            <option value="draft">{tr('Szkice', 'Drafts')}</option>
            <option value="archived">{tr('Archiwum', 'Archived')}</option>
          </select>
          <select
            value={featured}
            onChange={(e) => updateUrl({ featured: e.target.value, page: 1 })}
            className="h-9 rounded-[var(--radius-control)] border border-line-strong bg-canvas px-2.5 text-xs text-ink"
          >
            <option value="all">{tr('Wszystkie', 'All')}</option>
            <option value="true">{tr('Tylko wyróżnione', 'Featured only')}</option>
            <option value="false">{tr('Bez wyróżnienia', 'Not featured')}</option>
          </select>
          <select
            value={reported}
            onChange={(e) => updateUrl({ reported: e.target.value, page: 1 })}
            className="h-9 rounded-[var(--radius-control)] border border-line-strong bg-canvas px-2.5 text-xs text-ink"
          >
            <option value="all">{tr('Zgłoszenia: wszystkie', 'Reports: all')}</option>
            <option value="true">{tr('Tylko z otwartym zgłoszeniem', 'Open reports only')}</option>
          </select>
        </form>
      </Card>

      <AdminFeedbackBanner notice={notice} onDismiss={() => setNotice(null)} />

      <Card padding="none" className="overflow-hidden">
        {loading && !data ? (
          <div className="p-6 text-sm text-ink-secondary">{tr('Ładowanie...', 'Loading...')}</div>
        ) : !data || data.items.length === 0 ? (
          <div className="p-8 text-center text-sm text-ink-secondary">
            {tr('Brak ofert dla wybranych filtrów.', 'No activities found.')}
          </div>
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="min-w-full text-left text-xs">
                <thead className="bg-surface-subtle/80 text-[11px] uppercase tracking-wider text-ink-muted">
                  <tr>
                    <th className="px-4 py-3 font-semibold">{tr('Oferta', 'Activity')}</th>
                    <th className="px-4 py-3 font-semibold">{tr('Kategoria / Cena', 'Category / Price')}</th>
                    <th className="px-4 py-3 font-semibold">{tr('Zapisy / Opinie', 'Bookings / Reviews')}</th>
                    <th className="px-4 py-3 font-semibold">{tr('Status', 'Status')}</th>
                    <th className="px-4 py-3 font-semibold text-right">{tr('Akcje', 'Actions')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line bg-surface">
                  {data.items.map((act) => (
                    <tr key={act.id}>
                      <td className="px-4 py-3">
                        <Link
                          href={`/admin/zajecia/${act.id}`}
                          className="font-semibold text-ink hover:text-brand-600"
                        >
                          {act.title}
                        </Link>
                        <p className="text-[11px] text-ink-muted">
                          {act.organizer_name} · {act.city ?? act.delivery_mode}
                        </p>
                      </td>
                      <td className="px-4 py-3 text-ink-secondary">
                        <p>{translateCategoryName(null, act.category_name, locale)}</p>
                        <p className="text-[11px] text-ink-muted tabular-nums">
                          {formatPriceMinor(act.price_minor, act.currency, locale)}
                        </p>
                      </td>
                      <td className="px-4 py-3 tabular-nums text-ink-secondary">
                        <span>
                          {act.bookings_count} / {act.reviews_count}
                        </span>
                        {act.open_reports_count > 0 ? (
                          <div className="mt-1">
                            <Badge tone="warning">
                              {tr(`Zgłoszenia: ${act.open_reports_count}`, `Reports: ${act.open_reports_count}`)}
                            </Badge>
                          </div>
                        ) : null}
                      </td>
                      <td className="px-4 py-3">
                        <ActivityStatusBadge status={act.status} />
                      </td>
                      <td className="px-4 py-3 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            disabled={busyId === act.id}
                            onClick={() => void toggleFeatured(act)}
                            className={composeButtonClasses(
                              act.is_featured ? 'primary' : 'secondary',
                              'sm',
                              false,
                              'h-8 px-2.5 text-xs',
                            )}
                          >
                            <IconStar className="h-3.5 w-3.5" />
                            {act.is_featured ? tr('Wyróżnione', 'Featured') : tr('Wyróżnij', 'Feature')}
                          </button>
                          <Link
                            href={`/admin/zajecia/${act.id}`}
                            className={composeButtonClasses('secondary', 'sm', false, 'h-8 px-2.5 text-xs')}
                          >
                            {tr('Moderuj', 'Moderate')}
                          </Link>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <AdminPagination
              page={data.page}
              pageSize={data.page_size}
              total={data.total}
              onPageChange={(nextPage) => updateUrl({ page: nextPage })}
              onPageSizeChange={(nextSize) => updateUrl({ page_size: nextSize, page: 1 })}
            />
          </>
        )}
      </Card>
    </div>
  );
}

export default function AdminActivitiesPage() {
  return (
    <Suspense fallback={<div className="h-64 animate-pulse rounded-[var(--radius-card)] bg-surface" />}>
      <ActivitiesListContent />
    </Suspense>
  );
}
