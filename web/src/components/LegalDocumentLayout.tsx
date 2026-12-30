'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';

import { Footer } from '@/components/Footer';
import { Navbar } from '@/components/Navbar';
import { Badge } from '@/components/design-system/Badge';
import { Card } from '@/components/design-system/Card';
import { Container } from '@/components/design-system/Layout';
import { useLocale } from '@/providers/LocaleProvider';

export interface LegalSection {
  id: string;
  headingPl: string;
  headingEn: string;
  paragraphsPl: string[];
  paragraphsEn: string[];
}

export function LegalDocumentLayout({
  badgePl,
  badgeEn,
  titlePl,
  titleEn,
  leadPl,
  leadEn,
  updatedDate,
  sections,
}: {
  badgePl: string;
  badgeEn: string;
  titlePl: string;
  titleEn: string;
  leadPl: string;
  leadEn: string;
  updatedDate: string;
  sections: LegalSection[];
}) {
  const { locale, tr } = useLocale();
  const pathname = usePathname();

  const legalNav = [
    { href: '/regulamin', label: tr('Regulamin', 'Terms of Service') },
    {
      href: '/polityka-prywatnosci',
      label: tr('Polityka prywatności i RODO', 'Privacy Policy & GDPR'),
    },
    {
      href: '/polityka-zwrotow',
      label: tr('Polityka anulacji i zwrotów', 'Cancellation & Refunds'),
    },
  ];

  return (
    <div className="min-h-screen flex flex-col bg-canvas">
      <Navbar />
      <main className="flex-1 py-8 sm:py-12">
        <Container>
          <div className="mx-auto max-w-4xl space-y-6">
            <div className="space-y-3">
              <div className="flex flex-wrap items-center gap-2">
                <Badge tone="brand">{locale === 'en' ? badgeEn : badgePl}</Badge>
                <span className="text-xs text-ink-muted">
                  {tr('Ostatnia aktualizacja:', 'Last updated:')} {updatedDate}
                </span>
              </div>
              <h1 className="font-display text-3xl font-bold tracking-[-0.025em] text-ink sm:text-4xl">
                {locale === 'en' ? titleEn : titlePl}
              </h1>
              <p className="max-w-2xl text-sm leading-relaxed text-ink-secondary sm:text-base">
                {locale === 'en' ? leadEn : leadPl}
              </p>
            </div>

            <nav
              aria-label={tr('Dokumenty prawne', 'Legal documents')}
              className="flex flex-wrap gap-2"
            >
              {legalNav.map((item) => {
                const active = pathname === item.href;
                return (
                  <Link
                    key={item.href}
                    href={item.href}
                    className={`rounded-full border px-3.5 py-1.5 text-xs font-semibold transition-colors focus-ring ${
                      active
                        ? 'border-brand-500 bg-brand-500 text-white'
                        : 'border-line bg-surface text-ink-secondary hover:border-brand-300 hover:text-ink'
                    }`}
                  >
                    {item.label}
                  </Link>
                );
              })}
            </nav>

            <div className="grid gap-6 lg:grid-cols-[15rem_minmax(0,1fr)] lg:items-start">
              <Card padding="sm" className="lg:sticky lg:top-20">
                <p className="px-2 pb-2 text-[11px] font-semibold uppercase tracking-[0.08em] text-ink-muted">
                  {tr('Spis treści', 'Contents')}
                </p>
                <ul className="space-y-1 text-xs">
                  {sections.map((section, idx) => (
                    <li key={section.id}>
                      <a
                        href={`#${section.id}`}
                        className="block rounded-lg px-2 py-1.5 text-ink-secondary transition-colors hover:bg-surface-subtle hover:text-ink"
                      >
                        {idx + 1}. {locale === 'en' ? section.headingEn : section.headingPl}
                      </a>
                    </li>
                  ))}
                </ul>
              </Card>

              <Card padding="lg" className="space-y-8">
                {sections.map((section, idx) => {
                  const paragraphs =
                    locale === 'en' ? section.paragraphsEn : section.paragraphsPl;
                  return (
                    <section key={section.id} id={section.id} className="scroll-mt-24 space-y-3">
                      <h2 className="font-display text-lg font-bold tracking-[-0.015em] text-ink">
                        {idx + 1}. {locale === 'en' ? section.headingEn : section.headingPl}
                      </h2>
                      <div className="space-y-2.5 text-sm leading-relaxed text-ink-secondary">
                        {paragraphs.map((text, pIdx) => (
                          <p key={pIdx}>{text}</p>
                        ))}
                      </div>
                    </section>
                  );
                })}
              </Card>
            </div>
          </div>
        </Container>
      </main>
      <Footer />
    </div>
  );
}
