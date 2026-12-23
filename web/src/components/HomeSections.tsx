'use client';

import { useMemo, useState, type CSSProperties } from 'react';
import Link from 'next/link';

import { LiveActivityCard } from '@/components/LiveActivityCard';
import { Badge } from '@/components/design-system/Badge';
import { LinkButton, composeButtonClasses } from '@/components/design-system/Button';
import { Card } from '@/components/design-system/Card';
import {
  IconActivity,
  IconArrowRight,
  IconCalendar,
  IconCheckCircle,
  IconCode,
  IconDumbbell,
  IconGlobe,
  IconGrid,
  IconLayers,
  IconMusic,
  IconPalette,
  IconSearch,
  IconShieldCheck,
  IconUsers,
  IconUtensils,
} from '@/components/design-system/icons';
import { Section, SectionHeading } from '@/components/design-system/Layout';
import { formatAgeRangeOr, resultsCountLabel } from '@/lib/format';
import type { ActivitySummary, CategorySummary } from '@/lib/types';
import { useAuth } from '@/providers/AuthProvider';

function renderCategoryIcon(iconKey: string) {
  switch (iconKey) {
    case 'dumbbell':
    case 'sport':
      return <IconDumbbell className="h-5 w-5" />;
    case 'globe':
    case 'languages':
      return <IconGlobe className="h-5 w-5" />;
    case 'music':
      return <IconMusic className="h-5 w-5" />;
    case 'activity':
    case 'dance':
      return <IconActivity className="h-5 w-5" />;
    case 'palette':
    case 'art':
      return <IconPalette className="h-5 w-5" />;
    case 'code':
    case 'coding':
      return <IconCode className="h-5 w-5" />;
    case 'utensils':
    case 'cooking':
      return <IconUtensils className="h-5 w-5" />;
    default:
      return <IconGrid className="h-5 w-5" />;
  }
}

function revealStyle(delayMs: number): CSSProperties {
  return { '--reveal-delay': `${delayMs}ms` } as CSSProperties;
}

export function CategoriesSection({
  categories,
  loading,
}: {
  categories: CategorySummary[];
  loading: boolean;
}) {
  return (
    <Section id="kategorie" surface="canvas" className="home-section-canvas">
      <div
        data-scroll-reveal=""
        className="scroll-reveal flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between"
      >
        <SectionHeading
          eyebrow="Kategorie"
          title="Popularne kategorie zajęć"
          subtitle="Wybierz obszar, który najbardziej pasuje do Twoich celów lub zainteresowań dziecka."
        />
        <Link
          href="/szukaj"
          className="inline-flex items-center gap-1.5 text-sm font-medium text-brand-600 hover:text-brand-700 transition-colors shrink-0"
        >
          Przeglądaj wszystkie zajęcia
          <IconArrowRight className="h-4 w-4" />
        </Link>
      </div>

      {loading ? (
        <div className="mt-10 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {Array.from({ length: 8 }, (_, idx) => (
            <div
              key={idx}
              className="h-36 animate-pulse rounded-[var(--radius-card)] border border-line bg-surface"
            />
          ))}
        </div>
      ) : (
        <div className="mt-10 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {categories.map((cat) => (
            <Link
              key={cat.slug}
              href={`/szukaj?category=${cat.slug}`}
              className="group focus-ring rounded-[var(--radius-card)]"
            >
              <Card padding="md" interactive className="h-full">
                <div className="flex items-start justify-between gap-3">
                  <span className="inline-flex h-11 w-11 items-center justify-center rounded-[var(--radius-control)] bg-brand-100 text-brand-600 transition-colors group-hover:bg-brand-500 group-hover:text-white">
                    {renderCategoryIcon(cat.icon_key)}
                  </span>
                  <span className="text-xs font-semibold text-ink-muted tabular-nums">
                    {resultsCountLabel(cat.activity_count)}
                  </span>
                </div>
                <h3 className="mt-4 font-display text-base font-semibold text-ink group-hover:text-brand-600 transition-colors">
                  {cat.name}
                </h3>
                {cat.description ? (
                  <p className="mt-1 text-xs leading-relaxed text-ink-secondary">
                    {cat.description}
                  </p>
                ) : null}
              </Card>
            </Link>
          ))}

          <Link
            href="/szukaj"
            className="group focus-ring rounded-[var(--radius-card)]"
          >
            <Card
              padding="md"
              interactive
              className="h-full border-brand-200/80 bg-brand-50/50 dark:border-brand-500/30 dark:bg-brand-500/10"
            >
              <div className="flex items-start justify-between gap-3">
                <span className="inline-flex h-11 w-11 items-center justify-center rounded-[var(--radius-control)] bg-brand-500 text-white transition-transform duration-150 group-hover:scale-105">
                  <IconSearch className="h-5 w-5" />
                </span>
                <IconArrowRight className="h-4 w-4 text-brand-600 transition-transform duration-150 group-hover:translate-x-0.5" />
              </div>
              <h3 className="mt-4 font-display text-base font-semibold text-brand-700 dark:text-brand-800">
                Wszystkie zajęcia
              </h3>
              <p className="mt-1 text-xs leading-relaxed text-ink-secondary">
                Przeglądaj pełny katalog — filtruj po mieście, wieku i cenie
              </p>
            </Card>
          </Link>
        </div>
      )}
    </Section>
  );
}

