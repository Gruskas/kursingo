import Link from 'next/link';

import { Badge } from '@/components/design-system/Badge';
import { Card } from '@/components/design-system/Card';
import {
  IconCalendar,
  IconMapPin,
  IconSparkles,
  IconStar,
} from '@/components/design-system/icons';
import {
  deliveryModeLabelPl,
  formatAgeRangeOr,
  formatPriceMinor,
  priceUnitSuffixPl,
} from '@/lib/format';
import type { ActivitySummary } from '@/lib/types';

function locationLabel(activity: ActivitySummary): string {
  if (activity.city && activity.district) return `${activity.city} · ${activity.district}`;
  if (activity.city) return activity.city;
  return deliveryModeLabelPl(activity.delivery_mode);
}

export function LiveActivityCard({ activity }: { activity: ActivitySummary }) {
  const location = locationLabel(activity);
  const schedule = activity.next_schedule_label ?? 'Elastyczny grafik';
  const price = formatPriceMinor(activity.price_minor, activity.currency);
  const priceSuffix = priceUnitSuffixPl(activity.price_unit);
  const age = formatAgeRangeOr(activity.min_age_years, activity.max_age_years);

  return (
    <Link
      href={`/zajecia/${activity.slug}`}
      className="group block h-full focus-ring rounded-[var(--radius-card)]"
    >
      <Card padding="none" interactive className="flex h-full flex-col overflow-hidden">
        <div className="relative aspect-[3/2] w-full overflow-hidden bg-gradient-to-br from-brand-100 via-surface-subtle to-brand-50">
          {activity.cover_image_url ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={activity.cover_image_url}
              alt={activity.title}
              loading="lazy"
              className="h-full w-full object-cover transition-transform duration-500 ease-out group-hover:scale-[1.03]"
            />
          ) : (
            <div className="flex h-full w-full items-center justify-center">
              <span className="flex h-14 w-14 items-center justify-center rounded-full bg-surface/80 text-brand-600 shadow-xs">
                <IconSparkles className="h-6 w-6" />
              </span>
            </div>
          )}
          <div className="absolute left-3 top-3 flex items-center gap-1.5">
            <Badge
              tone="neutral"
              className="bg-surface/92 backdrop-blur-sm border-white/60 dark:border-white/15 text-ink"
            >
              {activity.category_name}
            </Badge>
          </div>
          {activity.is_featured ? (
            <div className="absolute right-3 top-3">
              <Badge tone="brand" className="bg-brand-500 text-white border-brand-500">
                <IconStar className="h-3 w-3" />
                Wyróżnione
              </Badge>
            </div>
          ) : null}
        </div>

        <div className="flex flex-1 flex-col p-5">
          <div className="flex items-center justify-between gap-2 text-xs">
            <span className="inline-flex min-w-0 items-center gap-1 font-medium text-brand-600">
              <span className="truncate">{activity.organizer_name}</span>
              {activity.organizer_verified ? (
                <span className="shrink-0 rounded-full bg-brand-100 px-1.5 py-0.5 text-[10px] font-semibold text-brand-700">
                  ✓
                </span>
              ) : null}
            </span>
            <span className="shrink-0 text-ink-muted">
              {deliveryModeLabelPl(activity.delivery_mode)}
            </span>
          </div>

          <h3 className="mt-2 font-display text-[1.0625rem] font-semibold leading-snug text-ink transition-colors group-hover:text-brand-600">
            {activity.title}
          </h3>
          <p className="mt-1 line-clamp-2 text-xs leading-relaxed text-ink-secondary">
            {activity.summary}
          </p>

          <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs text-ink-secondary">
            <span className="inline-flex items-center gap-1.5">
              <IconMapPin className="h-3.5 w-3.5 text-ink-muted" />
              <span className="truncate">{location}</span>
            </span>
            <span className="inline-flex items-center gap-1.5">
              <IconCalendar className="h-3.5 w-3.5 text-ink-muted" />
              <span className="truncate">{schedule}</span>
            </span>
          </div>

          <div className="mt-auto pt-5">
            <div className="flex items-end justify-between gap-3 border-t border-line pt-4">
              <span className="text-[11px] font-medium text-ink-muted">{age}</span>
              <div className="text-right">
                <p className="font-display text-lg font-bold leading-none tracking-tight text-ink tabular-nums">
                  {price}
                </p>
                <p className="mt-1 text-[11px] text-ink-muted">{priceSuffix}</p>
              </div>
            </div>
          </div>
        </div>
      </Card>
    </Link>
  );
}
