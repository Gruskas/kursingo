import { getCurrentLocale, type Locale } from './i18n';
import type {
  ActivityScheduleType,
  ActivityStatusDto,
  BookingStatus,
  CancellationPolicyDto,
  ChatThreadKind,
  DeliveryModeDto,
  OrganizationMemberRole,
  OrganizerAccountType,
  PriceUnitDto,
} from './types';

const MONTHS_PL = [
  'stycznia',
  'lutego',
  'marca',
  'kwietnia',
  'maja',
  'czerwca',
  'lipca',
  'sierpnia',
  'września',
  'października',
  'listopada',
  'grudnia',
];

const MONTHS_EN = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

function monthsFor(locale: Locale): string[] {
  return locale === 'en' ? MONTHS_EN : MONTHS_PL;
}

function pad2(value: number): string {
  return String(value).padStart(2, '0');
}

interface ParsedTimestamp {
  year: number;
  month: number;
  day: number;
  time: string;
}

function parseRfc3339(raw: string): ParsedTimestamp | null {
  const [date, rest] = raw.split('T');
  if (!date || !rest) return null;
  const [yearRaw, monthRaw, dayRaw] = date.split('-');
  const year = Number(yearRaw);
  const month = Number(monthRaw);
  const day = Number(dayRaw);
  if (!Number.isFinite(year) || !Number.isFinite(month) || !Number.isFinite(day)) {
    return null;
  }
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  const time = rest.slice(0, 5);
  if (!/^\d{2}:\d{2}$/.test(time)) return null;
  return { year, month, day, time };
}

export function formatPriceMinor(
  priceMinor: number,
  currency: string,
  locale: Locale = getCurrentLocale(),
): string {
  const major = Math.trunc(priceMinor / 100);
  const minor = Math.abs(priceMinor % 100);
  const sign = priceMinor < 0 && major === 0 ? '-' : '';

  if (currency.toUpperCase() === 'PLN') {
    if (locale === 'en') {
      return minor === 0
        ? `${sign}${major} PLN`
        : `${sign}${major}.${pad2(minor)} PLN`;
    }
    return minor === 0
      ? `${sign}${major} zł`
      : `${sign}${major},${pad2(minor)} zł`;
  }

  const code = currency.toUpperCase();
  const sep = locale === 'en' ? '.' : ',';
  return minor === 0
    ? `${sign}${major} ${code}`
    : `${sign}${major}${sep}${pad2(minor)} ${code}`;
}

export function formatDatetimePl(
  raw: string,
  locale: Locale = getCurrentLocale(),
): string {
  const parsed = parseRfc3339(raw);
  if (!parsed) return raw;
  return `${parsed.day} ${monthsFor(locale)[parsed.month - 1]} ${parsed.year} · ${parsed.time}`;
}

export function formatDatePl(
  raw: string,
  locale: Locale = getCurrentLocale(),
): string {
  const parsed = parseRfc3339(raw);
  if (!parsed) return raw;
  return `${parsed.day} ${monthsFor(locale)[parsed.month - 1]} ${parsed.year}`;
}

export function formatTimePl(raw: string): string {
  return parseRfc3339(raw)?.time ?? raw;
}

/** Converts an RFC 3339 instant to the browser's local time, e.g. `2 marca 2026 · 18:30` / `2 March 2026 · 18:30`. */
export function formatDatetimeLocalPl(
  raw: string,
  locale: Locale = getCurrentLocale(),
): string {
  const date = new Date(raw);
  if (Number.isNaN(date.getTime())) return formatDatetimePl(raw, locale);
  return `${date.getDate()} ${monthsFor(locale)[date.getMonth()]} ${date.getFullYear()} · ${pad2(date.getHours())}:${pad2(date.getMinutes())}`;
}

/** Local-time prompt for a session end, e.g. `19:30`. */
export function formatTimeLocalPl(raw: string): string {
  const date = new Date(raw);
  if (Number.isNaN(date.getTime())) return formatTimePl(raw);
  return `${pad2(date.getHours())}:${pad2(date.getMinutes())}`;
}

