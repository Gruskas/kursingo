'use client';

import { useMemo, useState } from 'react';

import { Badge } from '@/components/design-system/Badge';
import { composeButtonClasses } from '@/components/design-system/Button';
import { Card } from '@/components/design-system/Card';
import {
  IconCalendar,
  IconChevronDown,
  IconDownload,
  IconSearch,
  IconUsers,
} from '@/components/design-system/icons';
import { errorMessage, putJson } from '@/lib/api';
import { formatDateLocalPl, formatDatetimeLocalPl, formatPriceMinor } from '@/lib/format';
import type {
  BookingStatus,
  OrganizerActivitySummary,
  OrganizerRosterResponse,
  UpdateBookingStatusRequest,
} from '@/lib/types';
import {
  SELECT_CLASS,
  filteredRosterItems,
  rosterStatusLabel,
  rosterStatusTone,
} from '@/components/organizer/shared';

const FILTER_OPTIONS: Array<[string, string]> = [
  ['all', 'Wszystkie'],
  ['confirmed' satisfies BookingStatus, 'Potwierdzone'],
  ['attended' satisfies BookingStatus, 'Odbyte'],
  ['cancelled' satisfies BookingStatus, 'Anulowane'],
  ['no_show' satisfies BookingStatus, 'Nieobecność'],
];

const STATUS_ACTIONS: Array<[BookingStatus, string]> = [
  ['confirmed', 'Potwierdzona'],
  ['attended', 'Obecny'],
  ['no_show', 'Nieobecny'],
  ['cancelled', 'Anuluj'],
];

