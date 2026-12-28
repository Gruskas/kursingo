'use client';

import { useMemo, useState } from 'react';

import type { AdminTrafficRange, TrafficTimelinePoint } from '@/lib/types';
import { useLocale } from '@/providers/LocaleProvider';

type ChartMode = 'all' | 'humans';

function pad2(v: number): string {
  return String(v).padStart(2, '0');
}

function formatAxisLabel(
  iso: string,
  range: AdminTrafficRange | string,
  locale: 'pl' | 'en',
): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  if (range === '1h' || range === '24h') {
    return `${pad2(date.getHours())}:${pad2(date.getMinutes())}`;
  }
  return new Intl.DateTimeFormat(locale === 'en' ? 'en-GB' : 'pl-PL', {
    day: 'numeric',
    month: 'short',
  }).format(date);
}

function formatTooltipLabel(
  iso: string,
  range: AdminTrafficRange | string,
  locale: 'pl' | 'en',
): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  if (range === '1h') {
    const end = new Date(date.getTime() + 5 * 60_000);
    return `${pad2(date.getHours())}:${pad2(date.getMinutes())}–${pad2(end.getHours())}:${pad2(end.getMinutes())}`;
  }
  if (range === '24h') {
    const dayStr = new Intl.DateTimeFormat(locale === 'en' ? 'en-GB' : 'pl-PL', {
      day: 'numeric',
      month: 'short',
    }).format(date);
    return `${dayStr}, ${pad2(date.getHours())}:00–${pad2(date.getHours())}:59`;
  }
  return new Intl.DateTimeFormat(locale === 'en' ? 'en-GB' : 'pl-PL', {
    weekday: 'short',
    day: 'numeric',
    month: 'long',
  }).format(date);
}

function niceCeil(value: number): number {
  if (value <= 4) return 4;
  if (value <= 10) return 10;
  const magnitude = 10 ** Math.floor(Math.log10(value));
  const normalized = value / magnitude;
  const step = normalized <= 2 ? 2 : normalized <= 5 ? 5 : 10;
  return Math.ceil(normalized / (step / 2)) * (step / 2) * magnitude;
}

