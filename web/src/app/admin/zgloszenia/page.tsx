'use client';

import { Suspense, useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';

import {
  AdminFeedbackBanner,
  type AdminNotice,
} from '@/components/admin/AdminFeedbackBanner';
import { AdminPagination } from '@/components/admin/AdminPagination';
import { ReportStatusBadge } from '@/components/admin/AdminStatusBadge';
import { Badge } from '@/components/design-system/Badge';
import { composeButtonClasses } from '@/components/design-system/Button';
import { Card } from '@/components/design-system/Card';
import { listAdminReports } from '@/lib/admin';
import { errorMessage } from '@/lib/api';
import { formatDatetimeLocalPl } from '@/lib/format';
import type { AdminPageResponse, ModerationReportDto } from '@/lib/types';
import { useLocale } from '@/providers/LocaleProvider';

function ReportsQueueContent() {
  const { locale, tr } = useLocale();
  const router = useRouter();
  const searchParams = useSearchParams();

  const status = searchParams.get('status') ?? 'open';
  const targetType = searchParams.get('target_type') ?? 'all';
  const q = searchParams.get('q') ?? '';
  const page = Number(searchParams.get('page') ?? '1') || 1;
  const pageSize = Number(searchParams.get('page_size') ?? '25') || 25;

  const [searchInput, setSearchInput] = useState(q);
  const [data, setData] = useState<AdminPageResponse<ModerationReportDto> | null>(null);
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState<AdminNotice | null>(null);

  const updateUrl = useCallback(
    (patch: Record<string, string | number | null>) => {
      const next = new URLSearchParams(searchParams.toString());
      for (const [k, v] of Object.entries(patch)) {
        if (v === null || String(v).trim() === '') next.delete(k);
        else next.set(k, String(v));
      }
      router.push(`/admin/zgloszenia?${next.toString()}`);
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
        const res = await listAdminReports(
          {
            status,
            target_type: targetType === 'all' ? undefined : targetType,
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
    [status, targetType, q, page, pageSize],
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
            {tr('Priorytet SLA (najstarsze otwarte najpierw)', 'SLA priority (oldest open first)')}
          </p>
          <h1 className="mt-1 font-display text-2xl font-bold text-ink">
            {tr('Kolejka moderacji', 'Moderation queue')}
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
          className="grid gap-3 sm:grid-cols-4"
        >
          <input
            type="search"
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            placeholder={tr('Szukaj powodu lub zgłaszającego...', 'Search reason or reporter...')}
            className="h-9 rounded-[var(--radius-control)] border border-line-strong bg-canvas px-3 text-xs text-ink sm:col-span-2"
          />
          <select
            value={status}
            onChange={(e) => updateUrl({ status: e.target.value, page: 1 })}
            className="h-9 rounded-[var(--radius-control)] border border-line-strong bg-canvas px-2.5 text-xs text-ink"
          >
            <option value="open">{tr('Otwarte', 'Open')}</option>
            <option value="resolved">{tr('Rozwiązane', 'Resolved')}</option>
            <option value="dismissed">{tr('Odrzucone', 'Dismissed')}</option>
            <option value="all">{tr('Wszystkie statusy', 'All statuses')}</option>
          </select>
          <select
            value={targetType}
            onChange={(e) => updateUrl({ target_type: e.target.value, page: 1 })}
            className="h-9 rounded-[var(--radius-control)] border border-line-strong bg-canvas px-2.5 text-xs text-ink"
          >
            <option value="all">{tr('Wszystkie typy', 'All target types')}</option>
            <option value="chat_message">{tr('Wiadomość czatu', 'Chat message')}</option>
            <option value="activity">{tr('Oferta zajęć', 'Activity')}</option>
            <option value="user">{tr('Użytkownik', 'User')}</option>
          </select>
        </form>
      </Card>

      <AdminFeedbackBanner notice={notice} onDismiss={() => setNotice(null)} />

      <Card padding="none" className="overflow-hidden">
        {loading && !data ? (
          <div className="p-6 text-sm text-ink-secondary">{tr('Ładowanie...', 'Loading...')}</div>
        ) : !data || data.items.length === 0 ? (
          <div className="p-8 text-center text-sm text-ink-secondary">
            {tr('Brak zgłoszeń dla wybranych filtrów.', 'No reports match the selected filters.')}
          </div>
        ) : (
          <>
            <div className="divide-y divide-line">
              {data.items.map((rep) => (
                <div
                  key={rep.id}
                  className="flex flex-col gap-3 p-4 sm:flex-row sm:items-start sm:justify-between"
                >
                  <div className="min-w-0 space-y-1.5">
                    <div className="flex flex-wrap items-center gap-2">
                      <ReportStatusBadge status={rep.status} />
                      <Badge tone="outline">{rep.target_type}</Badge>
                      {rep.assigned_to_email ? (
                        <Badge tone="brand">
                          {tr('Przypisane:', 'Assigned:')} {rep.assigned_to_email}
                        </Badge>
                      ) : null}
                      <span className="text-[11px] text-ink-muted tabular-nums">
                        {formatDatetimeLocalPl(rep.created_at, locale)}
                      </span>
                    </div>
                    {rep.target_preview ? (
                      <p className="text-xs text-ink-secondary">
                        {tr('Cel:', 'Target:')}{' '}
                        <strong className="text-ink">{rep.target_preview}</strong>
                      </p>
                    ) : null}
                    <p className="text-sm text-ink">{rep.reason}</p>
                    <p className="text-[11px] text-ink-muted">
                      {tr('Zgłosił(a):', 'Reported by:')} {rep.reporter_name} ({rep.reporter_email})
                    </p>
                  </div>
                  <div className="shrink-0">
                    <Link
                      href={`/admin/zgloszenia/${rep.id}`}
                      className={composeButtonClasses('primary', 'sm', false)}
                    >
                      {rep.status === 'open'
                        ? tr('Rozpatrz sprawę', 'Review case')
                        : tr('Szczegóły', 'Details')}
                    </Link>
                  </div>
                </div>
              ))}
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

export default function AdminReportsPage() {
  return (
    <Suspense fallback={<div className="h-64 animate-pulse rounded-[var(--radius-card)] bg-surface" />}>
      <ReportsQueueContent />
    </Suspense>
  );
}
