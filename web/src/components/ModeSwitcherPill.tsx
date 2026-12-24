'use client';

import { IconBriefcase } from '@/components/design-system/icons';
import type { AccountMode } from '@/lib/types';
import { useLocale } from '@/providers/LocaleProvider';

export function ModeSwitcherPill({
  activeMode,
  pendingMode,
  disabled,
  onSelectCustomer,
  onSelectOrganizer,
}: {
  activeMode: AccountMode;
  pendingMode?: AccountMode | null;
  disabled?: boolean;
  onSelectCustomer: () => void;
  onSelectOrganizer: () => void;
}) {
  const { tr } = useLocale();
  const visualMode = pendingMode ?? activeMode;
  const isOrganizer = visualMode === 'organizer';

  return (
    <div className="relative mt-4 rounded-xl bg-surface-subtle p-1">
      <div
        aria-hidden="true"
        className={`pointer-events-none absolute top-1 bottom-1 left-1 w-[calc(50%-0.25rem)] rounded-lg bg-surface shadow-xs transition-transform duration-250 ease-[cubic-bezier(0.22,1,0.36,1)] ${
          isOrganizer ? 'translate-x-full' : 'translate-x-0'
        }`}
      />
      <div className="relative grid grid-cols-2">
        <button
          type="button"
          disabled={disabled}
          aria-pressed={!isOrganizer}
          onClick={onSelectCustomer}
          className={`relative z-10 rounded-lg px-2.5 py-1.5 text-xs transition-colors duration-200 focus-ring disabled:opacity-70 cursor-pointer ${
            !isOrganizer
              ? 'font-semibold text-ink'
              : 'font-medium text-ink-secondary hover:text-brand-600'
          }`}
        >
          {tr('Klient', 'Client')}
        </button>
        <button
          type="button"
          disabled={disabled}
          aria-pressed={isOrganizer}
          onClick={onSelectOrganizer}
          className={`relative z-10 inline-flex items-center justify-center gap-1 rounded-lg px-2.5 py-1.5 text-xs transition-colors duration-200 focus-ring disabled:opacity-70 cursor-pointer ${
            isOrganizer
              ? 'font-semibold text-ink'
              : 'font-medium text-ink-secondary hover:text-brand-600'
          }`}
        >
          <IconBriefcase
            className={`h-3.5 w-3.5 transition-colors duration-200 ${
              isOrganizer ? 'text-brand-500' : 'text-current'
            }`}
          />
          {tr('Organizator', 'Organizer')}
        </button>
      </div>
    </div>
  );
}
