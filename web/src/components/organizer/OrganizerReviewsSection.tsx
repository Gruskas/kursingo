'use client';

import { useEffect, useState, type FormEvent } from 'react';
import Link from 'next/link';

import { Badge } from '@/components/design-system/Badge';
import { composeButtonClasses } from '@/components/design-system/Button';
import { Card } from '@/components/design-system/Card';
import {
  IconCheckCircle,
  IconMessage,
  IconStar,
  IconTrash,
} from '@/components/design-system/icons';
import { deleteJson, errorMessage, getJson, postJson, putJson } from '@/lib/api';
import { formatDateLocalPl, initialOf } from '@/lib/format';
import type {
  OrganizerReviewsResponse,
  ReplyReviewRequest,
  UpsertReviewRequest,
} from '@/lib/types';
import { useAuth } from '@/providers/AuthProvider';
import { useLocale } from '@/providers/LocaleProvider';

export function OrganizerReviewsSection({
  slug,
  onReviewsChanged,
}: {
  slug: string;
  onReviewsChanged?: () => void;
}) {
  const { user, isLoggedIn } = useAuth();
  const { locale, tr } = useLocale();
  const [data, setData] = useState<OrganizerReviewsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [rating, setRating] = useState(5);
  const [comment, setComment] = useState('');
  const [saving, setSaving] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [replyingId, setReplyingId] = useState<string | null>(null);
  const [replyDraft, setReplyDraft] = useState('');
  const [replySaving, setReplySaving] = useState(false);
  const [notice, setNotice] = useState<{ isError: boolean; message: string } | null>(
    null,
  );

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    getJson<OrganizerReviewsResponse>(`/api/v1/organizers/${slug}/reviews`, {
      signal: controller.signal,
    })
      .then((res) => {
        if (controller.signal.aborted) return;
        setData(res);
        const own = res.items.find((item) => item.is_own);
        if (own) {
          setRating(own.rating);
          setComment(own.comment ?? '');
        }
      })
      .catch((err: unknown) => {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        if (!controller.signal.aborted) setData(null);
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => {
      controller.abort();
    };
  }, [slug, user?.id]);

  const ownReview = data?.items.find((item) => item.is_own) ?? null;

  const onSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (saving) return;
    setSaving(true);
    setNotice(null);
    try {
      const updated = await postJson<UpsertReviewRequest, OrganizerReviewsResponse>(
        `/api/v1/organizers/${slug}/reviews`,
        {
          rating,
          comment: comment.trim() || null,
        },
      );
      setData(updated);
      setNotice({
        isError: false,
        message: ownReview
          ? tr(
              'Twoja ocena organizatora została zaktualizowana.',
              'Your organizer rating has been updated.',
            )
          : tr(
              'Dziękujemy za ocenienie organizatora!',
              'Thank you for rating this organizer!',
            ),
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
      const updated = await deleteJson<OrganizerReviewsResponse>(
        `/api/v1/organizers/${slug}/reviews/${reviewId}`,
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

  const onSaveReply = async (reviewId: string, clear = false) => {
    if (replySaving) return;
    setReplySaving(true);
    setNotice(null);
    try {
      const updated = await putJson<ReplyReviewRequest, OrganizerReviewsResponse>(
        `/api/v1/organizer/organizer-reviews/${reviewId}/reply`,
        { reply: clear ? null : replyDraft.trim() || null },
      );
      setData(updated);
      setReplyingId(null);
      setReplyDraft('');
      setNotice({
        isError: false,
        message: clear
          ? tr('Odpowiedź została usunięta.', 'Reply removed.')
          : tr('Odpowiedź została zapisana.', 'Reply saved.'),
      });
    } catch (err) {
      setNotice({ isError: true, message: errorMessage(err) });
    } finally {
      setReplySaving(false);
    }
  };

  return (
    <section id="opinie-organizatora" className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="font-display text-lg font-bold text-ink">
            {tr('Oceny organizatora', 'Organizer ratings')}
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
                    ? '1 direct rating'
                    : `${data.reviews_count} direct ratings`
                  : `${data.reviews_count} bezpośrednich ocen`}
                )
              </span>
            </p>
          ) : (
            <p className="mt-1 text-xs text-ink-secondary">
              {tr(
                'Brak bezpośrednich ocen organizatora.',
                'No direct organizer ratings yet.',
              )}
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
                  ? tr('Edytuj swoją ocenę organizatora', 'Edit your organizer rating')
                  : tr('Oceń tego organizatora', 'Rate this organizer')}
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
                'Jak oceniasz kontakt, profesjonalizm i organizację zajęć? (opcjonalnie)...',
                'How would you rate communication, professionalism, and class organization? (optional)...',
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
                    ? tr('Zaktualizuj ocenę', 'Update rating')
                    : tr('Opublikuj ocenę', 'Post rating')}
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
            ', aby ocenić organizatora po udziale w jego zajęciach.',
            ' to rate this organizer after attending one of their sessions.',
          )}
        </p>
      ) : !data?.can_reply_as_organizer ? (
        <p className="text-xs text-ink-muted">
          {tr(
            'Organizatora mogą ocenić uczestnicy po odbyciu co najmniej jednych prowadzonych przez niego zajęć.',
            'Organizers can be rated by participants who have attended at least one of their sessions.',
          )}
        </p>
      ) : null}

      {loading ? (
        <div className="h-20 animate-pulse rounded-[var(--radius-card)] bg-surface-subtle" />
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
                        loading="lazy"
                        className="h-9 w-9 rounded-full object-cover"
                      />
                    ) : (
                      <span className="inline-flex h-9 w-9 items-center justify-center rounded-full bg-brand-100 text-xs font-bold text-brand-700">
                        {initialOf(review.author_name)}
                      </span>
                    )}
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="text-sm font-semibold text-ink">
                          {review.author_name}
                        </p>
                        {review.verified_attendance ? (
                          <Badge tone="success">
                            <IconCheckCircle className="h-3 w-3" />
                            {tr('Zweryfikowany uczestnik', 'Verified participant')}
                          </Badge>
                        ) : null}
                      </div>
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

                {review.organizer_reply && replyingId !== review.id ? (
                  <div className="mt-3 rounded-xl border border-line bg-surface-subtle/70 p-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="inline-flex items-center gap-1.5 text-xs font-semibold text-ink">
                        <IconMessage className="h-3.5 w-3.5 text-brand-500" />
                        {tr('Odpowiedź organizatora', 'Organizer reply')}
                      </p>
                      {review.organizer_replied_at ? (
                        <span className="text-[11px] text-ink-muted">
                          {formatDateLocalPl(review.organizer_replied_at, locale)}
                        </span>
                      ) : null}
                    </div>
                    <p className="mt-1.5 whitespace-pre-line text-sm leading-relaxed text-ink-secondary">
                      {review.organizer_reply}
                    </p>
                  </div>
                ) : null}

                {data.can_reply_as_organizer ? (
                  replyingId === review.id ? (
                    <div className="mt-3 space-y-2 border-t border-line pt-3">
                      <textarea
                        rows={2}
                        maxLength={2000}
                        value={replyDraft}
                        onChange={(event) => setReplyDraft(event.target.value)}
                        placeholder={tr(
                          'Napisz publiczną odpowiedź jako organizator...',
                          'Write a public reply as the organizer...',
                        )}
                        className="w-full rounded-[var(--radius-control)] border border-line-strong bg-surface px-3 py-2 text-sm text-ink placeholder:text-ink-muted focus:border-brand-500 focus-ring"
                      />
                      <div className="flex flex-wrap items-center justify-end gap-2">
                        {review.organizer_reply ? (
                          <button
                            type="button"
                            disabled={replySaving}
                            onClick={() => void onSaveReply(review.id, true)}
                            className="rounded-lg px-2.5 py-1.5 text-xs font-medium text-danger-600 hover:bg-danger-50 cursor-pointer"
                          >
                            {tr('Usuń odpowiedź', 'Delete reply')}
                          </button>
                        ) : null}
                        <button
                          type="button"
                          disabled={replySaving}
                          onClick={() => {
                            setReplyingId(null);
                            setReplyDraft('');
                          }}
                          className={composeButtonClasses('secondary', 'sm', false)}
                        >
                          {tr('Anuluj', 'Cancel')}
                        </button>
                        <button
                          type="button"
                          disabled={replySaving || !replyDraft.trim()}
                          onClick={() => void onSaveReply(review.id)}
                          className={composeButtonClasses('primary', 'sm', false)}
                        >
                          {replySaving
                            ? tr('Zapisywanie...', 'Saving...')
                            : tr('Zapisz odpowiedź', 'Save reply')}
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="mt-2.5 flex justify-end">
                      <button
                        type="button"
                        onClick={() => {
                          setReplyingId(review.id);
                          setReplyDraft(review.organizer_reply ?? '');
                        }}
                        className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-medium text-brand-600 transition-colors hover:bg-brand-50 cursor-pointer"
                      >
                        <IconMessage className="h-3.5 w-3.5" />
                        {review.organizer_reply
                          ? tr('Edytuj odpowiedź', 'Edit reply')
                          : tr('Odpowiedz jako organizator', 'Reply as organizer')}
                      </button>
                    </div>
                  )
                ) : null}
              </Card>
            );
          })}
        </div>
      ) : null}
    </section>
  );
}