export function FeaturedSection({
  activities,
  loading,
}: {
  activities: ActivitySummary[];
  loading: boolean;
}) {
  const featured = useMemo(() => {
    const marked = activities.filter((item) => item.is_featured);
    return (marked.length > 0 ? marked : activities).slice(0, 3);
  }, [activities]);

  return (
    <Section
      id="wyroznione"
      surface="white"
      className="home-section-surface border-y border-line"
    >
      <div
        data-scroll-reveal=""
        className="scroll-reveal flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between"
      >
        <SectionHeading
          eyebrow="Wybrane dla Ciebie"
          title="Wyróżnione zajęcia"
          subtitle="Sprawdzone oferty z przejrzystymi grupami, terminami i ceną."
        />
        <Link
          href="/szukaj"
          className="inline-flex items-center gap-1.5 text-sm font-medium text-brand-600 hover:text-brand-700 transition-colors shrink-0"
        >
          Zobacz cały katalog
          <IconArrowRight className="h-4 w-4" />
        </Link>
      </div>

      {loading ? (
        <div className="mt-10 grid grid-cols-1 gap-6 md:grid-cols-2 lg:grid-cols-3">
          {[1, 2, 3].map((k) => (
            <div
              key={k}
              className="h-[24rem] animate-pulse rounded-[var(--radius-card)] border border-line bg-surface-subtle"
            />
          ))}
        </div>
      ) : featured.length === 0 ? (
        <Card padding="lg" className="mt-10 text-center">
          <p className="font-display text-base font-semibold text-ink">
            Brak opublikowanych zajęć
          </p>
          <p className="mt-1 text-sm text-ink-secondary">
            Gdy organizatorzy opublikują pierwsze oferty, pojawią się tutaj automatycznie.
          </p>
          <div className="mt-5 flex justify-center">
            <LinkButton href="/organizer" variant="primary" size="sm">
              Dodaj pierwsze zajęcia
            </LinkButton>
          </div>
        </Card>
      ) : (
        <div className="mt-10 grid grid-cols-1 gap-6 md:grid-cols-2 lg:grid-cols-3">
          {featured.map((item) => (
            <div key={item.id} className="h-full">
              <LiveActivityCard activity={item} />
            </div>
          ))}
        </div>
      )}
    </Section>
  );
}

