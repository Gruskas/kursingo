export type CardPadding = 'none' | 'sm' | 'md' | 'lg';

const PADDING_CLASSES: Record<CardPadding, string> = {
  none: '',
  sm: 'p-4',
  md: 'p-5 sm:p-6',
  lg: 'p-6 sm:p-8',
};

function hasCustomBg(className: string): boolean {
  return className
    .split(/\s+/)
    .some(
      (token) =>
        token.startsWith('bg-') &&
        !token.startsWith('bg-clip-') &&
        !token.startsWith('bg-origin-'),
    );
}

const STRUCTURAL_BORDER_TOKENS: Record<string, true> = {
  '0': true,
  '2': true,
  '4': true,
  '8': true,
  x: true,
  y: true,
  t: true,
  r: true,
  b: true,
  l: true,
  s: true,
  e: true,
  solid: true,
  dashed: true,
  dotted: true,
  double: true,
  hidden: true,
  none: true,
  collapse: true,
  separate: true,
};

function hasCustomBorderColor(className: string): boolean {
  return className.split(/\s+/).some((token) => {
    if (!token.startsWith('border-')) return false;
    const rest = token.slice('border-'.length);
    return (
      !STRUCTURAL_BORDER_TOKENS[rest] &&
      !rest.startsWith('x-') &&
      !rest.startsWith('y-') &&
      !rest.startsWith('t-') &&
      !rest.startsWith('r-') &&
      !rest.startsWith('b-') &&
      !rest.startsWith('l-') &&
      !rest.startsWith('spacing-')
    );
  });
}

interface CardProps {
  padding?: CardPadding;
  interactive?: boolean;
  className?: string;
  children: React.ReactNode;
}

export function Card({
  padding = 'md',
  interactive = false,
  className = '',
  children,
}: CardProps) {
  const classes = [
    'rounded-[var(--radius-card)] border shadow-card',
    hasCustomBg(className) ? '' : 'bg-surface',
    hasCustomBorderColor(className) ? '' : 'border-line',
    PADDING_CLASSES[padding],
    interactive
      ? 'transition-all duration-200 ease-out hover:-translate-y-0.5 hover:border-brand-200 hover:shadow-card-hover'
      : '',
    className,
  ]
    .filter(Boolean)
    .join(' ');

  return <div className={classes}>{children}</div>;
}
