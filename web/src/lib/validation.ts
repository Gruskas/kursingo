import { trCurrent } from './i18n';
import type { ParticipantInput } from './types';

export const MAX_CHAT_MESSAGE_CHARS = 2000;
export const MAX_PARTICIPANT_NAME_LEN = 80;
export const MAX_PARTICIPANT_NOTES_LEN = 500;
export const MIN_BIRTH_YEAR = 1900;
export const MIN_REGISTRATION_AGE_YEARS = 16;
export const MAX_REGISTRATION_AGE_YEARS = 120;

export type ValidationResult<T> =
  | { ok: true; value: T }
  | { ok: false; error: string };

export function normalizeAndValidateEmail(raw: string): ValidationResult<string> {
  const normalized = raw.trim().toLowerCase();
  if (normalized === '') {
    return {
      ok: false,
      error: trCurrent('Wpisz adres e-mail.', 'Enter your email address.'),
    };
  }
  if (/\s/.test(normalized)) {
    return {
      ok: false,
      error: trCurrent(
        'Adres e-mail nie może zawierać spacji.',
        'Email address cannot contain spaces.',
      ),
    };
  }
  const atIndex = normalized.indexOf('@');
  if (atIndex === -1) {
    return {
      ok: false,
      error: trCurrent(
        'Adres e-mail musi zawierać znak „@”.',
        'Email address must contain an "@" character.',
      ),
    };
  }
  const local = normalized.slice(0, atIndex);
  const domain = normalized.slice(atIndex + 1);
  if (
    normalized.length < 5 ||
    normalized.length > 254 ||
    local === '' ||
    domain === '' ||
    !domain.includes('.') ||
    domain.startsWith('.') ||
    domain.endsWith('.') ||
    domain.includes('@')
  ) {
    return {
      ok: false,
      error: trCurrent(
        'Podaj poprawny adres e-mail (np. anna@example.pl).',
        'Enter a valid email address (e.g. anna@example.com).',
      ),
    };
  }
  return { ok: true, value: normalized };
}

export function validatePassword(password: string): ValidationResult<void> {
  if (password === '') {
    return {
      ok: false,
      error: trCurrent('Wpisz hasło.', 'Enter your password.'),
    };
  }
  const length = Array.from(password).length;
  if (length < 8) {
    return {
      ok: false,
      error: trCurrent(
        'Hasło musi mieć co najmniej 8 znaków.',
        'Password must be at least 8 characters long.',
      ),
    };
  }
  if (length > 128) {
    return {
      ok: false,
      error: trCurrent(
        'Hasło może mieć maksymalnie 128 znaków.',
        'Password can be at most 128 characters long.',
      ),
    };
  }
  return { ok: true, value: undefined };
}

export function normalizeAndValidateDisplayName(raw: string): ValidationResult<string> {
  const trimmed = raw.trim();
  if (trimmed === '') {
    return {
      ok: false,
      error: trCurrent(
        'Wpisz imię i nazwisko lub nazwę.',
        'Enter your full name or display name.',
      ),
    };
  }
  const length = Array.from(trimmed).length;
  if (length < 2) {
    return {
      ok: false,
      error: trCurrent(
        'Imię lub nazwa musi mieć co najmniej 2 znaki.',
        'Name must be at least 2 characters long.',
      ),
    };
  }
  if (length > 80) {
    return {
      ok: false,
      error: trCurrent(
        'Imię lub nazwa może mieć maksymalnie 80 znaków.',
        'Name can be at most 80 characters long.',
      ),
    };
  }
  return { ok: true, value: trimmed };
}

export function normalizeAndValidateFirstName(raw: string): ValidationResult<string> {
  const trimmed = raw.trim();
  if (trimmed === '') {
    return {
      ok: false,
      error: trCurrent('Wpisz swoje imię.', 'Enter your first name.'),
    };
  }
  const length = Array.from(trimmed).length;
  if (length < 2) {
    return {
      ok: false,
      error: trCurrent(
        'Imię musi mieć co najmniej 2 znaki.',
        'First name must be at least 2 characters long.',
      ),
    };
  }
  if (length > 60) {
    return {
      ok: false,
      error: trCurrent(
        'Imię może mieć maksymalnie 60 znaków.',
        'First name can be at most 60 characters long.',
      ),
    };
  }
  return { ok: true, value: trimmed };
}