export function RecommendedSection({
  activities,
  loading,
}: {
  activities: ActivitySummary[];
  loading: boolean;
}) {
  const recommended = useMemo(() => {
    const featuredIds = new Set(
      (activities.some((a) => a.is_featured)
        ? activities.filter((a) => a.is_featured)
        : activities
      )
        .slice(0, 3)
        .map((a) => a.id),
    );
    return activities.filter((item) => !featuredIds.has(item.id)).slice(0, 3);
  }, [activities]);

  if (!loading && recommended.length === 0) return null;

  return (
    <Section id="polecane" surface="canvas" className="home-section-canvas">
      <div data-scroll-reveal="" className="scroll-reveal">
        <SectionHeading
          eyebrow="Rekomendacje"
          title="Polecane zajęcia i warsztaty"
          subtitle="Małe grupy, sprawdzeni instruktorzy i czytelny harmonogram — stacjonarnie oraz online."
        />
      </div>

      {loading ? (
        <div className="mt-10 grid grid-cols-1 gap-6 md:grid-cols-2 lg:grid-cols-3">
          {[1, 2, 3].map((k) => (
            <div
              key={k}
              className="h-[24rem] animate-pulse rounded-[var(--radius-card)] border border-line bg-surface-subtle"
            />
          ))}
        </div>
      ) : (
        <div className="mt-10 grid grid-cols-1 gap-6 md:grid-cols-2 lg:grid-cols-3">
          {recommended.map((item) => (
            <div key={item.id} className="h-full">
              <LiveActivityCard activity={item} />
            </div>
          ))}
        </div>
      )}
    </Section>
  );
}

export function NearbySection({
  activities,
  availableCities,
  loading,
}: {
  activities: ActivitySummary[];
  availableCities: string[];
  loading: boolean;
}) {
  const [selectedCity, setSelectedCity] = useState('Wszystkie');

  const hasOnline = useMemo(
    () =>
      activities.some(
        (item) => item.delivery_mode === 'online' || item.delivery_mode === 'hybrid',
      ),
    [activities],
  );

  const cityTabs = useMemo(() => {
    const list = ['Wszystkie', ...availableCities];
    if (hasOnline) list.push('Online');
    return list;
  }, [availableCities, hasOnline]);

  const activeCity = cityTabs.includes(selectedCity) ? selectedCity : 'Wszystkie';

  const filtered = useMemo(() => {
    if (activeCity === 'Wszystkie') return activities.slice(0, 6);
    if (activeCity === 'Online') {
      return activities
        .filter(
          (item) => item.delivery_mode === 'online' || item.delivery_mode === 'hybrid',
        )
        .slice(0, 6);
    }
    return activities
      .filter((item) => item.city?.toLowerCase() === activeCity.toLowerCase())
      .slice(0, 6);
  }, [activities, activeCity]);

  if (!loading && activities.length === 0) return null;

  return (
    <Section id="w-okolicy" surface="white" className="home-section-surface border-y border-line">
      <div
        data-scroll-reveal=""
        className="scroll-reveal flex flex-col gap-6 lg:flex-row lg:items-end lg:justify-between"
      >
        <SectionHeading
          eyebrow="Blisko Ciebie"
          title="Popularne w Twojej okolicy"
          subtitle="Przełącz miasto, aby od razu zobaczyć dostępne zajęcia lokalne lub online."
        />

        <div className="flex flex-wrap gap-2" role="tablist" aria-label="Filtr miasta">
          {cityTabs.map((city) => {
            const isActive = activeCity === city;
            return (
              <button
                key={city}
                type="button"
                role="tab"
                aria-selected={isActive}
                onClick={() => setSelectedCity(city)}
                className={
                  isActive
                    ? 'rounded-full bg-brand-500 px-3.5 py-1.5 text-xs font-medium text-white shadow-xs transition-colors cursor-pointer focus-ring'
                    : 'rounded-full border border-line bg-canvas px-3.5 py-1.5 text-xs font-medium text-ink-secondary transition-colors hover:border-brand-300 hover:text-ink cursor-pointer focus-ring'
                }
              >
                {city}
              </button>
            );
          })}
        </div>
      </div>

      {loading ? (
        <div className="mt-10 grid grid-cols-1 gap-6 md:grid-cols-2 lg:grid-cols-3">
          {[1, 2, 3].map((k) => (
            <div
              key={k}
              className="h-[24rem] animate-pulse rounded-[var(--radius-card)] border border-line bg-surface-subtle"
            />
          ))}
        </div>
      ) : filtered.length === 0 ? (
        <Card padding="md" className="mt-10 text-center">
          <p className="text-sm text-ink-secondary">
            Brak zajęć w wybranej lokalizacji.
          </p>
        </Card>
      ) : (
        <div className="mt-10 grid grid-cols-1 gap-6 md:grid-cols-2 lg:grid-cols-3">
          {filtered.map((item) => (
            <div key={item.id} className="h-full">
              <LiveActivityCard activity={item} />
            </div>
          ))}
        </div>
      )}
    </Section>
  );
}

