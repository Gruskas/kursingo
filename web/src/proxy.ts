import { NextResponse } from 'next/server';
import type { NextFetchEvent, NextRequest } from 'next/server';

const KNOWN_BOT_UA_RE =
  /(googlebot|google-inspectiontool|adsbot-google|mediapartners-google|bingbot|bingpreview|msnbot|duckduckbot|yandexbot|baiduspider|applebot|seznambot|petalbot|qwantify|sogou|yahoo! slurp|gptbot|oai-searchbot|chatgpt-user|claudebot|claude-web|anthropic-ai|perplexitybot|bytespider|ccbot|google-extended|meta-externalagent|amazonbot|cohere-ai|diffbot|youbot|ahrefsbot|semrushbot|mj12bot|dotbot|rogerbot|blexbot|dataforseobot|screaming frog|uptimerobot|pingdom|statuscake|better uptime|betterstack|datadog|newrelicpinger|site24x7|checkly|gtmetrix|chrome-lighthouse|pagespeed|facebookexternalhit|facebot|twitterbot|linkedinbot|slackbot|discordbot|telegrambot|whatsapp|pinterestbot|skypeuripreview|vkshare|embedly|headlesschrome|playwright|puppeteer|selenium|webdriver|phantomjs|cypress|htmlunit|curl\/|wget\/|python-requests|python-urllib|python-httpx|aiohttp|scrapy|go-http-client|axios\/|node-fetch|undici|postmanruntime|insomnia\/|httpie\/|okhttp\/|apache-httpclient|guzzlehttp|libwww-perl|java\/|zgrab|masscan|nuclei|sqlmap|nikto|nmap scripting|^node$|^python\/|^ruby|^php\/|^curl|^wget)/i;

const GENERIC_BOT_TOKEN_RE =
  /(bot|crawler|spider)(?![a-z])|(?<![a-z])(scraper|slurp|fetcher|indexer|archiver|monitoring|probe|httpclient|http_client|urlgrabber)(?![a-z])/i;

function detectServerSideBot(request: NextRequest): {
  shouldReport: boolean;
  suspectedStealth: boolean;
} {
  const ua = (request.headers.get('user-agent') ?? '').trim();
  if (!ua) {
    return { shouldReport: true, suspectedStealth: false };
  }

  const cleanedUa = ua.replace(/cubot/gi, '');
  if (KNOWN_BOT_UA_RE.test(ua) || GENERIC_BOT_TOKEN_RE.test(cleanedUa)) {
    return { shouldReport: true, suspectedStealth: false };
  }

  // Catch raw HTTP scripts spoofing a Mozilla UA without standard browser headers
  // (e.g., `curl -A "Mozilla/5.0 ..."`, which omits Accept-Language & Sec-Fetch-Site and sends Accept: */*).
  const accept = (request.headers.get('accept') ?? '').trim();
  const acceptLanguage = (request.headers.get('accept-language') ?? '').trim();
  const secFetchSite = (request.headers.get('sec-fetch-site') ?? '').trim();

  if (!acceptLanguage && !secFetchSite && (accept === '' || accept === '*/*')) {
    return { shouldReport: true, suspectedStealth: true };
  }

  return { shouldReport: false, suspectedStealth: false };
}

function getApiOrigin(): string {
  return (process.env.API_ORIGIN || 'http://127.0.0.1:8080').replace(/\/+$/, '');
}

/**
 * Next.js 16 server-side proxy for capturing non-JS bots, crawlers, link previewers,
 * and automated HTTP clients hitting public routes, `/robots.txt`, or `/sitemap.xml`.
 *
 * Real browser visits (and JS-capable headless browsers) are recorded by `<TrafficTracker />`
 * so client-side App Router navigations and live heartbeats are tracked cleanly without
 * prefetch pollution or double-counting.
 */
export function proxy(request: NextRequest, event: NextFetchEvent) {
  if (request.method !== 'GET' && request.method !== 'HEAD') {
    return NextResponse.next();
  }

  const { shouldReport, suspectedStealth } = detectServerSideBot(request);
  if (!shouldReport) {
    return NextResponse.next();
  }

  const pathname = request.nextUrl.pathname;
  const rawUa = (request.headers.get('user-agent') ?? '').trim();
  const referer = request.headers.get('referer') ?? undefined;

  const headers = new Headers();
  headers.set('content-type', 'application/json');
  // Preserve empty UA explicitly so Node's fetch does not inject `User-Agent: node`.
  headers.set('user-agent', rawUa || 'unknown-bot/empty-ua');

  const trustedProxyHops = Number.parseInt(
    process.env.TRUSTED_PROXY_HOPS || '0',
    10,
  );
  if (Number.isFinite(trustedProxyHops) && trustedProxyHops > 0) {
    const xff = request.headers.get('x-forwarded-for');
    if (xff) headers.set('x-forwarded-for', xff);
    const xfh = request.headers.get('x-forwarded-host');
    if (xfh) headers.set('x-forwarded-host', xfh);
  }
  const host = request.headers.get('host');
  if (host && !headers.has('x-forwarded-host')) {
    headers.set('x-forwarded-host', host);
  }

  const targetUrl = `${getApiOrigin()}/api/v1/traffic/event`;

  event.waitUntil(
    fetch(targetUrl, {
      method: 'POST',
      headers,
      cache: 'no-store',
      signal: AbortSignal.timeout(2500),
      body: JSON.stringify({
        kind: 'pageview',
        path: pathname,
        referrer: referer,
        source: 'server',
        is_webdriver: false,
        suspected_bot: suspectedStealth,
      }),
    }).catch(() => {
      // Non-blocking telemetry: never fail page delivery if API is unreachable.
    }),
  );

  return NextResponse.next();
}

export const config = {
  matcher: [
    '/((?!api|_next/static|_next/image|uploads|health|admin|favicon\\.ico|favicon\\.svg|manifest\\.webmanifest|.*\\.(?:png|jpg|jpeg|webp|gif|svg|ico|css|js|mjs|map|woff|woff2|ttf|eot|otf|avif|mp4|webm)$).*)',
  ],
};
