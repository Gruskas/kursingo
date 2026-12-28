'use client';

import { Suspense, useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';

import {
  AdminFeedbackBanner,
  type AdminNotice,
} from '@/components/admin/AdminFeedbackBanner';
import { TrafficChart } from '@/components/admin/TrafficChart';
import { Badge } from '@/components/design-system/Badge';
import { composeButtonClasses } from '@/components/design-system/Button';
import { Card } from '@/components/design-system/Card';
import {
  IconActivity,
  IconExternalLink,
  IconGlobe,
  IconShieldCheck,
  IconUsers,
} from '@/components/design-system/icons';
import { getAdminTraffic } from '@/lib/admin';
import { errorMessage } from '@/lib/api';
import { formatDatetimeLocalPl } from '@/lib/format';
import type {
  AdminTrafficRange,
  AdminTrafficResponse,
  TrafficBreakdownItem,
} from '@/lib/types';
import { useLocale } from '@/providers/LocaleProvider';

const RANGE_OPTIONS: AdminTrafficRange[] = ['1h', '24h', '7d', '30d'];
const AUTO_REFRESH_MS = 15_000;

function parseRangeParam(raw: string | null): AdminTrafficRange {
  if (raw === '1h' || raw === '24h' || raw === '7d' || raw === '30d') {
    return raw;
  }
  return '24h';
}

function formatDeltaBadge(
  current: number,
  previous: number,
  tr: (pl: string, en: string) => string,
): { label: string; className: string } {
  if (previous === 0 && current === 0) {
    return {
      label: tr('bez zmian', 'no change'),
      className: 'bg-surface-subtle text-ink-muted',
    };
  }
  if (previous === 0) {
    return {
      label: `+${current}`,
      className: 'bg-success-50 text-success-600',
    };
  }
  const pct = Math.round(((current - previous) / previous) * 100);
  if (pct === 0) {
    return {
      label: '0%',
      className: 'bg-surface-subtle text-ink-muted',
    };
  }
  return {
    label: pct > 0 ? `+${pct}%` : `${pct}%`,
    className:
      pct > 0
        ? 'bg-success-50 text-success-600'
        : 'bg-danger-50 text-danger-600',
  };
}

function botCategoryLabel(
  category: string,
  tr: (pl: string, en: string) => string,
): string {
  switch (category) {
    case 'search_engine':
      return tr('Wyszukiwarki', 'Search engines');
    case 'ai_crawler':
      return tr('AI crawlery', 'AI crawlers');
    case 'seo_monitor':
      return tr('SEO i monitoring', 'SEO & monitoring');
    case 'social_preview':
      return tr('Podglądy social', 'Social previews');
    case 'automation':
      return tr('Automatyzacja / Headless', 'Automation / Headless');
    case 'http_client':
      return tr('Skrypty / Klienty HTTP', 'Scripts / HTTP clients');
    default:
      return tr('Inne boty', 'Other bots');
  }
}

function deviceLabel(
  device: string,
  tr: (pl: string, en: string) => string,
): string {
  switch (device) {
    case 'desktop':
      return tr('Komputer (Desktop)', 'Desktop');
    case 'mobile':
      return tr('Telefon (Mobile)', 'Mobile');
    case 'tablet':
      return tr('Tablet', 'Tablet');
    case 'bot':
      return tr('Bot', 'Bot');
    default:
      return tr('Nieznane', 'Unknown');
  }
}

function formatClock(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}:${String(date.getSeconds()).padStart(2, '0')}`;
}

function BreakdownBarList({
  items,
  emptyLabel,
  formatLabel,
  barClassName = 'bg-brand-500',
}: {
  items: TrafficBreakdownItem[];
  emptyLabel: string;
  formatLabel?: (label: string) => string;
  barClassName?: string;
}) {
  if (items.length === 0) {
    return <p className="text-xs text-ink-muted">{emptyLabel}</p>;
  }
  const max = Math.max(...items.map((item) => item.count), 1);
  return (
    <ul className="space-y-2.5">
      {items.map((item) => {
        const widthPct = Math.max(4, Math.round((item.count / max) * 100));
        return (
          <li key={item.label} className="space-y-1">
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="truncate font-medium text-ink">
                {formatLabel ? formatLabel(item.label) : item.label}
              </span>
              <span className="shrink-0 tabular-nums text-ink-secondary">
                <strong className="text-ink">{item.count}</strong>{' '}
                <span className="text-[11px] text-ink-muted">
                  ({item.share_percent}%)
                </span>
              </span>
            </div>
            <div className="h-1.5 w-full overflow-hidden rounded-full bg-surface-subtle">
              <div
                className={`h-full rounded-full transition-all ${barClassName}`}
                style={{ width: `${widthPct}%` }}
              />
            </div>
          </li>
        );
      })}
    </ul>
  );
}

type RecentFilter = 'all' | 'humans' | 'user' | 'guest' | 'bot';

function AdminTrafficContent() {
  const { locale, tr } = useLocale();
  const router = useRouter();
  const searchParams = useSearchParams();

  const range = parseRangeParam(searchParams.get('range'));
  const [data, setData] = useState<AdminTrafficResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [notice, setNotice] = useState<AdminNotice | null>(null);
  const [autoRefresh, setAutoRefresh] = useState(true);
  const [techTab, setTechTab] = useState<'browsers' | 'os'>('browsers');
  const [recentFilter, setRecentFilter] = useState<RecentFilter>('all');

  const setRange = (nextRange: AdminTrafficRange) => {
    const next = new URLSearchParams(searchParams.toString());
    next.set('range', nextRange);
    router.push(`/admin/ruch?${next.toString()}`);
  };

  const load = useCallback(
    async (opts?: { signal?: AbortSignal; silent?: boolean }) => {
      if (opts?.silent) {
        setRefreshing(true);
      } else {
        setLoading(true);
      }
      try {
        const res = await getAdminTraffic(range, opts?.signal);
        if (!opts?.signal?.aborted) {
          setData(res);
          setNotice(null);
        }
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        setNotice({ isError: true, message: errorMessage(err) });
      } finally {
        if (!opts?.signal?.aborted) {
          setLoading(false);
          setRefreshing(false);
        }
      }
    },
    [range],
  );

  useEffect(() => {
    const controller = new AbortController();
    void load({ signal: controller.signal });
    return () => controller.abort();
  }, [load]);

  // Automatic 15s live refresh while the admin tab is visible.
  useEffect(() => {
    if (!autoRefresh) return;
    const id = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void load({ silent: true });
      }
    }, AUTO_REFRESH_MS);
    return () => window.clearInterval(id);
  }, [autoRefresh, load]);

  const filteredRecent = useMemo(() => {
    if (!data) return [];
    if (recentFilter === 'all') return data.recent_events;
    if (recentFilter === 'humans') {
      return data.recent_events.filter((ev) => ev.visitor_kind !== 'bot');
    }
    return data.recent_events.filter((ev) => ev.visitor_kind === recentFilter);
  }, [data, recentFilter]);

  const rangeLabel = (opt: AdminTrafficRange) => {
    switch (opt) {
      case '1h':
        return tr('1 godz.', '1h');
      case '24h':
        return tr('24 godz.', '24h');
      case '7d':
        return tr('7 dni', '7d');
      case '30d':
        return tr('30 dni', '30d');
    }
  };

  return (
    <div className="space-y-6">
      {/* Header & Controls */}
      <div className="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.08em] text-brand-600">
            {tr('Analityka i telemetria w czasie rzeczywistym', 'Real-time analytics & telemetry')}
          </p>
          <h1 className="mt-1 font-display text-2xl font-bold tracking-[-0.025em] text-ink sm:text-3xl">
            {tr('Monitorowanie ruchu', 'Traffic monitoring')}
          </h1>
          {data ? (
            <p className="mt-1 text-xs text-ink-muted tabular-nums">
              {tr('Ostatnia aktualizacja:', 'Last updated:')}{' '}
              {formatClock(data.generated_at)}
              {refreshing ? ` · ${tr('odświeżanie...', 'refreshing...')}` : ''}
            </p>
          ) : null}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-lg border border-line bg-surface p-0.5">
            {RANGE_OPTIONS.map((opt) => (
              <button
                key={opt}
                type="button"
                onClick={() => setRange(opt)}
                className={`rounded-md px-2.5 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                  range === opt
                    ? 'bg-brand-500 text-white'
                    : 'text-ink-secondary hover:text-ink'
                }`}
              >
                {rangeLabel(opt)}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => setAutoRefresh((prev) => !prev)}
            className={`inline-flex h-8 items-center gap-1.5 rounded-[var(--radius-control)] border px-2.5 text-xs font-semibold transition-colors cursor-pointer ${
              autoRefresh
                ? 'border-success-600/30 bg-success-50 text-success-600'
                : 'border-line-strong bg-surface text-ink-secondary hover:text-ink'
            }`}
          >
            <span
              className={`h-2 w-2 rounded-full ${
                autoRefresh ? 'bg-success-600 animate-pulse' : 'bg-ink-muted'
              }`}
            />
            {tr('Auto 15s', 'Auto 15s')}
          </button>

          <button
            type="button"
            onClick={() => void load({ silent: true })}
            className={composeButtonClasses('secondary', 'sm', false)}
          >
            {tr('Odśwież', 'Refresh')}
          </button>
        </div>
      </div>

      <AdminFeedbackBanner notice={notice} onDismiss={() => setNotice(null)} />

      {loading && !data ? (
        <div className="space-y-4">
          <div className="h-28 animate-pulse rounded-[var(--radius-card)] bg-surface" />
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            {[1, 2, 3, 4].map((k) => (
              <div
                key={k}
                className="h-28 animate-pulse rounded-[var(--radius-card)] bg-surface"
              />
            ))}
          </div>
          <div className="h-72 animate-pulse rounded-[var(--radius-card)] bg-surface" />
        </div>
      ) : data ? (
        <>
          {/* Live Presence Card */}
          <Card
            padding="md"
            className="border-brand-200/70 bg-gradient-to-br from-surface via-surface to-brand-50/40 dark:to-brand-100/20"
          >
            <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
              <div className="flex flex-wrap items-center gap-4">
                <div className="flex items-center gap-3">
                  <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-success-50 text-success-600">
                    <span className="relative flex h-3 w-3">
                      {data.live.active_humans_now > 0 ? (
                        <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-success-600 opacity-60" />
                      ) : null}
                      <span
                        className={`relative inline-flex h-3 w-3 rounded-full ${
                          data.live.active_humans_now > 0
                            ? 'bg-success-600'
                            : 'bg-line-strong'
                        }`}
                      />
                    </span>
                  </div>
                  <div>
                    <p className="text-xs font-medium text-ink-muted">
                      {tr(
                        `Aktualnie przegląda stronę (ostatnie ${data.active_window_minutes} min)`,
                        `Currently browsing (last ${data.active_window_minutes} min)`,
                      )}
                    </p>
                    <div className="mt-0.5 flex items-baseline gap-2">
                      <span className="font-display text-3xl font-bold tabular-nums text-ink">
                        {data.live.active_humans_now}
                      </span>
                      <span className="text-xs text-ink-secondary">
                        {tr('osób online', 'people online')}
                      </span>
                    </div>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 border-l border-line pl-4">
                  <Badge tone="brand">
                    {tr('Zalogowani', 'Logged-in')}:{' '}
                    <strong className="tabular-nums">{data.live.active_users_now}</strong>
                  </Badge>
                  <Badge tone="neutral">
                    {tr('Goście', 'Guests')}:{' '}
                    <strong className="tabular-nums">{data.live.active_guests_now}</strong>
                  </Badge>
                  <Badge tone={data.live.active_bots_now > 0 ? 'warning' : 'outline'}>
                    {tr('Aktywne boty', 'Active bots')}:{' '}
                    <strong className="tabular-nums">{data.live.active_bots_now}</strong>
                  </Badge>
                </div>
              </div>

              {/* Active pages right now */}
              <div className="min-w-0 lg:max-w-md lg:text-right">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-ink-muted">
                  {tr('Aktywne podstrony teraz', 'Active pages right now')}
                </p>
                {data.live.active_pages.length === 0 ? (
                  <p className="mt-1 text-xs text-ink-muted">
                    {tr(
                      'Brak aktywnych sesji poza panelem administratora.',
                      'No active sessions outside the admin console.',
                    )}
                  </p>
                ) : (
                  <div className="mt-1.5 flex flex-wrap gap-1.5 lg:justify-end">
                    {data.live.active_pages.map((page) => (
                      <Link
                        key={page.path}
                        href={page.path}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 rounded-full border border-line bg-surface px-2.5 py-1 text-[11px] font-medium text-ink transition-colors hover:border-brand-300 hover:text-brand-600"
                      >
                        <span className="max-w-[180px] truncate font-mono">
                          {page.path}
                        </span>
                        <span className="rounded-full bg-success-50 px-1.5 py-0.2 text-[10px] font-bold tabular-nums text-success-600">
                          {page.humans_count}
                        </span>
                      </Link>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </Card>

          {/* 4 Primary KPIs */}
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            {/* Unique human visitors */}
            {(() => {
              const delta = formatDeltaBadge(
                data.summary.unique_human_visitors,
                data.summary.prev_unique_human_visitors,
                tr,
              );
              return (
                <Card padding="md">
                  <div className="flex items-center justify-between text-xs font-medium text-ink-muted">
                    <span>{tr('Unikalni odwiedzający (ludzie)', 'Unique visitors (humans)')}</span>
                    <IconUsers className="h-4 w-4 text-brand-500" />
                  </div>
                  <div className="mt-2 flex flex-wrap items-baseline gap-2">
                    <p className="font-display text-2xl font-bold tabular-nums text-ink">
                      {data.summary.unique_human_visitors}
                    </p>
                    <span
                      className={`inline-flex rounded-full px-1.5 py-0.5 text-[11px] font-semibold tabular-nums ${delta.className}`}
                    >
                      {delta.label}
                    </span>
                  </div>
                  <p className="mt-1 text-[11px] text-ink-secondary tabular-nums">
                    {tr(
                      `Zalogowani: ${data.summary.unique_logged_in_users} · Goście: ${data.summary.unique_guests}`,
                      `Logged-in: ${data.summary.unique_logged_in_users} · Guests: ${data.summary.unique_guests}`,
                    )}
                  </p>
                </Card>
              );
            })()}

            {/* Human pageviews */}
            {(() => {
              const delta = formatDeltaBadge(
                data.summary.human_pageviews,
                data.summary.prev_human_pageviews,
                tr,
              );
              return (
                <Card padding="md">
                  <div className="flex items-center justify-between text-xs font-medium text-ink-muted">
                    <span>{tr('Odsłony stron (ludzie)', 'Pageviews (humans)')}</span>
                    <IconActivity className="h-4 w-4 text-success-600" />
                  </div>
                  <div className="mt-2 flex flex-wrap items-baseline gap-2">
                    <p className="font-display text-2xl font-bold tabular-nums text-ink">
                      {data.summary.human_pageviews}
                    </p>
                    <span
                      className={`inline-flex rounded-full px-1.5 py-0.5 text-[11px] font-semibold tabular-nums ${delta.className}`}
                    >
                      {delta.label}
                    </span>
                  </div>
                  <p className="mt-1 text-[11px] text-ink-secondary tabular-nums">
                    {tr(
                      `Śr. ${data.summary.avg_pages_per_human} odsłon / osobę · Zalogowani: ${data.summary.logged_in_pageviews}`,
                      `Avg ${data.summary.avg_pages_per_human} pages / visitor · Logged-in: ${data.summary.logged_in_pageviews}`,
                    )}
                  </p>
                </Card>
              );
            })()}

            {/* Bot hits */}
            {(() => {
              const delta = formatDeltaBadge(
                data.summary.bot_hits,
                data.summary.prev_bot_hits,
                tr,
              );
              return (
                <Card padding="md">
                  <div className="flex items-center justify-between text-xs font-medium text-ink-muted">
                    <span>{tr('Ruch botów i crawlerów', 'Bot & crawler hits')}</span>
                    <IconShieldCheck className="h-4 w-4 text-warning-600" />
                  </div>
                  <div className="mt-2 flex flex-wrap items-baseline gap-2">
                    <p className="font-display text-2xl font-bold tabular-nums text-ink">
                      {data.summary.bot_hits}
                    </p>
                    <span
                      className={`inline-flex rounded-full px-1.5 py-0.5 text-[11px] font-semibold tabular-nums ${delta.className}`}
                    >
                      {delta.label}
                    </span>
                  </div>
                  <p className="mt-1 text-[11px] text-ink-secondary tabular-nums">
                    {tr(
                      `Unikalne boty: ${data.summary.unique_bots} · Udział: ${data.summary.bot_share_percent}%`,
                      `Unique bots: ${data.summary.unique_bots} · Share: ${data.summary.bot_share_percent}%`,
                    )}
                  </p>
                </Card>
              );
            })()}

            {/* Human vs Bot composition */}
            {(() => {
              const total = data.summary.total_hits;
              const userPct =
                total > 0
                  ? Math.round((data.summary.logged_in_pageviews / total) * 100)
                  : 0;
              const guestPct =
                total > 0
                  ? Math.round((data.summary.guest_pageviews / total) * 100)
                  : 0;
              const botPct =
                total > 0 ? Math.max(0, 100 - userPct - guestPct) : 0;

              return (
                <Card padding="md">
                  <div className="flex items-center justify-between text-xs font-medium text-ink-muted">
                    <span>{tr('Struktura całego ruchu', 'Total traffic split')}</span>
                    <IconGlobe className="h-4 w-4 text-brand-500" />
                  </div>
                  <p className="mt-2 font-display text-2xl font-bold tabular-nums text-ink">
                    {total}
                  </p>
                  <div className="mt-2 flex h-2 w-full overflow-hidden rounded-full bg-surface-subtle">
                    {userPct > 0 ? (
                      <div
                        className="h-full bg-brand-600"
                        style={{ width: `${userPct}%` }}
                        title={tr(`Zalogowani: ${userPct}%`, `Logged-in: ${userPct}%`)}
                      />
                    ) : null}
                    {guestPct > 0 ? (
                      <div
                        className="h-full bg-brand-300 dark:bg-brand-400"
                        style={{ width: `${guestPct}%` }}
                        title={tr(`Goście: ${guestPct}%`, `Guests: ${guestPct}%`)}
                      />
                    ) : null}
                    {botPct > 0 ? (
                      <div
                        className="h-full bg-warning-600/80"
                        style={{ width: `${botPct}%` }}
                        title={tr(`Boty: ${botPct}%`, `Bots: ${botPct}%`)}
                      />
                    ) : null}
                  </div>
                  <p className="mt-1.5 text-[11px] text-ink-secondary tabular-nums">
                    {tr(
                      `Użytk. ${userPct}% · Goście ${guestPct}% · Boty ${botPct}%`,
                      `Users ${userPct}% · Guests ${guestPct}% · Bots ${botPct}%`,
                    )}
                  </p>
                </Card>
              );
            })()}
          </div>

          {/* Interactive Timeline Chart */}
          <Card padding="md">
            <TrafficChart timeline={data.timeline} range={range} />
          </Card>

          {/* Top Pages + Bot Analysis */}
          <div className="grid gap-5 xl:grid-cols-2">
            {/* Top Pages */}
            <Card padding="none" className="overflow-hidden">
              <div className="border-b border-line px-4 py-3">
                <h2 className="font-display text-sm font-bold text-ink">
                  {tr('Najpopularniejsze strony', 'Top pages')}
                </h2>
                <p className="text-[11px] text-ink-muted">
                  {tr(
                    'Odsłony i unikalni odwiedzający (ludzie) oraz wejścia botów dla każdej ścieżki.',
                    'Human pageviews, unique visitors, and bot hits per route.',
                  )}
                </p>
              </div>
              {data.top_pages.length === 0 ? (
                <p className="p-5 text-xs text-ink-muted">
                  {tr('Brak zarejestrowanych wizyt w wybranym okresie.', 'No recorded visits in this range.')}
                </p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="min-w-full text-left text-xs">
                    <thead className="bg-surface-subtle/80 text-[11px] uppercase tracking-wider text-ink-muted">
                      <tr>
                        <th className="px-4 py-2.5 font-semibold">{tr('Ścieżka', 'Path')}</th>
                        <th className="px-3 py-2.5 text-right font-semibold">{tr('Ludzie', 'Humans')}</th>
                        <th className="px-3 py-2.5 text-right font-semibold">{tr('Unikalni', 'Unique')}</th>
                        <th className="px-3 py-2.5 text-right font-semibold">{tr('Zalog.', 'Users')}</th>
                        <th className="px-4 py-2.5 text-right font-semibold">{tr('Boty', 'Bots')}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-line bg-surface">
                      {data.top_pages.map((page) => (
                        <tr key={page.path} className="hover:bg-surface-subtle/40">
                          <td className="max-w-[220px] px-4 py-2.5">
                            <Link
                              href={page.path}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex max-w-full items-center gap-1 font-mono text-ink hover:text-brand-600"
                            >
                              <span className="truncate">{page.path}</span>
                              <IconExternalLink className="h-3 w-3 shrink-0 opacity-50" />
                            </Link>
                          </td>
                          <td className="px-3 py-2.5 text-right font-semibold tabular-nums text-ink">
                            {page.human_pageviews}
                          </td>
                          <td className="px-3 py-2.5 text-right tabular-nums text-ink-secondary">
                            {page.unique_humans}
                          </td>
                          <td className="px-3 py-2.5 text-right tabular-nums text-brand-600">
                            {page.logged_in_pageviews}
                          </td>
                          <td className="px-4 py-2.5 text-right tabular-nums text-warning-600">
                            {page.bot_hits}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </Card>

            {/* Detected Bots */}
            <Card padding="none" className="overflow-hidden">
              <div className="border-b border-line px-4 py-3">
                <h2 className="font-display text-sm font-bold text-ink">
                  {tr('Wykryte boty i crawlery', 'Detected bots & crawlers')}
                </h2>
                <p className="text-[11px] text-ink-muted">
                  {tr(
                    'Klasyfikacja robotów wyszukiwarek, AI crawlerów, monitoringu i skryptów HTTP.',
                    'Classification of search crawlers, AI bots, uptime monitors, and HTTP scripts.',
                  )}
                </p>
                {data.bot_categories.length > 0 ? (
                  <div className="mt-2.5 flex flex-wrap gap-1.5">
                    {data.bot_categories.map((cat) => (
                      <Badge key={cat.label} tone="warning" className="text-[11px]">
                        {botCategoryLabel(cat.label, tr)}: {cat.count} ({cat.share_percent}%)
                      </Badge>
                    ))}
                  </div>
                ) : null}
              </div>
              {data.top_bots.length === 0 ? (
                <p className="p-5 text-xs text-ink-muted">
                  {tr('Nie wykryto ruchu botów w wybranym okresie.', 'No bot traffic detected in this range.')}
                </p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="min-w-full text-left text-xs">
                    <thead className="bg-surface-subtle/80 text-[11px] uppercase tracking-wider text-ink-muted">
                      <tr>
                        <th className="px-4 py-2.5 font-semibold">{tr('Bot / Crawler', 'Bot / Crawler')}</th>
                        <th className="px-3 py-2.5 font-semibold">{tr('Kategoria', 'Category')}</th>
                        <th className="px-3 py-2.5 text-right font-semibold">{tr('Żądania', 'Hits')}</th>
                        <th className="px-4 py-2.5 text-right font-semibold">{tr('Ostatnio', 'Last seen')}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-line bg-surface">
                      {data.top_bots.map((bot) => (
                        <tr
                          key={`${bot.bot_name}:${bot.bot_category}`}
                          className="hover:bg-surface-subtle/40"
                        >
                          <td className="px-4 py-2.5 font-semibold text-ink">
                            {bot.bot_name}
                            <span className="ml-1.5 text-[11px] font-normal text-ink-muted tabular-nums">
                              ({bot.unique_sources})
                            </span>
                          </td>
                          <td className="px-3 py-2.5">
                            <Badge tone="outline" className="text-[11px]">
                              {botCategoryLabel(bot.bot_category, tr)}
                            </Badge>
                          </td>
                          <td className="px-3 py-2.5 text-right font-semibold tabular-nums text-warning-600">
                            {bot.hits}
                          </td>
                          <td className="px-4 py-2.5 text-right text-[11px] tabular-nums text-ink-muted whitespace-nowrap">
                            {formatDatetimeLocalPl(bot.last_seen_at, locale)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </Card>
          </div>

          {/* 3-Column Audience Breakdown (Human traffic only) */}
          <div className="grid gap-4 lg:grid-cols-3">
            <Card padding="md">
              <h2 className="font-display text-sm font-bold text-ink">
                {tr('Źródła ruchu (ludzie)', 'Traffic sources (humans)')}
              </h2>
              <p className="mt-0.5 mb-3 text-[11px] text-ink-muted">
                {tr('Zewnętrzne domeny odsyłające i wejścia bezpośrednie', 'External referrers and direct visits')}
              </p>
              <BreakdownBarList
                items={data.top_referrers}
                emptyLabel={tr('Brak danych o źródłach w tym okresie.', 'No referrer data in this range.')}
                formatLabel={(label) =>
                  label === 'direct'
                    ? tr('Bezpośrednie / wewnętrzne', 'Direct / internal')
                    : label
                }
              />
            </Card>

            <Card padding="md">
              <h2 className="font-display text-sm font-bold text-ink">
                {tr('Urządzenia (ludzie)', 'Devices (humans)')}
              </h2>
              <p className="mt-0.5 mb-3 text-[11px] text-ink-muted">
                {tr('Podział na komputery, telefony i tablety', 'Desktop, mobile, and tablet split')}
              </p>
              <BreakdownBarList
                items={data.devices}
                emptyLabel={tr('Brak danych o urządzeniach.', 'No device data in this range.')}
                formatLabel={(label) => deviceLabel(label, tr)}
                barClassName="bg-success-600"
              />
            </Card>

            <Card padding="md">
              <div className="mb-3 flex items-start justify-between gap-2">
                <div>
                  <h2 className="font-display text-sm font-bold text-ink">
                    {techTab === 'browsers'
                      ? tr('Przeglądarki', 'Browsers')
                      : tr('Systemy operacyjne', 'Operating systems')}
                  </h2>
                  <p className="mt-0.5 text-[11px] text-ink-muted">
                    {tr('Tylko odwiedzający ludzie', 'Human visitors only')}
                  </p>
                </div>
                <div className="inline-flex rounded-md border border-line bg-canvas p-0.5 text-[11px]">
                  <button
                    type="button"
                    onClick={() => setTechTab('browsers')}
                    className={`rounded px-2 py-0.5 font-semibold cursor-pointer ${
                      techTab === 'browsers'
                        ? 'bg-brand-500 text-white'
                        : 'text-ink-secondary hover:text-ink'
                    }`}
                  >
                    {tr('Przegl.', 'Browsers')}
                  </button>
                  <button
                    type="button"
                    onClick={() => setTechTab('os')}
                    className={`rounded px-2 py-0.5 font-semibold cursor-pointer ${
                      techTab === 'os'
                        ? 'bg-brand-500 text-white'
                        : 'text-ink-secondary hover:text-ink'
                    }`}
                  >
                    {tr('Systemy', 'OS')}
                  </button>
                </div>
              </div>
              <BreakdownBarList
                items={techTab === 'browsers' ? data.browsers : data.operating_systems}
                emptyLabel={tr('Brak danych w tym okresie.', 'No data in this range.')}
                barClassName="bg-brand-400"
              />
            </Card>
          </div>

          {/* Recent Visits Live Feed */}
          <Card padding="none" className="overflow-hidden">
            <div className="flex flex-col gap-3 border-b border-line px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <h2 className="font-display text-sm font-bold text-ink">
                  {tr('Ostatnie wizyty (podgląd zdarzeń)', 'Recent visits (event stream)')}
                </h2>
                <p className="text-[11px] text-ink-muted">
                  {tr(
                    'Najnowsze wejścia na stronę z rozróżnieniem na zalogowanych użytkowników, gości i boty.',
                    'Latest page hits split by logged-in users, guests, and bots.',
                  )}
                </p>
              </div>
              <div className="flex flex-wrap gap-1">
                {(
                  [
                    ['all', tr('Wszystkie', 'All')],
                    ['humans', tr('Ludzie', 'Humans')],
                    ['user', tr('Zalogowani', 'Logged-in')],
                    ['guest', tr('Goście', 'Guests')],
                    ['bot', tr('Boty', 'Bots')],
                  ] as Array<[RecentFilter, string]>
                ).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setRecentFilter(key)}
                    className={`rounded-full px-2.5 py-1 text-[11px] font-semibold transition-colors cursor-pointer ${
                      recentFilter === key
                        ? 'bg-brand-500 text-white'
                        : 'bg-surface-subtle text-ink-secondary hover:text-ink'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            {filteredRecent.length === 0 ? (
              <p className="p-6 text-center text-xs text-ink-muted">
                {tr('Brak zdarzeń dla wybranego filtra.', 'No traffic events match this filter.')}
              </p>
            ) : (
              <div className="overflow-x-auto">
                <table className="min-w-full text-left text-xs">
                  <thead className="bg-surface-subtle/80 text-[11px] uppercase tracking-wider text-ink-muted">
                    <tr>
                      <th className="px-4 py-2.5 font-semibold">{tr('Czas', 'Time')}</th>
                      <th className="px-3 py-2.5 font-semibold">{tr('Odwiedzający', 'Visitor')}</th>
                      <th className="px-3 py-2.5 font-semibold">{tr('Strona', 'Page')}</th>
                      <th className="px-3 py-2.5 font-semibold">{tr('Klient / Sygnatura', 'Client / Signature')}</th>
                      <th className="px-4 py-2.5 font-semibold">{tr('Źródło', 'Referrer')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line bg-surface">
                    {filteredRecent.map((ev) => (
                      <tr key={ev.id} className="hover:bg-surface-subtle/40">
                        <td className="px-4 py-2.5 text-[11px] tabular-nums text-ink-secondary whitespace-nowrap">
                          {formatDatetimeLocalPl(ev.occurred_at, locale)}
                        </td>
                        <td className="px-3 py-2.5">
                          <div className="flex flex-wrap items-center gap-1.5">
                            {ev.visitor_kind === 'user' ? (
                              <Badge tone="brand" className="text-[11px]">
                                {tr('Użytkownik', 'User')}
                              </Badge>
                            ) : ev.visitor_kind === 'bot' ? (
                              <Badge tone="warning" className="text-[11px]">
                                {ev.bot_name ?? tr('Bot', 'Bot')}
                              </Badge>
                            ) : (
                              <Badge tone="neutral" className="text-[11px]">
                                {tr('Gość', 'Guest')}
                              </Badge>
                            )}
                            {ev.user_email ? (
                              <span className="max-w-[180px] truncate text-[11px] font-medium text-ink">
                                {ev.user_email}
                              </span>
                            ) : ev.bot_category ? (
                              <span className="text-[11px] text-ink-muted">
                                {botCategoryLabel(ev.bot_category, tr)}
                              </span>
                            ) : null}
                          </div>
                        </td>
                        <td className="max-w-[200px] px-3 py-2.5 font-mono text-ink">
                          <span className="block truncate">{ev.path}</span>
                        </td>
                        <td className="max-w-[260px] px-3 py-2.5 text-[11px] text-ink-secondary">
                          {ev.visitor_kind === 'bot' ? (
                            <span
                              className="block truncate font-mono text-ink-muted"
                              title={ev.user_agent_short ?? undefined}
                            >
                              {ev.user_agent_short ?? tr('Brak nagłówka User-Agent', 'Missing User-Agent')}
                            </span>
                          ) : (
                            <span>
                              {deviceLabel(ev.device_type, tr)} · {ev.browser_family} · {ev.os_family}
                            </span>
                          )}
                        </td>
                        <td className="px-4 py-2.5 text-[11px] text-ink-secondary whitespace-nowrap">
                          <span>
                            {ev.referrer_host ?? tr('Bezpośredni', 'Direct')}
                          </span>
                          <span className="ml-1.5 rounded bg-surface-subtle px-1 py-0.5 font-mono text-[10px] text-ink-muted">
                            {ev.source === 'server' ? 'SSR' : 'JS'}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>

          {/* Privacy & methodology note */}
          <p className="text-[11px] leading-relaxed text-ink-muted">
            {tr(
              'Prywatność i metodologia: surowe adresy IP nie są zapisywane w bazie (identyfikatory odwiedzających to skróty SHA-256 rotowane co miesiąc). Aktywność w panelu /admin/* nie wlicza się do statystyk ruchu. Dane historyczne są automatycznie czyszczone po 90 dniach.',
              'Privacy & methodology: raw IP addresses are never persisted (visitor IDs are monthly-rotating SHA-256 hashes). Activity inside /admin/* is excluded from site traffic counts. Historical events are automatically purged after 90 days.',
            )}
          </p>
        </>
      ) : null}
    </div>
  );
}

export default function AdminTrafficPage() {
  return (
    <Suspense
      fallback={
        <div className="h-64 animate-pulse rounded-[var(--radius-card)] bg-surface" />
      }
    >
      <AdminTrafficContent />
    </Suspense>
  );
}
