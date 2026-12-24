'use client';

import Link from 'next/link';

import { BrandMark, IconGlobe } from '@/components/design-system/icons';
import { Container } from '@/components/design-system/Layout';
import { useLanguage } from '@/providers/LanguageProvider';

type DiscoverLink =
  | 'footer.allActivities'
  | 'footer.sports'
  | 'footer.languages'
  | 'footer.music';
type OrganizerLink =
  | 'footer.becomeOrganizer'
  | 'footer.steps'
  | 'footer.tools'
  | 'footer.organizerPanel';
type PlatformLink =
  | 'footer.howItWorks'
  | 'footer.categories'
  | 'footer.parents'
  | 'footer.privacy';

const DISCOVER_LINKS: Array<{ label: DiscoverLink; href: string }> = [
  { label: 'footer.allActivities', href: '/szukaj' },
  { label: 'footer.sports', href: '/szukaj?category=sport' },
  { label: 'footer.languages', href: '/szukaj?category=languages' },
  { label: 'footer.music', href: '/szukaj?category=music' },
];

const ORGANIZER_LINKS: Array<{ label: OrganizerLink; href: string }> = [
  { label: 'footer.becomeOrganizer', href: '/dla-organizatorow' },
  { label: 'footer.steps', href: '/dla-organizatorow#jak-to-dziala' },
  { label: 'footer.tools', href: '/dla-organizatorow#narzedzia' },
  { label: 'footer.organizerPanel', href: '/organizer' },
];

const PLATFORM_LINKS: Array<{ label: PlatformLink; href: string }> = [
  { label: 'footer.howItWorks', href: '/#jak-to-dziala' },
  { label: 'footer.categories', href: '/#kategorie' },
  { label: 'footer.parents', href: '/#korzysci' },
  { label: 'footer.privacy', href: '/#korzysci' },
];

export function Footer() {
  const { t, language } = useLanguage();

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
              {t('footer.description')}
            </p>
            <div className="mt-5 inline-flex items-center gap-2 rounded-full border border-line bg-canvas px-3 py-1.5 text-xs font-medium text-ink-secondary">
              <IconGlobe className="h-3.5 w-3.5 text-ink-muted" />
              <span>{language.toUpperCase()} · PLN</span>
            </div>
          </div>

          <div>
            <h3 className="text-xs font-semibold uppercase tracking-[0.08em] text-ink">
              {t('footer.discover')}
            </h3>
            <ul className="mt-4 space-y-2.5 text-sm text-ink-secondary">
              {DISCOVER_LINKS.map((item) => (
                <li key={item.label}>
                  <Link href={item.href} className="transition-colors hover:text-brand-600">
                    {t(item.label)}
                  </Link>
                </li>
              ))}
            </ul>
          </div>

          <div>
            <h3 className="text-xs font-semibold uppercase tracking-[0.08em] text-ink">
              {t('footer.forOrganizers')}
            </h3>
            <ul className="mt-4 space-y-2.5 text-sm text-ink-secondary">
              {ORGANIZER_LINKS.map((item) => (
                <li key={item.label}>
                  <Link
                    href={item.href}
                    className="transition-colors hover:text-brand-600"
                  >
                    {t(item.label)}
                  </Link>
                </li>
              ))}
            </ul>
          </div>

          <div>
            <h3 className="text-xs font-semibold uppercase tracking-[0.08em] text-ink">
              {t('footer.platform')}
            </h3>
            <ul className="mt-4 space-y-2.5 text-sm text-ink-secondary">
              {PLATFORM_LINKS.map((item) => (
                <li key={item.label}>
                  <Link href={item.href} className="transition-colors hover:text-brand-600">
                    {t(item.label)}
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        </div>

        <div className="mt-12 flex flex-col gap-3 border-t border-line pt-6 text-xs text-ink-muted sm:flex-row sm:items-center sm:justify-between">
          <p>© 2026 Kursingo. {t('footer.rights')}</p>
          <p>{t('footer.tagline')}</p>
        </div>
      </Container>
    </footer>
  );
}