export function normalizeAndValidateLastName(raw: string): ValidationResult<string> {
  const trimmed = raw.trim();
  if (trimmed === '') {
    return {
      ok: false,
      error: trCurrent('Wpisz swoje nazwisko.', 'Enter your last name.'),
    };
  }
  const length = Array.from(trimmed).length;
  if (length < 2) {
    return {
      ok: false,
      error: trCurrent(
        'Nazwisko musi mieć co najmniej 2 znaki.',
        'Last name must be at least 2 characters long.',
      ),
    };
  }
  if (length > 60) {
    return {
      ok: false,
      error: trCurrent(
        'Nazwisko może mieć maksymalnie 60 znaków.',
        'Last name can be at most 60 characters long.',
      ),
    };
  }
  return { ok: true, value: trimmed };
}

export interface PasswordStrengthResult {
  score: 0 | 1 | 2 | 3 | 4;
  checks: {
    minLength: boolean;
    hasCaseMix: boolean;
    hasDigit: boolean;
    hasSymbol: boolean;
  };
}

export function evaluatePasswordStrength(password: string): PasswordStrengthResult {
  const length = Array.from(password).length;
  const minLength = length >= 8;
  const hasLower = /[a-ząćęłńóśźż]/.test(password);
  const hasUpper = /[A-ZĄĆĘŁŃÓŚŹŻ]/.test(password);
  const hasCaseMix = hasLower && hasUpper;
  const hasDigit = /\d/.test(password);
  const hasSymbol = /[^a-zA-Z0-9ąćęłńóśźżĄĆĘŁŃÓŚŹŻ\s]/.test(password);

  if (length === 0) {
    return { score: 0, checks: { minLength, hasCaseMix, hasDigit, hasSymbol } };
  }

  let points = 0;
  if (minLength) points += 1;
  if (length >= 12) points += 1;
  if (hasCaseMix) points += 1;
  if (hasDigit) points += 1;
  if (hasSymbol) points += 1;

  const score: 0 | 1 | 2 | 3 | 4 = !minLength
    ? 1
    : points <= 2
      ? 2
      : points === 3
        ? 3
        : 4;

  return { score, checks: { minLength, hasCaseMix, hasDigit, hasSymbol } };
}

function daysInMonth(year: number, month: number): number {
  if (month === 2) {
    const leap = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
    return leap ? 29 : 28;
  }
  if (month === 4 || month === 6 || month === 9 || month === 11) return 30;
  return 31;
}

export function calculateAgeYears(isoDate: string, now = new Date()): number | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate.trim());
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (month < 1 || month > 12 || day < 1 || day > daysInMonth(year, month)) {
    return null;
  }
  const todayY = now.getFullYear();
  const todayM = now.getMonth() + 1;
  const todayD = now.getDate();
  if (
    year > todayY ||
    (year === todayY && month > todayM) ||
    (year === todayY && month === todayM && day > todayD)
  ) {
    return -1;
  }
  let age = todayY - year;
  if (todayM < month || (todayM === month && todayD < day)) {
    age -= 1;
  }
  return age;
}

export function validateBirthDate(
  raw: string,
  required = true,
  now = new Date(),
): ValidationResult<string | null> {
  const trimmed = raw.trim();
  if (trimmed === '') {
    if (!required) return { ok: true, value: null };
    return {
      ok: false,
      error: trCurrent('Podaj datę urodzenia.', 'Enter your date of birth.'),
    };
  }
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed);
  if (!match) {
    return {
      ok: false,
      error: trCurrent(
        'Podaj poprawną datę urodzenia (RRRR-MM-DD).',
        'Enter a valid date of birth (YYYY-MM-DD).',
      ),
    };
  }
  const year = Number(match[1]);
  const age = calculateAgeYears(trimmed, now);
  if (age === null || year < MIN_BIRTH_YEAR) {
    return {
      ok: false,
      error: trCurrent('Podaj poprawną datę urodzenia.', 'Enter a valid date of birth.'),
    };
  }
  if (age < 0) {
    return {
      ok: false,
      error: trCurrent(
        'Data urodzenia nie może być w przyszłości.',
        'Date of birth cannot be in the future.',
      ),
    };
  }
  if (age < MIN_REGISTRATION_AGE_YEARS) {
    return {
      ok: false,
      error: trCurrent(
        'Aby założyć konto, musisz mieć ukończone 16 lat. Młodszych uczestników możesz dodać jako rodzic w profilu.',
        'You must be at least 16 years old to create an account. Younger participants can be added later under Participants.',
      ),
    };
  }
  if (age > MAX_REGISTRATION_AGE_YEARS) {
    return {
      ok: false,
      error: trCurrent('Podaj poprawną datę urodzenia.', 'Enter a valid date of birth.'),
    };
  }
  return { ok: true, value: trimmed };
}

