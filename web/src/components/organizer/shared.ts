import {
  bookingStatusLabelPl,
  formatPriceMinor,
  isValidSlug,
  parsePriceMinorInput,
  priceInputValue,
  priceUnitSuffixPl,
  safeWebsiteUrl,
} from '@/lib/format';
import type { BadgeTone } from '@/components/design-system/Badge';
import type {
  AccountRole,
  ActivityStatusDto,
  ActivityUpsertRequest,
  BookingStatus,
  CategorySummary,
  DeliveryModeDto,
  GroupUpsertRequest,
  OrganizerActivitySummary,
  OrganizerRosterEntry,
  OrganizerRosterResponse,
  PriceUnitDto,
} from '@/lib/types';

export const INPUT_CLASS =
  'h-11 w-full rounded-[var(--radius-control)] border border-line-strong bg-surface px-3.5 text-sm text-ink placeholder:text-ink-muted shadow-xs transition-colors duration-150 hover:border-brand-300 focus:border-brand-500 focus-ring';
export const SELECT_CLASS =
  'h-11 w-full appearance-none rounded-[var(--radius-control)] border border-line-strong bg-surface px-3.5 pr-9 text-sm text-ink shadow-xs transition-colors duration-150 hover:border-brand-300 focus:border-brand-500 focus-ring cursor-pointer';
export const TEXTAREA_CLASS =
  'w-full rounded-[var(--radius-control)] border border-line-strong bg-surface px-3.5 py-2.5 text-sm text-ink placeholder:text-ink-muted shadow-xs transition-colors duration-150 hover:border-brand-300 focus:border-brand-500 focus-ring';
export const LABEL_CLASS = 'text-xs font-medium text-ink-secondary';

export const DELIVERY_OPTIONS: Array<[DeliveryModeDto, string]> = [
  ['in_person', 'Stacjonarnie'],
  ['online', 'Online'],
  ['hybrid', 'Hybrydowo'],
];

export const PRICE_UNIT_OPTIONS: Array<[PriceUnitDto, string]> = [
  ['session', 'za zajęcia'],
  ['week', 'za tydzień'],
  ['month', 'za miesiąc'],
  ['year', 'za rok'],
  ['course', 'za kurs'],
  ['workshop', 'za warsztat'],
];

export const AGE_CATEGORY_PRESETS: Array<[string, string]> = [
  ['', 'Bez ograniczeń'],
  ['4-7 lat', '4–7 lat'],
  ['8-12 lat', '8–12 lat'],
  ['8-17 lat', '8–17 lat'],
  ['13-17 lat', '13–17 lat'],
  ['18+', 'Dorośli 18+'],
];

/** Publication choice exposed to organizers: public listing or private (unpublished). */
export const PUBLICATION_OPTIONS: Array<[ActivityStatusDto, string]> = [
  ['published', 'Publiczne'],
  ['draft', 'Prywatne'],
];

export interface InitialGroupDraft {
  key: number;
  name: string;
  capacity: string;
  scheduleLabel: string;
}

export interface ActivityForm {
  id: string | null;
  slug: string;
  title: string;
  summary: string;
  description: string;
  categorySlug: string;
  deliveryMode: string;
  priceZloty: string;
  priceUnit: string;
  ageCategory: string;
  city: string;
  addressLine: string;
  coverImageUrl: string;
  status: string;
  initialGroups: InitialGroupDraft[];
}

export function formatAgeCategoryInput(
  minAge: number | null,
  maxAge: number | null,
): string {
  if (minAge !== null && maxAge !== null) {
    return minAge === maxAge ? `${minAge} lat` : `${minAge}-${maxAge} lat`;
  }
  if (minAge !== null) return `${minAge}+`;
  if (maxAge !== null) return `do ${maxAge} lat`;
  return '';
}

