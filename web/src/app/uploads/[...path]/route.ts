import { proxyRequest } from '@/lib/proxy';

export const dynamic = 'force-dynamic';

type RouteContext = {
  params: Promise<{ path: string[] }>;
};

async function handle(request: Request, context: RouteContext) {
  const { path } = await context.params;
  const encoded = path.map((segment) => encodeURIComponent(segment)).join('/');
  return proxyRequest(request, `/uploads/${encoded}`);
}

export const GET = handle;
export const HEAD = handle;
