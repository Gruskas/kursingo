'use client';

import { useState, type FormEvent } from 'react';

import { composeButtonClasses } from '@/components/design-system/Button';
import { Modal } from '@/components/design-system/Modal';
import { useLocale } from '@/providers/LocaleProvider';

interface AdminReasonDialogProps {
  open: boolean;
  onClose: () => void;
  onConfirm: (reason: string, currentPassword?: string) => Promise<void> | void;
  title: string;
  description: string;
  confirmLabel: string;
  tone?: 'danger' | 'primary';
  requirePassword?: boolean;
  busy?: boolean;
  children?: React.ReactNode;
}

export function AdminReasonDialog({
  open,
  onClose,
  onConfirm,
  title,
  description,
  confirmLabel,
  tone = 'danger',
  requirePassword = false,
  busy = false,
  children,
}: AdminReasonDialogProps) {
  const { tr } = useLocale();
  const [reason, setReason] = useState('');
  const [password, setPassword] = useState('');

  const trimmedReason = reason.trim();
  const isValid =
    trimmedReason.length >= 3 &&
    trimmedReason.length <= 500 &&
    (!requirePassword || password.length > 0);

  const handleClose = () => {
    if (busy) return;
    setReason('');
    setPassword('');
    onClose();
  };

  const handleSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!isValid || busy) return;
    await onConfirm(trimmedReason, requirePassword ? password : undefined);
    setReason('');
    setPassword('');
  };

  return (
    <Modal
      open={open}
      onClose={handleClose}
      title={title}
      subtitle={description}
      size="md"
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        {children}

        <div>
          <label className="block text-xs font-semibold text-ink">
            {tr('Uzasadnienie decyzji (wymagane do dziennika audytu)', 'Decision reason (required for audit log)')}
          </label>
          <textarea
            rows={3}
            required
            minLength={3}
            maxLength={500}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder={tr(
              'Opisz krótko powód tej decyzji (min. 3 znaki)...',
              'Briefly explain the reason for this decision (min. 3 chars)...',
            )}
            className="mt-1.5 w-full rounded-[var(--radius-control)] border border-line-strong bg-canvas px-3 py-2 text-sm text-ink focus-ring"
          />
          <p className="mt-1 text-[11px] text-ink-muted tabular-nums">
            {trimmedReason.length} / 500
          </p>
        </div>

        {requirePassword ? (
          <div>
            <label className="block text-xs font-semibold text-ink">
              {tr(
                'Potwierdź swoje aktualne hasło administratora',
                'Confirm your current administrator password',
              )}
            </label>
            <input
              type="password"
              required
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="mt-1.5 h-10 w-full rounded-[var(--radius-control)] border border-line-strong bg-canvas px-3 text-sm text-ink focus-ring"
            />
          </div>
        ) : null}

        <div className="flex flex-wrap items-center justify-end gap-2 pt-2">
          <button
            type="button"
            disabled={busy}
            onClick={handleClose}
            className={composeButtonClasses('secondary', 'sm', false)}
          >
            {tr('Anuluj', 'Cancel')}
          </button>
          <button
            type="submit"
            disabled={busy || !isValid}
            className={
              tone === 'danger'
                ? 'inline-flex h-9 items-center justify-center gap-1.5 rounded-[var(--radius-control)] bg-danger-600 px-3.5 text-sm font-medium text-white shadow-xs transition-all duration-150 hover:bg-danger-600/90 focus-ring disabled:pointer-events-none disabled:opacity-50 cursor-pointer'
                : composeButtonClasses('primary', 'sm', false)
            }
          >
            {busy ? tr('Zapisywanie...', 'Saving...') : confirmLabel}
          </button>
        </div>
      </form>
    </Modal>
  );
}
