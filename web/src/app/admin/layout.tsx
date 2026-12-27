import type { Metadata } from 'next';
import { cookies } from 'next/headers';
import { notFound } from 'next/navigation';

import { AdminShell } from '@/components/admin/AdminShell';
import { getApiOrigin } from '@/lib/seo';
import type { SessionStatusResponse } from '@/lib/types';

export const metadata: Metadata = {
  title: 'Panel administratora — Kursingo',
  description: 'Konsola operacyjna, moderacja, weryfikacja organizatorów i dziennik audytu.',
  robots: {
    index: false,
    follow: false,
  },
};

export const dynamic = 'force-dynamic';

async function verifyAdminSessionOnServer(): Promise<boolean> {
  const cookieStore = await cookies();
  const hostSession = cookieStore.get('__Host-kursingo_session')?.value;
  const devSession = cookieStore.get('kursingo_session')?.value;
  if (!hostSession && !devSession) {
    return false;
  }

  const cookieParts: string[] = [];
  if (hostSession) cookieParts.push(`__Host-kursingo_session=${hostSession}`);
  if (devSession) cookieParts.push(`kursingo_session=${devSession}`);

  try {
    const response = await fetch(`${getApiOrigin()}/api/v1/auth/session`, {
      headers: { Cookie: cookieParts.join('; ') },
      cache: 'no-store',
      signal: AbortSignal.timeout(3000),
    });
    if (!response.ok) return false;
    const data = (await response.json()) as SessionStatusResponse;
    return Boolean(data.user && data.user.roles.includes('admin'));
  } catch {
    return false;
  }
}

export default async function AdminLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const isAdmin = await verifyAdminSessionOnServer();
  if (!isAdmin) {
    notFound();
  }
  return <AdminShell>{children}</AdminShell>;
}