/** Local-time date only, e.g. `2 marca 2026` / `2 March 2026`. */
export function formatDateLocalPl(
  raw: string,
  locale: Locale = getCurrentLocale(),
): string {
  const date = new Date(raw);
  if (Number.isNaN(date.getTime())) return formatDatePl(raw, locale);
  return `${date.getDate()} ${monthsFor(locale)[date.getMonth()]} ${date.getFullYear()}`;
}

/** Formats `YYYY-MM-DD` as `2 marca 2026` / `2 March 2026`. */
export function formatIsoDatePl(
  raw: string,
  locale: Locale = getCurrentLocale(),
): string {
  const [year, monthRaw, dayRaw] = raw.split('-');
  const month = Number(monthRaw);
  const day = Number(dayRaw);
  if (!year || !Number.isFinite(month) || !Number.isFinite(day)) return raw;
  if (month < 1 || month > 12) return raw;
  return `${day} ${monthsFor(locale)[month - 1]} ${year}`;
}

export function formatAgeRangePl(
  minAge: number | null,
  maxAge: number | null,
  locale: Locale = getCurrentLocale(),
): string | null {
  if (locale === 'en') {
    if (minAge !== null && maxAge !== null) return `${minAge}–${maxAge} yrs`;
    if (minAge === 18) return 'Adults 18+';
    if (minAge !== null) return `${minAge}+ yrs`;
    if (maxAge !== null) return `up to ${maxAge} yrs`;
    return null;
  }
  if (minAge !== null && maxAge !== null) return `${minAge}–${maxAge} lat`;
  if (minAge === 18) return 'Dorośli 18+';
  if (minAge !== null) return `${minAge}+ lat`;
  if (maxAge !== null) return `do ${maxAge} lat`;
  return null;
}

export function formatAgeRangeOr(
  minAge: number | null,
  maxAge: number | null,
  locale: Locale = getCurrentLocale(),
): string {
  return (
    formatAgeRangePl(minAge, maxAge, locale) ??
    (locale === 'en' ? 'All age groups' : 'Wszystkie grupy wiekowe')
  );
}

export function participantDisplayName(
  first: string,
  last: string | null | undefined,
): string {
  const trimmed = last?.trim();
  return trimmed ? `${first} ${trimmed}` : first;
}

export function resultsCountLabel(
  total: number,
  locale: Locale = getCurrentLocale(),
): string {
  if (locale === 'en') {
    return total === 1 ? '1 activity' : `${total} activities`;
  }
  if (total === 1) return '1 zajęcie';
  const lastDigit = total % 10;
  const lastTwo = total % 100;
  if (lastDigit >= 2 && lastDigit <= 4 && !(lastTwo >= 12 && lastTwo <= 14)) {
    return `${total} zajęcia`;
  }
  return `${total} zajęć`;
}

export function membersLabel(
  count: number,
  locale: Locale = getCurrentLocale(),
): string {
  if (locale === 'en') {
    return count === 1 ? '1 participant' : `${Math.max(0, count)} participants`;
  }
  return count === 1 ? '1 uczestnik' : `${Math.max(0, count)} uczestników`;
}

export function unreadLabel(count: number): string {
  return count > 99 ? '99+' : String(count);
}

export function ageLabelPl(
  birthYear: number,
  currentYear: number,
  locale: Locale = getCurrentLocale(),
): string | null {
  const age = currentYear - birthYear;
  if (age < 0) return null;
  if (locale === 'en') {
    return age === 1 ? '1 year' : `${age} years`;
  }
  if (age === 1) return '1 rok';
  if (age >= 2 && age <= 4) return `${age} lata`;
  return `${age} lat`;
}

export function initialOf(name: string): string {
  const first = Array.from(name.trim())[0];
  return first ? first.toUpperCase() : '?';
}

export function isValidSlug(slug: string): boolean {
  return (
    slug.length >= 1 &&
    slug.length <= 120 &&
    /^[a-z0-9-]+$/.test(slug) &&
    !slug.startsWith('-') &&
    !slug.endsWith('-')
  );
}

