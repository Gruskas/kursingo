/**
 * Runtime HTTP reverse proxy to the Rust API server (`API_ORIGIN`).
 *
 * Unlike `next.config.ts` `rewrites()` (which bake `API_ORIGIN` at build time),
 * reading `process.env.API_ORIGIN` inside Route Handlers ensures `next start`
 * always honors the runtime `API_ORIGIN` environment variable while preserving
 * same-origin `HttpOnly` session cookies, query strings, raw binary uploads
 * (avatars/covers), and binary image downloads (`/uploads/*`).
 */
const MAX_PROXY_BODY_BYTES = 6 * 1024 * 1024;
const UPSTREAM_TIMEOUT_MS = 15_000;

function getApiOrigin(): string {
  return (process.env.API_ORIGIN || 'http://127.0.0.1:8080').replace(/\/+$/, '');
}

/**
 * Validates and builds a normalized upstream path for catch-all proxy handlers.
 * Rejects path traversal segments (`..`, `.`), encoded separators, slashes, backslashes,
 * percent signs, and control characters so callers cannot escape the mounted prefix.
 */
export function buildSafeUpstreamPath(
  prefix: '/api' | '/uploads' | '/health',
  segments: string[],
): string | null {
  if (!Array.isArray(segments) || segments.length === 0) {
    return null;
  }
  const encoded: string[] = [];
  for (const segment of segments) {
    if (
      typeof segment !== 'string' ||
      segment.length === 0 ||
      segment === '.' ||
      segment === '..' ||
      /[\\/\u0000-\u001f\u007f%]/.test(segment)
    ) {
      return null;
    }
    encoded.push(encodeURIComponent(segment));
  }

  const candidate = `${prefix}/${encoded.join('/')}`;
  const apiOrigin = getApiOrigin();
  try {
    const base = new URL(apiOrigin);
    const resolved = new URL(candidate, base);
    if (resolved.origin !== base.origin) {
      return null;
    }
    if (
      resolved.pathname !== prefix &&
      !resolved.pathname.startsWith(`${prefix}/`)
    ) {
      return null;
    }
    return resolved.pathname;
  } catch {
    return null;
  }
}

export function invalidProxyPathResponse(): Response {
  return Response.json(
    {
      code: 'bad_request',
      message: 'Nieprawidłowa ścieżka żądania.',
    },
    { status: 400 },
  );
}

export async function proxyRequest(
  request: Request,
  upstreamPath: string,
): Promise<Response> {
  const apiOrigin = getApiOrigin();
  const incomingUrl = new URL(request.url);
  let targetUrl: string;
  try {
    const base = new URL(apiOrigin);
    const resolved = new URL(`${upstreamPath}${incomingUrl.search}`, base);
    if (resolved.origin !== base.origin) {
      return invalidProxyPathResponse();
    }
    targetUrl = resolved.toString();
  } catch {
    return invalidProxyPathResponse();
  }

  const trustedProxyHops = Number.parseInt(
    process.env.TRUSTED_PROXY_HOPS || '0',
    10,
  );
  const trustEdgeProxy = Number.isFinite(trustedProxyHops) && trustedProxyHops > 0;

  const headers = new Headers();
  const forwardHeaders = [
    'cookie',
    'content-type',
    'accept',
    'authorization',
    'origin',
    'referer',
    'sec-fetch-site',
    'if-none-match',
    'if-modified-since',
    'user-agent',
  ] as const;

  for (const name of forwardHeaders) {
    const value = request.headers.get(name);
    if (value) headers.set(name, value);
  }

  if (trustEdgeProxy) {
    const xff = request.headers.get('x-forwarded-for');
    if (xff) headers.set('x-forwarded-for', xff);
    const xfh = request.headers.get('x-forwarded-host');
    if (xfh) {
      headers.set('x-forwarded-host', xfh);
    } else {
      const host = request.headers.get('host');
      if (host) headers.set('x-forwarded-host', host);
    }
    const xfp = request.headers.get('x-forwarded-proto');
    if (xfp) {
      headers.set('x-forwarded-proto', xfp);
    } else {
      headers.set('x-forwarded-proto', incomingUrl.protocol.replace(/:$/, ''));
    }
  } else {
    // Do not trust client-supplied forwarding headers when no edge proxy is configured.
    const host = request.headers.get('host');
    if (host) headers.set('x-forwarded-host', host);
    headers.set('x-forwarded-proto', incomingUrl.protocol.replace(/:$/, ''));
  }

  const method = request.method.toUpperCase();
  const hasBody = method !== 'GET' && method !== 'HEAD';

  if (hasBody) {
    const contentLengthHeader = request.headers.get('content-length');
    if (contentLengthHeader !== null) {
      const contentLength = Number.parseInt(contentLengthHeader, 10);
      if (Number.isFinite(contentLength) && contentLength > MAX_PROXY_BODY_BYTES) {
        return Response.json(
          {
            code: 'payload_too_large',
            message: 'Rozmiar żądania przekracza dopuszczalny limit (6 MB).',
          },
          { status: 413 },
        );
      }
    }
  }

  const isSseRequest =
    upstreamPath === '/api/v1/chat/events' ||
    (request.headers.get('accept') ?? '').includes('text/event-stream');

  let upstream: Response;
  try {
    const fetchInit: RequestInit & { duplex?: 'half' } = {
      method,
      headers,
      cache: 'no-store',
      redirect: 'manual',
      ...(isSseRequest ? {} : { signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS) }),
    };
    if (hasBody && request.body) {
      fetchInit.body = request.body;
      fetchInit.duplex = 'half';
    }
    upstream = await fetch(targetUrl, fetchInit);
  } catch (err) {
    const isTimeout =
      err instanceof Error &&
      (err.name === 'TimeoutError' || err.name === 'AbortError');
    return Response.json(
      {
        code: isTimeout ? 'upstream_timeout' : 'upstream_unreachable',
        message: isTimeout
          ? 'Przekroczono czas oczekiwania na odpowiedź serwera API.'
          : 'Brak połączenia z serwerem API. Spróbuj ponownie.',
      },
      { status: isTimeout ? 504 : 502 },
    );
  }

  const responseHeaders = new Headers();
  const passthroughHeaders = [
    'content-type',
    'content-length',
    'accept-ranges',
    'content-range',
    'cache-control',
    'etag',
    'last-modified',
    'content-disposition',
    'x-content-type-options',
    'location',
    'retry-after',
  ] as const;

  for (const name of passthroughHeaders) {
    const value = upstream.headers.get(name);
    if (value) responseHeaders.set(name, value);
  }

  const setCookies = (
    upstream.headers as Headers & { getSetCookie?: () => string[] }
  ).getSetCookie?.();
  for (const setCookie of setCookies ?? []) {
    responseHeaders.append('set-cookie', setCookie);
  }

  if (upstream.status === 204 || upstream.status === 304 || method === 'HEAD') {
    return new Response(null, {
      status: upstream.status,
      headers: responseHeaders,
    });
  }

  const contentType = upstream.headers.get('content-type') ?? '';
  if (contentType.includes('text/event-stream') && upstream.body) {
    responseHeaders.set('cache-control', 'no-cache, no-transform');
    responseHeaders.set('x-accel-buffering', 'no');
    return new Response(upstream.body, {
      status: upstream.status,
      headers: responseHeaders,
    });
  }

  if (upstream.body) {
    return new Response(upstream.body, {
      status: upstream.status,
      headers: responseHeaders,
    });
  }

  return new Response(null, {
    status: upstream.status,
    headers: responseHeaders,
  });
}
