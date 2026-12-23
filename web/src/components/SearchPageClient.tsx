'use client';

import { Suspense, useEffect, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';

import { Footer } from '@/components/Footer';
import { LiveActivityCard } from '@/components/LiveActivityCard';
import { Navbar } from '@/components/Navbar';
import { Badge } from '@/components/design-system/Badge';
import { Button, composeButtonClasses } from '@/components/design-system/Button';
import { Card } from '@/components/design-system/Card';
import { IconChevronDown, IconMapPin, IconSearch } from '@/components/design-system/icons';
import { Container } from '@/components/design-system/Layout';
import { encodeQuery, errorMessage, getJson } from '@/lib/api';
import { resultsCountLabel } from '@/lib/format';
import type { ActivityListResponse, CategorySummary } from '@/lib/types';

const PER_PAGE = 12;

const SORT_OPTIONS = [
  ['featured', 'Polecane'],
  ['newest', 'Najnowsze'],
  ['price_asc', 'Cena: od najniższej'],
  ['price_desc', 'Cena: od najwyższej'],
] as const;

const DEFAULT_SORT = 'featured';

interface Filters {
  q: string;
  city: string;
  category: string;
  sort: string;
  age: number | null;
}

function readFilters(params: URLSearchParams): Filters {
  const sortRaw = params.get('sort') ?? '';
  const sort = SORT_OPTIONS.some(([slug]) => slug === sortRaw) ? sortRaw : DEFAULT_SORT;
  const ageRaw = params.get('age');
  const ageNum = ageRaw === null ? Number.NaN : Number(ageRaw);
  const age =
    Number.isInteger(ageNum) && ageNum >= 0 && ageNum <= 120 ? ageNum : null;

  return {
    q: params.get('q') ?? '',
    city: params.get('city') ?? '',
    category: params.get('category') ?? '',
    sort,
    age,
  };
}

function filterPairs(filters: Filters): Array<[string, string]> {
  const pairs: Array<[string, string]> = [];
  if (filters.q.trim()) pairs.push(['q', filters.q.trim()]);
  if (filters.city.trim()) pairs.push(['city', filters.city.trim()]);
  if (filters.category) pairs.push(['category', filters.category]);
  if (filters.sort !== DEFAULT_SORT) pairs.push(['sort', filters.sort]);
  if (filters.age !== null) pairs.push(['age', String(filters.age)]);
  return pairs;
}

function buildHref(filters: Filters, page: number): string {
  const pairs = filterPairs(filters);
  if (page > 1) pairs.push(['page', String(page)]);
  return pairs.length ? `/szukaj?${encodeQuery(pairs)}` : '/szukaj';
}

function buildApiUrl(filters: Filters, page: number): string {
  const pairs = filterPairs(filters);
  if (page > 1) pairs.push(['page', String(page)]);
  pairs.push(['per_page', String(PER_PAGE)]);
  return `/api/v1/activities?${encodeQuery(pairs)}`;
}

function readPage(params: URLSearchParams): number {
  const raw = params.get('page');
  const page = raw === null ? Number.NaN : Number(raw);
  return Number.isInteger(page) && page > 0 ? page : 1;
}

function SearchContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const urlKey = searchParams.toString();
  const filters = readFilters(new URLSearchParams(urlKey));

  const [query, setQuery] = useState(filters.q);
  const [city, setCity] = useState(filters.city);
  const [category, setCategory] = useState(filters.category);
  const [ageInput, setAgeInput] = useState(filters.age === null ? '' : String(filters.age));
  const [sort, setSort] = useState(filters.sort);

  const [categories, setCategories] = useState<CategorySummary[]>([]);
  const [items, setItems] = useState<ActivityListResponse | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [reload, setReload] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    getJson<CategorySummary[]>('/api/v1/categories', { signal: controller.signal })
      .then((cats) => setCategories(cats))
      .catch(() => {
        // non-blocking; search results still load
      });
    return () => controller.abort();
  }, []);

  useEffect(() => {
    const next = readFilters(new URLSearchParams(urlKey));
    setQuery(next.q);
    setCity(next.city);
    setCategory(next.category);
    setAgeInput(next.age === null ? '' : String(next.age));
    setSort(next.sort);
  }, [urlKey]);

  useEffect(() => {
    const controller = new AbortController();
    const params = new URLSearchParams(urlKey);
    const currentFilters = readFilters(params);
    const currentPage = readPage(params);
    const url = buildApiUrl(currentFilters, currentPage);

    setLoading(true);
    setLoadError(null);

    getJson<ActivityListResponse>(url, { signal: controller.signal })
      .then((payload) => {
        setItems(payload);
        setLoadError(null);
      })
      .catch((error: unknown) => {
        if (error instanceof DOMException && error.name === 'AbortError') return;
        setItems(null);
        setLoadError(errorMessage(error, 'Nie udało się pobrać wyników.'));
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });

    return () => controller.abort();
  }, [urlKey, reload]);

  const parseAgeFilter = (raw: string): number | null => {
    const trimmed = raw.trim();
    if (trimmed === '') return null;
    const n = Number(trimmed);
    return Number.isInteger(n) && n >= 0 && n <= 120 ? n : null;
  };

  const currentFilters = (): Filters => ({
    q: query.trim(),
    city: city.trim(),
    category,
    sort,
    age: parseAgeFilter(ageInput),
  });

  const onSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    router.push(buildHref(currentFilters(), 1));
  };

  const onCategoryChange = (value: string) => {
    setCategory(value);
    router.push(buildHref({ ...currentFilters(), category: value }, 1));
  };

  const onSortChange = (value: string) => {
    setSort(value);
    router.push(buildHref({ ...currentFilters(), sort: value }, 1));
  };

  const goToPage = (target: number) => {
    const params = new URLSearchParams(urlKey);
    router.push(buildHref(readFilters(params), target));
  };

  return (
    <div className="min-h-screen flex flex-col bg-canvas">
      <Navbar />
      <main className="flex-1">
        <section className="border-b border-line bg-surface">
          <Container className="py-10 sm:py-12">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
              <div>
                <p className="text-xs font-semibold uppercase tracking-[0.08em] text-brand-600">
                  Wyszukiwarka
                </p>
                <h1 className="mt-2 font-display text-2xl font-bold tracking-[-0.02em] text-ink sm:text-3xl">
                  Zajęcia, kursy i warsztaty
                </h1>
              </div>
              <p className="text-sm font-medium text-ink-secondary" aria-live="polite">
                {loading
                  ? 'Pobieranie wyników...'
                  : loadError
                    ? 'Nie udało się pobrać wyników.'
                    : items
                      ? resultsCountLabel(items.total)
                      : ''}
              </p>
            </div>

            <form
              onSubmit={onSubmit}
              role="search"
              className="mt-6 rounded-[var(--radius-panel)] border border-line bg-surface p-3 shadow-card"
            >
              <div className="grid gap-2 lg:grid-cols-[1.4fr_0.95fr_0.95fr_0.55fr_0.9fr_auto] lg:items-center">
                <div className="relative flex items-center">
                  <span className="pointer-events-none absolute left-3 flex items-center text-ink-muted">
                    <IconSearch className="h-4 w-4" />
                  </span>
                  <label htmlFor="search-q" className="sr-only">
                    Szukana fraza
                  </label>
                  <input
                    id="search-q"
                    type="search"
                    placeholder="Czego szukasz? np. tenis, pianino"
                    value={query}
                    onChange={(event) => setQuery(event.target.value)}
                    className="h-11 w-full rounded-[var(--radius-control)] border border-line-strong bg-surface pl-9 pr-3 text-sm text-ink placeholder:text-ink-muted focus:border-brand-500 focus-ring"
                  />
                </div>

                <div className="relative flex items-center">
                  <span className="pointer-events-none absolute left-3 flex items-center text-ink-muted">
                    <IconMapPin className="h-4 w-4" />
                  </span>
                  <label htmlFor="search-city" className="sr-only">
                    Miasto
                  </label>
                  <input
                    id="search-city"
                    type="text"
                    list="search-cities"
                    placeholder="Miasto lub online"
                    value={city}
                    onChange={(event) => setCity(event.target.value)}
                    className="h-11 w-full rounded-[var(--radius-control)] border border-line-strong bg-surface pl-9 pr-3 text-sm text-ink placeholder:text-ink-muted focus:border-brand-500 focus-ring"
                  />
                </div>

                <div className="relative flex items-center">
                  <label htmlFor="search-category" className="sr-only">
                    Kategoria
                  </label>
                  <select
                    id="search-category"
                    value={category}
                    onChange={(event) => onCategoryChange(event.target.value)}
                    className="h-11 w-full cursor-pointer appearance-none rounded-[var(--radius-control)] border border-line-strong bg-surface px-3.5 pr-9 text-sm text-ink shadow-xs focus:border-brand-500 focus-ring"
                  >
                    <option value="">Wszystkie kategorie</option>
                    {categories.map((cat) => (
                      <option key={cat.slug} value={cat.slug}>
                        {cat.name}
                      </option>
                    ))}
                  </select>
                  <span className="pointer-events-none absolute right-3 flex items-center text-ink-muted">
                    <IconChevronDown className="h-4 w-4" />
                  </span>
                </div>

                <div className="relative flex items-center">
                  <label htmlFor="search-age" className="sr-only">
                    Wiek uczestnika (lata)
                  </label>
                  <input
                    id="search-age"
                    type="number"
                    min={0}
                    max={120}
                    placeholder="Wiek (lata)"
                    value={ageInput}
                    onChange={(event) => setAgeInput(event.target.value)}
                    className="h-11 w-full rounded-[var(--radius-control)] border border-line-strong bg-surface px-3 text-sm text-ink placeholder:text-ink-muted focus:border-brand-500 focus-ring"
                  />
                </div>

                <div className="relative flex items-center">
                  <label htmlFor="search-sort" className="sr-only">
                    Sortowanie
                  </label>
                  <select
                    id="search-sort"
                    value={sort}
                    onChange={(event) => onSortChange(event.target.value)}
                    className="h-11 w-full cursor-pointer appearance-none rounded-[var(--radius-control)] border border-line-strong bg-surface px-3.5 pr-9 text-sm text-ink shadow-xs focus:border-brand-500 focus-ring"
                  >
                    {SORT_OPTIONS.map(([slug, label]) => (
                      <option key={slug} value={slug}>
                        {label}
                      </option>
                    ))}
                  </select>
                  <span className="pointer-events-none absolute right-3 flex items-center text-ink-muted">
                    <IconChevronDown className="h-4 w-4" />
                  </span>
                </div>

                <div className="lg:pl-1">
                  <Button type="submit" variant="primary" size="md" fullWidth>
                    Szukaj
                  </Button>
                </div>
              </div>
            </form>

            <datalist id="search-cities">
              {(items?.available_cities ?? []).map((availableCity) => (
                <option key={availableCity} value={availableCity} />
              ))}
            </datalist>

            {filters.age !== null ? (
              <div className="mt-3 flex flex-wrap items-center gap-2">
                <Badge tone="outline">Filtr wieku: {filters.age} lat</Badge>
              </div>
            ) : null}
          </Container>
        </section>

        <Container className="py-10">
          {loading ? (
            <div className="grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4">
              {Array.from({ length: 6 }, (_, index) => (
                <div
                  key={index}
                  className="h-[26rem] animate-pulse rounded-[var(--radius-card)] border border-line bg-surface-subtle"
                />
              ))}
            </div>
          ) : loadError ? (
            <Card padding="lg" className="text-center">
              <p className="font-display text-lg font-semibold text-ink">
                Nie udało się pobrać wyników
              </p>
              <p className="mt-2 text-sm text-ink-secondary">{loadError}</p>
              <div className="mt-5 flex flex-col items-center justify-center gap-2.5 sm:flex-row">
                <button
                  type="button"
                  onClick={() => setReload((value) => value + 1)}
                  className={composeButtonClasses('primary', 'md', false)}
                >
                  Spróbuj ponownie
                </button>
                <Link
                  href="/szukaj"
                  className={composeButtonClasses('secondary', 'md', false)}
                >
                  Wyczyść filtry
                </Link>
              </div>
            </Card>
          ) : items && items.items.length === 0 ? (
            <Card padding="lg" className="text-center">
              <p className="font-display text-lg font-semibold text-ink">Brak wyników</p>
              <p className="mt-2 text-sm text-ink-secondary">
                Nie znaleźliśmy zajęć dla podanych kryteriów. Spróbuj zmienić frazę,
                miasto lub kategorię.
              </p>
              <div className="mt-5 flex justify-center">
                <Link
                  href="/szukaj"
                  className={composeButtonClasses('primary', 'md', false)}
                >
                  Wyczyść filtry
                </Link>
              </div>
            </Card>
          ) : items ? (
            <div>
              <p className="text-xs font-medium uppercase tracking-[0.08em] text-ink-muted">
                Znaleziono {items.total} · strona {items.page} z {items.total_pages}
              </p>

              <div className="mt-4 grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4">
                {items.items.map((item) => (
                  <LiveActivityCard key={item.id} activity={item} />
                ))}
              </div>

              {items.total_pages > 1 ? (
                <nav
                  aria-label="Paginacja wyników"
                  className="mt-10 flex flex-wrap items-center justify-center gap-3"
                >
                  <button
                    type="button"
                    disabled={items.page <= 1}
                    onClick={() => goToPage(items.page - 1)}
                    className={composeButtonClasses('secondary', 'md', false)}
                  >
                    Poprzednia
                  </button>
                  <span className="text-sm font-medium text-ink-secondary tabular-nums">
                    Strona {items.page} z {items.total_pages}
                  </span>
                  <button
                    type="button"
                    disabled={items.page >= items.total_pages}
                    onClick={() => goToPage(items.page + 1)}
                    className={composeButtonClasses('secondary', 'md', false)}
                  >
                    Następna
                  </button>
                </nav>
              ) : null}
            </div>
          ) : null}
        </Container>
      </main>
      <Footer />
    </div>
  );
}

export default function SearchPage() {
  return (
    <Suspense fallback={null}>
      <SearchContent />
    </Suspense>
  );
}
