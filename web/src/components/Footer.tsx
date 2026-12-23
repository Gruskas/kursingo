import Link from 'next/link';

import { BrandMark, IconGlobe } from '@/components/design-system/icons';
import { Container } from '@/components/design-system/Layout';

const DISCOVER_LINKS: Array<{ label: string; href: string }> = [
  { label: 'Wszystkie zajęcia', href: '/szukaj' },
  { label: 'Sport i ruch', href: '/szukaj?category=sport' },
  { label: 'Języki obce', href: '/szukaj?category=languages' },
  { label: 'Muzyka i taniec', href: '/szukaj?category=music' },
];

const ORGANIZER_LINKS: Array<{ label: string; href: string }> = [
  { label: 'Jak zostać organizatorem', href: '/dla-organizatorow' },
  { label: 'Jak to działa krok po kroku', href: '/dla-organizatorow#jak-to-dziala' },
  { label: 'Narzędzia i grupy', href: '/dla-organizatorow#narzedzia' },
  { label: 'Panel organizatora', href: '/organizer' },
];

const PLATFORM_LINKS: Array<{ label: string; href: string }> = [
  { label: 'Jak to działa', href: '/#jak-to-dziala' },
  { label: 'Kategorie zajęć', href: '/#kategorie' },
  { label: 'Dla rodziców', href: '/#korzysci' },
  { label: 'Bezpieczeństwo i prywatność', href: '/#korzysci' },
];

export function Footer() {
  return (
    <footer className="border-t border-line bg-surface">
      <Container className="py-14 lg:py-16">
        <div className="grid gap-10 lg:grid-cols-[1.5fr_repeat(3,1fr)]">
          <div className="max-w-sm">
            <Link href="/" className="inline-flex items-center gap-2.5 focus-ring rounded-lg">
              <BrandMark className="h-8 w-8 shrink-0" />
              <span className="font-display text-lg font-bold tracking-[-0.02em] text-ink">
                Kursingo
              </span>
            </Link>
            <p className="mt-4 text-sm leading-relaxed text-ink-secondary">
              Nowoczesna platforma do odkrywania, rezerwowania i zarządzania zajęciami,
              kursami oraz warsztatami — stacjonarnie i online.
            </p>
            <div className="mt-5 inline-flex items-center gap-2 rounded-full border border-line bg-canvas px-3 py-1.5 text-xs font-medium text-ink-secondary">
              <IconGlobe className="h-3.5 w-3.5 text-ink-muted" />
              <span>PL · PLN</span>
            </div>
          </div>

          <div>
            <h3 className="text-xs font-semibold uppercase tracking-[0.08em] text-ink">
              Odkrywaj
            </h3>
            <ul className="mt-4 space-y-2.5 text-sm text-ink-secondary">
              {DISCOVER_LINKS.map((item) => (
                <li key={item.label}>
                  <Link href={item.href} className="transition-colors hover:text-brand-600">
                    {item.label}
                  </Link>
                </li>
              ))}
            </ul>
          </div>

          <div>
            <h3 className="text-xs font-semibold uppercase tracking-[0.08em] text-ink">
              Dla organizatorów
            </h3>
            <ul className="mt-4 space-y-2.5 text-sm text-ink-secondary">
              {ORGANIZER_LINKS.map((item) => (
                <li key={item.label}>
                  <Link
                    href={item.href}
                    className="transition-colors hover:text-brand-600"
                  >
                    {item.label}
                  </Link>
                </li>
              ))}
            </ul>
          </div>

          <div>
            <h3 className="text-xs font-semibold uppercase tracking-[0.08em] text-ink">
              Platforma
            </h3>
            <ul className="mt-4 space-y-2.5 text-sm text-ink-secondary">
              {PLATFORM_LINKS.map((item) => (
                <li key={item.label}>
                  <Link href={item.href} className="transition-colors hover:text-brand-600">
                    {item.label}
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        </div>

        <div className="mt-12 flex flex-col gap-3 border-t border-line pt-6 text-xs text-ink-muted sm:flex-row sm:items-center sm:justify-between">
          <p>© 2026 Kursingo. Wszelkie prawa zastrzeżone.</p>
          <p>Zajęcia, kursy i warsztaty — stacjonarnie i online.</p>
        </div>
      </Container>
    </footer>
  );
}