export function normalizeAndValidateOptionalPhone(raw: string): ValidationResult<string | null> {
  const trimmed = raw.trim();
  if (trimmed === '') return { ok: true, value: null };
  const collapsed = trimmed.replace(/\s+/g, ' ');
  if (Array.from(collapsed).length > 32) {
    return {
      ok: false,
      error: trCurrent(
        'Numer telefonu może mieć maksymalnie 32 znaki.',
        'Phone number can be at most 32 characters long.',
      ),
    };
  }
  if (!/^\+?[0-9\s\-()]+$/.test(collapsed)) {
    return {
      ok: false,
      error: trCurrent(
        'Podaj poprawny numer telefonu (np. +48 500 123 456).',
        'Enter a valid phone number (e.g. +48 500 123 456).',
      ),
    };
  }
  const digits = collapsed.replace(/\D/g, '').length;
  if (digits < 7 || digits > 15) {
    return {
      ok: false,
      error: trCurrent(
        'Numer telefonu musi zawierać od 7 do 15 cyfr.',
        'Phone number must contain between 7 and 15 digits.',
      ),
    };
  }
  return { ok: true, value: collapsed };
}

export function normalizeAndValidateOptionalCity(raw: string): ValidationResult<string | null> {
  const trimmed = raw.trim();
  if (trimmed === '') return { ok: true, value: null };
  const length = Array.from(trimmed).length;
  if (length < 2) {
    return {
      ok: false,
      error: trCurrent(
        'Nazwa miasta musi mieć co najmniej 2 znaki.',
        'City name must be at least 2 characters long.',
      ),
    };
  }
  if (length > 100) {
    return {
      ok: false,
      error: trCurrent(
        'Nazwa miasta może mieć maksymalnie 100 znaków.',
        'City name can be at most 100 characters long.',
      ),
    };
  }
  return { ok: true, value: trimmed };
}

export function normalizeAndValidateOptionalOrganizationName(
  raw: string,
): ValidationResult<string | null> {
  const trimmed = raw.trim();
  if (trimmed === '') return { ok: true, value: null };
  const length = Array.from(trimmed).length;
  if (length < 2) {
    return {
      ok: false,
      error: trCurrent(
        'Nazwa firmy lub studia musi mieć co najmniej 2 znaki.',
        'Business or studio name must be at least 2 characters long.',
      ),
    };
  }
  if (length > 100) {
    return {
      ok: false,
      error: trCurrent(
        'Nazwa firmy lub studia może mieć maksymalnie 100 znaków.',
        'Business or studio name can be at most 100 characters long.',
      ),
    };
  }
  return { ok: true, value: trimmed };
}

export const MAX_ORGANIZER_BIO_CHARS = 5000;

export function normalizeAndValidateOrganizerBio(
  raw: string,
  required = true,
): ValidationResult<string | null> {
  const trimmed = raw.trim();
  if (trimmed === '') {
    if (!required) return { ok: true, value: null };
    return {
      ok: false,
      error: trCurrent(
        'Opisz krótko swoją działalność (co prowadzisz i dla kogo).',
        'Briefly describe your classes and activities.',
      ),
    };
  }
  const length = Array.from(trimmed).length;
  if (required && length < 10) {
    return {
      ok: false,
      error: trCurrent(
        'Opis działalności powinien mieć co najmniej 10 znaków.',
        'Description must be at least 10 characters long.',
      ),
    };
  }
  if (length > MAX_ORGANIZER_BIO_CHARS) {
    return {
      ok: false,
      error: trCurrent(
        'Opis działalności może mieć maksymalnie 5 000 znaków.',
        'Description can be at most 5,000 characters long.',
      ),
    };
  }
  return { ok: true, value: trimmed };
}

