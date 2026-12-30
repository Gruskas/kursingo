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
  IconChevronDown,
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
  SELECT_CLASS,
  TEXTAREA_CLASS,
  datetimeLocalToRfc3339,
  isoToDateInput,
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
  cancellationPolicyLabel,
  deliveryModeLabelPl,
  formatAgeRangePl,
  formatDatePl,
  formatDatetimeLocalPl,
  formatIsoDatePl,
  formatPriceMinor,
  formatScheduleLabel,
  formatTimeLocalPl,
  initialOf,
  parsePriceMinorInput,
  priceInputValue,
  scheduleTypeLabelPl,
} from '@/lib/format';
import { translateCategoryName } from '@/lib/i18n';
import type {
  ActivityScheduleType,
  ActivityStatusDto,
  DeliveryModeDto,
  GroupUpsertRequest,
  OrganizerActivityDetail,
  OrganizerActivitySummary,
  OrganizerGroupDto,
  OrganizerMemberDto,
  OrganizerRosterResponse,
  OrganizerSessionDto,
  RecurringSessionsRequest,
  SessionCreateRequest,
} from '@/lib/types';
import { useLocale } from '@/providers/LocaleProvider';

type CatalogFilter = 'all' | ActivityStatusDto;

export function ActivitiesCatalogView({
  activities,
  statusBusy,
  canManageCatalog = true,
  onNewActivity,
  onSelectActivity,
  onEditActivity,
  onChangeStatus,
  onOpenRoster,
}: {
  activities: OrganizerActivitySummary[];
  statusBusy: string | null;
  canManageCatalog?: boolean;
  onNewActivity: () => void;
  onSelectActivity: (activityId: string) => void;
  onEditActivity: (activity: OrganizerActivitySummary) => void;
  onChangeStatus: (activity: OrganizerActivitySummary, target: ActivityStatusDto) => void;
  onOpenRoster: (activityId: string) => void;
}) {
  const { locale, tr } = useLocale();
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
      const catLabel = translateCategoryName(
        a.category_slug,
        a.category_name,
        locale,
      ).toLowerCase();
      return (
        a.title.toLowerCase().includes(needle) ||
        a.category_name.toLowerCase().includes(needle) ||
        catLabel.includes(needle) ||
        (a.city ?? '').toLowerCase().includes(needle)
      );
    });
  }, [activities, filter, search, locale]);

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-[-0.025em] text-ink">
            {tr('Twoje zajęcia', 'Your activities')}
          </h1>
          <p className="mt-1 text-sm text-ink-secondary">
            {tr(
              'Wybierz zajęcia, aby zarządzać grupami, terminami i listą zapisów.',
              'Select an activity to manage groups, sessions, and the bookings roster.',
            )}
          </p>
        </div>
        {canManageCatalog ? (
          <button
            type="button"
            onClick={onNewActivity}
            className={composeButtonClasses('primary', 'sm', false)}
          >
            <IconPlus className="h-4 w-4" />
            {tr('Nowe zajęcia', 'New activity')}
          </button>
        ) : null}
      </div>

      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="inline-flex w-fit flex-wrap items-center gap-1 rounded-[var(--radius-control)] border border-line bg-surface p-1 shadow-xs">
          {(
            [
              ['all', tr(`Wszystkie (${counts.all})`, `All (${counts.all})`)],
              ['published', tr(`Publiczne (${counts.published})`, `Public (${counts.published})`)],
              ['draft', tr(`Prywatne (${counts.draft})`, `Private (${counts.draft})`)],
              ['archived', tr(`Archiwum (${counts.archived})`, `Archived (${counts.archived})`)],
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
            placeholder={tr('Szukaj po nazwie lub mieście...', 'Search by name or city...')}
            aria-label={tr('Szukaj zajęć organizatora', 'Search organizer activities')}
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
            {tr('Stwórz swoje pierwsze zajęcia', 'Create your first activity')}
          </h2>
          <p className="mx-auto mt-1.5 max-w-sm text-sm text-ink-secondary">
            {tr(
              'Dodaj opis, okładkę, grupy i terminy — a uczestnicy będą mogli od razu rezerwować miejsca online.',
              'Add a description, cover photo, groups, and sessions so participants can book online right away.',
            )}
          </p>
          <div className="mt-5 flex justify-center">
            <button
              type="button"
              onClick={onNewActivity}
              className={composeButtonClasses('primary', 'md', false)}
            >
              <IconPlus className="h-4 w-4" />
              {tr('Nowe zajęcia', 'New activity')}
            </button>
          </div>
        </Card>
      ) : visible.length === 0 ? (
        <Card padding="md" className="text-center">
          <p className="text-sm text-ink-secondary">
            {tr(
              'Brak zajęć pasujących do wybranych filtrów.',
              'No activities match the selected filters.',
            )}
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
                        {initialOf(activity.title)}
                      </div>
                    )}
                  </button>

                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge tone={statusTone(activity.status)}>
                        {activityStatusLabelPl(activity.status, locale)}
                      </Badge>
                      <Badge tone="outline">
                        {scheduleTypeLabelPl(activity.schedule_type, locale)}
                      </Badge>
                      {activity.auto_archived_at ? (
                        <Badge tone="neutral">
                          {tr('Zarchiwizowano automatycznie', 'Auto-archived')}
                        </Badge>
                      ) : activity.schedule_ends_at &&
                        activity.schedule_type !== 'recurring' &&
                        activity.status !== 'archived' ? (
                        <span className="text-[11px] font-medium text-ink-muted">
                          {tr('Do:', 'Ends:')}{' '}
                          {activity.schedule_type === 'one_time'
                            ? formatDatetimeLocalPl(activity.schedule_ends_at, locale)
                            : formatDatePl(activity.schedule_ends_at, locale)}
                        </span>
                      ) : null}
                      <span className="text-xs font-medium text-ink-muted">
                        {translateCategoryName(
                          activity.category_slug,
                          activity.category_name,
                          locale,
                        )}
                      </span>
                      <span className="text-xs text-ink-muted">·</span>
                      <span className="text-xs text-ink-secondary">
                        {activity.city
                          ? `${activity.city} (${deliveryModeLabelPl(activity.delivery_mode, locale)})`
                          : deliveryModeLabelPl(activity.delivery_mode, locale)}
                      </span>
                      {activity.translations && activity.translations.length > 0 ? (
                        <Badge tone="outline">
                          {[
                            (activity.locale ?? 'pl').toUpperCase(),
                            ...activity.translations.map((t) => t.locale.toUpperCase()),
                          ].join(' · ')}
                        </Badge>
                      ) : null}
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
                        {priceLabel(activity, locale)}
                      </span>
                      <span>
                        {tr('Grupy:', 'Groups:')}{' '}
                        <strong className="text-ink">{activity.groups_count}</strong>
                      </span>
                      <span>
                        {tr('Nadchodzące terminy:', 'Upcoming sessions:')}{' '}
                        <strong className="text-ink">{activity.upcoming_sessions_count}</strong>
                      </span>
                      <span>
                        {tr('Zapisy:', 'Bookings:')}{' '}
                        <strong className="text-ink">{activity.bookings_count}</strong>
                      </span>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 sm:flex-col sm:items-end">
                    <button
                      type="button"
                      onClick={() => onSelectActivity(activity.id)}
                      className={composeButtonClasses('soft', 'sm', false, 'h-8 px-3 text-xs')}
                    >
                      {tr('Zarządzaj', 'Manage')}
                      <IconChevronRight className="h-3.5 w-3.5" />
                    </button>
                    <div className="flex flex-wrap items-center gap-1">
                      {canManageCatalog ? (
                        <button
                          type="button"
                          onClick={() => onEditActivity(activity)}
                          className={composeButtonClasses('ghost', 'sm', false, 'h-8 px-2.5 text-xs')}
                        >
                          <IconEdit className="h-3.5 w-3.5" />
                          {tr('Edytuj', 'Edit')}
                        </button>
                      ) : null}
                      <button
                        type="button"
                        onClick={() => onOpenRoster(activity.id)}
                        className={composeButtonClasses('ghost', 'sm', false, 'h-8 px-2.5 text-xs')}
                      >
                        <IconUsers className="h-3.5 w-3.5" />
                        {tr('Zapisy', 'Bookings')}
                      </button>
                      {canManageCatalog ? (
                        activity.status !== 'published' ? (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => onChangeStatus(activity, 'published')}
                            className="inline-flex h-8 items-center rounded-[var(--radius-control)] px-2.5 text-xs font-medium text-success-600 transition-colors hover:bg-success-50 focus-ring disabled:opacity-50 cursor-pointer"
                          >
                            {busy ? '...' : tr('Opublikuj', 'Publish')}
                          </button>
                        ) : (
                          <button
                            type="button"
                            disabled={busy}
                            onClick={() => onChangeStatus(activity, 'draft')}
                            className="inline-flex h-8 items-center rounded-[var(--radius-control)] px-2.5 text-xs font-medium text-ink-secondary transition-colors hover:bg-surface-subtle focus-ring disabled:opacity-50 cursor-pointer"
                          >
                            {busy ? '...' : tr('Prywatne', 'Private')}
                          </button>
                        )
                      ) : null}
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
  deliveryMode,
  group,
  teamMembers,
  onSaved,
  onClose,
}: {
  activityId: string;
  deliveryMode: DeliveryModeDto;
  group: OrganizerGroupDto | null;
  teamMembers: OrganizerMemberDto[];
  onSaved: (detail: OrganizerActivityDetail) => void;
  onClose: () => void;
}) {
  const { locale, tr } = useLocale();
  const [name, setName] = useState(group?.name ?? '');
  const [scheduleLabel, setScheduleLabel] = useState(group?.schedule_label ?? '');
  const [capacity, setCapacity] = useState(group ? String(group.capacity) : '12');
  const [startsOn, setStartsOn] = useState(group?.starts_on ?? '');
  const [endsOn, setEndsOn] = useState(group?.ends_on ?? '');
  const [isActive, setIsActive] = useState(group ? group.is_active : true);
  const [instructorId, setInstructorId] = useState(group?.instructor_member_id ?? '');
  const [allowSingle, setAllowSingle] = useState(
    group?.allow_single_session_booking ?? true,
  );
  const [allowSeries, setAllowSeries] = useState(
    group?.allow_series_enrollment ?? false,
  );
  const [seriesDiscountPct, setSeriesDiscountPct] = useState(
    String(group?.series_discount_percent ?? 0),
  );
  const [seriesPriceZloty, setSeriesPriceZloty] = useState(
    group?.series_price_minor != null ? priceInputValue(group.series_price_minor) : '',
  );
  const [meetingUrl, setMeetingUrl] = useState(group?.meeting_url ?? '');
  const [meetingPassword, setMeetingPassword] = useState(group?.meeting_password ?? '');
  const [meetingInstructions, setMeetingInstructions] = useState(
    group?.meeting_instructions ?? '',
  );
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const activeInstructors = teamMembers.filter((m) => m.status !== 'inactive');

  const onSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (saving) return;

    let parsedCap: number | null;
    try {
      parsedCap = parseOptionalPositiveInt(capacity, locale);
    } catch (err) {
      setErrorMsg(errorMessage(err));
      return;
    }
    if (parsedCap === null) {
      setErrorMsg(tr('Podaj liczbę miejsc w grupie.', 'Enter the seat limit for this group.'));
      return;
    }
    if (!allowSingle && !allowSeries) {
      setErrorMsg(
        tr(
          'Włącz co najmniej jedną opcję zapisów (pojedyncze zajęcia lub cały cykl).',
          'Enable at least one booking mode (single sessions or full cycle).',
        ),
      );
      return;
    }

    let parsedSeriesPrice: number | null = null;
    if (allowSeries && seriesPriceZloty.trim() !== '') {
      try {
        parsedSeriesPrice = parsePriceMinorInput(seriesPriceZloty, locale);
      } catch (err) {
        setErrorMsg(errorMessage(err));
        return;
      }
    }
    const parsedSeriesDiscount =
      allowSeries && seriesDiscountPct.trim() !== '' ? Number(seriesDiscountPct) : 0;
    if (
      !Number.isInteger(parsedSeriesDiscount) ||
      parsedSeriesDiscount < 0 ||
      parsedSeriesDiscount > 60
    ) {
      setErrorMsg(
        tr(
          'Rabat za cały cykl musi wynosić od 0 do 60%.',
          'Cycle discount must be between 0 and 60%.',
        ),
      );
      return;
    }

    const payload: GroupUpsertRequest = {
      name: name.trim(),
      schedule_label: trimmedOption(scheduleLabel),
      capacity: parsedCap,
      starts_on: trimmedOption(startsOn),
      ends_on: trimmedOption(endsOn),
      is_active: isActive,
      instructor_member_id: trimmedOption(instructorId),
      allow_single_session_booking: allowSingle,
      allow_series_enrollment: allowSeries,
      series_price_minor: allowSeries ? parsedSeriesPrice : null,
      series_discount_percent: allowSeries ? parsedSeriesDiscount : 0,
      meeting_url: deliveryMode === 'in_person' ? null : trimmedOption(meetingUrl),
      meeting_password: deliveryMode === 'in_person' ? null : trimmedOption(meetingPassword),
      meeting_instructions:
        deliveryMode === 'in_person' ? null : trimmedOption(meetingInstructions),
    };

    const validationErr = validateGroup(payload, locale);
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
      title={
        group
          ? tr(`Edytuj grupę „${group.name}”`, `Edit group "${group.name}"`)
          : tr('Nowa grupa', 'New group')
      }
      subtitle={tr(
        'Ustaw nazwę, limit miejsc oraz opcjonalny harmonogram grupy.',
        'Set the name, seat capacity, and optional schedule for this group.',
      )}
      size="md"
      footer={
        <>
          <button
            type="button"
            disabled={saving}
            onClick={onClose}
            className={composeButtonClasses('secondary', 'sm', false)}
          >
            {tr('Anuluj', 'Cancel')}
          </button>
          <button
            type="submit"
            form="group-modal-form"
            disabled={saving}
            className={composeButtonClasses('primary', 'sm', false)}
          >
            {saving
              ? tr('Zapisywanie...', 'Saving...')
              : group
                ? tr('Zapisz zmiany', 'Save changes')
                : tr('Utwórz grupę', 'Create group')}
          </button>
        </>
      }
    >
      <form id="group-modal-form" onSubmit={onSubmit} noValidate className="space-y-4">
        <div className="flex flex-col gap-1.5">
          <label htmlFor="group-name" className={LABEL_CLASS}>
            {tr('Nazwa grupy *', 'Group name *')}
          </label>
          <input
            id="group-name"
            type="text"
            required
            value={name}
            onChange={(event) => setName(event.target.value)}
            placeholder={tr(
              'np. Grupa początkująca (dzieci 7–10 lat)',
              'e.g. Beginner group (kids 7–10 yrs)',
            )}
            className={INPUT_CLASS}
          />
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div className="flex flex-col gap-1.5">
            <label htmlFor="group-capacity" className={LABEL_CLASS}>
              {tr('Limit miejsc *', 'Seat limit *')}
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
              {tr('Etykieta harmonogramu', 'Schedule label')}
            </label>
            <input
              id="group-schedule"
              type="text"
              value={scheduleLabel}
              onChange={(event) => setScheduleLabel(event.target.value)}
              placeholder={tr('np. poniedziałki 17:00–18:30', 'e.g. Mondays 17:00–18:30')}
              className={INPUT_CLASS}
            />
          </div>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div className="flex flex-col gap-1.5">
            <label htmlFor="group-starts-on" className={LABEL_CLASS}>
              {tr('Data rozpoczęcia (opcjonalnie)', 'Start date (optional)')}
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
              {tr('Data zakończenia (opcjonalnie)', 'End date (optional)')}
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

        {activeInstructors.length > 0 ? (
          <div className="flex flex-col gap-1.5">
            <label htmlFor="group-instructor" className={LABEL_CLASS}>
              {tr('Prowadzący grupy (opcjonalnie)', 'Group instructor (optional)')}
            </label>
            <div className="relative">
              <select
                id="group-instructor"
                value={instructorId}
                onChange={(e) => setInstructorId(e.target.value)}
                className={SELECT_CLASS}
              >
                <option value="">{tr('Brak przypisanego prowadzącego', 'No assigned instructor')}</option>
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

        {/* Cycle / Series enrollment */}
        <div className="space-y-3 rounded-xl border border-line bg-surface-subtle/40 p-3.5">
          <p className="text-xs font-semibold text-ink">
            {tr('Tryb zapisów (pojedyncze wejścia / cały cykl)', 'Enrollment mode (single sessions / full cycle)')}
          </p>
          <div className="flex flex-wrap gap-4">
            <label className="flex items-center gap-2 text-xs text-ink cursor-pointer">
              <input
                type="checkbox"
                checked={allowSingle}
                onChange={(e) => setAllowSingle(e.target.checked)}
                className="h-4 w-4 accent-brand-500"
              />
              {tr('Pojedyncze terminy', 'Single sessions')}
            </label>
            <label className="flex items-center gap-2 text-xs text-ink cursor-pointer">
              <input
                type="checkbox"
                checked={allowSeries}
                onChange={(e) => setAllowSeries(e.target.checked)}
                className="h-4 w-4 accent-brand-500"
              />
              {tr('Zapis na cały cykl / semestr', 'Full cycle / semester enrollment')}
            </label>
          </div>

          {allowSeries ? (
            <div className="grid gap-3 pt-1 sm:grid-cols-2">
              <div className="flex flex-col gap-1">
                <label htmlFor="group-series-discount" className={LABEL_CLASS}>
                  {tr('Rabat za cały cykl (%)', 'Full cycle discount (%)')}
                </label>
                <input
                  id="group-series-discount"
                  type="number"
                  min={0}
                  max={60}
                  value={seriesDiscountPct}
                  onChange={(e) => setSeriesDiscountPct(e.target.value)}
                  className={INPUT_CLASS}
                />
              </div>
              <div className="flex flex-col gap-1">
                <label htmlFor="group-series-price" className={LABEL_CLASS}>
                  {tr('Lub stała cena cyklu (PLN)', 'Or fixed cycle price (PLN)')}
                </label>
                <input
                  id="group-series-price"
                  type="text"
                  inputMode="decimal"
                  value={seriesPriceZloty}
                  onChange={(e) => setSeriesPriceZloty(e.target.value)}
                  placeholder={tr('Auto wg liczby terminów', 'Auto from sessions count')}
                  className={INPUT_CLASS}
                />
              </div>
            </div>
          ) : null}
        </div>

        {deliveryMode !== 'in_person' ? (
          <details className="rounded-xl border border-line bg-surface-subtle/30 p-3">
            <summary className="cursor-pointer text-xs font-semibold text-ink-secondary">
              {tr(
                'Własny link spotkania online dla tej grupy (opcjonalnie)',
                'Custom online meeting link for this group (optional)',
              )}
            </summary>
            <div className="mt-3 space-y-3">
              <div className="flex flex-col gap-1">
                <label htmlFor="group-meeting-url" className={LABEL_CLASS}>
                  {tr('Link HTTPS (nadpisuje link główny)', 'HTTPS meeting URL (overrides default)')}
                </label>
                <input
                  id="group-meeting-url"
                  type="url"
                  value={meetingUrl}
                  onChange={(e) => setMeetingUrl(e.target.value)}
                  placeholder="https://meet.google.com/..."
                  className={INPUT_CLASS}
                />
              </div>
              <div className="flex flex-col gap-1">
                <label htmlFor="group-meeting-pass" className={LABEL_CLASS}>
                  {tr('Hasło', 'Passcode')}
                </label>
                <input
                  id="group-meeting-pass"
                  type="text"
                  value={meetingPassword}
                  onChange={(e) => setMeetingPassword(e.target.value)}
                  className={INPUT_CLASS}
                />
              </div>
              <div className="flex flex-col gap-1">
                <label htmlFor="group-meeting-instr" className={LABEL_CLASS}>
                  {tr('Instrukcje', 'Instructions')}
                </label>
                <textarea
                  id="group-meeting-instr"
                  rows={2}
                  value={meetingInstructions}
                  onChange={(e) => setMeetingInstructions(e.target.value)}
                  className={TEXTAREA_CLASS}
                />
              </div>
            </div>
          </details>
        ) : null}

        {group ? (
          <label className="flex items-center gap-2.5 rounded-xl border border-line bg-surface-subtle/50 px-3.5 py-3 text-sm text-ink cursor-pointer">
            <input
              type="checkbox"
              checked={isActive}
              onChange={(event) => setIsActive(event.target.checked)}
              className="h-4 w-4 accent-brand-500"
            />
            <span>
              {tr('Grupa aktywna (widoczna dla zapisów)', 'Active group (open for bookings)')}
            </span>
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

function SessionModal({
  group,
  deliveryMode,
  scheduleType,
  scheduleEndsAt,
  teamMembers,
  editingSession,
  onSaved,
  onClose,
}: {
  group: OrganizerGroupDto;
  deliveryMode: DeliveryModeDto;
  scheduleType: ActivityScheduleType;
  scheduleEndsAt?: string | null;
  teamMembers: OrganizerMemberDto[];
  editingSession?: OrganizerSessionDto | null;
  onSaved: (detail: OrganizerActivityDetail, message: string) => void;
  onClose: () => void;
}) {
  const { locale, tr } = useLocale();
  const isEditing = Boolean(editingSession);
  const isOneTime = scheduleType === 'one_time';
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
  const [instructorId, setInstructorId] = useState(
    editingSession?.instructor_member_id ?? group.instructor_member_id ?? '',
  );
  const [meetingUrl, setMeetingUrl] = useState(editingSession?.meeting_url ?? '');
  const [meetingPassword, setMeetingPassword] = useState(
    editingSession?.meeting_password ?? '',
  );

  // Recurring fields
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState(() =>
    scheduleType === 'fixed_term' && scheduleEndsAt
      ? isoToDateInput(scheduleEndsAt)
      : '',
  );
  const [weekdays, setWeekdays] = useState<number[]>([1, 3]);
  const [startTime, setStartTime] = useState('17:00');
  const [endTime, setEndTime] = useState('18:30');

  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const activeInstructors = teamMembers.filter((m) => m.status !== 'inactive');

  const weekdayOptions: Array<[number, string]> =
    locale === 'en'
      ? [
          [1, 'Mon'],
          [2, 'Tue'],
          [3, 'Wed'],
          [4, 'Thu'],
          [5, 'Fri'],
          [6, 'Sat'],
          [7, 'Sun'],
        ]
      : [
          [1, 'Pn'],
          [2, 'Wt'],
          [3, 'Śr'],
          [4, 'Cz'],
          [5, 'Pt'],
          [6, 'Sb'],
          [7, 'Nd'],
        ];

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
      parsedOverride = parseOptionalPositiveInt(capacityOverride, locale);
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
          setErrorMsg(
            tr(
              'Podaj datę i godzinę rozpoczęcia oraz zakończenia.',
              'Enter both start and end date and time.',
            ),
          );
          setSaving(false);
          return;
        }
        const detail = await putJson<SessionCreateRequest, OrganizerActivityDetail>(
          `/api/v1/organizer/sessions/${editingSession.id}`,
          {
            starts_at: startRfc,
            ends_at: endRfc,
            capacity_override: parsedOverride,
            instructor_member_id: trimmedOption(instructorId),
            meeting_url: deliveryMode === 'in_person' ? null : trimmedOption(meetingUrl),
            meeting_password:
              deliveryMode === 'in_person' ? null : trimmedOption(meetingPassword),
          },
        );
        onSaved(detail, tr('Zapisano zmiany w terminie.', 'Session changes saved.'));
      } else if (mode === 'recurring') {
        if (!startDate || !endDate) {
          setErrorMsg(tr('Podaj zakres dat (od – do).', 'Enter a date range (from – to).'));
          setSaving(false);
          return;
        }
        if (weekdays.length === 0) {
          setErrorMsg(
            tr(
              'Wybierz co najmniej jeden dzień tygodnia.',
              'Select at least one day of the week.',
            ),
          );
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
          instructor_member_id: trimmedOption(instructorId),
        };
        const detail = await postJson<RecurringSessionsRequest, OrganizerActivityDetail>(
          `/api/v1/organizer/groups/${group.id}/sessions/recurring`,
          payload,
        );
        onSaved(
          detail,
          tr('Wygenerowano cykliczne terminy zajęć.', 'Recurring sessions generated.'),
        );
      } else {
        const startRfc = datetimeLocalToRfc3339(startsAt);
        const endRfc = datetimeLocalToRfc3339(endsAt);
        if (!startRfc || !endRfc) {
          setErrorMsg(
            tr(
              'Podaj datę i godzinę rozpoczęcia oraz zakończenia.',
              'Enter both start and end date and time.',
            ),
          );
          setSaving(false);
          return;
        }
        const detail = await postJson<SessionCreateRequest, OrganizerActivityDetail>(
          `/api/v1/organizer/groups/${group.id}/sessions`,
          {
            starts_at: startRfc,
            ends_at: endRfc,
            capacity_override: parsedOverride,
            instructor_member_id: trimmedOption(instructorId),
            meeting_url: deliveryMode === 'in_person' ? null : trimmedOption(meetingUrl),
            meeting_password:
              deliveryMode === 'in_person' ? null : trimmedOption(meetingPassword),
          },
        );
        onSaved(detail, tr('Dodano nowy termin zajęć.', 'New session added.'));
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
      title={
        isEditing
          ? tr(`Edytuj termin — ${group.name}`, `Edit session — ${group.name}`)
          : tr(`Dodaj termin — ${group.name}`, `Add session — ${group.name}`)
      }
      subtitle={tr(
        `Domyślny limit miejsc tej grupy to ${group.capacity}.`,
        `Default seat limit for this group is ${group.capacity}.`,
      )}
      size="md"
      footer={
        <>
          <button
            type="button"
            disabled={saving}
            onClick={onClose}
            className={composeButtonClasses('secondary', 'sm', false)}
          >
            {tr('Anuluj', 'Cancel')}
          </button>
          <button
            type="submit"
            form="session-modal-form"
            disabled={saving}
            className={composeButtonClasses('primary', 'sm', false)}
          >
            {saving
              ? tr('Zapisywanie...', 'Saving...')
              : isEditing
                ? tr('Zapisz zmiany', 'Save changes')
                : mode === 'recurring'
                  ? tr('Wygeneruj terminy', 'Generate sessions')
                  : tr('Dodaj termin', 'Add session')}
          </button>
        </>
      }
    >
      <form id="session-modal-form" onSubmit={onSubmit} noValidate className="space-y-4">
        {!isEditing && !isOneTime ? (
          <div className="grid grid-cols-2 gap-1 rounded-xl border border-line bg-surface-subtle p-1">
            <button
              type="button"
              onClick={() => setMode('single')}
              className={`rounded-lg py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                mode === 'single' ? 'bg-surface text-ink shadow-xs' : 'text-ink-secondary'
              }`}
            >
              {tr('Pojedynczy termin', 'Single session')}
            </button>
            <button
              type="button"
              onClick={() => setMode('recurring')}
              className={`rounded-lg py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                mode === 'recurring' ? 'bg-surface text-ink shadow-xs' : 'text-ink-secondary'
              }`}
            >
              {tr('Cykliczne terminy', 'Recurring sessions')}
            </button>
          </div>
        ) : !isEditing && isOneTime ? (
          <p className="rounded-xl border border-line bg-surface-subtle/50 px-3 py-2 text-xs text-ink-secondary">
            {tr(
              'Zajęcia jednorazowe obsługują jeden aktywny termin w grupie. Po jego zakończeniu oferta automatycznie trafi do archiwum.',
              'One-time activities support a single active session per group. Once it ends, the listing is automatically archived.',
            )}
          </p>
        ) : null}

        {isEditing || isOneTime || mode === 'single' ? (
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="flex flex-col gap-1.5">
              <label htmlFor="session-starts-at" className={LABEL_CLASS}>
                {tr('Początek *', 'Start *')}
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
                {tr('Koniec *', 'End *')}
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
                  {tr('Od daty *', 'From date *')}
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
                  {tr('Do daty *', 'To date *')}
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
              <span className={LABEL_CLASS}>{tr('Dni tygodnia *', 'Days of the week *')}</span>
              <div className="flex flex-wrap gap-1.5">
                {weekdayOptions.map(([day, label]) => {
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
                  {tr('Godzina rozpoczęcia *', 'Start time *')}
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
                  {tr('Godzina zakończenia *', 'End time *')}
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
              {tr(
                'Jednorazowo można wygenerować do 52 przyszłych terminów.',
                'You can generate up to 52 future sessions at once.',
              )}
            </p>
          </div>
        )}

        <div className="flex flex-col gap-1.5">
          <label htmlFor="session-capacity-override" className={LABEL_CLASS}>
            {tr('Indywidualny limit miejsc (opcjonalnie)', 'Custom seat limit (optional)')}
          </label>
          <input
            id="session-capacity-override"
            type="number"
            min={1}
            max={10000}
            value={capacityOverride}
            onChange={(event) => setCapacityOverride(event.target.value)}
            placeholder={tr(
              `Domyślnie ${group.capacity} (wg grupy)`,
              `Default ${group.capacity} (from group)`,
            )}
            className={INPUT_CLASS}
          />
        </div>

        {activeInstructors.length > 0 ? (
          <div className="flex flex-col gap-1.5">
            <label htmlFor="session-instructor" className={LABEL_CLASS}>
              {tr('Prowadzący / zastępstwo (opcjonalnie)', 'Instructor / substitute (optional)')}
            </label>
            <div className="relative">
              <select
                id="session-instructor"
                value={instructorId}
                onChange={(e) => setInstructorId(e.target.value)}
                className={SELECT_CLASS}
              >
                <option value="">{tr('Domyślny dla grupy', 'Group default')}</option>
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

        {deliveryMode !== 'in_person' && (isEditing || mode === 'single') ? (
          <div className="grid gap-3 rounded-xl border border-line bg-surface-subtle/30 p-3 sm:grid-cols-2">
            <div className="flex flex-col gap-1 sm:col-span-2">
              <label htmlFor="session-meeting-url" className={LABEL_CLASS}>
                {tr('Indywidualny link spotkania online (opcjonalnie)', 'Session-specific online link (optional)')}
              </label>
              <input
                id="session-meeting-url"
                type="url"
                value={meetingUrl}
                onChange={(e) => setMeetingUrl(e.target.value)}
                placeholder="https://meet.google.com/..."
                className={INPUT_CLASS}
              />
            </div>
            <div className="flex flex-col gap-1 sm:col-span-2">
              <label htmlFor="session-meeting-pass" className={LABEL_CLASS}>
                {tr('Hasło (opcjonalnie)', 'Passcode (optional)')}
              </label>
              <input
                id="session-meeting-pass"
                type="text"
                value={meetingPassword}
                onChange={(e) => setMeetingPassword(e.target.value)}
                className={INPUT_CLASS}
              />
            </div>
          </div>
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
 * Focused Activity Workspace View (Inner Tabs: Groups & Sessions | Roster | Summary)
 * ========================================================================== */

type WorkspaceSubTab = 'groups' | 'roster' | 'summary';

export function ActivityWorkspaceView({
  detail,
  teamMembers = [],
  canManageCatalog = true,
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
  teamMembers?: OrganizerMemberDto[];
  canManageCatalog?: boolean;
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
  const { locale, tr } = useLocale();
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
      onNotify({
        isError: false,
        message: tr('Grupa została usunięta.', 'Group has been deleted.'),
      });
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
      onNotify({
        isError: false,
        message: tr('Termin został odwołany.', 'Session has been cancelled.'),
      });
    } catch (err) {
      onNotify({ isError: true, message: errorMessage(err) });
    } finally {
      setCancellingSession(false);
    }
  };

  const ageLabel = formatAgeRangePl(activity.min_age_years, activity.max_age_years, locale);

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
          {tr('Wróć do listy zajęć', 'Back to activities list')}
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
                    {initialOf(activity.title)}
                  </div>
                )}
              </div>

              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <Badge tone={statusTone(activity.status)}>
                    {activityStatusLabelPl(activity.status, locale)}
                  </Badge>
                  <Badge tone="neutral">
                    {translateCategoryName(
                      activity.category_slug,
                      activity.category_name,
                      locale,
                    )}
                  </Badge>
                  <Badge tone="outline">
                    {scheduleTypeLabelPl(activity.schedule_type, locale)}
                  </Badge>
                  {activity.auto_archived_at ? (
                    <Badge tone="neutral">
                      {tr('Zarchiwizowano automatycznie', 'Auto-archived')}
                    </Badge>
                  ) : null}
                  {activity.translations && activity.translations.length > 0 ? (
                    <Badge tone="outline">
                      {[
                        (activity.locale ?? 'pl').toUpperCase(),
                        ...activity.translations.map((t) => t.locale.toUpperCase()),
                      ].join(' · ')}
                    </Badge>
                  ) : null}
                  <span className="text-xs font-semibold text-ink tabular-nums">
                    {priceLabel(activity, locale)}
                  </span>
                </div>
                <h1 className="mt-1.5 font-display text-xl font-bold tracking-[-0.02em] text-ink sm:text-2xl">
                  {activity.title}
                </h1>
                <p className="mt-1 text-xs text-ink-secondary">
                  {deliveryModeLabelPl(activity.delivery_mode, locale)}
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
                  {tr('Czat ogólny', 'General chat')}
                </Link>
              ) : null}

              {activity.status === 'published' ? (
                <Link
                  href={`/zajecia/${activity.slug}`}
                  className={composeButtonClasses('secondary', 'sm', false)}
                >
                  <IconExternalLink className="h-4 w-4" />
                  {tr('Podgląd', 'Preview')}
                </Link>
              ) : null}

              {canManageCatalog ? (
                <>
                  <button
                    type="button"
                    onClick={() => onEdit(activity)}
                    className={composeButtonClasses('secondary', 'sm', false)}
                  >
                    <IconEdit className="h-4 w-4" />
                    {tr('Edytuj', 'Edit')}
                  </button>

                  {activity.status !== 'published' ? (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => onStatus(activity, 'published')}
                      className={composeButtonClasses('primary', 'sm', false)}
                    >
                      {busy
                        ? tr('Zapisywanie...', 'Saving...')
                        : tr('Opublikuj', 'Publish')}
                    </button>
                  ) : (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => onStatus(activity, 'draft')}
                      className={composeButtonClasses('ghost', 'sm', false)}
                    >
                      {busy ? '...' : tr('Ustaw prywatne', 'Set private')}
                    </button>
                  )}
                </>
              ) : null}
            </div>
          </div>

          {/* Inner sub-tabs */}
          <div className="mt-5 flex gap-1 overflow-x-auto border-t border-line pt-4">
            {(
              [
                [
                  'groups',
                  tr(
                    `Grupy i terminy (${detail.groups.length})`,
                    `Groups & sessions (${detail.groups.length})`,
                  ),
                ],
                [
                  'roster',
                  tr(
                    `Zapisy (${activity.bookings_count})`,
                    `Bookings (${activity.bookings_count})`,
                  ),
                ],
                ['summary', tr('Podsumowanie oferty', 'Listing summary')],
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
                {tr('Grupy i harmonogram terminów', 'Groups & session schedule')}
              </h2>
              <p className="text-xs text-ink-secondary">
                {tr(
                  'Każda grupa posiada własny czat i listę nadchodzących spotkań.',
                  'Each group has its own chat and list of upcoming sessions.',
                )}
              </p>
            </div>
            {canManageCatalog ? (
              <button
                type="button"
                onClick={() => setGroupModal({ open: true, group: null })}
                className={composeButtonClasses('primary', 'sm', false)}
              >
                <IconPlus className="h-4 w-4" />
                {tr('Nowa grupa', 'New group')}
              </button>
            ) : null}
          </div>

          {detail.groups.length === 0 ? (
            <Card padding="lg" className="text-center">
              <p className="text-sm font-medium text-ink">
                {tr(
                  'Te zajęcia nie mają jeszcze żadnej grupy',
                  'This activity has no groups yet',
                )}
              </p>
              <p className="mt-1 text-xs text-ink-secondary">
                {tr(
                  'Dodaj pierwszą grupę, a następnie zaplanuj w niej terminy spotkań.',
                  'Add your first group, then schedule sessions for it.',
                )}
              </p>
              <div className="mt-4 flex justify-center">
                <button
                  type="button"
                  onClick={() => setGroupModal({ open: true, group: null })}
                  className={composeButtonClasses('primary', 'sm', false)}
                >
                  <IconPlus className="h-4 w-4" />
                  {tr('Dodaj grupę', 'Add group')}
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
                          {group.is_active
                            ? tr('Aktywna', 'Active')
                            : tr('Nieaktywna', 'Inactive')}
                        </Badge>
                        <Badge tone="outline">
                          {tr(`Miejsca: ${group.capacity}`, `Seats: ${group.capacity}`)}
                        </Badge>
                        {group.instructor_name ? (
                          <Badge tone="brand">
                            {tr(`Prowadzący: ${group.instructor_name}`, `Instructor: ${group.instructor_name}`)}
                          </Badge>
                        ) : null}
                        {group.allow_series_enrollment ? (
                          <Badge tone="success">
                            {group.series_price_minor != null
                              ? tr(
                                  `Cykl: ${formatPriceMinor(group.series_price_minor, activity.currency, 'pl')}`,
                                  `Cycle: ${formatPriceMinor(group.series_price_minor, activity.currency, 'en')}`,
                                )
                              : (group.series_discount_percent ?? 0) > 0
                                ? tr(
                                    `Zapis na cykl (-${group.series_discount_percent}%)`,
                                    `Full cycle (-${group.series_discount_percent}%)`,
                                  )
                                : tr('Zapis na cykl', 'Full cycle')}
                          </Badge>
                        ) : null}
                      </div>
                      <p className="mt-1 text-xs text-ink-secondary">
                        {formatScheduleLabel(group.schedule_label, locale) ??
                          tr('Brak etykiety harmonogramu', 'No schedule label')}
                        {group.starts_on
                          ? ` · ${tr('od', 'from')} ${formatIsoDatePl(group.starts_on, locale)}`
                          : ''}
                        {group.ends_on
                          ? ` ${tr('do', 'to')} ${formatIsoDatePl(group.ends_on, locale)}`
                          : ''}
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      {group.chat_thread_id ? (
                        <Link
                          href={`/wiadomosci?watek=${group.chat_thread_id}`}
                          className={composeButtonClasses('soft', 'sm', false, 'h-8 px-3 text-xs')}
                        >
                          <IconMessage className="h-3.5 w-3.5" />
                          {tr('Czat grupy', 'Group chat')}
                        </Link>
                      ) : null}
                      {canManageCatalog ? (
                        <>
                          <button
                            type="button"
                            onClick={() => setGroupModal({ open: true, group })}
                            className={composeButtonClasses('secondary', 'sm', false, 'h-8 px-3 text-xs')}
                          >
                            <IconEdit className="h-3.5 w-3.5" />
                            {tr('Edytuj', 'Edit')}
                          </button>
                          <button
                            type="button"
                            onClick={() => setDeleteGroupTarget(group)}
                            title={tr('Usuń pustą grupę', 'Delete empty group')}
                            className="inline-flex h-8 items-center gap-1 rounded-[var(--radius-control)] px-2.5 text-xs font-medium text-danger-600 transition-colors hover:bg-danger-50 focus-ring cursor-pointer"
                          >
                            <IconTrash className="h-3.5 w-3.5" />
                            {tr('Usuń', 'Delete')}
                          </button>
                          <button
                            type="button"
                            onClick={() => setSessionModalState({ group })}
                            className={composeButtonClasses('primary', 'sm', false, 'h-8 px-3 text-xs')}
                          >
                            <IconPlus className="h-3.5 w-3.5" />
                            {tr('Dodaj termin', 'Add session')}
                          </button>
                        </>
                      ) : null}
                    </div>
                  </div>

                  {group.sessions.length === 0 ? (
                    <div className="rounded-xl border border-dashed border-line-strong bg-canvas/50 px-4 py-5 text-center text-xs text-ink-secondary">
                      {tr(
                        'Brak zaplanowanych terminów w tej grupie. Kliknij „Dodaj termin”, aby otworzyć zapisy.',
                        'No sessions scheduled in this group yet. Click "Add session" to open bookings.',
                      )}
                    </div>
                  ) : (
                    <div className="overflow-x-auto rounded-xl border border-line">
                      <table className="min-w-full text-left text-xs">
                        <thead className="bg-surface-subtle/80 text-[11px] uppercase tracking-wider text-ink-muted">
                          <tr>
                            <th className="px-4 py-2.5 font-semibold">
                              {tr('Termin', 'Session')}
                            </th>
                            <th className="px-4 py-2.5 font-semibold">
                              {tr('Obłożenie', 'Occupancy')}
                            </th>
                            <th className="px-4 py-2.5 font-semibold">
                              {tr('Status', 'Status')}
                            </th>
                            <th className="px-4 py-2.5 font-semibold text-right">
                              {tr('Akcja', 'Action')}
                            </th>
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
                                  <div>
                                    {formatDatetimeLocalPl(session.starts_at, locale)} –{' '}
                                    {formatTimeLocalPl(session.ends_at)}
                                  </div>
                                  {session.instructor_name ? (
                                    <p className="mt-0.5 text-[11px] font-normal text-ink-muted">
                                      {session.instructor_name}
                                    </p>
                                  ) : null}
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
                                    {sessionStatusLabel(session.status, locale)}
                                  </Badge>
                                </td>
                                <td className="px-4 py-3 text-right">
                                  {!isCancelled && canManageCatalog ? (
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
                                        {tr('Edytuj', 'Edit')}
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
                                        {tr('Odwołaj', 'Cancel')}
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
              {tr('Szczegóły oferty', 'Listing details')}
            </h2>
            {canManageCatalog ? (
              <div className="flex flex-wrap items-center gap-2">
                {activity.bookings_count === 0 ? (
                  <button
                    type="button"
                    onClick={() => setDeleteActivityOpen(true)}
                    className="inline-flex h-9 items-center gap-1.5 rounded-[var(--radius-control)] border border-danger-600/30 px-3 text-xs font-medium text-danger-600 transition-colors hover:bg-danger-50 focus-ring cursor-pointer"
                  >
                    <IconTrash className="h-3.5 w-3.5" />
                    {tr('Usuń zajęcia', 'Delete activity')}
                  </button>
                ) : null}
                {activity.status !== 'archived' ? (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => onStatus(activity, 'archived')}
                    className="inline-flex h-9 items-center rounded-[var(--radius-control)] border border-line-strong px-3 text-xs font-medium text-ink-secondary transition-colors hover:border-danger-600/30 hover:bg-danger-50 hover:text-danger-600 focus-ring cursor-pointer"
                  >
                    {tr('Zarchiwizuj zajęcia', 'Archive activity')}
                  </button>
                ) : null}
                <button
                  type="button"
                  onClick={() => onEdit(activity)}
                  className={composeButtonClasses('primary', 'sm', false)}
                >
                  <IconEdit className="h-4 w-4" />
                  {tr('Edytuj dane', 'Edit details')}
                </button>
              </div>
            ) : null}
          </div>

          <div className="grid gap-6 lg:grid-cols-[1.2fr_0.8fr]">
            <div className="space-y-4">
              <div>
                <p className="text-xs font-semibold uppercase tracking-[0.06em] text-ink-muted">
                  {tr('Krótki opis', 'Short summary')}
                </p>
                <p className="mt-1.5 text-sm leading-relaxed text-ink">
                  {activity.summary}
                </p>
              </div>
              <div>
                <p className="text-xs font-semibold uppercase tracking-[0.06em] text-ink-muted">
                  {tr('Pełny opis', 'Full description')}
                </p>
                <p className="mt-1.5 whitespace-pre-line text-sm leading-relaxed text-ink-secondary">
                  {activity.description}
                </p>
              </div>
            </div>

            <dl className="space-y-3 rounded-2xl border border-line bg-canvas/60 p-4 text-sm">
              <div className="flex justify-between gap-3">
                <dt className="text-ink-muted">{tr('Cena', 'Price')}</dt>
                <dd className="font-semibold text-ink">{priceLabel(activity, locale)}</dd>
              </div>
              <div className="flex justify-between gap-3">
                <dt className="text-ink-muted">{tr('Forma', 'Format')}</dt>
                <dd className="font-medium text-ink">
                  {deliveryModeLabelPl(activity.delivery_mode, locale)}
                </dd>
              </div>
              <div className="flex justify-between gap-3">
                <dt className="text-ink-muted">{tr('Typ zajęć', 'Schedule type')}</dt>
                <dd className="font-medium text-ink">
                  {scheduleTypeLabelPl(activity.schedule_type, locale)}
                </dd>
              </div>
              {activity.schedule_ends_at && activity.schedule_type !== 'recurring' ? (
                <div className="flex justify-between gap-3">
                  <dt className="text-ink-muted">
                    {tr('Auto-archiwizacja', 'Auto-archive')}
                  </dt>
                  <dd className="text-right font-medium text-ink">
                    {activity.schedule_type === 'one_time'
                      ? formatDatetimeLocalPl(activity.schedule_ends_at, locale)
                      : formatDatePl(activity.schedule_ends_at, locale)}
                  </dd>
                </div>
              ) : null}
              <div className="flex justify-between gap-3">
                <dt className="text-ink-muted">{tr('Wiek', 'Age')}</dt>
                <dd className="font-medium text-ink">
                  {ageLabel ?? tr('Wszystkie grupy wiekowe', 'All age groups')}
                </dd>
              </div>
              {activity.city ? (
                <div className="flex justify-between gap-3">
                  <dt className="text-ink-muted">{tr('Lokalizacja', 'Location')}</dt>
                  <dd className="inline-flex items-center gap-1 text-right font-medium text-ink">
                    <IconMapPin className="h-3.5 w-3.5 text-ink-muted" />
                    {activity.city}
                  </dd>
                </div>
              ) : null}
              {activity.address_line ? (
                <div className="flex justify-between gap-3">
                  <dt className="text-ink-muted">{tr('Adres', 'Address')}</dt>
                  <dd className="text-right font-medium text-ink">
                    {activity.address_line}
                  </dd>
                </div>
              ) : null}
              <div className="flex justify-between gap-3">
                <dt className="text-ink-muted">{tr('Anulacja', 'Cancellation')}</dt>
                <dd className="text-right font-medium text-ink">
                  {cancellationPolicyLabel(
                    activity.cancellation_policy,
                    activity.free_cancellation_hours,
                    locale,
                  )}
                </dd>
              </div>
              {(activity.sibling_discount_percent ?? 0) > 0 ? (
                <div className="flex justify-between gap-3">
                  <dt className="text-ink-muted">{tr('Rodzeństwo', 'Sibling')}</dt>
                  <dd className="font-semibold text-success-600">
                    -{activity.sibling_discount_percent}%
                  </dd>
                </div>
              ) : null}
              <div className="flex justify-between gap-3 border-t border-line pt-3">
                <dt className="text-ink-muted">{tr('Slug', 'Slug')}</dt>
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
          deliveryMode={activity.delivery_mode}
          group={groupModal.group}
          teamMembers={teamMembers}
          onSaved={(updated) => {
            setGroupModal({ open: false, group: null });
            onDetailUpdated(updated);
            onNotify({
              isError: false,
              message: groupModal.group
                ? tr('Zapisano zmiany w grupie.', 'Group changes saved.')
                : tr(
                    'Utworzono nową grupę wraz z czatem grupowym.',
                    'New group created along with its group chat.',
                  ),
            });
          }}
          onClose={() => setGroupModal({ open: false, group: null })}
        />
      ) : null}

      {sessionModalState ? (
        <SessionModal
          group={sessionModalState.group}
          deliveryMode={activity.delivery_mode}
          scheduleType={activity.schedule_type ?? 'recurring'}
          scheduleEndsAt={activity.schedule_ends_at ?? null}
          teamMembers={teamMembers}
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
        title={tr('Usunąć grupę?', 'Delete group?')}
        description={
          deleteGroupTarget
            ? tr(
                `Grupa „${deleteGroupTarget.name}” zostanie trwale usunięta wraz z niezarezerwowanymi terminami. Usunięcie jest możliwe tylko, gdy grupa nie ma żadnych zapisów.`,
                `Group "${deleteGroupTarget.name}" will be permanently deleted along with its unbooked sessions. Deletion is only possible when the group has no bookings.`,
              )
            : ''
        }
        confirmLabel={
          deletingGroup
            ? tr('Usuwanie...', 'Deleting...')
            : tr('Tak, usuń grupę', 'Yes, delete group')
        }
        cancelLabel={tr('Anuluj', 'Cancel')}
        tone="danger"
        busy={deletingGroup}
      />

      <ConfirmDialog
        open={deleteActivityOpen}
        onClose={() => setDeleteActivityOpen(false)}
        onConfirm={() => void confirmDeleteActivity()}
        title={tr('Trwale usunąć zajęcia?', 'Permanently delete activity?')}
        description={tr(
          `Zajęcia „${activity.title}” zostaną trwale usunięte wraz z grupami i terminami. Tej operacji nie można cofnąć.`,
          `Activity "${activity.title}" will be permanently deleted along with its groups and sessions. This action cannot be undone.`,
        )}
        confirmLabel={
          deletingActivity
            ? tr('Usuwanie...', 'Deleting...')
            : tr('Tak, usuń zajęcia', 'Yes, delete activity')
        }
        cancelLabel={tr('Anuluj', 'Cancel')}
        tone="danger"
        busy={deletingActivity}
      />

      <ConfirmDialog
        open={Boolean(cancelSessionTarget)}
        onClose={() => setCancelSessionTarget(null)}
        onConfirm={() => void confirmDeleteSession()}
        title={tr('Odwołać termin?', 'Cancel session?')}
        description={
          cancelSessionTarget
            ? tr(
                `Termin ${formatDatetimeLocalPl(cancelSessionTarget.session.starts_at, 'pl')} w grupie „${cancelSessionTarget.groupName}” zostanie odwołany${
                  cancelSessionTarget.session.booked_count > 0
                    ? ` wraz z ${cancelSessionTarget.session.booked_count} aktywnymi rezerwacjami.`
                    : '.'
                } Tej operacji nie można cofnąć.`,
                `The session on ${formatDatetimeLocalPl(cancelSessionTarget.session.starts_at, 'en')} in group "${cancelSessionTarget.groupName}" will be cancelled${
                  cancelSessionTarget.session.booked_count > 0
                    ? ` along with ${cancelSessionTarget.session.booked_count} active booking${cancelSessionTarget.session.booked_count === 1 ? '' : 's'}.`
                    : '.'
                } This action cannot be undone.`,
              )
            : ''
        }
        confirmLabel={
          cancellingSession
            ? tr('Odwoływanie...', 'Cancelling...')
            : tr('Tak, odwołaj termin', 'Yes, cancel session')
        }
        cancelLabel={tr('Zachowaj termin', 'Keep session')}
        tone="danger"
        busy={cancellingSession}
      />
    </div>
  );
}
