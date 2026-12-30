'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';

import { Footer } from '@/components/Footer';
import { Navbar } from '@/components/Navbar';
import { ActivityReviewsSection } from '@/components/activity/ActivityReviewsSection';
import { Badge } from '@/components/design-system/Badge';
import { LinkButton, composeButtonClasses } from '@/components/design-system/Button';
import { Card } from '@/components/design-system/Card';
import { ConfirmDialog, Modal } from '@/components/design-system/Modal';
import {
  IconArrowRight,
  IconCalendar,
  IconCheckCircle,
  IconDownload,
  IconExternalLink,
  IconHeart,
  IconMapPin,
  IconMessage,
  IconShieldCheck,
  IconShoppingCart,
  IconSparkles,
  IconStar,
  IconUsers,
} from '@/components/design-system/icons';
import { Container } from '@/components/design-system/Layout';
import { deleteVoid, errorMessage, getJson, postJson } from '@/lib/api';
import { downloadIcsEvent, googleCalendarUrl } from '@/lib/calendar';
import { useCart } from '@/lib/cart';
import {
  accountTypeLabel,
  cancellationPolicyLabel,
  formatAgeRangeOr,
  formatDatePl,
  formatDatetimeLocalPl,
  formatIsoDatePl,
  formatPriceMinor,
  formatScheduleLabel,
  formatTimeLocalPl,
  initialOf,
  isValidSlug,
  participantDisplayName,
  priceUnitSuffixPl,
  safeWebsiteUrl,
  deliveryModeLabelPl,
  scheduleTypeLabelPl,
} from '@/lib/format';
import {
  translateCategoryName,
  trCurrent,
  trLocale,
  type Locale,
} from '@/lib/i18n';
import type {
  ActivityDetail,
  ActivityGroupDto,
  ActivitySessionDto,
  BookingListResponse,
  BookingSummary,
  ChatThreadSummary,
  CreateBookingRequest,
  CreateModerationReportRequest,
  DeliveryModeDto,
  ParticipantDto,
  ParticipantListResponse,
  StartDirectChatRequest,
  UserPassDto,
  UserPassListResponse,
  WaitlistEntryDto,
  WaitlistJoinRequest,
  WaitlistListResponse,
} from '@/lib/types';
import { useFavorites } from '@/lib/useFavorites';
import { useAuth } from '@/providers/AuthProvider';
import { useLocale } from '@/providers/LocaleProvider';

function locationText(
  city: string | null,
  mode: DeliveryModeDto,
  locale: Locale,
): string {
  if (mode === 'online') return 'Online';
  if (city) return city;
  return trLocale(
    locale,
    'Do ustalenia z organizatorem',
    'To be arranged with organizer',
  );
}

function groupDates(group: ActivityGroupDto, locale: Locale): string {
  if (group.starts_on && group.ends_on) {
    return `${formatIsoDatePl(group.starts_on, locale)} – ${formatIsoDatePl(group.ends_on, locale)}`;
  }
  if (group.starts_on) {
    return `${trLocale(locale, 'od', 'from')} ${formatIsoDatePl(group.starts_on, locale)}`;
  }
  if (group.ends_on) {
    return `${trLocale(locale, 'do', 'until')} ${formatIsoDatePl(group.ends_on, locale)}`;
  }
  return trLocale(
    locale,
    'Termin ustalany z organizatorem',
    'Schedule arranged with organizer',
  );
}

function bookingMatchesSession(
  booking: BookingSummary,
  session: ActivitySessionDto,
): boolean {
  if (booking.session_id) return booking.session_id === session.id;
  return booking.session_starts_at === session.starts_at;
}

function bookingMatchesGroup(
  booking: BookingSummary,
  group: ActivityGroupDto,
): boolean {
  if (booking.group_id) return booking.group_id === group.id;
  return booking.group_name === group.name;
}

function GroupCardView({
  group,
  activeBookings,
}: {
  group: ActivityGroupDto;
  activeBookings: BookingSummary[];
}) {
  const { locale, tr } = useLocale();
  const schedule =
    formatScheduleLabel(group.schedule_label, locale) ??
    tr('Elastyczny grafik', 'Flexible schedule');
  const dates = groupDates(group, locale);
  const hasSessions = group.upcoming_sessions.length > 0;
  const groupBookings = activeBookings.filter((booking) =>
    bookingMatchesGroup(booking, group),
  );
  const isInGroup = groupBookings.length > 0;

  return (
    <Card padding="md">
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-2">
          <h3 className="font-display text-base font-semibold text-ink">{group.name}</h3>
          {isInGroup ? (
            <Badge tone="success">
              <IconCheckCircle className="h-3 w-3" />
              {tr('Jesteś w tej grupie', 'You are in this group')}
            </Badge>
          ) : null}
          {group.allow_series_enrollment && (group.computed_series_sessions_count ?? 0) > 0 ? (
            <Badge tone="brand">
              {group.series_discount_percent && group.series_discount_percent > 0
                ? tr(
                    `Cały cykl -${group.series_discount_percent}%`,
                    `Full cycle -${group.series_discount_percent}%`,
                  )
                : tr('Dostępny zapis na cały cykl', 'Full cycle available')}
            </Badge>
          ) : null}
        </div>
        {group.instructor ? (
          <div className="mt-2 inline-flex items-center gap-2 rounded-full border border-line bg-surface-subtle/70 px-2.5 py-1 text-xs text-ink-secondary">
            {group.instructor.avatar_url ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={group.instructor.avatar_url}
                alt={group.instructor.display_name}
                className="h-5 w-5 rounded-full object-cover"
              />
            ) : (
              <span className="flex h-5 w-5 items-center justify-center rounded-full bg-brand-100 text-[10px] font-bold text-brand-700">
                {initialOf(group.instructor.display_name)}
              </span>
            )}
            <span className="font-medium text-ink">{group.instructor.display_name}</span>
            {group.instructor.title ? (
              <span className="text-ink-muted">· {group.instructor.title}</span>
            ) : null}
          </div>
        ) : null}
        <div className="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-ink-secondary">
          <span className="inline-flex items-center gap-1.5">
            <IconCalendar className="h-3.5 w-3.5 text-ink-muted" />
            {schedule}
          </span>
          <span className="inline-flex items-center gap-1.5">
            <IconUsers className="h-3.5 w-3.5 text-ink-muted" />
            {tr(`Maks. ${group.capacity} osób`, `Max ${group.capacity} people`)}
          </span>
        </div>
        <p className="mt-1 text-xs text-ink-muted">{dates}</p>
      </div>

      {hasSessions ? (
        <div className="mt-3 space-y-2">
          {group.upcoming_sessions.map((session) => {
            const full = session.seats_left <= 0;
            const sessionBookings = groupBookings.filter((booking) =>
              bookingMatchesSession(booking, session),
            );
            const isBooked = sessionBookings.length > 0;

            return (
              <div
                key={session.id}
                className={
                  isBooked
                    ? 'flex flex-wrap items-center justify-between gap-2 rounded-[var(--radius-control)] border border-success-600/30 bg-success-50/30 px-3 py-2'
                    : 'flex flex-wrap items-center justify-between gap-2 rounded-[var(--radius-control)] border border-line bg-canvas px-3 py-2'
                }
              >
                <div className="flex flex-wrap items-center gap-2">
                  <span className="inline-flex items-center gap-1.5 text-xs font-medium text-ink">
                    <IconCalendar className="h-3.5 w-3.5 text-ink-muted" />
                    {formatDatetimeLocalPl(session.starts_at, locale)}
                  </span>
                  {isBooked ? (
                    <Badge tone="success">{tr('Zapisano', 'Booked')}</Badge>
                  ) : null}
                  {session.rescheduled_from_starts_at ? (
                    <Badge tone="warning">{tr('Przełożono', 'Rescheduled')}</Badge>
                  ) : null}
                </div>
                <span
                  className={
                    full
                      ? 'text-xs font-medium text-ink-muted'
                      : 'text-xs font-medium text-success-600'
                  }
                >
                  {full
                    ? tr('Brak wolnych miejsc', 'No spots left')
                    : tr(
                        `${session.seats_left} / ${session.capacity} miejsc wolnych`,
                        `${session.seats_left} / ${session.capacity} spots left`,
                      )}
                </span>
              </div>
            );
          })}
        </div>
      ) : (
        <p className="mt-3 text-xs text-ink-muted">
          {tr(
            'Brak zaplanowanych sesji — organizator poda terminy wkrótce.',
            'No scheduled sessions yet — the organizer will announce dates soon.',
          )}
        </p>
      )}
    </Card>
  );
}

function BookingSessionChoice({
  session,
  selected,
  isBooked,
  isWaitlisted,
  onSelect,
}: {
  session: ActivitySessionDto;
  selected: string;
  isBooked: boolean;
  isWaitlisted: boolean;
  onSelect: (id: string) => void;
}) {
  const { locale, tr } = useLocale();
  const full = session.seats_left <= 0 && !isBooked;
  const inputId = `booking-session-${session.id}`;
  const when = `${formatDatetimeLocalPl(session.starts_at, locale)} – ${formatTimeLocalPl(session.ends_at)}`;
  const seats =
    session.seats_left <= 0
      ? tr(
          'Brak wolnych miejsc · dostępna lista rezerwowa',
          'No spots left · waitlist available',
        )
      : tr(
          `${session.seats_left} / ${session.capacity} miejsc wolnych`,
          `${session.seats_left} / ${session.capacity} spots left`,
        );

  return (
    <label
      htmlFor={inputId}
      className={
        isBooked
          ? 'flex cursor-pointer items-start gap-2.5 rounded-[var(--radius-control)] border border-success-600/35 bg-success-50/40 px-3 py-2.5 transition-colors hover:border-success-600/60'
          : full
            ? 'flex cursor-pointer items-start gap-2.5 rounded-[var(--radius-control)] border border-line bg-canvas px-3 py-2.5 transition-colors hover:border-brand-300'
            : 'flex cursor-pointer items-start gap-2.5 rounded-[var(--radius-control)] border border-line bg-canvas px-3 py-2.5 transition-colors hover:border-brand-300 hover:bg-brand-50'
      }
    >
      <input
        id={inputId}
        type="radio"
        name="booking-session"
        value={session.id}
        checked={selected === session.id}
        onChange={() => onSelect(session.id)}
        className="mt-0.5 h-4 w-4 shrink-0"
      />
      <span className="min-w-0 flex-1">
        <span className="flex flex-wrap items-center justify-between gap-1.5">
          <span className="text-xs font-medium text-ink">{when}</span>
          {isBooked ? (
            <span className="inline-flex items-center rounded-full bg-success-50 px-2 py-0.5 text-[10px] font-semibold text-success-600">
              {tr('Zapisano', 'Booked')}
            </span>
          ) : isWaitlisted ? (
            <span className="inline-flex items-center rounded-full bg-brand-100 px-2 py-0.5 text-[10px] font-semibold text-brand-700">
              {tr('Lista rezerwowa', 'Waitlist')}
            </span>
          ) : null}
        </span>
        <span className="mt-0.5 block text-[11px] text-ink-muted">{seats}</span>
      </span>
    </label>
  );
}

