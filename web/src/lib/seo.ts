const DEFAULT_SITE_URL = 'http://127.0.0.1:3000';
const DEFAULT_API_ORIGIN = 'http://127.0.0.1:8080';

/** Canonical site origin used for metadataBase, Open Graph, sitemap, and robots. */
export function getSiteUrl(): string {
  const raw = (process.env.NEXT_PUBLIC_SITE_URL || DEFAULT_SITE_URL).trim();
  return raw.replace(/\/+$/, '');
}

/** Internal server-side API origin for SSR and metadata fetches. */
export function getApiOrigin(): string {
  const raw = (process.env.API_ORIGIN || DEFAULT_API_ORIGIN).trim();
  return raw.replace(/\/+$/, '');
}

/** Resolves a relative image or route path to an absolute URL using `getSiteUrl()`. */
export function toAbsoluteUrl(pathOrUrl: string | null | undefined): string | undefined {
  if (!pathOrUrl) return undefined;
  const trimmed = pathOrUrl.trim();
  if (!trimmed) return undefined;
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  return `${getSiteUrl()}${trimmed.startsWith('/') ? '' : '/'}${trimmed}`;
}

/** Safely fetches JSON from the backend API in Server Components / route metadata. */
export async function fetchApiServer<T>(
  path: string,
  options?: number | { timeoutMs?: number; revalidate?: number },
): Promise<T | null> {
  const timeoutMs =
    typeof options === 'number' ? options : (options?.timeoutMs ?? 3000);
  const revalidate =
    typeof options === 'object' ? options.revalidate : undefined;
  try {
    const normalized = path.startsWith('/') ? path : `/${path}`;
    const init: RequestInit & { next?: { revalidate: number } } =
      revalidate !== undefined
        ? { next: { revalidate }, signal: AbortSignal.timeout(timeoutMs) }
        : { cache: 'no-store', signal: AbortSignal.timeout(timeoutMs) };
    const response = await fetch(`${getApiOrigin()}${normalized}`, init);
    if (!response.ok) return null;
    return (await response.json()) as T;
  } catch {
    return null;
  }
}

/** Serializes JSON-LD safely by escaping HTML-significant chars and JS line terminators. */
export function safeJsonLd(data: Record<string, unknown>): string {
  return JSON.stringify(data)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
}