export function safeWebsiteUrl(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  const lower = trimmed.toLowerCase();
  if (lower.startsWith('http://') || lower.startsWith('https://')) {
    return trimmed;
  }
  return null;
}

export function deliveryModeLabelPl(
  mode: DeliveryModeDto,
  locale: Locale = getCurrentLocale(),
): string {
  if (locale === 'en') {
    switch (mode) {
      case 'in_person':
        return 'In-person';
      case 'online':
        return 'Online';
      case 'hybrid':
        return 'Hybrid';
    }
  }
  switch (mode) {
    case 'in_person':
      return 'Stacjonarnie';
    case 'online':
      return 'Online';
    case 'hybrid':
      return 'Hybrydowo';
  }
}

export function scheduleTypeLabelPl(
  scheduleType: ActivityScheduleType | undefined,
  locale: Locale = getCurrentLocale(),
): string {
  const value = scheduleType ?? 'recurring';
  if (locale === 'en') {
    switch (value) {
      case 'one_time':
        return 'One-time';
      case 'recurring':
        return 'Recurring';
      case 'fixed_term':
        return 'Fixed-term';
    }
  }
  switch (value) {
    case 'one_time':
      return 'Jednorazowe';
    case 'recurring':
      return 'Powtarzalne';
    case 'fixed_term':
      return 'Na czas określony';
  }
}

export function priceUnitSuffixPl(
  unit: PriceUnitDto,
  locale: Locale = getCurrentLocale(),
): string {
  if (locale === 'en') {
    switch (unit) {
      case 'session':
        return '/ session';
      case 'week':
        return '/ week';
      case 'month':
        return '/ month';
      case 'year':
        return '/ year';
      case 'course':
        return '/ course';
      case 'workshop':
        return '/ workshop';
    }
  }
  switch (unit) {
    case 'session':
      return '/ zajęcia';
    case 'week':
      return '/ tydzień';
    case 'month':
      return '/ miesiąc';
    case 'year':
      return '/ rok';
    case 'course':
      return '/ kurs';
    case 'workshop':
      return '/ warsztat';
  }
}

export function bookingStatusLabelPl(
  status: BookingStatus,
  locale: Locale = getCurrentLocale(),
): string {
  if (locale === 'en') {
    switch (status) {
      case 'confirmed':
        return 'Confirmed';
      case 'cancelled':
        return 'Cancelled';
      case 'attended':
        return 'Attended';
      case 'no_show':
        return 'No-show';
    }
  }
  switch (status) {
    case 'confirmed':
      return 'Potwierdzona';
    case 'cancelled':
      return 'Anulowana';
    case 'attended':
      return 'Odbyta';
    case 'no_show':
      return 'Nieobecność';
  }
}

export function paymentMethodLabel(
  method: string | undefined,
  locale: Locale = getCurrentLocale(),
): string {
  const normalized = (method ?? 'on_site').toLowerCase();
  if (locale === 'en') {
    switch (normalized) {
      case 'blik':
        return 'BLIK';
      case 'card':
        return 'Card';
      case 'transfer':
        return 'Fast transfer';
      case 'pass':
        return 'Activity pass';
      case 'voucher':
        return 'Voucher / promo';
      case 'free':
        return 'Free';
      default:
        return 'On site';
    }
  }
  switch (normalized) {
    case 'blik':
      return 'BLIK';
    case 'card':
      return 'Karta';
    case 'transfer':
      return 'Przelew online';
    case 'pass':
      return 'Karnet';
    case 'voucher':
      return 'Voucher / kod';
    case 'free':
      return 'Bezpłatnie';
    default:
      return 'Na miejscu';
  }
}

