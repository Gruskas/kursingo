'use client';

import { useEffect, useMemo, useState } from 'react';

import { Badge } from '@/components/design-system/Badge';
import { composeButtonClasses } from '@/components/design-system/Button';
import { Card } from '@/components/design-system/Card';
import {
  IconCalendar,
  IconPlus,
  IconTrendingUp,
  IconUsers,
  IconWallet,
  IconX,
} from '@/components/design-system/icons';
import {
  formatDatetimeLocalPl,
  formatPriceMinor,
  formatTimeLocalPl,
} from '@/lib/format';
import type {
  OrganizerDashboardEvent,
  OrganizerDashboardResponse,
  OrganizerDashboardSession,
} from '@/lib/types';
import { useLocale } from '@/providers/LocaleProvider';

function Sparkline({ values }: { values: number[] }) {
  const safeValues = values.length > 0 ? values : [0, 0];
  const max = Math.max(...safeValues, 0);
  const step = safeValues.length > 1 ? 100 / (safeValues.length - 1) : 100;

  const points = safeValues.map((val, idx) => {
    const x = idx * step;
    const y = max === 0 ? 29 : 29 - (val / max) * 24;
    return `${x.toFixed(2)},${y.toFixed(2)}`;
  });

  const linePoints = points.join(' ');
  const areaPoints = `0,31 ${linePoints} 100,31`;

  return (
    <svg
      viewBox="0 0 100 32"
      preserveAspectRatio="none"
      aria-hidden="true"
      className="mt-2 h-8 w-full text-brand-500"
    >
      <polygon points={areaPoints} fill="currentColor" fillOpacity="0.12" />
      <polyline
        points={linePoints}
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinejoin="round"
        strokeLinecap="round"
        vectorEffect="non-scaling-stroke"
      />
    </svg>
  );
}

function relativeTime(iso: string, locale: 'pl' | 'en'): string {
  const time = new Date(iso).getTime();
  if (Number.isNaN(time)) return '';
  const diffSeconds = Math.round((time - Date.now()) / 1000);
  const rtf = new Intl.RelativeTimeFormat(locale === 'en' ? 'en' : 'pl', {
    numeric: 'auto',
  });
  const absSeconds = Math.abs(diffSeconds);
  if (absSeconds < 60) {
    return rtf.format(Math.round(diffSeconds / 60), 'minute');
  }
  const diffMinutes = Math.round(diffSeconds / 60);
  if (Math.abs(diffMinutes) < 60) {
    return rtf.format(diffMinutes, 'minute');
  }
  const diffHours = Math.round(diffMinutes / 60);
  if (Math.abs(diffHours) < 24) {
    return rtf.format(diffHours, 'hour');
  }
  const diffDays = Math.round(diffHours / 24);
  return rtf.format(diffDays, 'day');
}

function formatDayHeading(
  dateKey: string,
  todayKey: string,
  tomorrowKey: string,
  locale: 'pl' | 'en',
  tr: (pl: string, en: string) => string,
): string {
  if (dateKey === todayKey) return tr('Dziś', 'Today');
  if (dateKey === tomorrowKey) return tr('Jutro', 'Tomorrow');
  const [y, m, d] = dateKey.split('-').map(Number);
  const date = new Date(y, (m ?? 1) - 1, d ?? 1);
  return new Intl.DateTimeFormat(locale === 'en' ? 'en-GB' : 'pl-PL', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
  }).format(date);
}

