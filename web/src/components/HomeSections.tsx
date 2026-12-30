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
  IconBriefcase,
  IconCalendar,
  IconCheckCircle,
  IconCode,
  IconDumbbell,
  IconGlobe,
  IconGrid,
  IconMusic,
  IconPalette,
  IconSearch,
  IconShieldCheck,
  IconUsers,
  IconUtensils,
} from '@/components/design-system/icons';
import { Section, SectionHeading } from '@/components/design-system/Layout';
import {
  formatAgeRangeOr,
  formatScheduleLabel,
  resultsCountLabel,
} from '@/lib/format';
import { translateCategoryDescription, translateCategoryName } from '@/lib/i18n';
import type { ActivitySummary, CategorySummary } from '@/lib/types';
import { useAuth } from '@/providers/AuthProvider';
import { useLocale } from '@/providers/LocaleProvider';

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
  const { locale, tr } = useLocale();

  return (
    <Section id="kategorie" surface="canvas" className="home-section-canvas">
      <div
        data-scroll-reveal=""
        className="scroll-reveal flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between"
      >
        <SectionHeading
          eyebrow={tr('Kategorie', 'Categories')}
          title={tr('Popularne kategorie zajęć', 'Popular activity categories')}
          subtitle={tr(
            'Wybierz obszar, który najbardziej pasuje do Twoich celów lub zainteresowań dziecka.',
            'Choose the area that best matches your goals or your child’s interests.',
          )}
        />
        <Link
          href="/szukaj"
          className="inline-flex items-center gap-1.5 text-sm font-medium text-brand-600 hover:text-brand-700 transition-colors shrink-0"
        >
          {tr('Przeglądaj wszystkie zajęcia', 'Browse all classes')}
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
          {categories.map((cat) => {
            const catName = translateCategoryName(cat.slug, cat.name, locale);
            const catDesc = translateCategoryDescription(
              cat.slug,
              cat.description,
              locale,
            );
            return (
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
                      {resultsCountLabel(cat.activity_count, locale)}
                    </span>
                  </div>
                  <h3 className="mt-4 font-display text-base font-semibold text-ink group-hover:text-brand-600 transition-colors">
                    {catName}
                  </h3>
                  {catDesc ? (
                    <p className="mt-1 text-xs leading-relaxed text-ink-secondary">
                      {catDesc}
                    </p>
                  ) : null}
                </Card>
              </Link>
            );
          })}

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
                {tr('Wszystkie zajęcia', 'All classes')}
              </h3>
              <p className="mt-1 text-xs leading-relaxed text-ink-secondary">
                {tr(
                  'Przeglądaj pełny katalog — filtruj po mieście, wieku i cenie',
                  'Browse the full catalog — filter by city, age, and price',
                )}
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
  const { tr } = useLocale();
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
          eyebrow={tr('Wybrane dla Ciebie', 'Picked for you')}
          title={tr('Wyróżnione zajęcia', 'Featured classes')}
          subtitle={tr(
            'Sprawdzone oferty z przejrzystymi grupami, terminami i ceną.',
            'Verified listings with clear groups, schedules, and pricing.',
          )}
        />
        <Link
          href="/szukaj"
          className="inline-flex items-center gap-1.5 text-sm font-medium text-brand-600 hover:text-brand-700 transition-colors shrink-0"
        >
          {tr('Zobacz cały katalog', 'View full catalog')}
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
            {tr('Brak opublikowanych zajęć', 'No published classes yet')}
          </p>
          <p className="mt-1 text-sm text-ink-secondary">
            {tr(
              'Gdy organizatorzy opublikują pierwsze oferty, pojawią się tutaj automatycznie.',
              'Once organizers publish their first listings, they will appear here automatically.',
            )}
          </p>
          <div className="mt-5 flex justify-center">
            <LinkButton href="/dla-organizatorow" variant="primary" size="sm">
              {tr('Zostań organizatorem', 'Become an organizer')}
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
  const { tr } = useLocale();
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
          eyebrow={tr('Rekomendacje', 'Recommendations')}
          title={tr('Polecane zajęcia i warsztaty', 'Recommended classes & workshops')}
          subtitle={tr(
            'Małe grupy, sprawdzeni instruktorzy i czytelny harmonogram — stacjonarnie oraz online.',
            'Small groups, trusted instructors, and clear schedules — in person and online.',
          )}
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

const CITY_TAB_ALL = '__all__';
const CITY_TAB_ONLINE = '__online__';

export function NearbySection({
  activities,
  availableCities,
  loading,
}: {
  activities: ActivitySummary[];
  availableCities: string[];
  loading: boolean;
}) {
  const { user } = useAuth();
  const { tr } = useLocale();
  const [selectedCity, setSelectedCity] = useState<string | null>(null);

  const hasOnline = useMemo(
    () =>
      activities.some(
        (item) => item.delivery_mode === 'online' || item.delivery_mode === 'hybrid',
      ),
    [activities],
  );

  const cityTabs = useMemo(() => {
    const list: Array<{ value: string; label: string }> = [
      { value: CITY_TAB_ALL, label: tr('Wszystkie', 'All') },
      ...availableCities.map((c) => ({ value: c, label: c })),
    ];
    if (hasOnline) list.push({ value: CITY_TAB_ONLINE, label: 'Online' });
    return list;
  }, [availableCities, hasOnline, tr]);

  const matchedUserCity = useMemo(() => {
    const userCity = user?.city?.trim();
    if (!userCity) return null;
    const found = availableCities.find(
      (c) => c.toLowerCase() === userCity.toLowerCase(),
    );
    return found ?? null;
  }, [user?.city, availableCities]);

  const defaultCity = matchedUserCity ?? CITY_TAB_ALL;
  const effectiveSelection = selectedCity ?? defaultCity;
  const activeCity = cityTabs.some((t) => t.value === effectiveSelection)
    ? effectiveSelection
    : CITY_TAB_ALL;

  const filtered = useMemo(() => {
    if (activeCity === CITY_TAB_ALL) return activities.slice(0, 6);
    if (activeCity === CITY_TAB_ONLINE) {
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
          eyebrow={tr('Blisko Ciebie', 'Near you')}
          title={
            user?.city
              ? tr(`Popularne w okolicy (${user.city})`, `Popular near ${user.city}`)
              : tr('Popularne w Twojej okolicy', 'Popular in your area')
          }
          subtitle={tr(
            'Przełącz miasto, aby od razu zobaczyć dostępne zajęcia lokalne lub online.',
            'Switch cities to immediately see available local or online classes.',
          )}
        />

        <div
          className="flex flex-wrap gap-2"
          role="tablist"
          aria-label={tr('Filtr miasta', 'City filter')}
        >
          {cityTabs.map((tab) => {
            const isActive = activeCity === tab.value;
            return (
              <button
                key={tab.value}
                type="button"
                role="tab"
                aria-selected={isActive}
                onClick={() => setSelectedCity(tab.value)}
                className={
                  isActive
                    ? 'rounded-full bg-brand-500 px-3.5 py-1.5 text-xs font-medium text-white shadow-xs transition-colors cursor-pointer focus-ring'
                    : 'rounded-full border border-line bg-canvas px-3.5 py-1.5 text-xs font-medium text-ink-secondary transition-colors hover:border-brand-300 hover:text-ink cursor-pointer focus-ring'
                }
              >
                {tab.label}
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
            {tr('Brak zajęć w wybranej lokalizacji.', 'No classes in the selected location.')}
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

export function HowItWorksSection() {
  const { tr } = useLocale();

  const howSteps = [
    {
      number: '01',
      title: tr('Odkryj zajęcia', 'Discover classes'),
      body: tr(
        'Przeszukuj kursy, lekcje indywidualne i warsztaty według kategorii, wieku, miasta lub zajęć online.',
        'Search courses, 1-on-1 lessons, and workshops by category, age, city, or online delivery.',
      ),
    },
    {
      number: '02',
      title: tr('Wybierz grupę i termin', 'Pick a group & time'),
      body: tr(
        'Sprawdź harmonogram, wolne miejsca, poziom zaawansowania i jasne zasady uczestnictwa przed zapisem.',
        'Check the schedule, open seats, skill level, and clear participation rules before booking.',
      ),
    },
    {
      number: '03',
      title: tr('Zapisz się i zarządzaj wszystkim', 'Book and manage everything'),
      body: tr(
        'Wszystkie rezerwacje, przypomnienia i informacje od organizatora będą dostępne w jednym panelu.',
        'All your bookings, reminders, and organizer updates stay organized in one dashboard.',
      ),
    },
  ];

  return (
    <Section id="jak-to-dziala" surface="tint" className="home-section-tint">
      <div data-scroll-reveal="" className="scroll-reveal">
        <SectionHeading
          eyebrow={tr('Jak to działa', 'How it works')}
          title={tr(
            'Od pomysłu do pierwszych zajęć w trzech krokach',
            'From idea to your first class in three steps',
          )}
          subtitle={tr(
            'Zapis na zajęcia trwa minutę — bez telefonów i rozrzuconych wiadomości.',
            'Booking takes a minute — no phone calls or scattered messages.',
          )}
          align="center"
        />
      </div>

      <div className="mt-12 grid grid-cols-1 gap-6 md:grid-cols-3">
        {howSteps.map((step, idx) => (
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

export function BenefitsSection({ activities }: { activities: ActivitySummary[] }) {
  const { locale, tr } = useLocale();
  const sampleFirst = activities[0] ?? null;
  const sampleSecond = activities[1] ?? null;

  const participantPoints = [
    tr(
      'Wiarygodne informacje o wieku, poziomie i wielkości grupy',
      'Reliable details on age range, skill level, and group size',
    ),
    tr(
      'Przejrzysty podział na zajęcia stacjonarne i online',
      'Clear separation between in-person and online classes',
    ),
    tr(
      'Wygodne zarządzanie zapisami dla siebie i dzieci w jednym miejscu',
      'Easy booking management for yourself and your kids in one place',
    ),
    tr(
      'Czytelne zasady rezygnacji i bezpośredni kontakt z organizatorem',
      'Transparent cancellation policies and direct chat with organizers',
    ),
  ];

  return (
    <Section id="korzysci" surface="white" className="home-section-surface">
      <div className="grid gap-12 lg:grid-cols-2 lg:items-center lg:gap-16">
        <div data-scroll-reveal="" className="scroll-reveal">
          <p className="text-xs font-semibold uppercase tracking-[0.08em] text-brand-600">
            {tr('Dla uczestników i rodziców', 'For participants & parents')}
          </p>
          <h2 className="mt-2.5 font-display text-2xl font-semibold tracking-[-0.02em] text-ink sm:text-3xl">
            {tr('Mniej szukania, więcej spokoju w tygodniu', 'Less searching, calmer weeks')}
          </h2>
          <p className="mt-3 text-base leading-relaxed text-ink-secondary">
            {tr(
              'Zaprojektowane z myślą o rodzinach i dorosłych, którzy cenią czas, przejrzystość i bezpieczeństwo danych.',
              'Designed for families and adults who value their time, clarity, and data privacy.',
            )}
          </p>

          <ul className="mt-6 space-y-3.5">
            {participantPoints.map((point) => (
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
                <p className="text-xs font-medium text-ink-muted">
                  {tr('Podgląd harmonogramu', 'Schedule preview')}
                </p>
                <p className="mt-0.5 font-display text-base font-semibold text-ink">
                  {tr('Najbliższe zajęcia', 'Upcoming classes')}
                </p>
              </div>
              <Badge tone="brand">{tr('Ten tydzień', 'This week')}</Badge>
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
                        {formatScheduleLabel(sampleFirst.next_schedule_label, locale) ??
                          sampleFirst.organizer_name}
                      </p>
                    </div>
                  </div>
                  <Badge tone="success">{tr('Dostępne', 'Available')}</Badge>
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
                        {formatScheduleLabel(sampleSecond.next_schedule_label, locale) ??
                          sampleSecond.organizer_name}
                      </p>
                    </div>
                  </div>
                  <Badge tone="neutral">
                    {formatAgeRangeOr(
                      sampleSecond.min_age_years,
                      sampleSecond.max_age_years,
                      locale,
                    )}
                  </Badge>
                </Link>
              ) : null}
              <div className="flex items-center justify-between gap-3 rounded-[var(--radius-control)] border border-line bg-surface p-3.5">
                <div className="flex items-center gap-3">
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[var(--radius-control)] bg-brand-100 text-brand-600">
                    <IconShieldCheck className="h-4 w-4" />
                  </span>
                  <div>
                    <p className="text-sm font-semibold text-ink">
                      {tr('Bezpieczeństwo i prywatność', 'Safety & privacy')}
                    </p>
                    <p className="text-xs text-ink-muted">
                      {tr(
                        'Osobne profile opiekuna i uczestnika',
                        'Separate guardian and participant profiles',
                      )}
                    </p>
                  </div>
                </div>
                <Badge tone="outline">{tr('Konto', 'Account')}</Badge>
              </div>
            </div>
          </Card>
        </div>
      </div>
    </Section>
  );
}

export function CtaSection() {
  const { isLoggedIn } = useAuth();
  const { tr } = useLocale();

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
            {tr(
              'Gotowy odkryć nowe zajęcia dla siebie lub dziecka?',
              'Ready to discover new classes for yourself or your child?',
            )}
          </h2>
          <p className="mt-3.5 text-base leading-relaxed text-ink-secondary">
            {tr(
              'Przeglądaj dostępne kursy, sport, muzykę i warsztaty w Twoim mieście albo online i zapisz się w kilka chwil.',
              'Browse available courses, sports, music, and workshops in your city or online and book in seconds.',
            )}
          </p>
          <div className="mt-8 flex flex-col justify-center gap-3 sm:flex-row">
            <Link
              href="/szukaj"
              className={composeButtonClasses('primary', 'lg', false)}
            >
              {tr('Przeglądaj zajęcia', 'Browse classes')}
              <IconArrowRight className="h-4 w-4" />
            </Link>
            <Link
              href={isLoggedIn ? '/konto' : '/rejestracja'}
              className={composeButtonClasses('secondary', 'lg', false)}
            >
              {isLoggedIn
                ? tr('Moje rezerwacje', 'My bookings')
                : tr('Załóż darmowe konto', 'Create a free account')}
            </Link>
          </div>
        </div>
      </div>
    </Section>
  );
}

export function BecomeOrganizerSection() {
  const auth = useAuth();
  const { tr } = useLocale();

  return (
    <Section
      id="zostan-organizatorem"
      surface="white"
      className="home-section-surface border-t border-line py-12 sm:py-14 lg:py-16"
    >
      <div
        data-scroll-reveal=""
        className="scroll-reveal flex flex-col gap-6 rounded-[var(--radius-panel)] border border-brand-200/80 bg-gradient-to-br from-brand-50 via-surface to-surface px-6 py-8 text-ink shadow-card dark:border-brand-400/25 dark:from-brand-100/70 dark:via-surface dark:to-surface sm:px-8 lg:flex-row lg:items-center lg:justify-between"
      >
        <div className="flex items-start gap-4 max-w-2xl">
          <span className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-brand-100 text-brand-600 dark:bg-brand-500/20 dark:text-brand-400">
            <IconBriefcase className="h-5 w-5" />
          </span>
          <div>
            <p className="text-xs font-semibold uppercase tracking-[0.08em] text-brand-600">
              {tr('Dla instruktorów, szkół i klubów', 'For instructors, schools & clubs')}
            </p>
            <h2 className="mt-1 font-display text-xl font-bold tracking-[-0.02em] text-ink sm:text-2xl">
              {tr(
                'Prowadzisz zajęcia? Zostań organizatorem na Kursingo',
                'Teach classes? Become an organizer on Kursingo',
              )}
            </h2>
            <p className="mt-1.5 text-sm leading-relaxed text-ink-secondary">
              {tr(
                'Publikuj oferty, układaj grupy i cykliczne terminy oraz zbieraj zapisy w jednym miejscu. Zobacz dokładnie, jak to działa krok po kroku.',
                'Publish listings, organize groups and recurring schedules, and collect bookings in one place. See exactly how it works step by step.',
              )}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <Link
            href="/dla-organizatorow"
            className={composeButtonClasses('primary', 'md', false)}
          >
            {tr('Zobacz, jak to działa', 'See how it works')}
            <IconArrowRight className="h-4 w-4" />
          </Link>
          {auth.hasOrganizerAccess ? (
            <button
              type="button"
              disabled={auth.switchingMode}
              onClick={() =>
                void auth.switchMode('organizer', { navigateTo: '/organizer' })
              }
              className={composeButtonClasses('secondary', 'md', false)}
            >
              {tr('Otwórz studio', 'Open studio')}
            </button>
          ) : null}
        </div>
      </div>
    </Section>
  );
}
