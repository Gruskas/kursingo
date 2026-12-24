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
import {
  IconChevronDown,
  IconMapPin,
  IconSearch,
} from '@/components/design-system/icons';
import { Container } from '@/components/design-system/Layout';
import { encodeQuery, errorMessage, getJson } from '@/lib/api';
import {
  deliveryModeLabelPl,
  resultsCountLabel,
} from '@/lib/format';
import { translateCategoryName } from '@/lib/i18n';
import type {
  ActivityListResponse,
  CategorySummary,
  DeliveryModeDto,
} from '@/lib/types';
import { useLocale } from '@/providers/LocaleProvider';

const PER_PAGE = 12;

const SORT_SLUGS = ['featured', 'newest', 'price_asc', 'price_desc'] as const;
const DELIVERY_SLUGS = ['', 'in_person', 'online', 'hybrid'] as const;
const WEEKDAY_SLUGS = ['', '1', '2', '3', '4', '5', '6', '7'] as const;

const DEFAULT_SORT = 'featured';

interface Filters {
  q: string;
  city: string;
  category: string;
  deliveryMode: string;
  minPrice: string;
  maxPrice: string;
  dayOfWeek: string;
  dateFrom: string;
  dateTo: string;
  onlyAvailable: boolean;
  sort: string;
  age: number | null;
}

function readFilters(params: URLSearchParams): Filters {
  const sortRaw = params.get('sort') ?? '';
  const sort = (SORT_SLUGS as readonly string[]).includes(sortRaw)
    ? sortRaw
    : DEFAULT_SORT;
  const ageRaw = params.get('age');
  const ageNum = ageRaw === null ? Number.NaN : Number(ageRaw);
  const age =
    Number.isInteger(ageNum) && ageNum >= 0 && ageNum <= 120 ? ageNum : null;

  const deliveryRaw = params.get('delivery_mode') ?? '';
  const deliveryMode = (DELIVERY_SLUGS as readonly string[]).includes(deliveryRaw)
    ? deliveryRaw
    : '';
  const dowRaw = params.get('day_of_week') ?? '';
  const dayOfWeek = (WEEKDAY_SLUGS as readonly string[]).includes(dowRaw)
    ? dowRaw
    : '';

  return {
    q: params.get('q') ?? '',
    city: params.get('city') ?? '',
    category: params.get('category') ?? '',
    deliveryMode,
    minPrice: params.get('min_price') ?? '',
    maxPrice: params.get('max_price') ?? '',
    dayOfWeek,
    dateFrom: params.get('date_from') ?? '',
    dateTo: params.get('date_to') ?? '',
    onlyAvailable: params.get('only_available') === 'true',
    sort,
    age,
  };
}

function parseZlotyToMinor(raw: string): number | null {
  const cleaned = raw.trim().replace(',', '.');
  if (!cleaned) return null;
  const n = Number(cleaned);
  if (!Number.isFinite(n) || n < 0) return null;
  return Math.round(n * 100);
}

function filterPairs(filters: Filters, forApi: boolean): Array<[string, string]> {
  const pairs: Array<[string, string]> = [];
  if (filters.q.trim()) pairs.push(['q', filters.q.trim()]);
  if (filters.city.trim()) pairs.push(['city', filters.city.trim()]);
  if (filters.category) pairs.push(['category', filters.category]);
  if (filters.deliveryMode) pairs.push(['delivery_mode', filters.deliveryMode]);
  if (filters.minPrice.trim()) {
    const minor = parseZlotyToMinor(filters.minPrice);
    if (minor !== null) {
      pairs.push(forApi ? ['min_price_minor', String(minor)] : ['min_price', filters.minPrice.trim()]);
    }
  }
  if (filters.maxPrice.trim()) {
    const minor = parseZlotyToMinor(filters.maxPrice);
    if (minor !== null) {
      pairs.push(forApi ? ['max_price_minor', String(minor)] : ['max_price', filters.maxPrice.trim()]);
    }
  }
  if (filters.dayOfWeek) pairs.push(['day_of_week', filters.dayOfWeek]);
  if (filters.dateFrom) pairs.push(['date_from', filters.dateFrom]);
  if (filters.dateTo) pairs.push(['date_to', filters.dateTo]);
  if (filters.onlyAvailable) pairs.push(['only_available', 'true']);
  if (filters.sort !== DEFAULT_SORT) pairs.push(['sort', filters.sort]);
  if (filters.age !== null) pairs.push(['age', String(filters.age)]);
  return pairs;
}

