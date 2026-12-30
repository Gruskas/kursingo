'use client';

import { useEffect, useState } from 'react';

import { Badge } from '@/components/design-system/Badge';
import { composeButtonClasses } from '@/components/design-system/Button';
import { Modal } from '@/components/design-system/Modal';
import { IconDownload } from '@/components/design-system/icons';
import { errorMessage, getJson } from '@/lib/api';
import {
  formatDateLocalPl,
  formatPriceMinor,
  paymentMethodLabel,
  paymentStatusLabel,
} from '@/lib/format';
import type { OrderDetailResponse } from '@/lib/types';
import { useLocale } from '@/providers/LocaleProvider';

export function OrderInvoiceModal({
  orderId,
  onClose,
}: {
  orderId: string | null;
  onClose: () => void;
}) {
  const { locale, tr } = useLocale();
  const [detail, setDetail] = useState<OrderDetailResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!orderId) {
      setDetail(null);
      setError(null);
      return;
    }
    const controller = new AbortController();
    setLoading(true);
    setError(null);
    getJson<OrderDetailResponse>(`/api/v1/orders/${orderId}`, {
      signal: controller.signal,
    })
      .then((res) => {
        if (!controller.signal.aborted) setDetail(res);
      })
      .catch((err) => {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        if (!controller.signal.aborted) setError(errorMessage(err));
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [orderId]);

  const isInvoice = Boolean(detail?.order.invoice_requested && detail?.invoice_details);

  return (
    <Modal
      open={Boolean(orderId)}
      onClose={onClose}
      size="lg"
      title={
        isInvoice
          ? tr(
              `Faktura ${detail?.order.invoice_number ?? ''}`,
              `Invoice ${detail?.order.invoice_number ?? ''}`,
            )
          : tr(
              `Potwierdzenie zamówienia ${detail?.order.order_number ?? ''}`,
              `Order receipt ${detail?.order.order_number ?? ''}`,
            )
      }
      subtitle={
        detail
          ? `${tr('Data wystawienia:', 'Issued on:')} ${formatDateLocalPl(detail.order.created_at, locale)}`
          : undefined
      }
      footer={
        <>
          <button
            type="button"
            onClick={onClose}
            className={composeButtonClasses('secondary', 'sm', false)}
          >
            {tr('Zamknij', 'Close')}
          </button>
          {detail ? (
            <button
              type="button"
              onClick={() => window.print()}
              className={composeButtonClasses('primary', 'sm', false)}
            >
              <IconDownload className="h-4 w-4" />
              {tr('Drukuj / Zapisz PDF', 'Print / Save PDF')}
            </button>
          ) : null}
        </>
      }
    >
      {loading ? (
        <div className="space-y-3 py-4">
          <div className="h-16 animate-pulse rounded-xl bg-surface-subtle" />
          <div className="h-32 animate-pulse rounded-xl bg-surface-subtle" />
        </div>
      ) : error ? (
        <p className="rounded-xl border border-danger-600/20 bg-danger-50 p-4 text-sm text-danger-600">
          {error}
        </p>
      ) : detail ? (
        <div className="space-y-5 text-sm">
          <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line bg-surface-subtle/60 p-3.5">
            <div className="space-y-0.5">
              <p className="text-xs text-ink-muted">{tr('Numer zamówienia', 'Order number')}</p>
              <p className="font-display font-bold text-ink">{detail.order.order_number}</p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Badge tone="outline">
                {paymentMethodLabel(detail.order.payment_method, locale)}
              </Badge>
              <Badge tone={detail.order.payment_status === 'paid' ? 'success' : 'neutral'}>
                {paymentStatusLabel(
                  detail.order.payment_status,
                  detail.order.total_minor,
                  locale,
                )}
              </Badge>
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="rounded-xl border border-line bg-canvas p-3.5">
              <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-ink-muted">
                {tr('Sprzedawca / Organizator', 'Seller / Organizer')}
              </p>
              <div className="mt-1.5 space-y-1 text-xs text-ink">
                {(detail.seller_names ?? []).length > 0 ? (
                  detail.seller_names?.map((seller) => (
                    <p key={seller} className="font-medium">
                      {seller}
                    </p>
                  ))
                ) : (
                  <p className="font-medium">Kursingo</p>
                )}
              </div>
            </div>

            {detail.invoice_details ? (
              <div className="rounded-xl border border-line bg-canvas p-3.5">
                <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-ink-muted">
                  {tr('Nabywca (Faktura)', 'Buyer (Invoice)')}
                </p>
                <div className="mt-1.5 space-y-0.5 text-xs text-ink">
                  <p className="font-semibold">{detail.invoice_details.buyer_name}</p>
                  {detail.invoice_details.tax_id ? (
                    <p className="text-ink-secondary">
                      NIP / VAT: {detail.invoice_details.tax_id}
                    </p>
                  ) : null}
                  <p className="text-ink-secondary">{detail.invoice_details.street}</p>
                  <p className="text-ink-secondary">
                    {detail.invoice_details.postal_code} {detail.invoice_details.city},{' '}
                    {detail.invoice_details.country_code}
                  </p>
                </div>
              </div>
            ) : null}
          </div>

          <div className="overflow-hidden rounded-xl border border-line">
            <table className="w-full text-left text-xs">
              <thead className="bg-surface-subtle text-ink-muted">
                <tr>
                  <th className="px-3.5 py-2.5 font-semibold">{tr('Pozycja', 'Item')}</th>
                  <th className="px-3.5 py-2.5 font-semibold">{tr('Uczestnik', 'Participant')}</th>
                  <th className="px-3.5 py-2.5 text-right font-semibold">{tr('Kwota', 'Amount')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {detail.lines.map((line, idx) => (
                  <tr key={idx}>
                    <td className="px-3.5 py-2.5">
                      <p className="font-semibold text-ink">{line.title}</p>
                      <p className="text-[11px] text-ink-muted">{line.subtitle}</p>
                    </td>
                    <td className="px-3.5 py-2.5 text-ink-secondary">
                      {line.participant_name ?? '—'}
                    </td>
                    <td className="px-3.5 py-2.5 text-right font-semibold tabular-nums text-ink">
                      {formatPriceMinor(line.price_minor, line.currency, locale)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <dl className="space-y-1.5 border-t border-line pt-3 text-xs">
            <div className="flex justify-between text-ink-secondary">
              <dt>{tr('Suma częściowa', 'Subtotal')}</dt>
              <dd className="tabular-nums">
                {formatPriceMinor(
                  detail.order.subtotal_minor ?? detail.order.total_minor,
                  detail.order.currency,
                  locale,
                )}
              </dd>
            </div>
            {(detail.order.sibling_discount_minor ?? 0) > 0 ? (
              <div className="flex justify-between text-success-600">
                <dt>{tr('Zniżka dla rodzeństwa', 'Sibling discount')}</dt>
                <dd className="font-semibold tabular-nums">
                  -
                  {formatPriceMinor(
                    detail.order.sibling_discount_minor ?? 0,
                    detail.order.currency,
                    locale,
                  )}
                </dd>
              </div>
            ) : null}
            {(detail.order.promo_discount_minor ?? 0) > 0 ? (
              <div className="flex justify-between text-success-600">
                <dt>
                  {tr('Kod / Voucher', 'Promo / Voucher')}
                  {detail.order.promo_code ? ` (${detail.order.promo_code})` : ''}
                </dt>
                <dd className="font-semibold tabular-nums">
                  -
                  {formatPriceMinor(
                    detail.order.promo_discount_minor ?? 0,
                    detail.order.currency,
                    locale,
                  )}
                </dd>
              </div>
            ) : null}
            <div className="flex items-baseline justify-between border-t border-line pt-2.5 text-sm font-bold text-ink">
              <dt>{tr('Razem brutto', 'Grand total')}</dt>
              <dd className="font-display text-lg tabular-nums">
                {formatPriceMinor(detail.order.total_minor, detail.order.currency, locale)}
              </dd>
            </div>
          </dl>
        </div>
      ) : null}
    </Modal>
  );
}
