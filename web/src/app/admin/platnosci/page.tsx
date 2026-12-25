'use client';

import { Suspense, useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';

import {
  AdminFeedbackBanner,
  type AdminNotice,
} from '@/components/admin/AdminFeedbackBanner';
import { AdminPagination } from '@/components/admin/AdminPagination';
import { OrderPaymentStatusBadge } from '@/components/admin/AdminStatusBadge';
import { Badge } from '@/components/design-system/Badge';
import { composeButtonClasses } from '@/components/design-system/Button';
import { Card } from '@/components/design-system/Card';
import { Modal } from '@/components/design-system/Modal';
import { getAdminOrderDetail, listAdminOrders } from '@/lib/admin';
import { errorMessage } from '@/lib/api';
import {
  formatDatetimeLocalPl,
  formatPriceMinor,
  paymentMethodLabel,
} from '@/lib/format';
import type {
  AdminOrderDetailResponse,
  AdminOrderRow,
  AdminPageResponse,
} from '@/lib/types';
import { useLocale } from '@/providers/LocaleProvider';

function OrdersListContent() {
  const { locale, tr } = useLocale();
  const router = useRouter();
  const searchParams = useSearchParams();

  const status = searchParams.get('status') ?? 'all';
  const method = searchParams.get('method') ?? 'all';
  const provider = searchParams.get('provider') ?? 'all';
  const q = searchParams.get('q') ?? '';
  const page = Number(searchParams.get('page') ?? '1') || 1;
  const pageSize = Number(searchParams.get('page_size') ?? '25') || 25;

  const [searchInput, setSearchInput] = useState(q);
  const [data, setData] = useState<AdminPageResponse<AdminOrderRow> | null>(null);
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState<AdminNotice | null>(null);

  const [selectedOrder, setSelectedOrder] = useState<AdminOrderDetailResponse | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);

  const updateUrl = useCallback(
    (patch: Record<string, string | number | null>) => {
      const next = new URLSearchParams(searchParams.toString());
      for (const [k, v] of Object.entries(patch)) {
        if (v === null || String(v).trim() === '') next.delete(k);
        else next.set(k, String(v));
      }
      router.push(`/admin/platnosci?${next.toString()}`);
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
        const res = await listAdminOrders(
          {
            status: status === 'all' ? undefined : status,
            method: method === 'all' ? undefined : method,
            provider: provider === 'all' ? undefined : provider,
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
    [status, method, provider, q, page, pageSize],
  );

  useEffect(() => {
    const controller = new AbortController();
    void load(controller.signal);
    return () => controller.abort();
  }, [load]);

  const openDetail = async (id: string) => {
    setDetailLoading(true);
    setNotice(null);
    try {
      const res = await getAdminOrderDetail(id);
      setSelectedOrder(res);
    } catch (err) {
      setNotice({ isError: true, message: errorMessage(err) });
    } finally {
      setDetailLoading(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.08em] text-brand-600">
            {tr('Tryb wyłącznie do odczytu (bez ręcznych zwrotów)', 'Strictly read-only (no manual DB refunds)')}
          </p>
          <h1 className="mt-1 font-display text-2xl font-bold text-ink">
            {tr('Płatności i zamówienia', 'Payments & orders')}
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

      <Card padding="md" className="border-brand-200 bg-brand-50/40 text-xs text-ink-secondary">
        {tr(
          'Widok finansowy działa wyłącznie do odczytu. Zwroty będą dostępne dopiero po wdrożeniu idempotentnej integracji z API operatora płatności i webhooków.',
          'This financial view is read-only. Refunds will only be enabled once idempotent provider API and webhook verification are in place.',
        )}
      </Card>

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
            placeholder={tr('Nr zamówienia, e-mail, external ID...', 'Order number, email, external ID...')}
            className="h-9 rounded-[var(--radius-control)] border border-line-strong bg-canvas px-3 text-xs text-ink sm:col-span-2"
          />
          <select
            value={status}
            onChange={(e) => updateUrl({ status: e.target.value, page: 1 })}
            className="h-9 rounded-[var(--radius-control)] border border-line-strong bg-canvas px-2.5 text-xs text-ink"
          >
            <option value="all">{tr('Wszystkie statusy', 'All statuses')}</option>
            <option value="paid">{tr('Opłacone', 'Paid')}</option>
            <option value="pay_on_site">{tr('Na miejscu', 'Pay on site')}</option>
            <option value="pending">{tr('Oczekujące', 'Pending')}</option>
            <option value="failed">{tr('Nieudane', 'Failed')}</option>
            <option value="refunded">{tr('Zwrócone', 'Refunded')}</option>
          </select>
          <select
            value={method}
            onChange={(e) => updateUrl({ method: e.target.value, page: 1 })}
            className="h-9 rounded-[var(--radius-control)] border border-line-strong bg-canvas px-2.5 text-xs text-ink"
          >
            <option value="all">{tr('Wszystkie metody', 'All methods')}</option>
            <option value="blik">BLIK</option>
            <option value="card">{tr('Karta', 'Card')}</option>
            <option value="transfer">{tr('Przelew', 'Transfer')}</option>
            <option value="on_site">{tr('Na miejscu', 'On site')}</option>
            <option value="free">{tr('Bezpłatne', 'Free')}</option>
          </select>
          <select
            value={provider}
            onChange={(e) => updateUrl({ provider: e.target.value, page: 1 })}
            className="h-9 rounded-[var(--radius-control)] border border-line-strong bg-canvas px-2.5 text-xs text-ink"
          >
            <option value="all">{tr('Wszyscy dostawcy', 'All providers')}</option>
            <option value="sandbox_upay">sandbox_upay</option>
            <option value="upay">upay</option>
            <option value="on_site">on_site</option>
            <option value="none">none</option>
          </select>
        </form>
      </Card>

      <AdminFeedbackBanner notice={notice} onDismiss={() => setNotice(null)} />

      <Card padding="none" className="overflow-hidden">
        {loading && !data ? (
          <div className="p-6 text-sm text-ink-secondary">{tr('Ładowanie...', 'Loading...')}</div>
        ) : !data || data.items.length === 0 ? (
          <div className="p-8 text-center text-sm text-ink-secondary">
            {tr('Brak zamówień dla wybranych filtrów.', 'No orders found.')}
          </div>
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="min-w-full text-left text-xs">
                <thead className="bg-surface-subtle/80 text-[11px] uppercase tracking-wider text-ink-muted">
                  <tr>
                    <th className="px-4 py-3 font-semibold">{tr('Zamówienie', 'Order')}</th>
                    <th className="px-4 py-3 font-semibold">{tr('Klient', 'Customer')}</th>
                    <th className="px-4 py-3 font-semibold">{tr('Kwota', 'Amount')}</th>
                    <th className="px-4 py-3 font-semibold">{tr('Metoda / Dostawca', 'Method / Provider')}</th>
                    <th className="px-4 py-3 font-semibold">{tr('Status', 'Status')}</th>
                    <th className="px-4 py-3 font-semibold text-right">{tr('Podgląd', 'Inspect')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line bg-surface">
                  {data.items.map((ord) => (
                    <tr key={ord.id}>
                      <td className="px-4 py-3">
                        <p className="font-mono font-semibold text-ink">{ord.order_number}</p>
                        <p className="text-[11px] text-ink-muted tabular-nums">
                          {formatDatetimeLocalPl(ord.created_at, locale)} · {ord.bookings_count}{' '}
                          {tr('poz.', 'items')}
                        </p>
                      </td>
                      <td className="px-4 py-3">
                        <Link
                          href={`/admin/uzytkownicy/${ord.user_id}`}
                          className="font-semibold text-ink hover:text-brand-600"
                        >
                          {ord.user_name}
                        </Link>
                        <p className="text-[11px] text-ink-muted">{ord.user_email}</p>
                      </td>
                      <td className="px-4 py-3 font-semibold tabular-nums text-ink">
                        {formatPriceMinor(ord.total_minor, ord.currency, locale)}
                      </td>
                      <td className="px-4 py-3 text-ink-secondary">
                        <p>{paymentMethodLabel(ord.payment_method, locale)}</p>
                        <div className="mt-0.5 flex items-center gap-1">
                          <span className="text-[11px] text-ink-muted">{ord.payment_provider}</span>
                          {ord.payment_provider === 'sandbox_upay' ? (
                            <Badge tone="warning">sandbox</Badge>
                          ) : null}
                        </div>
                      </td>
                      <td className="px-4 py-3">
                        <OrderPaymentStatusBadge status={ord.payment_status} />
                      </td>
                      <td className="px-4 py-3 text-right">
                        <button
                          type="button"
                          disabled={detailLoading}
                          onClick={() => void openDetail(ord.id)}
                          className={composeButtonClasses('secondary', 'sm', false, 'h-8 px-3 text-xs')}
                        >
                          {tr('Szczegóły', 'Details')}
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
        open={selectedOrder !== null}
        onClose={() => setSelectedOrder(null)}
        title={
          selectedOrder
            ? `${tr('Zamówienie', 'Order')} ${selectedOrder.order.order_number}`
            : ''
        }
        subtitle={
          selectedOrder
            ? `${selectedOrder.order.user_name} (${selectedOrder.order.user_email})`
            : undefined
        }
        size="lg"
      >
        {selectedOrder ? (
          <div className="space-y-4 text-xs">
            {selectedOrder.is_sandbox ? (
              <div className="rounded-lg border border-warning-600/25 bg-warning-50 p-3 text-warning-600 font-medium">
                {tr(
                  'Płatność testowa (sandbox_upay) — brak realnego obciążenia karty/konta.',
                  'Sandbox test payment (sandbox_upay) — no live charge processed.',
                )}
              </div>
            ) : null}
            <div className="grid grid-cols-2 gap-3 rounded-lg bg-surface-subtle p-3">
              <div>
                <p className="text-ink-muted">{tr('Kwota', 'Amount')}</p>
                <p className="font-semibold text-ink tabular-nums">
                  {formatPriceMinor(
                    selectedOrder.order.total_minor,
                    selectedOrder.order.currency,
                    locale,
                  )}
                </p>
              </div>
              <div>
                <p className="text-ink-muted">{tr('External Payment ID', 'External Payment ID')}</p>
                <p className="font-mono text-ink">
                  {selectedOrder.order.external_payment_id ?? '—'}
                </p>
              </div>
            </div>
            <div>
              <p className="mb-2 font-semibold text-ink">
                {tr('Powiązane rezerwacje', 'Linked bookings')}
              </p>
              <div className="divide-y divide-line rounded-lg border border-line">
                {selectedOrder.items.map((item) => (
                  <div
                    key={item.booking_id}
                    className="flex flex-wrap items-center justify-between gap-2 p-3"
                  >
                    <div>
                      <p className="font-semibold text-ink">{item.activity_title}</p>
                      <p className="text-[11px] text-ink-muted">
                        {item.group_name} · {formatDatetimeLocalPl(item.session_starts_at, locale)}
                      </p>
                    </div>
                    <div className="text-right">
                      <p className="font-semibold text-ink tabular-nums">
                        {formatPriceMinor(item.price_minor, item.currency, locale)}
                      </p>
                      <p className="text-[11px] text-ink-muted">
                        {item.status} / {item.payment_status}
                      </p>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        ) : null}
      </Modal>
    </div>
  );
}

export default function AdminOrdersPage() {
  return (
    <Suspense fallback={<div className="h-64 animate-pulse rounded-[var(--radius-card)] bg-surface" />}>
      <OrdersListContent />
    </Suspense>
  );
}
