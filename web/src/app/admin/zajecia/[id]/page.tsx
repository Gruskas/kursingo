'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';

import {
  AdminFeedbackBanner,
  type AdminNotice,
} from '@/components/admin/AdminFeedbackBanner';
import { AdminReasonDialog } from '@/components/admin/AdminReasonDialog';
import { ActivityStatusBadge } from '@/components/admin/AdminStatusBadge';
import { Badge } from '@/components/design-system/Badge';
import { composeButtonClasses } from '@/components/design-system/Button';
import { Card } from '@/components/design-system/Card';
import {
  getAdminActivityDetail,
  setAdminActivityFeatured,
  setAdminActivityStatus,
} from '@/lib/admin';
import { errorMessage } from '@/lib/api';
import { formatDatetimeLocalPl, formatPriceMinor } from '@/lib/format';
import type { ActivityStatusDto, AdminActivityDetailResponse } from '@/lib/types';
import { useLocale } from '@/providers/LocaleProvider';

export default function AdminActivityDetailPage() {
  const { locale, tr } = useLocale();
  const params = useParams<{ id: string }>();
  const activityId = params.id;

  const [detail, setDetail] = useState<AdminActivityDetailResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<AdminNotice | null>(null);
  const [pendingStatus, setPendingStatus] = useState<ActivityStatusDto | null>(null);

  const load = useCallback(
    async (signal?: AbortSignal) => {
      setLoading(true);
      try {
        const res = await getAdminActivityDetail(activityId, signal);
        if (!signal?.aborted) {
          setDetail(res);
          setNotice(null);
        }
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        setNotice({ isError: true, message: errorMessage(err) });
      } finally {
        if (!signal?.aborted) setLoading(false);
      }
    },
    [activityId],
  );

  useEffect(() => {
    const controller = new AbortController();
    void load(controller.signal);
    return () => controller.abort();
  }, [load]);

  if (loading && !detail) {
    return <div className="h-64 animate-pulse rounded-[var(--radius-card)] bg-surface" />;
  }

  if (!detail) {
    return (
      <div className="space-y-4">
        <AdminFeedbackBanner notice={notice} onDismiss={() => setNotice(null)} />
        <Link href="/admin/zajecia" className={composeButtonClasses('secondary', 'sm', false)}>
          {tr('← Wróć do ofert', '← Back to activities')}
        </Link>
      </div>
    );
  }

  const act = detail.activity;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <Link
            href="/admin/zajecia"
            className="text-xs font-semibold text-brand-600 hover:underline"
          >
            {tr('← Oferty zajęć', '← Activities')}
          </Link>
          <div className="mt-1 flex flex-wrap items-center gap-2.5">
            <h1 className="font-display text-2xl font-bold text-ink">{act.title}</h1>
            <ActivityStatusBadge status={act.status} />
            {act.is_featured ? <Badge tone="brand">{tr('Wyróżnione', 'Featured')}</Badge> : null}
          </div>
          <p className="text-xs text-ink-muted">
            {act.organizer_name} · {act.category_name} ·{' '}
            {formatPriceMinor(act.price_minor, act.currency, locale)}
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <Link
            href={`/admin/organizatorzy/${act.organizer_id}`}
            className={composeButtonClasses('secondary', 'sm', false)}
          >
            {tr('Organizator', 'Organizer')}
          </Link>
          <Link
            href={`/zajecia/${act.slug}`}
            className={composeButtonClasses('secondary', 'sm', false)}
          >
            {tr('Podgląd publiczny →', 'Public view →')}
          </Link>
        </div>
      </div>

      <AdminFeedbackBanner notice={notice} onDismiss={() => setNotice(null)} />

      {detail.warnings.length > 0 ? (
        <Card padding="md" className="border-warning-600/25 bg-warning-50/40">
          <p className="text-xs font-bold text-warning-600">
            {tr('Ostrzeżenia jakościowe (nie blokują publikacji)', 'Quality warnings (non-blocking)')}
          </p>
          <ul className="mt-2 list-disc space-y-1 pl-5 text-xs text-ink-secondary">
            {detail.warnings.map((w) => (
              <li key={w}>{w}</li>
            ))}
          </ul>
        </Card>
      ) : null}

      <div className="grid gap-3 sm:grid-cols-4">
        {[
          [tr('Aktywne grupy', 'Active groups'), detail.groups_count],
          [tr('Przyszłe terminy', 'Upcoming sessions'), detail.upcoming_sessions_count],
          [tr('Aktywne rezerwacje', 'Active future bookings'), detail.active_bookings_count],
          [tr('Wszystkie zapisy / Opinie', 'Total bookings / Reviews'), `${act.bookings_count} / ${act.reviews_count}`],
        ].map(([label, val]) => (
          <Card key={String(label)} padding="md">
            <p className="text-xs text-ink-muted">{label}</p>
            <p className="mt-1 font-display text-xl font-bold tabular-nums text-ink">{val}</p>
          </Card>
        ))}
      </div>

      <Card padding="md" className="space-y-4">
        <h2 className="font-display text-base font-bold text-ink">
          {tr('Akcje moderacyjne', 'Moderation actions')}
        </h2>
        <p className="text-xs text-ink-secondary">{detail.summary}</p>
        <div className="flex flex-wrap gap-2 pt-1">
          {(['published', 'draft', 'archived'] as ActivityStatusDto[])
            .filter((s) => s !== act.status)
            .map((targetStatus) => (
              <button
                key={targetStatus}
                type="button"
                disabled={busy}
                onClick={() => setPendingStatus(targetStatus)}
                className={composeButtonClasses(
                  targetStatus === 'archived' ? 'secondary' : 'primary',
                  'sm',
                  false,
                )}
              >
                {targetStatus === 'published'
                  ? tr('Opublikuj ofertę', 'Publish activity')
                  : targetStatus === 'draft'
                    ? tr('Cofnij do szkicu', 'Move to draft')
                    : tr('Archiwizuj ofertę', 'Archive activity')}
              </button>
            ))}

          <button
            type="button"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              setNotice(null);
              try {
                await setAdminActivityFeatured(act.id, { value: !act.is_featured });
                setNotice({
                  isError: false,
                  message: act.is_featured
                    ? tr('Usunięto wyróżnienie.', 'Featured status removed.')
                    : tr('Wyróżniono ofertę.', 'Activity featured.'),
                });
                await load();
              } catch (err) {
                setNotice({ isError: true, message: errorMessage(err) });
              } finally {
                setBusy(false);
              }
            }}
            className={composeButtonClasses('secondary', 'sm', false)}
          >
            {act.is_featured ? tr('Usuń wyróżnienie', 'Remove featured') : tr('Wyróżnij ofertę', 'Feature activity')}
          </button>
        </div>
      </Card>

      <Card padding="none" className="overflow-hidden">
        <div className="border-b border-line px-4 py-3">
          <h2 className="font-display text-sm font-bold text-ink">
            {tr('Historia zmian oferty (audit)', 'Activity audit history')}
          </h2>
        </div>
        {detail.recent_audit.length === 0 ? (
          <p className="p-4 text-xs text-ink-secondary">{tr('Brak wpisów.', 'No entries.')}</p>
        ) : (
          <ul className="divide-y divide-line">
            {detail.recent_audit.map((entry) => (
              <li key={entry.id} className="px-4 py-3 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-semibold text-ink">
                    {entry.action} · {entry.actor_email}
                  </span>
                  <span className="text-[11px] text-ink-muted tabular-nums">
                    {formatDatetimeLocalPl(entry.created_at, locale)}
                  </span>
                </div>
                {entry.reason ? <p className="mt-1 text-ink-secondary">{entry.reason}</p> : null}
              </li>
            ))}
          </ul>
        )}
      </Card>

      <AdminReasonDialog
        open={pendingStatus !== null}
        onClose={() => setPendingStatus(null)}
        title={tr('Zmiana statusu oferty', 'Change activity status')}
        description={
          pendingStatus === 'archived' && detail.active_bookings_count > 0
            ? tr(
                `Uwaga: oferta ma ${detail.active_bookings_count} aktywnych przyszłych rezerwacji. Archiwizacja nie anuluje ich automatycznie — powiadom organizatora.`,
                `Warning: this activity has ${detail.active_bookings_count} active upcoming bookings. Archiving does NOT silently cancel them.`,
              )
            : tr(
                'Zmiana statusu zostanie zapisana w dzienniku audytu i wysłana do kolejki powiadomień organizatora.',
                'Status change will be logged in audit trail and queued for organizer notification.',
              )
        }
        confirmLabel={tr('Potwierdź zmianę statusu', 'Confirm status change')}
        tone={pendingStatus === 'archived' ? 'danger' : 'primary'}
        busy={busy}
        onConfirm={async (reason) => {
          if (!pendingStatus) return;
          setBusy(true);
          setNotice(null);
          try {
            await setAdminActivityStatus(act.id, { status: pendingStatus, reason });
            setPendingStatus(null);
            setNotice({
              isError: false,
              message: tr('Status oferty został zaktualizowany.', 'Activity status updated.'),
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
