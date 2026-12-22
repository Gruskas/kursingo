import Link from 'next/link';

export type ButtonVariant = 'primary' | 'secondary' | 'soft' | 'ghost';
export type ButtonSize = 'sm' | 'md' | 'lg';

const VARIANT_CLASSES: Record<ButtonVariant, string> = {
  primary:
    'bg-brand-500 text-white shadow-xs hover:bg-brand-600 dark:hover:bg-[#896dff] active:bg-brand-700 dark:active:bg-[#6645f5]',
  secondary:
    'bg-surface text-ink border border-line-strong shadow-xs hover:bg-surface-subtle hover:border-brand-300 active:bg-surface-muted',
  soft: 'bg-brand-100 text-brand-700 hover:bg-brand-200 active:bg-brand-200/80',
  ghost:
    'bg-transparent text-ink-secondary hover:bg-surface-subtle hover:text-ink active:bg-surface-muted',
};

const SIZE_CLASSES: Record<ButtonSize, string> = {
  sm: 'h-9 px-3.5 text-sm rounded-[var(--radius-control)] gap-1.5',
  md: 'h-10 px-4 text-sm rounded-[var(--radius-control)] gap-2',
  lg: 'h-12 px-5.5 text-[0.9375rem] rounded-[var(--radius-control)] gap-2',
};

export function composeButtonClasses(
  variant: ButtonVariant,
  size: ButtonSize,
  fullWidth: boolean,
  extra = '',
): string {
  const base =
    'inline-flex items-center justify-center whitespace-nowrap font-medium transition-all duration-150 ease-out cursor-pointer focus-ring disabled:pointer-events-none disabled:opacity-50';
  return [base, VARIANT_CLASSES[variant], SIZE_CLASSES[size], fullWidth ? 'w-full' : '', extra]
    .filter(Boolean)
    .join(' ');
}

interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  fullWidth?: boolean;
  className?: string;
}

export function Button({
  variant = 'primary',
  size = 'md',
  fullWidth = false,
  className = '',
  type = 'button',
  children,
  ...rest
}: ButtonProps) {
  return (
    <button
      type={type}
      className={composeButtonClasses(variant, size, fullWidth, className)}
      {...rest}
    >
      {children}
    </button>
  );
}

interface LinkButtonProps {
  href: string;
  variant?: ButtonVariant;
  size?: ButtonSize;
  fullWidth?: boolean;
  className?: string;
  children: React.ReactNode;
  target?: string;
  rel?: string;
}

export function LinkButton({
  href,
  variant = 'primary',
  size = 'md',
  fullWidth = false,
  className = '',
  children,
  target,
  rel,
}: LinkButtonProps) {
  return (
    <Link
      href={href}
      className={composeButtonClasses(variant, size, fullWidth, className)}
      target={target}
      rel={rel}
    >
      {children}
    </Link>
  );
}