const HOW_STEPS = [
  {
    number: '01',
    title: 'Odkryj zajęcia',
    body: 'Przeszukuj kursy, lekcje indywidualne i warsztaty według kategorii, wieku, miasta lub zajęć online.',
  },
  {
    number: '02',
    title: 'Wybierz grupę i termin',
    body: 'Sprawdź harmonogram, wolne miejsca, poziom zaawansowania i jasne zasady uczestnictwa przed zapisem.',
  },
  {
    number: '03',
    title: 'Zapisz się i zarządzaj wszystkim',
    body: 'Wszystkie rezerwacje, przypomnienia i informacje od organizatora będą dostępne w jednym panelu.',
  },
];

export function HowItWorksSection() {
  return (
    <Section id="jak-to-dziala" surface="tint" className="home-section-tint">
      <div data-scroll-reveal="" className="scroll-reveal">
        <SectionHeading
          eyebrow="Jak to działa"
          title="Od pomysłu do pierwszych zajęć w trzech krokach"
          subtitle="Zapis na zajęcia trwa minutę — bez telefonów i rozrzuconych wiadomości."
          align="center"
        />
      </div>

      <div className="mt-12 grid grid-cols-1 gap-6 md:grid-cols-3">
        {HOW_STEPS.map((step, idx) => (
          <div key={step.number} data-scroll-reveal="" style={revealStyle(idx * 80)} className="scroll-reveal h-full">
            <Card padding="lg" className="relative h-full border-brand-200/70">
              <span className="font-display text-sm font-bold text-brand-500 tabular-nums">
                {step.number}
              </span>
              <h3 className="mt-3 font-display text-lg font-semibold text-ink">
                {step.title}
              </h3>
              <p className="mt-2 text-sm leading-relaxed text-ink-secondary">{step.body}</p>
            </Card>
          </div>
        ))}
      </div>
    </Section>
  );
}

const PARTICIPANT_POINTS = [
  'Wiarygodne informacje o wieku, poziomie i wielkości grupy',
  'Przejrzysty podział na zajęcia stacjonarne i online',
  'Wygodne zarządzanie zapisami dla siebie i dzieci w jednym miejscu',
  'Czytelne zasady rezygnacji i bezpośredni kontakt z organizatorem',
];

const ORGANIZER_POINTS = [
  'Tworzenie zajęć, cyklicznych grup i limitów miejsc w kilku kliknięciach',
  'Przejrzyste listy uczestników oraz wygodne zarządzanie terminami',
  'Dotarcie do lokalnych rodziców, uczniów i dorosłych szukających zajęć',
  'Dedykowane czaty grupowe i szybki kontakt z zapisanymi uczestnikami',
];

