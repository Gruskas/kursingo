import {
  bookingStatusLabelPl,
  formatPriceMinor,
  isValidSlug,
  parsePriceMinorInput,
  priceInputValue,
  priceUnitSuffixPl,
} from '@/lib/format';
import {
  activityLanguageLabel,
  getCurrentLocale,
  trLocale,
  type Locale,
} from '@/lib/i18n';
import type { BadgeTone } from '@/components/design-system/Badge';
import type {
  ActivityScheduleType,
  ActivityStatusDto,
  ActivityTranslationDto,
  ActivityUpsertRequest,
  BookingStatus,
  CancellationPolicyDto,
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

export function getDeliveryOptions(
  locale: Locale = getCurrentLocale(),
): Array<[DeliveryModeDto, string]> {
  if (locale === 'en') {
    return [
      ['in_person', 'In-person'],
      ['online', 'Online'],
      ['hybrid', 'Hybrid'],
    ];
  }
  return [
    ['in_person', 'Stacjonarnie'],
    ['online', 'Online'],
    ['hybrid', 'Hybrydowo'],
  ];
}

export function getScheduleTypeOptions(
  locale: Locale = getCurrentLocale(),
): Array<{ value: ActivityScheduleType; label: string; description: string }> {
  if (locale === 'en') {
    return [
      {
        value: 'one_time',
        label: 'One-time',
        description: 'Single event date — automatically archived once finished.',
      },
      {
        value: 'recurring',
        label: 'Recurring',
        description: 'Ongoing classes (tutoring, dance, sports) with no end date.',
      },
      {
        value: 'fixed_term',
        label: 'Fixed-term',
        description: 'Course or camp — automatically archived once the course ends.',
      },
    ];
  }
  return [
    {
      value: 'one_time',
      label: 'Jednorazowe',
      description: 'Dostępne w jednym terminie — po zakończeniu znikają do archiwum.',
    },
    {
      value: 'recurring',
      label: 'Powtarzalne',
      description: 'Np. korepetycje, taniec, treningi — na czas nieokreślony.',
    },
    {
      value: 'fixed_term',
      label: 'Na czas określony',
      description: 'Np. kursy i cykle — po zakończeniu trafiają do archiwum.',
    },
  ];
}

export function getPriceUnitOptions(
  locale: Locale = getCurrentLocale(),
): Array<[PriceUnitDto, string]> {
  if (locale === 'en') {
    return [
      ['session', 'per session'],
      ['week', 'per week'],
      ['month', 'per month'],
      ['year', 'per year'],
      ['course', 'per course'],
      ['workshop', 'per workshop'],
    ];
  }
  return [
    ['session', 'za zajęcia'],
    ['week', 'za tydzień'],
    ['month', 'za miesiąc'],
    ['year', 'za rok'],
    ['course', 'za kurs'],
    ['workshop', 'za warsztat'],
  ];
}

export function getAgeCategoryPresets(
  locale: Locale = getCurrentLocale(),
): Array<[string, string]> {
  if (locale === 'en') {
    return [
      ['', 'No limit'],
      ['4-7 yrs', '4–7 yrs'],
      ['8-12 yrs', '8–12 yrs'],
      ['8-17 yrs', '8–17 yrs'],
      ['13-17 yrs', '13–17 yrs'],
      ['18+', 'Adults 18+'],
    ];
  }
  return [
    ['', 'Bez ograniczeń'],
    ['4-7 lat', '4–7 lat'],
    ['8-12 lat', '8–12 lat'],
    ['8-17 lat', '8–17 lat'],
    ['13-17 lat', '13–17 lat'],
    ['18+', 'Dorośli 18+'],
  ];
}

/** Publication choice exposed to organizers: public listing or private (unpublished). */
export function getPublicationOptions(
  locale: Locale = getCurrentLocale(),
): Array<[ActivityStatusDto, string]> {
  if (locale === 'en') {
    return [
      ['published', 'Public'],
      ['draft', 'Private'],
    ];
  }
  return [
    ['published', 'Publiczne'],
    ['draft', 'Prywatne'],
  ];
}

export function getCancellationPolicyOptions(
  locale: Locale = getCurrentLocale(),
): Array<[CancellationPolicyDto, string]> {
  if (locale === 'en') {
    return [
      ['flexible', 'Flexible — free cancellation until session starts'],
      ['standard_24h', 'Standard — free up to 24h before start'],
      ['strict_48h', 'Strict — free up to 48h before start'],
      ['custom_hours', 'Custom window (hours before start)'],
      ['non_refundable', 'Non-refundable'],
    ];
  }
  return [
    ['flexible', 'Elastyczna — bezpłatnie do rozpoczęcia zajęć'],
    ['standard_24h', 'Standardowa — bezpłatnie do 24h przed'],
    ['strict_48h', 'Rygorystyczna — bezpłatnie do 48h przed'],
    ['custom_hours', 'Własne okno czasowe (liczba godzin przed)'],
    ['non_refundable', 'Bezzwrotna'],
  ];
}

export interface InitialGroupDraft {
  key: number;
  name: string;
  capacity: string;
  scheduleLabel: string;
}

export interface ActivityForm {
  id: string | null;
  slug: string;
  locale: string;
  title: string;
  summary: string;
  description: string;
  translations: ActivityTranslationDto[];
  categorySlug: string;
  deliveryMode: string;
  scheduleType: ActivityScheduleType;
  scheduleEndsAt: string;
  oneTimeStartsAt: string;
  oneTimeEndsAt: string;
  priceZloty: string;
  priceUnit: string;
  ageCategory: string;
  city: string;
  addressLine: string;
  latitude: number | null;
  longitude: number | null;
  coverImageUrl: string;
  galleryImages: string[];
  cancellationPolicy: CancellationPolicyDto;
  freeCancellationHours: string;
  cancellationNote: string;
  siblingDiscountPercent: string;
  onlineMeetingUrl: string;
  onlineMeetingPassword: string;
  onlineMeetingInstructions: string;
  onlineLinkRevealMinutes: string;
  status: string;
  initialGroups: InitialGroupDraft[];
}

export function formatAgeCategoryInput(
  minAge: number | null,
  maxAge: number | null,
  locale: Locale = getCurrentLocale(),
): string {
  if (locale === 'en') {
    if (minAge !== null && maxAge !== null) {
      return minAge === maxAge ? `${minAge} yrs` : `${minAge}-${maxAge} yrs`;
    }
    if (minAge !== null) return `${minAge}+`;
    if (maxAge !== null) return `up to ${maxAge} yrs`;
    return '';
  }
  if (minAge !== null && maxAge !== null) {
    return minAge === maxAge ? `${minAge} lat` : `${minAge}-${maxAge} lat`;
  }
  if (minAge !== null) return `${minAge}+`;
  if (maxAge !== null) return `do ${maxAge} lat`;
  return '';
}

export function parseAgeCategoryInput(
  raw: string,
  locale: Locale = getCurrentLocale(),
): {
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
    cleaned === 'kazdy' ||
    cleaned === 'no limit' ||
    cleaned === 'all' ||
    cleaned === 'any' ||
    cleaned === 'all ages'
  ) {
    return { minAge: null, maxAge: null };
  }

  const stripUnits = cleaned
    .replace(/\b(lat|lata|rok|roku|r\.?\s*ż\.?|r\.?\s*z\.?|yrs|yr|years|year|y\.?\s*o\.?)\b/g, '')
    .trim();

  const validateBound = (value: number): number => {
    if (!Number.isInteger(value) || value < 0 || value > 120) {
      throw new Error(
        trLocale(
          locale,
          'Wiek uczestników musi mieścić się w przedziale 0–120 lat.',
          'Participant age must be between 0 and 120 years.',
        ),
      );
    }
    return value;
  };

  // Range: "8-17", "8 - 17", "od 8 do 17", "from 8 to 17"
  const rangeMatch =
    stripUnits.match(/^(?:(?:od|from)\s+)?(\d{1,3})\s*(?:-|do|to)\s*(\d{1,3})$/) ?? null;
  if (rangeMatch) {
    const minAge = validateBound(Number(rangeMatch[1]));
    const maxAge = validateBound(Number(rangeMatch[2]));
    if (minAge > maxAge) {
      throw new Error(
        trLocale(
          locale,
          'Wiek minimalny nie może być większy niż maksymalny.',
          'Minimum age cannot be greater than maximum age.',
        ),
      );
    }
    return { minAge, maxAge };
  }

  // Minimum only: "18+", "od 12", "dorośli 18+", "adults 18+", "from 12"
  const minMatch =
    stripUnits.match(/^(?:dorośli\s+|dorosli\s+|adults?\s+)?(\d{1,3})\s*\+$/) ??
    stripUnits.match(/^(?:od|from)\s+(\d{1,3})$/);
  if (minMatch) {
    return { minAge: validateBound(Number(minMatch[1])), maxAge: null };
  }

  // Maximum only: "do 12", "up to 12", "to 12", "under 12"
  const maxMatch = stripUnits.match(/^(?:do|up\s+to|to|under)\s+(\d{1,3})$/);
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
    trLocale(
      locale,
      'Podaj kategorię wiekową np. 8-17 lat, 18+ lub do 12 lat (albo zostaw puste dla każdego wieku).',
      'Enter an age category such as 8-17 yrs, 18+, or up to 12 yrs (or leave empty for all ages).',
    ),
  );
}

