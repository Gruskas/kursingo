'use client';

import { useMemo, useState, type FormEvent } from 'react';
import Link from 'next/link';

import { Badge } from '@/components/design-system/Badge';
import { composeButtonClasses } from '@/components/design-system/Button';
import { Card } from '@/components/design-system/Card';
import { ConfirmDialog, Modal } from '@/components/design-system/Modal';
import {
  IconArrowLeft,
  IconCalendar,
  IconChevronRight,
  IconEdit,
  IconExternalLink,
  IconMapPin,
  IconMessage,
  IconPlus,
  IconSearch,
  IconTrash,
  IconUsers,
} from '@/components/design-system/icons';
import { RosterPanel } from '@/components/organizer/RosterPanel';
import {
  INPUT_CLASS,
  LABEL_CLASS,
  datetimeLocalToRfc3339,
  displayInitial,
  isoToDatetimeLocal,
  parseOptionalPositiveInt,
  priceLabel,
  sessionStatusLabel,
  sessionStatusTone,
  statusTone,
  trimmedOption,
  validateGroup,
} from '@/components/organizer/shared';
import { deleteJson, deleteVoid, errorMessage, postJson, putJson } from '@/lib/api';
import {
  activityStatusLabelPl,
  deliveryModeLabelPl,
  formatAgeRangePl,
  formatDatetimeLocalPl,
  formatIsoDatePl,
  formatTimeLocalPl,
} from '@/lib/format';
import type {
  ActivityStatusDto,
  GroupUpsertRequest,
  OrganizerActivityDetail,
  OrganizerActivitySummary,
  OrganizerGroupDto,
  OrganizerRosterResponse,
  OrganizerSessionDto,
  RecurringSessionsRequest,
  SessionCreateRequest,
} from '@/lib/types';

type CatalogFilter = 'all' | ActivityStatusDto;

