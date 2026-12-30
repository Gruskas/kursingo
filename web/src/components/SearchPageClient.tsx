'use client';

import { Suspense, useEffect, useRef, useState, type FormEvent } from 'react';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';

import { CityAutocomplete } from '@/components/CityAutocomplete';
import { Footer } from '@/components/Footer';
import { LiveActivityCard } from '@/components/LiveActivityCard';
import { Navbar } from '@/components/Navbar';
import { Badge } from '@/components/design-system/Badge';
import { Button, composeButtonClasses } from '@/components/design-system/Button';
import { Card } from '@/components/design-system/Card';
import {
  IconChevronDown,
  IconLayers,
  IconLocate,
  IconMapPin,
  IconSearch,
  IconX,
} from '@/components/design-system/icons';

const SearchMap = dynamic(
  () => import('@/components/SearchMap').then((mod) => mod.SearchMap),
  {
    ssr: false,
    loading: () => (
      <div className="h-[560px] w-full animate-pulse rounded-[var(--radius-card)] border border-line bg-surface-subtle" />
    ),
  },
);

type SearchViewMode = 'list' | 'split' | 'map';
import { Container } from '@/components/design-system/Layout';
import { encodeQuery, errorMessage, getJson } from '@/lib/api';
import {
  deliveryModeLabelPl,
  resultsCountLabel,
  scheduleTypeLabelPl,
} from '@/lib/format';
import { translateCategoryName, trCurrent } from '@/lib/i18n';
import type {
  ActivityListResponse,
  ActivityScheduleType,
  CategorySummary,
  DeliveryModeDto,
} from '@/lib/types';
import { useLocale } from '@/providers/LocaleProvider';

const PER_PAGE = 12;

const SORT_SLUGS = ['featured', 'nearest', 'newest', 'price_asc', 'price_desc'] as const;
const DELIVERY_SLUGS = ['', 'in_person', 'online', 'hybrid'] as const;
const SCHEDULE_TYPE_SLUGS = ['', 'one_time', 'recurring', 'fixed_term'] as const;
const WEEKDAY_SLUGS = ['', '1', '2', '3', '4', '5', '6', '7'] as const;
const RADIUS_VALUES = ['5', '10', '15', '20', '50', '75', '100'] as const;

const DEFAULT_SORT = 'featured';
const DEFAULT_NEARBY_RADIUS = '20';

interface Filters {
  q: string;
  city: string;
  lat: number | null;
  lon: number | null;
  radiusKm: string;
  category: string;
  deliveryMode: string;
  scheduleType: string;
  maxPrice: string;
  dayOfWeek: string;
  dateFrom: string;
  dateTo: string;
  onlyAvailable: boolean;
  sort: string;
  age: number | null;
}