export function BenefitsSection({ activities }: { activities: ActivitySummary[] }) {
  const { isLoggedIn } = useAuth();
  const sampleFirst = activities[0] ?? null;
  const sampleSecond = activities[1] ?? null;

  return (
    <Section id="korzysci" surface="white" className="home-section-surface">
      <div className="grid gap-12 lg:grid-cols-2 lg:items-center lg:gap-16">
        <div data-scroll-reveal="" className="scroll-reveal">
          <p className="text-xs font-semibold uppercase tracking-[0.08em] text-brand-600">
            Dla uczestników i rodziców
          </p>
          <h2 className="mt-2.5 font-display text-2xl font-semibold tracking-[-0.02em] text-ink sm:text-3xl">
            Mniej szukania, więcej spokoju w tygodniu
          </h2>
          <p className="mt-3 text-base leading-relaxed text-ink-secondary">
            Zaprojektowane z myślą o rodzinach i dorosłych, którzy cenią czas,
            przejrzystość i bezpieczeństwo danych.
          </p>

          <ul className="mt-6 space-y-3.5">
            {PARTICIPANT_POINTS.map((point) => (
              <li key={point} className="flex items-start gap-3 text-sm text-ink-secondary">
                <span className="mt-0.5 text-brand-500">
                  <IconCheckCircle className="h-5 w-5" />
                </span>
                <span>{point}</span>
              </li>
            ))}
          </ul>
        </div>

        <div data-scroll-reveal="" style={revealStyle(100)} className="scroll-reveal">
          <Card padding="lg" className="bg-canvas border-line">
            <div className="flex items-center justify-between border-b border-line pb-4">
              <div>
                <p className="text-xs font-medium text-ink-muted">Podgląd harmonogramu</p>
                <p className="mt-0.5 font-display text-base font-semibold text-ink">
                  Najbliższe zajęcia
                </p>
              </div>
              <Badge tone="brand">Ten tydzień</Badge>
            </div>
            <div className="mt-4 space-y-3">
              {sampleFirst ? (
                <Link
                  href={`/zajecia/${sampleFirst.slug}`}
                  className="flex items-center justify-between gap-3 rounded-[var(--radius-control)] border border-line bg-surface p-3.5 transition-colors hover:border-brand-300"
                >
                  <div className="flex min-w-0 items-center gap-3">
                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[var(--radius-control)] bg-brand-100 text-brand-600">
                      <IconCalendar className="h-4 w-4" />
                    </span>
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold text-ink">
                        {sampleFirst.title}
                      </p>
                      <p className="truncate text-xs text-ink-muted">
                        {sampleFirst.next_schedule_label ?? sampleFirst.organizer_name}
                      </p>
                    </div>
                  </div>
                  <Badge tone="success">Dostępne</Badge>
                </Link>
              ) : null}
              {sampleSecond ? (
                <Link
                  href={`/zajecia/${sampleSecond.slug}`}
                  className="flex items-center justify-between gap-3 rounded-[var(--radius-control)] border border-line bg-surface p-3.5 transition-colors hover:border-brand-300"
                >
                  <div className="flex min-w-0 items-center gap-3">
                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[var(--radius-control)] bg-brand-100 text-brand-600">
                      <IconUsers className="h-4 w-4" />
                    </span>
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold text-ink">
                        {sampleSecond.title}
                      </p>
                      <p className="truncate text-xs text-ink-muted">
                        {sampleSecond.next_schedule_label ?? sampleSecond.organizer_name}
                      </p>
                    </div>
                  </div>
                  <Badge tone="neutral">
                    {formatAgeRangeOr(sampleSecond.min_age_years, sampleSecond.max_age_years)}
                  </Badge>
                </Link>
              ) : null}
              <div className="flex items-center justify-between gap-3 rounded-[var(--radius-control)] border border-line bg-surface p-3.5">
                <div className="flex items-center gap-3">
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[var(--radius-control)] bg-brand-100 text-brand-600">
                    <IconShieldCheck className="h-4 w-4" />
                  </span>
                  <div>
                    <p className="text-sm font-semibold text-ink">Bezpieczeństwo i prywatność</p>
                    <p className="text-xs text-ink-muted">Osobne profile opiekuna i uczestnika</p>
                  </div>
                </div>
                <Badge tone="outline">Konto</Badge>
              </div>
            </div>
          </Card>
        </div>
      </div>

      <div
        id="dla-organizatorow"
        className="mt-20 grid gap-12 border-t border-line pt-20 lg:grid-cols-2 lg:items-center lg:gap-16"
      >
        <div data-scroll-reveal="" className="scroll-reveal order-2 lg:order-1">
          <Card
            padding="lg"
            className="bg-[#191827] text-white border-[#191827] dark:bg-[#19172c] dark:border-brand-400/25"
          >
            <div className="flex items-center justify-between gap-4 border-b border-white/10 pb-5">
              <div>
                <p className="text-xs font-medium text-white/60">Panel organizatora</p>
                <p className="mt-1 font-display text-2xl font-bold tracking-tight">
                  Wszystko pod kontrolą
                </p>
              </div>
              <span className="inline-flex h-11 w-11 items-center justify-center rounded-[var(--radius-control)] bg-brand-500/25 text-brand-300 dark:text-brand-400">
                <IconLayers className="h-5 w-5" />
              </span>
            </div>
            <p className="mt-4 text-sm leading-relaxed text-white/75">
              Publikuj oferty, zarządzaj harmonogramem grup i komunikuj się z
              uczestnikami z jednego, przejrzystego panelu — bez zbędnych formalności.
            </p>
            <div className="mt-6 grid grid-cols-2 gap-3 text-xs">
              <div className="rounded-[var(--radius-control)] border border-white/10 bg-white/5 p-3.5">
                <p className="font-semibold text-white">Grupy i limity</p>
                <p className="mt-1 text-white/60">Cykliczne harmonogramy</p>
              </div>
              <div className="rounded-[var(--radius-control)] border border-white/10 bg-white/5 p-3.5">
                <p className="font-semibold text-white">Lista zapisów</p>
                <p className="mt-1 text-white/60">Eksport i czaty grup</p>
              </div>
            </div>
          </Card>
        </div>

        <div data-scroll-reveal="" style={revealStyle(100)} className="scroll-reveal order-1 lg:order-2">
          <p className="text-xs font-semibold uppercase tracking-[0.08em] text-brand-600">
            Dla organizatorów i instruktorów
          </p>
          <h2 className="mt-2.5 font-display text-2xl font-semibold tracking-[-0.02em] text-ink sm:text-3xl">
            Jedno narzędzie do promocji i prowadzenia grup
          </h2>
          <p className="mt-3 text-base leading-relaxed text-ink-secondary">
            Niezależnie od tego, czy prowadzisz szkołę tańca, klub sportowy, pracownię
            czy lekcje indywidualne — Kursingo porządkuje zapisy i obecność.
          </p>

          <ul className="mt-6 space-y-3.5">
            {ORGANIZER_POINTS.map((point) => (
              <li key={point} className="flex items-start gap-3 text-sm text-ink-secondary">
                <span className="mt-0.5 text-brand-500">
                  <IconCheckCircle className="h-5 w-5" />
                </span>
                <span>{point}</span>
              </li>
            ))}
          </ul>

          <div className="mt-8 flex flex-wrap gap-3">
            <Link
              href={isLoggedIn ? '/konto#profil' : '/rejestracja'}
              className={composeButtonClasses('primary', 'lg', false)}
            >
              Dołącz jako organizator
              <IconArrowRight className="h-4 w-4" />
            </Link>
          </div>
        </div>
      </div>
    </Section>
  );
}

