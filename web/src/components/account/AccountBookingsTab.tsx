'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';

import { Badge, type BadgeTone } from '@/components/design-system/Badge';
import { LinkButton, composeButtonClasses } from '@/components/design-system/Button';
import { Card } from '@/components/design-system/Card';
import { ConfirmDialog } from '@/components/design-system/Modal';
import {
  IconCalendar,
  IconClock,
  IconDownload,
  IconMessage,
  IconSearch,
  IconStar,
  IconUsers,
} from '@/components/design-system/icons';
import { errorMessage, postJson } from '@/lib/api';
import { downloadIcsEvent, googleCalendarUrl } from '@/lib/calendar';
import {
  bookingStatusLabelPl,
  formatDatetimeLocalPl,
  formatPriceMinor,
  formatTimeLocalPl,
  initialOf,
  paymentMethodLabel,
  paymentStatusLabel,
} from '@/lib/format';
import type { BookingStatus, BookingSummary } from '@/lib/types';
import { useLocale } from '@/providers/LocaleProvider';

type BookingFilter = 'all' | 'upcoming' | 'cancelled';

function statusBadgeTone(status: BookingStatus): BadgeTone {
  switch (status) {
    case 'confirmed':
      return 'success';
    case 'attended':
      return 'brand';
    case 'no_show':
      return 'warning';
    case 'cancelled':
      return 'neutral';
  }
}

function paymentBadgeTone(status: string | undefined, priceMinor: number): BadgeTone {
  if (priceMinor === 0) return 'success';
  switch ((status ?? 'pay_on_site').toLowerCase()) {
    case 'paid':
      return 'success';
    case 'refunded':
      return 'neutral';
    case 'failed':
      return 'warning';
    default:
      return 'outline';
  }
}

function bookingRank(booking: BookingSummary): number {
  if (booking.status === 'confirmed' && booking.cancellable) return 0;
  if (booking.status === 'confirmed') return 1;
  if (booking.status === 'attended') return 2;
  if (booking.status === 'no_show') return 3;
  return 4;
}