function parseCoord(raw: string | null, min: number, max: number): number | null {
  if (raw === null || raw.trim() === '') return null;
  const n = Number(raw);
  if (!Number.isFinite(n) || n < min || n > max) return null;
  return n;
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
  const scheduleRaw = params.get('schedule_type') ?? '';
  const scheduleType = (SCHEDULE_TYPE_SLUGS as readonly string[]).includes(scheduleRaw)
    ? scheduleRaw
    : '';
  const dowRaw = params.get('day_of_week') ?? '';
  const dayOfWeek = (WEEKDAY_SLUGS as readonly string[]).includes(dowRaw)
    ? dowRaw
    : '';

  const parsedLat = parseCoord(params.get('lat'), -90, 90);
  const parsedLon = parseCoord(params.get('lon'), -180, 180);
  const hasCoords = parsedLat !== null && parsedLon !== null;

  const radiusRaw = params.get('radius_km') ?? '';
  const radiusKm = (RADIUS_VALUES as readonly string[]).includes(radiusRaw)
    ? radiusRaw
    : '';

  return {
    q: params.get('q') ?? '',
    city: hasCoords ? '' : (params.get('city') ?? ''),
    lat: hasCoords ? parsedLat : null,
    lon: hasCoords ? parsedLon : null,
    radiusKm,
    category: params.get('category') ?? '',
    deliveryMode,
    scheduleType,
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

  const hasCoords = filters.lat !== null && filters.lon !== null;
  if (hasCoords) {
    pairs.push(['lat', String(filters.lat)]);
    pairs.push(['lon', String(filters.lon)]);
  } else if (filters.city.trim()) {
    pairs.push(['city', filters.city.trim()]);
  }

  if (filters.radiusKm && (hasCoords || filters.city.trim())) {
    pairs.push(['radius_km', filters.radiusKm]);
  }

  if (filters.category) pairs.push(['category', filters.category]);
  if (filters.deliveryMode) pairs.push(['delivery_mode', filters.deliveryMode]);
  if (filters.scheduleType) pairs.push(['schedule_type', filters.scheduleType]);
  if (filters.maxPrice.trim()) {
    const minor = parseZlotyToMinor(filters.maxPrice);
    if (minor !== null) {
      pairs.push(
        forApi
          ? ['max_price_minor', String(minor)]
          : ['max_price', filters.maxPrice.trim()],
      );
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

function buildApiUrl(filters: Filters, page: number, locale: string): string {
  const pairs = filterPairs(filters, true);
  if (page > 1) pairs.push(['page', String(page)]);
  pairs.push(['per_page', String(PER_PAGE)]);
  pairs.push(['locale', locale]);
  return `/api/v1/activities?${encodeQuery(pairs)}`;
}

function readPage(params: URLSearchParams): number {
  const raw = params.get('page');
  const page = raw === null ? Number.NaN : Number(raw);
  return Number.isInteger(page) && page > 0 ? page : 1;
}

interface SearchInitialProps {
  initialCategories?: CategorySummary[] | null;
  initialResponse?: ActivityListResponse | null;
  initialQueryKey?: string;
}

function SearchContent({
  initialCategories,
  initialResponse,
  initialQueryKey,
}: SearchInitialProps) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { locale, tr } = useLocale();
  const urlKey = searchParams.toString();
  const filters = readFilters(new URLSearchParams(urlKey));
  const usedSsrRef = useRef(
    Boolean(initialResponse) && initialQueryKey === urlKey,
  );

  const sortOptions: Array<[string, string]> = [
    ['featured', tr('Polecane', 'Featured')],
    ['nearest', tr('Najbliżej Ciebie', 'Nearest to you')],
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

  const scheduleTypeOptions: Array<[string, string]> = [
    ['', tr('Wszystkie typy', 'All schedule types')],
    ['one_time', tr('Jednorazowe', 'One-time')],
    ['recurring', tr('Powtarzalne', 'Recurring')],
    ['fixed_term', tr('Na czas określony', 'Fixed-term')],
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
  const [coords, setCoords] = useState<{ lat: number; lon: number } | null>(
    filters.lat !== null && filters.lon !== null
      ? { lat: filters.lat, lon: filters.lon }
      : null,
  );
  const [radiusKm, setRadiusKm] = useState(filters.radiusKm);
  const [category, setCategory] = useState(filters.category);
  const [deliveryMode, setDeliveryMode] = useState(filters.deliveryMode);
  const [scheduleType, setScheduleType] = useState(filters.scheduleType);
  const [maxPrice, setMaxPrice] = useState(filters.maxPrice);
  const [dayOfWeek, setDayOfWeek] = useState(filters.dayOfWeek);
  const [dateFrom, setDateFrom] = useState(filters.dateFrom);
  const [dateTo, setDateTo] = useState(filters.dateTo);
  const [onlyAvailable, setOnlyAvailable] = useState(filters.onlyAvailable);
  const [ageInput, setAgeInput] = useState(
    filters.age === null ? '' : String(filters.age),
  );
  const [sort, setSort] = useState(filters.sort);

  const [locating, setLocating] = useState(false);
  const [geoError, setGeoError] = useState<string | null>(null);

  const [categories, setCategories] = useState<CategorySummary[]>(
    () => initialCategories ?? [],
  );
  const [items, setItems] = useState<ActivityListResponse | null>(() =>
    initialResponse && initialQueryKey === urlKey ? initialResponse : null,
  );
  const [loadError, setLoadError] = useState<string | null>(null);
  const [loading, setLoading] = useState(
    () => !(initialResponse && initialQueryKey === urlKey),
  );
  const [reload, setReload] = useState(0);
  const [viewMode, setViewMode] = useState<SearchViewMode>('list');
  const [hoveredActivityId, setHoveredActivityId] = useState<string | null>(null);

  useEffect(() => {
    if (initialCategories && initialCategories.length > 0) return;
    const controller = new AbortController();
    getJson<CategorySummary[]>('/api/v1/categories', { signal: controller.signal })
      .then((cats) => setCategories(cats))
      .catch(() => {
        // non-blocking
      });
    return () => controller.abort();
  }, [initialCategories]);

  useEffect(() => {
    const next = readFilters(new URLSearchParams(urlKey));
    setQuery(next.q);
    setCity(next.city);
    setCoords(
      next.lat !== null && next.lon !== null
        ? { lat: next.lat, lon: next.lon }
        : null,
    );
    setRadiusKm(next.radiusKm);
    setCategory(next.category);
    setDeliveryMode(next.deliveryMode);
    setScheduleType(next.scheduleType);
    setMaxPrice(next.maxPrice);
    setDayOfWeek(next.dayOfWeek);
    setDateFrom(next.dateFrom);
    setDateTo(next.dateTo);
    setOnlyAvailable(next.onlyAvailable);
    setAgeInput(next.age === null ? '' : String(next.age));
    setSort(next.sort);
  }, [urlKey]);

  useEffect(() => {
    if (
      usedSsrRef.current &&
      reload === 0 &&
      urlKey === initialQueryKey &&
      locale === 'pl'
    ) {
      usedSsrRef.current = false;
      return;
    }
    usedSsrRef.current = false;
    const controller = new AbortController();
    const params = new URLSearchParams(urlKey);
    const currentFilters = readFilters(params);
    const currentPage = readPage(params);
    const url = buildApiUrl(currentFilters, currentPage, locale);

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
            trCurrent('Nie udało się pobrać wyników.', 'Failed to load results.'),
          ),
        );
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });

    return () => controller.abort();
  }, [urlKey, reload, initialQueryKey, locale]);

  const parseAgeFilter = (raw: string): number | null => {
    const trimmed = raw.trim();
    if (trimmed === '') return null;
    const n = Number(trimmed);
    return Number.isInteger(n) && n >= 0 && n <= 120 ? n : null;
  };

  const currentFilters = (): Filters => ({
    q: query.trim(),
    city: coords ? '' : city.trim(),
    lat: coords?.lat ?? null,
    lon: coords?.lon ?? null,
    radiusKm,
    category,
    deliveryMode,
    scheduleType,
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

  const requestNearbyLocation = () => {
    setGeoError(null);
    if (typeof navigator === 'undefined' || !('geolocation' in navigator)) {
      setGeoError(
        tr(
          'Twoja przeglądarka nie obsługuje geolokalizacji. Wpisz miasto i wybierz promień w km.',
          'Your browser does not support geolocation. Enter a city and choose a radius in km.',
        ),
      );
      return;
    }

    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (position) => {
        setLocating(false);
        const lat = Number(position.coords.latitude.toFixed(4));
        const lon = Number(position.coords.longitude.toFixed(4));
        const nextRadius = radiusKm || DEFAULT_NEARBY_RADIUS;
        const nextDelivery = deliveryMode === 'online' ? '' : deliveryMode;

        setCoords({ lat, lon });
        setCity('');
        setRadiusKm(nextRadius);
        setDeliveryMode(nextDelivery);
        setSort('nearest');

        applyFilters({
          ...currentFilters(),
          city: '',
          lat,
          lon,
          radiusKm: nextRadius,
          deliveryMode: nextDelivery,
          sort: 'nearest',
        });
      },
      (err) => {
        setLocating(false);
        if (err.code === err.PERMISSION_DENIED) {
          setGeoError(
            tr(
              'Dostęp do lokalizacji został zablokowany. Zezwól na lokalizację w przeglądarce albo wpisz swoje miasto i wybierz promień w km.',
              'Location access was denied. Allow location in your browser or enter your city and select a radius in km.',
            ),
          );
        } else {
          setGeoError(
            tr(
              'Nie udało się ustalić Twojej lokalizacji. Spróbuj ponownie lub wpisz swoje miasto.',
              'Could not determine your location. Try again or enter your city.',
            ),
          );
        }
      },
      { enableHighAccuracy: false, timeout: 10_000, maximumAge: 300_000 },
    );
  };

  const toggleNearby = () => {
    if (coords) {
      setGeoError(null);
      setCoords(null);
      setRadiusKm('');
      const nextSort = sort === 'nearest' ? DEFAULT_SORT : sort;
      setSort(nextSort);
      applyFilters({
        ...currentFilters(),
        lat: null,
        lon: null,
        radiusKm: '',
        sort: nextSort,
      });
      return;
    }
    requestNearbyLocation();
  };

  const onSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    applyFilters(currentFilters());
  };

  const goToPage = (target: number) => {
    const params = new URLSearchParams(urlKey);
    router.push(buildHref(readFilters(params), target));
  };

  const isNearbyActive = coords !== null;
  const hasLocationTarget = isNearbyActive || city.trim().length > 0;
  const isOnlineOnly = deliveryMode === 'online';

  const hasAnyFilter =
    Boolean(filters.q) ||
    Boolean(filters.city) ||
    (filters.lat !== null && filters.lon !== null) ||
    Boolean(filters.radiusKm) ||
    Boolean(filters.category) ||
    Boolean(filters.deliveryMode) ||
    Boolean(filters.scheduleType) ||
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
              {/* Row 1: Primary search — keyword, city autocomplete, radius, "Najbliżej Ciebie", category, search */}
              <div className="grid gap-2 md:grid-cols-2 lg:grid-cols-[1.3fr_0.95fr_0.65fr_auto_0.85fr_auto] lg:items-center">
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

                <CityAutocomplete
                  id="search-city"
                  value={city}
                  disabled={isOnlineOnly}
                  placeholder={
                    isNearbyActive
                      ? tr('Twoja lokalizacja', 'Your location')
                      : tr('Miasto', 'City')
                  }
                  ariaLabel={tr('Miasto', 'City')}
                  onChange={(nextCity) => {
                    setGeoError(null);
                    setCity(nextCity);
                    if (nextCity.trim() && coords) {
                      setCoords(null);
                    }
                    if (!nextCity.trim() && !coords && radiusKm) {
                      setRadiusKm('');
                    }
                  }}
                  onSelect={(selected) => {
                    const nextDelivery = deliveryMode === 'online' ? '' : deliveryMode;
                    setCoords(null);
                    setDeliveryMode(nextDelivery);
                    applyFilters({
                      ...currentFilters(),
                      city: selected.name,
                      lat: null,
                      lon: null,
                      deliveryMode: nextDelivery,
                    });
                  }}
                />

                <div className="relative flex items-center">
                  <label htmlFor="search-radius" className="sr-only">
                    {tr('Promień wyszukiwania (km)', 'Search radius (km)')}
                  </label>
                  <select
                    id="search-radius"
                    value={hasLocationTarget ? radiusKm : ''}
                    disabled={!hasLocationTarget || isOnlineOnly}
                    title={
                      !hasLocationTarget
                        ? tr(
                            'Wpisz miasto lub kliknij „Najbliżej Ciebie”, aby ustawić promień',
                            'Enter a city or click "Nearest to you" to set a radius',
                          )
                        : tr('Maksymalna odległość w kilometrach', 'Maximum distance in kilometers')
                    }
                    onChange={(event) => {
                      const val = event.target.value;
                      setRadiusKm(val);
                      applyFilters({ ...currentFilters(), radiusKm: val });
                    }}
                    className="h-11 w-full cursor-pointer appearance-none rounded-[var(--radius-control)] border border-line-strong bg-surface px-3 pr-8 text-sm text-ink shadow-xs focus:border-brand-500 focus-ring disabled:cursor-not-allowed disabled:opacity-55"
                  >
                    {!hasLocationTarget ? (
                      <option value="">{tr('Promień (km)', 'Radius (km)')}</option>
                    ) : isNearbyActive ? (
                      <option value="">{tr('Bez limitu km', 'Any distance')}</option>
                    ) : (
                      <option value="">{tr('Tylko miasto', 'City only')}</option>
                    )}
                    {RADIUS_VALUES.map((km) => (
                      <option key={km} value={km}>
                        {isNearbyActive
                          ? tr(`Do ${km} km`, `Within ${km} km`)
                          : `+${km} km`}
                      </option>
                    ))}
                  </select>
                  <span className="pointer-events-none absolute right-2.5 flex items-center text-ink-muted">
                    <IconChevronDown className="h-4 w-4" />
                  </span>
                </div>

                <button
                  type="button"
                  onClick={toggleNearby}
                  disabled={locating}
                  aria-pressed={isNearbyActive}
                  title={
                    isNearbyActive
                      ? tr('Wyłącz filtr „Najbliżej Ciebie”', 'Turn off "Nearest to you"')
                      : tr(
                          'Pokaż zajęcia w Twojej okolicy',
                          'Show classes near your location',
                        )
                  }
                  className={`inline-flex h-11 items-center justify-center gap-2 rounded-[var(--radius-control)] border px-3.5 text-sm font-medium whitespace-nowrap transition-colors cursor-pointer focus-ring disabled:opacity-60 ${
                    isNearbyActive
                      ? 'border-brand-500 bg-brand-500/12 text-brand-700 dark:border-brand-400 dark:bg-brand-500/20 dark:text-brand-200'
                      : 'border-line-strong bg-surface text-ink hover:border-brand-400 hover:bg-surface-subtle'
                  }`}
                >
                  <IconLocate
                    className={`h-4 w-4 ${locating ? 'animate-pulse text-brand-500' : isNearbyActive ? 'text-brand-600 dark:text-brand-300' : 'text-ink-muted'}`}
                  />
                  <span>
                    {locating
                      ? tr('Lokalizuję...', 'Locating...')
                      : tr('Najbliżej Ciebie', 'Nearest to you')}
                  </span>
                </button>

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

                <div>
                  <Button type="submit" variant="primary" size="md" fullWidth>
                    {tr('Szukaj', 'Search')}
                  </Button>
                </div>
              </div>

              {/* Row 2: Secondary filters — delivery mode, schedule type, age, max price, weekday, date range, availability, sort */}
              <div className="grid gap-2 border-t border-line pt-3 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-[0.8fr_0.9fr_0.5fr_0.7fr_0.8fr_0.8fr_0.8fr_auto_0.9fr] xl:items-center">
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
                      if (val === 'online') {
                        setCity('');
                        setCoords(null);
                        setRadiusKm('');
                        const nextSort = sort === 'nearest' ? DEFAULT_SORT : sort;
                        setSort(nextSort);
                        applyFilters({
                          ...currentFilters(),
                          deliveryMode: val,
                          city: '',
                          lat: null,
                          lon: null,
                          radiusKm: '',
                          sort: nextSort,
                        });
                      } else {
                        applyFilters({ ...currentFilters(), deliveryMode: val });
                      }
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

                <div className="relative">
                  <label htmlFor="search-schedule-type" className="sr-only">
                    {tr('Typ zajęć', 'Schedule type')}
                  </label>
                  <select
                    id="search-schedule-type"
                    value={scheduleType}
                    onChange={(event) => {
                      const val = event.target.value;
                      setScheduleType(val);
                      applyFilters({ ...currentFilters(), scheduleType: val });
                    }}
                    className="h-9 w-full cursor-pointer appearance-none rounded-[var(--radius-control)] border border-line-strong bg-canvas px-3 pr-8 text-xs text-ink focus:border-brand-500 focus-ring"
                  >
                    {scheduleTypeOptions.map(([value, label]) => (
                      <option key={value || 'all'} value={value}>
                        {label}
                      </option>
                    ))}
                  </select>
                  <IconChevronDown className="pointer-events-none absolute right-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-ink-muted" />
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
                    className="h-9 w-full rounded-[var(--radius-control)] border border-line-strong bg-canvas px-3 text-xs text-ink placeholder:text-ink-muted focus:border-brand-500 focus-ring"
                  />
                </div>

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

                <div className="relative">
                  <label htmlFor="search-sort" className="sr-only">
                    {tr('Sortowanie', 'Sort by')}
                  </label>
                  <select
                    id="search-sort"
                    value={sort}
                    onChange={(event) => {
                      const val = event.target.value;
                      if (val === 'nearest' && !coords && !city.trim()) {
                        requestNearbyLocation();
                        return;
                      }
                      setSort(val);
                      applyFilters({ ...currentFilters(), sort: val });
                    }}
                    className="h-9 w-full cursor-pointer appearance-none rounded-[var(--radius-control)] border border-line-strong bg-canvas px-3 pr-8 text-xs text-ink focus:border-brand-500 focus-ring"
                  >
                    {sortOptions.map(([slug, label]) => (
                      <option key={slug} value={slug}>
                        {label}
                      </option>
                    ))}
                  </select>
                  <IconChevronDown className="pointer-events-none absolute right-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-ink-muted" />
                </div>
              </div>
            </form>

            {geoError ? (
              <div
                role="alert"
                className="mt-3 flex items-center justify-between gap-3 rounded-[var(--radius-control)] border border-warning-600/30 bg-warning-50 px-3.5 py-2.5 text-xs text-warning-600 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-200"
              >
                <span>{geoError}</span>
                <button
                  type="button"
                  onClick={() => setGeoError(null)}
                  aria-label={tr('Zamknij komunikat', 'Dismiss message')}
                  className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full hover:bg-black/10 cursor-pointer"
                >
                  <IconX className="h-3.5 w-3.5" />
                </button>
              </div>
            ) : null}

            {hasAnyFilter ? (
              <div className="mt-3 flex flex-wrap items-center gap-2">
                {filters.lat !== null && filters.lon !== null ? (
                  <Badge tone="brand">
                    <IconLocate className="h-3 w-3" />
                    {filters.radiusKm
                      ? tr(
                          `Najbliżej Ciebie · do ${filters.radiusKm} km`,
                          `Nearest to you · within ${filters.radiusKm} km`,
                        )
                      : tr('Najbliżej Ciebie', 'Nearest to you')}
                    <button
                      type="button"
                      onClick={() =>
                        applyFilters({
                          ...filters,
                          lat: null,
                          lon: null,
                          radiusKm: '',
                          sort: filters.sort === 'nearest' ? DEFAULT_SORT : filters.sort,
                        })
                      }
                      aria-label={tr('Usuń filtr lokalizacji', 'Remove location filter')}
                      className="ml-0.5 inline-flex items-center hover:opacity-75 cursor-pointer"
                    >
                      <IconX className="h-3 w-3" />
                    </button>
                  </Badge>
                ) : filters.city ? (
                  <Badge tone="outline">
                    {filters.radiusKm
                      ? `${filters.city} (+${filters.radiusKm} km)`
                      : filters.city}
                    <button
                      type="button"
                      onClick={() =>
                        applyFilters({ ...filters, city: '', radiusKm: '' })
                      }
                      aria-label={tr('Usuń filtr miasta', 'Remove city filter')}
                      className="ml-0.5 inline-flex items-center hover:opacity-75 cursor-pointer"
                    >
                      <IconX className="h-3 w-3" />
                    </button>
                  </Badge>
                ) : null}
                {filters.deliveryMode ? (
                  <Badge tone="outline">
                    {tr('Forma:', 'Mode:')}{' '}
                    {deliveryModeLabelPl(filters.deliveryMode as DeliveryModeDto, locale)}
                  </Badge>
                ) : null}
                {filters.scheduleType ? (
                  <Badge tone="outline">
                    {tr('Typ:', 'Type:')}{' '}
                    {scheduleTypeLabelPl(
                      filters.scheduleType as ActivityScheduleType,
                      locale,
                    )}
                    <button
                      type="button"
                      onClick={() =>
                        applyFilters({ ...filters, scheduleType: '' })
                      }
                      aria-label={tr('Usuń filtr typu zajęć', 'Remove schedule type filter')}
                      className="ml-0.5 inline-flex items-center hover:opacity-75 cursor-pointer"
                    >
                      <IconX className="h-3 w-3" />
                    </button>
                  </Badge>
                ) : null}
                {filters.maxPrice ? (
                  <Badge tone="outline">
                    {tr(`Cena do ${filters.maxPrice} zł`, `Up to ${filters.maxPrice} PLN`)}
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
                  'Nie znaleźliśmy zajęć dla podanych kryteriów. Spróbuj zwiększyć promień, zmienić miasto, frazę lub kategorię.',
                  'We found no classes matching your criteria. Try increasing the radius, changing the city, keyword, or category.',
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
              <div className="flex flex-wrap items-center justify-between gap-3">
                <p className="text-xs font-medium uppercase tracking-[0.08em] text-ink-muted">
                  {tr(
                    `Znaleziono ${items.total} · strona ${items.page} z ${items.total_pages}`,
                    `Found ${items.total} · page ${items.page} of ${items.total_pages}`,
                  )}
                </p>

                <div
                  role="tablist"
                  aria-label={tr('Widok wyników', 'Results view')}
                  className="inline-flex items-center gap-1 rounded-[var(--radius-control)] border border-line bg-surface p-1 shadow-xs"
                >
                  {(
                    [
                      ['list', tr('Lista', 'List'), false],
                      ['split', tr('Lista + Mapa', 'Split'), true],
                      ['map', tr('Mapa', 'Map'), false],
                    ] as const
                  ).map(([mode, label, desktopOnly]) => {
                    const active = viewMode === mode;
                    return (
                      <button
                        key={mode}
                        type="button"
                        role="tab"
                        aria-selected={active}
                        onClick={() => setViewMode(mode)}
                        className={`${desktopOnly ? 'hidden lg:inline-flex' : 'inline-flex'} items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-semibold transition-colors cursor-pointer ${
                          active
                            ? 'bg-brand-500 text-white shadow-xs'
                            : 'text-ink-secondary hover:bg-surface-subtle hover:text-ink'
                        }`}
                      >
                        {mode === 'map' ? (
                          <IconMapPin className="h-3.5 w-3.5" />
                        ) : mode === 'split' ? (
                          <IconLayers className="h-3.5 w-3.5" />
                        ) : null}
                        {label}
                      </button>
                    );
                  })}
                </div>
              </div>

              {viewMode === 'map' ? (
                <div className="mt-4">
                  <SearchMap
                    activities={items.items}
                    hoveredId={hoveredActivityId}
                    onHoverId={setHoveredActivityId}
                    onSearchArea={(lat, lon, rKm) => {
                      setCoords({ lat, lon });
                      setCity('');
                      setRadiusKm(String(rKm));
                      setSort('nearest');
                      applyFilters({
                        ...currentFilters(),
                        city: '',
                        lat,
                        lon,
                        radiusKm: String(rKm),
                        sort: 'nearest',
                      });
                    }}
                    className="h-[620px]"
                  />
                </div>
              ) : viewMode === 'split' ? (
                <div className="mt-4 grid gap-6 lg:grid-cols-[minmax(0,1fr)_minmax(24rem,44%)] lg:items-start">
                  <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
                    {items.items.map((item) => (
                      <div
                        key={item.id}
                        onMouseEnter={() => setHoveredActivityId(item.id)}
                        onMouseLeave={() => setHoveredActivityId(null)}
                        className={`rounded-[var(--radius-card)] transition-shadow ${
                          hoveredActivityId === item.id ? 'ring-2 ring-brand-500/40' : ''
                        }`}
                      >
                        <LiveActivityCard activity={item} />
                      </div>
                    ))}
                  </div>
                  <div className="lg:sticky lg:top-20">
                    <SearchMap
                      activities={items.items}
                      hoveredId={hoveredActivityId}
                      onHoverId={setHoveredActivityId}
                      onSearchArea={(lat, lon, rKm) => {
                        setCoords({ lat, lon });
                        setCity('');
                        setRadiusKm(String(rKm));
                        setSort('nearest');
                        applyFilters({
                          ...currentFilters(),
                          city: '',
                          lat,
                          lon,
                          radiusKm: String(rKm),
                          sort: 'nearest',
                        });
                      }}
                      className="h-[calc(100vh-7rem)] min-h-[520px]"
                    />
                  </div>
                </div>
              ) : (
                <div className="mt-4 grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4">
                  {items.items.map((item) => (
                    <LiveActivityCard key={item.id} activity={item} />
                  ))}
                </div>
              )}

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

export default function SearchPage(props: SearchInitialProps = {}) {
  return (
    <Suspense fallback={null}>
      <SearchContent {...props} />
    </Suspense>
  );
}
