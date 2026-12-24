/**
 * Runtime HTTP reverse proxy to the Rust API server (`API_ORIGIN`).
 *
 * Unlike `next.config.ts` `rewrites()` (which bake `API_ORIGIN` at build time),
 * reading `process.env.API_ORIGIN` inside Route Handlers ensures `next start`
 * always honors the runtime `API_ORIGIN` environment variable while preserving
 * same-origin `HttpOnly` session cookies, query strings, raw binary uploads
 * (avatars/covers), and binary image downloads (`/uploads/*`).
 */
export async function proxyRequest(
  request: Request,
  upstreamPath: string,
): Promise<Response> {
  const apiOrigin = (process.env.API_ORIGIN || 'http://127.0.0.1:8080').replace(
    /\/+$/,
    '',
  );
  const incomingUrl = new URL(request.url);
  const targetUrl = `${apiOrigin}${upstreamPath}${incomingUrl.search}`;

  const headers = new Headers();
  const forwardHeaders = [
    'cookie',
    'content-type',
    'accept',
    'authorization',
    'origin',
    'referer',
    'x-forwarded-for',
    'x-forwarded-host',
    'if-none-match',
    'if-modified-since',
    'user-agent',
  ] as const;

  for (const name of forwardHeaders) {
    const value = request.headers.get(name);
    if (value) headers.set(name, value);
  }
  if (!headers.has('x-forwarded-host')) {
    const host = request.headers.get('host');
    if (host) headers.set('x-forwarded-host', host);
  }

  const method = request.method.toUpperCase();
  const hasBody = method !== 'GET' && method !== 'HEAD';

  let upstream: Response;
  try {
    const fetchInit: RequestInit & { duplex?: 'half' } = {
      method,
      headers,
      cache: 'no-store',
      redirect: 'manual',
    };
    if (hasBody && request.body) {
      fetchInit.body = request.body;
      fetchInit.duplex = 'half';
    }
    upstream = await fetch(targetUrl, fetchInit);
  } catch {
    return Response.json(
      {
        code: 'upstream_unreachable',
        message: 'Brak połączenia z serwerem API. Spróbuj ponownie.',
      },
      { status: 502 },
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