export function newActivityForm(
  categories: CategorySummary[],
  locale: Locale = getCurrentLocale(),
): ActivityForm {
  return {
    id: null,
    slug: '',
    locale,
    title: '',
    summary: '',
    description: '',
    translations: [],
    categorySlug: categories[0]?.slug ?? '',
    deliveryMode: 'in_person',
    scheduleType: 'recurring',
    scheduleEndsAt: '',
    oneTimeStartsAt: '',
    oneTimeEndsAt: '',
    priceZloty: '',
    priceUnit: 'session',
    ageCategory: '',
    city: '',
    addressLine: '',
    latitude: null,
    longitude: null,
    coverImageUrl: '',
    galleryImages: [],
    cancellationPolicy: 'standard_24h',
    freeCancellationHours: '24',
    cancellationNote: '',
    siblingDiscountPercent: '0',
    onlineMeetingUrl: '',
    onlineMeetingPassword: '',
    onlineMeetingInstructions: '',
    onlineLinkRevealMinutes: '30',
    status: 'draft',
    initialGroups: [
      {
        key: 1,
        name: trLocale(locale, 'Grupa 1', 'Group 1'),
        capacity: '12',
        scheduleLabel: '',
      },
    ],
  };
}

export function activityFormFromSummary(
  activity: OrganizerActivitySummary,
  locale: Locale = getCurrentLocale(),
): ActivityForm {
  return {
    id: activity.id,
    slug: activity.slug,
    locale: (activity.locale ?? 'pl').toLowerCase(),
    title: activity.title,
    summary: activity.summary,
    description: activity.description,
    translations: (activity.translations ?? []).map((t) => ({
      locale: t.locale.toLowerCase(),
      title: t.title,
      summary: t.summary,
      description: t.description,
    })),
    categorySlug: activity.category_slug,
    deliveryMode: activity.delivery_mode,
    scheduleType: activity.schedule_type ?? 'recurring',
    scheduleEndsAt:
      activity.schedule_ends_at && (activity.schedule_type ?? 'recurring') === 'fixed_term'
        ? isoToDateInput(activity.schedule_ends_at)
        : activity.schedule_ends_at && activity.schedule_type === 'one_time'
          ? isoToDatetimeLocal(activity.schedule_ends_at)
          : '',
    oneTimeStartsAt: '',
    oneTimeEndsAt: '',
    priceZloty: priceInputValue(activity.price_minor),
    priceUnit: activity.price_unit,
    ageCategory: formatAgeCategoryInput(
      activity.min_age_years,
      activity.max_age_years,
      locale,
    ),
    city: activity.city ?? '',
    addressLine: activity.address_line ?? '',
    latitude: activity.latitude ?? null,
    longitude: activity.longitude ?? null,
    coverImageUrl: activity.cover_image_url ?? '',
    galleryImages: activity.gallery_images ?? [],
    cancellationPolicy: activity.cancellation_policy ?? 'standard_24h',
    freeCancellationHours: String(activity.free_cancellation_hours ?? 24),
    cancellationNote: activity.cancellation_note ?? '',
    siblingDiscountPercent: String(activity.sibling_discount_percent ?? 0),
    onlineMeetingUrl: activity.online_meeting_url ?? '',
    onlineMeetingPassword: activity.online_meeting_password ?? '',
    onlineMeetingInstructions: activity.online_meeting_instructions ?? '',
    onlineLinkRevealMinutes: String(activity.online_link_reveal_minutes ?? 30),
    status: activity.status,
    initialGroups: [],
  };
}

