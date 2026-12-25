'use client';

import { useCallback, useEffect, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';

import {
  AdminFeedbackBanner,
  type AdminNotice,
} from '@/components/admin/AdminFeedbackBanner';
import {
  ActivityStatusBadge,
  VerificationStatusBadge,
} from '@/components/admin/AdminStatusBadge';
import { Badge } from '@/components/design-system/Badge';
import { composeButtonClasses } from '@/components/design-system/Button';
import { Card } from '@/components/design-system/Card';
import {
  getAdminOrganizerDetail,
  setAdminOrganizerVerification,
} from '@/lib/admin';
import { errorMessage } from '@/lib/api';
import { formatDateLocalPl, formatDatetimeLocalPl, safeWebsiteUrl } from '@/lib/format';
import type {
  AdminOrganizerDetailResponse,
  OrganizerVerificationStatus,
} from '@/lib/types';
import { useLocale } from '@/providers/LocaleProvider';

export default function AdminOrganizerDetailPage() {
  const { locale, tr } = useLocale();
  const params = useParams<{ id: string }>();
  const organizerId = params.id;

  const [detail, setDetail] = useState<AdminOrganizerDetailResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<AdminNotice | null>(null);

  const [nextStatus, setNextStatus] = useState<OrganizerVerificationStatus>('verified');
  const [note, setNote] = useState('');

  const load = useCallback(
    async (signal?: AbortSignal) => {
      setLoading(true);
      try {
        const res = await getAdminOrganizerDetail(organizerId, signal);
        if (!signal?.aborted) {
          setDetail(res);
          setNextStatus(res.organizer.verification_status);
          setNote(res.organizer.verification_note ?? '');
          setNotice(null);
        }
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        setNotice({ isError: true, message: errorMessage(err) });
      } finally {
        if (!signal?.aborted) setLoading(false);
      }
    },
    [organizerId],
  );

  useEffect(() => {
    const controller = new AbortController();
    void load(controller.signal);
    return () => controller.abort();
  }, [load]);

  const handleSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setBusy(true);
    setNotice(null);
    try {
      await setAdminOrganizerVerification(organizerId, {
        status: nextStatus,
        note: note.trim() || null,
      });
      setNotice({
        isError: false,
        message: tr(
          'Zaktualizowano status weryfikacji organizatora i zapisano w audycie.',
          'Organizer verification status updated and logged.',
        ),
      });
      await load();
    } catch (err) {
      setNotice({ isError: true, message: errorMessage(err) });
    } finally {
      setBusy(false);
    }
  };

  if (loading && !detail) {
    return <div className="h-64 animate-pulse rounded-[var(--radius-card)] bg-surface" />;
  }

  if (!detail) {
    return (
      <div className="space-y-4">
        <AdminFeedbackBanner notice={notice} onDismiss={() => setNotice(null)} />
        <Link href="/admin/organizatorzy" className={composeButtonClasses('secondary', 'sm', false)}>
          {tr('← Wróć do organizatorów', '← Back to organizers')}
        </Link>
      </div>
    );
  }

  const org = detail.organizer;
  const requiresNote =
    nextStatus === 'rejected' || nextStatus === 'needs_info' || nextStatus === 'suspended';
  const websiteHref = safeWebsiteUrl(detail.website_url);

  const checklist = [
    { label: tr('Opis / bio profilu', 'Profile bio'), ok: Boolean(detail.bio && detail.bio.trim().length >= 20) },
    { label: tr('Miasto', 'City'), ok: Boolean(org.city) },
    { label: tr('Kontakt (e-mail / telefon / WWW)', 'Contact (email / phone / website)'), ok: Boolean(detail.contact_email || detail.contact_phone || websiteHref) },
    { label: tr('Zdjęcie profilowe', 'Profile avatar'), ok: Boolean(detail.avatar_url) },
    { label: tr('Co najmniej 1 oferta zajęć', 'At least 1 activity listing'), ok: org.activities_count > 0 },
  ];

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <Link
            href="/admin/organizatorzy"
            className="text-xs font-semibold text-brand-600 hover:underline"
          >
            {tr('← Organizatorzy', '← Organizers')}
          </Link>
          <div className="mt-1 flex flex-wrap items-center gap-2.5">
            <h1 className="font-display text-2xl font-bold text-ink">{org.display_name}</h1>
            <VerificationStatusBadge status={org.verification_status} />
          </div>
          <p className="text-xs text-ink-muted">
            {org.email} · {org.city ?? '—'} ·{' '}
            {tr(`Prowizja: ${(detail.commission_bps / 100).toFixed(2)}%`, `Fee: ${(detail.commission_bps / 100).toFixed(2)}%`)}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link
            href={`/admin/uzytkownicy/${org.user_id}`}
            className={composeButtonClasses('secondary', 'sm', false)}
          >
            {tr('Konto użytkownika', 'User account')}
          </Link>
          <Link
            href={`/organizator/${org.slug}`}
            className={composeButtonClasses('secondary', 'sm', false)}
          >
            {tr('Profil publiczny →', 'Public profile →')}
          </Link>
        </div>
      </div>

      <AdminFeedbackBanner notice={notice} onDismiss={() => setNotice(null)} />

      <div className="grid gap-5 lg:grid-cols-2">
        <Card padding="md" className="space-y-3">
          <h2 className="font-display text-base font-bold text-ink">
            {tr('Checklista kompletności profilu', 'Profile completeness checklist')}
          </h2>
          <ul className="space-y-2 text-xs">
            {checklist.map((item) => (
              <li key={item.label} className="flex items-center justify-between gap-2">
                <span className="text-ink-secondary">{item.label}</span>
                <Badge tone={item.ok ? 'success' : 'neutral'}>
                  {item.ok ? tr('OK', 'OK') : tr('Brak', 'Missing')}
                </Badge>
              </li>
            ))}
          </ul>
          {detail.bio ? (
            <div className="border-t border-line pt-3">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-ink-muted">
                Bio
              </p>
              <p className="mt-1 text-xs leading-relaxed text-ink">{detail.bio}</p>
            </div>
          ) : null}
          <div className="grid grid-cols-2 gap-3 border-t border-line pt-3 text-xs">
            <div>
              <p className="text-ink-muted">{tr('Kontakt', 'Contact')}</p>
              <p className="text-ink">{detail.contact_email ?? '—'}</p>
              <p className="text-ink-secondary">{detail.contact_phone ?? '—'}</p>
            </div>
            <div>
              <p className="text-ink-muted">{tr('Opinie', 'Reviews')}</p>
              <p className="font-semibold text-ink tabular-nums">
                {detail.reviews_count}
                {detail.average_rating !== null ? ` (★ ${detail.average_rating.toFixed(1)})` : ''}
              </p>
              {websiteHref ? (
                <a
                  href={websiteHref}
                  target="_blank"
                  rel="noreferrer"
                  className="text-brand-600 hover:underline"
                >
                  {websiteHref}
                </a>
              ) : null}
            </div>
          </div>
        </Card>

        <Card padding="md">
          <h2 className="font-display text-base font-bold text-ink">
            {tr('Decyzja weryfikacyjna', 'Verification decision')}
          </h2>
          <p className="mt-1 text-xs text-ink-secondary">
            {tr(
              'Zmiana statusu automatycznie synchronizuje odznakę zweryfikowanego organizatora, zapisuje audit log i kolejkuję powiadomienie.',
              'Status changes sync the public verified badge, record an audit log entry, and queue a notification.',
            )}
          </p>
          <form onSubmit={handleSubmit} className="mt-4 space-y-3">
            <div>
              <label className="block text-xs font-semibold text-ink">
                {tr('Status weryfikacji', 'Verification status')}
              </label>
              <select
                value={nextStatus}
                onChange={(e) => setNextStatus(e.target.value as OrganizerVerificationStatus)}
                className="mt-1.5 h-10 w-full rounded-[var(--radius-control)] border border-line-strong bg-canvas px-3 text-xs text-ink"
              >
                <option value="pending">{tr('Oczekuje (pending)', 'Pending')}</option>
                <option value="needs_info">{tr('Poproś o uzupełnienie (needs_info)', 'Needs info')}</option>
                <option value="verified">{tr('Zweryfikowany (verified)', 'Verified')}</option>
                <option value="rejected">{tr('Odrzucony (rejected)', 'Rejected')}</option>
                <option value="suspended">{tr('Zawieszony (suspended)', 'Suspended')}</option>
              </select>
            </div>
            <div>
              <label className="block text-xs font-semibold text-ink">
                {requiresNote
                  ? tr('Notatka / powód (wymagane, min. 3 znaki)', 'Note / reason (required, min 3 chars)')
                  : tr('Notatka weryfikacyjna (opcjonalna)', 'Verification note (optional)')}
              </label>
              <textarea
                rows={3}
                required={requiresNote}
                minLength={requiresNote ? 3 : 0}
                maxLength={2000}
                value={note}
                onChange={(e) => setNote(e.target.value)}
                className="mt-1.5 w-full rounded-[var(--radius-control)] border border-line-strong bg-canvas px-3 py-2 text-sm text-ink"
              />
            </div>
            <div className="flex justify-end">
              <button
                type="submit"
                disabled={busy || (requiresNote && note.trim().length < 3)}
                className={composeButtonClasses('primary', 'sm', false)}
              >
                {busy ? tr('Zapisywanie...', 'Saving...') : tr('Zapisz decyzję', 'Save decision')}
              </button>
            </div>
          </form>
        </Card>
      </div>

      {/* Organizer activities */}
      <Card padding="none" className="overflow-hidden">
        <div className="border-b border-line px-4 py-3">
          <h2 className="font-display text-sm font-bold text-ink">
            {tr(`Oferty organizatora (${detail.activities.length})`, `Organizer activities (${detail.activities.length})`)}
          </h2>
        </div>
        {detail.activities.length === 0 ? (
          <p className="p-4 text-xs text-ink-secondary">
            {tr('Ten organizator nie dodał jeszcze ofert.', 'No activities yet.')}
          </p>
        ) : (
          <div className="divide-y divide-line">
            {detail.activities.map((act) => (
              <div
                key={act.id}
                className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-xs"
              >
                <div>
                  <Link
                    href={`/admin/zajecia/${act.id}`}
                    className="font-semibold text-ink hover:text-brand-600"
                  >
                    {act.title}
                  </Link>
                  <p className="text-[11px] text-ink-muted">
                    {formatDateLocalPl(act.created_at, locale)} · {tr('Zapisy:', 'Bookings:')} {act.bookings_count}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <ActivityStatusBadge status={act.status} />
                  {act.is_featured ? <Badge tone="brand">{tr('Wyróżnione', 'Featured')}</Badge> : null}
                </div>
              </div>
            ))}
          </div>
        )}
      </Card>

      {/* Recent audit */}
      <Card padding="none" className="overflow-hidden">
        <div className="border-b border-line px-4 py-3">
          <h2 className="font-display text-sm font-bold text-ink">
            {tr('Historia decyzji (audit)', 'Decision history (audit)')}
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
    </div>
  );
}
