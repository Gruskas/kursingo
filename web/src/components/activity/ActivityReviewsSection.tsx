'use client';

import { useEffect, useState, type FormEvent } from 'react';
import Link from 'next/link';

import { composeButtonClasses } from '@/components/design-system/Button';
import { Card } from '@/components/design-system/Card';
import { IconStar, IconTrash } from '@/components/design-system/icons';
import { deleteJson, errorMessage, getJson, postJson } from '@/lib/api';
import { formatDateLocalPl, initialOf } from '@/lib/format';
import type { ActivityReviewsResponse, UpsertReviewRequest } from '@/lib/types';
import { useAuth } from '@/providers/AuthProvider';
import { useLocale } from '@/providers/LocaleProvider';

export function ActivityReviewsSection({
  slug,
  onReviewsChanged,
}: {
  slug: string;
  onReviewsChanged?: () => void;
}) {
  const { user, isLoggedIn } = useAuth();
  const { locale, tr } = useLocale();
  const [data, setData] = useState<ActivityReviewsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [rating, setRating] = useState(5);
  const [comment, setComment] = useState('');
  const [saving, setSaving] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ isError: boolean; message: string } | null>(
    null,
  );

  useEffect(() => {
    let active = true;
    setLoading(true);
    getJson<ActivityReviewsResponse>(`/api/v1/activities/${slug}/reviews`)
      .then((res) => {
        if (!active) return;
        setData(res);
        const own = res.items.find((item) => item.is_own);
        if (own) {
          setRating(own.rating);
          setComment(own.comment ?? '');
        }
      })
      .catch(() => {
        if (active) setData(null);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [slug, user?.id]);

  const ownReview = data?.items.find((item) => item.is_own) ?? null;

  const onSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (saving) return;
    setSaving(true);
    setNotice(null);
    try {
      const updated = await postJson<UpsertReviewRequest, ActivityReviewsResponse>(
        `/api/v1/activities/${slug}/reviews`,
        {
          rating,
          comment: comment.trim() || null,
        },
      );
      setData(updated);
      setNotice({
        isError: false,
        message: ownReview
          ? tr('Twoja opinia została zaktualizowana.', 'Your review has been updated.')
          : tr('Dziękujemy za wystawienie opinii!', 'Thank you for leaving a review!'),
      });
      onReviewsChanged?.();
    } catch (err) {
      setNotice({ isError: true, message: errorMessage(err) });
    } finally {
      setSaving(false);
    }
  };

  const onDelete = async (reviewId: string) => {
    if (deletingId) return;
    setDeletingId(reviewId);
    setNotice(null);
    try {
      const updated = await deleteJson<ActivityReviewsResponse>(
        `/api/v1/activities/${slug}/reviews/${reviewId}`,
      );
      setData(updated);
      setRating(5);
      setComment('');
      setNotice({
        isError: false,
        message: tr('Opinia została usunięta.', 'Review has been deleted.'),
      });
      onReviewsChanged?.();
    } catch (err) {
      setNotice({ isError: true, message: errorMessage(err) });
    } finally {
      setDeletingId(null);
    }
  };

  return (
    <section id="opinie" className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="font-display text-lg font-semibold text-ink">
            {tr('Opinie uczestników', 'Participant reviews')}
          </h2>
          {data && data.reviews_count > 0 && data.average_rating !== null ? (
            <p className="mt-1 inline-flex items-center gap-1.5 text-sm text-ink-secondary">
              <IconStar className="h-4 w-4 text-amber-500" />
              <strong className="font-semibold text-ink">
                {data.average_rating.toFixed(1)}
              </strong>
              <span>
                / 5 (
                {locale === 'en'
                  ? data.reviews_count === 1
                    ? '1 review'
                    : `${data.reviews_count} reviews`
                  : `${data.reviews_count} opinii`}
                )
              </span>
            </p>
          ) : (
            <p className="mt-1 text-xs text-ink-secondary">
              {tr('Brak ocen dla tych zajęć.', 'No ratings for this activity yet.')}
            </p>
          )}
        </div>
      </div>

      {data?.can_review ? (
        <Card padding="md">
          <form onSubmit={onSubmit} className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-sm font-semibold text-ink">
                {ownReview
                  ? tr('Edytuj swoją opinię', 'Edit your review')
                  : tr('Oceń te zajęcia', 'Rate this activity')}
              </p>
              <div
                className="flex items-center gap-1"
                role="radiogroup"
                aria-label={tr('Ocena w gwiazdkach', 'Star rating')}
              >
                {[1, 2, 3, 4, 5].map((star) => (
                  <button
                    key={star}
                    type="button"
                    aria-label={tr(`${star} z 5`, `${star} of 5`)}
                    aria-pressed={rating === star}
                    onClick={() => setRating(star)}
                    className="p-0.5 transition-transform hover:scale-110 cursor-pointer focus-ring rounded"
                  >
                    <IconStar
                      className={`h-5 w-5 ${
                        star <= rating ? 'text-amber-500' : 'text-line-strong'
                      }`}
                    />
                  </button>
                ))}
              </div>
            </div>

            <textarea
              rows={3}
              maxLength={2000}
              value={comment}
              onChange={(event) => setComment(event.target.value)}
              placeholder={tr(
                'Podziel się wrażeniami z zajęć, prowadzącego i organizacji (opcjonalnie)...',
                'Share your impressions of the classes, instructor, and organization (optional)...',
              )}
              className="w-full rounded-[var(--radius-control)] border border-line-strong bg-surface px-3.5 py-2.5 text-sm text-ink placeholder:text-ink-muted focus:border-brand-500 focus-ring"
            />

            <div className="flex flex-wrap items-center justify-between gap-2">
              {notice ? (
                <p
                  role={notice.isError ? 'alert' : 'status'}
                  className={`text-xs font-medium ${
                    notice.isError ? 'text-danger-600' : 'text-success-600'
                  }`}
                >
                  {notice.message}
                </p>
              ) : (
                <span />
              )}
              <button
                type="submit"
                disabled={saving}
                className={composeButtonClasses('primary', 'sm', false)}
              >
                {saving
                  ? tr('Zapisywanie...', 'Saving...')
                  : ownReview
                    ? tr('Zaktualizuj opinię', 'Update review')
                    : tr('Opublikuj opinię', 'Post review')}
              </button>
            </div>
          </form>
        </Card>
      ) : !isLoggedIn ? (
        <p className="text-xs text-ink-muted">
          <Link href="/logowanie" className="font-semibold text-brand-600 hover:underline">
            {tr('Zaloguj się', 'Log in')}
          </Link>
          {tr(
            ', aby wystawić opinię po zapisaniu się na zajęcia.',
            ' to leave a review after booking this activity.',
          )}
        </p>
      ) : null}

      {loading ? (
        <div className="space-y-3">
          <div className="h-20 animate-pulse rounded-[var(--radius-card)] bg-surface-subtle" />
        </div>
      ) : data && data.items.length > 0 ? (
        <div className="space-y-3">
          {data.items.map((review) => {
            const canDelete =
              review.is_own || Boolean(user?.roles.includes('admin'));
            return (
              <Card key={review.id} padding="md">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-2.5">
                    {review.author_avatar_url ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={review.author_avatar_url}
                        alt={review.author_name}
                        className="h-9 w-9 rounded-full object-cover"
                      />
                    ) : (
                      <span className="inline-flex h-9 w-9 items-center justify-center rounded-full bg-brand-100 text-xs font-bold text-brand-700">
                        {initialOf(review.author_name)}
                      </span>
                    )}
                    <div>
                      <p className="text-sm font-semibold text-ink">
                        {review.author_name}
                      </p>
                      <div className="flex items-center gap-1.5">
                        <span className="inline-flex items-center gap-0.5">
                          {[1, 2, 3, 4, 5].map((star) => (
                            <IconStar
                              key={star}
                              className={`h-3.5 w-3.5 ${
                                star <= review.rating
                                  ? 'text-amber-500'
                                  : 'text-line-strong'
                              }`}
                            />
                          ))}
                        </span>
                        <span className="text-[11px] text-ink-muted">
                          {formatDateLocalPl(review.updated_at, locale)}
                        </span>
                      </div>
                    </div>
                  </div>

                  {canDelete ? (
                    <button
                      type="button"
                      disabled={deletingId === review.id}
                      onClick={() => void onDelete(review.id)}
                      title={tr('Usuń opinię', 'Delete review')}
                      aria-label={tr('Usuń opinię', 'Delete review')}
                      className="rounded-lg p-1.5 text-ink-muted transition-colors hover:bg-danger-50 hover:text-danger-600 cursor-pointer"
                    >
                      <IconTrash className="h-4 w-4" />
                    </button>
                  ) : null}
                </div>

                {review.comment ? (
                  <p className="mt-3 whitespace-pre-line text-sm leading-relaxed text-ink-secondary">
                    {review.comment}
                  </p>
                ) : null}
              </Card>
            );
          })}
        </div>
      ) : null}
    </section>
  );
}
