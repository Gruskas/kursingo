'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';

import {
  AdminFeedbackBanner,
  type AdminNotice,
} from '@/components/admin/AdminFeedbackBanner';
import { AdminReasonDialog } from '@/components/admin/AdminReasonDialog';
import { Badge } from '@/components/design-system/Badge';
import { composeButtonClasses } from '@/components/design-system/Button';
import { Card } from '@/components/design-system/Card';
import {
  getAdminUserDetail,
  revokeAdminUserSessions,
  setAdminUserActive,
  setAdminUserRoles,
} from '@/lib/admin';
import { errorMessage } from '@/lib/api';
import { formatDateLocalPl, formatDatetimeLocalPl } from '@/lib/format';
import type { AccountRole, AdminUserDetailResponse } from '@/lib/types';
import { useAuth } from '@/providers/AuthProvider';
import { useLocale } from '@/providers/LocaleProvider';

const ALL_ROLES: AccountRole[] = ['customer', 'organizer', 'admin'];

export default function AdminUserDetailPage() {
  const { locale, tr } = useLocale();
  const auth = useAuth();
  const params = useParams<{ id: string }>();
  const userId = params.id;

  const [detail, setDetail] = useState<AdminUserDetailResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<AdminNotice | null>(null);

  const [selectedRoles, setSelectedRoles] = useState<AccountRole[]>([]);
  const [dialogMode, setDialogMode] = useState<
    null | 'toggle-active' | 'revoke-sessions' | 'update-roles'
  >(null);

  const load = useCallback(
    async (signal?: AbortSignal) => {
      setLoading(true);
      try {
        const res = await getAdminUserDetail(userId, signal);
        if (!signal?.aborted) {
          setDetail(res);
          setSelectedRoles(res.user.roles);
          setNotice(null);
        }
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        setNotice({ isError: true, message: errorMessage(err) });
      } finally {
        if (!signal?.aborted) setLoading(false);
      }
    },
    [userId],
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
        <Link href="/admin/uzytkownicy" className={composeButtonClasses('secondary', 'sm', false)}>
          {tr('← Wróć do użytkowników', '← Back to users')}
        </Link>
      </div>
    );
  }

  const user = detail.user;
  const isSelf = auth.user?.id === user.id;
  const targetIsAdmin = user.roles.includes('admin');
  const rolesChanged =
    selectedRoles.slice().sort().join(',') !== user.roles.slice().sort().join(',');

  const toggleRoleCheckbox = (role: AccountRole) => {
    setSelectedRoles((prev) =>
      prev.includes(role) ? prev.filter((r) => r !== role) : [...prev, role],
    );
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <Link
            href="/admin/uzytkownicy"
            className="text-xs font-semibold text-brand-600 hover:underline"
          >
            {tr('← Użytkownicy', '← Users')}
          </Link>
          <div className="mt-1 flex flex-wrap items-center gap-2.5">
            <h1 className="font-display text-2xl font-bold text-ink">{user.display_name}</h1>
            <Badge tone={user.is_active ? 'success' : 'warning'}>
              {user.is_active ? tr('Aktywny', 'Active') : tr('Zablokowany', 'Suspended')}
            </Badge>
            {isSelf ? <Badge tone="brand">{tr('Twoje konto', 'Your account')}</Badge> : null}
          </div>
          <p className="text-xs text-ink-muted">
            {user.email} · {tr('Dołączył:', 'Joined:')} {formatDateLocalPl(user.created_at, locale)}
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          {detail.organizer_id ? (
            <Link
              href={`/admin/organizatorzy/${detail.organizer_id}`}
              className={composeButtonClasses('secondary', 'sm', false)}
            >
              {tr('Profil organizatora →', 'Organizer profile →')}
            </Link>
          ) : null}
          <button
            type="button"
            disabled={busy}
            onClick={() => setDialogMode('revoke-sessions')}
            className={composeButtonClasses('secondary', 'sm', false)}
          >
            {tr('Wyloguj wszystkie sesje', 'Revoke all sessions')}
          </button>
          {!isSelf ? (
            <button
              type="button"
              disabled={busy}
              onClick={() => setDialogMode('toggle-active')}
              className={composeButtonClasses(user.is_active ? 'secondary' : 'primary', 'sm', false)}
            >
              {user.is_active ? tr('Zablokuj konto', 'Suspend account') : tr('Odblokuj konto', 'Reactivate account')}
            </button>
          ) : null}
        </div>
      </div>

      <AdminFeedbackBanner notice={notice} onDismiss={() => setNotice(null)} />

      {/* Summary metrics */}
      <div className="grid gap-3 sm:grid-cols-4">
        {[
          [tr('Aktywne sesje', 'Active sessions'), detail.active_sessions.length],
          [tr('Rezerwacje', 'Bookings'), detail.bookings_count],
          [tr('Zamówienia', 'Orders'), detail.orders_count],
          [
            tr('Zgłoszenia (wysłane / przeciwko)', 'Reports (filed / against)'),
            `${detail.reports_filed_count} / ${user.reports_against_count}`,
          ],
        ].map(([label, val]) => (
          <Card key={String(label)} padding="md">
            <p className="text-xs text-ink-muted">{label}</p>
            <p className="mt-1 font-display text-xl font-bold tabular-nums text-ink">{val}</p>
          </Card>
        ))}
      </div>

      <div className="grid gap-5 lg:grid-cols-2">
        {/* Roles management (step-up protected) */}
        <Card padding="md" className="space-y-3">
          <h2 className="font-display text-base font-bold text-ink">
            {tr('Uprawnienia i role konta', 'Account roles & permissions')}
          </h2>
          <p className="text-xs text-ink-secondary">
            {tr(
              'Zmiana ról wymaga ponownego potwierdzenia Twojego hasła administratora (step-up) oraz uzasadnienia. System blokuje odebranie roli ostatniemu aktywnemu administratorowi.',
              'Role changes require step-up password confirmation and a reason. Demoting the last active admin is blocked server-side.',
            )}
          </p>
          <div className="space-y-2 pt-1">
            {ALL_ROLES.map((role) => {
              const checked = selectedRoles.includes(role);
              const disabled = isSelf && role === 'admin';
              return (
                <label
                  key={role}
                  className="flex items-center justify-between rounded-lg border border-line bg-canvas px-3 py-2 text-xs"
                >
                  <span className="font-semibold text-ink">{role}</span>
                  <input
                    type="checkbox"
                    checked={checked}
                    disabled={disabled}
                    onChange={() => toggleRoleCheckbox(role)}
                    className="h-4 w-4 accent-brand-500"
                  />
                </label>
              );
            })}
          </div>
          <div className="flex justify-end pt-2">
            <button
              type="button"
              disabled={busy || !rolesChanged || selectedRoles.length === 0}
              onClick={() => setDialogMode('update-roles')}
              className={composeButtonClasses('primary', 'sm', false)}
            >
              {tr('Zapisz role (wymaga hasła)', 'Save roles (password required)')}
            </button>
          </div>
        </Card>

        {/* Active sessions */}
        <Card padding="md" className="space-y-3">
          <h2 className="font-display text-base font-bold text-ink">
            {tr('Aktywne sesje (bez tokenów)', 'Active sessions (no tokens)')}
          </h2>
          {detail.active_sessions.length === 0 ? (
            <p className="text-xs text-ink-secondary">
              {tr('Brak aktywnych sesji dla tego konta.', 'No active sessions.')}
            </p>
          ) : (
            <ul className="divide-y divide-line text-xs">
              {detail.active_sessions.map((s) => (
                <li key={s.id} className="py-2.5">
                  <p className="truncate font-medium text-ink">
                    {s.user_agent ?? tr('Nieznany klient', 'Unknown user-agent')}
                  </p>
                  <p className="mt-0.5 text-[11px] text-ink-muted tabular-nums">
                    {tr('Utworzono:', 'Created:')} {formatDatetimeLocalPl(s.created_at, locale)} ·{' '}
                    {tr('Wygasa:', 'Expires:')} {formatDatetimeLocalPl(s.expires_at, locale)}
                  </p>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>

      {/* Audit log */}
      <Card padding="none" className="overflow-hidden">
        <div className="border-b border-line px-4 py-3">
          <h2 className="font-display text-sm font-bold text-ink">
            {tr('Historia zmian konta (audit)', 'Account audit history')}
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

      {/* Dialogs */}
      <AdminReasonDialog
        open={dialogMode === 'toggle-active'}
        onClose={() => setDialogMode(null)}
        title={
          user.is_active
            ? tr('Zablokować konto użytkownika?', 'Suspend user account?')
            : tr('Odblokować konto użytkownika?', 'Reactivate user account?')
        }
        description={
          user.is_active
            ? tr(
                'Wszystkie aktywne sesje użytkownika zostaną natychmiast unieważnione.',
                'All active sessions will be immediately revoked.',
              )
            : tr('Konto odzyska możliwość logowania.', 'Account will be able to sign in again.')
        }
        confirmLabel={
          user.is_active ? tr('Zablokuj konto', 'Suspend') : tr('Odblokuj konto', 'Reactivate')
        }
        tone={user.is_active ? 'danger' : 'primary'}
        requirePassword={user.is_active && targetIsAdmin}
        busy={busy}
        onConfirm={async (reason, currentPassword) => {
          setBusy(true);
          setNotice(null);
          try {
            await setAdminUserActive(user.id, {
              value: !user.is_active,
              reason,
              current_password: currentPassword,
            });
            setDialogMode(null);
            setNotice({
              isError: false,
              message: user.is_active
                ? tr('Konto zostało zablokowane i wylogowane.', 'Account suspended and signed out.')
                : tr('Konto zostało odblokowane.', 'Account reactivated.'),
            });
            await load();
          } catch (err) {
            setNotice({ isError: true, message: errorMessage(err) });
          } finally {
            setBusy(false);
          }
        }}
      />

      <AdminReasonDialog
        open={dialogMode === 'revoke-sessions'}
        onClose={() => setDialogMode(null)}
        title={tr('Wylogować wszystkie sesje konta?', 'Revoke all user sessions?')}
        description={tr(
          'Wszystkie urządzenia użytkownika zostaną wylogowane w czasie rzeczywistym. Operacja wymaga podania Twojego hasła administratora.',
          'All signed-in devices for this account will be terminated immediately. Your admin password is required.',
        )}
        confirmLabel={tr('Wyloguj sesje', 'Revoke sessions')}
        tone="danger"
        requirePassword
        busy={busy}
        onConfirm={async (reason, currentPassword) => {
          setBusy(true);
          setNotice(null);
          try {
            await revokeAdminUserSessions(user.id, {
              reason,
              current_password: currentPassword ?? '',
            });
            setDialogMode(null);
            setNotice({
              isError: false,
              message: tr('Unieważniono wszystkie sesje użytkownika.', 'All sessions revoked.'),
            });
            await load();
          } catch (err) {
            setNotice({ isError: true, message: errorMessage(err) });
          } finally {
            setBusy(false);
          }
        }}
      />

      <AdminReasonDialog
        open={dialogMode === 'update-roles'}
        onClose={() => setDialogMode(null)}
        title={tr('Potwierdź zmianę ról konta', 'Confirm role update')}
        description={tr(
          `Nowe role dla ${user.email}: ${selectedRoles.join(', ')}. Operacja wymaga podania Twojego hasła administratora.`,
          `New roles for ${user.email}: ${selectedRoles.join(', ')}. Your admin password is required.`,
        )}
        confirmLabel={tr('Zapisz role', 'Save roles')}
        tone="primary"
        requirePassword
        busy={busy}
        onConfirm={async (reason, currentPassword) => {
          setBusy(true);
          setNotice(null);
          try {
            await setAdminUserRoles(user.id, {
              roles: selectedRoles,
              reason,
              current_password: currentPassword ?? '',
            });
            setDialogMode(null);
            setNotice({
              isError: false,
              message: tr('Zaktualizowano role konta.', 'Account roles updated.'),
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
