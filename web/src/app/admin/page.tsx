'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';

import {
  AdminFeedbackBanner,
  type AdminNotice,
} from '@/components/admin/AdminFeedbackBanner';
import { Badge } from '@/components/design-system/Badge';
import { composeButtonClasses } from '@/components/design-system/Button';
import { Card } from '@/components/design-system/Card';
import { getAdminOverview } from '@/lib/admin';
import { errorMessage } from '@/lib/api';
import { formatDatetimeLocalPl, formatPriceMinor } from '@/lib/format';
import type { AdminOverviewResponse } from '@/lib/types';
import { useLocale } from '@/providers/LocaleProvider';

export default function AdminDashboardPage() {
  const { locale, tr } = useLocale();
  const [range, setRange] = useState<'7d' | '30d'>('7d');
  const [data, setData] = useState<AdminOverviewResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState<AdminNotice | null>(null);

  const load = useCallback(
    async (signal?: AbortSignal) => {
      setLoading(true);
      try {
        const res = await getAdminOverview(range, signal);
        if (!signal?.aborted) {
          setData(res);
          setNotice(null);
        }
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        setNotice({ isError: true, message: errorMessage(err) });
      } finally {
        if (!signal?.aborted) setLoading(false);
      }
    },
    [range],
  );

  useEffect(() => {
    const controller = new AbortController();
    void load(controller.signal);
    return () => controller.abort();
  }, [load]);

  const attentionItems = data
    ? [
        {
          href: '/admin/zgloszenia?status=open',
          label: tr('Otwarte zgłoszenia moderacji', 'Open moderation reports'),
          count: data.open_reports_count,
          hint: tr('Najstarsze zgłoszenia wymagają decyzji w pierwszej kolejności', 'Oldest reports first (SLA)'),
        },
        {
          href: '/admin/organizatorzy?verification_status=pending',
          label: tr('Organizatorzy oczekujący na weryfikację', 'Organizers awaiting verification'),
          count: data.pending_organizers_count,
          hint:
            data.stale_pending_organizers_count > 0
              ? tr(
                  `W tym ${data.stale_pending_organizers_count} czeka ponad 48 h`,
                  `Including ${data.stale_pending_organizers_count} waiting > 48 h`,
                )
              : tr('Brak przeterminowanych zgłoszeń > 48 h', 'No overdue requests > 48 h'),
        },
        {
          href: '/admin/platnosci?status=failed',
          label: tr('Problematyczne zamówienia (failed / >24h pending)', 'Problematic orders (failed / >24h pending)'),
          count: data.failed_or_stale_orders_count,
          hint: tr('Podgląd wyłącznie do odczytu', 'Read-only inspection'),
        },
        {
          href: '/admin/zajecia?status=draft',
          label: tr('Szkice ofert bez przyszłych terminów', 'Draft activities without upcoming sessions'),
          count: data.draft_without_sessions_count,
          hint: tr('Ostrzeżenie jakościowe (nie blokuje organizatora)', 'Quality warning (non-blocking)'),
        },
      ]
    : [];

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.08em] text-brand-600">
            {tr('Konsola operacyjna', 'Operations console')}
          </p>
          <h1 className="mt-1 font-display text-2xl font-bold tracking-[-0.025em] text-ink sm:text-3xl">
            {tr('Pulpit administratora', 'Admin dashboard')}
          </h1>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-lg border border-line bg-surface p-0.5">
            {(['7d', '30d'] as const).map((opt) => (
              <button
                key={opt}
                type="button"
                onClick={() => setRange(opt)}
                className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                  range === opt
                    ? 'bg-brand-500 text-white'
                    : 'text-ink-secondary hover:text-ink'
                }`}
              >
                {opt === '7d' ? tr('7 dni', '7 days') : tr('30 dni', '30 days')}
              </button>
            ))}
          </div>
          <button
            type="button"
            onClick={() => void load()}
            className={composeButtonClasses('secondary', 'sm', false)}
          >
            {tr('Odśwież', 'Refresh')}
          </button>
        </div>
      </div>

      <AdminFeedbackBanner notice={notice} onDismiss={() => setNotice(null)} />

      {loading && !data ? (
        <div className="grid gap-4 sm:grid-cols-2">
          {[1, 2, 3, 4].map((k) => (
            <div key={k} className="h-28 animate-pulse rounded-[var(--radius-card)] bg-surface" />
          ))}
        </div>
      ) : data ? (
        <>
          {/* Attention queue */}
          <section className="space-y-3">
            <h2 className="font-display text-base font-bold text-ink">
              {tr('Wymaga uwagi', 'Needs attention')}
            </h2>
            <div className="grid gap-3 sm:grid-cols-2">
              {attentionItems.map((item) => (
                <Link key={item.href} href={item.href} className="block group">
                  <Card
                    padding="md"
                    className="h-full transition-colors group-hover:border-brand-300"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-ink group-hover:text-brand-600">
                          {item.label}
                        </p>
                        <p className="mt-1 text-[11px] text-ink-muted">{item.hint}</p>
                      </div>
                      <Badge tone={item.count > 0 ? 'warning' : 'success'}>
                        <span className="tabular-nums font-bold">{item.count}</span>
                      </Badge>
                    </div>
                  </Card>
                </Link>
              ))}
            </div>
          </section>

          {/* Live & range site traffic summary */}
          <section className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-display text-base font-bold text-ink">
                {tr('Ruch na stronie', 'Site traffic')}
              </h2>
              <Link
                href="/admin/ruch"
                className="text-xs font-semibold text-brand-600 hover:underline"
              >
                {tr('Otwórz pełny monitoring ruchu →', 'Open full traffic monitor →')}
              </Link>
            </div>
            <Link href="/admin/ruch" className="block group">
              <Card
                padding="md"
                className="transition-colors group-hover:border-brand-300"
              >
                <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
                  <div>
                    <div className="flex items-center gap-1.5 text-xs font-medium text-ink-muted">
                      <span
                        className={`h-2 w-2 rounded-full ${
                          data.active_humans_now > 0
                            ? 'bg-success-600 animate-pulse'
                            : 'bg-line-strong'
                        }`}
                      />
                      <span>{tr('Teraz przegląda (5 min)', 'Browsing now (5 min)')}</span>
                    </div>
                    <p className="mt-1.5 font-display text-2xl font-bold tabular-nums text-ink group-hover:text-brand-600 transition-colors">
                      {data.active_humans_now}
                    </p>
                    <p className="mt-0.5 text-[11px] text-ink-secondary">
                      {tr(
                        `Aktywne boty: ${data.active_bots_now}`,
                        `Active bots: ${data.active_bots_now}`,
                      )}
                    </p>
                  </div>

                  <div>
                    <p className="text-xs font-medium text-ink-muted">
                      {tr(`Unikalni ludzie (${data.range_days} dni)`, `Unique humans (${data.range_days}d)`)}
                    </p>
                    <p className="mt-1.5 font-display text-2xl font-bold tabular-nums text-ink">
                      {data.unique_human_visitors_in_range}
                    </p>
                    <p className="mt-0.5 text-[11px] text-ink-secondary">
                      {tr('Zalogowani + goście', 'Logged-in + guests')}
                    </p>
                  </div>

                  <div>
                    <p className="text-xs font-medium text-ink-muted">
                      {tr(`Odsłony stron (${data.range_days} dni)`, `Pageviews (${data.range_days}d)`)}
                    </p>
                    <p className="mt-1.5 font-display text-2xl font-bold tabular-nums text-ink">
                      {data.human_pageviews_in_range}
                    </p>
                    <p className="mt-0.5 text-[11px] text-ink-secondary">
                      {tr('Ruch wyłącznie od ludzi', 'Human traffic only')}
                    </p>
                  </div>

                  <div>
                    <p className="text-xs font-medium text-ink-muted">
                      {tr(`Ruch botów (${data.range_days} dni)`, `Bot traffic (${data.range_days}d)`)}
                    </p>
                    <p className="mt-1.5 font-display text-2xl font-bold tabular-nums text-ink">
                      {data.bot_hits_in_range}
                    </p>
                    <p className="mt-0.5 text-[11px] text-ink-secondary">
                      {(() => {
                        const total = data.human_pageviews_in_range + data.bot_hits_in_range;
                        const pct = total > 0 ? Math.round((data.bot_hits_in_range / total) * 100) : 0;
                        return tr(`Udział botów: ${pct}% ruchu`, `Bot share: ${pct}% of hits`);
                      })()}
                    </p>
                  </div>
                </div>
              </Card>
            </Link>
          </section>

          {/* KPI summary */}
          <section className="space-y-3">
            <h2 className="font-display text-base font-bold text-ink">
              {tr(`Wskaźniki (${data.range_days} dni)`, `KPIs (${data.range_days} days)`)}
            </h2>
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
              {[
                {
                  label: tr('Użytkownicy', 'Users'),
                  value: data.users_count,
                  sub: tr(
                    `+${data.new_users_in_range} w okresie · aktywnych: ${data.active_users_count}`,
                    `+${data.new_users_in_range} in period · active: ${data.active_users_count}`,
                  ),
                },
                {
                  label: tr('Organizatorzy', 'Organizers'),
                  value: data.organizers_count,
                  sub: tr(
                    `Zweryfikowanych: ${data.verified_organizers_count} · oczekuje: ${data.pending_organizers_count}`,
                    `Verified: ${data.verified_organizers_count} · pending: ${data.pending_organizers_count}`,
                  ),
                },
                {
                  label: tr('Zajęcia publiczne', 'Published activities'),
                  value: data.published_activities_count,
                  sub: tr(
                    `Szkice: ${data.draft_activities_count} · opinie: ${data.reviews_count}`,
                    `Drafts: ${data.draft_activities_count} · reviews: ${data.reviews_count}`,
                  ),
                },
                {
                  label: tr('Rezerwacje / Zamówienia', 'Bookings / Orders'),
                  value: `${data.bookings_count} / ${data.orders_count}`,
                  sub: tr(
                    `+${data.new_bookings_in_range} zapisów · opłacone: ${formatPriceMinor(data.gross_revenue_minor_in_range, 'PLN', locale)}`,
                    `+${data.new_bookings_in_range} bookings · paid: ${formatPriceMinor(data.gross_revenue_minor_in_range, 'PLN', locale)}`,
                  ),
                },
              ].map((kpi) => (
                <Card key={kpi.label} padding="md">
                  <p className="text-xs font-medium text-ink-muted">{kpi.label}</p>
                  <p className="mt-2 font-display text-2xl font-bold tabular-nums text-ink">
                    {kpi.value}
                  </p>
                  <p className="mt-1 text-[11px] text-ink-secondary">{kpi.sub}</p>
                </Card>
              ))}
            </div>
          </section>

          {/* Recent audit decisions */}
          <section className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-display text-base font-bold text-ink">
                {tr('Ostatnie decyzje (dziennik audytu)', 'Recent decisions (audit log)')}
              </h2>
              <Link
                href="/admin/dziennik"
                className="text-xs font-semibold text-brand-600 hover:underline"
              >
                {tr('Zobacz cały dziennik →', 'View full audit log →')}
              </Link>
            </div>
            <Card padding="none" className="overflow-hidden">
              {data.recent_audit.length === 0 ? (
                <p className="p-5 text-sm text-ink-secondary">
                  {tr(
                    'Brak zapisanych działań administracyjnych.',
                    'No recorded administrative actions yet.',
                  )}
                </p>
              ) : (
                <ul className="divide-y divide-line">
                  {data.recent_audit.map((entry) => (
                    <li
                      key={entry.id}
                      className="flex flex-col gap-1 px-4 py-3 text-xs sm:flex-row sm:items-center sm:justify-between"
                    >
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <Badge tone="outline">{entry.action}</Badge>
                          <span className="font-semibold text-ink">{entry.actor_email}</span>
                          <span className="text-ink-muted">· {entry.target_type}</span>
                        </div>
                        {entry.reason ? (
                          <p className="mt-1 truncate text-ink-secondary">{entry.reason}</p>
                        ) : null}
                      </div>
                      <span className="shrink-0 text-[11px] text-ink-muted tabular-nums">
                        {formatDatetimeLocalPl(entry.created_at, locale)}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          </section>
        </>
      ) : null}
    </div>
  );
}
