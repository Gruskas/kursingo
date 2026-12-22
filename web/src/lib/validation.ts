import type { ParticipantInput } from './types';

export const MAX_CHAT_MESSAGE_CHARS = 2000;
export const MAX_PARTICIPANT_NAME_LEN = 80;
export const MAX_PARTICIPANT_NOTES_LEN = 500;
export const MIN_BIRTH_YEAR = 1900;

export type ValidationResult<T> =
  | { ok: true; value: T }
  | { ok: false; error: string };

export function normalizeAndValidateEmail(raw: string): ValidationResult<string> {
  const normalized = raw.trim().toLowerCase();
  if (normalized === '') {
    return { ok: false, error: 'Wpisz adres e-mail.' };
  }
  if (/\s/.test(normalized)) {
    return { ok: false, error: 'Adres e-mail nie może zawierać spacji.' };
  }
  const atIndex = normalized.indexOf('@');
  if (atIndex === -1) {
    return { ok: false, error: 'Adres e-mail musi zawierać znak „@”.' };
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
    return { ok: false, error: 'Podaj poprawny adres e-mail (np. anna@example.pl).' };
  }
  return { ok: true, value: normalized };
}

export function validatePassword(password: string): ValidationResult<void> {
  if (password === '') {
    return { ok: false, error: 'Wpisz hasło.' };
  }
  const length = Array.from(password).length;
  if (length < 8) {
    return { ok: false, error: 'Hasło musi mieć co najmniej 8 znaków.' };
  }
  if (length > 128) {
    return { ok: false, error: 'Hasło może mieć maksymalnie 128 znaków.' };
  }
  return { ok: true, value: undefined };
}

export function normalizeAndValidateDisplayName(raw: string): ValidationResult<string> {
  const trimmed = raw.trim();
  if (trimmed === '') {
    return { ok: false, error: 'Wpisz imię i nazwisko lub nazwę.' };
  }
  const length = Array.from(trimmed).length;
  if (length < 2) {
    return { ok: false, error: 'Imię lub nazwa musi mieć co najmniej 2 znaki.' };
  }
  if (length > 80) {
    return { ok: false, error: 'Imię lub nazwa może mieć maksymalnie 80 znaków.' };
  }
  return { ok: true, value: trimmed };
}

export function normalizeChatMessage(raw: string): ValidationResult<string> {
  const trimmed = raw.trim();
  if (trimmed === '') {
    return { ok: false, error: 'Wpisz treść wiadomości.' };
  }
  if (Array.from(trimmed).length > MAX_CHAT_MESSAGE_CHARS) {
    return { ok: false, error: 'Wiadomość może mieć maksymalnie 2000 znaków.' };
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
    return { ok: false, error: 'Podaj imię uczestnika.' };
  }
  if (Array.from(firstName).length > MAX_PARTICIPANT_NAME_LEN) {
    return { ok: false, error: 'Imię może mieć maksymalnie 80 znaków.' };
  }

  const lastName = trimNonEmpty(input.last_name);
  if (lastName && Array.from(lastName).length > MAX_PARTICIPANT_NAME_LEN) {
    return { ok: false, error: 'Nazwisko może mieć maksymalnie 80 znaków.' };
  }

  const notes = trimNonEmpty(input.notes);
  if (notes && Array.from(notes).length > MAX_PARTICIPANT_NOTES_LEN) {
    return { ok: false, error: 'Notatka może mieć maksymalnie 500 znaków.' };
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
      error: 'Rok urodzenia musi być poprawnym rokiem z przeszłości.',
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
