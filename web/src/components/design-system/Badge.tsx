export type BadgeTone = 'brand' | 'neutral' | 'success' | 'warning' | 'outline';

const TONE_CLASSES: Record<BadgeTone, string> = {
  brand: 'bg-brand-100 text-brand-700 border border-brand-200/70',
  neutral: 'bg-surface-subtle text-ink-secondary border border-line',
  success: 'bg-success-50 text-success-600 border border-success-600/15',
  warning: 'bg-warning-50 text-warning-600 border border-warning-600/15',
  outline: 'bg-surface text-ink-secondary border border-line-strong',
};

interface BadgeProps {
  tone?: BadgeTone;
  className?: string;
  children: React.ReactNode;
}

export function Badge({ tone = 'brand', className = '', children }: BadgeProps) {
  const base =
    'inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium leading-none whitespace-nowrap';
  return (
    <span className={`${base} ${TONE_CLASSES[tone]} ${className}`.trim()}>
      {children}
    </span>
  );
}