export function StudioKpiGrid({
  dashboard,
  loading,
  upcomingSessionsCount,
}: {
  dashboard: OrganizerDashboardResponse | null;
  loading: boolean;
  upcomingSessionsCount: number;
}) {
  const { locale, tr } = useLocale();

  if (loading || !dashboard) {
    return (
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {Array.from({ length: 4 }, (_, idx) => (
          <div
            key={idx}
            className="h-32 animate-pulse rounded-[var(--radius-card)] border border-line bg-surface"
          />
        ))}
      </div>
    );
  }

  const { kpis, daily_bookings, upcoming_sessions } = dashboard;
  const trendDiff = kpis.bookings_7d - kpis.bookings_prev_7d;
  const fillPct =
    kpis.upcoming_capacity > 0
      ? Math.min(100, Math.round((kpis.upcoming_booked / kpis.upcoming_capacity) * 100))
      : null;

  return (
    <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
      <div className="rounded-[var(--radius-card)] border border-line bg-surface p-4 shadow-xs">
        <div className="flex items-center justify-between text-xs font-medium text-ink-muted">
          <span>{tr('Przychód', 'Revenue')}</span>
          <IconWallet className="h-4 w-4 text-brand-500" />
        </div>
        <p className="mt-2 font-display text-2xl font-bold tabular-nums text-ink">
          {formatPriceMinor(kpis.revenue_minor, kpis.currency, locale)}
        </p>
        <p className="mt-0.5 text-xs text-ink-secondary">
          {tr(
            `Ostatnie 30 dni: ${formatPriceMinor(kpis.revenue_30d_minor, kpis.currency, locale)}`,
            `Last 30 days: ${formatPriceMinor(kpis.revenue_30d_minor, kpis.currency, locale)}`,
          )}
        </p>
      </div>

      <div className="rounded-[var(--radius-card)] border border-line bg-surface p-4 shadow-xs">
        <div className="flex items-center justify-between text-xs font-medium text-ink-muted">
          <span>{tr('Zapisy (7 dni)', 'Bookings (7 days)')}</span>
          <IconTrendingUp className="h-4 w-4 text-success-600" />
        </div>
        <div className="mt-2 flex flex-wrap items-baseline gap-2">
          <p className="font-display text-2xl font-bold tabular-nums text-ink">
            {kpis.bookings_7d}
          </p>
          <span
            className={`inline-flex items-center rounded-full px-1.5 py-0.5 text-[11px] font-semibold tabular-nums ${
              trendDiff > 0
                ? 'bg-success-50 text-success-600'
                : trendDiff < 0
                  ? 'bg-danger-50 text-danger-600'
                  : 'bg-surface-subtle text-ink-muted'
            }`}
          >
            {trendDiff > 0
              ? `+${trendDiff}`
              : trendDiff < 0
                ? `${trendDiff}`
                : tr('bez zmian', 'no change')}
          </span>
          <span className="text-[11px] text-ink-muted">
            {tr('vs poprzedni tydzień', 'vs last week')}
          </span>
        </div>
        <Sparkline values={daily_bookings.map((d) => d.count)} />
      </div>

      <div className="rounded-[var(--radius-card)] border border-line bg-surface p-4 shadow-xs">
        <div className="flex items-center justify-between text-xs font-medium text-ink-muted">
          <span>{tr('Zapełnienie miejsc', 'Seat fill rate')}</span>
          <IconUsers className="h-4 w-4 text-brand-500" />
        </div>
        <p className="mt-2 font-display text-2xl font-bold tabular-nums text-ink">
          {fillPct === null ? '—' : `${fillPct}%`}
        </p>
        <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-surface-subtle">
          <div
            className="h-full rounded-full bg-brand-500 transition-all"
            style={{ width: `${fillPct ?? 0}%` }}
          />
        </div>
        <p className="mt-1.5 text-xs text-ink-secondary">
          {tr(
            `${kpis.upcoming_booked} z ${kpis.upcoming_capacity} miejsc w nadchodzących terminach`,
            `${kpis.upcoming_booked} of ${kpis.upcoming_capacity} seats in upcoming sessions`,
          )}
        </p>
      </div>

      <div className="rounded-[var(--radius-card)] border border-line bg-surface p-4 shadow-xs">
        <div className="flex items-center justify-between text-xs font-medium text-ink-muted">
          <span>{tr('Nadchodzące terminy', 'Upcoming sessions')}</span>
          <IconCalendar className="h-4 w-4 text-brand-500" />
        </div>
        <p className="mt-2 font-display text-2xl font-bold tabular-nums text-ink">
          {upcomingSessionsCount}
        </p>
        <p className="mt-0.5 text-xs text-ink-secondary">
          {tr(
            `W tym tygodniu: ${upcoming_sessions.length}`,
            `This week: ${upcoming_sessions.length}`,
          )}
        </p>
      </div>
    </div>
  );
}

