'use client';

import { useCallback, useEffect, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';

import {
  AdminFeedbackBanner,
  type AdminNotice,
} from '@/components/admin/AdminFeedbackBanner';
import { ReportStatusBadge } from '@/components/admin/AdminStatusBadge';
import { Badge } from '@/components/design-system/Badge';
import { composeButtonClasses } from '@/components/design-system/Button';
import { Card } from '@/components/design-system/Card';
import {
  assignAdminReport,
  getAdminReportDetail,
  resolveAdminReport,
} from '@/lib/admin';
import { errorMessage } from '@/lib/api';
import { formatDatetimeLocalPl } from '@/lib/format';
import type {
  ModerationReportDetailResponse,
  ModerationResolutionAction,
} from '@/lib/types';
import { useAuth } from '@/providers/AuthProvider';
import { useLocale } from '@/providers/LocaleProvider';

export default function AdminReportDetailPage() {
  const { locale, tr } = useLocale();
  const auth = useAuth();
  const params = useParams<{ id: string }>();
  const reportId = params.id;

  const [detail, setDetail] = useState<ModerationReportDetailResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<AdminNotice | null>(null);

  const [decisionStatus, setDecisionStatus] = useState<'resolved' | 'dismissed'>('resolved');
  const [action, setAction] = useState<ModerationResolutionAction>('none');
  const [note, setNote] = useState('');

  const load = useCallback(
    async (signal?: AbortSignal) => {
      setLoading(true);
      try {
        const res = await getAdminReportDetail(reportId, signal);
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
    [reportId],
  );

  useEffect(() => {
    const controller = new AbortController();
    void load(controller.signal);
    return () => controller.abort();
  }, [load]);

  const handleAssignToggle = async () => {
    if (!detail) return;
    setBusy(true);
    setNotice(null);
    try {
      const assignedToMe = detail.report.assigned_to_id === auth.user?.id;
      await assignAdminReport(reportId, !assignedToMe);
      setNotice({
        isError: false,
        message: assignedToMe
          ? tr('Zwolniono przypisanie zgłoszenia.', 'Report unassigned.')
          : tr('Przypisano zgłoszenie do Ciebie.', 'Report assigned to you.'),
      });
      await load();
    } catch (err) {
      setNotice({ isError: true, message: errorMessage(err) });
    } finally {
      setBusy(false);
    }
  };

  const handleResolve = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setBusy(true);
    setNotice(null);
    try {
      await resolveAdminReport(reportId, {
        status: decisionStatus,
        action: decisionStatus === 'dismissed' ? 'none' : action,
        resolution_note: note.trim() || null,
      });
      setNotice({
        isError: false,
        message: tr(
          'Zgłoszenie zostało rozpatrzone atomowo i zapisane w dzienniku audytu.',
          'Report resolved atomically and logged in audit trail.',
        ),
      });
      setNote('');
      await load();
    } catch (err) {
      setNotice({ isError: true, message: errorMessage(err) });
    } finally {
      setBusy(false);
    }
  };

  const availableActions = (targetType: string): Array<{ value: ModerationResolutionAction; label: string }> => {
    const base: Array<{ value: ModerationResolutionAction; label: string }> = [
      { value: 'none', label: tr('Bez akcji na celu (tylko zamknięcie)', 'No action on target (close only)') },
    ];
    if (targetType === 'chat_message') {
      base.push({
        value: 'soft_delete_message',
        label: tr('Usuń wiadomość czatu (soft-delete)', 'Delete chat message (soft-delete)'),
      });
      base.push({
        value: 'suspend_user',
        label: tr('Zablokuj konto autora wiadomości i wyloguj sesje', 'Suspend message author & revoke sessions'),
      });
    } else if (targetType === 'activity') {
      base.push({
        value: 'archive_activity',
        label: tr('Zarchiwizuj zgłoszoną ofertę', 'Archive reported activity'),
      });
      base.push({
        value: 'draft_activity',
        label: tr('Cofnij ofertę do szkicu', 'Move activity back to draft'),
      });
      base.push({
        value: 'suspend_user',
        label: tr('Zablokuj konto właściciela oferty', 'Suspend activity owner account'),
      });
    } else if (targetType === 'user') {
      base.push({
        value: 'suspend_user',
        label: tr('Zablokuj zgłoszone konto i wyloguj sesje', 'Suspend reported user & revoke sessions'),
      });
    }
    return base;
  };

  if (loading && !detail) {
    return <div className="h-64 animate-pulse rounded-[var(--radius-card)] bg-surface" />;
  }

  if (!detail) {
    return (
      <div className="space-y-4">
        <AdminFeedbackBanner notice={notice} onDismiss={() => setNotice(null)} />
        <Link href="/admin/zgloszenia" className={composeButtonClasses('secondary', 'sm', false)}>
          {tr('← Wróć do kolejki', '← Back to queue')}
        </Link>
      </div>
    );
  }

  const { report, target_context: ctx } = detail;
  const assignedToMe = report.assigned_to_id === auth.user?.id;
  const requiresNote = decisionStatus === 'resolved' && action !== 'none';

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <Link
            href="/admin/zgloszenia"
            className="text-xs font-semibold text-brand-600 hover:underline"
          >
            {tr('← Kolejka moderacji', '← Moderation queue')}
          </Link>
          <h1 className="mt-1 font-display text-2xl font-bold text-ink">
            {tr('Sprawa moderacyjna', 'Moderation case')}
          </h1>
        </div>
        {report.status === 'open' ? (
          <button
            type="button"
            disabled={busy}
            onClick={() => void handleAssignToggle()}
            className={composeButtonClasses('secondary', 'sm', false)}
          >
            {assignedToMe
              ? tr('Zwolnij przypisanie', 'Unassign from me')
              : tr('Przypisz do mnie', 'Assign to me')}
          </button>
        ) : null}
      </div>

      <AdminFeedbackBanner notice={notice} onDismiss={() => setNotice(null)} />

      <div className="grid gap-5 lg:grid-cols-2">
        <Card padding="md" className="space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <ReportStatusBadge status={report.status} />
            <Badge tone="outline">{report.target_type}</Badge>
            {detail.prior_reports_on_target_count > 0 ? (
              <Badge tone="warning">
                {tr(
                  `Poprzednie zgłoszenia tego celu: ${detail.prior_reports_on_target_count}`,
                  `Prior reports on target: ${detail.prior_reports_on_target_count}`,
                )}
              </Badge>
            ) : null}
          </div>
          <div>
            <p className="text-xs font-semibold text-ink-muted">
              {tr('Powód zgłoszenia', 'Report reason')}
            </p>
            <p className="mt-1 text-sm text-ink">{report.reason}</p>
          </div>
          <div className="grid grid-cols-2 gap-3 border-t border-line pt-3 text-xs">
            <div>
              <p className="text-ink-muted">{tr('Zgłaszający', 'Reporter')}</p>
              <p className="font-semibold text-ink">{report.reporter_name}</p>
              <p className="text-ink-secondary">{report.reporter_email}</p>
            </div>
            <div>
              <p className="text-ink-muted">{tr('Data zgłoszenia', 'Reported at')}</p>
              <p className="font-semibold text-ink tabular-nums">
                {formatDatetimeLocalPl(report.created_at, locale)}
              </p>
              {report.assigned_to_email ? (
                <p className="text-ink-secondary">
                  {tr('Moderator:', 'Moderator:')} {report.assigned_to_email}
                </p>
              ) : null}
            </div>
          </div>
          {report.resolved_at ? (
            <div className="rounded-lg bg-surface-subtle p-3 text-xs">
              <p className="font-semibold text-ink">
                {tr('Rozpatrzenie:', 'Resolution:')} {report.resolution_action ?? 'none'}
              </p>
              {report.resolution_note ? (
                <p className="mt-1 text-ink-secondary">{report.resolution_note}</p>
              ) : null}
              <p className="mt-1 text-[11px] text-ink-muted">
                {report.resolved_by_email ?? '—'} ·{' '}
                {formatDatetimeLocalPl(report.resolved_at, locale)}
              </p>
            </div>
          ) : null}
        </Card>

        <Card padding="md" className="space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-display text-base font-bold text-ink">
              {tr('Kontekst zgłoszonego celu', 'Reported target context')}
            </h2>
            <Badge tone={ctx.target_exists ? 'brand' : 'neutral'}>
              {ctx.status ?? (ctx.target_exists ? 'exists' : 'missing')}
            </Badge>
          </div>
          <p className="text-sm font-semibold text-ink">{ctx.title}</p>
          {ctx.subtitle ? <p className="text-xs text-ink-secondary">{ctx.subtitle}</p> : null}
          {ctx.body_excerpt ? (
            <div className="rounded-lg border border-line bg-canvas p-3 text-xs whitespace-pre-wrap text-ink">
              {ctx.body_excerpt}
            </div>
          ) : null}
          {ctx.owner_user_id ? (
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line pt-3 text-xs">
              <div>
                <p className="text-ink-muted">{tr('Powiązane konto', 'Related account')}</p>
                <p className="font-semibold text-ink">{ctx.owner_email}</p>
              </div>
              <Link
                href={`/admin/uzytkownicy/${ctx.owner_user_id}`}
                className="font-semibold text-brand-600 hover:underline"
              >
                {tr('Otwórz konto →', 'Open account →')}
              </Link>
            </div>
          ) : null}
          {ctx.public_href ? (
            <Link
              href={ctx.public_href}
              className="inline-block text-xs font-semibold text-brand-600 hover:underline"
            >
              {tr('Otwórz podgląd celu →', 'Open target preview →')}
            </Link>
          ) : null}
        </Card>
      </div>

      {report.status === 'open' ? (
        <Card padding="md">
          <h2 className="font-display text-base font-bold text-ink">
            {tr('Podjęcie decyzji moderacyjnej', 'Moderation decision')}
          </h2>
          <p className="mt-1 text-xs text-ink-secondary">
            {tr(
              'Wybrana akcja na celu, zamknięcie zgłoszenia oraz wpis do dziennika audytu zostaną wykonane w jednej transakcji bazodanowej.',
              'The selected target action, report closure, and audit entry run in one atomic database transaction.',
            )}
          </p>

          <form onSubmit={handleResolve} className="mt-4 space-y-4">
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label className="block text-xs font-semibold text-ink">
                  {tr('Decyzja', 'Decision')}
                </label>
                <select
                  value={decisionStatus}
                  onChange={(e) => {
                    const next = e.target.value as 'resolved' | 'dismissed';
                    setDecisionStatus(next);
                    if (next === 'dismissed') setAction('none');
                  }}
                  className="mt-1.5 h-10 w-full rounded-[var(--radius-control)] border border-line-strong bg-canvas px-3 text-xs text-ink"
                >
                  <option value="resolved">{tr('Rozwiąż (potwierdzone naruszenie)', 'Resolve (confirmed issue)')}</option>
                  <option value="dismissed">{tr('Odrzuć (brak naruszenia / cel usunięty)', 'Dismiss (no violation / missing target)')}</option>
                </select>
              </div>

              {decisionStatus === 'resolved' ? (
                <div>
                  <label className="block text-xs font-semibold text-ink">
                    {tr('Akcja do wykonania na celu', 'Action to execute on target')}
                  </label>
                  <select
                    value={action}
                    onChange={(e) => setAction(e.target.value as ModerationResolutionAction)}
                    className="mt-1.5 h-10 w-full rounded-[var(--radius-control)] border border-line-strong bg-canvas px-3 text-xs text-ink"
                  >
                    {availableActions(report.target_type).map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>
              ) : null}
            </div>

            <div>
              <label className="block text-xs font-semibold text-ink">
                {requiresNote
                  ? tr('Uzasadnienie decyzji (wymagane dla akcji moderacyjnej)', 'Decision reason (required for moderation action)')
                  : tr('Notatka moderacyjna (opcjonalna)', 'Moderation note (optional)')}
              </label>
              <textarea
                rows={3}
                required={requiresNote}
                minLength={requiresNote ? 3 : 0}
                maxLength={2000}
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder={tr(
                  'Opisz podstawę decyzji...',
                  'Describe the basis for your decision...',
                )}
                className="mt-1.5 w-full rounded-[var(--radius-control)] border border-line-strong bg-canvas px-3 py-2 text-sm text-ink"
              />
            </div>

            <div className="flex justify-end">
              <button
                type="submit"
                disabled={busy || (requiresNote && note.trim().length < 3)}
                className={composeButtonClasses('primary', 'md', false)}
              >
                {busy
                  ? tr('Wykonywanie...', 'Executing...')
                  : tr('Zatwierdź decyzję', 'Confirm decision')}
              </button>
            </div>
          </form>
        </Card>
      ) : null}
    </div>
  );
}