function buildHref(filters: Filters, page: number): string {
  const pairs = filterPairs(filters, false);
  if (page > 1) pairs.push(['page', String(page)]);
  return pairs.length ? `/szukaj?${encodeQuery(pairs)}` : '/szukaj';
}

function buildApiUrl(filters: Filters, page: number): string {
  const pairs = filterPairs(filters, true);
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
  const { locale, tr } = useLocale();
  const urlKey = searchParams.toString();
  const filters = readFilters(new URLSearchParams(urlKey));

  const sortOptions: Array<[string, string]> = [
    ['featured', tr('Polecane', 'Featured')],
    ['newest', tr('Najnowsze', 'Newest')],
    ['price_asc', tr('Cena: od najniższej', 'Price: low to high')],
    ['price_desc', tr('Cena: od najwyższej', 'Price: high to low')],
  ];

  const deliveryOptions: Array<[string, string]> = [
    ['', tr('Wszystkie formy', 'All modes')],
    ['in_person', tr('Stacjonarnie', 'In-person')],
    ['online', 'Online'],
    ['hybrid', tr('Hybrydowo', 'Hybrid')],
  ];

  const weekdayOptions: Array<[string, string]> = [
    ['', tr('Dowolny dzień', 'Any day')],
    ['1', tr('Poniedziałek', 'Monday')],
    ['2', tr('Wtorek', 'Tuesday')],
    ['3', tr('Środa', 'Wednesday')],
    ['4', tr('Czwartek', 'Thursday')],
    ['5', tr('Piątek', 'Friday')],
    ['6', tr('Sobota', 'Saturday')],
    ['7', tr('Niedziela', 'Sunday')],
  ];

  const [query, setQuery] = useState(filters.q);
  const [city, setCity] = useState(filters.city);
  const [category, setCategory] = useState(filters.category);
  const [deliveryMode, setDeliveryMode] = useState(filters.deliveryMode);
  const [minPrice, setMinPrice] = useState(filters.minPrice);
  const [maxPrice, setMaxPrice] = useState(filters.maxPrice);
  const [dayOfWeek, setDayOfWeek] = useState(filters.dayOfWeek);
  const [dateFrom, setDateFrom] = useState(filters.dateFrom);
  const [dateTo, setDateTo] = useState(filters.dateTo);
  const [onlyAvailable, setOnlyAvailable] = useState(filters.onlyAvailable);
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
        // non-blocking
      });
    return () => controller.abort();
  }, []);

  useEffect(() => {
    const next = readFilters(new URLSearchParams(urlKey));
    setQuery(next.q);
    setCity(next.city);
    setCategory(next.category);
    setDeliveryMode(next.deliveryMode);
    setMinPrice(next.minPrice);
    setMaxPrice(next.maxPrice);
    setDayOfWeek(next.dayOfWeek);
    setDateFrom(next.dateFrom);
    setDateTo(next.dateTo);
    setOnlyAvailable(next.onlyAvailable);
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
        setLoadError(
          errorMessage(
            error,
            tr('Nie udało się pobrać wyników.', 'Failed to load results.'),
          ),
        );
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });

    return () => controller.abort();
  }, [urlKey, reload, tr]);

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
    deliveryMode,
    minPrice: minPrice.trim(),
    maxPrice: maxPrice.trim(),
    dayOfWeek,
    dateFrom,
    dateTo,
    onlyAvailable,
    sort,
    age: parseAgeFilter(ageInput),
  });

  const applyFilters = (next: Filters) => {
    router.push(buildHref(next, 1));
  };

  const onSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    applyFilters(currentFilters());
  };

  const goToPage = (target: number) => {
    const params = new URLSearchParams(urlKey);
    router.push(buildHref(readFilters(params), target));
  };

  const hasAnyFilter =
    Boolean(filters.q) ||
    Boolean(filters.city) ||
    Boolean(filters.category) ||
    Boolean(filters.deliveryMode) ||
    Boolean(filters.minPrice) ||
    Boolean(filters.maxPrice) ||
    Boolean(filters.dayOfWeek) ||
    Boolean(filters.dateFrom) ||
    Boolean(filters.dateTo) ||
    filters.onlyAvailable ||
    filters.age !== null;

  return (
    <div className="min-h-screen flex flex-col bg-canvas">
      <Navbar />
      <main className="flex-1">
        <section className="border-b border-line bg-surface">
          <Container className="py-10 sm:py-12">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
              <div>
                <p className="text-xs font-semibold uppercase tracking-[0.08em] text-brand-600">
                  {tr('Wyszukiwarka', 'Search')}
                </p>
                <h1 className="mt-2 font-display text-2xl font-bold tracking-[-0.02em] text-ink sm:text-3xl">
                  {tr('Zajęcia, kursy i warsztaty', 'Classes, courses & workshops')}
                </h1>
              </div>
              <p className="text-sm font-medium text-ink-secondary" aria-live="polite">
                {loading
                  ? tr('Pobieranie wyników...', 'Loading results...')
                  : loadError
                    ? tr('Nie udało się pobrać wyników.', 'Failed to load results.')
                    : items
                      ? resultsCountLabel(items.total, locale)
                      : ''}
              </p>
            </div>

            <form
              onSubmit={onSubmit}
              role="search"
              className="mt-6 space-y-3 rounded-[var(--radius-panel)] border border-line bg-surface p-3.5 shadow-card"
            >
              <div className="grid gap-2 lg:grid-cols-[1.4fr_0.9fr_0.9fr_0.55fr_0.85fr_auto] lg:items-center">
                <div className="relative flex items-center">
                  <span className="pointer-events-none absolute left-3 flex items-center text-ink-muted">
                    <IconSearch className="h-4 w-4" />
                  </span>
                  <label htmlFor="search-q" className="sr-only">
                    {tr('Szukana fraza', 'Search query')}
                  </label>
                  <input
                    id="search-q"
                    type="search"
                    placeholder={tr(
                      'Czego szukasz? np. tenis, pianino',
                      'What are you looking for? e.g. tennis, piano',
                    )}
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
                    {tr('Miasto', 'City')}
                  </label>
                  <input
                    id="search-city"
                    type="text"
                    list="search-cities"
                    placeholder={tr('Miasto lub online', 'City or online')}
                    value={city}
                    onChange={(event) => setCity(event.target.value)}
                    className="h-11 w-full rounded-[var(--radius-control)] border border-line-strong bg-surface pl-9 pr-3 text-sm text-ink placeholder:text-ink-muted focus:border-brand-500 focus-ring"
                  />
                </div>

                <div className="relative flex items-center">
                  <label htmlFor="search-category" className="sr-only">
                    {tr('Kategoria', 'Category')}
                  </label>
                  <select
                    id="search-category"
                    value={category}
                    onChange={(event) => {
                      const val = event.target.value;
                      setCategory(val);
                      applyFilters({ ...currentFilters(), category: val });
                    }}
                    className="h-11 w-full cursor-pointer appearance-none rounded-[var(--radius-control)] border border-line-strong bg-surface px-3.5 pr-9 text-sm text-ink shadow-xs focus:border-brand-500 focus-ring"
                  >
                    <option value="">{tr('Wszystkie kategorie', 'All categories')}</option>
                    {categories.map((cat) => (
                      <option key={cat.slug} value={cat.slug}>
                        {translateCategoryName(cat.slug, cat.name, locale)}
                      </option>
                    ))}
                  </select>
                  <span className="pointer-events-none absolute right-3 flex items-center text-ink-muted">
                    <IconChevronDown className="h-4 w-4" />
                  </span>
                </div>

                <div className="relative flex items-center">
                  <label htmlFor="search-age" className="sr-only">
                    {tr('Wiek uczestnika (lata)', 'Participant age (years)')}
                  </label>
                  <input
                    id="search-age"
                    type="number"
                    min={0}
                    max={120}
                    placeholder={tr('Wiek', 'Age')}
                    value={ageInput}
                    onChange={(event) => setAgeInput(event.target.value)}
                    className="h-11 w-full rounded-[var(--radius-control)] border border-line-strong bg-surface px-3 text-sm text-ink placeholder:text-ink-muted focus:border-brand-500 focus-ring"
                  />
                </div>

                <div className="relative flex items-center">
                  <label htmlFor="search-sort" className="sr-only">
                    {tr('Sortowanie', 'Sort by')}
                  </label>
                  <select
                    id="search-sort"
                    value={sort}
                    onChange={(event) => {
                      const val = event.target.value;
                      setSort(val);
                      applyFilters({ ...currentFilters(), sort: val });
                    }}
                    className="h-11 w-full cursor-pointer appearance-none rounded-[var(--radius-control)] border border-line-strong bg-surface px-3.5 pr-9 text-sm text-ink shadow-xs focus:border-brand-500 focus-ring"
                  >
                    {sortOptions.map(([slug, label]) => (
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
                    {tr('Szukaj', 'Search')}
                  </Button>
                </div>
              </div>

              {/* Extended filters row: delivery mode, price range, weekday, date range, availability */}
              <div className="grid gap-2 border-t border-line pt-3 sm:grid-cols-2 lg:grid-cols-[0.9fr_0.65fr_0.65fr_0.85fr_0.85fr_0.85fr_auto] lg:items-center">
                <div className="relative">
                  <label htmlFor="search-delivery" className="sr-only">
                    {tr('Forma zajęć', 'Delivery mode')}
                  </label>
                  <select
                    id="search-delivery"
                    value={deliveryMode}
                    onChange={(event) => {
                      const val = event.target.value;
                      setDeliveryMode(val);
                      applyFilters({ ...currentFilters(), deliveryMode: val });
                    }}
                    className="h-9 w-full cursor-pointer appearance-none rounded-[var(--radius-control)] border border-line-strong bg-canvas px-3 pr-8 text-xs text-ink focus:border-brand-500 focus-ring"
                  >
                    {deliveryOptions.map(([value, label]) => (
                      <option key={value || 'all'} value={value}>
                        {label}
                      </option>
                    ))}
                  </select>
                  <IconChevronDown className="pointer-events-none absolute right-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-ink-muted" />
                </div>

                <input
                  id="search-min-price"
                  type="number"
                  min={0}
                  step={1}
                  placeholder={tr('Cena od (zł)', 'Min price (PLN)')}
                  aria-label={tr('Cena minimalna w złotych', 'Minimum price in PLN')}
                  value={minPrice}
                  onChange={(event) => setMinPrice(event.target.value)}
                  className="h-9 w-full rounded-[var(--radius-control)] border border-line-strong bg-canvas px-3 text-xs text-ink placeholder:text-ink-muted focus:border-brand-500 focus-ring"
                />

                <input
                  id="search-max-price"
                  type="number"
                  min={0}
                  step={1}
                  placeholder={tr('Cena do (zł)', 'Max price (PLN)')}
                  aria-label={tr('Cena maksymalna w złotych', 'Maximum price in PLN')}
                  value={maxPrice}
                  onChange={(event) => setMaxPrice(event.target.value)}
                  className="h-9 w-full rounded-[var(--radius-control)] border border-line-strong bg-canvas px-3 text-xs text-ink placeholder:text-ink-muted focus:border-brand-500 focus-ring"
                />

                <div className="relative">
                  <label htmlFor="search-weekday" className="sr-only">
                    {tr('Dzień tygodnia', 'Day of week')}
                  </label>
                  <select
                    id="search-weekday"
                    value={dayOfWeek}
                    onChange={(event) => {
                      const val = event.target.value;
                      setDayOfWeek(val);
                      applyFilters({ ...currentFilters(), dayOfWeek: val });
                    }}
                    className="h-9 w-full cursor-pointer appearance-none rounded-[var(--radius-control)] border border-line-strong bg-canvas px-3 pr-8 text-xs text-ink focus:border-brand-500 focus-ring"
                  >
                    {weekdayOptions.map(([value, label]) => (
                      <option key={value || 'any'} value={value}>
                        {label}
                      </option>
                    ))}
                  </select>
                  <IconChevronDown className="pointer-events-none absolute right-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-ink-muted" />
                </div>

                <input
                  type="date"
                  aria-label={tr('Termin od', 'Date from')}
                  title={tr('Termin od', 'Date from')}
                  value={dateFrom}
                  onChange={(event) => {
                    const val = event.target.value;
                    setDateFrom(val);
                    applyFilters({ ...currentFilters(), dateFrom: val });
                  }}
                  className="h-9 w-full rounded-[var(--radius-control)] border border-line-strong bg-canvas px-2.5 text-xs text-ink focus:border-brand-500 focus-ring"
                />

                <input
                  type="date"
                  aria-label={tr('Termin do', 'Date to')}
                  title={tr('Termin do', 'Date to')}
                  value={dateTo}
                  onChange={(event) => {
                    const val = event.target.value;
                    setDateTo(val);
                    applyFilters({ ...currentFilters(), dateTo: val });
                  }}
                  className="h-9 w-full rounded-[var(--radius-control)] border border-line-strong bg-canvas px-2.5 text-xs text-ink focus:border-brand-500 focus-ring"
                />

                <label className="inline-flex h-9 items-center gap-2 rounded-[var(--radius-control)] border border-line bg-canvas px-3 text-xs font-medium text-ink cursor-pointer whitespace-nowrap">
                  <input
                    type="checkbox"
                    checked={onlyAvailable}
                    onChange={(event) => {
                      const checked = event.target.checked;
                      setOnlyAvailable(checked);
                      applyFilters({ ...currentFilters(), onlyAvailable: checked });
                    }}
                    className="h-3.5 w-3.5 accent-brand-500"
                  />
                  {tr('Wolne miejsca', 'Available seats')}
                </label>
              </div>
            </form>

            <datalist id="search-cities">
              {(items?.available_cities ?? []).map((availableCity) => (
                <option key={availableCity} value={availableCity} />
              ))}
            </datalist>

            {hasAnyFilter ? (
              <div className="mt-3 flex flex-wrap items-center gap-2">
                {filters.deliveryMode ? (
                  <Badge tone="outline">
                    {tr('Forma:', 'Mode:')}{' '}
                    {deliveryModeLabelPl(filters.deliveryMode as DeliveryModeDto, locale)}
                  </Badge>
                ) : null}
                {filters.minPrice || filters.maxPrice ? (
                  <Badge tone="outline">
                    {tr('Cena:', 'Price:')} {filters.minPrice || '0'}–{filters.maxPrice || '∞'}{' '}
                    {tr('zł', 'PLN')}
                  </Badge>
                ) : null}
                {filters.age !== null ? (
                  <Badge tone="outline">
                    {tr(`Wiek: ${filters.age} lat`, `Age: ${filters.age} yrs`)}
                  </Badge>
                ) : null}
                {filters.dayOfWeek ? (
                  <Badge tone="outline">
                    {tr('Dzień:', 'Day:')}{' '}
                    {weekdayOptions.find(([v]) => v === filters.dayOfWeek)?.[1]}
                  </Badge>
                ) : null}
                {filters.onlyAvailable ? (
                  <Badge tone="success">
                    {tr('Tylko wolne miejsca', 'Only available seats')}
                  </Badge>
                ) : null}
                <Link
                  href="/szukaj"
                  className="text-xs font-semibold text-brand-600 hover:underline"
                >
                  {tr('Wyczyść filtry', 'Clear filters')}
                </Link>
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
                {tr('Nie udało się pobrać wyników', 'Failed to load results')}
              </p>
              <p className="mt-2 text-sm text-ink-secondary">{loadError}</p>
              <div className="mt-5 flex flex-col items-center justify-center gap-2.5 sm:flex-row">
                <button
                  type="button"
                  onClick={() => setReload((value) => value + 1)}
                  className={composeButtonClasses('primary', 'md', false)}
                >
                  {tr('Spróbuj ponownie', 'Try again')}
                </button>
                <Link
                  href="/szukaj"
                  className={composeButtonClasses('secondary', 'md', false)}
                >
                  {tr('Wyczyść filtry', 'Clear filters')}
                </Link>
              </div>
            </Card>
          ) : items && items.items.length === 0 ? (
            <Card padding="lg" className="text-center">
              <p className="font-display text-lg font-semibold text-ink">
                {tr('Brak wyników', 'No results')}
              </p>
              <p className="mt-2 text-sm text-ink-secondary">
                {tr(
                  'Nie znaleźliśmy zajęć dla podanych kryteriów. Spróbuj zmienić frazę, miasto, cenę lub kategorię.',
                  'We found no classes matching your criteria. Try changing the keyword, city, price, or category.',
                )}
              </p>
              <div className="mt-5 flex justify-center">
                <Link
                  href="/szukaj"
                  className={composeButtonClasses('primary', 'md', false)}
                >
                  {tr('Wyczyść filtry', 'Clear filters')}
                </Link>
              </div>
            </Card>
          ) : items ? (
            <div>
              <p className="text-xs font-medium uppercase tracking-[0.08em] text-ink-muted">
                {tr(
                  `Znaleziono ${items.total} · strona ${items.page} z ${items.total_pages}`,
                  `Found ${items.total} · page ${items.page} of ${items.total_pages}`,
                )}
              </p>

              <div className="mt-4 grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4">
                {items.items.map((item) => (
                  <LiveActivityCard key={item.id} activity={item} />
                ))}
              </div>

              {items.total_pages > 1 ? (
                <nav
                  aria-label={tr('Paginacja wyników', 'Results pagination')}
                  className="mt-10 flex flex-wrap items-center justify-center gap-3"
                >
                  <button
                    type="button"
                    disabled={items.page <= 1}
                    onClick={() => goToPage(items.page - 1)}
                    className={composeButtonClasses('secondary', 'md', false)}
                  >
                    {tr('Poprzednia', 'Previous')}
                  </button>
                  <span className="text-sm font-medium text-ink-secondary tabular-nums">
                    {tr(
                      `Strona ${items.page} z ${items.total_pages}`,
                      `Page ${items.page} of ${items.total_pages}`,
                    )}
                  </span>
                  <button
                    type="button"
                    disabled={items.page >= items.total_pages}
                    onClick={() => goToPage(items.page + 1)}
                    className={composeButtonClasses('secondary', 'md', false)}
                  >
                    {tr('Następna', 'Next')}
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