const POLISH_SLUG_MAP: Record<string, string> = {
  ą: 'a',
  ć: 'c',
  ę: 'e',
  ł: 'l',
  ń: 'n',
  ó: 'o',
  ś: 's',
  ź: 'z',
  ż: 'z',
};

/** Converts arbitrary user input into a valid URL slug (`a-z`, `0-9`, `-`), or `null` if empty. */
export function slugifyInput(raw: string): string | null {
  const trimmed = raw
    .trim()
    .replace(/^https?:\/\/[^/]+/i, '')
    .replace(/^\/?zajecia\//i, '');
  if (!trimmed) return null;
  const ascii = trimmed
    .toLowerCase()
    .replace(/[ąćęłńóśźż]/g, (ch) => POLISH_SLUG_MAP[ch] ?? ch)
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 120)
    .replace(/-+$/g, '');
  return ascii || null;
}

export function trimmedOption(raw: string): string | null {
  const trimmed = raw.trim();
  return trimmed ? trimmed : null;
}

export function parseOptionalPositiveInt(
  raw: string,
  locale: Locale = getCurrentLocale(),
): number | null {
  const trimmed = raw.trim();
  if (trimmed === '') return null;
  const value = Number(trimmed);
  if (!Number.isInteger(value)) {
    throw new Error(
      trLocale(
        locale,
        'Liczba miejsc musi być liczbą całkowitą.',
        'Capacity must be a whole number.',
      ),
    );
  }
  if (value <= 0 || value > 10_000) {
    throw new Error(
      trLocale(
        locale,
        'Liczba miejsc musi być większa od zera.',
        'Capacity must be greater than zero.',
      ),
    );
  }
  return value;
}