export function AccountBookingsTab({
  bookings,
  loading,
  error,
  participantCount,
  onReload,
  onBookingUpdated,
  onNotify,
}: {
  bookings: BookingSummary[];
  loading: boolean;
  error: string | null;
  participantCount: number;
  onReload: () => void;
  onBookingUpdated: (updated: BookingSummary) => void;
  onNotify: (notice: { isError: boolean; message: string }) => void;
}) {
  const { locale, tr } = useLocale();
  const [filter, setFilter] = useState<BookingFilter>('all');
  const [search, setSearch] = useState('');
  const [cancelTarget, setCancelTarget] = useState<BookingSummary | null>(null);
  const [cancelling, setCancelling] = useState(false);
  const [nowMs] = useState(() => Date.now());

  const sorted = useMemo(
    () =>
      [...bookings].sort(
        (a, b) =>
          bookingRank(a) - bookingRank(b) ||
          b.session_starts_at.localeCompare(a.session_starts_at),
      ),
    [bookings],
  );

  const counts = useMemo(() => {
    const upcoming = bookings.filter((b) => b.status === 'confirmed').length;
    const cancelled = bookings.filter((b) => b.status === 'cancelled').length;
    return { all: bookings.length, upcoming, cancelled };
  }, [bookings]);

  const visible = useMemo(() => {
    const needle = search.trim().toLowerCase();
    return sorted.filter((b) => {
      if (filter === 'upcoming' && b.status !== 'confirmed') return false;
      if (filter === 'cancelled' && b.status !== 'cancelled') return false;
      if (!needle) return true;
      return (
        b.activity_title.toLowerCase().includes(needle) ||
        b.organizer_name.toLowerCase().includes(needle) ||
        b.participant_name.toLowerCase().includes(needle) ||
        b.group_name.toLowerCase().includes(needle)
      );
    });
  }, [sorted, filter, search]);

  const confirmCancel = async () => {
    if (!cancelTarget || cancelling) return;
    setCancelling(true);
    try {
      const updated = await postJson<undefined, BookingSummary>(
        `/api/v1/bookings/${cancelTarget.id}/cancel`,
      );
      onBookingUpdated(updated);
      setCancelTarget(null);
      onNotify({
        isError: false,
        message: tr(
          `Rezerwacja na „${updated.activity_title}” została anulowana.`,
          `Booking for "${updated.activity_title}" has been cancelled.`,
        ),
      });
    } catch (err) {
      onNotify({ isError: true, message: errorMessage(err) });
    } finally {
      setCancelling(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-[-0.025em] text-ink">
            {tr('Moje rezerwacje', 'My bookings')}
          </h1>
          <p className="mt-1 text-sm text-ink-secondary">
            {tr(
              'Zarządzaj swoimi zapisami, sprawdzaj terminy i przechodź bezpośrednio do czatu grupy.',
              'Manage your bookings, check schedules, and jump straight into your group chat.',
            )}
          </p>
        </div>
        <LinkButton href="/szukaj" variant="primary" size="sm">
          {tr('Znajdź zajęcia', 'Find activities')}
        </LinkButton>
      </div>

      <div className="grid gap-3 sm:grid-cols-3">
        <div className="rounded-[var(--radius-card)] border border-line bg-surface p-4 shadow-xs">
          <div className="flex items-center justify-between text-xs font-medium text-ink-muted">
            <span>{tr('Aktywne zapisy', 'Active bookings')}</span>
            <IconCalendar className="h-4 w-4 text-brand-500" />
          </div>
          <p className="mt-2 font-display text-2xl font-bold tabular-nums text-ink">
            {counts.upcoming}
          </p>
          <p className="mt-0.5 text-xs text-ink-secondary">
            {tr('Potwierdzone terminy', 'Confirmed sessions')}
          </p>
        </div>
        <div className="rounded-[var(--radius-card)] border border-line bg-surface p-4 shadow-xs">
          <div className="flex items-center justify-between text-xs font-medium text-ink-muted">
            <span>{tr('Wszystkie rezerwacje', 'All bookings')}</span>
            <IconClock className="h-4 w-4 text-ink-muted" />
          </div>
          <p className="mt-2 font-display text-2xl font-bold tabular-nums text-ink">
            {counts.all}
          </p>
          <p className="mt-0.5 text-xs text-ink-secondary">
            {tr('Łączna historia konta', 'Total account history')}
          </p>
        </div>
        <div className="rounded-[var(--radius-card)] border border-line bg-surface p-4 shadow-xs">
          <div className="flex items-center justify-between text-xs font-medium text-ink-muted">
            <span>{tr('Profile uczestników', 'Participant profiles')}</span>
            <IconUsers className="h-4 w-4 text-brand-500" />
          </div>
          <p className="mt-2 font-display text-2xl font-bold tabular-nums text-ink">
            {participantCount}
          </p>
          <p className="mt-0.5 text-xs text-ink-secondary">
            {tr('Gotowe do szybkich zapisów', 'Ready for quick booking')}
          </p>
        </div>
      </div>

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div
          className="inline-flex w-fit items-center gap-1 rounded-[var(--radius-control)] border border-line bg-surface p-1 shadow-xs"
          role="tablist"
          aria-label={tr('Filtr rezerwacji', 'Booking filter')}
        >
          {(
            [
              ['all', `${tr('Wszystkie', 'All')} (${counts.all})`],
              ['upcoming', `${tr('Potwierdzone', 'Confirmed')} (${counts.upcoming})`],
              ['cancelled', `${tr('Anulowane', 'Cancelled')} (${counts.cancelled})`],
            ] as const
          ).map(([value, label]) => {
            const active = filter === value;
            return (
              <button
                key={value}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setFilter(value)}
                className={`rounded-lg px-3 py-1.5 text-xs font-medium transition-all cursor-pointer focus-ring ${
                  active
                    ? 'bg-brand-500 text-white shadow-xs'
                    : 'text-ink-secondary hover:bg-surface-subtle hover:text-ink'
                }`}
              >
                {label}
              </button>
            );
          })}
        </div>

        <div className="relative w-full sm:max-w-xs">
          <IconSearch className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-muted" />
          <input
            type="search"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder={tr(
              'Szukaj zajęć lub uczestnika...',
              'Search activities or participants...',
            )}
            aria-label={tr('Szukaj rezerwacji', 'Search bookings')}
            className="h-9 w-full rounded-[var(--radius-control)] border border-line-strong bg-surface pl-9 pr-3 text-sm text-ink placeholder:text-ink-muted shadow-xs focus:border-brand-500 focus-ring"
          />
        </div>
      </div>

      {error ? (
        <Card padding="md" className="border-danger-600/20 bg-danger-50/60">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-sm font-medium text-danger-600">{error}</p>
            <button
              type="button"
              onClick={onReload}
              className={composeButtonClasses('secondary', 'sm', false)}
            >
              {tr('Spróbuj ponownie', 'Try again')}
            </button>
          </div>
        </Card>
      ) : loading ? (
        <div className="space-y-3">
          {[1, 2].map((key) => (
            <div
              key={key}
              className="h-32 animate-pulse rounded-[var(--radius-card)] border border-line bg-surface"
            />
          ))}
        </div>
      ) : bookings.length === 0 ? (
        <Card padding="lg" className="text-center">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-brand-100 text-brand-600">
            <IconCalendar className="h-6 w-6" />
          </div>
          <h2 className="mt-4 font-display text-lg font-semibold text-ink">
            {tr('Nie masz jeszcze rezerwacji', 'You have no bookings yet')}
          </h2>
          <p className="mx-auto mt-1.5 max-w-sm text-sm text-ink-secondary">
            {tr(
              'Gdy zapiszesz siebie lub dziecko na zajęcia, wszystkie terminy i czaty grupowe pojawią się w tym miejscu.',
              'Once you book an activity for yourself or a child, all sessions and group chats will appear here.',
            )}
          </p>
          <div className="mt-5 flex justify-center">
            <LinkButton href="/szukaj" variant="primary" size="md">
              {tr('Przeglądaj zajęcia', 'Browse activities')}
            </LinkButton>
          </div>
        </Card>
      ) : visible.length === 0 ? (
        <Card padding="md" className="text-center">
          <p className="text-sm text-ink-secondary">
            {tr(
              'Brak rezerwacji pasujących do wybranego filtra.',
              'No bookings match the selected filter.',
            )}
          </p>
        </Card>
      ) : (
        <div className="space-y-3">
          {visible.map((booking) => {
            const canAccessChat =
              booking.status === 'confirmed' || booking.status === 'attended';
            const primaryChatId = canAccessChat
              ? booking.group_chat_thread_id || booking.chat_thread_id
              : null;
            const hasBothChats =
              canAccessChat &&
              Boolean(booking.group_chat_thread_id) &&
              Boolean(booking.chat_thread_id) &&
              booking.group_chat_thread_id !== booking.chat_thread_id;
            const calendarDescription = tr(
              `Organizator: ${booking.organizer_name}, Grupa: ${booking.group_name}, Uczestnik: ${booking.participant_name}`,
              `Organizer: ${booking.organizer_name}, Group: ${booking.group_name}, Participant: ${booking.participant_name}`,
            );

            return (
              <div
                key={booking.id}
                className="group rounded-[var(--radius-card)] border border-line bg-surface p-4 shadow-xs transition-all duration-150 hover:border-brand-200 hover:shadow-card sm:p-5"
              >
                <div className="flex flex-col gap-4 sm:flex-row sm:items-start">
                  <Link
                    href={`/zajecia/${booking.activity_slug}`}
                    className="relative block h-20 w-full shrink-0 overflow-hidden rounded-xl bg-brand-100 sm:h-20 sm:w-28"
                  >
                    {booking.cover_image_url ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={booking.cover_image_url}
                        alt={booking.activity_title}
                        loading="lazy"
                        className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
                      />
                    ) : (
                      <div className="flex h-full w-full items-center justify-center font-display text-xl font-bold text-brand-700">
                        {initialOf(booking.activity_title)}
                      </div>
                    )}
                  </Link>

                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <Badge tone={statusBadgeTone(booking.status)}>
                            {bookingStatusLabelPl(booking.status, locale)}
                          </Badge>
                          <Badge
                            tone={paymentBadgeTone(
                              booking.payment_status,
                              booking.price_minor,
                            )}
                          >
                            {paymentStatusLabel(
                              booking.payment_status,
                              booking.price_minor,
                              locale,
                            )}
                            {booking.price_minor > 0 &&
                            booking.payment_method &&
                            booking.payment_status === 'paid'
                              ? ` (${paymentMethodLabel(booking.payment_method, locale)})`
                              : ''}
                          </Badge>
                          <span className="text-xs text-ink-muted">
                            {booking.organizer_name}
                          </span>
                        </div>
                        <Link
                          href={`/zajecia/${booking.activity_slug}`}
                          className="mt-1.5 block truncate font-display text-base font-semibold text-ink transition-colors hover:text-brand-600"
                        >
                          {booking.activity_title}
                        </Link>
                      </div>
                      <p className="font-display text-base font-bold tabular-nums text-ink">
                        {formatPriceMinor(booking.price_minor, booking.currency, locale)}
                      </p>
                    </div>

                    <div className="mt-2.5 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-ink-secondary">
                      <span className="inline-flex items-center gap-1.5">
                        <IconCalendar className="h-3.5 w-3.5 text-ink-muted" />
                        {formatDatetimeLocalPl(booking.session_starts_at, locale)} –{' '}
                        {formatTimeLocalPl(booking.session_ends_at)}
                      </span>
                      <span className="inline-flex items-center gap-1.5">
                        <IconUsers className="h-3.5 w-3.5 text-ink-muted" />
                        {booking.participant_name}
                      </span>
                      <span className="rounded-md bg-surface-subtle px-2 py-0.5 font-medium text-ink-secondary">
                        {booking.group_name}
                      </span>
                    </div>

                    <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-line pt-3">
                      <div className="flex flex-wrap items-center gap-2">
                        {primaryChatId ? (
                          <Link
                            href={`/wiadomosci?watek=${primaryChatId}`}
                            className={composeButtonClasses('soft', 'sm', false, 'h-8 px-3 text-xs')}
                          >
                            <IconMessage className="h-3.5 w-3.5" />
                            {booking.group_chat_thread_id
                              ? tr('Czat grupy', 'Group chat')
                              : tr('Czat zajęć', 'Activity chat')}
                          </Link>
                        ) : null}
                        {hasBothChats && booking.chat_thread_id ? (
                          <Link
                            href={`/wiadomosci?watek=${booking.chat_thread_id}`}
                            className={composeButtonClasses('ghost', 'sm', false, 'h-8 px-3 text-xs')}
                          >
                            {tr('Czat ogólny', 'General chat')}
                          </Link>
                        ) : null}
                        {booking.status === 'confirmed' ? (
                          <>
                            <button
                              type="button"
                              onClick={() =>
                                downloadIcsEvent({
                                  id: booking.id,
                                  title: booking.activity_title,
                                  startsAt: booking.session_starts_at,
                                  endsAt: booking.session_ends_at,
                                  description: calendarDescription,
                                })
                              }
                              className={composeButtonClasses('ghost', 'sm', false, 'h-8 px-2.5 text-xs')}
                            >
                              <IconDownload className="h-3.5 w-3.5" />
                              .ics
                            </button>
                            <a
                              href={googleCalendarUrl({
                                id: booking.id,
                                title: booking.activity_title,
                                startsAt: booking.session_starts_at,
                                endsAt: booking.session_ends_at,
                                description: calendarDescription,
                              })}
                              target="_blank"
                              rel="noopener noreferrer"
                              className={composeButtonClasses('ghost', 'sm', false, 'h-8 px-2.5 text-xs')}
                            >
                              <IconCalendar className="h-3.5 w-3.5" />
                              Google
                            </a>
                          </>
                        ) : null}
                        {booking.status === 'attended' ||
                        (booking.status === 'confirmed' &&
                          Date.parse(booking.session_ends_at) <= nowMs) ? (
                          <>
                            <Link
                              href={`/zajecia/${booking.activity_slug}#opinie`}
                              className={composeButtonClasses(
                                'secondary',
                                'sm',
                                false,
                                'h-8 px-2.5 text-xs',
                              )}
                            >
                              <IconStar className="h-3.5 w-3.5 text-amber-500" />
                              {tr('Oceń zajęcia', 'Rate activity')}
                            </Link>
                            {booking.organizer_slug ? (
                              <Link
                                href={`/organizator/${booking.organizer_slug}#opinie-organizatora`}
                                className={composeButtonClasses(
                                  'ghost',
                                  'sm',
                                  false,
                                  'h-8 px-2.5 text-xs',
                                )}
                              >
                                <IconStar className="h-3.5 w-3.5 text-amber-500" />
                                {tr('Oceń organizatora', 'Rate organizer')}
                              </Link>
                            ) : null}
                          </>
                        ) : null}
                      </div>

                      {booking.cancellable ? (
                        <button
                          type="button"
                          onClick={() => setCancelTarget(booking)}
                          className="inline-flex h-8 items-center rounded-[var(--radius-control)] border border-danger-600/25 px-3 text-xs font-medium text-danger-600 transition-colors hover:bg-danger-50 focus-ring cursor-pointer"
                        >
                          {tr('Anuluj rezerwację', 'Cancel booking')}
                        </button>
                      ) : null}
                    </div>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      <ConfirmDialog
        open={Boolean(cancelTarget)}
        onClose={() => setCancelTarget(null)}
        onConfirm={() => void confirmCancel()}
        title={tr('Anulować rezerwację?', 'Cancel booking?')}
        description={
          cancelTarget
            ? tr(
                `Rezerwacja dla „${cancelTarget.participant_name}” na zajęcia „${cancelTarget.activity_title}” (${formatDatetimeLocalPl(cancelTarget.session_starts_at, locale)}) zostanie anulowana, a miejsce wróci do puli.`,
                `The booking for "${cancelTarget.participant_name}" in "${cancelTarget.activity_title}" (${formatDatetimeLocalPl(cancelTarget.session_starts_at, locale)}) will be cancelled and the spot will be released.`,
              )
            : ''
        }
        confirmLabel={
          cancelling
            ? tr('Anulowanie...', 'Cancelling...')
            : tr('Tak, anuluj rezerwację', 'Yes, cancel booking')
        }
        cancelLabel={tr('Zostaw rezerwację', 'Keep booking')}
        tone="danger"
        busy={cancelling}
      />
    </div>
  );
}
