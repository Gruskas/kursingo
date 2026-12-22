import type { ApiErrorBody } from './types';

export class ApiError extends Error {
  status: number;
  code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
  }
}

const NETWORK_ERROR = 'Brak połączenia z serwerem. Spróbuj ponownie.';
const INVALID_RESPONSE = 'Otrzymano nieprawidłową odpowiedź serwera.';
const GENERIC_ERROR = 'Nie udało się wykonać operacji. Spróbuj ponownie.';

export const ALLOWED_IMAGE_TYPES = [
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif',
] as const;

export const MAX_UPLOAD_BYTES = 5 * 1024 * 1024;

async function readError(response: Response, fallback: string): Promise<ApiError> {
  let body: Partial<ApiErrorBody> | null = null;
  try {
    body = (await response.json()) as Partial<ApiErrorBody>;
  } catch {
    body = null;
  }
  return new ApiError(
    response.status,
    body?.code ?? 'error',
    body?.message ?? fallback,
  );
}

export async function getJson<T>(url: string, init?: RequestInit): Promise<T> {
  let response: Response;
  try {
    response = await fetch(url, {
      credentials: 'same-origin',
      ...init,
    });
  } catch (error) {
    if ((error as Error)?.name === 'AbortError') {
      throw error;
    }
    throw new ApiError(0, 'network_error', NETWORK_ERROR);
  }

  if (!response.ok) {
    throw await readError(response, GENERIC_ERROR);
  }

  try {
    return (await response.json()) as T;
  } catch {
    throw new ApiError(response.status, 'invalid_response', INVALID_RESPONSE);
  }
}

async function sendJson<B, T>(
  method: 'POST' | 'PUT' | 'DELETE',
  url: string,
  payload?: B,
): Promise<T> {
  let response: Response;
  try {
    response = await fetch(url, {
      method,
      credentials: 'same-origin',
      headers:
        payload === undefined
          ? undefined
          : { 'Content-Type': 'application/json' },
      body: payload === undefined ? undefined : JSON.stringify(payload),
    });
  } catch {
    throw new ApiError(0, 'network_error', NETWORK_ERROR);
  }

  if (!response.ok) {
    throw await readError(response, GENERIC_ERROR);
  }

  if (response.status === 204) {
    return undefined as T;
  }

  try {
    return (await response.json()) as T;
  } catch {
    throw new ApiError(response.status, 'invalid_response', INVALID_RESPONSE);
  }
}

export function postJson<B, T>(url: string, payload?: B): Promise<T> {
  return sendJson<B, T>('POST', url, payload);
}

export function putJson<B, T>(url: string, payload: B): Promise<T> {
  return sendJson<B, T>('PUT', url, payload);
}

export function deleteJson<T>(url: string): Promise<T> {
  return sendJson<undefined, T>('DELETE', url);
}

export async function deleteVoid(url: string): Promise<void> {
  await deleteJson<unknown>(url);
}

export async function uploadRawImage<T>(
  url: string,
  file: File,
  fallbackMessage = 'Nie udało się zapisać zdjęcia. Spróbuj ponownie.',
): Promise<T> {
  if (file.type && !ALLOWED_IMAGE_TYPES.includes(file.type as (typeof ALLOWED_IMAGE_TYPES)[number])) {
    throw new ApiError(0, 'invalid_file_type', 'Obsługiwane są tylko pliki graficzne JPG, PNG, WebP lub GIF.');
  }
  if (file.size > MAX_UPLOAD_BYTES) {
    throw new ApiError(0, 'file_too_large', 'Zdjęcie jest za duże. Maksymalny rozmiar pliku to 5 MB.');
  }

  let response: Response;
  try {
    response = await fetch(url, {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': file.type || 'application/octet-stream' },
      body: file,
    });
  } catch {
    throw new ApiError(0, 'network_error', NETWORK_ERROR);
  }

  if (!response.ok) {
    throw await readError(response, fallbackMessage);
  }

  try {
    return (await response.json()) as T;
  } catch {
    throw new ApiError(response.status, 'invalid_response', INVALID_RESPONSE);
  }
}

export function encodeQuery(params: Array<[string, string]>): string {
  return params
    .map(
      ([key, value]) =>
        `${encodeURIComponent(key)}=${encodeURIComponent(value)}`,
    )
    .join('&');
}

/** Human-readable message for any thrown value. */
export function errorMessage(error: unknown, fallback = GENERIC_ERROR): string {
  if (error instanceof Error && error.message) {
    return error.message;
  }
  return fallback;
}