export function validateGroup(
  group: GroupUpsertRequest,
  locale: Locale = getCurrentLocale(),
): string | null {
  const name = group.name.trim();
  if (name === '' || Array.from(name).length > 120) {
    return trLocale(
      locale,
      'Nazwa grupy jest wymagana (maks. 120 znaków).',
      'Group name is required (max 120 characters).',
    );
  }
  if (group.capacity <= 0 || group.capacity > 10_000) {
    return trLocale(
      locale,
      'Liczba miejsc musi być większa od zera.',
      'Capacity must be greater than zero.',
    );
  }
  if (
    group.schedule_label &&
    Array.from(group.schedule_label).length > 120
  ) {
    return trLocale(
      locale,
      'Etykieta harmonogramu może mieć maksymalnie 120 znaków.',
      'Schedule label can be at most 120 characters long.',
    );
  }
  return null;
}

export function validateActivityRequest(
  request: ActivityUpsertRequest,
  locale: Locale = getCurrentLocale(),
): string | null {
  const title = request.title.trim();
  if (title === '' || Array.from(title).length > 140) {
    return trLocale(
      locale,
      'Tytuł zajęć jest wymagany (maks. 140 znaków).',
      'Activity title is required (max 140 characters).',
    );
  }
  const summary = request.summary.trim();
  if (summary === '' || Array.from(summary).length > 280) {
    return trLocale(
      locale,
      'Krótki opis jest wymagany (maks. 280 znaków).',
      'Short summary is required (max 280 characters).',
    );
  }
  if (request.description.trim() === '') {
    return trLocale(
      locale,
      'Pełny opis zajęć jest wymagany.',
      'Full activity description is required.',
    );
  }
  if (request.category_slug.trim() === '') {
    return trLocale(locale, 'Wybierz kategorię zajęć.', 'Select an activity category.');
  }
  if (request.price_minor < 0) {
    return trLocale(locale, 'Cena nie może być ujemna.', 'Price cannot be negative.');
  }
  if (
    request.min_age_years !== null &&
    request.min_age_years !== undefined &&
    request.max_age_years !== null &&
    request.max_age_years !== undefined &&
    request.min_age_years > request.max_age_years
  ) {
    return trLocale(
      locale,
      'Wiek minimalny nie może być większy niż maksymalny.',
      'Minimum age cannot be greater than maximum age.',
    );
  }
  for (const age of [request.min_age_years, request.max_age_years]) {
    if (age !== null && age !== undefined && (age < 0 || age > 120)) {
      return trLocale(
        locale,
        'Wiek uczestników musi mieścić się w przedziale 0–120 lat.',
        'Participant age must be between 0 and 120 years.',
      );
    }
  }
  const slug = request.slug?.trim().toLowerCase();
  if (slug && !isValidSlug(slug)) {
    return trLocale(
      locale,
      'Adres (slug) może zawierać tylko małe litery, cyfry i myślniki.',
      'URL slug can contain only lowercase letters, digits, and hyphens.',
    );
  }
  if (request.initial_groups.length > 50) {
    return trLocale(
      locale,
      'Jednorazowo możesz utworzyć maksymalnie 50 grup.',
      'You can create at most 50 groups at once.',
    );
  }
  for (const group of request.initial_groups) {
    const error = validateGroup(group, locale);
    if (error) return error;
  }
  const primaryLocale = (request.locale ?? 'pl').trim().toLowerCase();
  const seenLocales = new Set<string>([primaryLocale]);
  for (const translation of request.translations ?? []) {
    const code = translation.locale.trim().toLowerCase();
    const langLabel = activityLanguageLabel(code, locale);
    if (code !== 'pl' && code !== 'en') {
      return trLocale(
        locale,
        'Obsługiwane wersje językowe to wyłącznie polski (PL) i angielski (EN).',
        'Only Polish (PL) and English (EN) language versions are supported.',
      );
    }
    if (seenLocales.has(code)) {
      return trLocale(
        locale,
        `Język ${langLabel} został już dodany.`,
        `Language ${langLabel} has already been added.`,
      );
    }
    seenLocales.add(code);
    const tTitle = translation.title.trim();
    if (tTitle === '' || Array.from(tTitle).length > 140) {
      return trLocale(
        locale,
        `Podaj tytuł zajęć dla języka: ${langLabel} (maks. 140 znaków).`,
        `Enter an activity title for ${langLabel} (max 140 characters).`,
      );
    }
    const tSummary = translation.summary.trim();
    if (tSummary === '' || Array.from(tSummary).length > 280) {
      return trLocale(
        locale,
        `Podaj krótki opis dla języka: ${langLabel} (maks. 280 znaków).`,
        `Enter a short summary for ${langLabel} (max 280 characters).`,
      );
    }
    if (translation.description.trim() === '') {
      return trLocale(
        locale,
        `Podaj pełny opis zajęć dla języka: ${langLabel}.`,
        `Enter a full description for ${langLabel}.`,
      );
    }
  }
  return null;
}