export function UpcomingSessionsCard({
  sessions,
  loading,
  error,
  onOpenRoster,
  onOpenActivities,
}: {
  sessions: OrganizerDashboardSession[];
  loading: boolean;
  error: string | null;
  onOpenRoster: (activityId: string) => void;
  onOpenActivities: () => void;
}) {
  const { locale, tr } = useLocale();

  const maxVisible = 8;
  const visible = sessions.slice(0, maxVisible);
  const extraCount = Math.max(0, sessions.length - maxVisible);

  const grouped = useMemo(() => {
    const groups = new Map<string, OrganizerDashboardSession[]>();
    for (const session of visible) {
      const key = new Date(session.starts_at).toLocaleDateString('sv-SE');
      const existing = groups.get(key);
      if (existing) {
        existing.push(session);
      } else {
        groups.set(key, [session]);
      }
    }
    return Array.from(groups.entries());
  }, [visible]);

  const [nowMs, setNowMs] = useState(() => Date.now());
  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 60_000);
    return () => window.clearInterval(id);
  }, []);
  const todayKey = new Date(nowMs).toLocaleDateString('sv-SE');
  const tomorrowKey = new Date(nowMs + 86_400_000).toLocaleDateString('sv-SE');

  return (
    <Card padding="md" className="space-y-4">
      <div>
        <h2 className="font-display text-base font-bold text-ink">
          {tr('Dziś i ten tydzień', 'Today & this week')}
        </h2>
        <p className="mt-0.5 text-xs text-ink-secondary">
          {tr('Najbliższe 7 dni', 'Next 7 days')}
        </p>
      </div>

      {loading ? (
        <div className="space-y-3">
          {[1, 2, 3].map((k) => (
            <div
              key={k}
              className="h-12 animate-pulse rounded-xl bg-surface-subtle"
            />
          ))}
        </div>
      ) : error ? (
        <p className="text-xs text-ink-muted">{error}</p>
      ) : sessions.length === 0 ? (
        <div className="rounded-xl border border-dashed border-line-strong bg-canvas/60 px-6 py-8 text-center">
          <p className="text-sm font-medium text-ink">
            {tr(
              'Brak terminów w ciągu najbliższych 7 dni',
              'No sessions in the next 7 days',
            )}
          </p>
          <button
            type="button"
            onClick={onOpenActivities}
            className={composeButtonClasses('soft', 'sm', false, 'mt-4')}
          >
            <IconPlus className="h-4 w-4" />
            {tr('Dodaj termin', 'Add session')}
          </button>
        </div>
      ) : (
        <div className="space-y-4">
          {grouped.map(([dateKey, items]) => (
            <div key={dateKey} className="space-y-2">
              <p className="text-[11px] font-semibold uppercase tracking-[0.06em] text-ink-muted first-letter:uppercase">
                {formatDayHeading(dateKey, todayKey, tomorrowKey, locale, tr)}
              </p>
              <div className="divide-y divide-line rounded-xl border border-line bg-canvas/40">
                {items.map((session) => {
                  const startsMs = new Date(session.starts_at).getTime();
                  const endsMs = new Date(session.ends_at).getTime();
                  const isLive = nowMs >= startsMs && nowMs <= endsMs;
                  const pct =
                    session.capacity > 0
                      ? Math.min(100, Math.round((session.booked_count / session.capacity) * 100))
                      : 0;

                  return (
                    <div
                      key={session.session_id}
                      className="flex flex-col gap-2.5 px-3.5 py-3 sm:flex-row sm:items-center sm:justify-between"
                    >
                      <div className="flex min-w-0 items-center gap-3">
                        <span className="w-[5.5rem] shrink-0 text-xs font-semibold tabular-nums text-ink">
                          {formatTimeLocalPl(session.starts_at)}–{formatTimeLocalPl(session.ends_at)}
                        </span>
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <p className="truncate text-sm font-semibold text-ink">
                              {session.activity_title}
                            </p>
                            {isLive ? (
                              <Badge tone="success">
                                {tr('Trwa teraz', 'Live now')}
                              </Badge>
                            ) : null}
                          </div>
                          <p className="truncate text-xs text-ink-secondary">
                            {session.group_name}
                          </p>
                        </div>
                      </div>

                      <div className="flex shrink-0 items-center gap-3">
                        <div className="w-20">
                          <div className="flex justify-end text-[11px] font-medium tabular-nums text-ink-secondary">
                            {session.booked_count}/{session.capacity}
                          </div>
                          <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-surface-subtle">
                            <div
                              className="h-full rounded-full bg-brand-500"
                              style={{ width: `${pct}%` }}
                            />
                          </div>
                        </div>

                        <button
                          type="button"
                          onClick={() => onOpenRoster(session.activity_id)}
                          className={composeButtonClasses(
                            'ghost',
                            'sm',
                            false,
                            'h-8 px-2.5 text-xs whitespace-nowrap',
                          )}
                        >
                          {tr('Lista obecności', 'Attendance')}
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          ))}

          {extraCount > 0 ? (
            <p className="text-xs font-medium text-ink-muted">
              {tr(`+ ${extraCount} więcej`, `+ ${extraCount} more`)}
            </p>
          ) : null}
        </div>
      )}
    </Card>
  );
}

export function RecentActivityCard({
  events,
  loading,
  error,
}: {
  events: OrganizerDashboardEvent[];
  loading: boolean;
  error: string | null;
}) {
  const { locale, tr } = useLocale();
  const visible = events.slice(0, 8);

  return (
    <Card padding="md" className="space-y-4">
      <div>
        <h2 className="font-display text-base font-bold text-ink">
          {tr('Ostatnia aktywność', 'Recent activity')}
        </h2>
        <p className="mt-0.5 text-xs text-ink-secondary">
          {tr('Ostatnie 30 dni', 'Last 30 days')}
        </p>
      </div>

      {loading ? (
        <div className="space-y-3">
          {[1, 2, 3].map((k) => (
            <div
              key={k}
              className="h-11 animate-pulse rounded-xl bg-surface-subtle"
            />
          ))}
        </div>
      ) : error ? (
        <p className="text-xs text-ink-muted">{error}</p>
      ) : visible.length === 0 ? (
        <p className="py-6 text-center text-xs text-ink-muted">
          {tr(
            'Brak nowych zapisów w ostatnich 30 dniach',
            'No new bookings in the last 30 days',
          )}
        </p>
      ) : (
        <ul className="space-y-3">
          {visible.map((ev) => {
            const isBooked = ev.kind === 'booked';
            return (
              <li
                key={`${ev.kind}-${ev.booking_id}-${ev.occurred_at}`}
                className="flex items-start gap-3"
              >
                <span
                  className={`mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full ${
                    isBooked
                      ? 'bg-success-50 text-success-600'
                      : 'bg-danger-50 text-danger-600'
                  }`}
                >
                  {isBooked ? (
                    <IconPlus className="h-3.5 w-3.5" />
                  ) : (
                    <IconX className="h-3.5 w-3.5" />
                  )}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="text-xs leading-snug text-ink-secondary">
                    <strong className="font-semibold text-ink">
                      {ev.participant_name}
                    </strong>{' '}
                    {isBooked
                      ? tr('zapisał(a) się na', 'booked')
                      : tr('anulował(a) zapis na', 'cancelled their booking for')}{' '}
                    <span className="font-medium text-ink">{ev.activity_title}</span>
                  </p>
                  <p className="mt-0.5 text-[11px] text-ink-muted">
                    {relativeTime(ev.occurred_at, locale)} ·{' '}
                    {formatDatetimeLocalPl(ev.session_starts_at, locale)}
                  </p>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
}
