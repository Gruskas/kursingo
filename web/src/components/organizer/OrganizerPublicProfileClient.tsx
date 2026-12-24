'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';

import { Footer } from '@/components/Footer';
import { LiveActivityCard } from '@/components/LiveActivityCard';
import { Navbar } from '@/components/Navbar';
import { Badge } from '@/components/design-system/Badge';
import { LinkButton } from '@/components/design-system/Button';
import { Card } from '@/components/design-system/Card';
import {
  IconArrowRight,
  IconExternalLink,
  IconMapPin,
  IconShieldCheck,
  IconStar,
} from '@/components/design-system/icons';
import { Container } from '@/components/design-system/Layout';
import { errorMessage, getJson } from '@/lib/api';
import { initialOf, isValidSlug, resultsCountLabel, safeWebsiteUrl } from '@/lib/format';
import type { PublicOrganizerProfile } from '@/lib/types';
import { useLocale } from '@/providers/LocaleProvider';

export default function OrganizerPublicProfileClient() {
  const { locale, tr } = useLocale();
  const params = useParams<{ slug: string }>();
  const slug = params?.slug ?? '';

  const [profile, setProfile] = useState<PublicOrganizerProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!isValidSlug(slug)) {
      setError(tr('Nie znaleziono takiego organizatora.', 'Organizer not found.'));
      setLoading(false);
      return;
    }

    let active = true;
    setLoading(true);
    setError(null);

    getJson<PublicOrganizerProfile>(`/api/v1/organizers/${slug}`)
      .then((res) => {
        if (active) setProfile(res);
      })
      .catch((err: unknown) => {
        if (active) {
          setError(
            errorMessage(
              err,
              tr('Nie znaleziono takiego organizatora.', 'Organizer not found.'),
            ),
          );
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [slug, tr]);

  const website = profile ? safeWebsiteUrl(profile.website_url) : null;

  return (
    <div className="min-h-screen flex flex-col bg-canvas">
      <Navbar />
      <main className="flex-1 py-8 sm:py-12">
        <Container>
          <Link
            href="/szukaj"
            className="inline-flex items-center gap-1.5 text-sm font-medium text-brand-600 transition-colors hover:text-brand-700"
          >
            <IconArrowRight className="h-4 w-4 rotate-180" />
            {tr('Wróć do wyszukiwania', 'Back to search')}
          </Link>

          {loading ? (
            <div className="mt-6 space-y-6">
              <div className="h-44 animate-pulse rounded-[var(--radius-panel)] border border-line bg-surface" />
              <div className="grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3">
                {[1, 2, 3].map((k) => (
                  <div
                    key={k}
                    className="h-80 animate-pulse rounded-[var(--radius-card)] border border-line bg-surface"
                  />
                ))}
              </div>
            </div>
          ) : error || !profile ? (
            <Card padding="lg" className="mt-6 text-center">
              <h1 className="font-display text-xl font-bold text-ink">
                {tr('Nie znaleziono organizatora', 'Organizer not found')}
              </h1>
              <p className="mt-2 text-sm text-ink-secondary">
                {error ??
                  tr(
                    'Ten profil nie istnieje lub jest nieaktywny.',
                    'This profile does not exist or is inactive.',
                  )}
              </p>
              <div className="mt-5 flex justify-center">
                <LinkButton href="/szukaj" variant="primary" size="md">
                  {tr('Przeglądaj zajęcia', 'Browse activities')}
                </LinkButton>
              </div>
            </Card>
          ) : (
            <div className="mt-6 space-y-8">
              <Card padding="lg">
                <div className="flex flex-col gap-5 sm:flex-row sm:items-start">
                  {profile.avatar_url ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={profile.avatar_url}
                      alt={profile.display_name}
                      className="h-20 w-20 shrink-0 rounded-full object-cover shadow-xs"
                    />
                  ) : (
                    <div className="flex h-20 w-20 shrink-0 items-center justify-center rounded-full bg-brand-100 font-display text-2xl font-bold text-brand-700 shadow-xs">
                      {initialOf(profile.display_name)}
                    </div>
                  )}

                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <h1 className="font-display text-2xl font-bold tracking-[-0.02em] text-ink sm:text-3xl">
                        {profile.display_name}
                      </h1>
                      {profile.verified ? (
                        <Badge tone="success">
                          <IconShieldCheck className="h-3.5 w-3.5" />
                          {tr('Zweryfikowany organizator', 'Verified organizer')}
                        </Badge>
                      ) : null}
                    </div>

                    <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-sm text-ink-secondary">
                      {profile.city ? (
                        <span className="inline-flex items-center gap-1.5">
                          <IconMapPin className="h-4 w-4 text-ink-muted" />
                          {profile.city}
                        </span>
                      ) : null}
                      <span>{resultsCountLabel(profile.activities.length, locale)}</span>
                      {profile.reviews_count > 0 && profile.average_rating !== null ? (
                        <span className="inline-flex items-center gap-1 font-semibold text-ink">
                          <IconStar className="h-4 w-4 text-amber-500" />
                          {profile.average_rating.toFixed(1)}
                          <span className="font-normal text-ink-muted">
                            (
                            {locale === 'en'
                              ? profile.reviews_count === 1
                                ? '1 review'
                                : `${profile.reviews_count} reviews`
                              : `${profile.reviews_count} opinii`}
                            )
                          </span>
                        </span>
                      ) : null}
                      {website ? (
                        <a
                          href={website}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 font-medium text-brand-600 hover:underline"
                        >
                          {tr('Strona www', 'Website')}
                          <IconExternalLink className="h-3.5 w-3.5" />
                        </a>
                      ) : null}
                    </div>

                    {profile.bio ? (
                      <p className="mt-4 max-w-3xl whitespace-pre-line text-sm leading-relaxed text-ink-secondary">
                        {profile.bio}
                      </p>
                    ) : null}
                  </div>
                </div>
              </Card>

              <section>
                <h2 className="font-display text-xl font-bold text-ink">
                  {tr('Oferta zajęć', 'Activities')} ({profile.activities.length})
                </h2>
                {profile.activities.length === 0 ? (
                  <Card padding="lg" className="mt-4 text-center">
                    <p className="text-sm text-ink-secondary">
                      {tr(
                        'Ten organizator nie ma obecnie opublikowanych zajęć.',
                        'This organizer currently has no published activities.',
                      )}
                    </p>
                  </Card>
                ) : (
                  <div className="mt-4 grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3">
                    {profile.activities.map((activity) => (
                      <LiveActivityCard key={activity.id} activity={activity} />
                    ))}
                  </div>
                )}
              </section>
            </div>
          )}
        </Container>
      </main>
      <Footer />
    </div>
  );
}