export function CtaSection() {
  return (
    <Section surface="canvas" className="home-section-canvas">
      <div
        data-scroll-reveal=""
        className="scroll-reveal relative overflow-hidden rounded-[var(--radius-panel)] border border-brand-200 bg-brand-100/90 backdrop-blur-sm px-6 py-12 text-center sm:px-12 sm:py-16"
      >
        <div
          aria-hidden="true"
          data-parallax-el=""
          data-parallax-speed="0.22"
          data-parallax-x="-0.03"
          className="parallax-el pointer-events-none absolute -right-24 -top-24 h-64 w-64 rounded-full bg-brand-500/15 blur-2xl"
        />
        <div
          aria-hidden="true"
          data-parallax-el=""
          data-parallax-speed="-0.18"
          data-parallax-x="0.03"
          className="parallax-el pointer-events-none absolute -bottom-24 -left-24 h-64 w-64 rounded-full bg-brand-600/12 blur-2xl"
        />

        <div className="relative mx-auto max-w-3xl">
          <h2 className="font-display text-2xl font-bold tracking-[-0.02em] text-ink sm:text-3xl lg:text-4xl">
            Gotowy na nowe zajęcia lub nowych uczestników?
          </h2>
          <p className="mt-3.5 text-base leading-relaxed text-ink-secondary">
            Przeglądaj dostępne zajęcia w Twoim mieście i online albo załóż konto
            organizatora i zacznij przyjmować zapisy.
          </p>
          <div className="mt-8 flex flex-col justify-center gap-3 sm:flex-row">
            <Link
              href="/szukaj"
              className={composeButtonClasses('primary', 'lg', false)}
            >
              Przeglądaj zajęcia
              <IconArrowRight className="h-4 w-4" />
            </Link>
            <a href="#dla-organizatorow" className={composeButtonClasses('secondary', 'lg', false)}>
              Poznaj ofertę dla organizatorów
            </a>
          </div>
        </div>
      </div>
    </Section>
  );
}
