import { trCurrent } from './i18n';
import type { ApiErrorBody } from './types';

const WORKSPACE_STORAGE_KEY = 'kursingo_org_workspace_id';
let activeOrganizerWorkspaceId: string | null = null;

if (typeof window !== 'undefined') {
  try {
    activeOrganizerWorkspaceId = window.localStorage.getItem(WORKSPACE_STORAGE_KEY);
  } catch {
    activeOrganizerWorkspaceId = null;
  }
  window.addEventListener('kursingo:session-cleared', () => {
    activeOrganizerWorkspaceId = null;
    try {
      window.localStorage.removeItem(WORKSPACE_STORAGE_KEY);
    } catch {
      // ignore
    }
  });
}

export function getActiveOrganizerWorkspaceId(): string | null {
  return activeOrganizerWorkspaceId;
}

export function setActiveOrganizerWorkspaceId(id: string | null) {
  activeOrganizerWorkspaceId = id && id.trim() ? id.trim() : null;
  if (typeof window !== 'undefined') {
    try {
      if (activeOrganizerWorkspaceId) {
        window.localStorage.setItem(WORKSPACE_STORAGE_KEY, activeOrganizerWorkspaceId);
      } else {
        window.localStorage.removeItem(WORKSPACE_STORAGE_KEY);
      }
    } catch {
      // ignore
    }
  }
}

function mergeOrganizerHeaders(
  url: string,
  base?: HeadersInit,
): HeadersInit | undefined {
  if (!activeOrganizerWorkspaceId || !url.startsWith('/api/v1/organizer/')) {
    return base;
  }
  const headers = new Headers(base);
  if (!headers.has('X-Organizer-Id')) {
    headers.set('X-Organizer-Id', activeOrganizerWorkspaceId);
  }
  return headers;
}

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

function networkErrorMessage(): string {
  return trCurrent(
    'Brak połączenia z serwerem. Spróbuj ponownie.',
    'Cannot connect to the server. Please try again.',
  );
}

function invalidResponseMessage(): string {
  return trCurrent(
    'Otrzymano nieprawidłową odpowiedź serwera.',
    'Received an invalid response from the server.',
  );
}

function genericErrorMessage(): string {
  return trCurrent(
    'Nie udało się wykonać operacji. Spróbuj ponownie.',
    'Operation failed. Please try again.',
  );
}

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
      headers: mergeOrganizerHeaders(url, init?.headers),
    });
  } catch (error) {
    if ((error as Error)?.name === 'AbortError') {
      throw error;
    }
    throw new ApiError(0, 'network_error', networkErrorMessage());
  }

  if (!response.ok) {
    throw await readError(response, genericErrorMessage());
  }

  try {
    return (await response.json()) as T;
  } catch {
    throw new ApiError(response.status, 'invalid_response', invalidResponseMessage());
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
      headers: mergeOrganizerHeaders(
        url,
        payload === undefined
          ? undefined
          : { 'Content-Type': 'application/json' },
      ),
      body: payload === undefined ? undefined : JSON.stringify(payload),
    });
  } catch {
    throw new ApiError(0, 'network_error', networkErrorMessage());
  }

  if (!response.ok) {
    throw await readError(response, genericErrorMessage());
  }

  if (response.status === 204) {
    return undefined as T;
  }

  try {
    return (await response.json()) as T;
  } catch {
    throw new ApiError(response.status, 'invalid_response', invalidResponseMessage());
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

export function deleteJsonWithBody<B, T = void>(url: string, payload: B): Promise<T> {
  return sendJson<B, T>('DELETE', url, payload);
}

export async function deleteVoid(url: string): Promise<void> {
  await deleteJson<unknown>(url);
}

export async function uploadRawImage<T>(
  url: string,
  file: File,
  fallbackMessage?: string,
): Promise<T> {
  const effectiveFallback =
    fallbackMessage ??
    trCurrent(
      'Nie udało się zapisać zdjęcia. Spróbuj ponownie.',
      'Failed to save the image. Please try again.',
    );
  if (file.type && !ALLOWED_IMAGE_TYPES.includes(file.type as (typeof ALLOWED_IMAGE_TYPES)[number])) {
    throw new ApiError(
      0,
      'invalid_file_type',
      trCurrent(
        'Obsługiwane są tylko pliki graficzne JPG, PNG, WebP lub GIF.',
        'Only JPG, PNG, WebP, or GIF image files are supported.',
      ),
    );
  }
  if (file.size > MAX_UPLOAD_BYTES) {
    throw new ApiError(
      0,
      'file_too_large',
      trCurrent(
        'Zdjęcie jest za duże. Maksymalny rozmiar pliku to 5 MB.',
        'The image is too large. Maximum file size is 5 MB.',
      ),
    );
  }

  let response: Response;
  try {
    response = await fetch(url, {
      method: 'POST',
      credentials: 'same-origin',
      headers: mergeOrganizerHeaders(url, {
        'Content-Type': file.type || 'application/octet-stream',
      }),
      body: file,
    });
  } catch {
    throw new ApiError(0, 'network_error', networkErrorMessage());
  }

  if (!response.ok) {
    throw await readError(response, effectiveFallback);
  }

  try {
    return (await response.json()) as T;
  } catch {
    throw new ApiError(response.status, 'invalid_response', invalidResponseMessage());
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
export function errorMessage(error: unknown, fallback?: string): string {
  if (error instanceof Error && error.message) {
    return error.message;
  }
  return fallback ?? genericErrorMessage();
}
