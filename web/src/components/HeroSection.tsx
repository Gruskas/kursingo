'use client';

import { useState, type FormEvent } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';

import { Badge } from '@/components/design-system/Badge';
import { Button } from '@/components/design-system/Button';
import {
  IconArrowRight,
  IconChevronDown,
  IconGrid,
  IconMapPin,
  IconSearch,
  IconSparkles,
} from '@/components/design-system/icons';
import { Container } from '@/components/design-system/Layout';
import { encodeQuery } from '@/lib/api';
import { resultsCountLabel } from '@/lib/format';
import { translateCategoryName } from '@/lib/i18n';
import type { CategorySummary } from '@/lib/types';
import { useAuth } from '@/providers/AuthProvider';
import { useLocale } from '@/providers/LocaleProvider';

export function HeroSection({
  categories,
  totalActivities,
  loading,
}: {
  categories: CategorySummary[];
  totalActivities: number;
  loading: boolean;
}) {
  const { isLoggedIn } = useAuth();
  const { locale, tr } = useLocale();
  const router = useRouter();
  const [query, setQuery] = useState('');
  const [location, setLocation] = useState('');
  const [category, setCategory] = useState('');

  const goToResults = (q: string, city: string, cat: string) => {
    const params: Array<[string, string]> = [];
    if (q.trim()) params.push(['q', q.trim()]);
    if (city.trim()) params.push(['city', city.trim()]);
    if (cat) params.push(['category', cat]);
    router.push(params.length ? `/szukaj?${encodeQuery(params)}` : '/szukaj');
  };

  const onSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    goToResults(query, location, category);
  };

  const quickCategories = categories.slice(0, 6);

  return (
    <section
      id="wyszukiwarka"
      className="home-section-surface relative overflow-hidden border-b border-line bg-surface"
    >
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-0 h-[30rem] bg-[radial-gradient(ellipse_75%_55%_at_50%_0%,rgba(109,74,255,0.12),transparent_72%)] dark:bg-[radial-gradient(ellipse_75%_55%_at_50%_0%,rgba(120,88,255,0.22),transparent_72%)]"
      />

      <Container className="relative py-16 sm:py-20 lg:py-24">
        <div className="mx-auto max-w-4xl text-center">
          <Badge tone="brand">
            <IconSparkles className="h-3.5 w-3.5" />
            {tr(
              'Zajęcia, kursy i warsztaty w jednym miejscu',
              'Classes, courses, and workshops in one place',
            )}
          </Badge>

          <h1 className="mt-5 font-display text-[2.25rem] font-bold leading-[1.1] tracking-[-0.03em] text-ink sm:text-5xl lg:text-[3.5rem]">
            {tr('Odkrywaj zajęcia, które ', 'Discover classes that ')}
            <span className="text-brand-500">
              {tr('rozwijają pasje', 'spark your passion')}
            </span>
          </h1>

          <p className="mx-auto mt-5 max-w-2xl text-base leading-relaxed text-ink-secondary sm:text-lg">
            {tr(
              'Znajdź sprawdzone lekcje, kursy językowe, sport, muzykę i warsztaty dla siebie lub dziecka — stacjonarnie w Twoim mieście albo online.',
              'Find trusted lessons, language courses, sports, music, and workshops for yourself or your child — locally in your city or online.',
            )}
          </p>

          <div className="mt-7 flex flex-wrap items-center justify-center gap-3">
            {!isLoggedIn ? (
              <Link
                href="/logowanie"
                className="inline-flex h-12 items-center justify-center rounded-full bg-brand-500 px-6 text-base font-semibold text-white shadow-card transition-all duration-150 ease-out hover:bg-brand-600 dark:hover:bg-[#896dff] active:bg-brand-700 dark:active:bg-[#6645f5] focus-ring"
              >
                {tr('Zaloguj się', 'Log in')}
              </Link>
            ) : null}
            <Link
              href="/szukaj"
              className={
                isLoggedIn
                  ? 'inline-flex h-12 items-center justify-center gap-2 rounded-full bg-brand-500 px-6 text-base font-semibold text-white shadow-card transition-all duration-150 ease-out hover:bg-brand-600 dark:hover:bg-[#896dff] active:bg-brand-700 dark:active:bg-[#6645f5] focus-ring'
                  : 'inline-flex h-12 items-center justify-center gap-2 rounded-full border border-line-strong bg-surface px-6 text-base font-semibold text-ink shadow-xs transition-all duration-150 ease-out hover:border-brand-300 hover:bg-surface-subtle focus-ring'
              }
            >
              {tr('Przeglądaj zajęcia', 'Browse classes')}
              <IconArrowRight className="h-4 w-4" />
            </Link>
          </div>
        </div>

        <form
          onSubmit={onSubmit}
          className="mx-auto mt-9 max-w-5xl rounded-[var(--radius-panel)] border border-line bg-surface p-2.5 shadow-popover sm:p-3"
        >
          <div className="grid gap-2 md:grid-cols-[1.25fr_0.95fr_1.15fr_auto] md:items-center md:gap-0">
            <div className="relative flex items-center md:border-r md:border-line md:pr-2">
              <span className="pointer-events-none absolute left-3 flex items-center text-ink-muted">
                <IconSearch className="h-4 w-4" />
              </span>
              <label htmlFor="hero-query" className="sr-only">
                {tr('Czego szukasz?', 'What are you looking for?')}
              </label>
              <input
                id="hero-query"
                type="text"
                placeholder={tr(
                  'Czego szukasz? np. tenis, pianino',
                  'What are you looking for? e.g. tennis, piano',
                )}
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                className="h-12 w-full rounded-[var(--radius-control)] bg-transparent pl-9 pr-3 text-sm text-ink placeholder:text-ink-muted focus:bg-surface-subtle/60 focus-ring"
              />
            </div>

            <div className="relative flex items-center md:border-r md:border-line md:px-2">
              <span className="pointer-events-none absolute left-3 md:left-5 flex items-center text-ink-muted">
                <IconMapPin className="h-4 w-4" />
              </span>
              <label htmlFor="hero-location" className="sr-only">
                {tr('Lokalizacja', 'Location')}
              </label>
              <input
                id="hero-location"
                type="text"
                placeholder={tr('Miasto lub online', 'City or online')}
                value={location}
                onChange={(event) => setLocation(event.target.value)}
                className="h-12 w-full rounded-[var(--radius-control)] bg-transparent pl-9 pr-3 text-sm text-ink placeholder:text-ink-muted focus:bg-surface-subtle/60 focus-ring"
              />
            </div>

            <div className="relative flex items-center md:px-2">
              <span className="pointer-events-none absolute left-3 md:left-5 flex items-center text-ink-muted">
                <IconGrid className="h-4 w-4" />
              </span>
              <label htmlFor="hero-category" className="sr-only">
                {tr('Kategoria', 'Category')}
              </label>
              <select
                id="hero-category"
                value={category}
                onChange={(event) => setCategory(event.target.value)}
                className="h-12 w-full min-w-0 appearance-none rounded-[var(--radius-control)] bg-transparent pl-9 pr-8 text-sm leading-normal text-ink focus:bg-surface-subtle/60 focus-ring cursor-pointer"
              >
                <option value="">{tr('Wszystkie kategorie', 'All categories')}</option>
                {categories.map((cat) => (
                  <option key={cat.slug} value={cat.slug}>
                    {translateCategoryName(cat.slug, cat.name, locale)}
                  </option>
                ))}
              </select>
              <span className="pointer-events-none absolute right-2.5 md:right-4 flex items-center text-ink-muted">
                <IconChevronDown className="h-4 w-4" />
              </span>
            </div>

            <div className="md:pl-2">
              <Button type="submit" variant="primary" size="lg" fullWidth>
                {tr('Szukaj', 'Search')}
              </Button>
            </div>
          </div>
        </form>

        {quickCategories.length > 0 ? (
          <div className="mx-auto mt-5 flex max-w-4xl flex-wrap items-center justify-center gap-2">
            <span className="mr-1 text-xs font-medium text-ink-muted">
              {tr('Popularne:', 'Popular:')}
            </span>
            {quickCategories.map((cat) => (
              <button
                key={cat.slug}
                type="button"
                onClick={() => goToResults('', location, cat.slug)}
                className="rounded-full border border-line bg-surface px-3 py-1.5 text-xs font-medium text-ink-secondary transition-colors hover:border-brand-300 hover:bg-brand-50 hover:text-brand-700 cursor-pointer focus-ring"
              >
                {translateCategoryName(cat.slug, cat.name, locale)}
              </button>
            ))}
          </div>
        ) : null}

        <dl className="mx-auto mt-14 grid max-w-4xl grid-cols-2 gap-6 border-t border-line pt-8 text-center sm:grid-cols-3">
          <div>
            <dt className="text-xs font-medium text-ink-muted">
              {tr('Kategorii zajęć', 'Activity categories')}
            </dt>
            <dd className="mt-1 font-display text-2xl font-bold tracking-tight text-ink tabular-nums">
              {loading
                ? '—'
                : tr(`${categories.length} głównych`, `${categories.length} main`)}
            </dd>
          </div>
          <div>
            <dt className="text-xs font-medium text-ink-muted">
              {tr('Dostępnych ofert', 'Available listings')}
            </dt>
            <dd className="mt-1 font-display text-2xl font-bold tracking-tight text-ink tabular-nums">
              {loading ? '—' : resultsCountLabel(totalActivities, locale)}
            </dd>
          </div>
          <div className="col-span-2 sm:col-span-1">
            <dt className="text-xs font-medium text-ink-muted">
              {tr('Forma udziału', 'Delivery mode')}
            </dt>
            <dd className="mt-1 font-display text-2xl font-bold tracking-tight text-ink">
              {tr('Stacjonarnie i online', 'In-person & online')}
            </dd>
          </div>
        </dl>
      </Container>
    </section>
  );
}
