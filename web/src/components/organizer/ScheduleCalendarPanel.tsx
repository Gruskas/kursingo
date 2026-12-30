'use client';

import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';

import { Badge } from '@/components/design-system/Badge';
import { composeButtonClasses } from '@/components/design-system/Button';
import { Card } from '@/components/design-system/Card';
import { Modal } from '@/components/design-system/Modal';
import {
  IconArrowLeft,
  IconArrowRight,
  IconCalendar,
  IconCheck,
  IconChevronDown,
  IconClock,
  IconCopy,
  IconExternalLink,
  IconGlobe,
  IconUsers,
} from '@/components/design-system/icons';
import {
  INPUT_CLASS,
  LABEL_CLASS,
  SELECT_CLASS,
  TEXTAREA_CLASS,
  datetimeLocalToRfc3339,
  isoToDatetimeLocal,
  sessionStatusLabel,
  sessionStatusTone,
  trimmedOption,
} from '@/components/organizer/shared';
import { errorMessage, getJson, postJson } from '@/lib/api';
import {
  formatDatetimeLocalPl,
  formatTimeLocalPl,
  safeWebsiteUrl,
} from '@/lib/format';
import type {
  CancelSessionRequest,
  CancelSessionResponse,
  OrganizationMemberRole,
  OrganizerActivitySummary,
  OrganizerMemberDto,
  OrganizerScheduleResponse,
  RescheduleSessionRequest,
  ScheduleSessionDto,
} from '@/lib/types';
import { useLocale } from '@/providers/LocaleProvider';

type CalendarViewMode = 'week' | 'month';

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function toIsoDate(d: Date): string {
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}

function startOfWeekMonday(date: Date): Date {
  const copy = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  const day = copy.getDay();
  const diff = day === 0 ? -6 : 1 - day;
  copy.setDate(copy.getDate() + diff);
  return copy;
}

function addDays(date: Date, days: number): Date {
  const copy = new Date(date.getFullYear(), date.getMonth(), date.getDate());
  copy.setDate(copy.getDate() + days);
  return copy;
}

function getMonthGridBounds(anchor: Date): {
  gridStart: Date;
  gridEnd: Date;
  days: Date[];
} {
  const firstOfMonth = new Date(anchor.getFullYear(), anchor.getMonth(), 1);
  const lastOfMonth = new Date(anchor.getFullYear(), anchor.getMonth() + 1, 0);
  const gridStart = startOfWeekMonday(firstOfMonth);
  const lastDow = lastOfMonth.getDay();
  const trailing = lastDow === 0 ? 0 : 7 - lastDow;
  const gridEnd = addDays(lastOfMonth, trailing);
  const days: Date[] = [];
  for (let cur = new Date(gridStart); cur <= gridEnd; cur = addDays(cur, 1)) {
    days.push(new Date(cur));
  }
  return { gridStart, gridEnd, days };
}

