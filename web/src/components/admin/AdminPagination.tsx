'use client';

import { composeButtonClasses } from '@/components/design-system/Button';
import { useLocale } from '@/providers/LocaleProvider';

interface AdminPaginationProps {
  page: number;
  pageSize: number;
  total: number;
  onPageChange: (nextPage: number) => void;
  onPageSizeChange?: (nextSize: number) => void;
}

export function AdminPagination({
  page,
  pageSize,
  total,
  onPageChange,
  onPageSizeChange,
}: AdminPaginationProps) {
  const { tr } = useLocale();
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const from = total === 0 ? 0 : (page - 1) * pageSize + 1;
  const to = Math.min(total, page * pageSize);

  return (
    <div className="flex flex-col gap-3 border-t border-line bg-surface-subtle/40 px-4 py-3 text-xs sm:flex-row sm:items-center sm:justify-between">
      <p className="text-ink-secondary tabular-nums">
        {tr(
          `Wyświetlono ${from}–${to} z ${total}`,
          `Showing ${from}–${to} of ${total}`,
        )}
      </p>

      <div className="flex flex-wrap items-center gap-2">
        {onPageSizeChange ? (
          <label className="inline-flex items-center gap-1.5 text-ink-secondary">
            <span>{tr('Na stronę:', 'Per page:')}</span>
            <select
              value={pageSize}
              onChange={(e) => onPageSizeChange(Number(e.target.value))}
              className="h-8 rounded-lg border border-line-strong bg-canvas px-2 text-xs text-ink"
            >
              <option value={25}>25</option>
              <option value={50}>50</option>
              <option value={100}>100</option>
            </select>
          </label>
        ) : null}

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            disabled={page <= 1}
            onClick={() => onPageChange(page - 1)}
            className={composeButtonClasses('secondary', 'sm', false, 'h-8 px-2.5 text-xs')}
          >
            {tr('Poprzednia', 'Previous')}
          </button>
          <span className="px-2 font-medium text-ink tabular-nums">
            {page} / {totalPages}
          </span>
          <button
            type="button"
            disabled={page >= totalPages}
            onClick={() => onPageChange(page + 1)}
            className={composeButtonClasses('secondary', 'sm', false, 'h-8 px-2.5 text-xs')}
          >
            {tr('Następna', 'Next')}
          </button>
        </div>
      </div>
    </div>
  );
}
