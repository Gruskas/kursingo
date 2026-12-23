import type { Metadata } from 'next';

import OrganizerPublicProfileClient from '@/components/organizer/OrganizerPublicProfileClient';
import type { PublicOrganizerProfile } from '@/lib/types';

const API_ORIGIN = process.env.API_ORIGIN || 'http://127.0.0.1:8080';

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;

  try {
    const response = await fetch(
      `${API_ORIGIN}/api/v1/organizers/${encodeURIComponent(slug)}`,
      { cache: 'no-store' },
    );
    if (!response.ok) return { title: 'Organizator — Kursingo' };
    const profile = (await response.json()) as PublicOrganizerProfile;
    return {
      title: `${profile.display_name} — Organizator w Kursingo`,
      description:
        profile.bio ?? `Zajęcia, kursy i warsztaty prowadzone przez ${profile.display_name}.`,
    };
  } catch {
    return { title: 'Organizator — Kursingo' };
  }
}

export default function Page() {
  return <OrganizerPublicProfileClient />;
}
