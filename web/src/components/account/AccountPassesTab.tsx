'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';

import { OrderInvoiceModal } from '@/components/OrderInvoiceModal';
import { Badge, type BadgeTone } from '@/components/design-system/Badge';
import { LinkButton, composeButtonClasses } from '@/components/design-system/Button';
import { Card } from '@/components/design-system/Card';
import {
  IconCalendar,
  IconCheckCircle,
  IconCreditCard,
  IconSparkles,
  IconUsers,
} from '@/components/design-system/icons';
import { errorMessage, getJson } from '@/lib/api';
import {
  formatDateLocalPl,
  formatDatetimeLocalPl,
  formatPriceMinor,
  paymentMethodLabel,
  paymentStatusLabel,
} from '@/lib/format';
import type {
  OrderListResponse,
  OrderSummary,
  UserPassDto,
  UserPassListResponse,
  UserPassStatusDto,
} from '@/lib/types';
import { useLocale } from '@/providers/LocaleProvider';

function passTone(status: UserPassStatusDto): BadgeTone {
  switch (status) {
    case 'active':
      return 'success';
    case 'exhausted':
      return 'brand';
    case 'expired':
    case 'cancelled':
      return 'neutral';
  }
}

export function AccountPassesTab() {
  const { locale, tr } = useLocale();
  const [passes, setPasses] = useState<UserPassDto[]>([]);
  const [orders, setOrders] = useState<OrderSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [expandedPassId, setExpandedPassId] = useState<string | null>(null);
  const [invoiceOrderId, setInvoiceOrderId] = useState<string | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError(null);
    Promise.all([
      getJson<UserPassListResponse>('/api/v1/passes', { signal: controller.signal }),
      getJson<OrderListResponse>('/api/v1/orders', { signal: controller.signal }),
    ])
      .then(([passRes, orderRes]) => {
        if (!controller.signal.aborted) {
          setPasses(passRes.items);
          setOrders(orderRes.items);
        }
      })
      .catch((err) => {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        if (!controller.signal.aborted) setError(errorMessage(err));
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, []);

  const ledgerReasonLabel = (reason: string) => {
    switch (reason) {
      case 'purchase':
        return tr('Zakup karnetu', 'Pass purchase');
      case 'redemption':
        return tr('Wykorzystanie na zajęciach', 'Session booking');
      case 'cancel_refund':
        return tr('Zwrot po anulowaniu w terminie', 'Refund on timely cancel');
      case 'organizer_cancel_refund':
        return tr('Zwrot — odwołanie przez organizatora', 'Refund — organizer cancelled');
      default:
        return reason;
    }
  };

  const passStatusLabel = (status: UserPassStatusDto) => {
    switch (status) {
      case 'active':
        return tr('Aktywny', 'Active');
      case 'exhausted':
        return tr('Wykorzystany', 'Exhausted');
      case 'expired':
        return tr('Wygasły', 'Expired');
      case 'cancelled':
        return tr('Anulowany', 'Cancelled');
    }
  };

  return (
    <div className="space-y-8">
      {/* Passes section */}
      <section className="space-y-4">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className="font-display text-2xl font-bold tracking-[-0.025em] text-ink">
              {tr('Moje karnety i faktury', 'My passes & invoices')}
            </h1>
            <p className="mt-1 text-sm text-ink-secondary">
              {tr(
                'Sprawdzaj pozostałe wejścia z karnetów, historię wykorzystania oraz pobieraj potwierdzenia i faktury.',
                'Track remaining pass credits, usage ledger, and view printable receipts and invoices.',
              )}
            </p>
          </div>
          <LinkButton href="/szukaj" variant="primary" size="sm">
            {tr('Znajdź zajęcia', 'Find activities')}
          </LinkButton>
        </div>

        {error ? (
          <Card padding="md" className="border-danger-600/20 bg-danger-50/60">
            <p className="text-sm font-medium text-danger-600">{error}</p>
          </Card>
        ) : loading ? (
          <div className="grid gap-4 sm:grid-cols-2">
            {[1, 2].map((k) => (
              <div
                key={k}
                className="h-44 animate-pulse rounded-[var(--radius-card)] border border-line bg-surface"
              />
            ))}
          </div>
        ) : passes.length === 0 ? (
          <Card padding="lg" className="text-center">
            <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-brand-100 text-brand-600">
              <IconSparkles className="h-6 w-6" />
            </div>
            <h2 className="mt-4 font-display text-lg font-semibold text-ink">
              {tr('Nie masz jeszcze żadnych karnetów', 'No activity passes yet')}
            </h2>
            <p className="mx-auto mt-1.5 max-w-md text-sm text-ink-secondary">
              {tr(
                'Karnety na pakiety wejść lub karnety OPEN kupisz bezpośrednio na stronie wybranych zajęć albo profilu organizatora.',
                'You can buy multi-entry packs or OPEN passes directly on an activity page or organizer profile.',
              )}
            </p>
          </Card>
        ) : (
          <div className="grid gap-4 sm:grid-cols-2">
            {passes.map((pass) => {
              const total = pass.total_credits ?? 0;
              const rem = pass.remaining_credits ?? 0;
              const pct = total > 0 ? Math.round((rem / total) * 100) : 100;
              const expanded = expandedPassId === pass.id;
              const targetHref = pass.activity_slug
                ? `/zajecia/${pass.activity_slug}`
                : `/organizator/${pass.organizer_slug}`;

              return (
                <Card key={pass.id} padding="md" className="flex flex-col justify-between gap-4">
                  <div className="space-y-3">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <Badge tone={passTone(pass.status)}>
                            {passStatusLabel(pass.status)}
                          </Badge>
                          <Badge tone="outline">
                            {pass.pass_kind === 'unlimited' ? 'OPEN' : tr('Pakiet', 'Pack')}
                          </Badge>
                        </div>
                        <h3 className="mt-2 font-display text-base font-bold text-ink">
                          {pass.name}
                        </h3>
                        <p className="text-xs text-ink-secondary">
                          {pass.organizer_name}
                          {pass.activity_title ? ` · ${pass.activity_title}` : ` · ${tr('Wszystkie zajęcia', 'All activities')}`}
                        </p>
                      </div>
                      <span className="shrink-0 font-display text-sm font-bold tabular-nums text-ink">
                        {formatPriceMinor(pass.price_minor, pass.currency, locale)}
                      </span>
                    </div>

                    {pass.pass_kind === 'pack' ? (
                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between text-xs">
                          <span className="text-ink-secondary">
                            {tr('Pozostałe wejścia', 'Remaining credits')}
                          </span>
                          <span className="font-display font-bold tabular-nums text-ink">
                            {rem} / {total}
                          </span>
                        </div>
                        <div className="h-2 w-full overflow-hidden rounded-full bg-surface-subtle">
                          <div
                            className="h-full rounded-full bg-brand-500 transition-all"
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                      </div>
                    ) : (
                      <div className="inline-flex items-center gap-1.5 rounded-lg bg-success-50 px-2.5 py-1 text-xs font-semibold text-success-600">
                        <IconCheckCircle className="h-3.5 w-3.5" />
                        {tr('Nielimitowane wejścia w okresie ważności', 'Unlimited entries while valid')}
                      </div>
                    )}

                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-ink-muted">
                      <span className="inline-flex items-center gap-1">
                        <IconCalendar className="h-3.5 w-3.5" />
                        {tr('Ważny do:', 'Valid until:')} {formatDateLocalPl(pass.expires_at, locale)}
                      </span>
                      {pass.participant_name ? (
                        <span className="inline-flex items-center gap-1">
                          <IconUsers className="h-3.5 w-3.5" />
                          {pass.participant_name}
                        </span>
                      ) : null}
                    </div>
                  </div>

                  <div className="space-y-2.5 border-t border-line pt-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      {pass.usable_now ? (
                        <LinkButton href={targetHref} variant="primary" size="sm">
                          {tr('Wykorzystaj na zajęcia', 'Book with pass')}
                        </LinkButton>
                      ) : (
                        <Link
                          href={targetHref}
                          className="text-xs font-semibold text-brand-600 hover:underline"
                        >
                          {tr('Zobacz ofertę', 'View listing')}
                        </Link>
                      )}
                      {(pass.ledger?.length ?? 0) > 0 ? (
                        <button
                          type="button"
                          onClick={() => setExpandedPassId(expanded ? null : pass.id)}
                          className="text-xs font-medium text-ink-secondary hover:text-ink cursor-pointer"
                        >
                          {expanded
                            ? tr('Ukryj historię', 'Hide history')
                            : tr(`Historia (${pass.ledger?.length})`, `History (${pass.ledger?.length})`)}
                        </button>
                      ) : null}
                    </div>

                    {expanded && pass.ledger ? (
                      <div className="divide-y divide-line rounded-xl border border-line bg-canvas text-xs">
                        {pass.ledger.map((entry) => (
                          <div
                            key={entry.id}
                            className="flex items-center justify-between gap-2 px-3 py-2"
                          >
                            <div className="min-w-0">
                              <p className="font-medium text-ink">
                                {ledgerReasonLabel(entry.reason)}
                              </p>
                              <p className="text-[11px] text-ink-muted">
                                {formatDatetimeLocalPl(entry.created_at, locale)}
                              </p>
                            </div>
                            {entry.delta !== 0 ? (
                              <span
                                className={`shrink-0 font-display font-bold tabular-nums ${
                                  entry.delta > 0 ? 'text-success-600' : 'text-ink-secondary'
                                }`}
                              >
                                {entry.delta > 0 ? `+${entry.delta}` : entry.delta}
                              </span>
                            ) : null}
                          </div>
                        ))}
                      </div>
                    ) : null}
                  </div>
                </Card>
              );
            })}
          </div>
        )}
      </section>

      {/* Orders & Invoices section */}
      <section className="space-y-4">
        <div className="flex items-center gap-2">
          <IconCreditCard className="h-5 w-5 text-brand-600" />
          <h2 className="font-display text-lg font-bold text-ink">
            {tr('Historia zamówień i faktur', 'Orders & invoices')}
          </h2>
        </div>

        {loading ? (
          <div className="h-28 animate-pulse rounded-[var(--radius-card)] border border-line bg-surface" />
        ) : orders.length === 0 ? (
          <Card padding="md">
            <p className="text-sm text-ink-secondary">
              {tr('Brak zrealizowanych zamówień.', 'No orders yet.')}
            </p>
          </Card>
        ) : (
          <div className="divide-y divide-line overflow-hidden rounded-[var(--radius-card)] border border-line bg-surface shadow-xs">
            {orders.map((order) => (
              <div
                key={order.id}
                className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-display text-sm font-bold text-ink">
                      {order.order_number}
                    </span>
                    {order.invoice_number ? (
                      <Badge tone="brand">{order.invoice_number}</Badge>
                    ) : null}
                    <Badge tone={order.payment_status === 'paid' ? 'success' : 'neutral'}>
                      {paymentStatusLabel(order.payment_status, order.total_minor, locale)}
                    </Badge>
                  </div>
                  <p className="text-xs text-ink-secondary">
                    {formatDatetimeLocalPl(order.created_at, locale)} ·{' '}
                    {paymentMethodLabel(order.payment_method, locale)} ·{' '}
                    {tr(`${order.items_count} poz.`, `${order.items_count} item(s)`)}
                    {order.promo_code ? ` · ${tr('Kod:', 'Code:')} ${order.promo_code}` : ''}
                  </p>
                </div>

                <div className="flex shrink-0 items-center gap-3">
                  <span className="font-display text-base font-bold tabular-nums text-ink">
                    {formatPriceMinor(order.total_minor, order.currency, locale)}
                  </span>
                  <button
                    type="button"
                    onClick={() => setInvoiceOrderId(order.id)}
                    className={composeButtonClasses('secondary', 'sm', false, 'h-8 px-3 text-xs')}
                  >
                    {order.invoice_requested
                      ? tr('Faktura', 'Invoice')
                      : tr('Rachunek', 'Receipt')}
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      <OrderInvoiceModal
        orderId={invoiceOrderId}
        onClose={() => setInvoiceOrderId(null)}
      />
    </div>
  );
}
