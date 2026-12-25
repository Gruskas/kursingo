'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';

import { LiveActivityCard } from '@/components/LiveActivityCard';
import { Badge } from '@/components/design-system/Badge';
import { LinkButton, composeButtonClasses } from '@/components/design-system/Button';
import { Card } from '@/components/design-system/Card';
import {
  IconCalendar,
  IconHeart,
  IconTrash,
  IconUsers,
} from '@/components/design-system/icons';
import { deleteVoid, errorMessage, getJson } from '@/lib/api';
import { formatDatetimeLocalPl, formatTimeLocalPl } from '@/lib/format';
import type {
  ActivitySummary,
  FavoriteListResponse,
  WaitlistEntryDto,
  WaitlistListResponse,
} from '@/lib/types';
import { useLocale } from '@/providers/LocaleProvider';

export function AccountFavoritesTab({
  onNotify,
}: {
  onNotify: (notice: { isError: boolean; message: string }) => void;
}) {
  const { locale, tr } = useLocale();
  const [favorites, setFavorites] = useState<ActivitySummary[]>([]);
  const [waitlist, setWaitlist] = useState<WaitlistEntryDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [removingId, setRemovingId] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    Promise.all([
      getJson<FavoriteListResponse>(`/api/v1/favorites?locale=${locale}`),
      getJson<WaitlistListResponse>('/api/v1/waitlist'),
    ])
      .then(([favRes, wlRes]) => {
        if (!active) return;
        setFavorites(favRes.items);
        setWaitlist(wlRes.items);
      })
      .catch((err) => {
        if (active) onNotify({ isError: true, message: errorMessage(err) });
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [onNotify, locale]);

  const leaveWaitlist = async (entryId: string) => {
    if (removingId) return;
    setRemovingId(entryId);
    try {
      await deleteVoid(`/api/v1/waitlist/${entryId}`);
      setWaitlist((prev) => prev.filter((item) => item.id !== entryId));
      onNotify({
        isError: false,
        message: tr(
          'Usunięto wpis z listy rezerwowej.',
          'Removed from the waitlist.',
        ),
      });
    } catch (err) {
      onNotify({ isError: true, message: errorMessage(err) });
    } finally {
      setRemovingId(null);
    }
  };

  return (
    <div className="space-y-8">
      <div className="space-y-4">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-[-0.025em] text-ink">
            {tr('Ulubione i lista rezerwowa', 'Favorites & waitlist')}
          </h1>
          <p className="mt-1 text-sm text-ink-secondary">
            {tr(
              'Zapisane zajęcia oraz terminy, na których czekasz na zwolnienie miejsca.',
              'Saved activities and sessions where you are waiting for an open spot.',
            )}
          </p>
        </div>

        <section className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-base font-semibold text-ink">
              {tr('Ulubione zajęcia', 'Favorite activities')} ({favorites.length})
            </h2>
          </div>

          {loading ? (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="h-64 animate-pulse rounded-[var(--radius-card)] bg-surface" />
              <div className="h-64 animate-pulse rounded-[var(--radius-card)] bg-surface" />
            </div>
          ) : favorites.length === 0 ? (
            <Card padding="lg" className="text-center">
              <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-2xl bg-brand-100 text-brand-600">
                <IconHeart className="h-5 w-5" />
              </div>
              <p className="mt-3 text-sm font-medium text-ink">
                {tr(
                  'Nie masz jeszcze ulubionych zajęć',
                  'You have no favorite activities yet',
                )}
              </p>
              <p className="mt-1 text-xs text-ink-secondary">
                {tr(
                  'Kliknij ikonę serca na dowolnej ofercie, aby zapisać ją na później.',
                  'Click the heart icon on any listing to save it for later.',
                )}
              </p>
              <div className="mt-4 flex justify-center">
                <LinkButton href="/szukaj" variant="primary" size="sm">
                  {tr('Przeglądaj zajęcia', 'Browse activities')}
                </LinkButton>
              </div>
            </Card>
          ) : (
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              {favorites.map((activity) => (
                <LiveActivityCard key={activity.id} activity={activity} />
              ))}
            </div>
          )}
        </section>

        <section className="space-y-3 pt-4 border-t border-line">
          <h2 className="font-display text-base font-semibold text-ink">
            {tr('Lista rezerwowa', 'Waitlist')} ({waitlist.length})
          </h2>

          {loading ? (
            <div className="h-24 animate-pulse rounded-[var(--radius-card)] bg-surface" />
          ) : waitlist.length === 0 ? (
            <Card padding="md" className="text-center">
              <p className="text-sm text-ink-secondary">
                {tr(
                  'Nie czekasz obecnie na żadnym wyprzedanym terminie.',
                  'You are not currently on any waitlists.',
                )}
              </p>
            </Card>
          ) : (
            <div className="space-y-3">
              {waitlist.map((entry) => (
                <Card key={entry.id} padding="md">
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        {entry.notified_at && entry.seats_left > 0 ? (
                          <Badge tone="success">
                            {tr(
                              `Twoja kolej — miejsce jest wolne (${entry.seats_left})!`,
                              entry.seats_left === 1
                                ? 'Your turn — a spot is open (1)!'
                                : `Your turn — spots are open (${entry.seats_left})!`,
                            )}
                          </Badge>
                        ) : entry.seats_left > 0 ? (
                          <Badge tone="success">
                            {tr(
                              `Zwolniło się miejsce (${entry.seats_left})!`,
                              entry.seats_left === 1
                                ? 'A spot opened up (1)!'
                                : `Spots opened up (${entry.seats_left})!`,
                            )}
                          </Badge>
                        ) : (
                          <Badge tone="brand">
                            {entry.queue_position && entry.queue_position > 0
                              ? tr(
                                  `Oczekiwanie · #${entry.queue_position} w kolejce`,
                                  `Waiting · #${entry.queue_position} in queue`,
                                )
                              : tr('Oczekiwanie na miejsce', 'Waiting for a spot')}
                          </Badge>
                        )}
                        <span className="text-xs text-ink-muted">
                          {entry.organizer_name}
                        </span>
                      </div>
                      <Link
                        href={`/zajecia/${entry.activity_slug}`}
                        className="mt-1 block truncate font-display text-base font-semibold text-ink hover:text-brand-600"
                      >
                        {entry.activity_title}
                      </Link>
                      <div className="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-ink-secondary">
                        <span className="inline-flex items-center gap-1.5">
                          <IconCalendar className="h-3.5 w-3.5 text-ink-muted" />
                          {formatDatetimeLocalPl(entry.session_starts_at, locale)} –{' '}
                          {formatTimeLocalPl(entry.session_ends_at)}
                        </span>
                        <span className="inline-flex items-center gap-1.5">
                          <IconUsers className="h-3.5 w-3.5 text-ink-muted" />
                          {entry.participant_name} ({entry.group_name})
                        </span>
                      </div>
                    </div>

                    <div className="flex shrink-0 items-center gap-2">
                      {entry.seats_left > 0 ? (
                        <Link
                          href={`/zajecia/${entry.activity_slug}`}
                          className={composeButtonClasses('primary', 'sm', false)}
                        >
                          {tr('Zarezerwuj teraz', 'Book now')}
                        </Link>
                      ) : null}
                      <button
                        type="button"
                        disabled={removingId === entry.id}
                        onClick={() => void leaveWaitlist(entry.id)}
                        className="inline-flex h-9 items-center gap-1 rounded-[var(--radius-control)] border border-line-strong px-3 text-xs font-medium text-danger-600 transition-colors hover:bg-danger-50 cursor-pointer"
                      >
                        <IconTrash className="h-3.5 w-3.5" />
                        {tr('Wypisz', 'Leave')}
                      </button>
                    </div>
                  </div>
                </Card>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
