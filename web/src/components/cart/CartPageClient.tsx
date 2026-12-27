'use client';

import { useState, type FormEvent } from 'react';
import Link from 'next/link';

import { Footer } from '@/components/Footer';
import { Navbar } from '@/components/Navbar';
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
  IconTrash,
  IconUsers,
  IconWallet,
} from '@/components/design-system/icons';
import { errorMessage, postJson } from '@/lib/api';
import { useCart } from '@/lib/cart';
import {
  formatDatetimeLocalPl,
  formatPriceMinor,
  formatTimeLocalPl,
  initialOf,
  paymentMethodLabel,
  paymentStatusLabel,
} from '@/lib/format';
import type {
  CheckoutRequest,
  CheckoutResponse,
  PaymentMethod,
} from '@/lib/types';
import { useAuth } from '@/providers/AuthProvider';
import { useLocale } from '@/providers/LocaleProvider';

export default function CartPageClient() {
  const auth = useAuth();
  const { locale, tr } = useLocale();
  const cart = useCart();

  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('blik');
  const [blikCode, setBlikCode] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [checkoutError, setCheckoutError] = useState<string | null>(null);
  const [completed, setCompleted] = useState<CheckoutResponse | null>(null);

  const isFreeOrder = cart.totalMinor === 0;
  const effectiveMethod: PaymentMethod = isFreeOrder ? 'free' : paymentMethod;

  const onCheckout = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (submitting || cart.items.length === 0) return;
    setCheckoutError(null);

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
        items: cart.items.map((item) => ({
          session_id: item.sessionId,
          participant_id: item.participantId,
        })),
        payment_method: effectiveMethod,
        expected_total_minor: cart.totalMinor,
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
      subtitle: tr(
        'Rezerwujesz miejsce teraz, płacisz bezpośrednio przed zajęciami',
        'Reserve your spot now and pay before the session starts',
      ),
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
                <Badge tone="success" className="mt-3">
                  {paymentStatusLabel(
                    completed.order.payment_status,
                    completed.order.total_minor,
                    locale,
                  )}
                </Badge>
                <h1 className="mt-2 font-display text-2xl font-bold tracking-[-0.025em] text-ink sm:text-3xl">
                  {tr('Rezerwacja potwierdzona!', 'Booking confirmed!')}
                </h1>
                <p className="mt-1.5 text-sm text-ink-secondary">
                  {tr(
                    `Numer zamówienia: ${completed.order.order_number} · Metoda: ${paymentMethodLabel(completed.order.payment_method, 'pl')}`,
                    `Order number: ${completed.order.order_number} · Method: ${paymentMethodLabel(completed.order.payment_method, 'en')}`,
                  )}
                </p>
              </div>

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

              <div className="flex items-center justify-between border-t border-line pt-4">
                <span className="text-sm font-medium text-ink-secondary">
                  {tr('Suma zamówienia', 'Order total')}
                </span>
                <span className="font-display text-xl font-bold tabular-nums text-ink">
                  {formatPriceMinor(
                    completed.order.total_minor,
                    completed.order.currency,
                    locale,
                  )}
                </span>
              </div>

              <div className="flex flex-col gap-2.5 sm:flex-row sm:justify-end">
                <LinkButton href="/szukaj" variant="secondary" size="md">
                  {tr('Szukaj kolejnych zajęć', 'Browse more activities')}
                </LinkButton>
                <LinkButton href="/konto" variant="primary" size="md">
                  {tr('Przejdź do moich rezerwacji', 'Go to my bookings')}
                </LinkButton>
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
                      'Wybierz zajęcia, termin oraz uczestnika i dodaj je do koszyka, aby opłacić kilka zapisów jednocześnie.',
                      'Choose an activity, session, and participant to add them to your cart and pay for multiple bookings at once.',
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
                  className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_23rem] lg:items-start"
                >
                  <div className="space-y-6">
                    {/* Cart items */}
                    <Card padding="md" className="space-y-4">
                      <div className="flex items-center justify-between">
                        <h2 className="font-display text-base font-semibold text-ink">
                          {tr('Wybrane terminy', 'Selected sessions')} ({cart.count})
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
                        {cart.items.map((item) => (
                          <div
                            key={item.key}
                            className="flex flex-col gap-3 py-4 first:pt-0 last:pb-0 sm:flex-row sm:items-center"
                          >
                            <Link
                              href={`/zajecia/${item.activitySlug}`}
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
                                  {initialOf(item.activityTitle)}
                                </div>
                              )}
                            </Link>

                            <div className="min-w-0 flex-1">
                              <div className="flex items-start justify-between gap-2">
                                <div className="min-w-0">
                                  <p className="text-xs text-ink-muted">
                                    {item.organizerName}
                                  </p>
                                  <Link
                                    href={`/zajecia/${item.activitySlug}`}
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
                                  <span className="inline-flex items-center gap-1">
                                    <IconCalendar className="h-3.5 w-3.5 text-ink-muted" />
                                    {formatDatetimeLocalPl(item.sessionStartsAt, locale)} –{' '}
                                    {formatTimeLocalPl(item.sessionEndsAt)}
                                  </span>
                                  <span className="inline-flex items-center gap-1">
                                    <IconUsers className="h-3.5 w-3.5 text-ink-muted" />
                                    {item.participantName}
                                  </span>
                                  <span className="rounded bg-surface-subtle px-1.5 py-0.5 text-[11px] font-medium">
                                    {item.groupName}
                                  </span>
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
                            </div>
                          </div>
                        ))}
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
                          {tr(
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
                                  aria-checked={selected}
                                  onClick={() => {
                                    setPaymentMethod(opt.id);
                                    setCheckoutError(null);
                                  }}
                                  className={`flex items-start gap-3 rounded-xl border p-3.5 text-left transition-all cursor-pointer focus-ring ${
                                    selected
                                      ? 'border-brand-500 bg-brand-50/60 shadow-xs dark:bg-brand-500/10'
                                      : 'border-line bg-surface hover:border-brand-300'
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
                                    'Tryb testowy: wpisz dowolne 6 cyfr (np. 123456). Docelowa bramka uPay zostanie podpięta tutaj.',
                                    'Sandbox mode: enter any 6 digits (e.g. 123456). Target uPay gateway will hook in here.',
                                  )}
                                </span>
                              </div>
                            </div>
                          ) : paymentMethod !== 'on_site' ? (
                            <p className="rounded-xl border border-line bg-surface-subtle/60 px-3.5 py-2.5 text-xs text-ink-secondary">
                              {tr(
                                'Płatność online działa obecnie w trybie symulacji (gotowa architektura pod bramkę uPay) — kliknięcie przycisku od razu opłaci i potwierdzi rezerwacje.',
                                'Online payment currently runs in simulation mode (uPay-ready architecture) — submitting immediately settles and confirms your bookings.',
                              )}
                            </p>
                          ) : null}
                        </>
                      )}
                    </Card>
                  </div>

                  {/* Summary sidebar */}
                  <aside className="lg:sticky lg:top-20">
                    <Card padding="md" className="space-y-4">
                      <h2 className="font-display text-base font-semibold text-ink">
                        {tr('Podsumowanie zamówienia', 'Order summary')}
                      </h2>

                      <dl className="space-y-2.5 text-sm">
                        <div className="flex items-center justify-between text-ink-secondary">
                          <dt>{tr('Liczba miejsc', 'Seats count')}</dt>
                          <dd className="font-medium text-ink">{cart.count}</dd>
                        </div>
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
                            {formatPriceMinor(cart.totalMinor, cart.currency, locale)}
                          </dd>
                        </div>
                      </dl>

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
                              'Zaloguj się, aby przypisać uczestników i sfinalizować zamówienie.',
                              'Log in to assign participants and complete your order.',
                            )}
                          </p>
                          <LinkButton
                            href="/logowanie"
                            variant="primary"
                            size="md"
                            fullWidth
                          >
                            {tr('Zaloguj się, aby opłacić', 'Log in to checkout')}
                          </LinkButton>
                        </div>
                      ) : (
                        <button
                          type="submit"
                          disabled={submitting}
                          className={composeButtonClasses('primary', 'md', true)}
                        >
                          {submitting
                            ? tr('Przetwarzanie...', 'Processing...')
                            : isFreeOrder || effectiveMethod === 'on_site'
                              ? tr('Potwierdź rezerwację', 'Confirm booking')
                              : tr(
                                  `Opłać i zarezerwuj (${formatPriceMinor(cart.totalMinor, cart.currency, locale)})`,
                                  `Pay & book (${formatPriceMinor(cart.totalMinor, cart.currency, locale)})`,
                                )}
                        </button>
                      )}

                      <div className="rounded-xl border border-line bg-surface-subtle/60 p-3 text-[11px] leading-relaxed text-ink-secondary">
                        <div className="flex items-start gap-2">
                          <IconShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0 text-success-600" />
                          <p>
                            {tr(
                              'Bezpłatne anulowanie przed rozpoczęciem zajęć oraz natychmiastowy dostęp do czatu grupy po potwierdzeniu.',
                              'Free cancellation before the session starts and instant group chat access upon confirmation.',
                            )}
                          </p>
                        </div>
                      </div>
                    </Card>
                  </aside>
                </form>
              )}
            </div>
          )}
        </Container>
      </main>
      <Footer />
    </div>
  );
}
