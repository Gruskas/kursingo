'use client';

import Link from 'next/link';

import { LanguageToggle } from '@/components/LanguageToggle';
import { BrandMark } from '@/components/design-system/icons';
import { Container } from '@/components/design-system/Layout';
import { useLocale } from '@/providers/LocaleProvider';

export function Footer() {
  const { tr } = useLocale();

  const discoverLinks: Array<{ label: string; href: string }> = [
    { label: tr('Wszystkie zajęcia', 'All activities'), href: '/szukaj' },
    { label: tr('Sport i ruch', 'Sports & movement'), href: '/szukaj?category=sport' },
    { label: tr('Języki obce', 'Foreign languages'), href: '/szukaj?category=languages' },
    { label: tr('Muzyka i taniec', 'Music & dance'), href: '/szukaj?category=music' },
  ];

  const organizerLinks: Array<{ label: string; href: string }> = [
    { label: tr('Jak zostać organizatorem', 'Become an organizer'), href: '/dla-organizatorow' },
    { label: tr('Jak to działa krok po kroku', 'How it works step by step'), href: '/dla-organizatorow#jak-to-dziala' },
    { label: tr('Narzędzia i grupy', 'Tools & groups'), href: '/dla-organizatorow#narzedzia' },
    { label: tr('Panel organizatora', 'Organizer studio'), href: '/organizer' },
  ];

  const platformLinks: Array<{ label: string; href: string }> = [
    { label: tr('Jak to działa', 'How it works'), href: '/#jak-to-dziala' },
    { label: tr('Kategorie zajęć', 'Activity categories'), href: '/#kategorie' },
    { label: tr('Dla rodziców', 'For parents'), href: '/#korzysci' },
    { label: tr('Bezpieczeństwo i prywatność', 'Safety & privacy'), href: '/#korzysci' },
  ];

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
              {tr(
                'Nowoczesna platforma do odkrywania, rezerwowania i zarządzania zajęciami, kursami oraz warsztatami — stacjonarnie i online.',
                'A modern platform for discovering, booking, and managing classes, courses, and workshops — in person and online.',
              )}
            </p>
            <div className="mt-5">
              <LanguageToggle variant="footer" />
            </div>
          </div>

          <div>
            <h3 className="text-xs font-semibold uppercase tracking-[0.08em] text-ink">
              {tr('Odkrywaj', 'Discover')}
            </h3>
            <ul className="mt-4 space-y-2.5 text-sm text-ink-secondary">
              {discoverLinks.map((item) => (
                <li key={item.href}>
                  <Link href={item.href} className="transition-colors hover:text-brand-600">
                    {item.label}
                  </Link>
                </li>
              ))}
            </ul>
          </div>

          <div>
            <h3 className="text-xs font-semibold uppercase tracking-[0.08em] text-ink">
              {tr('Dla organizatorów', 'For organizers')}
            </h3>
            <ul className="mt-4 space-y-2.5 text-sm text-ink-secondary">
              {organizerLinks.map((item) => (
                <li key={item.href}>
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
              {tr('Platforma', 'Platform')}
            </h3>
            <ul className="mt-4 space-y-2.5 text-sm text-ink-secondary">
              {platformLinks.map((item) => (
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
          <p>{tr('© 2026 Kursingo. Wszelkie prawa zastrzeżone.', '© 2026 Kursingo. All rights reserved.')}</p>
          <p>
            {tr(
              'Zajęcia, kursy i warsztaty — stacjonarnie i online.',
              'Classes, courses, and workshops — in person and online.',
            )}
          </p>
        </div>
      </Container>
    </footer>
  );
}