export function ActivitiesCatalogView({
  activities,
  statusBusy,
  onNewActivity,
  onSelectActivity,
  onEditActivity,
  onChangeStatus,
  onOpenRoster,
}: {
  activities: OrganizerActivitySummary[];
  statusBusy: string | null;
  onNewActivity: () => void;
  onSelectActivity: (activityId: string) => void;
  onEditActivity: (activity: OrganizerActivitySummary) => void;
  onChangeStatus: (activity: OrganizerActivitySummary, target: ActivityStatusDto) => void;
  onOpenRoster: (activityId: string) => void;
}) {
  const [filter, setFilter] = useState<CatalogFilter>('all');
  const [search, setSearch] = useState('');

  const counts = useMemo(
    () => ({
      all: activities.length,
      published: activities.filter((a) => a.status === 'published').length,
      draft: activities.filter((a) => a.status === 'draft').length,
      archived: activities.filter((a) => a.status === 'archived').length,
    }),
    [activities],
  );

  const visible = useMemo(() => {
    const needle = search.trim().toLowerCase();
    return activities.filter((a) => {
      if (filter !== 'all' && a.status !== filter) return false;
      if (!needle) return true;
      return (
        a.title.toLowerCase().includes(needle) ||
        a.category_name.toLowerCase().includes(needle) ||
        (a.city ?? '').toLowerCase().includes(needle)
      );
    });
  }, [activities, filter, search]);

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-[-0.025em] text-ink">
            Twoje zajęcia
          </h1>
          <p className="mt-1 text-sm text-ink-secondary">
            Wybierz zajęcia, aby zarządzać grupami, terminami i listą zapisów.
          </p>
        </div>
        <button
          type="button"
          onClick={onNewActivity}
          className={composeButtonClasses('primary', 'sm', false)}
        >
          <IconPlus className="h-4 w-4" />
          Nowe zajęcia
        </button>
      </div>

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="inline-flex w-fit flex-wrap items-center gap-1 rounded-[var(--radius-control)] border border-line bg-surface p-1 shadow-xs">
          {(
            [
              ['all', `Wszystkie (${counts.all})`],
              ['published', `Publiczne (${counts.published})`],
              ['draft', `Prywatne (${counts.draft})`],
              ['archived', `Archiwum (${counts.archived})`],
            ] as const
          ).map(([value, label]) => {
            const active = filter === value;
            return (
              <button
                key={value}
                type="button"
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
            placeholder="Szukaj po nazwie lub mieście..."
            aria-label="Szukaj zajęć organizatora"
            className="h-9 w-full rounded-[var(--radius-control)] border border-line-strong bg-surface pl-9 pr-3 text-sm text-ink placeholder:text-ink-muted shadow-xs focus:border-brand-500 focus-ring"
          />
        </div>
      </div>

      {activities.length === 0 ? (
        <Card padding="lg" className="text-center">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-brand-100 text-brand-600">
            <IconCalendar className="h-6 w-6" />
          </div>
          <h2 className="mt-4 font-display text-lg font-semibold text-ink">
            Stwórz swoje pierwsze zajęcia
          </h2>
          <p className="mx-auto mt-1.5 max-w-sm text-sm text-ink-secondary">
            Dodaj opis, okładkę, grupy i terminy — a uczestnicy będą mogli od razu rezerwować miejsca online.
          </p>
          <div className="mt-5 flex justify-center">
            <button
              type="button"
              onClick={onNewActivity}
              className={composeButtonClasses('primary', 'md', false)}
            >
              <IconPlus className="h-4 w-4" />
              Nowe zajęcia
            </button>
          </div>
        </Card>
      ) : visible.length === 0 ? (
        <Card padding="md" className="text-center">
          <p className="text-sm text-ink-secondary">
            Brak zajęć pasujących do wybranych filtrów.
          </p>
        </Card>
      ) : (
        <div className="space-y-3">
          {visible.map((activity) => {
            const busy = statusBusy === activity.id;
            return (
              <div
                key={activity.id}
                className="group rounded-[var(--radius-card)] border border-line bg-surface p-4 shadow-xs transition-all duration-150 hover:border-brand-200 hover:shadow-card sm:p-5"
              >
                <div className="flex flex-col gap-4 sm:flex-row sm:items-center">
                  <button
                    type="button"
                    onClick={() => onSelectActivity(activity.id)}
                    className="relative block h-24 w-full shrink-0 overflow-hidden rounded-xl bg-brand-100 text-left focus-ring sm:h-20 sm:w-32 cursor-pointer"
                  >
                    {activity.cover_image_url ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={activity.cover_image_url}
                        alt={activity.title}
                        loading="lazy"
                        className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
                      />
                    ) : (
                      <div className="flex h-full w-full items-center justify-center font-display text-xl font-bold text-brand-700">
                        {displayInitial(activity.title)}
                      </div>
                    )}
                  </button>

                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge tone={statusTone(activity.status)}>
                        {activityStatusLabelPl(activity.status)}
                      </Badge>
                      <span className="text-xs font-medium text-ink-muted">
                        {activity.category_name}
                      </span>
                      <span className="text-xs text-ink-muted">·</span>
                      <span className="text-xs text-ink-secondary">
                        {activity.city
                          ? `${activity.city} (${deliveryModeLabelPl(activity.delivery_mode)})`
                          : deliveryModeLabelPl(activity.delivery_mode)}
                      </span>
                    </div>

                    <button
                      type="button"
                      onClick={() => onSelectActivity(activity.id)}
                      className="mt-1.5 block max-w-full truncate text-left font-display text-base font-bold text-ink transition-colors hover:text-brand-600 focus-ring cursor-pointer"
                    >
                      {activity.title}
                    </button>

                    <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-ink-secondary">
                      <span className="font-semibold text-ink tabular-nums">
                        {priceLabel(activity)}
                      </span>
                      <span>
                        Grupy: <strong className="text-ink">{activity.groups_count}</strong>
                      </span>
                      <span>
                        Nadchodzące terminy:{' '}
                        <strong className="text-ink">{activity.upcoming_sessions_count}</strong>
                      </span>
                      <span>
                        Zapisy: <strong className="text-ink">{activity.bookings_count}</strong>
                      </span>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 sm:flex-col sm:items-end">
                    <button
                      type="button"
                      onClick={() => onSelectActivity(activity.id)}
                      className={composeButtonClasses('soft', 'sm', false, 'h-8 px-3 text-xs')}
                    >
                      Zarządzaj
                      <IconChevronRight className="h-3.5 w-3.5" />
                    </button>
                    <div className="flex flex-wrap items-center gap-1">
                      <button
                        type="button"
                        onClick={() => onEditActivity(activity)}
                        className={composeButtonClasses('ghost', 'sm', false, 'h-8 px-2.5 text-xs')}
                      >
                        <IconEdit className="h-3.5 w-3.5" />
                        Edytuj
                      </button>
                      <button
                        type="button"
                        onClick={() => onOpenRoster(activity.id)}
                        className={composeButtonClasses('ghost', 'sm', false, 'h-8 px-2.5 text-xs')}
                      >
                        <IconUsers className="h-3.5 w-3.5" />
                        Zapisy
                      </button>
                      {activity.status !== 'published' ? (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => onChangeStatus(activity, 'published')}
                          className="inline-flex h-8 items-center rounded-[var(--radius-control)] px-2.5 text-xs font-medium text-success-600 transition-colors hover:bg-success-50 focus-ring disabled:opacity-50 cursor-pointer"
                        >
                          {busy ? '...' : 'Opublikuj'}
                        </button>
                      ) : (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => onChangeStatus(activity, 'draft')}
                          className="inline-flex h-8 items-center rounded-[var(--radius-control)] px-2.5 text-xs font-medium text-ink-secondary transition-colors hover:bg-surface-subtle focus-ring disabled:opacity-50 cursor-pointer"
                        >
                          {busy ? '...' : 'Prywatne'}
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

/* ============================================================================
 * Group Create/Edit Modal
 * ========================================================================== */

function GroupModal({
  activityId,
  group,
  onSaved,
  onClose,
}: {
  activityId: string;
  group: OrganizerGroupDto | null;
  onSaved: (detail: OrganizerActivityDetail) => void;
  onClose: () => void;
}) {
  const [name, setName] = useState(group?.name ?? '');
  const [scheduleLabel, setScheduleLabel] = useState(group?.schedule_label ?? '');
  const [capacity, setCapacity] = useState(group ? String(group.capacity) : '12');
  const [startsOn, setStartsOn] = useState(group?.starts_on ?? '');
  const [endsOn, setEndsOn] = useState(group?.ends_on ?? '');
  const [isActive, setIsActive] = useState(group ? group.is_active : true);
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const onSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (saving) return;

    let parsedCap: number | null;
    try {
      parsedCap = parseOptionalPositiveInt(capacity);
    } catch (err) {
      setErrorMsg(errorMessage(err));
      return;
    }
    if (parsedCap === null) {
      setErrorMsg('Podaj liczbę miejsc w grupie.');
      return;
    }

    const payload: GroupUpsertRequest = {
      name: name.trim(),
      schedule_label: trimmedOption(scheduleLabel),
      capacity: parsedCap,
      starts_on: trimmedOption(startsOn),
      ends_on: trimmedOption(endsOn),
      is_active: isActive,
    };

    const validationErr = validateGroup(payload);
    if (validationErr) {
      setErrorMsg(validationErr);
      return;
    }

    setErrorMsg(null);
    setSaving(true);
    try {
      const detail = group
        ? await putJson<GroupUpsertRequest, OrganizerActivityDetail>(
            `/api/v1/organizer/groups/${group.id}`,
            payload,
          )
        : await postJson<GroupUpsertRequest, OrganizerActivityDetail>(
            `/api/v1/organizer/activities/${activityId}/groups`,
            payload,
          );
      onSaved(detail);
    } catch (err) {
      setErrorMsg(errorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open
      onClose={saving ? () => {} : onClose}
      title={group ? `Edytuj grupę „${group.name}”` : 'Nowa grupa'}
      subtitle="Ustaw nazwę, limit miejsc oraz opcjonalny harmonogram grupy."
      size="md"
      footer={
        <>
          <button
            type="button"
            disabled={saving}
            onClick={onClose}
            className={composeButtonClasses('secondary', 'sm', false)}
          >
            Anuluj
          </button>
          <button
            type="submit"
            form="group-modal-form"
            disabled={saving}
            className={composeButtonClasses('primary', 'sm', false)}
          >
            {saving ? 'Zapisywanie...' : group ? 'Zapisz zmiany' : 'Utwórz grupę'}
          </button>
        </>
      }
    >
      <form id="group-modal-form" onSubmit={onSubmit} noValidate className="space-y-4">
        <div className="flex flex-col gap-1.5">
          <label htmlFor="group-name" className={LABEL_CLASS}>
            Nazwa grupy *
          </label>
          <input
            id="group-name"
            type="text"
            required
            value={name}
            onChange={(event) => setName(event.target.value)}
            placeholder="np. Grupa początkująca (dzieci 7–10 lat)"
            className={INPUT_CLASS}
          />
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div className="flex flex-col gap-1.5">
            <label htmlFor="group-capacity" className={LABEL_CLASS}>
              Limit miejsc *
            </label>
            <input
              id="group-capacity"
              type="number"
              min={1}
              max={10000}
              required
              value={capacity}
              onChange={(event) => setCapacity(event.target.value)}
              className={INPUT_CLASS}
            />
          </div>
          <div className="flex flex-col gap-1.5">
            <label htmlFor="group-schedule" className={LABEL_CLASS}>
              Etykieta harmonogramu
            </label>
            <input
              id="group-schedule"
              type="text"
              value={scheduleLabel}
              onChange={(event) => setScheduleLabel(event.target.value)}
              placeholder="np. poniedziałki 17:00–18:30"
              className={INPUT_CLASS}
            />
          </div>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div className="flex flex-col gap-1.5">
            <label htmlFor="group-starts-on" className={LABEL_CLASS}>
              Data rozpoczęcia (opcjonalnie)
            </label>
            <input
              id="group-starts-on"
              type="date"
              value={startsOn}
              onChange={(event) => setStartsOn(event.target.value)}
              className={INPUT_CLASS}
            />
          </div>
          <div className="flex flex-col gap-1.5">
            <label htmlFor="group-ends-on" className={LABEL_CLASS}>
              Data zakończenia (opcjonalnie)
            </label>
            <input
              id="group-ends-on"
              type="date"
              value={endsOn}
              onChange={(event) => setEndsOn(event.target.value)}
              className={INPUT_CLASS}
            />
          </div>
        </div>

        {group ? (
          <label className="flex items-center gap-2.5 rounded-xl border border-line bg-surface-subtle/50 px-3.5 py-3 text-sm text-ink cursor-pointer">
            <input
              type="checkbox"
              checked={isActive}
              onChange={(event) => setIsActive(event.target.checked)}
              className="h-4 w-4 accent-brand-500"
            />
            <span>Grupa aktywna (widoczna dla zapisów)</span>
          </label>
        ) : null}

        {errorMsg ? (
          <div
            role="alert"
            className="rounded-[var(--radius-control)] border border-danger-600/20 bg-danger-50 px-3.5 py-2.5 text-xs font-medium text-danger-600"
          >
            {errorMsg}
          </div>
        ) : null}
      </form>
    </Modal>
  );
}

/* ============================================================================
 * Session Create / Recurring / Edit Modal
 * ========================================================================== */

const WEEKDAYS_PL: Array<[number, string]> = [
  [1, 'Pn'],
  [2, 'Wt'],
  [3, 'Śr'],
  [4, 'Cz'],
  [5, 'Pt'],
  [6, 'Sb'],
  [7, 'Nd'],
];

function SessionModal({
  group,
  editingSession,
  onSaved,
  onClose,
}: {
  group: OrganizerGroupDto;
  editingSession?: OrganizerSessionDto | null;
  onSaved: (detail: OrganizerActivityDetail, message: string) => void;
  onClose: () => void;
}) {
  const isEditing = Boolean(editingSession);
  const [mode, setMode] = useState<'single' | 'recurring'>('single');
  const [startsAt, setStartsAt] = useState(
    editingSession ? isoToDatetimeLocal(editingSession.starts_at) : '',
  );
  const [endsAt, setEndsAt] = useState(
    editingSession ? isoToDatetimeLocal(editingSession.ends_at) : '',
  );
  const [capacityOverride, setCapacityOverride] = useState(
    editingSession?.capacity_override != null ? String(editingSession.capacity_override) : '',
  );

  // Recurring fields
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [weekdays, setWeekdays] = useState<number[]>([1, 3]);
  const [startTime, setStartTime] = useState('17:00');
  const [endTime, setEndTime] = useState('18:30');

  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const toggleWeekday = (day: number) => {
    setWeekdays((prev) =>
      prev.includes(day) ? prev.filter((d) => d !== day) : [...prev, day].sort((a, b) => a - b),
    );
  };

  const onSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (saving) return;

    let parsedOverride: number | null;
    try {
      parsedOverride = parseOptionalPositiveInt(capacityOverride);
    } catch (err) {
      setErrorMsg(errorMessage(err));
      return;
    }

    setErrorMsg(null);
    setSaving(true);

    try {
      if (isEditing && editingSession) {
        const startRfc = datetimeLocalToRfc3339(startsAt);
        const endRfc = datetimeLocalToRfc3339(endsAt);
        if (!startRfc || !endRfc) {
          setErrorMsg('Podaj datę i godzinę rozpoczęcia oraz zakończenia.');
          setSaving(false);
          return;
        }
        const detail = await putJson<SessionCreateRequest, OrganizerActivityDetail>(
          `/api/v1/organizer/sessions/${editingSession.id}`,
          {
            starts_at: startRfc,
            ends_at: endRfc,
            capacity_override: parsedOverride,
          },
        );
        onSaved(detail, 'Zapisano zmiany w terminie.');
      } else if (mode === 'recurring') {
        if (!startDate || !endDate) {
          setErrorMsg('Podaj zakres dat (od – do).');
          setSaving(false);
          return;
        }
        if (weekdays.length === 0) {
          setErrorMsg('Wybierz co najmniej jeden dzień tygodnia.');
          setSaving(false);
          return;
        }
        const payload: RecurringSessionsRequest = {
          start_date: startDate,
          end_date: endDate,
          weekdays,
          start_time: startTime,
          end_time: endTime,
          timezone_offset_minutes: new Date().getTimezoneOffset(),
          capacity_override: parsedOverride,
        };
        const detail = await postJson<RecurringSessionsRequest, OrganizerActivityDetail>(
          `/api/v1/organizer/groups/${group.id}/sessions/recurring`,
          payload,
        );
        onSaved(detail, 'Wygenerowano cykliczne terminy zajęć.');
      } else {
        const startRfc = datetimeLocalToRfc3339(startsAt);
        const endRfc = datetimeLocalToRfc3339(endsAt);
        if (!startRfc || !endRfc) {
          setErrorMsg('Podaj datę i godzinę rozpoczęcia oraz zakończenia.');
          setSaving(false);
          return;
        }
        const detail = await postJson<SessionCreateRequest, OrganizerActivityDetail>(
          `/api/v1/organizer/groups/${group.id}/sessions`,
          {
            starts_at: startRfc,
            ends_at: endRfc,
            capacity_override: parsedOverride,
          },
        );
        onSaved(detail, 'Dodano nowy termin zajęć.');
      }
    } catch (err) {
      setErrorMsg(errorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open
      onClose={saving ? () => {} : onClose}
      title={isEditing ? `Edytuj termin — ${group.name}` : `Dodaj termin — ${group.name}`}
      subtitle={`Domyślny limit miejsc tej grupy to ${group.capacity}.`}
      size="md"
      footer={
        <>
          <button
            type="button"
            disabled={saving}
            onClick={onClose}
            className={composeButtonClasses('secondary', 'sm', false)}
          >
            Anuluj
          </button>
          <button
            type="submit"
            form="session-modal-form"
            disabled={saving}
            className={composeButtonClasses('primary', 'sm', false)}
          >
            {saving
              ? 'Zapisywanie...'
              : isEditing
                ? 'Zapisz zmiany'
                : mode === 'recurring'
                  ? 'Wygeneruj terminy'
                  : 'Dodaj termin'}
          </button>
        </>
      }
    >
      <form id="session-modal-form" onSubmit={onSubmit} noValidate className="space-y-4">
        {!isEditing ? (
          <div className="grid grid-cols-2 gap-1 rounded-xl border border-line bg-surface-subtle p-1">
            <button
              type="button"
              onClick={() => setMode('single')}
              className={`rounded-lg py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                mode === 'single' ? 'bg-surface text-ink shadow-xs' : 'text-ink-secondary'
              }`}
            >
              Pojedynczy termin
            </button>
            <button
              type="button"
              onClick={() => setMode('recurring')}
              className={`rounded-lg py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                mode === 'recurring' ? 'bg-surface text-ink shadow-xs' : 'text-ink-secondary'
              }`}
            >
              Cykliczne terminy
            </button>
          </div>
        ) : null}

        {isEditing || mode === 'single' ? (
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="flex flex-col gap-1.5">
              <label htmlFor="session-starts-at" className={LABEL_CLASS}>
                Początek *
              </label>
              <input
                id="session-starts-at"
                type="datetime-local"
                required
                value={startsAt}
                onChange={(event) => setStartsAt(event.target.value)}
                className={INPUT_CLASS}
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <label htmlFor="session-ends-at" className={LABEL_CLASS}>
                Koniec *
              </label>
              <input
                id="session-ends-at"
                type="datetime-local"
                required
                value={endsAt}
                onChange={(event) => setEndsAt(event.target.value)}
                className={INPUT_CLASS}
              />
            </div>
          </div>
        ) : (
          <div className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="flex flex-col gap-1.5">
                <label htmlFor="rec-start-date" className={LABEL_CLASS}>
                  Od daty *
                </label>
                <input
                  id="rec-start-date"
                  type="date"
                  required
                  value={startDate}
                  onChange={(event) => setStartDate(event.target.value)}
                  className={INPUT_CLASS}
                />
              </div>
              <div className="flex flex-col gap-1.5">
                <label htmlFor="rec-end-date" className={LABEL_CLASS}>
                  Do daty *
                </label>
                <input
                  id="rec-end-date"
                  type="date"
                  required
                  value={endDate}
                  onChange={(event) => setEndDate(event.target.value)}
                  className={INPUT_CLASS}
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <span className={LABEL_CLASS}>Dni tygodnia *</span>
              <div className="flex flex-wrap gap-1.5">
                {WEEKDAYS_PL.map(([day, label]) => {
                  const selected = weekdays.includes(day);
                  return (
                    <button
                      key={day}
                      type="button"
                      onClick={() => toggleWeekday(day)}
                      className={`h-9 min-w-[2.5rem] rounded-lg px-2.5 text-xs font-semibold transition-colors cursor-pointer ${
                        selected
                          ? 'bg-brand-500 text-white shadow-xs'
                          : 'border border-line bg-surface text-ink-secondary hover:border-brand-300'
                      }`}
                    >
                      {label}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div className="flex flex-col gap-1.5">
                <label htmlFor="rec-start-time" className={LABEL_CLASS}>
                  Godzina rozpoczęcia *
                </label>
                <input
                  id="rec-start-time"
                  type="time"
                  required
                  value={startTime}
                  onChange={(event) => setStartTime(event.target.value)}
                  className={INPUT_CLASS}
                />
              </div>
              <div className="flex flex-col gap-1.5">
                <label htmlFor="rec-end-time" className={LABEL_CLASS}>
                  Godzina zakończenia *
                </label>
                <input
                  id="rec-end-time"
                  type="time"
                  required
                  value={endTime}
                  onChange={(event) => setEndTime(event.target.value)}
                  className={INPUT_CLASS}
                />
              </div>
            </div>
            <p className="text-[11px] text-ink-muted">
              Jednorazowo można wygenerować do 52 przyszłych terminów.
            </p>
          </div>
        )}

        <div className="flex flex-col gap-1.5">
          <label htmlFor="session-capacity-override" className={LABEL_CLASS}>
            Indywidualny limit miejsc (opcjonalnie)
          </label>
          <input
            id="session-capacity-override"
            type="number"
            min={1}
            max={10000}
            value={capacityOverride}
            onChange={(event) => setCapacityOverride(event.target.value)}
            placeholder={`Domyślnie ${group.capacity} (wg grupy)`}
            className={INPUT_CLASS}
          />
        </div>

        {errorMsg ? (
          <div
            role="alert"
            className="rounded-[var(--radius-control)] border border-danger-600/20 bg-danger-50 px-3.5 py-2.5 text-xs font-medium text-danger-600"
          >
            {errorMsg}
          </div>
        ) : null}
      </form>
    </Modal>
  );
}

/* ============================================================================
 * Focused Activity Workspace View (Inner Tabs: Groups & Sessions | Roster | Summary)
 * ========================================================================== */

type WorkspaceSubTab = 'groups' | 'roster' | 'summary';

export function ActivityWorkspaceView({
  detail,
  roster,
  rosterLoading,
  rosterError,
  statusBusy,
  onBack,
  onEdit,
  onStatus,
  onDetailUpdated,
  onActivityDeleted,
  onRosterUpdated,
  onLoadRoster,
  onNotify,
}: {
  detail: OrganizerActivityDetail;
  roster: OrganizerRosterResponse | null;
  rosterLoading: boolean;
  rosterError: string | null;
  statusBusy: string | null;
  onBack: () => void;
  onEdit: (activity: OrganizerActivitySummary) => void;
  onStatus: (activity: OrganizerActivitySummary, status: ActivityStatusDto) => void;
  onDetailUpdated: (detail: OrganizerActivityDetail) => void;
  onActivityDeleted: () => void;
  onRosterUpdated: (updated: OrganizerRosterResponse) => void;
  onLoadRoster: (activityId: string) => void;
  onNotify: (notice: { isError: boolean; message: string }) => void;
}) {
  const { activity } = detail;
  const busy = statusBusy === activity.id;

  const [subTab, setSubTab] = useState<WorkspaceSubTab>('groups');
  const [groupModal, setGroupModal] = useState<{ open: boolean; group: OrganizerGroupDto | null }>({
    open: false,
    group: null,
  });
  const [sessionModalState, setSessionModalState] = useState<{
    group: OrganizerGroupDto;
    editingSession?: OrganizerSessionDto | null;
  } | null>(null);
  const [deleteGroupTarget, setDeleteGroupTarget] = useState<OrganizerGroupDto | null>(null);
  const [deletingGroup, setDeletingGroup] = useState(false);
  const [deleteActivityOpen, setDeleteActivityOpen] = useState(false);
  const [deletingActivity, setDeletingActivity] = useState(false);
  const [cancelSessionTarget, setCancelSessionTarget] = useState<{
    session: OrganizerSessionDto;
    groupName: string;
  } | null>(null);
  const [cancellingSession, setCancellingSession] = useState(false);

  const switchSubTab = (next: WorkspaceSubTab) => {
    setSubTab(next);
    if (next === 'roster' && (!roster || roster.activity_id !== activity.id)) {
      onLoadRoster(activity.id);
    }
  };

  const confirmDeleteGroup = async () => {
    if (!deleteGroupTarget || deletingGroup) return;
    setDeletingGroup(true);
    try {
      const updated = await deleteJson<OrganizerActivityDetail>(
        `/api/v1/organizer/groups/${deleteGroupTarget.id}`,
      );
      onDetailUpdated(updated);
      setDeleteGroupTarget(null);
      onNotify({ isError: false, message: 'Grupa została usunięta.' });
    } catch (err) {
      onNotify({ isError: true, message: errorMessage(err) });
      setDeleteGroupTarget(null);
    } finally {
      setDeletingGroup(false);
    }
  };

  const confirmDeleteActivity = async () => {
    if (deletingActivity) return;
    setDeletingActivity(true);
    try {
      await deleteVoid(`/api/v1/organizer/activities/${activity.id}`);
      setDeleteActivityOpen(false);
      onActivityDeleted();
    } catch (err) {
      onNotify({ isError: true, message: errorMessage(err) });
      setDeleteActivityOpen(false);
    } finally {
      setDeletingActivity(false);
    }
  };

  const confirmDeleteSession = async () => {
    if (!cancelSessionTarget || cancellingSession) return;
    setCancellingSession(true);
    try {
      const updated = await deleteJson<OrganizerActivityDetail | undefined>(
        `/api/v1/organizer/sessions/${cancelSessionTarget.session.id}`,
      );
      if (updated) onDetailUpdated(updated);
      setCancelSessionTarget(null);
      onNotify({ isError: false, message: 'Termin został odwołany.' });
    } catch (err) {
      onNotify({ isError: true, message: errorMessage(err) });
    } finally {
      setCancellingSession(false);
    }
  };

  const ageLabel = formatAgeRangePl(activity.min_age_years, activity.max_age_years);

  return (
    <div className="space-y-6">
      {/* Breadcrumb & Header */}
      <div className="space-y-4">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-1.5 text-xs font-semibold text-ink-secondary transition-colors hover:text-brand-600 focus-ring cursor-pointer"
        >
          <IconArrowLeft className="h-3.5 w-3.5" />
          Wróć do listy zajęć
        </button>

        <Card padding="md">
          <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
            <div className="flex min-w-0 items-start gap-4">
              <div className="hidden h-16 w-24 shrink-0 overflow-hidden rounded-xl bg-brand-100 sm:block">
                {activity.cover_image_url ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={activity.cover_image_url}
                    alt={activity.title}
                    className="h-full w-full object-cover"
                  />
                ) : (
                  <div className="flex h-full w-full items-center justify-center font-display text-xl font-bold text-brand-700">
                    {displayInitial(activity.title)}
                  </div>
                )}
              </div>

              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <Badge tone={statusTone(activity.status)}>
                    {activityStatusLabelPl(activity.status)}
                  </Badge>
                  <Badge tone="neutral">{activity.category_name}</Badge>
                  <span className="text-xs font-semibold text-ink tabular-nums">
                    {priceLabel(activity)}
                  </span>
                </div>
                <h1 className="mt-1.5 font-display text-xl font-bold tracking-[-0.02em] text-ink sm:text-2xl">
                  {activity.title}
                </h1>
                <p className="mt-1 text-xs text-ink-secondary">
                  {deliveryModeLabelPl(activity.delivery_mode)}
                  {activity.city ? ` · ${activity.city}` : ''}
                  {ageLabel ? ` · ${ageLabel}` : ''}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              {detail.general_chat_thread_id ? (
                <Link
                  href={`/wiadomosci?watek=${detail.general_chat_thread_id}`}
                  className={composeButtonClasses('soft', 'sm', false)}
                >
                  <IconMessage className="h-4 w-4" />
                  Czat ogólny
                </Link>
              ) : null}

              {activity.status === 'published' ? (
                <Link
                  href={`/zajecia/${activity.slug}`}
                  className={composeButtonClasses('secondary', 'sm', false)}
                >
                  <IconExternalLink className="h-4 w-4" />
                  Podgląd
                </Link>
              ) : null}

              <button
                type="button"
                onClick={() => onEdit(activity)}
                className={composeButtonClasses('secondary', 'sm', false)}
              >
                <IconEdit className="h-4 w-4" />
                Edytuj
              </button>

              {activity.status !== 'published' ? (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => onStatus(activity, 'published')}
                  className={composeButtonClasses('primary', 'sm', false)}
                >
                  {busy ? 'Zapisywanie...' : 'Opublikuj'}
                </button>
              ) : (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => onStatus(activity, 'draft')}
                  className={composeButtonClasses('ghost', 'sm', false)}
                >
                  {busy ? '...' : 'Ustaw prywatne'}
                </button>
              )}
            </div>
          </div>

          {/* Inner sub-tabs */}
          <div className="mt-5 flex gap-1 overflow-x-auto border-t border-line pt-4">
            {(
              [
                ['groups', `Grupy i terminy (${detail.groups.length})`],
                ['roster', `Zapisy (${activity.bookings_count})`],
                ['summary', 'Podsumowanie oferty'],
              ] as const
            ).map(([id, label]) => {
              const active = subTab === id;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => switchSubTab(id)}
                  className={`rounded-lg px-3.5 py-2 text-xs font-semibold transition-all cursor-pointer focus-ring ${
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
        </Card>
      </div>

      {/* Sub-tab 1: Groups & Sessions */}
      {subTab === 'groups' ? (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="font-display text-lg font-bold text-ink">
                Grupy i harmonogram terminów
              </h2>
              <p className="text-xs text-ink-secondary">
                Każda grupa posiada własny czat i listę nadchodzących spotkań.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setGroupModal({ open: true, group: null })}
              className={composeButtonClasses('primary', 'sm', false)}
            >
              <IconPlus className="h-4 w-4" />
              Nowa grupa
            </button>
          </div>

          {detail.groups.length === 0 ? (
            <Card padding="lg" className="text-center">
              <p className="text-sm font-medium text-ink">
                Te zajęcia nie mają jeszcze żadnej grupy
              </p>
              <p className="mt-1 text-xs text-ink-secondary">
                Dodaj pierwszą grupę, a następnie zaplanuj w niej terminy spotkań.
              </p>
              <div className="mt-4 flex justify-center">
                <button
                  type="button"
                  onClick={() => setGroupModal({ open: true, group: null })}
                  className={composeButtonClasses('primary', 'sm', false)}
                >
                  <IconPlus className="h-4 w-4" />
                  Dodaj grupę
                </button>
              </div>
            </Card>
          ) : (
            <div className="space-y-4">
              {detail.groups.map((group) => (
                <Card key={group.id} padding="md" className="space-y-4">
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="font-display text-base font-bold text-ink">
                          {group.name}
                        </h3>
                        <Badge tone={group.is_active ? 'success' : 'neutral'}>
                          {group.is_active ? 'Aktywna' : 'Nieaktywna'}
                        </Badge>
                        <Badge tone="outline">Miejsca: {group.capacity}</Badge>
                      </div>
                      <p className="mt-1 text-xs text-ink-secondary">
                        {group.schedule_label || 'Brak etykiety harmonogramu'}
                        {group.starts_on
                          ? ` · od ${formatIsoDatePl(group.starts_on)}`
                          : ''}
                        {group.ends_on ? ` do ${formatIsoDatePl(group.ends_on)}` : ''}
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      {group.chat_thread_id ? (
                        <Link
                          href={`/wiadomosci?watek=${group.chat_thread_id}`}
                          className={composeButtonClasses('soft', 'sm', false, 'h-8 px-3 text-xs')}
                        >
                          <IconMessage className="h-3.5 w-3.5" />
                          Czat grupy
                        </Link>
                      ) : null}
                      <button
                        type="button"
                        onClick={() => setGroupModal({ open: true, group })}
                        className={composeButtonClasses('secondary', 'sm', false, 'h-8 px-3 text-xs')}
                      >
                        <IconEdit className="h-3.5 w-3.5" />
                        Edytuj
                      </button>
                      <button
                        type="button"
                        onClick={() => setDeleteGroupTarget(group)}
                        title="Usuń pustą grupę"
                        className="inline-flex h-8 items-center gap-1 rounded-[var(--radius-control)] px-2.5 text-xs font-medium text-danger-600 transition-colors hover:bg-danger-50 focus-ring cursor-pointer"
                      >
                        <IconTrash className="h-3.5 w-3.5" />
                        Usuń
                      </button>
                      <button
                        type="button"
                        onClick={() => setSessionModalState({ group })}
                        className={composeButtonClasses('primary', 'sm', false, 'h-8 px-3 text-xs')}
                      >
                        <IconPlus className="h-3.5 w-3.5" />
                        Dodaj termin
                      </button>
                    </div>
                  </div>

                  {group.sessions.length === 0 ? (
                    <div className="rounded-xl border border-dashed border-line-strong bg-canvas/50 px-4 py-5 text-center text-xs text-ink-secondary">
                      Brak zaplanowanych terminów w tej grupie. Kliknij „Dodaj termin”, aby otworzyć zapisy.
                    </div>
                  ) : (
                    <div className="overflow-x-auto rounded-xl border border-line">
                      <table className="min-w-full text-left text-xs">
                        <thead className="bg-surface-subtle/80 text-[11px] uppercase tracking-wider text-ink-muted">
                          <tr>
                            <th className="px-4 py-2.5 font-semibold">Termin</th>
                            <th className="px-4 py-2.5 font-semibold">Obłożenie</th>
                            <th className="px-4 py-2.5 font-semibold">Status</th>
                            <th className="px-4 py-2.5 font-semibold text-right">Akcja</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-line bg-surface">
                          {group.sessions.map((session) => {
                            const maxCap = session.capacity_override ?? group.capacity;
                            const ratio =
                              maxCap > 0
                                ? Math.min(100, Math.round((session.booked_count / maxCap) * 100))
                                : 0;
                            const isCancelled =
                              session.status.trim().toLowerCase() === 'cancelled' ||
                              session.status.trim().toLowerCase() === 'canceled';

                            return (
                              <tr
                                key={session.id}
                                className="transition-colors hover:bg-surface-subtle/40"
                              >
                                <td className="px-4 py-3 font-medium text-ink tabular-nums">
                                  {formatDatetimeLocalPl(session.starts_at)} –{' '}
                                  {formatTimeLocalPl(session.ends_at)}
                                </td>
                                <td className="px-4 py-3">
                                  <div className="flex items-center gap-2.5">
                                    <div className="h-1.5 w-20 overflow-hidden rounded-full bg-surface-muted">
                                      <div
                                        className="h-full rounded-full bg-brand-500 transition-all"
                                        style={{ width: `${ratio}%` }}
                                      />
                                    </div>
                                    <span className="tabular-nums text-ink-secondary">
                                      <strong className="text-ink">{session.booked_count}</strong> /{' '}
                                      {maxCap}
                                    </span>
                                  </div>
                                </td>
                                <td className="px-4 py-3">
                                  <Badge tone={sessionStatusTone(session.status)}>
                                    {sessionStatusLabel(session.status)}
                                  </Badge>
                                </td>
                                <td className="px-4 py-3 text-right">
                                  {!isCancelled ? (
                                    <div className="inline-flex items-center gap-1">
                                      <button
                                        type="button"
                                        onClick={() =>
                                          setSessionModalState({
                                            group,
                                            editingSession: session,
                                          })
                                        }
                                        className="rounded-lg px-2 py-1 text-xs font-medium text-ink-secondary transition-colors hover:bg-surface-subtle hover:text-ink focus-ring cursor-pointer"
                                      >
                                        Edytuj
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() =>
                                          setCancelSessionTarget({
                                            session,
                                            groupName: group.name,
                                          })
                                        }
                                        className="rounded-lg px-2 py-1 text-xs font-medium text-danger-600 transition-colors hover:bg-danger-50 focus-ring cursor-pointer"
                                      >
                                        Odwołaj
                                      </button>
                                    </div>
                                  ) : (
                                    <span className="text-[11px] text-ink-muted">—</span>
                                  )}
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  )}
                </Card>
              ))}
            </div>
          )}
        </div>
      ) : subTab === 'roster' ? (
        <RosterPanel
          roster={roster && roster.activity_id === activity.id ? roster : null}
          loading={rosterLoading}
          error={rosterError}
          onRosterUpdated={onRosterUpdated}
          onNotify={onNotify}
          embedded
        />
      ) : (
        /* Sub-tab 3: Summary */
        <Card padding="lg" className="space-y-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="font-display text-lg font-bold text-ink">
              Szczegóły oferty
            </h2>
            <div className="flex flex-wrap items-center gap-2">
              {activity.bookings_count === 0 ? (
                <button
                  type="button"
                  onClick={() => setDeleteActivityOpen(true)}
                  className="inline-flex h-9 items-center gap-1.5 rounded-[var(--radius-control)] border border-danger-600/30 px-3 text-xs font-medium text-danger-600 transition-colors hover:bg-danger-50 focus-ring cursor-pointer"
                >
                  <IconTrash className="h-3.5 w-3.5" />
                  Usuń zajęcia
                </button>
              ) : null}
              {activity.status !== 'archived' ? (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => onStatus(activity, 'archived')}
                  className="inline-flex h-9 items-center rounded-[var(--radius-control)] border border-line-strong px-3 text-xs font-medium text-ink-secondary transition-colors hover:border-danger-600/30 hover:bg-danger-50 hover:text-danger-600 focus-ring cursor-pointer"
                >
                  Zarchiwizuj zajęcia
                </button>
              ) : null}
              <button
                type="button"
                onClick={() => onEdit(activity)}
                className={composeButtonClasses('primary', 'sm', false)}
              >
                <IconEdit className="h-4 w-4" />
                Edytuj dane
              </button>
            </div>
          </div>

          <div className="grid gap-6 lg:grid-cols-[1.2fr_0.8fr]">
            <div className="space-y-4">
              <div>
                <p className="text-xs font-semibold uppercase tracking-[0.06em] text-ink-muted">
                  Krótki opis
                </p>
                <p className="mt-1.5 text-sm leading-relaxed text-ink">
                  {activity.summary}
                </p>
              </div>
              <div>
                <p className="text-xs font-semibold uppercase tracking-[0.06em] text-ink-muted">
                  Pełny opis
                </p>
                <p className="mt-1.5 whitespace-pre-line text-sm leading-relaxed text-ink-secondary">
                  {activity.description}
                </p>
              </div>
            </div>

            <dl className="space-y-3 rounded-2xl border border-line bg-canvas/60 p-4 text-sm">
              <div className="flex justify-between gap-3">
                <dt className="text-ink-muted">Cena</dt>
                <dd className="font-semibold text-ink">{priceLabel(activity)}</dd>
              </div>
              <div className="flex justify-between gap-3">
                <dt className="text-ink-muted">Forma</dt>
                <dd className="font-medium text-ink">
                  {deliveryModeLabelPl(activity.delivery_mode)}
                </dd>
              </div>
              <div className="flex justify-between gap-3">
                <dt className="text-ink-muted">Wiek</dt>
                <dd className="font-medium text-ink">
                  {ageLabel ?? 'Wszystkie grupy wiekowe'}
                </dd>
              </div>
              {activity.city ? (
                <div className="flex justify-between gap-3">
                  <dt className="text-ink-muted">Lokalizacja</dt>
                  <dd className="inline-flex items-center gap-1 text-right font-medium text-ink">
                    <IconMapPin className="h-3.5 w-3.5 text-ink-muted" />
                    {activity.city}
                  </dd>
                </div>
              ) : null}
              {activity.address_line ? (
                <div className="flex justify-between gap-3">
                  <dt className="text-ink-muted">Adres</dt>
                  <dd className="text-right font-medium text-ink">
                    {activity.address_line}
                  </dd>
                </div>
              ) : null}
              <div className="flex justify-between gap-3 border-t border-line pt-3">
                <dt className="text-ink-muted">Slug</dt>
                <dd>
                  <code className="rounded bg-surface px-1.5 py-0.5 text-xs text-ink-secondary">
                    /zajecia/{activity.slug}
                  </code>
                </dd>
              </div>
            </dl>
          </div>
        </Card>
      )}

      {groupModal.open ? (
        <GroupModal
          activityId={activity.id}
          group={groupModal.group}
          onSaved={(updated) => {
            setGroupModal({ open: false, group: null });
            onDetailUpdated(updated);
            onNotify({
              isError: false,
              message: groupModal.group
                ? 'Zapisano zmiany w grupie.'
                : 'Utworzono nową grupę wraz z czatem grupowym.',
            });
          }}
          onClose={() => setGroupModal({ open: false, group: null })}
        />
      ) : null}

      {sessionModalState ? (
        <SessionModal
          group={sessionModalState.group}
          editingSession={sessionModalState.editingSession}
          onSaved={(updated, message) => {
            setSessionModalState(null);
            onDetailUpdated(updated);
            onNotify({ isError: false, message });
          }}
          onClose={() => setSessionModalState(null)}
        />
      ) : null}

      <ConfirmDialog
        open={Boolean(deleteGroupTarget)}
        onClose={() => setDeleteGroupTarget(null)}
        onConfirm={() => void confirmDeleteGroup()}
        title="Usunąć grupę?"
        description={
          deleteGroupTarget
            ? `Grupa „${deleteGroupTarget.name}” zostanie trwale usunięta wraz z niezarezerwowanymi terminami. Usunięcie jest możliwe tylko, gdy grupa nie ma żadnych zapisów.`
            : ''
        }
        confirmLabel={deletingGroup ? 'Usuwanie...' : 'Tak, usuń grupę'}
        cancelLabel="Anuluj"
        tone="danger"
        busy={deletingGroup}
      />

      <ConfirmDialog
        open={deleteActivityOpen}
        onClose={() => setDeleteActivityOpen(false)}
        onConfirm={() => void confirmDeleteActivity()}
        title="Trwale usunąć zajęcia?"
        description={`Zajęcia „${activity.title}” zostaną trwale usunięte wraz z grupami i terminami. Tej operacji nie można cofnąć.`}
        confirmLabel={deletingActivity ? 'Usuwanie...' : 'Tak, usuń zajęcia'}
        cancelLabel="Anuluj"
        tone="danger"
        busy={deletingActivity}
      />

      <ConfirmDialog
        open={Boolean(cancelSessionTarget)}
        onClose={() => setCancelSessionTarget(null)}
        onConfirm={() => void confirmDeleteSession()}
        title="Odwołać termin?"
        description={
          cancelSessionTarget
            ? `Termin ${formatDatetimeLocalPl(cancelSessionTarget.session.starts_at)} w grupie „${cancelSessionTarget.groupName}” zostanie odwołany${
                cancelSessionTarget.session.booked_count > 0
                  ? ` wraz z ${cancelSessionTarget.session.booked_count} aktywnymi rezerwacjami.`
                  : '.'
              } Tej operacji nie można cofnąć.`
            : ''
        }
        confirmLabel={cancellingSession ? 'Odwoływanie...' : 'Tak, odwołaj termin'}
        cancelLabel="Zachowaj termin"
        tone="danger"
        busy={cancellingSession}
      />
    </div>
  );
}
