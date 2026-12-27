import {
  buildSafeUpstreamPath,
  invalidProxyPathResponse,
  proxyRequest,
} from '@/lib/proxy';

export const dynamic = 'force-dynamic';

type RouteContext = {
  params: Promise<{ path: string[] }>;
};

export async function GET(request: Request, context: RouteContext) {
  const { path } = await context.params;
  const safePath = buildSafeUpstreamPath('/health', path);
  if (!safePath) return invalidProxyPathResponse();
  return proxyRequest(request, safePath);
}