export function activityFormIntoRequest(
  form: ActivityForm,
  locale: Locale = getCurrentLocale(),
): ActivityUpsertRequest {
  const priceMinor = parsePriceMinorInput(form.priceZloty, locale);
  const { minAge, maxAge } = parseAgeCategoryInput(form.ageCategory, locale);

  const initialGroups: GroupUpsertRequest[] = [];
  if (form.id === null) {
    form.initialGroups.forEach((draft, index) => {
      const name = draft.name.trim();
      if (name === '') {
        throw new Error(
          trLocale(
            locale,
            `Podaj nazwę grupy #${index + 1}.`,
            `Enter a name for group #${index + 1}.`,
          ),
        );
      }
      const capacity = parseOptionalPositiveInt(draft.capacity, locale);
      if (capacity === null) {
        throw new Error(
          trLocale(
            locale,
            `Podaj liczbę miejsc dla grupy „${name}”.`,
            `Enter the capacity for group "${name}".`,
          ),
        );
      }
      const group: GroupUpsertRequest = {
        name,
        schedule_label: trimmedOption(draft.scheduleLabel),
        capacity,
        starts_on: null,
        ends_on: null,
        is_active: true,
      };
      const error = validateGroup(group, locale);
      if (error) throw new Error(error);
      initialGroups.push(group);
    });
  }

  const parsedSiblingPct = form.siblingDiscountPercent.trim()
    ? Number(form.siblingDiscountPercent)
    : 0;
  if (!Number.isInteger(parsedSiblingPct) || parsedSiblingPct < 0 || parsedSiblingPct > 50) {
    throw new Error(
      trLocale(
        locale,
        'Zniżka dla rodzeństwa musi być liczbą całkowitą od 0 do 50%.',
        'Sibling discount must be a whole number between 0 and 50%.',
      ),
    );
  }
  const parsedFreeHours =
    form.cancellationPolicy === 'custom_hours'
      ? Number(form.freeCancellationHours)
      : undefined;
  if (
    form.cancellationPolicy === 'custom_hours' &&
    (!Number.isInteger(parsedFreeHours) || (parsedFreeHours ?? 0) < 0 || (parsedFreeHours ?? 0) > 720)
  ) {
    throw new Error(
      trLocale(
        locale,
        'Okno bezpłatnego anulowania musi wynosić od 0 do 720 godzin.',
        'Free cancellation window must be between 0 and 720 hours.',
      ),
    );
  }
  const parsedRevealMin = form.onlineLinkRevealMinutes.trim()
    ? Number(form.onlineLinkRevealMinutes)
    : 30;
  if (!Number.isInteger(parsedRevealMin) || parsedRevealMin < 0 || parsedRevealMin > 10080) {
    throw new Error(
      trLocale(
        locale,
        'Czas ujawnienia linku online musi mieścić się w przedziale 0–10080 min.',
        'Online link reveal window must be between 0 and 10080 minutes.',
      ),
    );
  }

  let scheduleEndsAtRfc: string | null = null;
  let oneTimeStartsAtRfc: string | null = null;
  let oneTimeEndsAtRfc: string | null = null;

  if (form.scheduleType === 'one_time') {
    if (form.id === null) {
      const hasStart = form.oneTimeStartsAt.trim() !== '';
      const hasEnd = form.oneTimeEndsAt.trim() !== '';
      if (hasStart !== hasEnd) {
        throw new Error(
          trLocale(
            locale,
            'Podaj jednocześnie początek i koniec terminu zajęć jednorazowych.',
            'Enter both start and end date/time for the one-time session.',
          ),
        );
      }
      if (hasStart && hasEnd) {
        oneTimeStartsAtRfc = datetimeLocalToRfc3339(form.oneTimeStartsAt);
        oneTimeEndsAtRfc = datetimeLocalToRfc3339(form.oneTimeEndsAt);
        if (Date.parse(oneTimeEndsAtRfc) <= Date.parse(oneTimeStartsAtRfc)) {
          throw new Error(
            trLocale(
              locale,
              'Zakończenie zajęć jednorazowych musi być późniejsze niż rozpoczęcie.',
              'One-time session end must be after start.',
            ),
          );
        }
        scheduleEndsAtRfc = oneTimeEndsAtRfc;
      } else if (form.scheduleEndsAt.trim() !== '') {
        scheduleEndsAtRfc = datetimeLocalToRfc3339(form.scheduleEndsAt);
      }
    } else if (form.scheduleEndsAt.trim() !== '') {
      scheduleEndsAtRfc = datetimeLocalToRfc3339(form.scheduleEndsAt);
    }
  } else if (form.scheduleType === 'fixed_term' && form.scheduleEndsAt.trim() !== '') {
    scheduleEndsAtRfc = dateInputToEndOfDayRfc3339(form.scheduleEndsAt);
  }

  const request: ActivityUpsertRequest = {
    slug: slugifyInput(form.slug),
    locale: form.locale.trim().toLowerCase() || 'pl',
    title: form.title,
    summary: form.summary,
    description: form.description,
    translations: form.translations.map((t) => ({
      locale: t.locale.trim().toLowerCase(),
      title: t.title,
      summary: t.summary,
      description: t.description,
    })),
    category_slug: form.categorySlug,
    delivery_mode: form.deliveryMode as DeliveryModeDto,
    schedule_type: form.scheduleType,
    schedule_ends_at: scheduleEndsAtRfc,
    one_time_starts_at: oneTimeStartsAtRfc,
    one_time_ends_at: oneTimeEndsAtRfc,
    price_minor: priceMinor,
    price_unit: form.priceUnit as PriceUnitDto,
    min_age_years: minAge,
    max_age_years: maxAge,
    city: trimmedOption(form.city),
    address_line: trimmedOption(form.addressLine),
    latitude: form.deliveryMode === 'online' ? null : form.latitude,
    longitude: form.deliveryMode === 'online' ? null : form.longitude,
    cover_image_url: trimmedOption(form.coverImageUrl),
    gallery_images: form.galleryImages,
    cancellation_policy: form.cancellationPolicy,
    free_cancellation_hours: parsedFreeHours ?? null,
    cancellation_note: trimmedOption(form.cancellationNote),
    sibling_discount_percent: parsedSiblingPct,
    online_meeting_url:
      form.deliveryMode === 'in_person' ? null : trimmedOption(form.onlineMeetingUrl),
    online_meeting_password:
      form.deliveryMode === 'in_person' ? null : trimmedOption(form.onlineMeetingPassword),
    online_meeting_instructions:
      form.deliveryMode === 'in_person' ? null : trimmedOption(form.onlineMeetingInstructions),
    online_link_reveal_minutes: parsedRevealMin,
    status: form.status as ActivityStatusDto,
    initial_groups: initialGroups,
  };

  const error = validateActivityRequest(request, locale);
  if (error) throw new Error(error);
  return request;
}

