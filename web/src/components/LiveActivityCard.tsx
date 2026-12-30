'use client';

import { memo } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';

import { Badge } from '@/components/design-system/Badge';
import { Card } from '@/components/design-system/Card';
import {
  IconCalendar,
  IconHeart,
  IconMapPin,
  IconSparkles,
  IconStar,
} from '@/components/design-system/icons';
import {
  deliveryModeLabelPl,
  formatAgeRangeOr,
  formatPriceMinor,
  formatScheduleLabel,
  priceUnitSuffixPl,
  scheduleTypeLabelPl,
} from '@/lib/format';
import { translateCategoryName, type Locale } from '@/lib/i18n';
import type { ActivitySummary } from '@/lib/types';
import { useIsFavorite } from '@/lib/useFavorites';
import { useAuth } from '@/providers/AuthProvider';
import { useLocale } from '@/providers/LocaleProvider';

function formatDistanceKm(km: number, locale: Locale): string {
  if (km < 1) return '< 1 km';
  if (km < 10) {
    const rounded = km.toFixed(1);
    return `${locale === 'pl' ? rounded.replace('.', ',') : rounded} km`;
  }
  return `${Math.round(km)} km`;
}

function locationLabel(activity: ActivitySummary, locale: Locale): string {
  const base = activity.city ?? deliveryModeLabelPl(activity.delivery_mode, locale);
  if (typeof activity.distance_km === 'number' && Number.isFinite(activity.distance_km)) {
    return `${base} · ${formatDistanceKm(activity.distance_km, locale)}`;
  }
  return base;
}

export const LiveActivityCard = memo(function LiveActivityCard({
  activity,
}: {
  activity: ActivitySummary;
}) {
  const router = useRouter();
  const { isLoggedIn } = useAuth();
  const { locale, tr } = useLocale();
  const { isFavorite: fav, toggleFavorite } = useIsFavorite(activity.id);

  const location = locationLabel(activity, locale);
  const schedule =
    formatScheduleLabel(activity.next_schedule_label, locale) ??
    tr('Elastyczny grafik', 'Flexible schedule');
  const price = formatPriceMinor(activity.price_minor, activity.currency, locale);
  const priceSuffix = priceUnitSuffixPl(activity.price_unit, locale);
  const age = formatAgeRangeOr(activity.min_age_years, activity.max_age_years, locale);
  const reviewsCount = activity.reviews_count ?? 0;
  const averageRating = activity.average_rating ?? null;
  const categoryName = translateCategoryName(
    activity.category_slug,
    activity.category_name,
    locale,
  );

  const onFavoriteClick = (event: React.MouseEvent<HTMLButtonElement>) => {
    event.preventDefault();
    event.stopPropagation();
    if (!isLoggedIn) {
      router.push('/logowanie');
      return;
    }
    void toggleFavorite();
  };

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
              decoding="async"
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
              {categoryName}
            </Badge>
            {activity.is_featured ? (
              <Badge tone="brand" className="bg-brand-500 text-white border-brand-500">
                <IconStar className="h-3 w-3" />
                {tr('Wyróżnione', 'Featured')}
              </Badge>
            ) : null}
          </div>

          <button
            type="button"
            onClick={onFavoriteClick}
            aria-label={
              fav
                ? tr('Usuń z ulubionych', 'Remove from favorites')
                : tr('Dodaj do ulubionych', 'Add to favorites')
            }
            aria-pressed={fav}
            title={
              fav
                ? tr('Usuń z ulubionych', 'Remove from favorites')
                : tr('Dodaj do ulubionych', 'Add to favorites')
            }
            className={`absolute right-3 top-3 inline-flex h-8 w-8 items-center justify-center rounded-full border backdrop-blur-sm transition-all cursor-pointer focus-ring ${
              fav
                ? 'border-danger-600/30 bg-surface text-danger-600 shadow-xs'
                : 'border-white/60 bg-surface/85 text-ink-secondary hover:text-danger-600 dark:border-white/15'
            }`}
          >
            <IconHeart
              className={`h-4 w-4 transition-transform ${fav ? 'fill-danger-600 scale-105' : ''}`}
            />
          </button>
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
              {deliveryModeLabelPl(activity.delivery_mode, locale)} ·{' '}
              {scheduleTypeLabelPl(activity.schedule_type, locale)}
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
            {reviewsCount > 0 && averageRating !== null ? (
              <span className="inline-flex items-center gap-1 font-semibold text-ink">
                <IconStar className="h-3.5 w-3.5 text-amber-500" />
                {averageRating.toFixed(1)}
                <span className="font-normal text-ink-muted">({reviewsCount})</span>
              </span>
            ) : null}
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
});
