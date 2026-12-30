'use client';

import { useEffect, useMemo, useState, type FormEvent } from 'react';
import Link from 'next/link';

import { Footer } from '@/components/Footer';
import { Navbar } from '@/components/Navbar';
import { OrderInvoiceModal } from '@/components/OrderInvoiceModal';
import { Badge } from '@/components/design-system/Badge';
import { LinkButton, composeButtonClasses } from '@/components/design-system/Button';
import { Card } from '@/components/design-system/Card';
import { Container } from '@/components/design-system/Layout';
import {
  IconArrowRight,
  IconCalendar,
  IconCheckCircle,
  IconCreditCard,
  IconMessage,
  IconShieldCheck,
  IconShoppingCart,
  IconSparkles,
  IconTrash,
  IconUsers,
  IconWallet,
  IconX,
} from '@/components/design-system/icons';
import { errorMessage, postJson } from '@/lib/api';
import { useCart } from '@/lib/cart';
import {
  cancellationPolicyLabel,
  formatDatetimeLocalPl,
  formatPriceMinor,
  formatTimeLocalPl,
  initialOf,
  paymentMethodLabel,
  paymentStatusLabel,
} from '@/lib/format';
import type {
  CheckoutQuoteRequest,
  CheckoutQuoteResponse,
  CheckoutRequest,
  CheckoutResponse,
  PaymentMethod,
} from '@/lib/types';
import { useAuth } from '@/providers/AuthProvider';
import { useLocale } from '@/providers/LocaleProvider';

const INPUT_CLS =
  'h-10 w-full rounded-[var(--radius-control)] border border-line-strong bg-surface px-3 text-sm text-ink placeholder:text-ink-muted focus:border-brand-500 focus-ring';

