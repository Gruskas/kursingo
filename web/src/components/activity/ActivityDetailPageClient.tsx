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
  IconSparkles,
  IconStar,
  IconUsers,
} from '@/components/design-system/icons';
import { Container } from '@/components/design-system/Layout';
import { deleteVoid, errorMessage, getJson, postJson } from '@/lib/api';
import { downloadIcsEvent, googleCalendarUrl } from '@/lib/calendar';
import {
  formatAgeRangeOr,
  formatDatetimeLocalPl,
  formatIsoDatePl,
  formatPriceMinor,
  formatTimeLocalPl,
  isValidSlug,
  participantDisplayName,
  priceUnitSuffixPl,
  safeWebsiteUrl,
  deliveryModeLabelPl,
} from '@/lib/format';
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
  WaitlistEntryDto,
  WaitlistJoinRequest,
  WaitlistListResponse,
} from '@/lib/types';
import { useFavorites } from '@/lib/useFavorites';
import { useAuth } from '@/providers/AuthProvider';

function locationText(city: string | null, mode: DeliveryModeDto): string {
  if (mode === 'online') return 'Online';
  if (city) return city;
  return 'Do ustalenia z organizatorem';
}

function groupDates(group: ActivityGroupDto): string {
  if (group.starts_on && group.ends_on) {
    return `${formatIsoDatePl(group.starts_on)} – ${formatIsoDatePl(group.ends_on)}`;
  }
  if (group.starts_on) return `od ${formatIsoDatePl(group.starts_on)}`;
  if (group.ends_on) return `do ${formatIsoDatePl(group.ends_on)}`;
  return 'Termin ustalany z organizatorem';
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
  const schedule = group.schedule_label ?? 'Elastyczny grafik';
  const dates = groupDates(group);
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
              Jesteś w tej grupie
            </Badge>
          ) : null}
        </div>
        <div className="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-ink-secondary">
          <span className="inline-flex items-center gap-1.5">
            <IconCalendar className="h-3.5 w-3.5 text-ink-muted" />
            {schedule}
          </span>
          <span className="inline-flex items-center gap-1.5">
            <IconUsers className="h-3.5 w-3.5 text-ink-muted" />
            Maks. {group.capacity} osób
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
                    {formatDatetimeLocalPl(session.starts_at)}
                  </span>
                  {isBooked ? (
                    <Badge tone="success">Zapisano</Badge>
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
                    ? 'Brak wolnych miejsc'
                    : `${session.seats_left} / ${session.capacity} miejsc wolnych`}
                </span>
              </div>
            );
          })}
        </div>
      ) : (
        <p className="mt-3 text-xs text-ink-muted">
          Brak zaplanowanych sesji — organizator poda terminy wkrótce.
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
  const full = session.seats_left <= 0 && !isBooked;
  const inputId = `booking-session-${session.id}`;
  const when = `${formatDatetimeLocalPl(session.starts_at)} – ${formatTimeLocalPl(session.ends_at)}`;
  const seats =
    session.seats_left <= 0
      ? 'Brak wolnych miejsc · dostępna lista rezerwowa'
      : `${session.seats_left} / ${session.capacity} miejsc wolnych`;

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
              Zapisano
            </span>
          ) : isWaitlisted ? (
            <span className="inline-flex items-center rounded-full bg-brand-100 px-2 py-0.5 text-[10px] font-semibold text-brand-700">
              Lista rezerwowa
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
  onBook: () => void;
  onJoinWaitlist: () => void;
  onLeaveWaitlist: (entryId: string) => void;
  onResetSuccess: () => void;
  onRequestCancel: (booking: BookingSummary) => void;
}

