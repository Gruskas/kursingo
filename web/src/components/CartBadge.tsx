'use client';

import Link from 'next/link';

import { IconShoppingCart } from '@/components/design-system/icons';
import { useCart } from '@/lib/cart';
import { useLocale } from '@/providers/LocaleProvider';

export function CartBadge({ className = '' }: { className?: string }) {
  const { count } = useCart();
  const { tr } = useLocale();

  const base =
    'relative inline-flex h-9 w-9 items-center justify-center rounded-full border border-line bg-surface-subtle/70 text-ink-secondary shadow-xs transition-all duration-200 hover:border-brand-300 hover:bg-surface-subtle hover:text-brand-600 focus-ring';

  return (
    <Link
      href="/koszyk"
      aria-label={
        count > 0
          ? tr(`Koszyk (${count})`, `Cart (${count})`)
          : tr('Koszyk', 'Cart')
      }
      title={tr('Koszyk i płatność', 'Cart & checkout')}
      className={`${base} ${className}`.trim()}
    >
      <IconShoppingCart className="h-4.5 w-4.5" />
      {count > 0 ? (
        <span className="absolute -right-1 -top-1 inline-flex min-w-[1.125rem] items-center justify-center rounded-full bg-brand-500 px-1 text-[10px] font-bold leading-[1.125rem] text-white">
          {count > 99 ? '99+' : count}
        </span>
      ) : null}
    </Link>
  );
}
