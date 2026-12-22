export type SectionSurface = 'canvas' | 'white' | 'tint';
export type HeadingAlign = 'left' | 'center';

const SURFACE_CLASSES: Record<SectionSurface, string> = {
  canvas: 'bg-canvas',
  white: 'bg-surface',
  tint: 'bg-brand-50',
};

export function Container({
  className = '',
  children,
}: {
  className?: string;
  children: React.ReactNode;
}) {
  return <div className={`container-page ${className}`.trim()}>{children}</div>;
}

export function Section({
  surface = 'canvas',
  id,
  className = '',
  children,
}: {
  surface?: SectionSurface;
  id?: string;
  className?: string;
  children: React.ReactNode;
}) {
  const base = 'py-16 sm:py-20 lg:py-24';
  return (
    <section id={id} className={`${SURFACE_CLASSES[surface]} ${base} ${className}`.trim()}>
      <Container>{children}</Container>
    </section>
  );
}

export function SectionHeading({
  title,
  subtitle,
  eyebrow,
  align = 'left',
}: {
  title: string;
  subtitle?: string;
  eyebrow?: string;
  align?: HeadingAlign;
}) {
  return (
    <div className={align === 'center' ? 'mx-auto max-w-3xl text-center' : 'max-w-3xl'}>
      {eyebrow ? (
        <p className="mb-2.5 text-xs font-semibold uppercase tracking-[0.08em] text-brand-600">
          {eyebrow}
        </p>
      ) : null}
      <h2 className="font-display text-2xl font-semibold tracking-[-0.02em] text-ink sm:text-3xl lg:text-[2.125rem] lg:leading-[1.2]">
        {title}
      </h2>
      {subtitle ? (
        <p className="mt-3 text-base leading-relaxed text-ink-secondary">{subtitle}</p>
      ) : null}
    </div>
  );
}