function escapeCsv(value: string): string {
  if (/[",\n\r]/.test(value)) {
    return `"${value.replace(/"/g, '""')}"`;
  }
  return value;
}

export function RosterPanel({
  roster,
  loading,
  error,
  activities,
  selectedActivityId,
  onSelectActivity,
  onRosterUpdated,
  onNotify,
  embedded = false,
}: {
  roster: OrganizerRosterResponse | null;
  loading: boolean;
  error: string | null;
  activities?: OrganizerActivitySummary[];
  selectedActivityId?: string | null;
  onSelectActivity?: (activityId: string) => void;
  onRosterUpdated?: (updated: OrganizerRosterResponse) => void;
  onNotify?: (notice: { isError: boolean; message: string }) => void;
  embedded?: boolean;
}) {
  const [statusFilter, setStatusFilter] = useState('all');
  const [search, setSearch] = useState('');
  const [busyBookingId, setBusyBookingId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const filtered = useMemo(() => {
    if (!roster) return [];
    const byStatus = filteredRosterItems(roster, statusFilter);
    const needle = search.trim().toLowerCase();
    if (!needle) return byStatus;
    return byStatus.filter(
      (item) =>
        item.participant_name.toLowerCase().includes(needle) ||
        item.account_email.toLowerCase().includes(needle) ||
        item.group_name.toLowerCase().includes(needle),
    );
  }, [roster, statusFilter, search]);

  const updateBookingStatus = async (bookingId: string, status: BookingStatus) => {
    if (busyBookingId) return;
    setBusyBookingId(bookingId);
    setActionError(null);
    try {
      const updated = await putJson<UpdateBookingStatusRequest, OrganizerRosterResponse>(
        `/api/v1/organizer/bookings/${bookingId}/status`,
        { status },
      );
      onRosterUpdated?.(updated);
      onNotify?.({
        isError: false,
        message: `Zaktualizowano status zapisu na: ${rosterStatusLabel(status)}.`,
      });
    } catch (err) {
      const msg = errorMessage(err);
      setActionError(msg);
      onNotify?.({ isError: true, message: msg });
    } finally {
      setBusyBookingId(null);
    }
  };

  const exportCsv = () => {
    if (!roster || filtered.length === 0) return;
    const header = ['Uczestnik', 'E-mail', 'Grupa', 'Termin', 'Status', 'Cena', 'Zapisano'];
    const rows = filtered.map((item) => [
      item.participant_name,
      item.account_email,
      item.group_name,
      formatDatetimeLocalPl(item.session_starts_at),
      rosterStatusLabel(item.status),
      formatPriceMinor(item.price_minor, item.currency),
      formatDateLocalPl(item.created_at),
    ]);
    const csv = [header, ...rows]
      .map((line) => line.map((cell) => escapeCsv(cell)).join(','))
      .join('\r\n');
    const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `zapisy-${roster.activity_title.toLowerCase().replace(/[^a-z0-9]+/gi, '-')}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-5">
      {!embedded ? (
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <h1 className="font-display text-2xl font-bold tracking-[-0.025em] text-ink">
              Lista zapisów i obecność
            </h1>
            <p className="mt-1 text-sm text-ink-secondary">
              Przeglądaj uczestników, oznaczaj obecność, anuluj rezerwacje i eksportuj listy CSV.
            </p>
          </div>
          {roster && filtered.length > 0 ? (
            <button
              type="button"
              onClick={exportCsv}
              className={composeButtonClasses('secondary', 'sm', false)}
            >
              <IconDownload className="h-4 w-4" />
              Eksportuj CSV
            </button>
          ) : null}
        </div>
      ) : null}

      <Card padding="md" className="space-y-4">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex flex-wrap items-center gap-3">
            {!embedded && activities && activities.length > 0 && onSelectActivity ? (
              <div className="relative min-w-[16rem]">
                <label htmlFor="roster-activity-select" className="sr-only">
                  Wybierz zajęcia
                </label>
                <select
                  id="roster-activity-select"
                  value={selectedActivityId ?? ''}
                  onChange={(event) => onSelectActivity(event.target.value)}
                  className={SELECT_CLASS}
                >
                  {activities.map((act) => (
                    <option key={act.id} value={act.id}>
                      {act.title} ({act.bookings_count})
                    </option>
                  ))}
                </select>
                <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-ink-muted">
                  <IconChevronDown className="h-4 w-4" />
                </span>
              </div>
            ) : roster ? (
              <div className="flex items-center gap-2">
                <h2 className="font-display text-base font-semibold text-ink">
                  Zapisy i obecność: {roster.activity_title}
                </h2>
                <Badge tone="brand">{roster.items.length}</Badge>
              </div>
            ) : null}

            <div className="relative flex-1 sm:w-64 sm:flex-none">
              <IconSearch className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-muted" />
              <input
                type="search"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Szukaj uczestnika, e-maila..."
                aria-label="Szukaj na liście zapisów"
                className="h-10 w-full rounded-[var(--radius-control)] border border-line-strong bg-surface pl-9 pr-3 text-sm text-ink placeholder:text-ink-muted shadow-xs focus:border-brand-500 focus-ring"
              />
            </div>
          </div>

          {embedded && roster && filtered.length > 0 ? (
            <button
              type="button"
              onClick={exportCsv}
              className={composeButtonClasses('secondary', 'sm', false)}
            >
              <IconDownload className="h-4 w-4" />
              CSV
            </button>
          ) : null}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {FILTER_OPTIONS.map(([value, label]) => {
            const active = statusFilter === value;
            return (
              <button
                key={value}
                type="button"
                onClick={() => setStatusFilter(value)}
                className={`rounded-full px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer focus-ring ${
                  active
                    ? 'bg-brand-500 text-white shadow-xs'
                    : 'border border-line bg-surface-subtle/60 text-ink-secondary hover:border-brand-200 hover:text-ink'
                }`}
              >
                {label}
              </button>
            );
          })}
        </div>

        {actionError ? (
          <div
            role="alert"
            className="rounded-[var(--radius-control)] border border-danger-600/20 bg-danger-50 px-4 py-2.5 text-xs font-medium text-danger-600"
          >
            {actionError}
          </div>
        ) : null}

        {error ? (
          <div
            role="alert"
            className="rounded-[var(--radius-control)] border border-danger-600/20 bg-danger-50 px-4 py-3 text-sm font-medium text-danger-600"
          >
            {error}
          </div>
        ) : loading ? (
          <div className="space-y-2.5">
            {[1, 2, 3].map((k) => (
              <div
                key={k}
                className="h-12 animate-pulse rounded-lg bg-surface-subtle"
              />
            ))}
          </div>
        ) : !roster ? (
          <div className="rounded-xl border border-dashed border-line-strong bg-canvas/50 px-6 py-10 text-center">
            <IconUsers className="mx-auto h-7 w-7 text-ink-muted" />
            <p className="mt-3 text-sm font-medium text-ink">
              Wybierz zajęcia, aby zobaczyć listę uczestników
            </p>
          </div>
        ) : roster.items.length === 0 ? (
          <div className="rounded-xl border border-dashed border-line-strong bg-canvas/50 px-6 py-10 text-center">
            <IconCalendar className="mx-auto h-7 w-7 text-ink-muted" />
            <p className="mt-3 text-sm font-medium text-ink">
              Brak zapisów na te zajęcia
            </p>
            <p className="mt-1 text-xs text-ink-secondary">
              Gdy pierwszy uczestnik zarezerwuje miejsce, pojawi się w tej tabeli.
            </p>
          </div>
        ) : filtered.length === 0 ? (
          <p className="rounded-xl border border-dashed border-line bg-canvas/50 px-4 py-6 text-center text-sm text-ink-secondary">
            Brak zapisów pasujących do aktualnych filtrów.
          </p>
        ) : (
          <>
            {/* Desktop Table */}
            <div className="hidden overflow-x-auto rounded-xl border border-line md:block">
              <table className="min-w-full text-left text-xs">
                <thead className="bg-surface-subtle/80 text-[11px] uppercase tracking-wider text-ink-muted">
                  <tr>
                    <th className="px-4 py-3 font-semibold">Uczestnik</th>
                    <th className="px-4 py-3 font-semibold">Grupa</th>
                    <th className="px-4 py-3 font-semibold">Termin</th>
                    <th className="px-4 py-3 font-semibold">Status</th>
                    <th className="px-4 py-3 font-semibold">Obecność / akcja</th>
                    <th className="px-4 py-3 font-semibold text-right">Kwota</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line bg-surface">
                  {filtered.map((item) => {
                    const isBusy = busyBookingId === item.booking_id;
                    return (
                      <tr
                        key={item.booking_id}
                        className="transition-colors hover:bg-surface-subtle/40"
                      >
                        <td className="px-4 py-3">
                          <p className="font-semibold text-ink">{item.participant_name}</p>
                          <p className="text-[11px] text-ink-muted">{item.account_email}</p>
                        </td>
                        <td className="px-4 py-3 text-ink-secondary">{item.group_name}</td>
                        <td className="px-4 py-3 text-ink-secondary tabular-nums">
                          {formatDatetimeLocalPl(item.session_starts_at)}
                        </td>
                        <td className="px-4 py-3">
                          <Badge tone={rosterStatusTone(item.status)}>
                            {rosterStatusLabel(item.status)}
                          </Badge>
                        </td>
                        <td className="px-4 py-3">
                          <select
                            aria-label={`Zmień status dla ${item.participant_name}`}
                            disabled={isBusy}
                            value={item.status}
                            onChange={(event) =>
                              void updateBookingStatus(
                                item.booking_id,
                                event.target.value as BookingStatus,
                              )
                            }
                            className="h-8 rounded-lg border border-line-strong bg-canvas px-2 text-xs font-medium text-ink focus:border-brand-500 focus-ring disabled:opacity-50 cursor-pointer"
                          >
                            {STATUS_ACTIONS.map(([val, label]) => (
                              <option key={val} value={val}>
                                {label}
                              </option>
                            ))}
                          </select>
                        </td>
                        <td className="px-4 py-3 text-right font-medium tabular-nums text-ink">
                          {formatPriceMinor(item.price_minor, item.currency)}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {/* Mobile Cards */}
            <div className="space-y-2.5 md:hidden">
              {filtered.map((item) => {
                const isBusy = busyBookingId === item.booking_id;
                return (
                  <div
                    key={item.booking_id}
                    className="rounded-xl border border-line bg-surface p-3.5 text-xs space-y-2.5"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <p className="font-semibold text-ink">{item.participant_name}</p>
                        <p className="text-[11px] text-ink-muted">{item.account_email}</p>
                      </div>
                      <Badge tone={rosterStatusTone(item.status)}>
                        {rosterStatusLabel(item.status)}
                      </Badge>
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line pt-2 text-ink-secondary">
                      <span>
                        {item.group_name} · {formatDatetimeLocalPl(item.session_starts_at)}
                      </span>
                      <span className="font-semibold text-ink">
                        {formatPriceMinor(item.price_minor, item.currency)}
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5 border-t border-line pt-2">
                      {STATUS_ACTIONS.map(([val, label]) => (
                        <button
                          key={val}
                          type="button"
                          disabled={isBusy || item.status === val}
                          onClick={() => void updateBookingStatus(item.booking_id, val)}
                          className={`rounded-lg px-2.5 py-1 text-[11px] font-medium transition-colors cursor-pointer disabled:opacity-45 ${
                            item.status === val
                              ? 'bg-brand-500 text-white'
                              : 'border border-line bg-canvas text-ink-secondary hover:text-ink'
                          }`}
                        >
                          {label}
                        </button>
                      ))}
                    </div>
                  </div>
                );
              })}
            </div>
          </>
        )}
      </Card>
    </div>
  );
}