function SessionActionModal({
  session,
  conflictLabels,
  teamMembers,
  canCancel,
  onOpenRoster,
  onOpenActivity,
  onUpdated,
  onClose,
}: {
  session: ScheduleSessionDto;
  conflictLabels: string[];
  teamMembers: OrganizerMemberDto[];
  canCancel: boolean;
  onOpenRoster: (activityId: string) => void;
  onOpenActivity: (activityId: string) => void;
  onUpdated: (message: string) => void;
  onClose: () => void;
}) {
  const { locale, tr } = useLocale();
  const isCancelled =
    session.status.trim().toLowerCase() === 'cancelled' ||
    session.status.trim().toLowerCase() === 'canceled';

  const [tab, setTab] = useState<'details' | 'reschedule' | 'cancel'>('details');
  const [startsAt, setStartsAt] = useState(() => isoToDatetimeLocal(session.starts_at));
  const [endsAt, setEndsAt] = useState(() => isoToDatetimeLocal(session.ends_at));
  const [instructorId, setInstructorId] = useState(session.instructor_member_id ?? '');
  const [rescheduleReason, setRescheduleReason] = useState('');
  const [notifyReschedule, setNotifyReschedule] = useState(true);

  const [cancelReason, setCancelReason] = useState('');
  const [notifyCancel, setNotifyCancel] = useState(true);

  const [copiedLink, setCopiedLink] = useState(false);
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const safeMeetingUrl = safeWebsiteUrl(session.meeting_url);

  const copyMeetingUrl = async () => {
    if (!session.meeting_url) return;
    try {
      await navigator.clipboard.writeText(session.meeting_url);
      setCopiedLink(true);
      window.setTimeout(() => setCopiedLink(false), 2000);
    } catch {
      // ignore
    }
  };

  const submitReschedule = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (busy) return;
    const startIso = datetimeLocalToRfc3339(startsAt);
    const endIso = datetimeLocalToRfc3339(endsAt);
    if (!startIso || !endIso) {
      setErrorMsg(
        tr('Podaj nową datę rozpoczęcia i zakończenia.', 'Enter new start and end times.'),
      );
      return;
    }
    setBusy(true);
    setErrorMsg(null);
    try {
      const payload: RescheduleSessionRequest = {
        starts_at: startIso,
        ends_at: endIso,
        reason: trimmedOption(rescheduleReason),
        instructor_member_id: trimmedOption(instructorId),
        notify_chat: notifyReschedule,
      };
      await postJson<RescheduleSessionRequest, ScheduleSessionDto>(
        `/api/v1/organizer/sessions/${session.session_id}/reschedule`,
        payload,
      );
      onUpdated(
        notifyReschedule
          ? tr(
              'Termin został przełożony, a komunikat wysłano na czat grupy.',
              'Session rescheduled and participants notified in group chat.',
            )
          : tr('Termin został przełożony.', 'Session rescheduled.'),
      );
    } catch (err) {
      setErrorMsg(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const submitCancel = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (busy) return;
    const reason = cancelReason.trim();
    if (reason.length < 3) {
      setErrorMsg(
        tr(
          'Podaj powód odwołania (co najmniej 3 znaki).',
          'Enter a cancellation reason (at least 3 characters).',
        ),
      );
      return;
    }
    setBusy(true);
    setErrorMsg(null);
    try {
      const payload: CancelSessionRequest = {
        reason,
        notify_chat: notifyCancel,
      };
      const res = await postJson<CancelSessionRequest, CancelSessionResponse>(
        `/api/v1/organizer/sessions/${session.session_id}/cancel`,
        payload,
      );
      onUpdated(
        tr(
          `Termin został odwołany. Anulowano rezerwacji: ${res.cancelled_bookings_count}, zwrócono wejść z karnetów: ${res.refunded_passes_count}.`,
          `Session cancelled. Bookings refunded: ${res.cancelled_bookings_count}, pass credits restored: ${res.refunded_passes_count}.`,
        ),
      );
    } catch (err) {
      setErrorMsg(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  const activeInstructors = teamMembers.filter((m) => m.status !== 'inactive');

  return (
    <Modal
      open
      onClose={busy ? () => {} : onClose}
      title={session.activity_title}
      subtitle={`${session.group_name} · ${formatDatetimeLocalPl(session.starts_at, locale)} – ${formatTimeLocalPl(session.ends_at)}`}
      size="md"
    >
      <div className="space-y-4">
        {!isCancelled ? (
          <div className="flex gap-1 rounded-xl border border-line bg-surface-subtle p-1">
            <button
              type="button"
              onClick={() => {
                setTab('details');
                setErrorMsg(null);
              }}
              className={`flex-1 rounded-lg py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                tab === 'details' ? 'bg-surface text-ink shadow-xs' : 'text-ink-secondary'
              }`}
            >
              {tr('Szczegóły', 'Details')}
            </button>
            <button
              type="button"
              onClick={() => {
                setTab('reschedule');
                setErrorMsg(null);
              }}
              className={`flex-1 rounded-lg py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                tab === 'reschedule' ? 'bg-surface text-ink shadow-xs' : 'text-ink-secondary'
              }`}
            >
              {tr('Przełóż termin', 'Reschedule')}
            </button>
            {canCancel ? (
              <button
                type="button"
                onClick={() => {
                  setTab('cancel');
                  setErrorMsg(null);
                }}
                className={`flex-1 rounded-lg py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                  tab === 'cancel'
                    ? 'bg-danger-600 text-white shadow-xs'
                    : 'text-danger-600 hover:bg-danger-50'
                }`}
              >
                {tr('Odwołaj', 'Cancel')}
              </button>
            ) : null}
          </div>
        ) : null}

        {conflictLabels.length > 0 ? (
          <div className="rounded-xl border border-warning-600/30 bg-warning-50 px-3.5 py-2.5 text-xs text-warning-600">
            <p className="font-semibold">
              {tr('Wykryto konflikt w grafiku:', 'Schedule conflict detected:')}
            </p>
            <ul className="mt-1 list-disc pl-4 space-y-0.5">
              {conflictLabels.map((lbl, idx) => (
                <li key={idx}>{lbl}</li>
              ))}
            </ul>
          </div>
        ) : null}

        {tab === 'details' ? (
          <div className="space-y-4">
            <dl className="grid grid-cols-2 gap-3 rounded-xl border border-line bg-canvas/60 p-3.5 text-xs">
              <div>
                <dt className="text-ink-muted">{tr('Status', 'Status')}</dt>
                <dd className="mt-1">
                  <Badge tone={sessionStatusTone(session.status)}>
                    {sessionStatusLabel(session.status, locale)}
                  </Badge>
                </dd>
              </div>
              <div>
                <dt className="text-ink-muted">{tr('Obłożenie', 'Occupancy')}</dt>
                <dd className="mt-1 font-semibold tabular-nums text-ink">
                  {session.booked_count} / {session.capacity}
                </dd>
              </div>
              <div>
                <dt className="text-ink-muted">{tr('Prowadzący', 'Instructor')}</dt>
                <dd className="mt-1 font-medium text-ink">
                  {session.instructor_name ?? tr('Nieprzypisany', 'Unassigned')}
                </dd>
              </div>
              <div>
                <dt className="text-ink-muted">{tr('Forma', 'Delivery')}</dt>
                <dd className="mt-1 font-medium text-ink">
                  {session.delivery_mode === 'online'
                    ? 'Online'
                    : session.delivery_mode === 'hybrid'
                      ? tr('Hybrydowo', 'Hybrid')
                      : tr('Stacjonarnie', 'In-person')}
                </dd>
              </div>
            </dl>

            {session.rescheduled_from_starts_at ? (
              <p className="rounded-xl border border-brand-200 bg-brand-50/70 px-3 py-2 text-xs text-brand-700">
                {tr(
                  `Przełożono z: ${formatDatetimeLocalPl(session.rescheduled_from_starts_at, 'pl')}`,
                  `Rescheduled from: ${formatDatetimeLocalPl(session.rescheduled_from_starts_at, 'en')}`,
                )}
              </p>
            ) : null}

            {session.cancel_reason ? (
              <p className="rounded-xl border border-danger-600/20 bg-danger-50 px-3 py-2 text-xs text-danger-600">
                <strong>{tr('Powód odwołania:', 'Cancellation reason:')}</strong>{' '}
                {session.cancel_reason}
              </p>
            ) : null}

            {safeMeetingUrl ? (
              <div className="rounded-xl border border-line bg-surface-subtle/50 p-3 space-y-2">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-ink-muted">
                  {tr('Link do spotkania online', 'Online meeting link')}
                </p>
                <div className="flex flex-wrap items-center gap-2">
                  <a
                    href={safeMeetingUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className={composeButtonClasses('soft', 'sm', false, 'h-8 px-2.5 text-xs')}
                  >
                    <IconExternalLink className="h-3.5 w-3.5" />
                    {tr('Otwórz spotkanie', 'Open meeting')}
                  </a>
                  <button
                    type="button"
                    onClick={() => void copyMeetingUrl()}
                    className={composeButtonClasses('secondary', 'sm', false, 'h-8 px-2.5 text-xs')}
                  >
                    {copiedLink ? (
                      <>
                        <IconCheck className="h-3.5 w-3.5 text-success-600" />
                        {tr('Skopiowano', 'Copied')}
                      </>
                    ) : (
                      <>
                        <IconCopy className="h-3.5 w-3.5" />
                        {tr('Kopiuj link', 'Copy link')}
                      </>
                    )}
                  </button>
                </div>
              </div>
            ) : null}

            <div className="flex flex-wrap items-center justify-end gap-2 border-t border-line pt-3">
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenActivity(session.activity_id);
                }}
                className={composeButtonClasses('secondary', 'sm', false)}
              >
                {tr('Przejdź do zajęć', 'Open activity')}
              </button>
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenRoster(session.activity_id);
                }}
                className={composeButtonClasses('primary', 'sm', false)}
              >
                <IconUsers className="h-4 w-4" />
                {tr('Lista zapisów', 'Booking roster')}
              </button>
            </div>
          </div>
        ) : tab === 'reschedule' ? (
          <form onSubmit={submitReschedule} noValidate className="space-y-4">
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="flex flex-col gap-1.5">
                <label htmlFor="resched-start" className={LABEL_CLASS}>
                  {tr('Nowy początek *', 'New start *')}
                </label>
                <input
                  id="resched-start"
                  type="datetime-local"
                  required
                  value={startsAt}
                  onChange={(e) => setStartsAt(e.target.value)}
                  className={INPUT_CLASS}
                />
              </div>
              <div className="flex flex-col gap-1.5">
                <label htmlFor="resched-end" className={LABEL_CLASS}>
                  {tr('Nowy koniec *', 'New end *')}
                </label>
                <input
                  id="resched-end"
                  type="datetime-local"
                  required
                  value={endsAt}
                  onChange={(e) => setEndsAt(e.target.value)}
                  className={INPUT_CLASS}
                />
              </div>
            </div>

            {activeInstructors.length > 0 ? (
              <div className="flex flex-col gap-1.5">
                <label htmlFor="resched-instructor" className={LABEL_CLASS}>
                  {tr('Prowadzący (zastępstwo / zmiana)', 'Instructor (substitute / change)')}
                </label>
                <div className="relative">
                  <select
                    id="resched-instructor"
                    value={instructorId}
                    onChange={(e) => setInstructorId(e.target.value)}
                    className={SELECT_CLASS}
                  >
                    <option value="">
                      {tr('Domyślny prowadzący grupy', 'Group default instructor')}
                    </option>
                    {activeInstructors.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.display_name}
                        {m.title ? ` — ${m.title}` : ''}
                      </option>
                    ))}
                  </select>
                  <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-ink-muted">
                    <IconChevronDown className="h-4 w-4" />
                  </span>
                </div>
              </div>
            ) : null}

            <div className="flex flex-col gap-1.5">
              <label htmlFor="resched-reason" className={LABEL_CLASS}>
                {tr('Komentarz dla uczestników (opcjonalnie)', 'Note for participants (optional)')}
              </label>
              <input
                id="resched-reason"
                type="text"
                maxLength={500}
                value={rescheduleReason}
                onChange={(e) => setRescheduleReason(e.target.value)}
                placeholder={tr('np. Zmiana godziny sali', 'e.g. Room schedule adjustment')}
                className={INPUT_CLASS}
              />
            </div>

            <label className="flex items-center gap-2.5 rounded-xl border border-line bg-surface-subtle/50 px-3.5 py-2.5 text-xs text-ink cursor-pointer">
              <input
                type="checkbox"
                checked={notifyReschedule}
                onChange={(e) => setNotifyReschedule(e.target.checked)}
                className="h-4 w-4 accent-brand-500"
              />
              <span>
                {tr(
                  'Wyślij automatyczne powiadomienie na czacie grupy',
                  'Post an automatic announcement in the group chat',
                )}
              </span>
            </label>

            {errorMsg ? (
              <p role="alert" className="text-xs font-medium text-danger-600">
                {errorMsg}
              </p>
            ) : null}

            <div className="flex justify-end gap-2">
              <button
                type="button"
                disabled={busy}
                onClick={onClose}
                className={composeButtonClasses('secondary', 'sm', false)}
              >
                {tr('Anuluj', 'Cancel')}
              </button>
              <button
                type="submit"
                disabled={busy}
                className={composeButtonClasses('primary', 'sm', false)}
              >
                {busy
                  ? tr('Zapisywanie...', 'Saving...')
                  : tr('Zapisz nowy termin', 'Save new time')}
              </button>
            </div>
          </form>
        ) : (
          <form onSubmit={submitCancel} noValidate className="space-y-4">
            <div className="rounded-xl border border-danger-600/20 bg-danger-50 p-3 text-xs leading-relaxed text-danger-600">
              {tr(
                `Odwołanie tego terminu automatycznie anuluje wszystkie aktywne rezerwacje (${session.booked_count}), oznaczy płatności online do zwrotu oraz odda wykorzystane wejścia z karnetów.`,
                `Cancelling this session automatically cancels all active bookings (${session.booked_count}), marks online payments as refunded, and restores used pass credits.`,
              )}
            </div>

            <div className="flex flex-col gap-1.5">
              <label htmlFor="cancel-reason" className={LABEL_CLASS}>
                {tr('Powód odwołania *', 'Cancellation reason *')}
              </label>
              <textarea
                id="cancel-reason"
                rows={3}
                required
                maxLength={500}
                value={cancelReason}
                onChange={(e) => setCancelReason(e.target.value)}
                placeholder={tr(
                  'np. Nagła niedyspozycja prowadzącego — zapraszamy w kolejnym terminie.',
                  'e.g. Instructor illness — we apologize for the inconvenience.',
                )}
                className={TEXTAREA_CLASS}
              />
            </div>

            <label className="flex items-center gap-2.5 rounded-xl border border-line bg-surface-subtle/50 px-3.5 py-2.5 text-xs text-ink cursor-pointer">
              <input
                type="checkbox"
                checked={notifyCancel}
                onChange={(e) => setNotifyCancel(e.target.checked)}
                className="h-4 w-4 accent-brand-500"
              />
              <span>
                {tr(
                  'Powiadom uczestników automatycznym komunikatem na czacie grupy',
                  'Notify participants automatically in the group chat',
                )}
              </span>
            </label>

            {errorMsg ? (
              <p role="alert" className="text-xs font-medium text-danger-600">
                {errorMsg}
              </p>
            ) : null}

            <div className="flex justify-end gap-2">
              <button
                type="button"
                disabled={busy}
                onClick={onClose}
                className={composeButtonClasses('secondary', 'sm', false)}
              >
                {tr('Zachowaj termin', 'Keep session')}
              </button>
              <button
                type="submit"
                disabled={busy}
                className="inline-flex h-9 items-center justify-center gap-1.5 rounded-[var(--radius-control)] bg-danger-600 px-3.5 text-sm font-medium text-white shadow-xs transition-colors hover:bg-danger-600/90 disabled:opacity-60 focus-ring cursor-pointer"
              >
                {busy
                  ? tr('Odwoływanie...', 'Cancelling...')
                  : tr('Odwołaj termin i zwróć środki', 'Cancel session & refund')}
              </button>
            </div>
          </form>
        )}
      </div>
    </Modal>
  );
}