export function cancellationPolicyLabel(
  policy: CancellationPolicyDto | undefined,
  freeHours: number | undefined,
  locale: Locale = getCurrentLocale(),
): string {
  const effective = policy ?? 'standard_24h';
  const hours = freeHours ?? 24;
  if (locale === 'en') {
    switch (effective) {
      case 'flexible':
        return 'Flexible (free until start)';
      case 'standard_24h':
        return 'Free cancellation up to 24h before';
      case 'strict_48h':
        return 'Free cancellation up to 48h before';
      case 'custom_hours':
        return `Free cancellation up to ${hours}h before`;
      case 'non_refundable':
        return 'Non-refundable';
    }
  }
  switch (effective) {
    case 'flexible':
      return 'Elastyczna (zwrot do rozpoczęcia)';
    case 'standard_24h':
      return 'Bezpłatne anulowanie do 24h przed';
    case 'strict_48h':
      return 'Bezpłatne anulowanie do 48h przed';
    case 'custom_hours':
      return `Bezpłatne anulowanie do ${hours}h przed`;
    case 'non_refundable':
      return 'Bezzwrotna';
  }
}

export function memberRoleLabel(
  role: OrganizationMemberRole | undefined,
  locale: Locale = getCurrentLocale(),
): string {
  const r = role ?? 'instructor';
  if (locale === 'en') {
    switch (r) {
      case 'owner':
        return 'Owner';
      case 'manager':
        return 'Manager';
      case 'instructor':
        return 'Instructor';
    }
  }
  switch (r) {
    case 'owner':
      return 'Właściciel';
    case 'manager':
      return 'Menedżer';
    case 'instructor':
      return 'Prowadzący';
  }
}

export function accountTypeLabel(
  type: OrganizerAccountType | undefined,
  locale: Locale = getCurrentLocale(),
): string {
  const t = type ?? 'individual';
  if (locale === 'en') {
    return t === 'organization' ? 'Organization / School' : 'Independent organizer';
  }
  return t === 'organization' ? 'Organizacja / Szkoła' : 'Organizator indywidualny';
}

export function paymentStatusLabel(
  status: string | undefined,
  priceMinor: number,
  locale: Locale = getCurrentLocale(),
): string {
  if (priceMinor === 0) {
    return locale === 'en' ? 'Free' : 'Bezpłatne';
  }
  const normalized = (status ?? 'pay_on_site').toLowerCase();
  if (locale === 'en') {
    switch (normalized) {
      case 'paid':
        return 'Paid online';
      case 'refunded':
        return 'Refunded';
      case 'pending':
        return 'Pending payment';
      case 'failed':
        return 'Payment failed';
      default:
        return 'Pay on site';
    }
  }
  switch (normalized) {
    case 'paid':
      return 'Opłacono online';
    case 'refunded':
      return 'Zwrócono';
    case 'pending':
      return 'Oczekuje na płatność';
    case 'failed':
      return 'Błąd płatności';
    default:
      return 'Płatność na miejscu';
  }
}

export function activityStatusLabelPl(
  status: ActivityStatusDto,
  locale: Locale = getCurrentLocale(),
): string {
  if (locale === 'en') {
    switch (status) {
      case 'draft':
        return 'Private';
      case 'published':
        return 'Public';
      case 'archived':
        return 'Archived';
    }
  }
  switch (status) {
    case 'draft':
      return 'Prywatne';
    case 'published':
      return 'Publiczne';
    case 'archived':
      return 'Zarchiwizowane';
  }
}

export function chatThreadKindLabelPl(
  kind: ChatThreadKind,
  locale: Locale = getCurrentLocale(),
): string {
  if (locale === 'en') {
    switch (kind) {
      case 'activity_general':
        return 'General';
      case 'group':
        return 'Group';
      case 'direct':
        return 'Direct';
    }
  }
  switch (kind) {
    case 'activity_general':
      return 'Ogólny';
    case 'group':
      return 'Grupa';
    case 'direct':
      return 'Prywatna';
  }
}

