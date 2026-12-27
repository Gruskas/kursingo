import {
  buildSafeUpstreamPath,
  invalidProxyPathResponse,
  proxyRequest,
} from '@/lib/proxy';

export const dynamic = 'force-dynamic';

type RouteContext = {
  params: Promise<{ path: string[] }>;
};

async function handle(request: Request, context: RouteContext) {
  const { path } = await context.params;
  const safePath = buildSafeUpstreamPath('/api', path);
  if (!safePath) return invalidProxyPathResponse();
  return proxyRequest(request, safePath);
}

export const GET = handle;
export const POST = handle;
export const PUT = handle;
export const PATCH = handle;
export const DELETE = handle;
export const OPTIONS = handle;
export const HEAD = handle;