function BookingSection(props: BookingSectionProps) {
  const auth = useAuth();
  const {
    activity,
    groups,
    participants,
    participantsLoading,
    participantsError,
    activeBookings,
    waitlistEntries,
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

  const selectedIsFull = Boolean(selectedSessionObj && selectedSessionObj.seats_left <= 0);

  const locationStr = [activity.address_line, activity.city].filter(Boolean).join(', ') || undefined;

  let body: React.ReactNode;

  if (!auth.loaded) {
    body = <p className="mt-3 text-sm text-ink-secondary">Sprawdzanie sesji...</p>;
  } else if (!auth.isLoggedIn) {
    body = (
      <div className="mt-3 space-y-3">
        <p className="text-sm leading-relaxed text-ink-secondary">
          Zaloguj się, aby zapisać siebie lub dziecko na wybrane zajęcia.
        </p>
        <LinkButton href="/logowanie" variant="primary" size="md" fullWidth>
          Zaloguj się, aby zarezerwować
        </LinkButton>
        <LinkButton href="/rejestracja" variant="secondary" size="sm" fullWidth>
          Nie masz konta? Zarejestruj się
        </LinkButton>
      </div>
    );
  } else if (bookingSuccess) {
    body = (
      <div className="mt-3 space-y-3">
        <div className="rounded-[var(--radius-control)] border border-success-600/20 bg-success-50 p-4">
          <p className="inline-flex items-center gap-1.5 text-sm font-semibold text-success-600">
            <IconCheckCircle className="h-4 w-4" />
            Rezerwacja potwierdzona
          </p>
          <p className="mt-2 text-sm font-semibold text-ink">
            {bookingSuccess.activity_title}
          </p>
          <p className="mt-1 text-xs text-ink-secondary">
            {formatDatetimeLocalPl(bookingSuccess.session_starts_at)}
          </p>
          <p className="mt-1 text-xs text-ink-secondary">
            Uczestnik: {bookingSuccess.participant_name}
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
                  description: `Grupa: ${bookingSuccess.group_name}, Uczestnik: ${bookingSuccess.participant_name}`,
                  location: locationStr,
                })
              }
              className={composeButtonClasses('secondary', 'sm', false, 'h-8 px-2.5 text-xs')}
            >
              <IconDownload className="h-3.5 w-3.5" />
              Pobierz .ics
            </button>
            <a
              href={googleCalendarUrl({
                id: bookingSuccess.id,
                title: bookingSuccess.activity_title,
                startsAt: bookingSuccess.session_starts_at,
                endsAt: bookingSuccess.session_ends_at,
                description: `Grupa: ${bookingSuccess.group_name}, Uczestnik: ${bookingSuccess.participant_name}`,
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
              Dołączono Cię automatycznie do czatu Twojej grupy oraz czatu ogólnego zajęć.
            </p>
            {bookingSuccess.group_chat_thread_id ? (
              <LinkButton
                href={`/wiadomosci?watek=${bookingSuccess.group_chat_thread_id}`}
                variant="primary"
                size="sm"
                fullWidth
              >
                <IconMessage className="h-4 w-4" />
                Otwórz czat grupy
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
                Czat ogólny zajęć
              </LinkButton>
            ) : null}
          </div>
        ) : null}
        <button
          type="button"
          onClick={onResetSuccess}
          className={composeButtonClasses('secondary', 'sm', true)}
        >
          Zarezerwuj kolejne miejsce
        </button>
        <Link
          href="/konto"
          className="block text-center text-xs font-medium text-brand-600 hover:text-brand-700"
        >
          Przejdź do mojego konta
        </Link>
      </div>
    );
  } else if (participantsLoading) {
    body = <p className="mt-3 text-sm text-ink-secondary">Pobieranie listy uczestników...</p>;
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
          Przejdź do konta
        </LinkButton>
      </div>
    );
  } else if (!participants) {
    body = <p className="mt-3 text-sm text-ink-secondary">Pobieranie listy uczestników...</p>;
  } else if (participants.length === 0) {
    body = (
      <div className="mt-3 space-y-3">
        <p className="text-sm leading-relaxed text-ink-secondary">
          Aby zarezerwować miejsce, dodaj najpierw uczestnika w swoim koncie.
        </p>
        <LinkButton href="/konto" variant="primary" size="md" fullWidth>
          Dodaj uczestnika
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
              Uczestnik
            </label>
            <Link href="/konto" className="text-xs font-medium text-brand-600 hover:text-brand-700">
              Dodaj uczestnika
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
          <p className="text-xs font-medium text-ink-secondary">Termin</p>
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
              Organizator nie ogłosił jeszcze terminów.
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
                    description: `Grupa: ${selectedExistingBooking.group_name}, Uczestnik: ${selectedExistingBooking.participant_name}`,
                    location: locationStr,
                  })
                }
                className={composeButtonClasses('secondary', 'sm', true, 'text-xs')}
              >
                <IconDownload className="h-3.5 w-3.5" />
                Kalendarz .ics
              </button>
              <a
                href={googleCalendarUrl({
                  id: selectedExistingBooking.id,
                  title: selectedExistingBooking.activity_title,
                  startsAt: selectedExistingBooking.session_starts_at,
                  endsAt: selectedExistingBooking.session_ends_at,
                  description: `Grupa: ${selectedExistingBooking.group_name}, Uczestnik: ${selectedExistingBooking.participant_name}`,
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
                Anuluj rezerwację
              </button>
            ) : (
              <p className="text-center text-xs font-medium text-success-600">
                Jesteś zapisany na ten termin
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
                Otwórz czat grupy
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
              {waitlistBusy ? 'Aktualizowanie...' : 'Wypisz z listy rezerwowej'}
            </button>
          ) : (
            <button
              type="button"
              disabled={waitlistBusy || selectedSession === '' || selectedParticipant === ''}
              onClick={onJoinWaitlist}
              className={composeButtonClasses('soft', 'md', true)}
            >
              {waitlistBusy ? 'Zapisywanie...' : 'Dołącz do listy rezerwowej'}
            </button>
          )
        ) : (
          <button
            type="button"
            disabled={
              bookingBusy ||
              !hasSessions ||
              selectedSession === '' ||
              selectedParticipant === ''
            }
            onClick={onBook}
            className={composeButtonClasses('primary', 'md', true)}
          >
            {bookingBusy ? 'Rezerwowanie...' : 'Zarezerwuj miejsce'}
          </button>
        )}

        <p className="text-[11px] leading-relaxed text-ink-muted">
          Rezerwacja jest bezpłatna — płatność ustalasz bezpośrednio z organizatorem.
        </p>
      </div>
    );
  }

  return (
    <Card padding="lg">
      <h2 className="font-display text-lg font-semibold text-ink">Zarezerwuj miejsce</h2>
      {body}
    </Card>
  );
}