export function activityRequestFromSummary(
  activity: OrganizerActivitySummary,
  status: ActivityStatusDto,
  locale: Locale = getCurrentLocale(),
): ActivityUpsertRequest {
  const request: ActivityUpsertRequest = {
    slug: activity.slug,
    locale: activity.locale ?? 'pl',
    title: activity.title,
    summary: activity.summary,
    description: activity.description,
    translations: activity.translations ?? [],
    category_slug: activity.category_slug,
    delivery_mode: activity.delivery_mode,
    schedule_type: activity.schedule_type ?? 'recurring',
    schedule_ends_at: activity.schedule_ends_at ?? null,
    price_minor: activity.price_minor,
    price_unit: activity.price_unit,
    min_age_years: activity.min_age_years,
    max_age_years: activity.max_age_years,
    city: activity.city,
    address_line: activity.address_line,
    latitude: activity.latitude ?? null,
    longitude: activity.longitude ?? null,
    cover_image_url: activity.cover_image_url,
    gallery_images: activity.gallery_images ?? [],
    cancellation_policy: activity.cancellation_policy ?? 'standard_24h',
    free_cancellation_hours: activity.free_cancellation_hours ?? 24,
    cancellation_note: activity.cancellation_note ?? null,
    sibling_discount_percent: activity.sibling_discount_percent ?? 0,
    online_meeting_url: activity.online_meeting_url ?? null,
    online_meeting_password: activity.online_meeting_password ?? null,
    online_meeting_instructions: activity.online_meeting_instructions ?? null,
    online_link_reveal_minutes: activity.online_link_reveal_minutes ?? 30,
    status,
    initial_groups: [],
  };
  const error = validateActivityRequest(request, locale);
  if (error) throw new Error(error);
  return request;
}