export function normalizeAndValidateOptionalHttpUrl(
  raw: string,
  fieldLabelPl: string,
  fieldLabelEn: string,
  allowedDomains?: readonly string[],
): ValidationResult<string | null> {
  const trimmed = raw.trim();
  if (trimmed === '') return { ok: true, value: null };
  if (/\s/.test(trimmed)) {
    return {
      ok: false,
      error: trCurrent(
        `Adres ${fieldLabelPl} nie może zawierać spacji.`,
        `${fieldLabelEn} URL cannot contain spaces.`,
      ),
    };
  }
  const hasExplicitScheme = /^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(trimmed);
  const candidate = hasExplicitScheme ? trimmed : `https://${trimmed}`;
  if (Array.from(candidate).length > 300) {
    return {
      ok: false,
      error: trCurrent(
        `Adres ${fieldLabelPl} jest za długi (maks. 300 znaków).`,
        `${fieldLabelEn} URL is too long (max 300 characters).`,
      ),
    };
  }
  let parsed: URL;
  try {
    parsed = new URL(candidate);
  } catch {
    return {
      ok: false,
      error: trCurrent(
        `Podaj poprawny adres ${fieldLabelPl} (np. https://...).`,
        `Enter a valid ${fieldLabelEn} URL (e.g. https://...).`,
      ),
    };
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return {
      ok: false,
      error: trCurrent(
        `Adres ${fieldLabelPl} musi zaczynać się od http:// lub https://.`,
        `${fieldLabelEn} URL must start with http:// or https://.`,
      ),
    };
  }
  const host = parsed.hostname.toLowerCase();
  if (!host || !host.includes('.') || host.startsWith('.') || host.endsWith('.')) {
    return {
      ok: false,
      error: trCurrent(
        `Podaj poprawny adres ${fieldLabelPl}.`,
        `Enter a valid ${fieldLabelEn} URL.`,
      ),
    };
  }
  if (allowedDomains && allowedDomains.length > 0) {
    const matches = allowedDomains.some(
      (domain) => host === domain || host.endsWith(`.${domain}`),
    );
    if (!matches) {
      return {
        ok: false,
        error: trCurrent(
          `Adres ${fieldLabelPl} musi wskazywać oficjalną domenę serwisu.`,
          `${fieldLabelEn} URL must point to the official domain.`,
        ),
      };
    }
  }
  return { ok: true, value: candidate };
}

export function normalizeChatMessage(raw: string): ValidationResult<string> {
  const trimmed = raw.trim();
  if (trimmed === '') {
    return {
      ok: false,
      error: trCurrent('Wpisz treść wiadomości.', 'Enter a message.'),
    };
  }
  if (Array.from(trimmed).length > MAX_CHAT_MESSAGE_CHARS) {
    return {
      ok: false,
      error: trCurrent(
        'Wiadomość może mieć maksymalnie 2000 znaków.',
        'Message can be at most 2000 characters long.',
      ),
    };
  }
  return { ok: true, value: trimmed };
}

export interface NormalizedParticipantInput {
  first_name: string;
  last_name: string | null;
  birth_year: number | null;
  notes: string | null;
}

function trimNonEmpty(value: string | null | undefined): string | null {
  const trimmed = value?.trim();
  return trimmed ? trimmed : null;
}

export function validateParticipantInput(
  input: ParticipantInput,
  currentYear: number,
): ValidationResult<NormalizedParticipantInput> {
  const firstName = input.first_name.trim();
  if (firstName === '') {
    return {
      ok: false,
      error: trCurrent('Podaj imię uczestnika.', "Enter the participant's first name."),
    };
  }
  if (Array.from(firstName).length > MAX_PARTICIPANT_NAME_LEN) {
    return {
      ok: false,
      error: trCurrent(
        'Imię może mieć maksymalnie 80 znaków.',
        'First name can be at most 80 characters long.',
      ),
    };
  }

  const lastName = trimNonEmpty(input.last_name);
  if (lastName && Array.from(lastName).length > MAX_PARTICIPANT_NAME_LEN) {
    return {
      ok: false,
      error: trCurrent(
        'Nazwisko może mieć maksymalnie 80 znaków.',
        'Last name can be at most 80 characters long.',
      ),
    };
  }

  const notes = trimNonEmpty(input.notes);
  if (notes && Array.from(notes).length > MAX_PARTICIPANT_NOTES_LEN) {
    return {
      ok: false,
      error: trCurrent(
        'Notatka może mieć maksymalnie 500 znaków.',
        'Notes can be at most 500 characters long.',
      ),
    };
  }

  const birthYear = input.birth_year ?? null;
  if (
    birthYear !== null &&
    (!Number.isInteger(birthYear) ||
      birthYear < MIN_BIRTH_YEAR ||
      birthYear > currentYear)
  ) {
    return {
      ok: false,
      error: trCurrent(
        'Rok urodzenia musi być poprawnym rokiem z przeszłości.',
        'Birth year must be a valid past year.',
      ),
    };
  }

  return {
    ok: true,
    value: {
      first_name: firstName,
      last_name: lastName,
      birth_year: birthYear,
      notes,
    },
  };
}
