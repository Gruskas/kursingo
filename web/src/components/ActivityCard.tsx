'use client';

import { useState } from 'react';
import Link from 'next/link';

import { Badge } from '@/components/design-system/Badge';
import { Card } from '@/components/design-system/Card';
import {
  IconCalendar,
  IconHeart,
  IconMapPin,
  IconStar,
} from '@/components/design-system/icons';
import { encodeQuery } from '@/lib/api';
import { formattedPrice, type ActivityCardData } from '@/lib/demo';

export function ActivityCard({ activity }: { activity: ActivityCardData }) {
  const [saved, setSaved] = useState(false);
  const href = `/szukaj?${encodeQuery([['q', activity.title]])}`;

  return (
    <Card padding="none" interactive className="relative flex flex-col overflow-hidden group">
      <Link
        href={href}
        aria-label={`Szukaj zajęć: ${activity.title}`}
        className="absolute inset-0 z-20 rounded-[var(--radius-card)] focus-ring"
      />

      <div className="relative aspect-[3/2] w-full overflow-hidden bg-surface-subtle">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={activity.imageSrc}
          alt={activity.imageAlt}
          loading="lazy"
          className="h-full w-full object-cover transition-transform duration-500 ease-out group-hover:scale-[1.03]"
        />

        <div className="absolute left-3 top-3 flex items-center gap-1.5">
          <Badge
            tone="neutral"
            className="bg-surface/92 backdrop-blur-sm border-white/60 dark:border-white/15 text-ink"
          >
            {activity.categoryLabel}
          </Badge>
        </div>

        <button
          type="button"
          aria-label={saved ? 'Usuń z zapisanych' : 'Zapisz zajęcia'}
          aria-pressed={saved}
          onClick={() => setSaved((value) => !value)}
          className={
            saved
              ? 'absolute right-3 top-3 z-30 inline-flex h-8 w-8 items-center justify-center rounded-full bg-brand-500 text-white shadow-sm transition-all cursor-pointer focus-ring'
              : 'absolute right-3 top-3 z-30 inline-flex h-8 w-8 items-center justify-center rounded-full bg-surface/90 text-ink-secondary shadow-sm backdrop-blur-sm transition-all hover:bg-surface hover:text-brand-600 cursor-pointer focus-ring'
          }
        >
          <IconHeart className="h-4 w-4" />
        </button>
      </div>

      <div className="flex flex-1 flex-col p-5">
        <div className="flex items-center justify-between gap-2 text-xs">
          <span className="font-medium text-brand-600 truncate">{activity.organizer}</span>
          <span className="inline-flex shrink-0 items-center gap-1 font-semibold text-ink tabular-nums">
            <IconStar className="h-3.5 w-3.5 text-warning-600" />
            {activity.rating}
            <span className="font-normal text-ink-muted">({activity.reviewCount})</span>
          </span>
        </div>

        <h3 className="mt-2 font-display text-[1.0625rem] font-semibold leading-snug text-ink group-hover:text-brand-600 transition-colors">
          {activity.title}
        </h3>

        <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs text-ink-secondary">
          <span className="inline-flex items-center gap-1.5">
            <IconMapPin className="h-3.5 w-3.5 text-ink-muted" />
            {activity.city} · {activity.districtOrMode}
          </span>
          <span className="inline-flex items-center gap-1.5">
            <IconCalendar className="h-3.5 w-3.5 text-ink-muted" />
            {activity.schedule}
          </span>
        </div>

        <div className="mt-auto pt-5">
          <div className="flex items-end justify-between gap-3 border-t border-line pt-4">
            <div className="flex flex-col gap-1">
              <span className="text-[11px] font-medium text-ink-muted">
                {activity.ageRange}
              </span>
              {activity.availability === 'available' ? (
                <Badge tone="success">Wolne miejsca</Badge>
              ) : (
                <Badge tone="warning">Ostatnie miejsca</Badge>
              )}
            </div>

            <div className="text-right">
              <p className="font-display text-lg font-bold tracking-tight text-ink tabular-nums leading-none">
                {formattedPrice(activity.priceGrosze)}
              </p>
              <p className="mt-1 text-[11px] text-ink-muted">{activity.priceUnit}</p>
            </div>
          </div>
        </div>
      </div>
    </Card>
  );
}
