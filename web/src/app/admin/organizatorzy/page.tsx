'use client';

import { Suspense, useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';

import {
  AdminFeedbackBanner,
  type AdminNotice,
} from '@/components/admin/AdminFeedbackBanner';
import { AdminPagination } from '@/components/admin/AdminPagination';
import { VerificationStatusBadge } from '@/components/admin/AdminStatusBadge';
import { composeButtonClasses } from '@/components/design-system/Button';
import { Card } from '@/components/design-system/Card';
import { listAdminOrganizers } from '@/lib/admin';
import { errorMessage } from '@/lib/api';
import { formatDateLocalPl } from '@/lib/format';
import type { AdminOrganizerRow, AdminPageResponse } from '@/lib/types';
import { useLocale } from '@/providers/LocaleProvider';

function OrganizersListContent() {
  const { locale, tr } = useLocale();
  const router = useRouter();
  const searchParams = useSearchParams();

  const status = searchParams.get('verification_status') ?? 'all';
  const q = searchParams.get('q') ?? '';
  const page = Number(searchParams.get('page') ?? '1') || 1;
  const pageSize = Number(searchParams.get('page_size') ?? '25') || 25;

  const [searchInput, setSearchInput] = useState(q);
  const [data, setData] = useState<AdminPageResponse<AdminOrganizerRow> | null>(null);
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState<AdminNotice | null>(null);

  const updateUrl = useCallback(
    (patch: Record<string, string | number | null>) => {
      const next = new URLSearchParams(searchParams.toString());
      for (const [k, v] of Object.entries(patch)) {
        if (v === null || String(v).trim() === '') next.delete(k);
        else next.set(k, String(v));
      }
      router.push(`/admin/organizatorzy?${next.toString()}`);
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
        const res = await listAdminOrganizers(
          {
            verification_status: status === 'all' ? undefined : status,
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
    [status, q, page, pageSize],
  );

  useEffect(() => {
    const controller = new AbortController();
    void load(controller.signal);
    return () => controller.abort();
  }, [load]);

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.08em] text-brand-600">
            {tr('Weryfikacja i jakość profili', 'Verification & profile quality')}
          </p>
          <h1 className="mt-1 font-display text-2xl font-bold text-ink">
            {tr('Organizatorzy', 'Organizers')}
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
          className="grid gap-3 sm:grid-cols-3"
        >
          <input
            type="search"
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            placeholder={tr('Nazwa, e-mail, miasto lub slug...', 'Name, email, city, or slug...')}
            className="h-9 rounded-[var(--radius-control)] border border-line-strong bg-canvas px-3 text-xs text-ink sm:col-span-2"
          />
          <select
            value={status}
            onChange={(e) => updateUrl({ verification_status: e.target.value, page: 1 })}
            className="h-9 rounded-[var(--radius-control)] border border-line-strong bg-canvas px-2.5 text-xs text-ink"
          >
            <option value="all">{tr('Wszystkie statusy', 'All statuses')}</option>
            <option value="pending">{tr('Oczekujący', 'Pending')}</option>
            <option value="needs_info">{tr('Do uzupełnienia', 'Needs info')}</option>
            <option value="verified">{tr('Zweryfikowani', 'Verified')}</option>
            <option value="rejected">{tr('Odrzuceni', 'Rejected')}</option>
            <option value="suspended">{tr('Zawieszeni', 'Suspended')}</option>
          </select>
        </form>
      </Card>

      <AdminFeedbackBanner notice={notice} onDismiss={() => setNotice(null)} />

      <Card padding="none" className="overflow-hidden">
        {loading && !data ? (
          <div className="p-6 text-sm text-ink-secondary">{tr('Ładowanie...', 'Loading...')}</div>
        ) : !data || data.items.length === 0 ? (
          <div className="p-8 text-center text-sm text-ink-secondary">
            {tr('Brak organizatorów spełniających kryteria.', 'No organizers found.')}
          </div>
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="min-w-full text-left text-xs">
                <thead className="bg-surface-subtle/80 text-[11px] uppercase tracking-wider text-ink-muted">
                  <tr>
                    <th className="px-4 py-3 font-semibold">{tr('Organizator', 'Organizer')}</th>
                    <th className="px-4 py-3 font-semibold">{tr('Miasto', 'City')}</th>
                    <th className="px-4 py-3 font-semibold">{tr('Oferty', 'Listings')}</th>
                    <th className="px-4 py-3 font-semibold">{tr('Status', 'Status')}</th>
                    <th className="px-4 py-3 font-semibold">{tr('Utworzono', 'Created')}</th>
                    <th className="px-4 py-3 font-semibold text-right">{tr('Akcja', 'Action')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line bg-surface">
                  {data.items.map((org) => (
                    <tr key={org.id}>
                      <td className="px-4 py-3">
                        <Link
                          href={`/admin/organizatorzy/${org.id}`}
                          className="font-semibold text-ink hover:text-brand-600"
                        >
                          {org.display_name}
                        </Link>
                        <p className="text-[11px] text-ink-muted">{org.email}</p>
                      </td>
                      <td className="px-4 py-3 text-ink-secondary">{org.city ?? '—'}</td>
                      <td className="px-4 py-3 tabular-nums text-ink">
                        {org.published_activities_count} / {org.activities_count}
                      </td>
                      <td className="px-4 py-3">
                        <VerificationStatusBadge status={org.verification_status} />
                      </td>
                      <td className="px-4 py-3 text-ink-secondary tabular-nums">
                        {formatDateLocalPl(org.created_at, locale)}
                      </td>
                      <td className="px-4 py-3 text-right">
                        <Link
                          href={`/admin/organizatorzy/${org.id}`}
                          className={composeButtonClasses('secondary', 'sm', false, 'h-8 px-3 text-xs')}
                        >
                          {tr('Weryfikuj / Szczegóły', 'Review / Details')}
                        </Link>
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

export default function AdminOrganizersPage() {
  return (
    <Suspense fallback={<div className="h-64 animate-pulse rounded-[var(--radius-card)] bg-surface" />}>
      <OrganizersListContent />
    </Suspense>
  );
}
