'use client';

import { Suspense, useCallback, useEffect, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';

import {
  AdminFeedbackBanner,
  type AdminNotice,
} from '@/components/admin/AdminFeedbackBanner';
import { AdminPagination } from '@/components/admin/AdminPagination';
import { Badge } from '@/components/design-system/Badge';
import { composeButtonClasses } from '@/components/design-system/Button';
import { Card } from '@/components/design-system/Card';
import { Modal } from '@/components/design-system/Modal';
import { listAdminAudit } from '@/lib/admin';
import { errorMessage } from '@/lib/api';
import { formatDatetimeLocalPl } from '@/lib/format';
import type { AdminAuditLogRow, AdminPageResponse } from '@/lib/types';
import { useLocale } from '@/providers/LocaleProvider';

function AuditLogContent() {
  const { locale, tr } = useLocale();
  const router = useRouter();
  const searchParams = useSearchParams();

  const targetType = searchParams.get('target_type') ?? 'all';
  const q = searchParams.get('q') ?? '';
  const page = Number(searchParams.get('page') ?? '1') || 1;
  const pageSize = Number(searchParams.get('page_size') ?? '25') || 25;

  const [searchInput, setSearchInput] = useState(q);
  const [data, setData] = useState<AdminPageResponse<AdminAuditLogRow> | null>(null);
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState<AdminNotice | null>(null);
  const [inspectRow, setInspectRow] = useState<AdminAuditLogRow | null>(null);

  const updateUrl = useCallback(
    (patch: Record<string, string | number | null>) => {
      const next = new URLSearchParams(searchParams.toString());
      for (const [k, v] of Object.entries(patch)) {
        if (v === null || String(v).trim() === '') next.delete(k);
        else next.set(k, String(v));
      }
      router.push(`/admin/dziennik?${next.toString()}`);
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
        const res = await listAdminAudit(
          {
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
    [targetType, q, page, pageSize],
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
            {tr('Rejestr niezmienny (append-only w PostgreSQL)', 'Immutable append-only log in PostgreSQL')}
          </p>
          <h1 className="mt-1 font-display text-2xl font-bold text-ink">
            {tr('Dziennik audytu', 'Audit log')}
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
            placeholder={tr('Szukaj po e-mailu admina, akcji lub powodzie...', 'Search by admin email, action, or reason...')}
            className="h-9 rounded-[var(--radius-control)] border border-line-strong bg-canvas px-3 text-xs text-ink sm:col-span-2"
          />
          <select
            value={targetType}
            onChange={(e) => updateUrl({ target_type: e.target.value, page: 1 })}
            className="h-9 rounded-[var(--radius-control)] border border-line-strong bg-canvas px-2.5 text-xs text-ink"
          >
            <option value="all">{tr('Wszystkie zasoby', 'All target types')}</option>
            <option value="report">report</option>
            <option value="user">user</option>
            <option value="organizer">organizer</option>
            <option value="activity">activity</option>
            <option value="review">review</option>
            <option value="category">category</option>
          </select>
        </form>
      </Card>

      <AdminFeedbackBanner notice={notice} onDismiss={() => setNotice(null)} />

      <Card padding="none" className="overflow-hidden">
        {loading && !data ? (
          <div className="p-6 text-sm text-ink-secondary">{tr('Ładowanie...', 'Loading...')}</div>
        ) : !data || data.items.length === 0 ? (
          <div className="p-8 text-center text-sm text-ink-secondary">
            {tr('Brak wpisów w dzienniku dla wybranych filtrów.', 'No audit entries found.')}
          </div>
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="min-w-full text-left text-xs">
                <thead className="bg-surface-subtle/80 text-[11px] uppercase tracking-wider text-ink-muted">
                  <tr>
                    <th className="px-4 py-3 font-semibold">{tr('Czas', 'Time')}</th>
                    <th className="px-4 py-3 font-semibold">{tr('Aktor', 'Actor')}</th>
                    <th className="px-4 py-3 font-semibold">{tr('Akcja / Zasób', 'Action / Target')}</th>
                    <th className="px-4 py-3 font-semibold">{tr('Powód', 'Reason')}</th>
                    <th className="px-4 py-3 font-semibold text-right">{tr('Diff', 'Diff')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line bg-surface">
                  {data.items.map((row) => (
                    <tr key={row.id}>
                      <td className="px-4 py-3 text-ink-secondary tabular-nums whitespace-nowrap">
                        {formatDatetimeLocalPl(row.created_at, locale)}
                      </td>
                      <td className="px-4 py-3">
                        <p className="font-semibold text-ink">{row.actor_email}</p>
                        {row.ip_address ? (
                          <p className="font-mono text-[11px] text-ink-muted">{row.ip_address}</p>
                        ) : null}
                      </td>
                      <td className="px-4 py-3">
                        <Badge tone="outline">{row.action}</Badge>
                        <p className="mt-1 text-[11px] text-ink-muted">
                          {row.target_type}
                          {row.target_id ? ` · ${row.target_id.slice(0, 8)}…` : ''}
                        </p>
                      </td>
                      <td className="max-w-xs px-4 py-3 text-ink-secondary">
                        <p className="line-clamp-2">{row.reason ?? '—'}</p>
                      </td>
                      <td className="px-4 py-3 text-right">
                        <button
                          type="button"
                          onClick={() => setInspectRow(row)}
                          className={composeButtonClasses('secondary', 'sm', false, 'h-8 px-2.5 text-xs')}
                        >
                          {tr('Szczegóły', 'Inspect')}
                        </button>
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

      <Modal
        open={inspectRow !== null}
        onClose={() => setInspectRow(null)}
        title={inspectRow ? inspectRow.action : ''}
        subtitle={
          inspectRow
            ? `${inspectRow.actor_email} · ${formatDatetimeLocalPl(inspectRow.created_at, locale)}`
            : undefined
        }
        size="lg"
      >
        {inspectRow ? (
          <div className="space-y-4 text-xs">
            <div className="grid grid-cols-2 gap-3 rounded-lg bg-surface-subtle p-3">
              <div>
                <p className="text-ink-muted">{tr('Zasób', 'Target')}</p>
                <p className="font-mono text-ink">
                  {inspectRow.target_type} / {inspectRow.target_id ?? '—'}
                </p>
              </div>
              <div>
                <p className="text-ink-muted">IP</p>
                <p className="font-mono text-ink">{inspectRow.ip_address ?? '—'}</p>
              </div>
            </div>
            {inspectRow.reason ? (
              <div>
                <p className="font-semibold text-ink">{tr('Powód', 'Reason')}</p>
                <p className="mt-1 text-ink-secondary">{inspectRow.reason}</p>
              </div>
            ) : null}
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <p className="mb-1 font-semibold text-ink">Before</p>
                <pre className="max-h-60 overflow-auto rounded-lg border border-line bg-canvas p-3 font-mono text-[11px] text-ink">
                  {JSON.stringify(inspectRow.before_state ?? null, null, 2)}
                </pre>
              </div>
              <div>
                <p className="mb-1 font-semibold text-ink">After</p>
                <pre className="max-h-60 overflow-auto rounded-lg border border-line bg-canvas p-3 font-mono text-[11px] text-ink">
                  {JSON.stringify(inspectRow.after_state ?? null, null, 2)}
                </pre>
              </div>
            </div>
          </div>
        ) : null}
      </Modal>
    </div>
  );
}

export default function AdminAuditPage() {
  return (
    <Suspense fallback={<div className="h-64 animate-pulse rounded-[var(--radius-card)] bg-surface" />}>
      <AuditLogContent />
    </Suspense>
  );
}