export function parseAgeCategoryInput(raw: string): {
  minAge: number | null;
  maxAge: number | null;
} {
  const cleaned = raw
    .trim()
    .toLowerCase()
    .replace(/\u2013|\u2014/g, '-')
    .replace(/\s+/g, ' ');

  if (
    cleaned === '' ||
    cleaned === 'bez ograniczeń' ||
    cleaned === 'bez ograniczen' ||
    cleaned === 'wszystkie' ||
    cleaned === 'każdy' ||
    cleaned === 'kazdy'
  ) {
    return { minAge: null, maxAge: null };
  }

  const stripUnits = cleaned
    .replace(/\b(lat|lata|rok|roku|r\.?\s*ż\.?|r\.?\s*z\.?)\b/g, '')
    .trim();

  const validateBound = (value: number): number => {
    if (!Number.isInteger(value) || value < 0 || value > 120) {
      throw new Error('Wiek uczestników musi mieścić się w przedziale 0–120 lat.');
    }
    return value;
  };

  // Range: "8-17", "8 - 17", "od 8 do 17"
  const rangeMatch =
    stripUnits.match(/^(?:od\s+)?(\d{1,3})\s*(?:-|do)\s*(\d{1,3})$/) ?? null;
  if (rangeMatch) {
    const minAge = validateBound(Number(rangeMatch[1]));
    const maxAge = validateBound(Number(rangeMatch[2]));
    if (minAge > maxAge) {
      throw new Error('Wiek minimalny nie może być większy niż maksymalny.');
    }
    return { minAge, maxAge };
  }

  // Minimum only: "18+", "od 12", "dorośli 18+"
  const minMatch =
    stripUnits.match(/^(?:dorośli\s+|dorosli\s+)?(\d{1,3})\s*\+$/) ??
    stripUnits.match(/^od\s+(\d{1,3})$/);
  if (minMatch) {
    return { minAge: validateBound(Number(minMatch[1])), maxAge: null };
  }

  // Maximum only: "do 12"
  const maxMatch = stripUnits.match(/^do\s+(\d{1,3})$/);
  if (maxMatch) {
    return { minAge: null, maxAge: validateBound(Number(maxMatch[1])) };
  }

  // Single age: "10"
  const singleMatch = stripUnits.match(/^(\d{1,3})$/);
  if (singleMatch) {
    const age = validateBound(Number(singleMatch[1]));
    return { minAge: age, maxAge: age };
  }

  throw new Error(
    'Podaj kategorię wiekową np. 8-17 lat, 18+ lub do 12 lat (albo zostaw puste dla każdego wieku).',
  );
}

export function newActivityForm(categories: CategorySummary[]): ActivityForm {
  return {
    id: null,
    slug: '',
    title: '',
    summary: '',
    description: '',
    categorySlug: categories[0]?.slug ?? '',
    deliveryMode: 'in_person',
    priceZloty: '',
    priceUnit: 'session',
    ageCategory: '',
    city: '',
    addressLine: '',
    coverImageUrl: '',
    status: 'draft',
    initialGroups: [{ key: 1, name: 'Grupa 1', capacity: '12', scheduleLabel: '' }],
  };
}

export function activityFormFromSummary(
  activity: OrganizerActivitySummary,
): ActivityForm {
  return {
    id: activity.id,
    slug: activity.slug,
    title: activity.title,
    summary: activity.summary,
    description: activity.description,
    categorySlug: activity.category_slug,
    deliveryMode: activity.delivery_mode,
    priceZloty: priceInputValue(activity.price_minor),
    priceUnit: activity.price_unit,
    ageCategory: formatAgeCategoryInput(
      activity.min_age_years,
      activity.max_age_years,
    ),
    city: activity.city ?? '',
    addressLine: activity.address_line ?? '',
    coverImageUrl: activity.cover_image_url ?? '',
    status: activity.status,
    initialGroups: [],
  };
}

export function trimmedOption(raw: string): string | null {
  const trimmed = raw.trim();
  return trimmed ? trimmed : null;
}

export function parseOptionalAge(raw: string): number | null {
  const trimmed = raw.trim();
  if (trimmed === '') return null;
  const age = Number(trimmed);
  if (!Number.isInteger(age)) throw new Error('Wiek musi być liczbą całkowitą.');
  if (age < 0 || age > 120) {
    throw new Error('Wiek uczestników musi mieścić się w przedziale 0–120 lat.');
  }
  return age;
}