export default function ActivityDetailPage() {
  const auth = useAuth();
  const router = useRouter();
  const params = useParams<{ slug: string }>();
  const slug = params?.slug ?? '';

  const [detail, setDetail] = useState<ActivityDetail | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [reloadToken, setReloadToken] = useState(0);

  const [dmBusy, setDmBusy] = useState(false);
  const [dmError, setDmError] = useState<string | null>(null);

  const [participants, setParticipants] = useState<ParticipantDto[] | null>(null);
  const [participantsLoading, setParticipantsLoading] = useState(false);
  const [participantsError, setParticipantsError] = useState<string | null>(null);
  const [allBookings, setAllBookings] = useState<BookingSummary[]>([]);
  const [waitlistEntries, setWaitlistEntries] = useState<WaitlistEntryDto[]>([]);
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
      setLoadError('Nie znaleziono takich zajęć.');
      return;
    }

    let active = true;
    setLoadError(null);

    getJson<ActivityDetail>(`/api/v1/activities/${slug}`)
      .then((payload) => {
        if (!active) return;
        setDetail(payload);
        setLoadError(null);
      })
      .catch((error: unknown) => {
        if (!active) return;
        setLoadError(errorMessage(error, 'Nie znaleziono takich zajęć.'));
      });

    return () => {
      active = false;
    };
  }, [slug, reloadToken]);

  useEffect(() => {
    if (!auth.user) {
      setParticipants(null);
      setParticipantsError(null);
      setParticipantsLoading(false);
      setSelectedParticipant('');
      return;
    }
    if (participants !== null) return;

    let active = true;
    setParticipantsLoading(true);
    getJson<ParticipantListResponse>('/api/v1/participants')
      .then((payload) => {
        if (!active) return;
        setParticipants(payload.items);
        setParticipantsError(null);
      })
      .catch((error: unknown) => {
        if (!active) return;
        setParticipantsError(errorMessage(error));
      })
      .finally(() => {
        if (active) setParticipantsLoading(false);
      });

    return () => {
      active = false;
    };
  }, [auth.user, participants]);

  useEffect(() => {
    if (!auth.user) {
      setAllBookings([]);
      setWaitlistEntries([]);
      return;
    }

    let active = true;
    getJson<BookingListResponse>('/api/v1/bookings')
      .then((payload) => {
        if (active) setAllBookings(payload.items);
      })
      .catch(() => {
        // non-blocking
      });

    getJson<WaitlistListResponse>('/api/v1/waitlist')
      .then((payload) => {
        if (active) setWaitlistEntries(payload.items);
      })
      .catch(() => {
        // non-blocking
      });

    return () => {
      active = false;
    };
  }, [auth.user, reloadToken]);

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

  const onBook = () => {
    setBookingError(null);
    setCancelNotice(null);
    setCancelError(null);
    if (!selectedSession) {
      setBookingError('Wybierz termin zajęć.');
      return;
    }
    if (!selectedParticipant) {
      setBookingError('Wybierz uczestnika.');
      return;
    }

    setBookingBusy(true);
    const payload: CreateBookingRequest = {
      session_id: selectedSession,
      participant_id: selectedParticipant,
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
        `Rezerwacja dla „${updated.participant_name}” została anulowana.`,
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
        setCancelNotice('Dodano uczestnika na listę rezerwową tego terminu.');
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
        setCancelNotice('Usunięto wpis z listy rezerwowej.');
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
            aria-label="Ścieżka nawigacji"
            className="flex flex-wrap items-center gap-2 text-xs text-ink-muted"
          >
            <Link href="/" className="transition-colors hover:text-ink">
              Strona główna
            </Link>
            <span aria-hidden="true">/</span>
            <Link href="/szukaj" className="transition-colors hover:text-ink">
              Zajęcia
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
            Wróć do wyszukiwania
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
              onReviewsChanged={() => setReloadToken((t) => t + 1)}
            />
          ) : loadError ? (
            <Card padding="lg" className="mt-6 text-center">
              <p className="font-display text-lg font-semibold text-ink">
                Nie znaleziono zajęć
              </p>
              <p className="mt-2 text-sm text-ink-secondary">{loadError}</p>
              <div className="mt-5 flex justify-center">
                <LinkButton href="/szukaj" variant="primary" size="md">
                  Wróć do wyszukiwania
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
        title="Wypisać się z terminu?"
        description={
          cancelTarget
            ? `Rezerwacja dla „${cancelTarget.participant_name}” w grupie „${cancelTarget.group_name}” (${formatDatetimeLocalPl(cancelTarget.session_starts_at)}) zostanie anulowana, a miejsce wróci do puli.`
            : ''
        }
        confirmLabel={cancelling ? 'Anulowanie...' : 'Tak, anuluj rezerwację'}
        cancelLabel="Zostaw rezerwację"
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
  onBook: () => void;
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
  const router = useRouter();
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

  const deliveryLabel = deliveryModeLabelPl(activity.delivery_mode);
  const price = formatPriceMinor(activity.price_minor, activity.currency);
  const priceSuffix = priceUnitSuffixPl(activity.price_unit);
  const age = formatAgeRangeOr(activity.min_age_years, activity.max_age_years);
  const location = locationText(activity.city, activity.delivery_mode);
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
      setReportNotice('Dziękujemy za zgłoszenie. Moderator zweryfikuje ofertę.');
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
                  {activity.category_name}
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
              <Badge tone="brand">{activity.category_name}</Badge>
              <Badge tone="neutral">{deliveryLabel}</Badge>
              {activeBookings.length > 0 ? (
                <Badge tone="success">
                  <IconCheckCircle className="h-3 w-3" />
                  Jesteś zapisany
                </Badge>
              ) : null}
              {activity.is_featured ? (
                <Badge tone="brand" className="border-brand-500 bg-brand-500 text-white">
                  <IconStar className="h-3 w-3" />
                  Wyróżnione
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
                {fav ? 'W ulubionych' : 'Zapisz'}
              </button>
              {auth.isLoggedIn && !isSelf ? (
                <button
                  type="button"
                  onClick={() => setReportOpen(true)}
                  className="text-xs font-medium text-ink-muted hover:text-danger-600 cursor-pointer px-2 py-1"
                >
                  Zgłoś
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
                    Zweryfikowany
                  </Badge>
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
                  Zobacz profil i inne zajęcia
                  <IconArrowRight className="h-3.5 w-3.5" />
                </Link>
                {website ? (
                  <a
                    href={website}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 text-xs font-medium text-ink-secondary hover:text-brand-600"
                  >
                    Strona www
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
                Zaloguj się, aby napisać do organizatora
              </Link>
            ) : isSelf ? (
              <Link
                href="/wiadomosci"
                className="inline-flex items-center gap-1.5 text-xs font-medium text-brand-600 transition-colors hover:text-brand-700"
              >
                <IconMessage className="h-3.5 w-3.5" />
                Otwórz wiadomości do tych zajęć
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
                  {dmBusy ? 'Otwieranie rozmowy...' : 'Napisz wiadomość prywatną'}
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
          <h2 className="font-display text-lg font-semibold text-ink">O zajęciach</h2>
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

        <section>
          <h2 className="font-display text-lg font-semibold text-ink">Grupy i terminy</h2>
          {groups.length === 0 ? (
            <Card padding="md" className="mt-4">
              <p className="text-sm leading-relaxed text-ink-secondary">
                Organizator nie ma obecnie aktywnych grup. Skontaktuj się z nim, aby
                poznać planowane terminy.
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
              <h2 className="font-display text-lg font-semibold text-ink">Lokalizacja</h2>
              <a
                href={`https://www.openstreetmap.org/search?query=${encodeURIComponent(
                  [activity.address_line, activity.city].filter(Boolean).join(', '),
                )}`}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 text-xs font-semibold text-brand-600 hover:underline"
              >
                Otwórz mapę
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
              <dt className="text-ink-muted">Forma</dt>
              <dd className="text-right font-medium text-ink">{deliveryLabel}</dd>
            </div>
            <div className="flex items-start justify-between gap-3">
              <dt className="text-ink-muted">Lokalizacja</dt>
              <dd className="text-right font-medium text-ink">{location}</dd>
            </div>
            <div className="flex items-start justify-between gap-3">
              <dt className="text-ink-muted">Wiek</dt>
              <dd className="text-right font-medium text-ink">{age}</dd>
            </div>
            <div className="flex items-start justify-between gap-3">
              <dt className="text-ink-muted">Kategoria</dt>
              <dd className="text-right font-medium text-ink">{activity.category_name}</dd>
            </div>
            {activity.address_line ? (
              <div className="flex items-start justify-between gap-3">
                <dt className="text-ink-muted">Adres</dt>
                <dd className="text-right font-medium text-ink">{activity.address_line}</dd>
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
        title="Zgłoś ofertę"
        subtitle="Opisz krótko powód zgłoszenia tej oferty moderatorowi."
        size="sm"
        footer={
          <>
            <button
              type="button"
              onClick={() => setReportOpen(false)}
              className={composeButtonClasses('secondary', 'sm', false)}
            >
              Anuluj
            </button>
            <button
              type="button"
              disabled={reportBusy || reportReason.trim().length < 3}
              onClick={() => void submitReport()}
              className={composeButtonClasses('primary', 'sm', false)}
            >
              {reportBusy ? 'Wysyłanie...' : 'Wyślij zgłoszenie'}
            </button>
          </>
        }
      >
        <textarea
          rows={4}
          maxLength={1000}
          value={reportReason}
          onChange={(event) => setReportReason(event.target.value)}
          placeholder="Np. nieaktualne informacje, naruszenie regulaminu, spam..."
          className="w-full rounded-[var(--radius-control)] border border-line-strong bg-surface px-3.5 py-2.5 text-sm text-ink placeholder:text-ink-muted focus:border-brand-500 focus-ring"
        />
      </Modal>
    </div>
  );
}