export function parsePriceMinorInput(
  raw: string,
  locale: Locale = getCurrentLocale(),
): number {
  const isEn = locale === 'en';
  const normalized = raw
    .trim()
    .replace(/[\s\u00a0]/g, '')
    .replace(/zł/g, '')
    .replace(/ZŁ/g, '')
    .replace(/pln/g, '')
    .replace(/PLN/g, '');

  if (normalized === '') {
    throw new Error(
      isEn ? 'Enter the activity price in PLN.' : 'Podaj cenę zajęć w PLN.',
    );
  }
  if (!/^[0-9.,]*$/.test(normalized)) {
    throw new Error(
      isEn
        ? 'Enter the price in PLN, e.g. 95 or 95.50.'
        : 'Podaj cenę w PLN, np. 95 lub 95,50.',
    );
  }

  const parts = normalized.split(/[.,]/);
  const whole = parts[0] ?? '';
  const fraction = parts[1];
  if (parts.length > 2) {
    throw new Error(
      isEn
        ? 'Enter the price in PLN, e.g. 95 or 95.50.'
        : 'Podaj cenę w PLN, np. 95 lub 95,50.',
    );
  }
  if (whole === '' && fraction === undefined) {
    throw new Error(
      isEn ? 'Enter the activity price in PLN.' : 'Podaj cenę zajęć w PLN.',
    );
  }
  if (!/^[0-9]*$/.test(whole)) {
    throw new Error(
      isEn
        ? 'Enter the price in PLN, e.g. 95 or 95.50.'
        : 'Podaj cenę w PLN, np. 95 lub 95,50.',
    );
  }

  const major = whole === '' ? 0 : Number(whole);
  if (!Number.isSafeInteger(major)) {
    throw new Error(isEn ? 'Price is too large.' : 'Cena jest zbyt duża.');
  }

  let cents = 0;
  if (fraction !== undefined) {
    if (!/^[0-9]*$/.test(fraction) || fraction.length > 2) {
      throw new Error(
        isEn
          ? 'The fractional part of the price can have at most 2 digits.'
          : 'Część groszowa ceny może mieć maksymalnie 2 cyfry.',
      );
    }
    cents = fraction === '' ? 0 : Number(fraction.padEnd(2, '0'));
  }

  const minor = major * 100 + cents;
  if (!Number.isSafeInteger(minor)) {
    throw new Error(isEn ? 'Price is too large.' : 'Cena jest zbyt duża.');
  }
  return minor;
}

export function priceInputValue(priceMinor: number): string {
  const major = Math.trunc(priceMinor / 100);
  const cents = Math.abs(priceMinor % 100);
  return cents === 0 ? String(major) : `${major},${pad2(cents)}`;
}

const SCHEDULE_WORD_RE = /([A-Za-zĄĆĘŁŃÓŚŹŻąćęłńóśźż]+)(\.(?![A-Za-zĄĆĘŁŃÓŚŹŻąćęłńóśźż]))?/g;

const PL_TO_EN_DAY_ABBREVS: Record<string, string> = {
  pon: 'Mon',
  pn: 'Mon',
  wt: 'Tue',
  śr: 'Wed',
  sr: 'Wed',
  czw: 'Thu',
  cz: 'Thu',
  pt: 'Fri',
  piąt: 'Fri',
  piat: 'Fri',
  sob: 'Sat',
  sb: 'Sat',
  niedz: 'Sun',
  ndz: 'Sun',
  nd: 'Sun',
};

const PL_TO_EN_WORDS: Record<string, string> = {
  poniedziałek: 'Monday',
  poniedzialek: 'Monday',
  poniedziałku: 'Monday',
  poniedzialku: 'Monday',
  poniedziałki: 'Mondays',
  poniedzialki: 'Mondays',
  wtorek: 'Tuesday',
  wtorku: 'Tuesday',
  wtorki: 'Tuesdays',
  środa: 'Wednesday',
  sroda: 'Wednesday',
  środę: 'Wednesday',
  srode: 'Wednesday',
  środzie: 'Wednesday',
  srodzie: 'Wednesday',
  środy: 'Wednesdays',
  srody: 'Wednesdays',
  czwartek: 'Thursday',
  czwartku: 'Thursday',
  czwartki: 'Thursdays',
  piątek: 'Friday',
  piatek: 'Friday',
  piątku: 'Friday',
  piatku: 'Friday',
  piątki: 'Fridays',
  piatki: 'Fridays',
  sobota: 'Saturday',
  sobotę: 'Saturday',
  sobote: 'Saturday',
  sobocie: 'Saturday',
  soboty: 'Saturdays',
  niedziela: 'Sunday',
  niedzielę: 'Sunday',
  niedziele: 'Sundays',
  niedzieli: 'Sunday',
  codziennie: 'Daily',
  indywidualnie: 'Individual schedule',
  popołudnia: 'afternoons',
  popoludnia: 'afternoons',
  poranki: 'mornings',
  wieczory: 'evenings',
};

