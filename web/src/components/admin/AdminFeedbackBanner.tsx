'use client';

import { IconCheckCircle, IconX } from '@/components/design-system/icons';
import { useLocale } from '@/providers/LocaleProvider';

export interface AdminNotice {
  isError: boolean;
  message: string;
}

export function AdminFeedbackBanner({
  notice,
  onDismiss,
}: {
  notice: AdminNotice | null;
  onDismiss: () => void;
}) {
  const { tr } = useLocale();
  if (!notice) return null;

  return (
    <div
      role={notice.isError ? 'alert' : 'status'}
      aria-live="polite"
      className={`flex items-center justify-between gap-3 rounded-[var(--radius-card)] border px-4 py-3 text-sm font-medium ${
        notice.isError
          ? 'border-danger-600/20 bg-danger-50 text-danger-600'
          : 'border-success-600/20 bg-success-50 text-success-600'
      }`}
    >
      <span className="inline-flex items-center gap-2">
        {!notice.isError ? <IconCheckCircle className="h-4 w-4 shrink-0" /> : null}
        {notice.message}
      </span>
      <button
        type="button"
        onClick={onDismiss}
        aria-label={tr('Zamknij powiadomienie', 'Dismiss notice')}
        className="cursor-pointer rounded p-0.5 hover:bg-black/5"
      >
        <IconX className="h-4 w-4" />
      </button>
    </div>
  );
}