export function ScheduleCalendarPanel({
  activities,
  teamMembers,
  myRole,
  onOpenRoster,
  onOpenActivity,
  onNotify,
  onScheduleMutated,
}: {
  activities: OrganizerActivitySummary[];
  teamMembers: OrganizerMemberDto[];
  myRole: OrganizationMemberRole;
  onOpenRoster: (activityId: string) => void;
  onOpenActivity: (activityId: string) => void;
  onNotify: (notice: { isError: boolean; message: string }) => void;
  onScheduleMutated: () => void;
}) {
  const { locale, tr } = useLocale();
  const [view, setView] = useState<CalendarViewMode>('week');
  const [anchorDate, setAnchorDate] = useState<Date>(() => new Date());
  const [activityFilter, setActivityFilter] = useState('');
  const [instructorFilter, setInstructorFilter] = useState('');
  const [includeCancelled, setIncludeCancelled] = useState(false);

  const [data, setData] = useState<OrganizerScheduleResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [refreshTick, setRefreshTick] = useState(0);
  const [activeSession, setActiveSession] = useState<ScheduleSessionDto | null>(null);

  const range = useMemo(() => {
    if (view === 'week') {
      const start = startOfWeekMonday(anchorDate);
      const days = Array.from({ length: 7 }, (_, i) => addDays(start, i));
      return {
        from: toIsoDate(days[0]),
        to: toIsoDate(days[6]),
        days,
      };
    }
    const { gridStart, gridEnd, days } = getMonthGridBounds(anchorDate);
    return {
      from: toIsoDate(gridStart),
      to: toIsoDate(gridEnd),
      days,
    };
  }, [view, anchorDate]);

  const fetchSchedule = useCallback(() => {
    let active = true;
    setLoading(true);
    setErrorMsg(null);
    const params = new URLSearchParams({
      from: range.from,
      to: range.to,
    });
    if (activityFilter) params.set('activity_id', activityFilter);
    if (instructorFilter) params.set('instructor_id', instructorFilter);
    if (includeCancelled) params.set('include_cancelled', 'true');

    getJson<OrganizerScheduleResponse>(`/api/v1/organizer/schedule?${params.toString()}`)
      .then((res) => {
        if (active) setData(res);
      })
      .catch((err: unknown) => {
        if (active) setErrorMsg(errorMessage(err));
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [range.from, range.to, activityFilter, instructorFilter, includeCancelled]);

  useEffect(() => {
    return fetchSchedule();
  }, [fetchSchedule, refreshTick]);

  const conflictMap = useMemo(() => {
    const map = new Map<string, string[]>();
    for (const c of data?.conflicts ?? []) {
      map.set(c.session_a_id, [...(map.get(c.session_a_id) ?? []), c.label]);
      map.set(c.session_b_id, [...(map.get(c.session_b_id) ?? []), c.label]);
    }
    return map;
  }, [data]);

  const sessionsByDay = useMemo(() => {
    const map = new Map<string, ScheduleSessionDto[]>();
    for (const session of data?.sessions ?? []) {
      const d = new Date(session.starts_at);
      if (Number.isNaN(d.getTime())) continue;
      const key = toIsoDate(d);
      const list = map.get(key) ?? [];
      list.push(session);
      map.set(key, list);
    }
    for (const list of map.values()) {
      list.sort((a, b) => a.starts_at.localeCompare(b.starts_at));
    }
    return map;
  }, [data]);

  const todayKey = toIsoDate(new Date());

  const periodLabel = useMemo(() => {
    const loc = locale === 'en' ? 'en-GB' : 'pl-PL';
    if (view === 'month') {
      return new Intl.DateTimeFormat(loc, { month: 'long', year: 'numeric' }).format(
        anchorDate,
      );
    }
    const fmt = new Intl.DateTimeFormat(loc, { day: 'numeric', month: 'short' });
    return `${fmt.format(range.days[0])} – ${fmt.format(range.days[6])} ${range.days[6].getFullYear()}`;
  }, [view, anchorDate, range.days, locale]);

  const navigate = (delta: number) => {
    setAnchorDate((prev) =>
      view === 'week'
        ? addDays(prev, delta * 7)
        : new Date(prev.getFullYear(), prev.getMonth() + delta, 1),
    );
  };

  const weekdayHeaders =
    locale === 'en'
      ? ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']
      : ['Pn', 'Wt', 'Śr', 'Cz', 'Pt', 'Sb', 'Nd'];

  const canCancel = myRole === 'owner' || myRole === 'manager';

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-[-0.025em] text-ink">
            {tr('Kalendarz i grafik', 'Schedule & calendar')}
          </h1>
          <p className="mt-1 text-sm text-ink-secondary">
            {tr(
              'Przeglądaj wszystkie terminy w widoku tygodnia lub miesiąca, wykrywaj kolizje i szybko przekładaj zajęcia.',
              'View all sessions by week or month, catch scheduling conflicts, and reschedule or cancel in one click.',
            )}
          </p>
        </div>

        <div className="inline-flex rounded-xl border border-line bg-surface p-1 shadow-xs">
          <button
            type="button"
            onClick={() => setView('week')}
            className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
              view === 'week' ? 'bg-brand-500 text-white' : 'text-ink-secondary hover:text-ink'
            }`}
          >
            {tr('Tydzień', 'Week')}
          </button>
          <button
            type="button"
            onClick={() => setView('month')}
            className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
              view === 'month' ? 'bg-brand-500 text-white' : 'text-ink-secondary hover:text-ink'
            }`}
          >
            {tr('Miesiąc', 'Month')}
          </button>
        </div>
      </div>

      <Card padding="sm" className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => navigate(-1)}
              aria-label={tr('Poprzedni okres', 'Previous period')}
              className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-line bg-surface text-ink-secondary hover:bg-surface-subtle hover:text-ink cursor-pointer"
            >
              <IconArrowLeft className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => setAnchorDate(new Date())}
              className="h-9 rounded-lg border border-line bg-surface px-3 text-xs font-semibold text-ink hover:bg-surface-subtle cursor-pointer"
            >
              {tr('Dziś', 'Today')}
            </button>
            <button
              type="button"
              onClick={() => navigate(1)}
              aria-label={tr('Następny okres', 'Next period')}
              className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-line bg-surface text-ink-secondary hover:bg-surface-subtle hover:text-ink cursor-pointer"
            >
              <IconArrowRight className="h-4 w-4" />
            </button>
            <span className="ml-2 font-display text-sm font-bold capitalize text-ink">
              {periodLabel}
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label={tr('Filtruj wg zajęć', 'Filter by activity')}
              value={activityFilter}
              onChange={(e) => setActivityFilter(e.target.value)}
              className="h-9 rounded-lg border border-line-strong bg-surface px-2.5 text-xs text-ink"
            >
              <option value="">{tr('Wszystkie zajęcia', 'All activities')}</option>
              {activities.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.title}
                </option>
              ))}
            </select>

            {teamMembers.length > 0 ? (
              <select
                aria-label={tr('Filtruj wg prowadzącego', 'Filter by instructor')}
                value={instructorFilter}
                onChange={(e) => setInstructorFilter(e.target.value)}
                className="h-9 rounded-lg border border-line-strong bg-surface px-2.5 text-xs text-ink"
              >
                <option value="">{tr('Wszyscy prowadzący', 'All instructors')}</option>
                {teamMembers.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.display_name}
                  </option>
                ))}
              </select>
            ) : null}

            <label className="inline-flex h-9 items-center gap-2 rounded-lg border border-line bg-surface-subtle/50 px-2.5 text-xs text-ink-secondary cursor-pointer">
              <input
                type="checkbox"
                checked={includeCancelled}
                onChange={(e) => setIncludeCancelled(e.target.checked)}
                className="h-3.5 w-3.5 accent-brand-500"
              />
              {tr('Odwołane', 'Cancelled')}
            </label>
          </div>
        </div>
      </Card>

      {data && data.conflicts.length > 0 ? (
        <div
          role="alert"
          className="rounded-[var(--radius-card)] border border-warning-600/30 bg-warning-50 p-4 text-xs text-warning-600"
        >
          <p className="font-display text-sm font-bold">
            {tr(
              `Wykryto ${data.conflicts.length} kolizji w grafiku`,
              `${data.conflicts.length} scheduling conflict${data.conflicts.length === 1 ? '' : 's'} detected`,
            )}
          </p>
          <ul className="mt-1.5 list-disc space-y-0.5 pl-4">
            {data.conflicts.slice(0, 5).map((c, idx) => (
              <li key={idx}>{c.label}</li>
            ))}
          </ul>
        </div>
      ) : null}

      {errorMsg ? (
        <Card padding="md" className="text-center">
          <p className="text-sm text-danger-600">{errorMsg}</p>
          <button
            type="button"
            onClick={() => setRefreshTick((t) => t + 1)}
            className={composeButtonClasses('secondary', 'sm', false, 'mt-3')}
          >
            {tr('Odśwież', 'Retry')}
          </button>
        </Card>
      ) : loading && !data ? (
        <div className="h-96 animate-pulse rounded-[var(--radius-card)] border border-line bg-surface" />
      ) : view === 'week' ? (
        <div className="grid gap-3 md:grid-cols-7">
          {range.days.map((day, idx) => {
            const key = toIsoDate(day);
            const isToday = key === todayKey;
            const list = sessionsByDay.get(key) ?? [];
            return (
              <div
                key={key}
                className={`flex min-h-[14rem] flex-col rounded-[var(--radius-card)] border p-2.5 ${
                  isToday
                    ? 'border-brand-400 bg-brand-50/40 dark:bg-brand-100/20'
                    : 'border-line bg-surface'
                }`}
              >
                <div className="mb-2 flex items-center justify-between border-b border-line pb-2">
                  <span className="text-[11px] font-semibold uppercase text-ink-muted">
                    {weekdayHeaders[idx]}
                  </span>
                  <span
                    className={`inline-flex h-6 min-w-6 items-center justify-center rounded-full px-1.5 text-xs font-bold tabular-nums ${
                      isToday ? 'bg-brand-500 text-white' : 'text-ink'
                    }`}
                  >
                    {day.getDate()}
                  </span>
                </div>

                {list.length === 0 ? (
                  <p className="my-auto text-center text-[11px] text-ink-muted">—</p>
                ) : (
                  <div className="space-y-2">
                    {list.map((s) => {
                      const hasConflict = conflictMap.has(s.session_id);
                      const isCancelled =
                        s.status.toLowerCase() === 'cancelled' ||
                        s.status.toLowerCase() === 'canceled';
                      return (
                        <button
                          key={s.session_id}
                          type="button"
                          onClick={() => setActiveSession(s)}
                          className={`w-full rounded-xl border p-2 text-left transition-all cursor-pointer focus-ring ${
                            isCancelled
                              ? 'border-line bg-surface-subtle/60 opacity-60 line-through'
                              : hasConflict
                                ? 'border-warning-600 bg-warning-50/80 hover:border-warning-600'
                                : 'border-brand-200/80 bg-brand-50/50 hover:border-brand-400 hover:shadow-xs dark:bg-brand-100/30'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-1 text-[11px] font-bold tabular-nums text-brand-700">
                            <span className="inline-flex items-center gap-1">
                              <IconClock className="h-3 w-3" />
                              {formatTimeLocalPl(s.starts_at)}
                            </span>
                            <span className="text-[10px] font-semibold text-ink-secondary">
                              {s.booked_count}/{s.capacity}
                            </span>
                          </div>
                          <p className="mt-1 line-clamp-2 text-xs font-semibold leading-snug text-ink">
                            {s.activity_title}
                          </p>
                          <p className="mt-0.5 truncate text-[11px] text-ink-secondary">
                            {s.group_name}
                          </p>
                          {s.instructor_name ? (
                            <p className="mt-1 truncate text-[10px] font-medium text-ink-muted">
                              {s.instructor_name}
                            </p>
                          ) : null}
                          {s.has_meeting_url ? (
                            <span className="mt-1 inline-flex items-center gap-0.5 text-[10px] font-medium text-brand-600">
                              <IconGlobe className="h-2.5 w-2.5" />
                              Online
                            </span>
                          ) : null}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      ) : (
        <Card padding="none" className="overflow-hidden">
          <div className="grid grid-cols-7 border-b border-line bg-surface-subtle/70">
            {weekdayHeaders.map((h) => (
              <div
                key={h}
                className="px-2 py-2 text-center text-[11px] font-semibold uppercase tracking-wider text-ink-muted"
              >
                {h}
              </div>
            ))}
          </div>
          <div className="grid grid-cols-7 divide-x divide-y divide-line">
            {range.days.map((day) => {
              const key = toIsoDate(day);
              const isToday = key === todayKey;
              const isCurrentMonth = day.getMonth() === anchorDate.getMonth();
              const list = sessionsByDay.get(key) ?? [];
              return (
                <div
                  key={key}
                  className={`min-h-[6.5rem] p-1.5 sm:p-2 ${
                    isCurrentMonth ? 'bg-surface' : 'bg-canvas/70 opacity-60'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span
                      className={`inline-flex h-6 w-6 items-center justify-center rounded-full text-xs font-semibold tabular-nums ${
                        isToday ? 'bg-brand-500 text-white' : 'text-ink-secondary'
                      }`}
                    >
                      {day.getDate()}
                    </span>
                    {list.length > 0 ? (
                      <span className="text-[10px] font-medium text-ink-muted tabular-nums">
                        {list.length}
                      </span>
                    ) : null}
                  </div>
                  <div className="mt-1 space-y-1">
                    {list.slice(0, 3).map((s) => {
                      const hasConflict = conflictMap.has(s.session_id);
                      const isCancelled = s.status.toLowerCase() === 'cancelled';
                      return (
                        <button
                          key={s.session_id}
                          type="button"
                          onClick={() => setActiveSession(s)}
                          className={`block w-full truncate rounded px-1.5 py-0.5 text-left text-[10px] font-medium cursor-pointer ${
                            isCancelled
                              ? 'bg-surface-subtle text-ink-muted line-through'
                              : hasConflict
                                ? 'bg-warning-50 text-warning-600 ring-1 ring-warning-600/40'
                                : 'bg-brand-100/80 text-brand-700 hover:bg-brand-200/80'
                          }`}
                        >
                          <span className="font-bold tabular-nums">
                            {formatTimeLocalPl(s.starts_at)}
                          </span>{' '}
                          {s.activity_title}
                        </button>
                      );
                    })}
                    {list.length > 3 ? (
                      <p className="px-1 text-[10px] font-medium text-ink-muted">
                        +{list.length - 3} {tr('więcej', 'more')}
                      </p>
                    ) : null}
                  </div>
                </div>
              );
            })}
          </div>
        </Card>
      )}

      {data && data.sessions.length === 0 && !loading ? (
        <div className="rounded-xl border border-dashed border-line-strong bg-surface/60 px-6 py-8 text-center">
          <IconCalendar className="mx-auto h-7 w-7 text-ink-muted" />
          <p className="mt-2 text-sm font-medium text-ink">
            {tr(
              'Brak zaplanowanych terminów w tym okresie',
              'No sessions scheduled in this period',
            )}
          </p>
          <p className="mt-1 text-xs text-ink-secondary">
            {tr(
              'Dodaj terminy w zakładce Zajęcia → Grupy i terminy, aby zobaczyć je w kalendarzu.',
              'Add sessions under Activities → Groups & sessions to see them here.',
            )}
          </p>
        </div>
      ) : null}

      {activeSession ? (
        <SessionActionModal
          session={activeSession}
          conflictLabels={conflictMap.get(activeSession.session_id) ?? []}
          teamMembers={teamMembers}
          canCancel={canCancel}
          onOpenRoster={onOpenRoster}
          onOpenActivity={onOpenActivity}
          onUpdated={(msg) => {
            setActiveSession(null);
            setRefreshTick((t) => t + 1);
            onScheduleMutated();
            onNotify({ isError: false, message: msg });
          }}
          onClose={() => setActiveSession(null)}
        />
      ) : null}
    </div>
  );
}
