import { trCurrent } from './i18n';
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