export function TrafficChart({
  timeline,
  range,
}: {
  timeline: TrafficTimelinePoint[];
  range: AdminTrafficRange | string;
}) {
  const { locale, tr } = useLocale();
  const [mode, setMode] = useState<ChartMode>('all');
  const [activeIndex, setActiveIndex] = useState<number | null>(null);

  const chart = useMemo(() => {
    const width = 760;
    const height = 228;
    const padLeft = 38;
    const padRight = 14;
    const padTop = 14;
    const padBottom = 30;
    const plotW = width - padLeft - padRight;
    const plotH = height - padTop - padBottom;

    const maxRaw = timeline.reduce((acc, p) => {
      const val =
        mode === 'all'
          ? p.logged_in_pageviews + p.guest_pageviews + p.bot_hits
          : Math.max(p.human_pageviews, p.unique_humans);
      return Math.max(acc, val);
    }, 0);

    const maxVal = niceCeil(maxRaw);
    const count = Math.max(timeline.length, 1);
    const slotW = plotW / count;
    const barW = Math.max(4, Math.min(28, slotW * 0.62));

    const labelStep =
      count <= 8 ? 1 : count <= 14 ? 2 : count <= 25 ? 4 : 5;

    return {
      width,
      height,
      padLeft,
      padRight,
      padTop,
      padBottom,
      plotW,
      plotH,
      maxVal,
      slotW,
      barW,
      labelStep,
    };
  }, [timeline, mode]);

  const activePoint =
    activeIndex !== null && timeline[activeIndex] ? timeline[activeIndex] : null;

  const uniqueLinePoints = useMemo(() => {
    if (mode !== 'humans' || timeline.length === 0) return '';
    return timeline
      .map((p, idx) => {
        const cx = chart.padLeft + idx * chart.slotW + chart.slotW / 2;
        const y =
          chart.padTop +
          chart.plotH -
          (p.unique_humans / chart.maxVal) * chart.plotH;
        return `${cx.toFixed(1)},${y.toFixed(1)}`;
      })
      .join(' ');
  }, [timeline, mode, chart]);

  return (
    <div className="space-y-3">
      <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="font-display text-base font-bold text-ink">
            {tr('Ruch w czasie', 'Traffic over time')}
          </h2>
          <p className="text-xs text-ink-muted">
            {mode === 'all'
              ? tr(
                  'Porównanie odsłon zalogowanych użytkowników, gości oraz botów w kolejnych przedziałach.',
                  'Comparison of logged-in user views, guest views, and bot hits across time buckets.',
                )
              : tr(
                  'Odsłony stron (słupki) oraz unikalni odwiedzający ludzie (linia) bez ruchu botów.',
                  'Human pageviews (bars) and unique human visitors (line) excluding bot traffic.',
                )}
          </p>
        </div>

        <div className="inline-flex self-start rounded-lg border border-line bg-canvas p-0.5">
          <button
            type="button"
            onClick={() => setMode('all')}
            className={`rounded-md px-2.5 py-1 text-xs font-semibold transition-colors cursor-pointer ${
              mode === 'all'
                ? 'bg-brand-500 text-white'
                : 'text-ink-secondary hover:text-ink'
            }`}
          >
            {tr('Ludzie vs Boty', 'Humans vs Bots')}
          </button>
          <button
            type="button"
            onClick={() => setMode('humans')}
            className={`rounded-md px-2.5 py-1 text-xs font-semibold transition-colors cursor-pointer ${
              mode === 'humans'
                ? 'bg-brand-500 text-white'
                : 'text-ink-secondary hover:text-ink'
            }`}
          >
            {tr('Tylko ludzie', 'Humans only')}
          </button>
        </div>
      </div>

      {/* Legend + hovered bucket readout */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-line bg-surface-subtle/60 px-3 py-2 text-xs">
        <div className="flex flex-wrap items-center gap-3">
          {mode === 'all' ? (
            <>
              <span className="inline-flex items-center gap-1.5 text-ink-secondary">
                <span className="h-2.5 w-2.5 rounded-xs bg-brand-600" />
                {tr('Zalogowani', 'Logged-in')}
              </span>
              <span className="inline-flex items-center gap-1.5 text-ink-secondary">
                <span className="h-2.5 w-2.5 rounded-xs bg-brand-300 dark:bg-brand-400" />
                {tr('Goście', 'Guests')}
              </span>
              <span className="inline-flex items-center gap-1.5 text-ink-secondary">
                <span className="h-2.5 w-2.5 rounded-xs bg-warning-600/80" />
                {tr('Boty', 'Bots')}
              </span>
            </>
          ) : (
            <>
              <span className="inline-flex items-center gap-1.5 text-ink-secondary">
                <span className="h-2.5 w-2.5 rounded-xs bg-brand-200 dark:bg-brand-800 border border-brand-400/50" />
                {tr('Odsłony (ludzie)', 'Human pageviews')}
              </span>
              <span className="inline-flex items-center gap-1.5 text-ink-secondary">
                <span className="h-0.5 w-3.5 rounded-full bg-brand-500" />
                {tr('Unikalni odwiedzający', 'Unique visitors')}
              </span>
            </>
          )}
        </div>

        <div className="text-[11px] tabular-nums text-ink-secondary">
          {activePoint ? (
            <span className="flex flex-wrap items-center gap-2 font-medium text-ink">
              <span className="text-ink-muted">
                {formatTooltipLabel(activePoint.bucket_start, range, locale)}:
              </span>
              <span>
                {tr('Ludzie', 'Humans')}:{' '}
                <strong>{activePoint.human_pageviews}</strong> (
                {tr('unikalni', 'unique')}: {activePoint.unique_humans})
              </span>
              <span className="text-ink-muted">·</span>
              <span>
                {tr('Zalogowani', 'Users')}: {activePoint.logged_in_pageviews}
              </span>
              <span className="text-ink-muted">·</span>
              <span>
                {tr('Boty', 'Bots')}:{' '}
                <strong className="text-warning-600">{activePoint.bot_hits}</strong>
              </span>
            </span>
          ) : (
            <span>
              {tr(
                'Najedź na słupek, aby zobaczyć szczegóły przedziału',
                'Hover any bar to inspect exact bucket metrics',
              )}
            </span>
          )}
        </div>
      </div>

      {/* SVG Plot */}
      <div
        className="w-full overflow-x-auto"
        onMouseLeave={() => setActiveIndex(null)}
      >
        <svg
          viewBox={`0 0 ${chart.width} ${chart.height}`}
          role="img"
          aria-label={tr('Wykres ruchu na stronie w czasie', 'Site traffic over time chart')}
          className="h-56 w-full min-w-[520px] select-none"
        >
          {/* Horizontal gridlines & Y ticks */}
          {[0, 0.5, 1].map((ratio) => {
            const y = chart.padTop + chart.plotH * (1 - ratio);
            const val = Math.round(chart.maxVal * ratio);
            return (
              <g key={ratio}>
                <line
                  x1={chart.padLeft}
                  x2={chart.width - chart.padRight}
                  y1={y}
                  y2={y}
                  stroke="currentColor"
                  strokeDasharray={ratio === 0 ? undefined : '3 4'}
                  className="text-line"
                  strokeWidth={1}
                />
                <text
                  x={chart.padLeft - 8}
                  y={y + 3.5}
                  textAnchor="end"
                  className="fill-ink-muted text-[10px] tabular-nums"
                >
                  {val}
                </text>
              </g>
            );
          })}

          {/* Bars */}
          {timeline.map((point, idx) => {
            const slotX = chart.padLeft + idx * chart.slotW;
            const barX = slotX + (chart.slotW - chart.barW) / 2;
            const baselineY = chart.padTop + chart.plotH;
            const isHovered = activeIndex === idx;

            const showXLabel =
              idx === 0 ||
              idx === timeline.length - 1 ||
              idx % chart.labelStep === 0;

            if (mode === 'all') {
              const userH = (point.logged_in_pageviews / chart.maxVal) * chart.plotH;
              const guestH = (point.guest_pageviews / chart.maxVal) * chart.plotH;
              const botH = (point.bot_hits / chart.maxVal) * chart.plotH;

              const userY = baselineY - userH;
              const guestY = userY - guestH;
              const botY = guestY - botH;

              return (
                <g
                  key={point.bucket_start}
                  onMouseEnter={() => setActiveIndex(idx)}
                  className="cursor-pointer"
                >
                  {/* Full-slot invisible hit target + hover highlight */}
                  <rect
                    x={slotX}
                    y={chart.padTop}
                    width={chart.slotW}
                    height={chart.plotH}
                    rx={4}
                    className={
                      isHovered
                        ? 'fill-brand-500/8'
                        : 'fill-transparent'
                    }
                  />
                  {userH > 0 ? (
                    <rect
                      x={barX}
                      y={userY}
                      width={chart.barW}
                      height={Math.max(1.5, userH)}
                      rx={guestH === 0 && botH === 0 ? 3 : 0}
                      className="fill-brand-600 transition-opacity"
                      opacity={isHovered || activeIndex === null ? 1 : 0.72}
                    />
                  ) : null}
                  {guestH > 0 ? (
                    <rect
                      x={barX}
                      y={guestY}
                      width={chart.barW}
                      height={Math.max(1.5, guestH)}
                      rx={botH === 0 ? 3 : 0}
                      className="fill-brand-300 dark:fill-brand-400 transition-opacity"
                      opacity={isHovered || activeIndex === null ? 1 : 0.72}
                    />
                  ) : null}
                  {botH > 0 ? (
                    <rect
                      x={barX}
                      y={botY}
                      width={chart.barW}
                      height={Math.max(1.5, botH)}
                      rx={3}
                      className="fill-warning-600 transition-opacity"
                      opacity={isHovered || activeIndex === null ? 0.85 : 0.6}
                    />
                  ) : null}

                  {showXLabel ? (
                    <text
                      x={slotX + chart.slotW / 2}
                      y={chart.height - 8}
                      textAnchor="middle"
                      className="fill-ink-muted text-[10px] tabular-nums"
                    >
                      {formatAxisLabel(point.bucket_start, range, locale)}
                    </text>
                  ) : null}
                </g>
              );
            }

            // Humans-only mode: bars for pageviews + line overlay for unique humans
            const pvH = (point.human_pageviews / chart.maxVal) * chart.plotH;
            const pvY = baselineY - pvH;

            return (
              <g
                key={point.bucket_start}
                onMouseEnter={() => setActiveIndex(idx)}
                className="cursor-pointer"
              >
                <rect
                  x={slotX}
                  y={chart.padTop}
                  width={chart.slotW}
                  height={chart.plotH}
                  rx={4}
                  className={isHovered ? 'fill-brand-500/8' : 'fill-transparent'}
                />
                {pvH > 0 ? (
                  <rect
                    x={barX}
                    y={pvY}
                    width={chart.barW}
                    height={Math.max(1.5, pvH)}
                    rx={3}
                    className="fill-brand-200 dark:fill-brand-800/80 transition-opacity"
                    opacity={isHovered || activeIndex === null ? 1 : 0.72}
                  />
                ) : null}
                {showXLabel ? (
                  <text
                    x={slotX + chart.slotW / 2}
                    y={chart.height - 8}
                    textAnchor="middle"
                    className="fill-ink-muted text-[10px] tabular-nums"
                  >
                    {formatAxisLabel(point.bucket_start, range, locale)}
                  </text>
                ) : null}
              </g>
            );
          })}

          {/* Unique humans polyline overlay in humans-only mode */}
          {mode === 'humans' && uniqueLinePoints ? (
            <g className="pointer-events-none">
              <polyline
                points={uniqueLinePoints}
                fill="none"
                stroke="currentColor"
                strokeWidth={2.2}
                strokeLinecap="round"
                strokeLinejoin="round"
                className="text-brand-500"
              />
              {timeline.map((point, idx) => {
                const cx = chart.padLeft + idx * chart.slotW + chart.slotW / 2;
                const cy =
                  chart.padTop +
                  chart.plotH -
                  (point.unique_humans / chart.maxVal) * chart.plotH;
                const isHovered = activeIndex === idx;
                return (
                  <circle
                    key={point.bucket_start}
                    cx={cx}
                    cy={cy}
                    r={isHovered ? 4 : 2.2}
                    className="fill-brand-500 stroke-surface"
                    strokeWidth={1.5}
                  />
                );
              })}
            </g>
          ) : null}
        </svg>
      </div>
    </div>
  );
}