const EN_TO_PL_DAY_ABBREVS: Record<string, string> = {
  mon: 'Pon',
  tue: 'Wt',
  tues: 'Wt',
  wed: 'Śr',
  thu: 'Czw',
  thur: 'Czw',
  thurs: 'Czw',
  fri: 'Pt',
  sat: 'Sob',
  sun: 'Niedz',
};

const EN_TO_PL_WORDS: Record<string, string> = {
  monday: 'Poniedziałek',
  mondays: 'Poniedziałki',
  tuesday: 'Wtorek',
  tuesdays: 'Wtorki',
  wednesday: 'Środa',
  wednesdays: 'Środy',
  thursday: 'Czwartek',
  thursdays: 'Czwartki',
  friday: 'Piątek',
  fridays: 'Piątki',
  saturday: 'Sobota',
  saturdays: 'Soboty',
  sunday: 'Niedziela',
  sundays: 'Niedziele',
  daily: 'Codziennie',
  weekdays: 'Dni powszednie',
  weekends: 'Weekendy',
  afternoons: 'popołudnia',
  mornings: 'poranki',
  evenings: 'wieczory',
};

const EN_DAY_TOKEN_GROUP =
  '(?:Mon|Tue|Wed|Thu|Fri|Sat|Sun|Mondays?|Tuesdays?|Wednesdays?|Thursdays?|Fridays?|Saturdays?|Sundays?)';
const PL_DAY_TOKEN_GROUP =
  '(?:Pon|Wt|Śr|Czw|Pt|Sob|Niedz|Poniedziałek|Poniedziałki|Wtorek|Wtorki|Środa|Środy|Czwartek|Czwartki|Piątek|Piątki|Sobota|Soboty|Niedziela|Niedziele)';

const PL_TO_EN_PHRASES: Array<[RegExp, string]> = [
  [/(^|[^A-Za-zĄĆĘŁŃÓŚŹŻąćęłńóśźż])elastyczny\s+(?:grafik|harmonogram)(?=$|[^A-Za-zĄĆĘŁŃÓŚŹŻąćęłńóśźż])/gi, '$1Flexible schedule'],
  [/(^|[^A-Za-zĄĆĘŁŃÓŚŹŻąćęłńóśźż])(?:termin\s+)?do\s+ustalenia(?=$|[^A-Za-zĄĆĘŁŃÓŚŹŻąćęłńóśźż])/gi, '$1By arrangement'],
  [/(^|[^A-Za-zĄĆĘŁŃÓŚŹŻąćęłńóśźż])(?:w\s+)?dni\s+powszednie(?=$|[^A-Za-zĄĆĘŁŃÓŚŹŻąćęłńóśźż])/gi, '$1Weekdays'],
  [/(^|[^A-Za-zĄĆĘŁŃÓŚŹŻąćęłńóśźż])(?:w\s+)?weekendy(?=$|[^A-Za-zĄĆĘŁŃÓŚŹŻąćęłńóśźż])/gi, '$1Weekends'],
];

const EN_TO_PL_PHRASES: Array<[RegExp, string]> = [
  [/(^|[^A-Za-zĄĆĘŁŃÓŚŹŻąćęłńóśźż])flexible\s+schedule(?=$|[^A-Za-zĄĆĘŁŃÓŚŹŻąćęłńóśźż])/gi, '$1Elastyczny grafik'],
  [/(^|[^A-Za-zĄĆĘŁŃÓŚŹŻąćęłńóśźż])by\s+arrangement(?=$|[^A-Za-zĄĆĘŁŃÓŚŹŻąćęłńóśźż])/gi, '$1Do ustalenia'],
  [/(^|[^A-Za-zĄĆĘŁŃÓŚŹŻąćęłńóśźż])individual\s+schedule(?=$|[^A-Za-zĄĆĘŁŃÓŚŹŻąćęłńóśźż])/gi, '$1Indywidualnie'],
];