export function parseOptionalPositiveInt(raw: string): number | null {
  const trimmed = raw.trim();
  if (trimmed === '') return null;
  const value = Number(trimmed);
  if (!Number.isInteger(value)) throw new Error('Liczba miejsc musi być liczbą całkowitą.');
  if (value <= 0 || value > 10_000) {
    throw new Error('Liczba miejsc musi być większa od zera.');
  }
  return value;
}

export function hasOrganizerAccess(roles: AccountRole[] | undefined): boolean {
  return Boolean(roles?.some((role) => role === 'organizer' || role === 'admin'));
}

export function validateGroup(group: GroupUpsertRequest): string | null {
  const name = group.name.trim();
  if (name === '' || Array.from(name).length > 120) {
    return 'Nazwa grupy jest wymagana (maks. 120 znaków).';
  }
  if (group.capacity <= 0 || group.capacity > 10_000) {
    return 'Liczba miejsc musi być większa od zera.';
  }
  if (
    group.schedule_label &&
    Array.from(group.schedule_label).length > 120
  ) {
    return 'Etykieta harmonogramu może mieć maksymalnie 120 znaków.';
  }
  return null;
}

export function validateActivityRequest(request: ActivityUpsertRequest): string | null {
  const title = request.title.trim();
  if (title === '' || Array.from(title).length > 140) {
    return 'Tytuł zajęć jest wymagany (maks. 140 znaków).';
  }
  const summary = request.summary.trim();
  if (summary === '' || Array.from(summary).length > 280) {
    return 'Krótki opis jest wymagany (maks. 280 znaków).';
  }
  if (request.description.trim() === '') {
    return 'Pełny opis zajęć jest wymagany.';
  }
  if (request.category_slug.trim() === '') {
    return 'Wybierz kategorię zajęć.';
  }
  if (request.price_minor < 0) {
    return 'Cena nie może być ujemna.';
  }
  if (
    request.min_age_years !== null &&
    request.min_age_years !== undefined &&
    request.max_age_years !== null &&
    request.max_age_years !== undefined &&
    request.min_age_years > request.max_age_years
  ) {
    return 'Wiek minimalny nie może być większy niż maksymalny.';
  }
  for (const age of [request.min_age_years, request.max_age_years]) {
    if (age !== null && age !== undefined && (age < 0 || age > 120)) {
      return 'Wiek uczestników musi mieścić się w przedziale 0–120 lat.';
    }
  }
  const slug = request.slug?.trim().toLowerCase();
  if (slug && !isValidSlug(slug)) {
    return 'Adres (slug) może zawierać tylko małe litery, cyfry i myślniki.';
  }
  if (request.initial_groups.length > 50) {
    return 'Jednorazowo możesz utworzyć maksymalnie 50 grup.';
  }
  for (const group of request.initial_groups) {
    const error = validateGroup(group);
    if (error) return error;
  }
  return null;
}

export function activityFormIntoRequest(form: ActivityForm): ActivityUpsertRequest {
  const priceMinor = parsePriceMinorInput(form.priceZloty);
  const { minAge, maxAge } = parseAgeCategoryInput(form.ageCategory);

  const initialGroups: GroupUpsertRequest[] = [];
  if (form.id === null) {
    form.initialGroups.forEach((draft, index) => {
      const name = draft.name.trim();
      if (name === '') throw new Error(`Podaj nazwę grupy #${index + 1}.`);
      const capacity = parseOptionalPositiveInt(draft.capacity);
      if (capacity === null) {
        throw new Error(`Podaj liczbę miejsc dla grupy „${name}”.`);
      }
      const group: GroupUpsertRequest = {
        name,
        schedule_label: trimmedOption(draft.scheduleLabel),
        capacity,
        starts_on: null,
        ends_on: null,
        is_active: true,
      };
      const error = validateGroup(group);
      if (error) throw new Error(error);
      initialGroups.push(group);
    });
  }

  const request: ActivityUpsertRequest = {
    slug: trimmedOption(form.slug),
    title: form.title,
    summary: form.summary,
    description: form.description,
    category_slug: form.categorySlug,
    delivery_mode: form.deliveryMode as DeliveryModeDto,
    price_minor: priceMinor,
    price_unit: form.priceUnit as PriceUnitDto,
    min_age_years: minAge,
    max_age_years: maxAge,
    city: trimmedOption(form.city),
    address_line: trimmedOption(form.addressLine),
    cover_image_url: trimmedOption(form.coverImageUrl),
    status: form.status as ActivityStatusDto,
    initial_groups: initialGroups,
  };

  const error = validateActivityRequest(request);
  if (error) throw new Error(error);
  return request;
}

