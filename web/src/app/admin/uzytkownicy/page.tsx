'use client';

import { Suspense, useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';

import {
  AdminFeedbackBanner,
  type AdminNotice,
} from '@/components/admin/AdminFeedbackBanner';
import { AdminPagination } from '@/components/admin/AdminPagination';
import { Badge } from '@/components/design-system/Badge';
import { composeButtonClasses } from '@/components/design-system/Button';
import { Card } from '@/components/design-system/Card';
import { listAdminUsers } from '@/lib/admin';
import { errorMessage } from '@/lib/api';
import { formatDateLocalPl } from '@/lib/format';
import type { AdminPageResponse, AdminUserRow } from '@/lib/types';
import { useLocale } from '@/providers/LocaleProvider';

function UsersListContent() {
  const { locale, tr } = useLocale();
  const router = useRouter();
  const searchParams = useSearchParams();

  const q = searchParams.get('q') ?? '';
  const role = searchParams.get('role') ?? 'all';
  const active = searchParams.get('active') ?? 'all';
  const page = Number(searchParams.get('page') ?? '1') || 1;
  const pageSize = Number(searchParams.get('page_size') ?? '25') || 25;

  const [searchInput, setSearchInput] = useState(q);
  const [data, setData] = useState<AdminPageResponse<AdminUserRow> | null>(null);
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState<AdminNotice | null>(null);

  const updateUrl = useCallback(
    (patch: Record<string, string | number | null>) => {
      const next = new URLSearchParams(searchParams.toString());
      for (const [k, v] of Object.entries(patch)) {
        if (v === null || String(v).trim() === '') next.delete(k);
        else next.set(k, String(v));
      }
      router.push(`/admin/uzytkownicy?${next.toString()}`);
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
        const res = await listAdminUsers(
          {
            q: q || undefined,
            role: role === 'all' ? undefined : role,
            active: active === 'all' ? undefined : active,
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
    [q, role, active, page, pageSize],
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
            {tr('Konta, role i sesje (bez PII dzieci)', 'Accounts, roles & sessions (no child PII)')}
          </p>
          <h1 className="mt-1 font-display text-2xl font-bold text-ink">
            {tr('Użytkownicy', 'Users')}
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
            placeholder={tr('Szukaj po e-mailu lub nazwie...', 'Search by email or name...')}
            className="h-9 rounded-[var(--radius-control)] border border-line-strong bg-canvas px-3 text-xs text-ink sm:col-span-2"
          />
          <select
            value={role}
            onChange={(e) => updateUrl({ role: e.target.value, page: 1 })}
            className="h-9 rounded-[var(--radius-control)] border border-line-strong bg-canvas px-2.5 text-xs text-ink"
          >
            <option value="all">{tr('Wszystkie role', 'All roles')}</option>
            <option value="customer">customer</option>
            <option value="organizer">organizer</option>
            <option value="admin">admin</option>
          </select>
          <select
            value={active}
            onChange={(e) => updateUrl({ active: e.target.value, page: 1 })}
            className="h-9 rounded-[var(--radius-control)] border border-line-strong bg-canvas px-2.5 text-xs text-ink"
          >
            <option value="all">{tr('Aktywni i zablokowani', 'Active & suspended')}</option>
            <option value="true">{tr('Tylko aktywni', 'Active only')}</option>
            <option value="false">{tr('Tylko zablokowani', 'Suspended only')}</option>
          </select>
        </form>
      </Card>

      <AdminFeedbackBanner notice={notice} onDismiss={() => setNotice(null)} />

      <Card padding="none" className="overflow-hidden">
        {loading && !data ? (
          <div className="p-6 text-sm text-ink-secondary">{tr('Ładowanie...', 'Loading...')}</div>
        ) : !data || data.items.length === 0 ? (
          <div className="p-8 text-center text-sm text-ink-secondary">
            {tr('Brak użytkowników dla podanych filtrów.', 'No users found.')}
          </div>
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="min-w-full text-left text-xs">
                <thead className="bg-surface-subtle/80 text-[11px] uppercase tracking-wider text-ink-muted">
                  <tr>
                    <th className="px-4 py-3 font-semibold">{tr('Użytkownik', 'User')}</th>
                    <th className="px-4 py-3 font-semibold">{tr('Role', 'Roles')}</th>
                    <th className="px-4 py-3 font-semibold">{tr('Sesje / Zgłoszenia', 'Sessions / Reports')}</th>
                    <th className="px-4 py-3 font-semibold">{tr('Status', 'Status')}</th>
                    <th className="px-4 py-3 font-semibold">{tr('Dołączył', 'Joined')}</th>
                    <th className="px-4 py-3 font-semibold text-right">{tr('Akcja', 'Action')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line bg-surface">
                  {data.items.map((u) => (
                    <tr key={u.id}>
                      <td className="px-4 py-3">
                        <Link
                          href={`/admin/uzytkownicy/${u.id}`}
                          className="font-semibold text-ink hover:text-brand-600"
                        >
                          {u.display_name}
                        </Link>
                        <p className="text-[11px] text-ink-muted">{u.email}</p>
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex flex-wrap gap-1">
                          {u.roles.map((r) => (
                            <Badge key={r} tone={r === 'admin' ? 'brand' : 'outline'}>
                              {r}
                            </Badge>
                          ))}
                        </div>
                      </td>
                      <td className="px-4 py-3 tabular-nums text-ink-secondary">
                        {u.active_sessions_count} / {u.reports_against_count}
                      </td>
                      <td className="px-4 py-3">
                        <Badge tone={u.is_active ? 'success' : 'warning'}>
                          {u.is_active ? tr('Aktywny', 'Active') : tr('Zablokowany', 'Suspended')}
                        </Badge>
                      </td>
                      <td className="px-4 py-3 text-ink-secondary tabular-nums">
                        {formatDateLocalPl(u.created_at, locale)}
                      </td>
                      <td className="px-4 py-3 text-right">
                        <Link
                          href={`/admin/uzytkownicy/${u.id}`}
                          className={composeButtonClasses('secondary', 'sm', false, 'h-8 px-3 text-xs')}
                        >
                          {tr('Zarządzaj', 'Manage')}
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

export default function AdminUsersPage() {
  return (
    <Suspense fallback={<div className="h-64 animate-pulse rounded-[var(--radius-card)] bg-surface" />}>
      <UsersListContent />
    </Suspense>
  );
}
