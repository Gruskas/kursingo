'use client';

import Link from 'next/link';

import { BrandMark } from '@/components/design-system/icons';
import { Container } from '@/components/design-system/Layout';
import { useLocale } from '@/providers/LocaleProvider';

export function Footer() {
  const { tr } = useLocale();

  const platformLinks: Array<{ label: string; href: string }> = [
    { label: tr('Jak to działa', 'How it works'), href: '/#jak-to-dziala' },
    { label: tr('Kategorie zajęć', 'Activity categories'), href: '/#kategorie' },
    { label: tr('Regulamin', 'Terms'), href: '/regulamin' },
    { label: tr('Prywatność i RODO', 'Privacy & GDPR'), href: '/polityka-prywatnosci' },
    { label: tr('Anulacje i zwroty', 'Refunds'), href: '/polityka-zwrotow' },
  ];

  return (
    <footer className="border-t border-line bg-surface">
      <Container className="flex flex-col items-center gap-4 py-6 md:flex-row md:justify-between">
        <div className="flex items-center gap-3">
          <Link href="/" aria-label="Kursingo" className="inline-flex items-center gap-2 rounded-lg focus-ring">
            <BrandMark className="h-6 w-6 shrink-0" />
            <span className="font-display text-sm font-bold tracking-[-0.02em] text-ink">Kursingo</span>
          </Link>
          <span className="h-4 w-px bg-line" aria-hidden="true" />
          <p className="text-xs text-ink-muted">© 2026</p>
        </div>

        <nav aria-label={tr('Platforma', 'Platform')}>
          <ul className="flex flex-wrap items-center justify-center gap-x-6 gap-y-2 text-sm text-ink-muted">
            {platformLinks.map((item) => (
              <li key={item.label}>
                <Link href={item.href} className="rounded-md transition-colors hover:text-ink focus-ring">
                  {item.label}
                </Link>
              </li>
            ))}
          </ul>
        </nav>
      </Container>
    </footer>
  );
}