const EN_DAY_CONJUNCTION_RE = new RegExp(
  `(${EN_DAY_TOKEN_GROUP})\\s+i\\s+(?=${EN_DAY_TOKEN_GROUP}(?:$|[^A-Za-zĄĆĘŁŃÓŚŹŻąćęłńóśźż]))`,
  'g',
);
const EN_DAY_PREPOSITION_RE = new RegExp(
  `(^|[^A-Za-zĄĆĘŁŃÓŚŹŻąćęłńóśźż])(w)\\s+(?=${EN_DAY_TOKEN_GROUP}(?:$|[^A-Za-zĄĆĘŁŃÓŚŹŻąćęłńóśźż]))`,
  'gi',
);
const PL_DAY_CONJUNCTION_RE = new RegExp(
  `(${PL_DAY_TOKEN_GROUP})\\s+(?:&|and)\\s+(?=${PL_DAY_TOKEN_GROUP}(?:$|[^A-Za-zĄĆĘŁŃÓŚŹŻąćęłńóśźż]))`,
  'gi',
);
const PL_DAY_PREPOSITION_RE = new RegExp(
  `(^|[^A-Za-zĄĆĘŁŃÓŚŹŻąćęłńóśźż])(on)\\s+(?=${PL_DAY_TOKEN_GROUP}(?:$|[^A-Za-zĄĆĘŁŃÓŚŹŻąćęłńóśźż]))`,
  'gi',
);

function preserveInitialCase(source: string, replacement: string): string {
  const first = source[0];
  if (!first) return replacement;
  if (first === first.toLowerCase() && first !== first.toUpperCase()) {
    return replacement[0].toLowerCase() + replacement.slice(1);
  }
  return replacement;
}

/**
 * Localizes free-text group schedule labels (weekday names/abbreviations and
 * common schedule phrases) between Polish and English.
 */
export function formatScheduleLabel(
  raw: string | null | undefined,
  locale: Locale = getCurrentLocale(),
): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;

  let text = trimmed;
  if (locale === 'en') {
    for (const [pattern, replacement] of PL_TO_EN_PHRASES) {
      text = text.replace(pattern, replacement);
    }
    text = text.replace(SCHEDULE_WORD_RE, (match, word: string, dot?: string) => {
      const lower = word.toLowerCase();
      const abbrev = PL_TO_EN_DAY_ABBREVS[lower];
      if (abbrev) return abbrev;
      const full = PL_TO_EN_WORDS[lower];
      if (full) return `${full}${dot ?? ''}`;
      return match;
    });
    text = text.replace(EN_DAY_CONJUNCTION_RE, '$1 & ');
    text = text.replace(
      EN_DAY_PREPOSITION_RE,
      (_, prefix: string, prep: string) =>
        `${prefix}${preserveInitialCase(prep, 'On')} `,
    );
    return text;
  }

  for (const [pattern, replacement] of EN_TO_PL_PHRASES) {
    text = text.replace(pattern, replacement);
  }
  text = text.replace(SCHEDULE_WORD_RE, (match, word: string, dot?: string) => {
    const lower = word.toLowerCase();
    const abbrev = EN_TO_PL_DAY_ABBREVS[lower];
    if (abbrev) return abbrev;
    const full = EN_TO_PL_WORDS[lower];
    if (full) return `${full}${dot ?? ''}`;
    return match;
  });
  text = text.replace(PL_DAY_CONJUNCTION_RE, '$1 i ');
  text = text.replace(
    PL_DAY_PREPOSITION_RE,
    (_, prefix: string, prep: string) =>
      `${prefix}${preserveInitialCase(prep, 'W')} `,
  );
  return text;
}
