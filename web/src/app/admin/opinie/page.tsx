'use client';

import { Suspense, useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';

import {
  AdminFeedbackBanner,
  type AdminNotice,
} from '@/components/admin/AdminFeedbackBanner';
import { AdminPagination } from '@/components/admin/AdminPagination';
import { AdminReasonDialog } from '@/components/admin/AdminReasonDialog';
import { Badge } from '@/components/design-system/Badge';
import { composeButtonClasses } from '@/components/design-system/Button';
import { Card } from '@/components/design-system/Card';
import { IconTrash } from '@/components/design-system/icons';
import { deleteAdminReview, listAdminReviews } from '@/lib/admin';
import { errorMessage } from '@/lib/api';
import { formatDatetimeLocalPl } from '@/lib/format';
import type {
  AdminPageResponse,
  AdminReviewKind,
  AdminReviewRow,
} from '@/lib/types';
import { useLocale } from '@/providers/LocaleProvider';

function ReviewsListContent() {
  const { locale, tr } = useLocale();
  const router = useRouter();
  const searchParams = useSearchParams();

  const kind: AdminReviewKind =
    searchParams.get('kind') === 'organizer' ? 'organizer' : 'activity';
  const rating = searchParams.get('rating') ?? 'all';
  const q = searchParams.get('q') ?? '';
  const page = Number(searchParams.get('page') ?? '1') || 1;
  const pageSize = Number(searchParams.get('page_size') ?? '25') || 25;

  const [searchInput, setSearchInput] = useState(q);
  const [data, setData] = useState<AdminPageResponse<AdminReviewRow> | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<AdminNotice | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<AdminReviewRow | null>(null);

  const updateUrl = useCallback(
    (patch: Record<string, string | number | null>) => {
      const next = new URLSearchParams(searchParams.toString());
      for (const [k, v] of Object.entries(patch)) {
        if (v === null || String(v).trim() === '') next.delete(k);
        else next.set(k, String(v));
      }
      router.push(`/admin/opinie?${next.toString()}`);
    },
    [router, searchParams],
  );

  useEffect(() => {
    setSearchInput(q);
  }, [q]);

  const load = useCallback(
    async (signal?: AbortSignal) => {
      setLoading(true);
      try {
        const res = await listAdminReviews(
          {
            kind,
            rating: rating === 'all' ? undefined : rating,
            q: q || undefined,
            page,
            page_size: pageSize,
          },
          signal,
        );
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
    [kind, rating, q, page, pageSize],
  );

  useEffect(() => {
    const controller = new AbortController();
    void load(controller.signal);
    return () => controller.abort();
  }, [load]);

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.08em] text-brand-600">
            {tr('Moderacja treści użytkowników', 'User content moderation')}
          </p>
          <h1 className="mt-1 font-display text-2xl font-bold text-ink">
            {tr('Opinie', 'Reviews')}
          </h1>
        </div>
        <div className="inline-flex rounded-lg border border-line bg-surface p-0.5">
          {(['activity', 'organizer'] as const).map((k) => (
            <button
              key={k}
              type="button"
              onClick={() => updateUrl({ kind: k, page: 1 })}
              className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                kind === k
                  ? 'bg-brand-500 text-white'
                  : 'text-ink-secondary hover:text-ink'
              }`}
            >
              {k === 'activity'
                ? tr('Opinie o zajęciach', 'Activity reviews')
                : tr('Opinie o organizatorach', 'Organizer reviews')}
            </button>
          ))}
        </div>
      </div>

      <Card padding="md">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            updateUrl({ q: searchInput.trim() || null, page: 1 });
          }}
          className="grid gap-3 sm:grid-cols-3"
        >
          <input
            type="search"
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            placeholder={tr('Treść opinii, e-mail autora lub cel...', 'Comment, author email, or target...')}
            className="h-9 rounded-[var(--radius-control)] border border-line-strong bg-canvas px-3 text-xs text-ink sm:col-span-2"
          />
          <select
            value={rating}
            onChange={(e) => updateUrl({ rating: e.target.value, page: 1 })}
            className="h-9 rounded-[var(--radius-control)] border border-line-strong bg-canvas px-2.5 text-xs text-ink"
          >
            <option value="all">{tr('Wszystkie oceny', 'All ratings')}</option>
            {[5, 4, 3, 2, 1].map((r) => (
              <option key={r} value={r}>
                ★ {r}
              </option>
            ))}
          </select>
        </form>
      </Card>

      <AdminFeedbackBanner notice={notice} onDismiss={() => setNotice(null)} />

      <Card padding="none" className="overflow-hidden">
        {loading && !data ? (
          <div className="p-6 text-sm text-ink-secondary">{tr('Ładowanie...', 'Loading...')}</div>
        ) : !data || data.items.length === 0 ? (
          <div className="p-8 text-center text-sm text-ink-secondary">
            {tr('Brak opinii spełniających kryteria.', 'No reviews found.')}
          </div>
        ) : (
          <>
            <div className="divide-y divide-line">
              {data.items.map((rev) => (
                <div
                  key={rev.id}
                  className="flex flex-col gap-3 p-4 sm:flex-row sm:items-start sm:justify-between"
                >
                  <div className="min-w-0 space-y-1.5 text-xs">
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge tone={rev.rating <= 2 ? 'warning' : 'success'}>★ {rev.rating}</Badge>
                      <Link
                        href={
                          rev.kind === 'activity'
                            ? `/zajecia/${rev.target_slug}`
                            : `/organizator/${rev.target_slug}`
                        }
                        className="font-semibold text-ink hover:text-brand-600"
                      >
                        {rev.target_title}
                      </Link>
                      <span className="text-[11px] text-ink-muted tabular-nums">
                        {formatDatetimeLocalPl(rev.created_at, locale)}
                      </span>
                    </div>
                    <p className="text-ink-muted">
                      {tr('Autor:', 'Author:')}{' '}
                      <Link
                        href={`/admin/uzytkownicy/${rev.author_user_id}`}
                        className="text-ink hover:underline"
                      >
                        {rev.author_name} ({rev.author_email})
                      </Link>
                    </p>
                    {rev.comment ? (
                      <p className="text-sm text-ink">{rev.comment}</p>
                    ) : (
                      <p className="italic text-ink-muted">
                        {tr('Ocena bez komentarza tekstowego.', 'Rating without text comment.')}
                      </p>
                    )}
                    {rev.organizer_reply ? (
                      <p className="rounded-lg bg-surface-subtle p-2 text-ink-secondary">
                        <strong>{tr('Odpowiedź organizatora:', 'Organizer reply:')}</strong>{' '}
                        {rev.organizer_reply}
                      </p>
                    ) : null}
                  </div>

                  <div className="shrink-0">
                    <button
                      type="button"
                      onClick={() => setDeleteTarget(rev)}
                      className={composeButtonClasses('secondary', 'sm', false, 'h-8 px-2.5 text-xs')}
                    >
                      <IconTrash className="h-3.5 w-3.5" />
                      {tr('Usuń', 'Delete')}
                    </button>
                  </div>
                </div>
              ))}
            </div>
            <AdminPagination
              page={data.page}
              pageSize={data.page_size}
              total={data.total}
              onPageChange={(nextPage) => updateUrl({ page: nextPage })}
              onPageSizeChange={(nextSize) => updateUrl({ page_size: nextSize, page: 1 })}
            />
          </>
        )}
      </Card>

      <AdminReasonDialog
        open={deleteTarget !== null}
        onClose={() => setDeleteTarget(null)}
        title={tr('Usunąć opinię?', 'Delete review?')}
        description={tr(
          'Usunięcie opinii jest trwałe, zostanie zapisane w dzienniku audytu, a autor otrzyma powiadomienie z powodem.',
          'Review deletion is permanent, recorded in the audit log, and queued as a notification to the author.',
        )}
        confirmLabel={tr('Usuń opinię', 'Delete review')}
        tone="danger"
        busy={busy}
        onConfirm={async (reason) => {
          if (!deleteTarget) return;
          setBusy(true);
          setNotice(null);
          try {
            await deleteAdminReview(deleteTarget.kind, deleteTarget.id, reason);
            setDeleteTarget(null);
            setNotice({
              isError: false,
              message: tr('Opinia została usunięta i zapisana w audycie.', 'Review deleted and logged.'),
            });
            await load();
          } catch (err) {
            setNotice({ isError: true, message: errorMessage(err) });
          } finally {
            setBusy(false);
          }
        }}
      />
    </div>
  );
}

export default function AdminReviewsPage() {
  return (
    <Suspense fallback={<div className="h-64 animate-pulse rounded-[var(--radius-card)] bg-surface" />}>
      <ReviewsListContent />
    </Suspense>
  );
}