interface BookingSectionProps {
  activity: ActivityDetail;
  groups: ActivityGroupDto[];
  participants: ParticipantDto[] | null;
  participantsLoading: boolean;
  participantsError: string | null;
  activeBookings: BookingSummary[];
  waitlistEntries: WaitlistEntryDto[];
  matchingPasses: UserPassDto[];
  selectedParticipant: string;
  onSelectedParticipant: (id: string) => void;
  selectedSession: string;
  onSelectedSession: (id: string) => void;
  bookingBusy: boolean;
  waitlistBusy: boolean;
  bookingError: string | null;
  bookingSuccess: BookingSummary | null;
  cancelNotice: string | null;
  cancelError: string | null;
  onBook: (userPassId?: string) => void;
  onJoinWaitlist: () => void;
  onLeaveWaitlist: (entryId: string) => void;
  onResetSuccess: () => void;
  onRequestCancel: (booking: BookingSummary) => void;
}

function BookingSection(props: BookingSectionProps) {
  const auth = useAuth();
  const router = useRouter();
  const cart = useCart();
  const { locale, tr } = useLocale();
  const [cartFeedback, setCartFeedback] = useState<string | null>(null);
  const {
    activity,
    groups,
    participants,
    participantsLoading,
    participantsError,
    activeBookings,
    waitlistEntries,
    matchingPasses,
    selectedParticipant,
    onSelectedParticipant,
    selectedSession,
    onSelectedSession,
    bookingBusy,
    waitlistBusy,
    bookingError,
    bookingSuccess,
    cancelNotice,
    cancelError,
    onBook,
    onJoinWaitlist,
    onLeaveWaitlist,
    onResetSuccess,
    onRequestCancel,
  } = props;

  const seriesGroups = useMemo(
    () =>
      groups.filter(
        (g) => g.allow_series_enrollment && (g.computed_series_sessions_count ?? 0) > 0,
      ),
    [groups],
  );
  const singleEnabled = useMemo(
    () => groups.some((g) => g.allow_single_session_booking !== false),
    [groups],
  );
  const [bookingMode, setBookingMode] = useState<'single' | 'series'>(() =>
    !singleEnabled && seriesGroups.length > 0 ? 'series' : 'single',
  );
  const [selectedSeriesGroupId, setSelectedSeriesGroupId] = useState<string>(
    () => seriesGroups[0]?.id ?? '',
  );
  const [selectedPassId, setSelectedPassId] = useState<string>(
    () => matchingPasses[0]?.id ?? '',
  );

  useEffect(() => {
    if (seriesGroups.length > 0 && !seriesGroups.some((g) => g.id === selectedSeriesGroupId)) {
      setSelectedSeriesGroupId(seriesGroups[0].id);
    }
  }, [seriesGroups, selectedSeriesGroupId]);

  useEffect(() => {
    if (!singleEnabled && seriesGroups.length > 0) {
      setBookingMode('series');
    }
  }, [singleEnabled, seriesGroups.length]);

  const usablePassesForParticipant = useMemo(
    () =>
      matchingPasses.filter(
        (p) =>
          p.usable_now &&
          (!p.participant_id || !selectedParticipant || p.participant_id === selectedParticipant),
      ),
    [matchingPasses, selectedParticipant],
  );

  useEffect(() => {
    if (
      usablePassesForParticipant.length > 0 &&
      !usablePassesForParticipant.some((p) => p.id === selectedPassId)
    ) {
      setSelectedPassId(usablePassesForParticipant[0].id);
    }
  }, [usablePassesForParticipant, selectedPassId]);

  const hasSessions = groups.some((group) => group.upcoming_sessions.length > 0);

  const selectedSessionObj = groups
    .flatMap((group) => group.upcoming_sessions)
    .find((session) => session.id === selectedSession);

  const selectedExistingBooking =
    selectedSessionObj && selectedParticipant
      ? activeBookings.find(
          (booking) =>
            booking.participant_id === selectedParticipant &&
            bookingMatchesSession(booking, selectedSessionObj),
        ) ?? null
      : null;

  const selectedWaitlistEntry =
    selectedSessionObj && selectedParticipant
      ? waitlistEntries.find(
          (entry) =>
            entry.participant_id === selectedParticipant &&
            entry.session_id === selectedSessionObj.id,
        ) ?? null
      : null;

  const selectedGroupObj =
    selectedSessionObj
      ? groups.find((group) =>
          group.upcoming_sessions.some((s) => s.id === selectedSessionObj.id),
        ) ?? null
      : null;

  const selectedParticipantObj =
    participants?.find((p) => p.id === selectedParticipant) ?? null;

  const alreadyInCart = Boolean(
    selectedSessionObj &&
      selectedParticipant &&
      cart.hasItem(selectedSessionObj.id, selectedParticipant),
  );

  const addSelectedToCart = (navigateToCheckout: boolean) => {
    setCartFeedback(null);
    if (!selectedSessionObj || !selectedGroupObj || !selectedParticipantObj) {
      return;
    }
    const status = cart.addItem({
      activityId: activity.id,
      activitySlug: activity.slug,
      activityTitle: activity.title,
      organizerName: activity.organizer.display_name,
      organizerSlug: activity.organizer.slug,
      coverImageUrl: activity.cover_image_url,
      groupId: selectedGroupObj.id,
      groupName: selectedGroupObj.name,
      sessionId: selectedSessionObj.id,
      sessionStartsAt: selectedSessionObj.starts_at,
      sessionEndsAt: selectedSessionObj.ends_at,
      participantId: selectedParticipantObj.id,
      participantName: participantDisplayName(
        selectedParticipantObj.first_name,
        selectedParticipantObj.last_name,
      ),
      priceMinor: activity.price_minor,
      currency: activity.currency,
      cancellationPolicy: activity.cancellation_policy,
      freeCancellationHours: activity.free_cancellation_hours,
    });
    if (navigateToCheckout) {
      router.push('/koszyk');
      return;
    }
    if (status === 'added') {
      setCartFeedback(
        tr(
          'Dodano do koszyka! Możesz wybrać kolejny termin/uczestnika lub przejść do płatności.',
          'Added to cart! You can pick another session/participant or proceed to checkout.',
        ),
      );
    } else if (status === 'full') {
      setCartFeedback(
        tr('Koszyk ma już maksymalną liczbę pozycji.', 'Your cart is full.'),
      );
    }
  };

  const selectedSeriesGroup =
    seriesGroups.find((g) => g.id === selectedSeriesGroupId) ?? seriesGroups[0] ?? null;

  const seriesAlreadyInCart = Boolean(
    selectedSeriesGroup &&
      selectedParticipant &&
      cart.hasSeries(selectedSeriesGroup.id, selectedParticipant),
  );

  const addSeriesToCart = (navigateToCheckout: boolean) => {
    setCartFeedback(null);
    if (!selectedSeriesGroup || !selectedParticipantObj) return;
    const totalMinor =
      selectedSeriesGroup.computed_series_total_minor ??
      activity.price_minor * (selectedSeriesGroup.computed_series_sessions_count ?? 1);
    const status = cart.addSeries({
      activityId: activity.id,
      activitySlug: activity.slug,
      activityTitle: activity.title,
      organizerName: activity.organizer.display_name,
      organizerSlug: activity.organizer.slug,
      coverImageUrl: activity.cover_image_url,
      groupId: selectedSeriesGroup.id,
      groupName: selectedSeriesGroup.name,
      participantId: selectedParticipantObj.id,
      participantName: participantDisplayName(
        selectedParticipantObj.first_name,
        selectedParticipantObj.last_name,
      ),
      priceMinor: totalMinor,
      currency: activity.currency,
      sessionsCount: selectedSeriesGroup.computed_series_sessions_count ?? 1,
      cancellationPolicy: activity.cancellation_policy,
      freeCancellationHours: activity.free_cancellation_hours,
    });
    if (navigateToCheckout) {
      router.push('/koszyk');
      return;
    }
    if (status === 'added') {
      setCartFeedback(
        tr(
          'Dodano cały cykl do koszyka! Możesz zapisać rodzeństwo lub przejść do płatności.',
          'Added full cycle to cart! You can add a sibling or proceed to checkout.',
        ),
      );
    }
  };

  const selectedIsFull = Boolean(selectedSessionObj && selectedSessionObj.seats_left <= 0);

  const locationStr = [activity.address_line, activity.city].filter(Boolean).join(', ') || undefined;

  let body: React.ReactNode;

  if (!auth.loaded) {
    body = (
      <p className="mt-3 text-sm text-ink-secondary">
        {tr('Sprawdzanie sesji...', 'Checking session...')}
      </p>
    );
  } else if (!auth.isLoggedIn) {
    body = (
      <div className="mt-3 space-y-3">
        <p className="text-sm leading-relaxed text-ink-secondary">
          {tr(
            'Zaloguj się, aby zapisać siebie lub dziecko na wybrane zajęcia.',
            'Log in to book a spot for yourself or your child.',
          )}
        </p>
        <LinkButton href="/logowanie" variant="primary" size="md" fullWidth>
          {tr('Zaloguj się, aby zarezerwować', 'Log in to book')}
        </LinkButton>
        <LinkButton href="/rejestracja" variant="secondary" size="sm" fullWidth>
          {tr('Nie masz konta? Zarejestruj się', 'No account yet? Sign up')}
        </LinkButton>
      </div>
    );
  } else if (bookingSuccess) {
    const calendarDescription = tr(
      `Grupa: ${bookingSuccess.group_name}, Uczestnik: ${bookingSuccess.participant_name}`,
      `Group: ${bookingSuccess.group_name}, Participant: ${bookingSuccess.participant_name}`,
    );
    body = (
      <div className="mt-3 space-y-3">
        <div className="rounded-[var(--radius-control)] border border-success-600/20 bg-success-50 p-4">
          <p className="inline-flex items-center gap-1.5 text-sm font-semibold text-success-600">
            <IconCheckCircle className="h-4 w-4" />
            {tr('Rezerwacja potwierdzona', 'Booking confirmed')}
          </p>
          <p className="mt-2 text-sm font-semibold text-ink">
            {bookingSuccess.activity_title}
          </p>
          <p className="mt-1 text-xs text-ink-secondary">
            {formatDatetimeLocalPl(bookingSuccess.session_starts_at, locale)}
          </p>
          <p className="mt-1 text-xs text-ink-secondary">
            {tr('Uczestnik:', 'Participant:')} {bookingSuccess.participant_name}
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() =>
                downloadIcsEvent({
                  id: bookingSuccess.id,
                  title: bookingSuccess.activity_title,
                  startsAt: bookingSuccess.session_starts_at,
                  endsAt: bookingSuccess.session_ends_at,
                  description: calendarDescription,
                  location: locationStr,
                })
              }
              className={composeButtonClasses('secondary', 'sm', false, 'h-8 px-2.5 text-xs')}
            >
              <IconDownload className="h-3.5 w-3.5" />
              {tr('Pobierz .ics', 'Download .ics')}
            </button>
            <a
              href={googleCalendarUrl({
                id: bookingSuccess.id,
                title: bookingSuccess.activity_title,
                startsAt: bookingSuccess.session_starts_at,
                endsAt: bookingSuccess.session_ends_at,
                description: calendarDescription,
                location: locationStr,
              })}
              target="_blank"
              rel="noopener noreferrer"
              className={composeButtonClasses('ghost', 'sm', false, 'h-8 px-2.5 text-xs')}
            >
              <IconCalendar className="h-3.5 w-3.5" />
              Google Calendar
            </a>
          </div>
        </div>
        {bookingSuccess.group_chat_thread_id || bookingSuccess.chat_thread_id ? (
          <div className="space-y-2 rounded-[var(--radius-control)] border border-brand-500/20 bg-brand-50 p-4">
            <p className="text-xs leading-relaxed text-ink-secondary">
              {tr(
                'Dołączono Cię automatycznie do czatu Twojej grupy oraz czatu ogólnego zajęć.',
                'You have been automatically added to your group chat and the general activity chat.',
              )}
            </p>
            {bookingSuccess.group_chat_thread_id ? (
              <LinkButton
                href={`/wiadomosci?watek=${bookingSuccess.group_chat_thread_id}`}
                variant="primary"
                size="sm"
                fullWidth
              >
                <IconMessage className="h-4 w-4" />
                {tr('Otwórz czat grupy', 'Open group chat')}
              </LinkButton>
            ) : null}
            {bookingSuccess.chat_thread_id ? (
              <LinkButton
                href={`/wiadomosci?watek=${bookingSuccess.chat_thread_id}`}
                variant="secondary"
                size="sm"
                fullWidth
              >
                <IconMessage className="h-4 w-4" />
                {tr('Czat ogólny zajęć', 'General activity chat')}
              </LinkButton>
            ) : null}
          </div>
        ) : null}
        <button
          type="button"
          onClick={onResetSuccess}
          className={composeButtonClasses('secondary', 'sm', true)}
        >
          {tr('Zarezerwuj kolejne miejsce', 'Book another spot')}
        </button>
        <Link
          href="/konto"
          className="block text-center text-xs font-medium text-brand-600 hover:text-brand-700"
        >
          {tr('Przejdź do mojego konta', 'Go to my account')}
        </Link>
      </div>
    );
  } else if (participantsLoading) {
    body = (
      <p className="mt-3 text-sm text-ink-secondary">
        {tr('Pobieranie listy uczestników...', 'Loading participants...')}
      </p>
    );
  } else if (participantsError) {
    body = (
      <div className="mt-3 space-y-3">
        <p
          role="alert"
          className="rounded-[var(--radius-control)] border border-danger-600/20 bg-danger-50 px-3 py-2 text-xs font-medium text-danger-600"
        >
          {participantsError}
        </p>
        <LinkButton href="/konto" variant="secondary" size="sm" fullWidth>
          {tr('Przejdź do konta', 'Go to account')}
        </LinkButton>
      </div>
    );
  } else if (!participants) {
    body = (
      <p className="mt-3 text-sm text-ink-secondary">
        {tr('Pobieranie listy uczestników...', 'Loading participants...')}
      </p>
    );
  } else if (participants.length === 0) {
    body = (
      <div className="mt-3 space-y-3">
        <p className="text-sm leading-relaxed text-ink-secondary">
          {tr(
            'Aby zarezerwować miejsce, dodaj najpierw uczestnika w swoim koncie.',
            'To book a spot, first add a participant in your account.',
          )}
        </p>
        <LinkButton href="/konto" variant="primary" size="md" fullWidth>
          {tr('Dodaj uczestnika', 'Add participant')}
        </LinkButton>
      </div>
    );
  } else {
    body = (
      <div className="mt-3 space-y-4">
        <div>
          <div className="flex items-center justify-between gap-2">
            <label
              htmlFor="booking-participant"
              className="text-xs font-medium text-ink-secondary"
            >
              {tr('Uczestnik', 'Participant')}
            </label>
            <Link href="/konto" className="text-xs font-medium text-brand-600 hover:text-brand-700">
              {tr('Dodaj uczestnika', 'Add participant')}
            </Link>
          </div>
          <select
            id="booking-participant"
            value={selectedParticipant}
            onChange={(event) => onSelectedParticipant(event.target.value)}
            className="mt-1.5 h-10 w-full cursor-pointer appearance-none rounded-[var(--radius-control)] border border-line-strong bg-surface px-3 text-sm text-ink focus:border-brand-500 focus-ring"
          >
            {participants.map((participant) => (
              <option key={participant.id} value={participant.id}>
                {participantDisplayName(participant.first_name, participant.last_name)}
              </option>
            ))}
          </select>
        </div>

        <div>
          <p className="text-xs font-medium text-ink-secondary">
            {tr('Termin', 'Session')}
          </p>
          {hasSessions ? (
            <div className="mt-1.5 space-y-3">
              {groups
                .filter((group) => group.upcoming_sessions.length > 0)
                .map((group) => (
                  <div key={group.id}>
                    <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-ink-muted">
                      {group.name}
                    </p>
                    <div className="mt-1.5 space-y-2">
                      {group.upcoming_sessions.map((session) => {
                        const isBooked = activeBookings.some(
                          (booking) =>
                            booking.participant_id === selectedParticipant &&
                            bookingMatchesSession(booking, session),
                        );
                        const isWaitlisted = waitlistEntries.some(
                          (entry) =>
                            entry.participant_id === selectedParticipant &&
                            entry.session_id === session.id,
                        );
                        return (
                          <BookingSessionChoice
                            key={session.id}
                            session={session}
                            selected={selectedSession}
                            isBooked={isBooked}
                            isWaitlisted={isWaitlisted}
                            onSelect={onSelectedSession}
                          />
                        );
                      })}
                    </div>
                  </div>
                ))}
            </div>
          ) : (
            <p className="mt-1.5 text-xs text-ink-muted">
              {tr(
                'Organizator nie ogłosił jeszcze terminów.',
                'The organizer has not announced any dates yet.',
              )}
            </p>
          )}
        </div>

        {bookingError ? (
          <p
            role="alert"
            className="rounded-[var(--radius-control)] border border-danger-600/20 bg-danger-50 px-3 py-2 text-xs font-medium text-danger-600"
          >
            {bookingError}
          </p>
        ) : null}

        {cancelNotice ? (
          <p
            role="status"
            className="rounded-[var(--radius-control)] border border-success-600/25 bg-success-50 px-3 py-2 text-xs font-medium text-success-600"
          >
            {cancelNotice}
          </p>
        ) : null}

        {cancelError ? (
          <p
            role="alert"
            className="rounded-[var(--radius-control)] border border-danger-600/20 bg-danger-50 px-3 py-2 text-xs font-medium text-danger-600"
          >
            {cancelError}
          </p>
        ) : null}

        {selectedExistingBooking ? (
          <div className="space-y-2.5 pt-1">
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() =>
                  downloadIcsEvent({
                    id: selectedExistingBooking.id,
                    title: selectedExistingBooking.activity_title,
                    startsAt: selectedExistingBooking.session_starts_at,
                    endsAt: selectedExistingBooking.session_ends_at,
                    description: tr(
                      `Grupa: ${selectedExistingBooking.group_name}, Uczestnik: ${selectedExistingBooking.participant_name}`,
                      `Group: ${selectedExistingBooking.group_name}, Participant: ${selectedExistingBooking.participant_name}`,
                    ),
                    location: locationStr,
                  })
                }
                className={composeButtonClasses('secondary', 'sm', true, 'text-xs')}
              >
                <IconDownload className="h-3.5 w-3.5" />
                {tr('Kalendarz .ics', 'Calendar .ics')}
              </button>
              <a
                href={googleCalendarUrl({
                  id: selectedExistingBooking.id,
                  title: selectedExistingBooking.activity_title,
                  startsAt: selectedExistingBooking.session_starts_at,
                  endsAt: selectedExistingBooking.session_ends_at,
                  description: tr(
                    `Grupa: ${selectedExistingBooking.group_name}, Uczestnik: ${selectedExistingBooking.participant_name}`,
                    `Group: ${selectedExistingBooking.group_name}, Participant: ${selectedExistingBooking.participant_name}`,
                  ),
                  location: locationStr,
                })}
                target="_blank"
                rel="noopener noreferrer"
                className={composeButtonClasses('secondary', 'sm', true, 'text-xs')}
              >
                <IconCalendar className="h-3.5 w-3.5" />
                Google
              </a>
            </div>
            {selectedExistingBooking.cancellable ? (
              <button
                type="button"
                onClick={() => onRequestCancel(selectedExistingBooking)}
                className="inline-flex h-10 w-full items-center justify-center rounded-[var(--radius-control)] border border-danger-600/35 bg-danger-50/40 px-4 text-sm font-semibold text-danger-600 transition-colors hover:bg-danger-50 focus-ring cursor-pointer"
              >
                {tr('Anuluj rezerwację', 'Cancel booking')}
              </button>
            ) : (
              <p className="text-center text-xs font-medium text-success-600">
                {tr('Jesteś zapisany na ten termin', 'You are booked for this session')}
              </p>
            )}
            {selectedExistingBooking.group_chat_thread_id ? (
              <LinkButton
                href={`/wiadomosci?watek=${selectedExistingBooking.group_chat_thread_id}`}
                variant="soft"
                size="sm"
                fullWidth
              >
                <IconMessage className="h-3.5 w-3.5" />
                {tr('Otwórz czat grupy', 'Open group chat')}
              </LinkButton>
            ) : null}
          </div>
        ) : selectedIsFull ? (
          selectedWaitlistEntry ? (
            <button
              type="button"
              disabled={waitlistBusy}
              onClick={() => onLeaveWaitlist(selectedWaitlistEntry.id)}
              className={composeButtonClasses('secondary', 'md', true)}
            >
              {waitlistBusy
                ? tr('Aktualizowanie...', 'Updating...')
                : tr('Wypisz z listy rezerwowej', 'Leave waitlist')}
            </button>
          ) : (
            <button
              type="button"
              disabled={waitlistBusy || selectedSession === '' || selectedParticipant === ''}
              onClick={onJoinWaitlist}
              className={composeButtonClasses('soft', 'md', true)}
            >
              {waitlistBusy
                ? tr('Zapisywanie...', 'Joining...')
                : tr('Dołącz do listy rezerwowej', 'Join waitlist')}
            </button>
          )
        ) : (
          <div className="space-y-2">
            {selectedWaitlistEntry?.notified_at ? (
              <p className="rounded-[var(--radius-control)] border border-success-600/25 bg-success-50 px-3 py-2 text-xs font-medium text-success-600">
                {tr(
                  'Twoja kolej! Zwolniło się miejsce na ten termin — zarezerwuj je poniżej.',
                  'Your turn! A spot opened up for this session — book it below.',
                )}
              </p>
            ) : null}

            {cartFeedback ? (
              <p
                role="status"
                className="rounded-[var(--radius-control)] border border-brand-500/25 bg-brand-50/70 px-3 py-2 text-xs font-medium text-brand-700 dark:bg-brand-500/10 dark:text-brand-200"
              >
                {cartFeedback}
              </p>
            ) : null}

            {alreadyInCart ? (
              <div className="space-y-2">
                <LinkButton href="/koszyk" variant="primary" size="md" fullWidth>
                  <IconShoppingCart className="h-4 w-4" />
                  {tr(
                    `W koszyku — przejdź do płatności (${cart.count})`,
                    `In cart — go to checkout (${cart.count})`,
                  )}
                </LinkButton>
                <button
                  type="button"
                  onClick={() => {
                    if (selectedSessionObj && selectedParticipant) {
                      cart.removeItem(`${selectedSessionObj.id}:${selectedParticipant}`);
                      setCartFeedback(null);
                    }
                  }}
                  className={composeButtonClasses('ghost', 'sm', true, 'text-xs')}
                >
                  {tr('Usuń tę pozycję z koszyka', 'Remove this item from cart')}
                </button>
              </div>
            ) : (
              <div className="space-y-2.5">
                {seriesGroups.length > 0 && singleEnabled ? (
                  <div className="grid grid-cols-2 gap-1 rounded-[var(--radius-control)] border border-line bg-surface-subtle p-1">
                    <button
                      type="button"
                      onClick={() => setBookingMode('single')}
                      className={`rounded-lg px-2.5 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                        bookingMode === 'single'
                          ? 'bg-surface text-ink shadow-xs'
                          : 'text-ink-secondary hover:text-ink'
                      }`}
                    >
                      {tr('Pojedynczy termin', 'Single session')}
                    </button>
                    <button
                      type="button"
                      onClick={() => setBookingMode('series')}
                      className={`rounded-lg px-2.5 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                        bookingMode === 'series'
                          ? 'bg-brand-500 text-white shadow-xs'
                          : 'text-ink-secondary hover:text-ink'
                      }`}
                    >
                      {tr('Cały cykl', 'Full cycle')}
                    </button>
                  </div>
                ) : null}

                {bookingMode === 'series' && selectedSeriesGroup ? (
                  <div className="space-y-2.5 rounded-xl border border-brand-500/25 bg-brand-50/50 p-3 dark:bg-brand-500/10">
                    {seriesGroups.length > 1 ? (
                      <select
                        value={selectedSeriesGroup.id}
                        onChange={(e) => setSelectedSeriesGroupId(e.target.value)}
                        className="h-9 w-full rounded-[var(--radius-control)] border border-line-strong bg-surface px-2.5 text-xs font-medium text-ink"
                      >
                        {seriesGroups.map((g) => (
                          <option key={g.id} value={g.id}>
                            {g.name} ({g.computed_series_sessions_count ?? 0})
                          </option>
                        ))}
                      </select>
                    ) : null}
                    <div className="flex items-baseline justify-between gap-2">
                      <div>
                        <p className="text-xs font-semibold text-ink">
                          {selectedSeriesGroup.name} ·{' '}
                          {tr(
                            `${selectedSeriesGroup.computed_series_sessions_count ?? 0} terminów`,
                            `${selectedSeriesGroup.computed_series_sessions_count ?? 0} sessions`,
                          )}
                        </p>
                        {selectedSeriesGroup.series_discount_percent ? (
                          <p className="text-[11px] font-medium text-success-600">
                            {tr(
                              `Oszczędzasz ${selectedSeriesGroup.series_discount_percent}% na całym cyklu`,
                              `Save ${selectedSeriesGroup.series_discount_percent}% on full cycle`,
                            )}
                          </p>
                        ) : null}
                      </div>
                      <span className="font-display text-lg font-bold tabular-nums text-ink">
                        {formatPriceMinor(
                          selectedSeriesGroup.computed_series_total_minor ?? 0,
                          activity.currency,
                          locale,
                        )}
                      </span>
                    </div>
                    {seriesAlreadyInCart ? (
                      <LinkButton href="/koszyk" variant="primary" size="md" fullWidth>
                        <IconShoppingCart className="h-4 w-4" />
                        {tr(
                          `Cykl w koszyku — przejdź do płatności (${cart.count})`,
                          `Cycle in cart — checkout (${cart.count})`,
                        )}
                      </LinkButton>
                    ) : (
                      <div className="space-y-2">
                        <button
                          type="button"
                          disabled={bookingBusy || selectedParticipant === ''}
                          onClick={() => addSeriesToCart(true)}
                          className={composeButtonClasses('primary', 'md', true)}
                        >
                          {tr('Zapisz na cały cykl', 'Enroll in full cycle')}
                        </button>
                        <button
                          type="button"
                          disabled={bookingBusy || selectedParticipant === ''}
                          onClick={() => addSeriesToCart(false)}
                          className={composeButtonClasses('secondary', 'sm', true)}
                        >
                          <IconShoppingCart className="h-4 w-4" />
                          {tr('Dodaj cykl do koszyka', 'Add cycle to cart')}
                        </button>
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="space-y-2">
                    {usablePassesForParticipant.length > 0 ? (
                      <div className="space-y-2 rounded-xl border border-success-600/30 bg-success-50/60 p-3 dark:bg-success-600/10">
                        <p className="text-xs font-semibold text-success-600">
                          {tr(
                            'Masz aktywny karnet na te zajęcia!',
                            'You have an active pass for this activity!',
                          )}
                        </p>
                        {usablePassesForParticipant.length > 1 ? (
                          <select
                            value={selectedPassId}
                            onChange={(e) => setSelectedPassId(e.target.value)}
                            className="h-9 w-full rounded-[var(--radius-control)] border border-line-strong bg-surface px-2.5 text-xs text-ink"
                          >
                            {usablePassesForParticipant.map((p) => (
                              <option key={p.id} value={p.id}>
                                {p.name} (
                                {p.pass_kind === 'unlimited'
                                  ? 'OPEN'
                                  : `${p.remaining_credits ?? 0}/${p.total_credits ?? 0}`}
                                )
                              </option>
                            ))}
                          </select>
                        ) : (
                          <p className="text-xs text-ink-secondary">
                            {usablePassesForParticipant[0].name} ·{' '}
                            {usablePassesForParticipant[0].pass_kind === 'unlimited'
                              ? tr('Bez limitu', 'Unlimited')
                              : tr(
                                  `Pozostało ${usablePassesForParticipant[0].remaining_credits ?? 0}/${usablePassesForParticipant[0].total_credits ?? 0} wejść`,
                                  `${usablePassesForParticipant[0].remaining_credits ?? 0}/${usablePassesForParticipant[0].total_credits ?? 0} credits left`,
                                )}
                          </p>
                        )}
                        <button
                          type="button"
                          disabled={
                            bookingBusy ||
                            !hasSessions ||
                            selectedSession === '' ||
                            selectedParticipant === '' ||
                            !selectedPassId
                          }
                          onClick={() => onBook(selectedPassId)}
                          className={composeButtonClasses('primary', 'md', true)}
                        >
                          {bookingBusy
                            ? tr('Rezerwowanie...', 'Booking...')
                            : tr('Zarezerwuj z karnetu (0 zł)', 'Book with pass (0 PLN)')}
                        </button>
                      </div>
                    ) : null}

                    <button
                      type="button"
                      disabled={
                        bookingBusy ||
                        !hasSessions ||
                        selectedSession === '' ||
                        selectedParticipant === ''
                      }
                      onClick={() => addSelectedToCart(true)}
                      className={composeButtonClasses(
                        usablePassesForParticipant.length > 0 ? 'secondary' : 'primary',
                        'md',
                        true,
                      )}
                    >
                      {activity.price_minor === 0
                        ? tr('Zarezerwuj miejsce', 'Book a spot')
                        : tr('Przejdź do płatności', 'Proceed to payment')}
                    </button>
                    <button
                      type="button"
                      disabled={
                        bookingBusy ||
                        !hasSessions ||
                        selectedSession === '' ||
                        selectedParticipant === ''
                      }
                      onClick={() => addSelectedToCart(false)}
                      className={composeButtonClasses('secondary', 'sm', true)}
                    >
                      <IconShoppingCart className="h-4 w-4" />
                      {tr('Dodaj do koszyka', 'Add to cart')}
                    </button>
                    {activity.price_minor === 0 ? (
                      <button
                        type="button"
                        disabled={
                          bookingBusy ||
                          !hasSessions ||
                          selectedSession === '' ||
                          selectedParticipant === ''
                        }
                        onClick={() => onBook()}
                        className={composeButtonClasses('ghost', 'sm', true, 'text-xs')}
                      >
                        {bookingBusy
                          ? tr('Rezerwowanie...', 'Booking...')
                          : tr('Szybki zapis jednym kliknięciem', 'Quick 1-click booking')}
                      </button>
                    ) : null}
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        <div className="rounded-xl border border-line bg-surface-subtle/60 p-3 text-[11px] leading-relaxed text-ink-secondary">
          <div className="flex items-start gap-2">
            <IconShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0 text-success-600" />
            <ul className="space-y-1">
              <li>
                <strong className="font-semibold text-ink">
                  {cancellationPolicyLabel(
                    activity.cancellation_policy,
                    activity.free_cancellation_hours,
                    locale,
                  )}
                </strong>
                {activity.cancellation_note ? ` — ${activity.cancellation_note}` : ''}{' '}
                <Link href="/polityka-zwrotow" className="text-brand-600 hover:underline">
                  {tr('Zasady zwrotów', 'Refund policy')}
                </Link>
              </li>
              {(activity.sibling_discount_percent ?? 0) > 0 ? (
                <li>
                  <strong className="font-semibold text-ink">
                    {tr(
                      `Zniżka dla rodzeństwa -${activity.sibling_discount_percent}%`,
                      `Sibling discount -${activity.sibling_discount_percent}%`,
                    )}
                  </strong>
                  {' — '}
                  {tr(
                    'naliczana automatycznie w koszyku przy zapisie 2 lub więcej uczestników.',
                    'automatically applied in cart when booking 2 or more participants.',
                  )}
                </li>
              ) : null}
              {activity.has_online_meeting_info ? (
                <li>
                  <strong className="font-semibold text-ink">
                    {tr('Prywatny link online', 'Private online link')}
                  </strong>
                  {' — '}
                  {tr(
                    activity.online_link_reveal_minutes
                      ? `dostępny w panelu Konta na ${activity.online_link_reveal_minutes} min przed startem.`
                      : 'dostępny w panelu Konta od razu po potwierdzeniu rezerwacji.',
                    activity.online_link_reveal_minutes
                      ? `unlocked in your Account ${activity.online_link_reveal_minutes} min before start.`
                      : 'unlocked in your Account immediately after booking.',
                  )}
                </li>
              ) : null}
            </ul>
          </div>
        </div>
      </div>
    );
  }

  return (
    <Card padding="lg">
      <h2 className="font-display text-lg font-semibold text-ink">
        {tr('Zarezerwuj miejsce', 'Book a spot')}
      </h2>
      {body}
    </Card>
  );
}

export default function ActivityDetailPage({
  initialDetail = null,
}: {
  initialDetail?: ActivityDetail | null;
}) {
  const auth = useAuth();
  const { locale, tr } = useLocale();
  const router = useRouter();
  const params = useParams<{ slug: string }>();
  const slug = params?.slug ?? initialDetail?.slug ?? '';
  const authUserId = auth.user?.id ?? null;

  const [detail, setDetail] = useState<ActivityDetail | null>(() =>
    initialDetail && initialDetail.slug === slug ? initialDetail : null,
  );
  const [loadError, setLoadError] = useState<string | null>(null);
  const [reloadToken, setReloadToken] = useState(0);
  const [detailReloadToken, setDetailReloadToken] = useState(0);

  const [dmBusy, setDmBusy] = useState(false);
  const [dmError, setDmError] = useState<string | null>(null);

  const [participants, setParticipants] = useState<ParticipantDto[] | null>(null);
  const [participantsLoading, setParticipantsLoading] = useState(false);
  const [participantsError, setParticipantsError] = useState<string | null>(null);
  const [allBookings, setAllBookings] = useState<BookingSummary[]>([]);
  const [waitlistEntries, setWaitlistEntries] = useState<WaitlistEntryDto[]>([]);
  const [userPasses, setUserPasses] = useState<UserPassDto[]>([]);
  const [waitlistBusy, setWaitlistBusy] = useState(false);
  const [selectedParticipant, setSelectedParticipant] = useState('');
  const [selectedSession, setSelectedSession] = useState('');
  const [bookingBusy, setBookingBusy] = useState(false);
  const [bookingError, setBookingError] = useState<string | null>(null);
  const [bookingSuccess, setBookingSuccess] = useState<BookingSummary | null>(null);
  const [cancelTarget, setCancelTarget] = useState<BookingSummary | null>(null);
  const [cancelling, setCancelling] = useState(false);
  const [cancelNotice, setCancelNotice] = useState<string | null>(null);
  const [cancelError, setCancelError] = useState<string | null>(null);

  const activeBookings = useMemo(
    () =>
      allBookings.filter(
        (booking) =>
          booking.activity_slug === slug &&
          (booking.status === 'confirmed' || booking.status === 'attended'),
      ),
    [allBookings, slug],
  );

  useEffect(() => {
    if (!isValidSlug(slug)) {
      setLoadError(trCurrent('Nie znaleziono takich zajęć.', 'Activity not found.'));
      return;
    }

    if (
      initialDetail &&
      initialDetail.slug === slug &&
      locale === 'pl' &&
      reloadToken === 0 &&
      detailReloadToken === 0
    ) {
      setDetail(initialDetail);
      setLoadError(null);
      return;
    }

    const controller = new AbortController();
    setLoadError(null);

    getJson<ActivityDetail>(`/api/v1/activities/${slug}?locale=${locale}`, {
      signal: controller.signal,
    })
      .then((payload) => {
        if (controller.signal.aborted) return;
        setDetail(payload);
        setLoadError(null);
      })
      .catch((error: unknown) => {
        if (error instanceof DOMException && error.name === 'AbortError') return;
        if (controller.signal.aborted) return;
        setLoadError(
          errorMessage(
            error,
            trCurrent('Nie znaleziono takich zajęć.', 'Activity not found.'),
          ),
        );
      });

    return () => {
      controller.abort();
    };
  }, [slug, reloadToken, detailReloadToken, initialDetail, locale]);

  useEffect(() => {
    if (detail?.title) {
      document.title = `${detail.title} — Kursingo`;
    } else if (loadError) {
      document.title = tr(
        'Nie znaleziono zajęć — Kursingo',
        'Activity not found — Kursingo',
      );
    }
  }, [detail?.title, loadError, tr]);

  useEffect(() => {
    if (!authUserId) {
      setParticipants(null);
      setParticipantsError(null);
      setParticipantsLoading(false);
      setSelectedParticipant('');
      return;
    }
    if (participants !== null) return;

    const controller = new AbortController();
    setParticipantsLoading(true);
    getJson<ParticipantListResponse>('/api/v1/participants', {
      signal: controller.signal,
    })
      .then((payload) => {
        if (controller.signal.aborted) return;
        setParticipants(payload.items);
        setParticipantsError(null);
      })
      .catch((error: unknown) => {
        if (error instanceof DOMException && error.name === 'AbortError') return;
        if (controller.signal.aborted) return;
        setParticipantsError(errorMessage(error));
      })
      .finally(() => {
        if (!controller.signal.aborted) setParticipantsLoading(false);
      });

    return () => {
      controller.abort();
    };
  }, [authUserId, participants]);

  useEffect(() => {
    if (!authUserId) {
      setAllBookings([]);
      setWaitlistEntries([]);
      setUserPasses([]);
      return;
    }

    const controller = new AbortController();
    getJson<BookingListResponse>('/api/v1/bookings', { signal: controller.signal })
      .then((payload) => {
        if (!controller.signal.aborted) setAllBookings(payload.items);
      })
      .catch(() => {
        // non-blocking
      });

    getJson<WaitlistListResponse>('/api/v1/waitlist', { signal: controller.signal })
      .then((payload) => {
        if (!controller.signal.aborted) setWaitlistEntries(payload.items);
      })
      .catch(() => {
        // non-blocking
      });

    getJson<UserPassListResponse>('/api/v1/passes', { signal: controller.signal })
      .then((payload) => {
        if (!controller.signal.aborted) setUserPasses(payload.items);
      })
      .catch(() => {
        // non-blocking
      });

    return () => {
      controller.abort();
    };
  }, [authUserId, reloadToken]);

  useEffect(() => {
    if (!participants) return;
    if (!participants.some((participant) => participant.id === selectedParticipant)) {
      setSelectedParticipant(participants[0]?.id ?? '');
    }
  }, [participants, selectedParticipant]);

  useEffect(() => {
    if (!detail) return;
    const allSessions = detail.groups.flatMap((group) => group.upcoming_sessions);
    const stillValid = allSessions.some((session) => session.id === selectedSession);

    if (!stillValid) {
      const next =
        allSessions.find(
          (session) =>
            session.seats_left > 0 &&
            !activeBookings.some(
              (b) =>
                b.participant_id === selectedParticipant &&
                bookingMatchesSession(b, session),
            ),
        ) ?? allSessions[0];
      setSelectedSession(next?.id ?? '');
    }
  }, [detail, selectedSession, activeBookings, selectedParticipant]);

  const matchingPasses = useMemo(() => {
    if (!detail) return [];
    return userPasses.filter(
      (p) =>
        p.usable_now &&
        p.organizer_slug === detail.organizer.slug &&
        (!p.activity_id || p.activity_id === detail.id),
    );
  }, [userPasses, detail]);

  const onBook = (userPassId?: string) => {
    setBookingError(null);
    setCancelNotice(null);
    setCancelError(null);
    if (!selectedSession) {
      setBookingError(tr('Wybierz termin zajęć.', 'Select a session.'));
      return;
    }
    if (!selectedParticipant) {
      setBookingError(tr('Wybierz uczestnika.', 'Select a participant.'));
      return;
    }

    setBookingBusy(true);
    const payload: CreateBookingRequest = {
      session_id: selectedSession,
      participant_id: selectedParticipant,
      ...(userPassId ? { user_pass_id: userPassId } : {}),
    };
    postJson<CreateBookingRequest, BookingSummary>('/api/v1/bookings', payload)
      .then((summary) => {
        setBookingSuccess(summary);
        setAllBookings((current) => [
          summary,
          ...current.filter((item) => item.id !== summary.id),
        ]);
        setReloadToken((token) => token + 1);
      })
      .catch((error: unknown) => setBookingError(errorMessage(error)))
      .finally(() => setBookingBusy(false));
  };

  const confirmCancelBooking = async () => {
    if (!cancelTarget || cancelling) return;
    setCancelling(true);
    setCancelError(null);
    try {
      const updated = await postJson<undefined, BookingSummary>(
        `/api/v1/bookings/${cancelTarget.id}/cancel`,
      );
      setAllBookings((current) =>
        current.map((item) => (item.id === updated.id ? updated : item)),
      );
      setBookingSuccess((current) => (current?.id === updated.id ? null : current));
      setBookingError(null);
      setCancelTarget(null);
      setCancelNotice(
        tr(
          `Rezerwacja dla „${updated.participant_name}” została anulowana.`,
          `Booking for "${updated.participant_name}" has been cancelled.`,
        ),
      );
      setReloadToken((token) => token + 1);
    } catch (error) {
      setCancelError(errorMessage(error));
      setCancelTarget(null);
    } finally {
      setCancelling(false);
    }
  };

  const onJoinWaitlist = () => {
    if (!selectedSession || !selectedParticipant || waitlistBusy) return;
    setBookingError(null);
    setCancelNotice(null);
    setWaitlistBusy(true);
    postJson<WaitlistJoinRequest, WaitlistListResponse>('/api/v1/waitlist', {
      session_id: selectedSession,
      participant_id: selectedParticipant,
    })
      .then((res) => {
        setWaitlistEntries(res.items);
        setCancelNotice(
          tr(
            'Dodano uczestnika na listę rezerwową tego terminu.',
            'Participant added to the waitlist for this session.',
          ),
        );
      })
      .catch((error: unknown) => setBookingError(errorMessage(error)))
      .finally(() => setWaitlistBusy(false));
  };

  const onLeaveWaitlist = (entryId: string) => {
    if (waitlistBusy) return;
    setBookingError(null);
    setWaitlistBusy(true);
    deleteVoid(`/api/v1/waitlist/${entryId}`)
      .then(() => {
        setWaitlistEntries((current) => current.filter((item) => item.id !== entryId));
        setCancelNotice(
          tr('Usunięto wpis z listy rezerwowej.', 'Removed from the waitlist.'),
        );
      })
      .catch((error: unknown) => setBookingError(errorMessage(error)))
      .finally(() => setWaitlistBusy(false));
  };

  const onMessageOrganizer = () => {
    if (dmBusy) return;
    setDmError(null);
    setDmBusy(true);
    const payload: StartDirectChatRequest = { initial_message: null };
    postJson<StartDirectChatRequest, ChatThreadSummary>(
      `/api/v1/chat/activities/${slug}/direct`,
      payload,
    )
      .then((thread) => router.push(`/wiadomosci?watek=${thread.id}`))
      .catch((error: unknown) => setDmError(errorMessage(error)))
      .finally(() => setDmBusy(false));
  };

  return (
    <div className="min-h-screen flex flex-col bg-canvas">
      <Navbar />
      <main className="flex-1">
        <Container className="py-8 sm:py-10">
          <nav
            aria-label={tr('Ścieżka nawigacji', 'Breadcrumb')}
            className="flex flex-wrap items-center gap-2 text-xs text-ink-muted"
          >
            <Link href="/" className="transition-colors hover:text-ink">
              {tr('Strona główna', 'Home')}
            </Link>
            <span aria-hidden="true">/</span>
            <Link href="/szukaj" className="transition-colors hover:text-ink">
              {tr('Zajęcia', 'Activities')}
            </Link>
            {detail ? (
              <span className="inline-flex items-center gap-2">
                <span aria-hidden="true">/</span>
                <span className="max-w-[16rem] truncate text-ink-secondary">
                  {detail.title}
                </span>
              </span>
            ) : null}
          </nav>

          <Link
            href="/szukaj"
            className="mt-4 inline-flex items-center gap-1.5 text-sm font-medium text-brand-600 transition-colors hover:text-brand-700"
          >
            <IconArrowRight className="h-4 w-4 rotate-180" />
            {tr('Wróć do wyszukiwania', 'Back to search')}
          </Link>

          {detail ? (
            <ActivityDetailContent
              activity={detail}
              groups={detail.groups}
              participants={participants}
              participantsLoading={participantsLoading}
              participantsError={participantsError}
              activeBookings={activeBookings}
              waitlistEntries={waitlistEntries}
              matchingPasses={matchingPasses}
              selectedParticipant={selectedParticipant}
              onSelectedParticipant={(id) => {
                setSelectedParticipant(id);
                setBookingError(null);
              }}
              selectedSession={selectedSession}
              onSelectedSession={(id) => {
                setSelectedSession(id);
                setBookingError(null);
              }}
              bookingBusy={bookingBusy}
              waitlistBusy={waitlistBusy}
              bookingError={bookingError}
              bookingSuccess={bookingSuccess}
              cancelNotice={cancelNotice}
              cancelError={cancelError}
              onBook={onBook}
              onJoinWaitlist={onJoinWaitlist}
              onLeaveWaitlist={onLeaveWaitlist}
              onResetSuccess={() => setBookingSuccess(null)}
              onRequestCancel={(booking) => setCancelTarget(booking)}
              dmBusy={dmBusy}
              dmError={dmError}
              onMessageOrganizer={onMessageOrganizer}
              onReviewsChanged={() => setDetailReloadToken((t) => t + 1)}
            />
          ) : loadError ? (
            <Card padding="lg" className="mt-6 text-center">
              <p className="font-display text-lg font-semibold text-ink">
                {tr('Nie znaleziono zajęć', 'Activity not found')}
              </p>
              <p className="mt-2 text-sm text-ink-secondary">{loadError}</p>
              <div className="mt-5 flex justify-center">
                <LinkButton href="/szukaj" variant="primary" size="md">
                  {tr('Wróć do wyszukiwania', 'Back to search')}
                </LinkButton>
              </div>
            </Card>
          ) : (
            <div className="mt-6 space-y-6">
              <div className="aspect-[16/9] w-full animate-pulse rounded-[var(--radius-panel)] border border-line bg-surface-subtle" />
              <div className="space-y-3">
                <div className="h-4 w-32 animate-pulse rounded-full bg-surface-subtle" />
                <div className="h-8 w-2/3 animate-pulse rounded-full bg-surface-subtle" />
                <div className="h-4 w-full animate-pulse rounded-full bg-surface-subtle" />
                <div className="h-4 w-5/6 animate-pulse rounded-full bg-surface-subtle" />
              </div>
            </div>
          )}
        </Container>
      </main>
      <Footer />

      <ConfirmDialog
        open={Boolean(cancelTarget)}
        onClose={() => setCancelTarget(null)}
        onConfirm={() => void confirmCancelBooking()}
        title={tr('Wypisać się z terminu?', 'Cancel this booking?')}
        description={
          cancelTarget
            ? cancelTarget.refundable_now === false &&
              (cancelTarget.payment_status === 'paid' || Boolean(cancelTarget.user_pass_id))
              ? tr(
                  `Uwaga: termin bezpłatnego anulowania już minął lub oferta jest bezzwrotna. Anulowanie dla „${cancelTarget.participant_name}” zwolni miejsce, ale środki ani wejście z karnetu nie zostaną zwrócone.`,
                  `Note: the free cancellation window has passed or this listing is non-refundable. Cancelling for "${cancelTarget.participant_name}" releases the seat without an automatic refund or pass credit return.`,
                )
              : tr(
                  `Rezerwacja dla „${cancelTarget.participant_name}” w grupie „${cancelTarget.group_name}” (${formatDatetimeLocalPl(cancelTarget.session_starts_at, 'pl')}) zostanie anulowana, a miejsce wróci do puli.`,
                  `The booking for "${cancelTarget.participant_name}" in group "${cancelTarget.group_name}" (${formatDatetimeLocalPl(cancelTarget.session_starts_at, 'en')}) will be cancelled and the spot will be released.`,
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

interface ActivityDetailContentProps {
  activity: ActivityDetail;
  groups: ActivityGroupDto[];
  participants: ParticipantDto[] | null;
  participantsLoading: boolean;
  participantsError: string | null;
  activeBookings: BookingSummary[];
  waitlistEntries: WaitlistEntryDto[];
  matchingPasses: UserPassDto[];
  selectedParticipant: string;
  onSelectedParticipant: (id: string) => void;
  selectedSession: string;
  onSelectedSession: (id: string) => void;
  bookingBusy: boolean;
  waitlistBusy: boolean;
  bookingError: string | null;
  bookingSuccess: BookingSummary | null;
  cancelNotice: string | null;
  cancelError: string | null;
  onBook: (userPassId?: string) => void;
  onJoinWaitlist: () => void;
  onLeaveWaitlist: (entryId: string) => void;
  onResetSuccess: () => void;
  onRequestCancel: (booking: BookingSummary) => void;
  dmBusy: boolean;
  dmError: string | null;
  onMessageOrganizer: () => void;
  onReviewsChanged: () => void;
}

function ActivityDetailContent({
  activity,
  groups,
  participants,
  participantsLoading,
  participantsError,
  activeBookings,
  waitlistEntries,
  matchingPasses,
  selectedParticipant,
  onSelectedParticipant,
  selectedSession,
  onSelectedSession,
  bookingBusy,
  waitlistBusy,
  bookingError,
  bookingSuccess,
  cancelNotice,
  cancelError,
  onBook,
  onJoinWaitlist,
  onLeaveWaitlist,
  onResetSuccess,
  onRequestCancel,
  dmBusy,
  dmError,
  onMessageOrganizer,
  onReviewsChanged,
}: ActivityDetailContentProps) {
  const auth = useAuth();
  const { locale, tr } = useLocale();
  const router = useRouter();
  const cart = useCart();
  const [passNotice, setPassNotice] = useState<string | null>(null);
  const { isFavorite, toggleFavorite } = useFavorites();
  const fav = isFavorite(activity.id);

  const allPhotos = useMemo(() => {
    const list: string[] = [];
    if (activity.cover_image_url) list.push(activity.cover_image_url);
    for (const url of activity.gallery_images ?? []) {
      if (url && !list.includes(url)) list.push(url);
    }
    return list;
  }, [activity.cover_image_url, activity.gallery_images]);

  const [activePhotoIndex, setActivePhotoIndex] = useState(0);
  const [reportOpen, setReportOpen] = useState(false);
  const [reportReason, setReportReason] = useState('');
  const [reportBusy, setReportBusy] = useState(false);
  const [reportNotice, setReportNotice] = useState<string | null>(null);

  useEffect(() => {
    setActivePhotoIndex(0);
  }, [activity.id]);

  const activePhoto = allPhotos[activePhotoIndex] ?? allPhotos[0] ?? null;

  const categoryLabel = translateCategoryName(
    activity.category_slug,
    activity.category_name,
    locale,
  );
  const deliveryLabel = deliveryModeLabelPl(activity.delivery_mode, locale);
  const price = formatPriceMinor(activity.price_minor, activity.currency, locale);
  const priceSuffix = priceUnitSuffixPl(activity.price_unit, locale);
  const age = formatAgeRangeOr(activity.min_age_years, activity.max_age_years, locale);
  const location = locationText(activity.city, activity.delivery_mode, locale);
  const organizer = activity.organizer;
  const website = safeWebsiteUrl(organizer.website_url);
  const isSelf =
    auth.user && organizer.user_id ? auth.user.id === organizer.user_id : false;

  const submitReport = async () => {
    if (reportBusy || reportReason.trim().length < 3) return;
    setReportBusy(true);
    try {
      await postJson<CreateModerationReportRequest, void>('/api/v1/reports', {
        target_type: 'activity',
        target_id: activity.id,
        reason: reportReason.trim(),
      });
      setReportOpen(false);
      setReportReason('');
      setReportNotice(
        tr(
          'Dziękujemy za zgłoszenie. Moderator zweryfikuje ofertę.',
          'Thank you for your report. A moderator will review this listing.',
        ),
      );
    } catch (err) {
      setReportNotice(errorMessage(err));
    } finally {
      setReportBusy(false);
    }
  };

  return (
    <div className="mt-6 grid gap-8 lg:grid-cols-[minmax(0,1fr)_24rem] xl:grid-cols-[minmax(0,1fr)_27rem] lg:items-start">
      <div className="min-w-0 space-y-7">
        <div className="overflow-hidden rounded-[var(--radius-panel)] border border-line bg-surface shadow-card">
          <div className="relative aspect-[16/9] w-full overflow-hidden bg-gradient-to-br from-brand-100 via-surface-subtle to-brand-50">
            {activePhoto ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={activePhoto}
                alt={activity.title}
                className="h-full w-full object-cover"
              />
            ) : (
              <div className="flex h-full w-full flex-col items-center justify-center gap-3">
                <span className="flex h-14 w-14 items-center justify-center rounded-full bg-surface/80 text-brand-600 shadow-xs">
                  <IconSparkles className="h-6 w-6" />
                </span>
                <span className="text-xs font-semibold uppercase tracking-[0.08em] text-brand-700">
                  {categoryLabel}
                </span>
              </div>
            )}
          </div>
          {allPhotos.length > 1 ? (
            <div className="flex gap-2 overflow-x-auto border-t border-line bg-surface p-3">
              {allPhotos.map((url, idx) => (
                <button
                  key={`${url}-${idx}`}
                  type="button"
                  onClick={() => setActivePhotoIndex(idx)}
                  className={`relative h-16 w-24 shrink-0 overflow-hidden rounded-lg border-2 transition-all cursor-pointer ${
                    idx === activePhotoIndex
                      ? 'border-brand-500 ring-2 ring-brand-500/20'
                      : 'border-transparent opacity-75 hover:opacity-100'
                  }`}
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={url} alt="" className="h-full w-full object-cover" />
                </button>
              ))}
            </div>
          ) : null}
        </div>

        <div>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <Badge tone="brand">{categoryLabel}</Badge>
              <Badge tone="neutral">{deliveryLabel}</Badge>
              <Badge tone="outline">
                {scheduleTypeLabelPl(activity.schedule_type, locale)}
              </Badge>
              {activity.schedule_ends_at && activity.schedule_type !== 'recurring' ? (
                <Badge tone="outline">
                  {tr('Do', 'Until')}{' '}
                  {activity.schedule_type === 'one_time'
                    ? formatDatetimeLocalPl(activity.schedule_ends_at, locale)
                    : formatDatePl(activity.schedule_ends_at, locale)}
                </Badge>
              ) : null}
              {activeBookings.length > 0 ? (
                <Badge tone="success">
                  <IconCheckCircle className="h-3 w-3" />
                  {tr('Jesteś zapisany', 'You are booked')}
                </Badge>
              ) : null}
              {activity.is_featured ? (
                <Badge tone="brand" className="border-brand-500 bg-brand-500 text-white">
                  <IconStar className="h-3 w-3" />
                  {tr('Wyróżnione', 'Featured')}
                </Badge>
              ) : null}
              {(activity.reviews_count ?? 0) > 0 && activity.average_rating != null ? (
                <a
                  href="#opinie"
                  className="inline-flex items-center gap-1 rounded-full border border-line bg-surface px-2.5 py-0.5 text-xs font-semibold text-ink hover:border-brand-300"
                >
                  <IconStar className="h-3.5 w-3.5 text-amber-500" />
                  {activity.average_rating.toFixed(1)}
                  <span className="font-normal text-ink-muted">
                    ({activity.reviews_count})
                  </span>
                </a>
              ) : null}
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  if (!auth.isLoggedIn) {
                    router.push('/logowanie');
                    return;
                  }
                  void toggleFavorite(activity.id);
                }}
                aria-pressed={fav}
                className={composeButtonClasses('secondary', 'sm', false)}
              >
                <IconHeart
                  className={`h-4 w-4 ${fav ? 'fill-danger-600 text-danger-600' : ''}`}
                />
                {fav ? tr('W ulubionych', 'Saved') : tr('Zapisz', 'Save')}
              </button>
              {auth.isLoggedIn && !isSelf ? (
                <button
                  type="button"
                  onClick={() => setReportOpen(true)}
                  className="text-xs font-medium text-ink-muted hover:text-danger-600 cursor-pointer px-2 py-1"
                >
                  {tr('Zgłoś', 'Report')}
                </button>
              ) : null}
            </div>
          </div>
          {reportNotice ? (
            <p className="mt-2 text-xs font-medium text-brand-600">{reportNotice}</p>
          ) : null}
          <h1 className="mt-3 font-display text-2xl font-bold leading-tight tracking-[-0.02em] text-ink sm:text-3xl lg:text-[2.25rem]">
            {activity.title}
          </h1>
          <p className="mt-3 text-base leading-relaxed text-ink-secondary">
            {activity.summary}
          </p>
        </div>

        <Card padding="md">
          <div className="flex items-start gap-3">
            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-brand-100 font-display text-base font-bold text-brand-700">
              {organizer.display_name.trim().charAt(0).toUpperCase() || '?'}
            </span>
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <Link
                  href={`/organizator/${organizer.slug}`}
                  className="font-display text-base font-semibold text-ink transition-colors hover:text-brand-600"
                >
                  {organizer.display_name}
                </Link>
                {organizer.verified ? (
                  <Badge tone="success">
                    <IconShieldCheck className="h-3 w-3" />
                    {tr('Zweryfikowany', 'Verified')}
                  </Badge>
                ) : null}
                {organizer.account_type === 'organization' ? (
                  <Badge tone="brand">
                    {accountTypeLabel(organizer.account_type, locale)}
                  </Badge>
                ) : null}
                {(organizer.reviews_count ?? 0) > 0 && organizer.average_rating != null ? (
                  <Link
                    href={`/organizator/${organizer.slug}#opinie`}
                    className="inline-flex items-center gap-1 rounded-full border border-line bg-surface-subtle px-2 py-0.5 text-xs font-semibold text-ink tabular-nums transition-colors hover:border-brand-300"
                    title={tr('Ocena organizatora', 'Organizer rating')}
                  >
                    <IconStar className="h-3.5 w-3.5 text-amber-500" />
                    {organizer.average_rating.toFixed(1)}
                    <span className="font-normal text-ink-muted">
                      ({organizer.reviews_count})
                    </span>
                  </Link>
                ) : null}
              </div>
              {organizer.city ? (
                <p className="mt-1 inline-flex items-center gap-1.5 text-xs text-ink-secondary">
                  <IconMapPin className="h-3.5 w-3.5 text-ink-muted" />
                  {organizer.city}
                </p>
              ) : null}
              {organizer.bio ? (
                <div className="mt-2 space-y-2">
                  {organizer.bio
                    .split('\n')
                    .filter((line) => line.trim() !== '')
                    .map((line, index) => (
                      <p
                        key={index}
                        className="text-sm leading-relaxed text-ink-secondary"
                      >
                        {line}
                      </p>
                    ))}
                </div>
              ) : null}
              <div className="mt-2.5 flex flex-wrap items-center gap-4">
                <Link
                  href={`/organizator/${organizer.slug}`}
                  className="inline-flex items-center gap-1.5 text-xs font-semibold text-brand-600 hover:text-brand-700"
                >
                  {tr('Zobacz profil i inne zajęcia', 'View profile & other activities')}
                  <IconArrowRight className="h-3.5 w-3.5" />
                </Link>
                {website ? (
                  <a
                    href={website}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 text-xs font-medium text-ink-secondary hover:text-brand-600"
                  >
                    {tr('Strona www', 'Website')}
                    <IconExternalLink className="h-3 w-3" />
                  </a>
                ) : null}
              </div>
            </div>
          </div>
          <div className="mt-4 border-t border-line pt-3">
            {!auth.isLoggedIn ? (
              <Link
                href="/logowanie"
                className="inline-flex items-center gap-1.5 text-xs font-medium text-brand-600 transition-colors hover:text-brand-700"
              >
                <IconMessage className="h-3.5 w-3.5" />
                {tr(
                  'Zaloguj się, aby napisać do organizatora',
                  'Log in to message the organizer',
                )}
              </Link>
            ) : isSelf ? (
              <Link
                href="/wiadomosci"
                className="inline-flex items-center gap-1.5 text-xs font-medium text-brand-600 transition-colors hover:text-brand-700"
              >
                <IconMessage className="h-3.5 w-3.5" />
                {tr(
                  'Otwórz wiadomości do tych zajęć',
                  'Open messages for this activity',
                )}
              </Link>
            ) : (
              <div className="flex flex-col items-start gap-2">
                <button
                  type="button"
                  disabled={dmBusy}
                  onClick={onMessageOrganizer}
                  className={composeButtonClasses('soft', 'sm', false)}
                >
                  <IconMessage className="h-4 w-4" />
                  {dmBusy
                    ? tr('Otwieranie rozmowy...', 'Opening conversation...')
                    : tr('Napisz wiadomość prywatną', 'Send private message')}
                </button>
                {dmError ? (
                  <p role="alert" className="text-xs font-medium text-danger-600">
                    {dmError}
                  </p>
                ) : null}
              </div>
            )}
          </div>
        </Card>

        <section className="rounded-[var(--radius-panel)] border border-line bg-surface p-6 shadow-card sm:p-7">
          <h2 className="font-display text-lg font-semibold text-ink">
            {tr('O zajęciach', 'About this activity')}
          </h2>
          <div className="mt-2 space-y-3">
            {activity.description
              .split('\n')
              .filter((line) => line.trim() !== '')
              .map((line, index) => (
                <p key={index} className="text-sm leading-relaxed text-ink-secondary">
                  {line}
                </p>
              ))}
          </div>
        </section>

        {(activity.pass_offers?.length ?? 0) > 0 ? (
          <section className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-display text-lg font-semibold text-ink">
                {tr('Karnety i pakiety wejść', 'Activity passes & packs')}
              </h2>
              {passNotice ? (
                <span className="text-xs font-medium text-brand-600">{passNotice}</span>
              ) : null}
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              {(activity.pass_offers ?? []).map((offer) => {
                const inCart = cart.hasPass(offer.id, selectedParticipant || null);
                const creditsText =
                  offer.pass_kind === 'unlimited'
                    ? tr('Bez limitu wejść (OPEN)', 'Unlimited entries (OPEN)')
                    : tr(`${offer.total_credits ?? 0} wejść`, `${offer.total_credits ?? 0} credits`);
                const scopeText = offer.activity_id
                  ? tr('Na te zajęcia', 'For this activity')
                  : tr('Na wszystkie zajęcia organizatora', 'All organizer activities');
                return (
                  <Card key={offer.id} padding="md" className="flex flex-col justify-between gap-3">
                    <div>
                      <div className="flex items-start justify-between gap-2">
                        <h3 className="font-display text-base font-semibold text-ink">
                          {offer.name}
                        </h3>
                        <span className="shrink-0 font-display text-base font-bold tabular-nums text-brand-600">
                          {formatPriceMinor(offer.price_minor, offer.currency, locale)}
                        </span>
                      </div>
                      <p className="mt-1 text-xs text-ink-secondary">
                        {creditsText} ·{' '}
                        {tr(`ważny ${offer.validity_days} dni`, `valid ${offer.validity_days} days`)}{' '}
                        · {scopeText}
                      </p>
                      {offer.description ? (
                        <p className="mt-2 text-xs leading-relaxed text-ink-muted">
                          {offer.description}
                        </p>
                      ) : null}
                    </div>
                    {inCart ? (
                      <LinkButton href="/koszyk" variant="primary" size="sm" fullWidth>
                        <IconShoppingCart className="h-3.5 w-3.5" />
                        {tr('W koszyku — opłać', 'In cart — checkout')}
                      </LinkButton>
                    ) : (
                      <button
                        type="button"
                        onClick={() => {
                          const pObj = participants?.find((p) => p.id === selectedParticipant) ?? null;
                          cart.addPass({
                            passOfferId: offer.id,
                            passTitle: offer.name,
                            passSummary: `${creditsText} · ${offer.validity_days} ${tr('dni', 'days')}`,
                            activityId: offer.activity_id,
                            activitySlug: offer.activity_slug ?? activity.slug,
                            organizerName: offer.organizer_name,
                            organizerSlug: offer.organizer_slug,
                            coverImageUrl: activity.cover_image_url,
                            participantId: pObj?.id ?? null,
                            participantName: pObj
                              ? participantDisplayName(pObj.first_name, pObj.last_name)
                              : null,
                            priceMinor: offer.price_minor,
                            currency: offer.currency,
                          });
                          setPassNotice(
                            tr('Dodano karnet do koszyka.', 'Pass added to cart.'),
                          );
                        }}
                        className={composeButtonClasses('soft', 'sm', true)}
                      >
                        <IconShoppingCart className="h-3.5 w-3.5" />
                        {tr('Dodaj karnet do koszyka', 'Add pass to cart')}
                      </button>
                    )}
                  </Card>
                );
              })}
            </div>
          </section>
        ) : null}

        <section>
          <h2 className="font-display text-lg font-semibold text-ink">
            {tr('Grupy i terminy', 'Groups & schedule')}
          </h2>
          {groups.length === 0 ? (
            <Card padding="md" className="mt-4">
              <p className="text-sm leading-relaxed text-ink-secondary">
                {tr(
                  'Organizator nie ma obecnie aktywnych grup. Skontaktuj się z nim, aby poznać planowane terminy.',
                  'The organizer currently has no active groups. Contact them to learn about upcoming dates.',
                )}
              </p>
            </Card>
          ) : (
            <div className="mt-4 space-y-4">
              {groups.map((group) => (
                <GroupCardView
                  key={group.id}
                  group={group}
                  activeBookings={activeBookings}
                />
              ))}
            </div>
          )}
        </section>
        {activity.delivery_mode !== 'online' && (activity.city || activity.address_line) ? (
          <section className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-display text-lg font-semibold text-ink">
                {tr('Lokalizacja', 'Location')}
              </h2>
              <a
                href={`https://www.openstreetmap.org/search?query=${encodeURIComponent(
                  [activity.address_line, activity.city].filter(Boolean).join(', '),
                )}`}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-xs font-semibold text-brand-600 hover:underline"
              >
                {tr('Otwórz mapę', 'Open map')}
                <IconExternalLink className="h-3.5 w-3.5" />
              </a>
            </div>
            <Card padding="md">
              <p className="inline-flex items-center gap-2 text-sm text-ink-secondary">
                <IconMapPin className="h-4 w-4 text-brand-500" />
                {[activity.address_line, activity.city].filter(Boolean).join(', ')}
              </p>
            </Card>
          </section>
        ) : null}

        <ActivityReviewsSection slug={activity.slug} onReviewsChanged={onReviewsChanged} />
      </div>

      <aside className="space-y-5 lg:sticky lg:top-20">
        <Card padding="md">
          <div className="flex items-baseline gap-2">
            <span className="font-display text-3xl font-bold tracking-tight text-ink tabular-nums">
              {price}
            </span>
            <span className="text-xs text-ink-muted">{priceSuffix}</span>
          </div>
          <dl className="mt-5 space-y-2.5 border-t border-line pt-4 text-sm">
            <div className="flex items-start justify-between gap-3">
              <dt className="text-ink-muted">{tr('Forma', 'Format')}</dt>
              <dd className="text-right font-medium text-ink">{deliveryLabel}</dd>
            </div>
            <div className="flex items-start justify-between gap-3">
              <dt className="text-ink-muted">{tr('Lokalizacja', 'Location')}</dt>
              <dd className="text-right font-medium text-ink">{location}</dd>
            </div>
            <div className="flex items-start justify-between gap-3">
              <dt className="text-ink-muted">{tr('Wiek', 'Age')}</dt>
              <dd className="text-right font-medium text-ink">{age}</dd>
            </div>
            <div className="flex items-start justify-between gap-3">
              <dt className="text-ink-muted">{tr('Kategoria', 'Category')}</dt>
              <dd className="text-right font-medium text-ink">{categoryLabel}</dd>
            </div>
            {activity.address_line ? (
              <div className="flex items-start justify-between gap-3">
                <dt className="text-ink-muted">{tr('Adres', 'Address')}</dt>
                <dd className="text-right font-medium text-ink">{activity.address_line}</dd>
              </div>
            ) : null}
            <div className="flex items-start justify-between gap-3">
              <dt className="text-ink-muted">{tr('Anulowanie', 'Cancellation')}</dt>
              <dd className="text-right font-medium text-ink">
                {cancellationPolicyLabel(
                  activity.cancellation_policy,
                  activity.free_cancellation_hours,
                  locale,
                )}
              </dd>
            </div>
            {(activity.sibling_discount_percent ?? 0) > 0 ? (
              <div className="flex items-start justify-between gap-3">
                <dt className="text-ink-muted">{tr('Rodzeństwo', 'Siblings')}</dt>
                <dd className="text-right font-semibold text-success-600">
                  -{activity.sibling_discount_percent}%
                </dd>
              </div>
            ) : null}
          </dl>
        </Card>

        <BookingSection
          activity={activity}
          groups={groups}
          participants={participants}
          participantsLoading={participantsLoading}
          participantsError={participantsError}
          activeBookings={activeBookings}
          waitlistEntries={waitlistEntries}
          matchingPasses={matchingPasses}
          selectedParticipant={selectedParticipant}
          onSelectedParticipant={onSelectedParticipant}
          selectedSession={selectedSession}
          onSelectedSession={onSelectedSession}
          bookingBusy={bookingBusy}
          waitlistBusy={waitlistBusy}
          bookingError={bookingError}
          bookingSuccess={bookingSuccess}
          cancelNotice={cancelNotice}
          cancelError={cancelError}
          onBook={onBook}
          onJoinWaitlist={onJoinWaitlist}
          onLeaveWaitlist={onLeaveWaitlist}
          onResetSuccess={onResetSuccess}
          onRequestCancel={onRequestCancel}
        />
      </aside>

      <Modal
        open={reportOpen}
        onClose={() => setReportOpen(false)}
        title={tr('Zgłoś ofertę', 'Report listing')}
        subtitle={tr(
          'Opisz krótko powód zgłoszenia tej oferty moderatorowi.',
          'Briefly describe why you are reporting this listing to a moderator.',
        )}
        size="sm"
        footer={
          <>
            <button
              type="button"
              onClick={() => setReportOpen(false)}
              className={composeButtonClasses('secondary', 'sm', false)}
            >
              {tr('Anuluj', 'Cancel')}
            </button>
            <button
              type="button"
              disabled={reportBusy || reportReason.trim().length < 3}
              onClick={() => void submitReport()}
              className={composeButtonClasses('primary', 'sm', false)}
            >
              {reportBusy
                ? tr('Wysyłanie...', 'Sending...')
                : tr('Wyślij zgłoszenie', 'Submit report')}
            </button>
          </>
        }
      >
        <textarea
          rows={4}
          maxLength={1000}
          value={reportReason}
          onChange={(event) => setReportReason(event.target.value)}
          placeholder={tr(
            'Np. nieaktualne informacje, naruszenie regulaminu, spam...',
            'E.g. outdated information, terms violation, spam...',
          )}
          className="w-full rounded-[var(--radius-control)] border border-line-strong bg-surface px-3.5 py-2.5 text-sm text-ink placeholder:text-ink-muted focus:border-brand-500 focus-ring"
        />
      </Modal>
    </div>
  );
}