export default function CartPageClient() {
  const auth = useAuth();
  const { locale, tr } = useLocale();
  const cart = useCart();

  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('blik');
  const [blikCode, setBlikCode] = useState('');

  // Promo / Gift voucher
  const [promoInput, setPromoInput] = useState('');
  const [activePromoCode, setActivePromoCode] = useState<string | null>(null);
  const [quote, setQuote] = useState<CheckoutQuoteResponse | null>(null);
  const [quoteLoading, setQuoteLoading] = useState(false);

  // Legal consents
  const [acceptedTerms, setAcceptedTerms] = useState(false);
  const [guardianConsent, setGuardianConsent] = useState(false);

  // Invoice fields
  const [invoiceRequested, setInvoiceRequested] = useState(false);
  const [buyerName, setBuyerName] = useState('');
  const [taxId, setTaxId] = useState('');
  const [street, setStreet] = useState('');
  const [postalCode, setPostalCode] = useState('');
  const [city, setCity] = useState('');
  const [countryCode, setCountryCode] = useState('PL');

  const [submitting, setSubmitting] = useState(false);
  const [checkoutError, setCheckoutError] = useState<string | null>(null);
  const [completed, setCompleted] = useState<CheckoutResponse | null>(null);
  const [invoiceOrderId, setInvoiceOrderId] = useState<string | null>(null);

  const sessionItems = useMemo(
    () => cart.items.filter((i) => i.kind === 'session'),
    [cart.items],
  );
  const seriesItems = useMemo(
    () => cart.items.filter((i) => i.kind === 'series'),
    [cart.items],
  );
  const passItems = useMemo(
    () => cart.items.filter((i) => i.kind === 'pass'),
    [cart.items],
  );

  const hasPaidPass = useMemo(
    () => passItems.some((i) => i.priceMinor > 0),
    [passItems],
  );

  // If cart contains a paid pass and user had on_site selected, switch automatically to BLIK.
  useEffect(() => {
    if (hasPaidPass && paymentMethod === 'on_site') {
      setPaymentMethod('blik');
    }
  }, [hasPaidPass, paymentMethod]);

  const quotePayloadKey = useMemo(
    () =>
      JSON.stringify({
        s: sessionItems.map((i) => `${i.sessionId}:${i.participantId}`),
        c: seriesItems.map((i) => `${i.groupId}:${i.participantId}`),
        p: passItems.map((i) => `${i.passOfferId}:${i.participantId}`),
        promo: activePromoCode,
      }),
    [sessionItems, seriesItems, passItems, activePromoCode],
  );

  // Fetch authoritative server quote whenever cart or promo changes for logged-in users.
  useEffect(() => {
    if (!auth.isLoggedIn || !cart.mounted || cart.items.length === 0) {
      setQuote(null);
      return;
    }
    let cancelled = false;
    setQuoteLoading(true);
    const req: CheckoutQuoteRequest = {
      items: sessionItems.map((i) => ({
        session_id: i.sessionId,
        participant_id: i.participantId,
      })),
      series_enrollments: seriesItems.map((i) => ({
        group_id: i.groupId,
        participant_id: i.participantId,
      })),
      pass_purchases: passItems.map((i) => ({
        pass_offer_id: i.passOfferId ?? '',
        participant_id: i.participantId || null,
      })),
      promo_code: activePromoCode,
    };

    postJson<CheckoutQuoteRequest, CheckoutQuoteResponse>('/api/v1/bookings/quote', req)
      .then((res) => {
        if (!cancelled) setQuote(res);
      })
      .catch(() => {
        if (!cancelled) setQuote(null);
      })
      .finally(() => {
        if (!cancelled) setQuoteLoading(false);
      });

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [auth.isLoggedIn, cart.mounted, quotePayloadKey]);

  const displaySubtotalMinor = quote?.subtotal_minor ?? cart.totalMinor;
  const siblingDiscountMinor = quote?.sibling_discount_minor ?? 0;
  const promoDiscountMinor = quote?.promo_discount_minor ?? 0;
  const effectiveTotalMinor = quote?.total_minor ?? cart.totalMinor;
  const effectiveCurrency = quote?.currency ?? cart.currency;
  const requiresGuardianConsent = quote?.requires_guardian_consent ?? false;

  const isFreeOrder = effectiveTotalMinor === 0;
  const effectiveMethod: PaymentMethod = isFreeOrder
    ? promoDiscountMinor > 0
      ? 'voucher'
      : 'free'
    : paymentMethod;

  const applyPromoCode = () => {
    const cleaned = promoInput.trim().toUpperCase();
    if (!cleaned) return;
    setActivePromoCode(cleaned);
    setCheckoutError(null);
  };

  const clearPromoCode = () => {
    setActivePromoCode(null);
    setPromoInput('');
  };

  const onCheckout = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (submitting || cart.items.length === 0) return;
    setCheckoutError(null);

    if (!acceptedTerms) {
      setCheckoutError(
        tr(
          'Zaakceptuj Regulamin, Politykę prywatności i Politykę zwrotów przed złożeniem zamówienia.',
          'Please accept the Terms of Service, Privacy Policy, and Refund Policy before checking out.',
        ),
      );
      return;
    }

    if (requiresGuardianConsent && !guardianConsent) {
      setCheckoutError(
        tr(
          'Potwierdź zgodę opiekuna prawnego na udział nieletniego uczestnika w zajęciach.',
          'Please confirm legal guardian consent for the minor participant.',
        ),
      );
      return;
    }

    if (invoiceRequested) {
      if (!buyerName.trim() || !street.trim() || !postalCode.trim() || !city.trim()) {
        setCheckoutError(
          tr(
            'Uzupełnij wszystkie wymagane pola danych do faktury (nabywca, ulica, kod pocztowy, miasto).',
            'Please fill in all required invoice fields (buyer name, street, postal code, city).',
          ),
        );
        return;
      }
    }

    if (!isFreeOrder && paymentMethod === 'blik') {
      const digits = blikCode.replace(/\s+/g, '');
      if (!/^\d{6}$/.test(digits)) {
        setCheckoutError(
          tr(
            'Wpisz 6-cyfrowy kod BLIK (w trybie testowym dowolne 6 cyfr, np. 123456).',
            'Enter a 6-digit BLIK code (any 6 digits in sandbox mode, e.g. 123456).',
          ),
        );
        return;
      }
    }

    setSubmitting(true);
    try {
      const payload: CheckoutRequest = {
        items: sessionItems.map((item) => ({
          session_id: item.sessionId,
          participant_id: item.participantId,
        })),
        series_enrollments: seriesItems.map((item) => ({
          group_id: item.groupId,
          participant_id: item.participantId,
        })),
        pass_purchases: passItems.map((item) => ({
          pass_offer_id: item.passOfferId ?? '',
          participant_id: item.participantId || null,
        })),
        payment_method: effectiveMethod,
        expected_total_minor: effectiveTotalMinor,
        promo_code: quote?.applied_promo_code ?? null,
        accepted_terms: true,
        guardian_consent: requiresGuardianConsent ? guardianConsent : true,
        invoice_requested: invoiceRequested,
        invoice_details: invoiceRequested
          ? {
              buyer_name: buyerName.trim(),
              tax_id: taxId.trim() || null,
              street: street.trim(),
              postal_code: postalCode.trim(),
              city: city.trim(),
              country_code: countryCode.trim().toUpperCase() || 'PL',
            }
          : null,
      };
      const response = await postJson<CheckoutRequest, CheckoutResponse>(
        '/api/v1/bookings/checkout',
        payload,
      );
      cart.clear();
      setCompleted(response);
      if (response.redirect_url) {
        const trimmed = response.redirect_url.trim();
        let safe = trimmed.startsWith('/') && !trimmed.startsWith('//');
        if (!safe) {
          try {
            const parsed = new URL(trimmed);
            safe = parsed.protocol === 'https:';
          } catch {
            safe = false;
          }
        }
        if (safe) {
          window.location.assign(trimmed);
        }
      }
    } catch (err) {
      setCheckoutError(errorMessage(err));
    } finally {
      setSubmitting(false);
    }
  };

  const paymentOptions: Array<{
    id: PaymentMethod;
    title: string;
    subtitle: string;
    badge?: string;
    disabled?: boolean;
    icon: React.ReactNode;
  }> = [
    {
      id: 'blik',
      title: 'BLIK',
      subtitle: tr(
        'Szybka płatność kodem 6-cyfrowym',
        'Instant 6-digit mobile code payment',
      ),
      badge: tr('Najpopularniejsze', 'Popular'),
      icon: <IconWallet className="h-5 w-5 text-brand-600" />,
    },
    {
      id: 'card',
      title: tr('Karta płatnicza', 'Payment card'),
      subtitle: 'Visa / Mastercard / Apple Pay / Google Pay',
      icon: <IconCreditCard className="h-5 w-5 text-brand-600" />,
    },
    {
      id: 'transfer',
      title: tr('Szybki przelew online', 'Fast online transfer'),
      subtitle: tr(
        'Natychmiastowe potwierdzenie miejsca po opłaceniu',
        'Instant seat confirmation upon payment',
      ),
      icon: <IconShieldCheck className="h-5 w-5 text-brand-600" />,
    },
    {
      id: 'on_site',
      title: tr('Płatność na miejscu u organizatora', 'Pay on site to organizer'),
      subtitle: hasPaidPass
        ? tr(
            'Niedostępne przy zakupie karnetu (wymagana płatność online)',
            'Unavailable when purchasing a pass (online payment required)',
          )
        : tr(
            'Rezerwujesz miejsce teraz, płacisz bezpośrednio przed zajęciami',
            'Reserve your spot now and pay before the session starts',
          ),
      disabled: hasPaidPass,
      icon: <IconUsers className="h-5 w-5 text-ink-secondary" />,
    },
  ];

  return (
    <div className="min-h-screen flex flex-col bg-canvas">
      <Navbar />
      <main className="flex-1 py-8 sm:py-10">
        <Container>
          {completed ? (
            <Card padding="lg" className="mx-auto max-w-2xl space-y-6">
              <div className="flex flex-col items-center text-center">
                <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-success-50 text-success-600">
                  <IconCheckCircle className="h-8 w-8" />
                </div>
                <div className="mt-3 flex flex-wrap justify-center gap-2">
                  <Badge tone="success">
                    {paymentStatusLabel(
                      completed.order.payment_status,
                      completed.order.total_minor,
                      locale,
                    )}
                  </Badge>
                  {completed.order.invoice_number ? (
                    <Badge tone="brand">{completed.order.invoice_number}</Badge>
                  ) : null}
                </div>
                <h1 className="mt-2 font-display text-2xl font-bold tracking-[-0.025em] text-ink sm:text-3xl">
                  {tr('Zamówienie potwierdzone!', 'Order confirmed!')}
                </h1>
                <p className="mt-1.5 text-sm text-ink-secondary">
                  {tr(
                    `Numer zamówienia: ${completed.order.order_number} · Metoda: ${paymentMethodLabel(completed.order.payment_method, 'pl')}`,
                    `Order number: ${completed.order.order_number} · Method: ${paymentMethodLabel(completed.order.payment_method, 'en')}`,
                  )}
                </p>
              </div>

              {(completed.passes?.length ?? 0) > 0 ? (
                <div className="space-y-2 rounded-xl border border-brand-500/25 bg-brand-50/40 p-4 dark:bg-brand-500/10">
                  <p className="text-xs font-semibold uppercase tracking-[0.06em] text-brand-600">
                    {tr('Aktywowane karnety', 'Activated passes')}
                  </p>
                  {(completed.passes ?? []).map((pass) => (
                    <div
                      key={pass.id}
                      className="flex items-center justify-between gap-3 text-sm"
                    >
                      <div>
                        <p className="font-semibold text-ink">{pass.name}</p>
                        <p className="text-xs text-ink-secondary">
                          {pass.organizer_name} ·{' '}
                          {pass.pass_kind === 'unlimited'
                            ? 'OPEN'
                            : tr(
                                `${pass.remaining_credits ?? 0} wejść`,
                                `${pass.remaining_credits ?? 0} credits`,
                              )}
                        </p>
                      </div>
                      <LinkButton href="/konto#karnety" variant="soft" size="sm">
                        {tr('Moje karnety', 'My passes')}
                      </LinkButton>
                    </div>
                  ))}
                </div>
              ) : null}

              {completed.bookings.length > 0 ? (
                <div className="divide-y divide-line rounded-xl border border-line bg-surface-subtle/40">
                  {completed.bookings.map((booking) => {
                    const chatId = booking.group_chat_thread_id || booking.chat_thread_id;
                    return (
                      <div
                        key={booking.id}
                        className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between"
                      >
                        <div className="min-w-0">
                          <Link
                            href={`/zajecia/${booking.activity_slug}`}
                            className="font-display text-sm font-semibold text-ink hover:text-brand-600"
                          >
                            {booking.activity_title}
                          </Link>
                          <p className="mt-0.5 text-xs text-ink-secondary">
                            {booking.group_name} ·{' '}
                            {formatDatetimeLocalPl(booking.session_starts_at, locale)} –{' '}
                            {formatTimeLocalPl(booking.session_ends_at)}
                          </p>
                          <p className="mt-0.5 text-xs text-ink-muted">
                            {tr('Uczestnik:', 'Participant:')} {booking.participant_name}
                          </p>
                        </div>
                        <div className="flex shrink-0 items-center gap-2.5">
                          <span className="font-display text-sm font-bold tabular-nums text-ink">
                            {formatPriceMinor(booking.price_minor, booking.currency, locale)}
                          </span>
                          {chatId ? (
                            <Link
                              href={`/wiadomosci?watek=${chatId}`}
                              className={composeButtonClasses('soft', 'sm', false, 'h-8 px-3 text-xs')}
                            >
                              <IconMessage className="h-3.5 w-3.5" />
                              {tr('Czat grupy', 'Group chat')}
                            </Link>
                          ) : null}
                        </div>
                      </div>
                    );
                  })}
                </div>
              ) : null}

              <dl className="space-y-1.5 border-t border-line pt-4 text-sm">
                {(completed.order.sibling_discount_minor ?? 0) > 0 ? (
                  <div className="flex justify-between text-xs text-success-600">
                    <dt>{tr('Zniżka dla rodzeństwa', 'Sibling discount')}</dt>
                    <dd className="font-semibold tabular-nums">
                      -
                      {formatPriceMinor(
                        completed.order.sibling_discount_minor ?? 0,
                        completed.order.currency,
                        locale,
                      )}
                    </dd>
                  </div>
                ) : null}
                {(completed.order.promo_discount_minor ?? 0) > 0 ? (
                  <div className="flex justify-between text-xs text-success-600">
                    <dt>
                      {tr('Kod rabatowy / Voucher', 'Promo / Voucher')}{' '}
                      {completed.order.promo_code ? `(${completed.order.promo_code})` : ''}
                    </dt>
                    <dd className="font-semibold tabular-nums">
                      -
                      {formatPriceMinor(
                        completed.order.promo_discount_minor ?? 0,
                        completed.order.currency,
                        locale,
                      )}
                    </dd>
                  </div>
                ) : null}
                <div className="flex items-center justify-between pt-1">
                  <dt className="font-medium text-ink-secondary">
                    {tr('Suma zamówienia', 'Order total')}
                  </dt>
                  <dd className="font-display text-xl font-bold tabular-nums text-ink">
                    {formatPriceMinor(
                      completed.order.total_minor,
                      completed.order.currency,
                      locale,
                    )}
                  </dd>
                </div>
              </dl>

              <div className="flex flex-col gap-2.5 sm:flex-row sm:justify-between">
                <button
                  type="button"
                  onClick={() => setInvoiceOrderId(completed.order.id)}
                  className={composeButtonClasses('secondary', 'md', false)}
                >
                  {completed.order.invoice_requested
                    ? tr('Zobacz i wydrukuj fakturę', 'View & print invoice')
                    : tr('Zobacz potwierdzenie / rachunek', 'View receipt')}
                </button>
                <div className="flex flex-col gap-2.5 sm:flex-row">
                  <LinkButton href="/szukaj" variant="secondary" size="md">
                    {tr('Szukaj kolejnych zajęć', 'Browse more')}
                  </LinkButton>
                  <LinkButton
                    href={completed.bookings.length > 0 ? '/konto' : '/konto#karnety'}
                    variant="primary"
                    size="md"
                  >
                    {tr('Przejdź do konta', 'Go to my account')}
                  </LinkButton>
                </div>
              </div>
            </Card>
          ) : (
            <div className="space-y-6">
              <div className="flex flex-wrap items-end justify-between gap-3">
                <div>
                  <p className="text-xs font-semibold uppercase tracking-[0.08em] text-brand-600">
                    {tr('Podsumowanie i płatność', 'Summary & payment')}
                  </p>
                  <h1 className="mt-1 font-display text-2xl font-bold tracking-[-0.025em] text-ink sm:text-3xl">
                    {tr('Twój koszyk', 'Your cart')}
                  </h1>
                </div>
                {cart.items.length > 0 ? (
                  <button
                    type="button"
                    onClick={() => cart.clear()}
                    className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium text-ink-muted transition-colors hover:bg-danger-50 hover:text-danger-600 cursor-pointer"
                  >
                    <IconTrash className="h-3.5 w-3.5" />
                    {tr('Wyczyść koszyk', 'Clear cart')}
                  </button>
                ) : null}
              </div>

              {!cart.mounted ? (
                <div className="h-56 animate-pulse rounded-[var(--radius-card)] bg-surface" />
              ) : cart.items.length === 0 ? (
                <Card padding="lg" className="mx-auto max-w-lg text-center">
                  <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-brand-100 text-brand-600">
                    <IconShoppingCart className="h-6 w-6" />
                  </div>
                  <h2 className="mt-4 font-display text-lg font-semibold text-ink">
                    {tr('Twój koszyk jest pusty', 'Your cart is empty')}
                  </h2>
                  <p className="mx-auto mt-1.5 max-w-sm text-sm text-ink-secondary">
                    {tr(
                      'Wybierz zajęcia, cały cykl lub karnet i dodaj je do koszyka, aby opłacić kilka zapisów jednocześnie (ze zniżką dla rodzeństwa lub kodem rabatowym).',
                      'Choose sessions, full cycles, or passes to add to your cart and pay together with sibling discounts or promo codes.',
                    )}
                  </p>
                  <div className="mt-5 flex justify-center">
                    <LinkButton href="/szukaj" variant="primary" size="md">
                      {tr('Przeglądaj zajęcia', 'Browse activities')}
                    </LinkButton>
                  </div>
                </Card>
              ) : (
                <form
                  onSubmit={onCheckout}
                  className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_24rem] lg:items-start"
                >
                  <div className="space-y-6">
                    {/* Cart items */}
                    <Card padding="md" className="space-y-4">
                      <div className="flex items-center justify-between">
                        <h2 className="font-display text-base font-semibold text-ink">
                          {tr('Wybrane pozycje', 'Selected items')} ({cart.count})
                        </h2>
                        <Link
                          href="/szukaj"
                          className="inline-flex items-center gap-1 text-xs font-medium text-brand-600 hover:underline"
                        >
                          {tr('Dodaj kolejne', 'Add more')}
                          <IconArrowRight className="h-3.5 w-3.5" />
                        </Link>
                      </div>

                      <div className="divide-y divide-line">
                        {cart.items.map((item) => {
                          const href = item.activitySlug
                            ? `/zajecia/${item.activitySlug}`
                            : `/organizator/${item.organizerSlug}`;
                          return (
                            <div
                              key={item.key}
                              className="flex flex-col gap-3 py-4 first:pt-0 last:pb-0 sm:flex-row sm:items-center"
                            >
                              <Link
                                href={href}
                                className="relative block h-20 w-full shrink-0 overflow-hidden rounded-xl bg-brand-100 sm:h-18 sm:w-26"
                              >
                                {item.coverImageUrl ? (
                                  // eslint-disable-next-line @next/next/no-img-element
                                  <img
                                    src={item.coverImageUrl}
                                    alt={item.activityTitle}
                                    loading="lazy"
                                    className="h-full w-full object-cover"
                                  />
                                ) : (
                                  <div className="flex h-full w-full items-center justify-center font-display text-lg font-bold text-brand-700">
                                    {item.kind === 'pass' ? (
                                      <IconSparkles className="h-6 w-6" />
                                    ) : (
                                      initialOf(item.activityTitle)
                                    )}
                                  </div>
                                )}
                              </Link>

                              <div className="min-w-0 flex-1">
                                <div className="flex items-start justify-between gap-2">
                                  <div className="min-w-0">
                                    <div className="flex flex-wrap items-center gap-1.5">
                                      <p className="text-xs text-ink-muted">
                                        {item.organizerName}
                                      </p>
                                      {item.kind === 'series' ? (
                                        <Badge tone="brand" className="text-[10px]">
                                          {tr(
                                            `Cały cykl (${item.sessionsCount ?? 0})`,
                                            `Full cycle (${item.sessionsCount ?? 0})`,
                                          )}
                                        </Badge>
                                      ) : item.kind === 'pass' ? (
                                        <Badge tone="success" className="text-[10px]">
                                          {tr('Karnet', 'Pass')}
                                        </Badge>
                                      ) : null}
                                    </div>
                                    <Link
                                      href={href}
                                      className="block truncate font-display text-sm font-semibold text-ink hover:text-brand-600"
                                    >
                                      {item.activityTitle}
                                    </Link>
                                  </div>
                                  <p className="shrink-0 font-display text-base font-bold tabular-nums text-ink">
                                    {formatPriceMinor(item.priceMinor, item.currency, locale)}
                                  </p>
                                </div>

                                <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-xs text-ink-secondary">
                                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
                                    {item.kind === 'session' ? (
                                      <span className="inline-flex items-center gap-1">
                                        <IconCalendar className="h-3.5 w-3.5 text-ink-muted" />
                                        {formatDatetimeLocalPl(item.sessionStartsAt, locale)} –{' '}
                                        {formatTimeLocalPl(item.sessionEndsAt)}
                                      </span>
                                    ) : item.kind === 'pass' ? (
                                      <span>{item.passSummary}</span>
                                    ) : null}
                                    {item.participantName ? (
                                      <span className="inline-flex items-center gap-1">
                                        <IconUsers className="h-3.5 w-3.5 text-ink-muted" />
                                        {item.participantName}
                                      </span>
                                    ) : null}
                                    {item.groupName ? (
                                      <span className="rounded bg-surface-subtle px-1.5 py-0.5 text-[11px] font-medium">
                                        {item.groupName}
                                      </span>
                                    ) : null}
                                  </div>

                                  <button
                                    type="button"
                                    onClick={() => cart.removeItem(item.key)}
                                    aria-label={tr('Usuń z koszyka', 'Remove from cart')}
                                    className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-medium text-ink-muted transition-colors hover:bg-danger-50 hover:text-danger-600 cursor-pointer"
                                  >
                                    <IconTrash className="h-3.5 w-3.5" />
                                    {tr('Usuń', 'Remove')}
                                  </button>
                                </div>

                                {item.cancellationPolicy ? (
                                  <p className="mt-1.5 text-[11px] text-ink-muted">
                                    {cancellationPolicyLabel(
                                      item.cancellationPolicy,
                                      item.freeCancellationHours,
                                      locale,
                                    )}
                                  </p>
                                ) : null}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </Card>

                    {/* Payment method selection */}
                    <Card padding="md" className="space-y-4">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <h2 className="font-display text-base font-semibold text-ink">
                          {tr('Metoda płatności', 'Payment method')}
                        </h2>
                        {!isFreeOrder ? (
                          <Badge tone="brand">
                            {tr('Sandbox (gotowe pod uPay)', 'Sandbox (uPay-ready)')}
                          </Badge>
                        ) : null}
                      </div>

                      {isFreeOrder ? (
                        <div className="rounded-xl border border-success-600/25 bg-success-50/70 p-4 text-xs text-success-600">
                          {promoDiscountMinor > 0
                            ? tr(
                                'Kod rabatowy lub voucher w pełni pokrywa wartość tego zamówienia (0 zł do dopłaty).',
                                'Your promo code or gift voucher covers the full order total (0 PLN due).',
                              )
                            : tr(
                                'Wszystkie wybrane zajęcia są bezpłatne — potwierdzimy Twoje miejsce bez pobierania opłaty.',
                                'All selected sessions are free — your spots will be confirmed with no charge.',
                              )}
                        </div>
                      ) : (
                        <>
                          <div className="grid gap-2.5 sm:grid-cols-2">
                            {paymentOptions.map((opt) => {
                              const selected = paymentMethod === opt.id;
                              return (
                                <button
                                  key={opt.id}
                                  type="button"
                                  role="radio"
                                  disabled={opt.disabled}
                                  aria-checked={selected}
                                  onClick={() => {
                                    if (opt.disabled) return;
                                    setPaymentMethod(opt.id);
                                    setCheckoutError(null);
                                  }}
                                  className={`flex items-start gap-3 rounded-xl border p-3.5 text-left transition-all focus-ring ${
                                    opt.disabled
                                      ? 'cursor-not-allowed border-line bg-surface-subtle/50 opacity-60'
                                      : selected
                                        ? 'cursor-pointer border-brand-500 bg-brand-50/60 shadow-xs dark:bg-brand-500/10'
                                        : 'cursor-pointer border-line bg-surface hover:border-brand-300'
                                  }`}
                                >
                                  <div className="mt-0.5 shrink-0">{opt.icon}</div>
                                  <div className="min-w-0 flex-1">
                                    <div className="flex flex-wrap items-center gap-1.5">
                                      <span className="text-sm font-semibold text-ink">
                                        {opt.title}
                                      </span>
                                      {opt.badge ? (
                                        <span className="rounded-full bg-brand-100 px-2 py-0.5 text-[10px] font-semibold text-brand-700">
                                          {opt.badge}
                                        </span>
                                      ) : null}
                                    </div>
                                    <p className="mt-0.5 text-xs leading-relaxed text-ink-secondary">
                                      {opt.subtitle}
                                    </p>
                                  </div>
                                </button>
                              );
                            })}
                          </div>

                          {paymentMethod === 'blik' ? (
                            <div className="rounded-xl border border-line bg-surface-subtle/60 p-4 space-y-2">
                              <label
                                htmlFor="blik-code-input"
                                className="block text-xs font-semibold text-ink"
                              >
                                {tr('Kod BLIK (6 cyfr)', 'BLIK code (6 digits)')}
                              </label>
                              <div className="flex flex-wrap items-center gap-3">
                                <input
                                  id="blik-code-input"
                                  type="text"
                                  inputMode="numeric"
                                  maxLength={7}
                                  value={blikCode}
                                  onChange={(e) => setBlikCode(e.target.value)}
                                  placeholder="123 456"
                                  className="h-10 w-36 rounded-[var(--radius-control)] border border-line-strong bg-surface px-3 text-center font-display text-base font-bold tracking-widest text-ink placeholder:text-ink-muted focus:border-brand-500 focus-ring"
                                />
                                <span className="text-xs text-ink-muted">
                                  {tr(
                                    'Tryb testowy: wpisz dowolne 6 cyfr (np. 123456).',
                                    'Sandbox mode: enter any 6 digits (e.g. 123456).',
                                  )}
                                </span>
                              </div>
                            </div>
                          ) : null}
                        </>
                      )}
                    </Card>

                    {/* Invoice details (optional) */}
                    <Card padding="md" className="space-y-4">
                      <label className="flex items-center gap-2.5 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={invoiceRequested}
                          onChange={(e) => setInvoiceRequested(e.target.checked)}
                          className="h-4 w-4 accent-brand-500"
                        />
                        <div>
                          <span className="text-sm font-semibold text-ink">
                            {tr('Chcę otrzymać fakturę (NIP / dane firmy)', 'I want an invoice (Tax ID / company details)')}
                          </span>
                          <p className="text-xs text-ink-muted">
                            {tr(
                              'Faktura będzie dostępna do wydruku/PDF od razu po złożeniu zamówienia.',
                              'A printable/PDF invoice will be generated immediately after checkout.',
                            )}
                          </p>
                        </div>
                      </label>

                      {invoiceRequested ? (
                        <div className="grid gap-3 border-t border-line pt-4 sm:grid-cols-2">
                          <div className="sm:col-span-2">
                            <label className="mb-1 block text-xs font-medium text-ink-secondary">
                              {tr('Nazwa firmy lub imię i nazwisko *', 'Company or buyer name *')}
                            </label>
                            <input
                              type="text"
                              value={buyerName}
                              onChange={(e) => setBuyerName(e.target.value)}
                              placeholder={tr('np. Studio Kreatywne Sp. z o.o.', 'e.g. Creative Studio LLC')}
                              className={INPUT_CLS}
                            />
                          </div>
                          <div>
                            <label className="mb-1 block text-xs font-medium text-ink-secondary">
                              {tr('NIP / VAT UE (opcjonalnie)', 'Tax ID / EU VAT (optional)')}
                            </label>
                            <input
                              type="text"
                              value={taxId}
                              onChange={(e) => setTaxId(e.target.value)}
                              placeholder="526-104-08-28"
                              className={INPUT_CLS}
                            />
                          </div>
                          <div>
                            <label className="mb-1 block text-xs font-medium text-ink-secondary">
                              {tr('Kraj *', 'Country *')}
                            </label>
                            <input
                              type="text"
                              maxLength={2}
                              value={countryCode}
                              onChange={(e) => setCountryCode(e.target.value.toUpperCase())}
                              className={INPUT_CLS}
                            />
                          </div>
                          <div className="sm:col-span-2">
                            <label className="mb-1 block text-xs font-medium text-ink-secondary">
                              {tr('Ulica i numer *', 'Street & number *')}
                            </label>
                            <input
                              type="text"
                              value={street}
                              onChange={(e) => setStreet(e.target.value)}
                              placeholder={tr('ul. Przykładowa 12/4', '12 Example Street')}
                              className={INPUT_CLS}
                            />
                          </div>
                          <div>
                            <label className="mb-1 block text-xs font-medium text-ink-secondary">
                              {tr('Kod pocztowy *', 'Postal code *')}
                            </label>
                            <input
                              type="text"
                              value={postalCode}
                              onChange={(e) => setPostalCode(e.target.value)}
                              placeholder="00-001"
                              className={INPUT_CLS}
                            />
                          </div>
                          <div>
                            <label className="mb-1 block text-xs font-medium text-ink-secondary">
                              {tr('Miasto *', 'City *')}
                            </label>
                            <input
                              type="text"
                              value={city}
                              onChange={(e) => setCity(e.target.value)}
                              placeholder={tr('Warszawa', 'Warsaw')}
                              className={INPUT_CLS}
                            />
                          </div>
                        </div>
                      ) : null}
                    </Card>
                  </div>

                  {/* Summary sidebar */}
                  <aside className="lg:sticky lg:top-20">
                    <Card padding="md" className="space-y-4">
                      <h2 className="font-display text-base font-semibold text-ink">
                        {tr('Podsumowanie zamówienia', 'Order summary')}
                      </h2>

                      {/* Promo code & gift voucher */}
                      {auth.isLoggedIn ? (
                        <div className="space-y-2 rounded-xl border border-line bg-surface-subtle/50 p-3">
                          <label
                            htmlFor="cart-promo-input"
                            className="block text-xs font-semibold text-ink"
                          >
                            {tr('Kod rabatowy lub voucher podarunkowy', 'Promo code or gift voucher')}
                          </label>
                          {quote?.applied_promo_code ? (
                            <div className="flex items-center justify-between gap-2 rounded-lg border border-success-600/30 bg-success-50/70 px-3 py-2 text-xs text-success-600">
                              <div className="min-w-0">
                                <p className="font-bold">{quote.applied_promo_code}</p>
                                {quote.applied_promo_label ? (
                                  <p className="text-[11px]">{quote.applied_promo_label}</p>
                                ) : null}
                              </div>
                              <button
                                type="button"
                                onClick={clearPromoCode}
                                aria-label={tr('Usuń kod', 'Remove code')}
                                className="rounded p-1 hover:bg-black/10 cursor-pointer"
                              >
                                <IconX className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          ) : (
                            <div className="flex gap-2">
                              <input
                                id="cart-promo-input"
                                type="text"
                                value={promoInput}
                                onChange={(e) => setPromoInput(e.target.value.toUpperCase())}
                                placeholder={tr('np. WIOSNA15', 'e.g. SPRING15')}
                                className="h-9 flex-1 rounded-[var(--radius-control)] border border-line-strong bg-surface px-2.5 text-xs uppercase text-ink placeholder:text-ink-muted focus:border-brand-500 focus-ring"
                              />
                              <button
                                type="button"
                                disabled={!promoInput.trim() || quoteLoading}
                                onClick={applyPromoCode}
                                className={composeButtonClasses('secondary', 'sm', false, 'h-9 px-3 text-xs')}
                              >
                                {tr('Zastosuj', 'Apply')}
                              </button>
                            </div>
                          )}
                          {quote?.promo_error ? (
                            <p className="text-[11px] font-medium text-danger-600">
                              {quote.promo_error}
                            </p>
                          ) : null}
                        </div>
                      ) : null}

                      <dl className="space-y-2 text-sm">
                        <div className="flex items-center justify-between text-ink-secondary">
                          <dt>{tr('Suma częściowa', 'Subtotal')}</dt>
                          <dd className="font-medium tabular-nums text-ink">
                            {formatPriceMinor(displaySubtotalMinor, effectiveCurrency, locale)}
                          </dd>
                        </div>
                        {siblingDiscountMinor > 0 ? (
                          <div className="flex items-center justify-between text-xs text-success-600">
                            <dt>{tr('Zniżka dla rodzeństwa', 'Sibling discount')}</dt>
                            <dd className="font-semibold tabular-nums">
                              -{formatPriceMinor(siblingDiscountMinor, effectiveCurrency, locale)}
                            </dd>
                          </div>
                        ) : null}
                        {promoDiscountMinor > 0 ? (
                          <div className="flex items-center justify-between text-xs text-success-600">
                            <dt>{tr('Kod / Voucher', 'Promo / Voucher')}</dt>
                            <dd className="font-semibold tabular-nums">
                              -{formatPriceMinor(promoDiscountMinor, effectiveCurrency, locale)}
                            </dd>
                          </div>
                        ) : null}
                        <div className="flex items-center justify-between text-ink-secondary">
                          <dt>{tr('Metoda płatności', 'Payment method')}</dt>
                          <dd className="font-medium text-ink">
                            {paymentMethodLabel(effectiveMethod, locale)}
                          </dd>
                        </div>
                        <div className="flex items-baseline justify-between border-t border-line pt-3">
                          <dt className="font-semibold text-ink">
                            {tr('Do zapłaty', 'Total')}
                          </dt>
                          <dd className="font-display text-2xl font-bold tabular-nums text-ink">
                            {formatPriceMinor(effectiveTotalMinor, effectiveCurrency, locale)}
                          </dd>
                        </div>
                      </dl>

                      {/* Legal consents */}
                      <div className="space-y-2.5 border-t border-line pt-3 text-xs">
                        <label className="flex items-start gap-2 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={acceptedTerms}
                            onChange={(e) => setAcceptedTerms(e.target.checked)}
                            className="mt-0.5 h-4 w-4 shrink-0 accent-brand-500"
                          />
                          <span className="leading-relaxed text-ink-secondary">
                            {tr('Akceptuję ', 'I accept the ')}
                            <Link href="/regulamin" target="_blank" className="text-brand-600 hover:underline">
                              {tr('Regulamin', 'Terms')}
                            </Link>
                            {', '}
                            <Link
                              href="/polityka-prywatnosci"
                              target="_blank"
                              className="text-brand-600 hover:underline"
                            >
                              {tr('Politykę prywatności', 'Privacy Policy')}
                            </Link>
                            {tr(' oraz ', ' and ')}
                            <Link
                              href="/polityka-zwrotow"
                              target="_blank"
                              className="text-brand-600 hover:underline"
                            >
                              {tr('Politykę zwrotów', 'Refund Policy')}
                            </Link>
                            .
                          </span>
                        </label>

                        {requiresGuardianConsent ? (
                          <label className="flex items-start gap-2 rounded-lg border border-brand-500/25 bg-brand-50/40 p-2.5 cursor-pointer dark:bg-brand-500/10">
                            <input
                              type="checkbox"
                              checked={guardianConsent}
                              onChange={(e) => setGuardianConsent(e.target.checked)}
                              className="mt-0.5 h-4 w-4 shrink-0 accent-brand-500"
                            />
                            <span className="leading-relaxed text-ink">
                              {tr(
                                'Potwierdzam, że jestem rodzicem lub opiekunem prawnym zapisywanego dziecka i wyrażam zgodę na jego udział w zajęciach.',
                                'I confirm I am the parent or legal guardian of the minor participant and consent to their participation.',
                              )}
                            </span>
                          </label>
                        ) : null}
                      </div>

                      {checkoutError ? (
                        <div
                          role="alert"
                          className="rounded-[var(--radius-control)] border border-danger-600/20 bg-danger-50 px-3 py-2.5 text-xs font-medium text-danger-600"
                        >
                          {checkoutError}
                        </div>
                      ) : null}

                      {!auth.loaded ? (
                        <div className="h-10 animate-pulse rounded-[var(--radius-control)] bg-surface-subtle" />
                      ) : !auth.isLoggedIn ? (
                        <div className="space-y-2">
                          <p className="text-xs text-ink-secondary">
                            {tr(
                              'Zaloguj się, aby naliczyć zniżki i sfinalizować zamówienie.',
                              'Log in to apply discounts and complete your order.',
                            )}
                          </p>
                          <LinkButton href="/logowanie" variant="primary" size="md" fullWidth>
                            {tr('Zaloguj się, aby opłacić', 'Log in to checkout')}
                          </LinkButton>
                        </div>
                      ) : (
                        <button
                          type="submit"
                          disabled={submitting || quoteLoading}
                          className={composeButtonClasses('primary', 'md', true)}
                        >
                          {submitting
                            ? tr('Przetwarzanie...', 'Processing...')
                            : isFreeOrder || effectiveMethod === 'on_site'
                              ? tr('Potwierdź zamówienie', 'Confirm order')
                              : tr(
                                  `Opłać i potwierdź (${formatPriceMinor(effectiveTotalMinor, effectiveCurrency, locale)})`,
                                  `Pay & confirm (${formatPriceMinor(effectiveTotalMinor, effectiveCurrency, locale)})`,
                                )}
                        </button>
                      )}
                    </Card>
                  </aside>
                </form>
              )}
            </div>
          )}
        </Container>
      </main>
      <Footer />

      <OrderInvoiceModal
        orderId={invoiceOrderId}
        onClose={() => setInvoiceOrderId(null)}
      />
    </div>
  );
}