export function statusTone(status: ActivityStatusDto): BadgeTone {
  if (status === 'draft') return 'warning';
  if (status === 'published') return 'success';
  return 'neutral';
}

export function sessionStatusLabel(
  raw: string,
  locale: Locale = getCurrentLocale(),
): string {
  const value = raw.trim().toLowerCase();
  if (value === 'scheduled') return trLocale(locale, 'Zaplanowane', 'Scheduled');
  if (value === 'cancelled' || value === 'canceled') {
    return trLocale(locale, 'Odwołane', 'Cancelled');
  }
  if (value === 'completed') return trLocale(locale, 'Zakończone', 'Completed');
  return value === '' ? trLocale(locale, 'Zaplanowane', 'Scheduled') : raw;
}

export function sessionStatusTone(raw: string): BadgeTone {
  const value = raw.trim().toLowerCase();
  if (value === 'cancelled' || value === 'canceled') return 'neutral';
  if (value === 'completed') return 'outline';
  return 'success';
}

export function rosterStatusLabel(
  raw: string,
  locale: Locale = getCurrentLocale(),
): string {
  const status = raw.trim().toLowerCase();
  const known: BookingStatus[] = ['confirmed', 'cancelled', 'attended', 'no_show'];
  return known.includes(status as BookingStatus)
    ? bookingStatusLabelPl(status as BookingStatus, locale)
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

export function priceLabel(
  activity: OrganizerActivitySummary,
  locale: Locale = getCurrentLocale(),
): string {
  return `${formatPriceMinor(activity.price_minor, activity.currency, locale)} ${priceUnitSuffixPl(activity.price_unit, locale)}`;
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

export function isoToDatetimeLocal(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export function isoToDateInput(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

export function dateInputToEndOfDayRfc3339(raw: string): string {
  const match = raw.trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return raw.trim();
  const date = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]), 23, 59, 59);
  if (Number.isNaN(date.getTime())) return raw.trim();
  return date.toISOString();
}
