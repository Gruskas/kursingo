'use client';

import { Badge, type BadgeTone } from '@/components/design-system/Badge';
import type { ActivityStatusDto, OrganizerVerificationStatus } from '@/lib/types';
import { useLocale } from '@/providers/LocaleProvider';

export function ReportStatusBadge({ status }: { status: string }) {
  const { tr } = useLocale();
  const normalized = status.toLowerCase();
  const tone: BadgeTone =
    normalized === 'open'
      ? 'warning'
      : normalized === 'resolved'
        ? 'success'
        : 'neutral';
  const label =
    normalized === 'open'
      ? tr('Otwarte', 'Open')
      : normalized === 'resolved'
        ? tr('Rozwiązane', 'Resolved')
        : tr('Odrzucone', 'Dismissed');
  return <Badge tone={tone}>{label}</Badge>;
}

export function VerificationStatusBadge({
  status,
}: {
  status: OrganizerVerificationStatus;
}) {
  const { tr } = useLocale();
  const map: Record<OrganizerVerificationStatus, { tone: BadgeTone; label: string }> = {
    pending: { tone: 'warning', label: tr('Oczekuje', 'Pending') },
    needs_info: { tone: 'brand', label: tr('Do uzupełnienia', 'Needs info') },
    verified: { tone: 'success', label: tr('Zweryfikowany', 'Verified') },
    rejected: { tone: 'neutral', label: tr('Odrzucony', 'Rejected') },
    suspended: { tone: 'warning', label: tr('Zawieszony', 'Suspended') },
  };
  const cfg = map[status] ?? map.pending;
  return <Badge tone={cfg.tone}>{cfg.label}</Badge>;
}

export function ActivityStatusBadge({ status }: { status: ActivityStatusDto }) {
  const { tr } = useLocale();
  const map: Record<ActivityStatusDto, { tone: BadgeTone; label: string }> = {
    published: { tone: 'success', label: tr('Publiczne', 'Public') },
    draft: { tone: 'neutral', label: tr('Szkic', 'Draft') },
    archived: { tone: 'warning', label: tr('Archiwum', 'Archived') },
  };
  const cfg = map[status];
  return <Badge tone={cfg.tone}>{cfg.label}</Badge>;
}

export function OrderPaymentStatusBadge({ status }: { status: string }) {
  const { tr } = useLocale();
  const normalized = status.toLowerCase();
  const map: Record<string, { tone: BadgeTone; label: string }> = {
    paid: { tone: 'success', label: tr('Opłacone', 'Paid') },
    pay_on_site: { tone: 'neutral', label: tr('Na miejscu', 'On site') },
    pending: { tone: 'warning', label: tr('Oczekuje', 'Pending') },
    failed: { tone: 'warning', label: tr('Nieudane', 'Failed') },
    refunded: { tone: 'brand', label: tr('Zwrócone', 'Refunded') },
  };
  const cfg = map[normalized] ?? { tone: 'neutral', label: status };
  return <Badge tone={cfg.tone}>{cfg.label}</Badge>;
}