export function activityRequestFromSummary(
  activity: OrganizerActivitySummary,
  status: ActivityStatusDto,
): ActivityUpsertRequest {
  const request: ActivityUpsertRequest = {
    slug: activity.slug,
    title: activity.title,
    summary: activity.summary,
    description: activity.description,
    category_slug: activity.category_slug,
    delivery_mode: activity.delivery_mode,
    price_minor: activity.price_minor,
    price_unit: activity.price_unit,
    min_age_years: activity.min_age_years,
    max_age_years: activity.max_age_years,
    city: activity.city,
    address_line: activity.address_line,
    cover_image_url: activity.cover_image_url,
    status,
    initial_groups: [],
  };
  const error = validateActivityRequest(request);
  if (error) throw new Error(error);
  return request;
}

export function statusTone(status: ActivityStatusDto): BadgeTone {
  if (status === 'draft') return 'warning';
  if (status === 'published') return 'success';
  return 'neutral';
}

export function sessionStatusLabel(raw: string): string {
  const value = raw.trim().toLowerCase();
  if (value === 'scheduled') return 'Zaplanowane';
  if (value === 'cancelled' || value === 'canceled') return 'Odwołane';
  if (value === 'completed') return 'Zakończone';
  return value === '' ? 'Zaplanowane' : raw;
}

export function sessionStatusTone(raw: string): BadgeTone {
  const value = raw.trim().toLowerCase();
  if (value === 'cancelled' || value === 'canceled') return 'neutral';
  if (value === 'completed') return 'outline';
  return 'success';
}

export function rosterStatusLabel(raw: string): string {
  const status = raw.trim().toLowerCase();
  const known: BookingStatus[] = ['confirmed', 'cancelled', 'attended', 'no_show'];
  return known.includes(status as BookingStatus)
    ? bookingStatusLabelPl(status as BookingStatus)
    : raw;
}

export function rosterStatusTone(raw: string): BadgeTone {
  const value = raw.trim().toLowerCase();
  if (value === 'confirmed') return 'success';
  if (value === 'cancelled') return 'neutral';
  if (value === 'attended') return 'brand';
  if (value === 'no_show') return 'warning';
  return 'outline';
}

export function displayInitial(name: string): string {
  const first = Array.from(name.trim())[0];
  return first ? first.toUpperCase() : '?';
}

export function displayWebsite(raw: string | null): string | null {
  return safeWebsiteUrl(raw);
}

export function priceLabel(activity: OrganizerActivitySummary): string {
  return `${formatPriceMinor(activity.price_minor, activity.currency)} ${priceUnitSuffixPl(activity.price_unit)}`;
}

export function filteredRosterItems(
  roster: OrganizerRosterResponse,
  filter: string,
): OrganizerRosterEntry[] {
  if (filter === 'all') return roster.items;
  return roster.items.filter((item) =>
    item.status.toLowerCase().includes(filter.toLowerCase()),
  );
}

export function datetimeLocalToRfc3339(raw: string): string {
  const trimmed = raw.trim();
  if (trimmed === '') return '';
  const date = new Date(trimmed);
  if (Number.isNaN(date.getTime())) return trimmed;
  return date.toISOString();
}

export function requestConfirmation(message: string): boolean {
  return window.confirm(message);
}
