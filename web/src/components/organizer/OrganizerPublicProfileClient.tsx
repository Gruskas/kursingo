'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';

import { Footer } from '@/components/Footer';
import { LiveActivityCard } from '@/components/LiveActivityCard';
import { Navbar } from '@/components/Navbar';
import { OrganizerReviewsSection } from '@/components/organizer/OrganizerReviewsSection';
import { Badge } from '@/components/design-system/Badge';
import { LinkButton, composeButtonClasses } from '@/components/design-system/Button';
import { Card } from '@/components/design-system/Card';
import {
  IconArrowRight,
  IconCalendar,
  IconCheck,
  IconCopy,
  IconExternalLink,
  IconGlobe,
  IconMail,
  IconMapPin,
  IconMessage,
  IconPhone,
  IconShieldCheck,
  IconShoppingCart,
  IconStar,
  IconUsers,
} from '@/components/design-system/icons';
import { Container } from '@/components/design-system/Layout';
import { errorMessage, getJson, postJson } from '@/lib/api';
import { useCart } from '@/lib/cart';
import {
  accountTypeLabel,
  formatDatePl,
  formatDatetimeLocalPl,
  formatPriceMinor,
  formatTimeLocalPl,
  initialOf,
  isValidSlug,
  memberRoleLabel,
  safeWebsiteUrl,
} from '@/lib/format';
import { trCurrent } from '@/lib/i18n';
import type {
  ChatThreadSummary,
  PublicOrganizerProfile,
  StartDirectChatRequest,
} from '@/lib/types';
import { useAuth } from '@/providers/AuthProvider';
import { useLocale } from '@/providers/LocaleProvider';

export default function OrganizerPublicProfileClient({
  initialProfile = null,
}: {
  initialProfile?: PublicOrganizerProfile | null;
}) {
  const auth = useAuth();
  const router = useRouter();
  const cart = useCart();
  const { locale, tr } = useLocale();
  const params = useParams<{ slug: string }>();
  const slug = params?.slug ?? initialProfile?.slug ?? '';

  const [profile, setProfile] = useState<PublicOrganizerProfile | null>(() =>
    initialProfile && initialProfile.slug === slug ? initialProfile : null,
  );
  const [loading, setLoading] = useState(
    () => !(initialProfile && initialProfile.slug === slug),
  );
  const [error, setError] = useState<string | null>(null);

  const [dmBusy, setDmBusy] = useState(false);
  const [dmError, setDmError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [activeCategory, setActiveCategory] = useState<string>('all');

  useEffect(() => {
    if (!isValidSlug(slug)) {
      setError(trCurrent('Nie znaleziono takiego organizatora.', 'Organizer not found.'));
      setLoading(false);
      return;
    }

    if (initialProfile && initialProfile.slug === slug && locale === 'pl') {
      setProfile(initialProfile);
      setError(null);
      setLoading(false);
      setActiveCategory('all');
      return;
    }

    const controller = new AbortController();
    setLoading(true);
    setError(null);
    setActiveCategory('all');

    getJson<PublicOrganizerProfile>(`/api/v1/organizers/${slug}?locale=${locale}`, {
      signal: controller.signal,
    })
      .then((res) => {
        if (!controller.signal.aborted) setProfile(res);
      })
      .catch((err: unknown) => {
        if (err instanceof DOMException && err.name === 'AbortError') return;
        if (!controller.signal.aborted) {
          setError(
            errorMessage(
              err,
              trCurrent('Nie znaleziono takiego organizatora.', 'Organizer not found.'),
            ),
          );
        }
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });

    return () => {
      controller.abort();
    };
  }, [slug, initialProfile, locale]);

  const refreshProfile = () => {
    if (!isValidSlug(slug)) return;
    getJson<PublicOrganizerProfile>(`/api/v1/organizers/${slug}?locale=${locale}`)
      .then((res) => setProfile(res))
      .catch(() => {});
  };

  const categories = useMemo(() => {
    if (!profile) return [];
    const seen = new Map<string, string>();
    for (const act of profile.activities) {
      if (!seen.has(act.category_slug)) {
        seen.set(act.category_slug, act.category_name);
      }
    }
    return Array.from(seen.entries()).map(([catSlug, name]) => ({
      slug: catSlug,
      name,
    }));
  }, [profile]);

  const filteredActivities = useMemo(() => {
    if (!profile) return [];
    if (activeCategory === 'all') return profile.activities;
    return profile.activities.filter((act) => act.category_slug === activeCategory);
  }, [profile, activeCategory]);

  const website = profile ? safeWebsiteUrl(profile.website_url) : null;
  const instagram = profile ? safeWebsiteUrl(profile.instagram_url) : null;
  const facebook = profile ? safeWebsiteUrl(profile.facebook_url) : null;
  const rawContactEmail = profile?.contact_email?.trim() || null;
  const contactEmail =
    rawContactEmail &&
    !/[\s?&=<>,;"'\\/#%\u0000-\u001f\u007f]/.test(rawContactEmail) &&
    /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(rawContactEmail)
      ? rawContactEmail
      : null;
  const rawContactPhone = profile?.phone?.trim() || null;
  const contactPhoneHref = rawContactPhone
    ? rawContactPhone.replace(/[^+0-9()-]/g, '')
    : null;
  const contactPhone =
    rawContactPhone &&
    contactPhoneHref &&
    (contactPhoneHref.match(/\d/g)?.length ?? 0) >= 7
      ? rawContactPhone
      : null;
  const hasContactDetails = Boolean(
    website || instagram || facebook || contactEmail || contactPhone,
  );
  const isOwnProfile = Boolean(
    profile?.user_id && auth.user?.id && auth.user.id === profile.user_id,
  );
  const upcomingSessions = profile?.upcoming_sessions ?? [];
  const recentReviews = profile?.recent_reviews ?? [];

  const memberSinceRaw = profile?.member_since ?? null;
  const memberSinceLabel = useMemo(() => {
    if (!memberSinceRaw) return null;
    const date = new Date(memberSinceRaw);
    if (Number.isNaN(date.getTime())) return null;
    return new Intl.DateTimeFormat(locale === 'en' ? 'en-GB' : 'pl-PL', {
      month: 'long',
      year: 'numeric',
    }).format(date);
  }, [memberSinceRaw, locale]);

  const handleMessage = () => {
    if (!profile || profile.activities.length === 0) return;
    if (!auth.isLoggedIn) {
      router.push('/logowanie');
      return;
    }
    setDmError(null);
    setDmBusy(true);
    const payload: StartDirectChatRequest = { initial_message: null };
    postJson<StartDirectChatRequest, ChatThreadSummary>(
      `/api/v1/chat/activities/${profile.activities[0].slug}/direct`,
      payload,
    )
      .then((thread) => router.push(`/wiadomosci?watek=${thread.id}`))
      .catch((err: unknown) => setDmError(errorMessage(err)))
      .finally(() => setDmBusy(false));
  };

  const handleShare = async () => {
    if (typeof window === 'undefined') return;
    try {
      await navigator.clipboard.writeText(window.location.href);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2_000);
    } catch {
      // Ignore clipboard failures silently if browser denies access
    }
  };

  const monthFormatter = useMemo(
    () =>
      new Intl.DateTimeFormat(locale === 'en' ? 'en-GB' : 'pl-PL', {
        month: 'short',
      }),
    [locale],
  );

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
              <div className="h-72 animate-pulse rounded-[var(--radius-panel)] border border-line bg-surface" />
              <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
                <div className="h-44 animate-pulse rounded-[var(--radius-card)] border border-line bg-surface lg:col-span-2" />
                <div className="h-64 animate-pulse rounded-[var(--radius-card)] border border-line bg-surface" />
              </div>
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
              {/* Hero card */}
              <div className="overflow-hidden rounded-[var(--radius-panel)] border border-line bg-surface shadow-xs">
                <div className="relative h-28 bg-gradient-to-br from-brand-500 via-brand-400 to-brand-200 sm:h-36">
                  {profile.banner_image_url ? (
                    <>
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={profile.banner_image_url}
                        alt=""
                        className="h-full w-full object-cover"
                      />
                      <div
                        aria-hidden="true"
                        className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/35 via-black/10 to-transparent"
                      />
                    </>
                  ) : (
                    <div
                      aria-hidden="true"
                      className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_75%_55%_at_50%_0%,rgba(255,255,255,0.28),transparent_72%)]"
                    />
                  )}
                </div>

                <div className="px-5 pb-5 sm:px-8">
                  <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
                    <div className="flex flex-col gap-4 sm:flex-row sm:items-end">
                      {profile.avatar_url ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={profile.avatar_url}
                          alt={profile.display_name}
                          className="-mt-12 h-24 w-24 shrink-0 rounded-full object-cover ring-4 ring-surface shadow-sm relative"
                        />
                      ) : (
                        <div className="-mt-12 relative flex h-24 w-24 shrink-0 items-center justify-center rounded-full bg-brand-100 font-display text-3xl font-bold text-brand-700 ring-4 ring-surface shadow-sm">
                          {initialOf(profile.display_name)}
                        </div>
                      )}

                      <div className="min-w-0 pb-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <h1 className="font-display text-2xl font-bold tracking-[-0.02em] text-ink sm:text-3xl">
                            {profile.display_name}
                          </h1>
                          {profile.account_type === 'organization' ? (
                            <Badge tone="brand">
                              <IconUsers className="h-3.5 w-3.5" />
                              {accountTypeLabel(profile.account_type, locale)}
                            </Badge>
                          ) : null}
                          {profile.verified ? (
                            <Badge tone="success">
                              <IconShieldCheck className="h-3.5 w-3.5" />
                              {tr('Zweryfikowany organizator', 'Verified organizer')}
                            </Badge>
                          ) : null}
                          {(profile.sibling_discount_percent ?? 0) > 0 ? (
                            <Badge tone="brand">
                              {tr(
                                `Zniżka rodzinna -${profile.sibling_discount_percent}%`,
                                `Sibling discount -${profile.sibling_discount_percent}%`,
                              )}
                            </Badge>
                          ) : null}
                        </div>

                        {profile.tagline ? (
                          <p className="mt-1 text-sm font-medium text-ink-secondary sm:text-base">
                            {profile.tagline}
                          </p>
                        ) : null}

                        <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-sm text-ink-secondary">
                          {profile.city ? (
                            <span className="inline-flex items-center gap-1.5">
                              <IconMapPin className="h-4 w-4 text-ink-muted" />
                              {profile.city}
                            </span>
                          ) : null}
                          {memberSinceLabel ? (
                            <span className="inline-flex items-center gap-1.5">
                              <IconCalendar className="h-4 w-4 text-ink-muted" />
                              {tr(
                                `Na Kursingo od ${memberSinceLabel}`,
                                `On Kursingo since ${memberSinceLabel}`,
                              )}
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
                          {instagram ? (
                            <a
                              href={instagram}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 font-medium text-brand-600 hover:underline"
                            >
                              Instagram
                              <IconExternalLink className="h-3.5 w-3.5" />
                            </a>
                          ) : null}
                          {facebook ? (
                            <a
                              href={facebook}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 font-medium text-brand-600 hover:underline"
                            >
                              Facebook
                              <IconExternalLink className="h-3.5 w-3.5" />
                            </a>
                          ) : null}
                        </div>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 pb-1">
                      {isOwnProfile ? (
                        <LinkButton href="/organizer?tab=profile" variant="primary" size="sm">
                          {tr('Edytuj profil', 'Edit profile')}
                        </LinkButton>
                      ) : profile.activities.length > 0 ? (
                        <button
                          type="button"
                          disabled={dmBusy}
                          onClick={handleMessage}
                          className={composeButtonClasses('primary', 'sm', false)}
                        >
                          <IconMessage className="h-4 w-4" />
                          {tr('Napisz wiadomość', 'Send a message')}
                        </button>
                      ) : null}

                      <button
                        type="button"
                        onClick={() => void handleShare()}
                        className={composeButtonClasses('secondary', 'sm', false)}
                      >
                        {copied ? (
                          <>
                            <IconCheck className="h-4 w-4 text-success-600" />
                            {tr('Skopiowano!', 'Copied!')}
                          </>
                        ) : (
                          <>
                            <IconCopy className="h-4 w-4" />
                            {tr('Udostępnij', 'Share')}
                          </>
                        )}
                      </button>
                    </div>
                  </div>

                  {dmError ? (
                    <p role="alert" className="mt-3 text-xs font-medium text-danger-600">
                      {dmError}
                    </p>
                  ) : null}
                </div>

                {/* Stats strip */}
                <div className="grid grid-cols-2 divide-x divide-y divide-line border-t border-line sm:grid-cols-4 sm:divide-y-0">
                  <div className="px-5 py-4 sm:px-6">
                    <p className="text-xs font-medium text-ink-muted">
                      {tr('Zajęcia', 'Activities')}
                    </p>
                    <p className="mt-1 font-display text-xl font-bold tabular-nums text-ink">
                      {profile.activities.length}
                    </p>
                  </div>
                  <div className="px-5 py-4 sm:px-6">
                    <p className="text-xs font-medium text-ink-muted">
                      {tr('Uczestnicy', 'Participants')}
                    </p>
                    <p className="mt-1 font-display text-xl font-bold tabular-nums text-ink">
                      {profile.participants_count ?? 0}
                    </p>
                  </div>
                  <div className="px-5 py-4 sm:px-6">
                    <p className="text-xs font-medium text-ink-muted">
                      {tr('Ocena', 'Rating')}
                    </p>
                    {profile.reviews_count > 0 && profile.average_rating !== null ? (
                      <>
                        <p className="mt-1 inline-flex items-center gap-1 font-display text-xl font-bold tabular-nums text-ink">
                          <IconStar className="h-4 w-4 text-amber-500" />
                          {profile.average_rating.toFixed(1)}
                        </p>
                        <p className="text-xs text-ink-muted">
                          {locale === 'en'
                            ? profile.reviews_count === 1
                              ? '1 review'
                              : `${profile.reviews_count} reviews`
                            : `${profile.reviews_count} opinii`}
                        </p>
                      </>
                    ) : (
                      <p className="mt-1 font-display text-xl font-bold text-ink">—</p>
                    )}
                  </div>
                  <div className="px-5 py-4 sm:px-6">
                    <p className="text-xs font-medium text-ink-muted">
                      {tr('Najbliższy termin', 'Next session')}
                    </p>
                    <p className="mt-1 text-sm font-semibold text-ink">
                      {upcomingSessions[0]
                        ? formatDatetimeLocalPl(upcomingSessions[0].starts_at, locale)
                        : '—'}
                    </p>
                  </div>
                </div>
              </div>

              {/* About / Reviews + Upcoming sessions */}
              <div className="grid gap-6 lg:grid-cols-3">
                <div className="space-y-6 lg:col-span-2">
                  <Card padding="md">
                    <h2 className="font-display text-lg font-bold text-ink">
                      {tr('O organizatorze', 'About')}
                    </h2>
                    {profile.bio ? (
                      <p className="mt-3 whitespace-pre-line text-sm leading-relaxed text-ink-secondary">
                        {profile.bio}
                      </p>
                    ) : (
                      <p className="mt-3 text-sm text-ink-muted">
                        {tr(
                          'Ten organizator nie dodał jeszcze opisu swojej działalności.',
                          'This organizer has not added a description yet.',
                        )}
                      </p>
                    )}

                    {hasContactDetails ? (
                      <div className="mt-5 border-t border-line pt-4">
                        <p className="text-xs font-semibold uppercase tracking-[0.08em] text-ink-muted">
                          {tr('Kontakt i linki', 'Contact & links')}
                        </p>
                        <div className="mt-3 flex flex-wrap gap-2.5 text-sm">
                          {contactEmail ? (
                            <a
                              href={`mailto:${contactEmail}`}
                              className="inline-flex items-center gap-2 rounded-lg border border-line bg-canvas px-3 py-2 text-xs font-medium text-ink-secondary transition-colors hover:border-brand-300 hover:text-ink"
                            >
                              <IconMail className="h-4 w-4 text-brand-500" />
                              {contactEmail}
                            </a>
                          ) : null}
                          {contactPhone && contactPhoneHref ? (
                            <a
                              href={`tel:${contactPhoneHref}`}
                              className="inline-flex items-center gap-2 rounded-lg border border-line bg-canvas px-3 py-2 text-xs font-medium text-ink-secondary transition-colors hover:border-brand-300 hover:text-ink"
                            >
                              <IconPhone className="h-4 w-4 text-brand-500" />
                              {contactPhone}
                            </a>
                          ) : null}
                          {website ? (
                            <a
                              href={website}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-2 rounded-lg border border-line bg-canvas px-3 py-2 text-xs font-medium text-ink-secondary transition-colors hover:border-brand-300 hover:text-ink"
                            >
                              <IconGlobe className="h-4 w-4 text-brand-500" />
                              {website.replace(/^https?:\/\//, '')}
                            </a>
                          ) : null}
                          {instagram ? (
                            <a
                              href={instagram}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-2 rounded-lg border border-line bg-canvas px-3 py-2 text-xs font-medium text-ink-secondary transition-colors hover:border-brand-300 hover:text-ink"
                            >
                              <IconExternalLink className="h-4 w-4 text-brand-500" />
                              Instagram
                            </a>
                          ) : null}
                          {facebook ? (
                            <a
                              href={facebook}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-2 rounded-lg border border-line bg-canvas px-3 py-2 text-xs font-medium text-ink-secondary transition-colors hover:border-brand-300 hover:text-ink"
                            >
                              <IconExternalLink className="h-4 w-4 text-brand-500" />
                              Facebook
                            </a>
                          ) : null}
                        </div>
                      </div>
                    ) : null}
                  </Card>

                  {(profile.team_members?.length ?? 0) > 0 &&
                  (profile.account_type === 'organization' ||
                    (profile.team_members?.length ?? 0) > 1) ? (
                    <Card padding="md" className="space-y-4">
                      <div className="flex items-center justify-between gap-2">
                        <h2 className="font-display text-lg font-bold text-ink">
                          {tr('Zespół i prowadzący', 'Team & instructors')}
                        </h2>
                        <Badge tone="outline">
                          {profile.team_members?.length ?? 0}
                        </Badge>
                      </div>
                      <div className="grid gap-3 sm:grid-cols-2">
                        {(profile.team_members ?? []).map((member) => (
                          <div
                            key={member.id}
                            className="flex items-start gap-3 rounded-xl border border-line bg-canvas p-3.5"
                          >
                            {member.avatar_url ? (
                              // eslint-disable-next-line @next/next/no-img-element
                              <img
                                src={member.avatar_url}
                                alt={member.display_name}
                                className="h-11 w-11 shrink-0 rounded-full object-cover"
                              />
                            ) : (
                              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-brand-100 font-display text-sm font-bold text-brand-700">
                                {initialOf(member.display_name)}
                              </div>
                            )}
                            <div className="min-w-0 flex-1">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <p className="text-sm font-semibold text-ink">
                                  {member.display_name}
                                </p>
                                <Badge tone="neutral" className="text-[10px]">
                                  {memberRoleLabel(member.role, locale)}
                                </Badge>
                              </div>
                              {member.title ? (
                                <p className="mt-0.5 text-xs font-medium text-brand-600">
                                  {member.title}
                                </p>
                              ) : null}
                              {member.bio ? (
                                <p className="mt-1.5 text-xs leading-relaxed text-ink-secondary">
                                  {member.bio}
                                </p>
                              ) : null}
                            </div>
                          </div>
                        ))}
                      </div>
                    </Card>
                  ) : null}

                  {(profile.pass_offers?.length ?? 0) > 0 ? (
                    <Card padding="md" className="space-y-4">
                      <h2 className="font-display text-lg font-bold text-ink">
                        {tr('Karnety i pakiety', 'Activity passes & packs')}
                      </h2>
                      <div className="grid gap-3 sm:grid-cols-2">
                        {(profile.pass_offers ?? []).map((offer) => {
                          const creditsText =
                            offer.pass_kind === 'unlimited'
                              ? tr('Bez limitu (OPEN)', 'Unlimited (OPEN)')
                              : tr(`${offer.total_credits ?? 0} wejść`, `${offer.total_credits ?? 0} credits`);
                          const inCart = cart.hasPass(offer.id, null);
                          return (
                            <div
                              key={offer.id}
                              className="flex flex-col justify-between gap-3 rounded-xl border border-line bg-canvas p-4"
                            >
                              <div>
                                <div className="flex items-start justify-between gap-2">
                                  <p className="font-display text-sm font-semibold text-ink">
                                    {offer.name}
                                  </p>
                                  <span className="shrink-0 font-display text-sm font-bold tabular-nums text-brand-600">
                                    {formatPriceMinor(offer.price_minor, offer.currency, locale)}
                                  </span>
                                </div>
                                <p className="mt-1 text-xs text-ink-secondary">
                                  {creditsText} · {offer.validity_days} {tr('dni', 'days')}
                                  {offer.activity_title ? ` · ${offer.activity_title}` : ''}
                                </p>
                                {offer.description ? (
                                  <p className="mt-1.5 text-xs text-ink-muted">{offer.description}</p>
                                ) : null}
                              </div>
                              {inCart ? (
                                <LinkButton href="/koszyk" variant="primary" size="sm" fullWidth>
                                  <IconShoppingCart className="h-3.5 w-3.5" />
                                  {tr('W koszyku', 'In cart')}
                                </LinkButton>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() =>
                                    cart.addPass({
                                      passOfferId: offer.id,
                                      passTitle: offer.name,
                                      passSummary: `${creditsText} · ${offer.validity_days} ${tr('dni', 'days')}`,
                                      activityId: offer.activity_id,
                                      activitySlug: offer.activity_slug,
                                      organizerName: profile.display_name,
                                      organizerSlug: profile.slug,
                                      priceMinor: offer.price_minor,
                                      currency: offer.currency,
                                    })
                                  }
                                  className={composeButtonClasses('soft', 'sm', true)}
                                >
                                  <IconShoppingCart className="h-3.5 w-3.5" />
                                  {tr('Dodaj karnet do koszyka', 'Add pass to cart')}
                                </button>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    </Card>
                  ) : null}

                  <OrganizerReviewsSection
                    slug={profile.slug}
                    onReviewsChanged={refreshProfile}
                  />

                  {recentReviews.length > 0 ? (
                    <section className="space-y-4">
                      <h2 className="font-display text-lg font-bold text-ink">
                        {tr('Opinie z prowadzonych zajęć', 'Reviews from activities')}
                      </h2>
                      <div className="grid gap-4 sm:grid-cols-2">
                        {recentReviews.map((review) => (
                          <Card key={review.id} padding="md" className="flex flex-col gap-3">
                            <div className="flex items-center gap-3">
                              {review.author_avatar_url ? (
                                // eslint-disable-next-line @next/next/no-img-element
                                <img
                                  src={review.author_avatar_url}
                                  alt={review.author_name}
                                  className="h-9 w-9 shrink-0 rounded-full object-cover"
                                />
                              ) : (
                                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-brand-100 font-display text-xs font-bold text-brand-700">
                                  {initialOf(review.author_name)}
                                </div>
                              )}
                              <div className="min-w-0 flex-1">
                                <p className="truncate text-sm font-semibold text-ink">
                                  {review.author_name}
                                </p>
                                <div className="flex items-center gap-0.5" aria-label={`${review.rating}/5`}>
                                  {[0, 1, 2, 3, 4].map((idx) => (
                                    <IconStar
                                      key={idx}
                                      className={`h-3.5 w-3.5 ${
                                        idx < review.rating
                                          ? 'text-amber-500'
                                          : 'text-line-strong'
                                      }`}
                                    />
                                  ))}
                                </div>
                              </div>
                            </div>

                            {review.comment ? (
                              <p className="text-sm leading-relaxed text-ink-secondary">
                                {review.comment}
                              </p>
                            ) : null}

                            <div className="mt-auto flex items-center justify-between gap-2 border-t border-line pt-2.5 text-xs">
                              <Link
                                href={`/zajecia/${review.activity_slug}`}
                                className="truncate font-medium text-brand-600 hover:underline"
                              >
                                {review.activity_title}
                              </Link>
                              <span className="shrink-0 text-ink-muted">
                                {formatDatePl(review.created_at, locale)}
                              </span>
                            </div>
                          </Card>
                        ))}
                      </div>
                    </section>
                  ) : null}
                </div>

                <div>
                  <Card padding="md" className="lg:sticky lg:top-22">
                    <h2 className="font-display text-lg font-bold text-ink">
                      {tr('Najbliższe terminy', 'Upcoming sessions')}
                    </h2>

                    {upcomingSessions.length === 0 ? (
                      <p className="mt-3 text-sm text-ink-muted">
                        {tr('Brak zaplanowanych terminów', 'No scheduled sessions')}
                      </p>
                    ) : (
                      <ul className="mt-4 divide-y divide-line">
                        {upcomingSessions.map((session, idx) => {
                          const startDate = new Date(session.starts_at);
                          const day = Number.isNaN(startDate.getTime())
                            ? '—'
                            : startDate.getDate();
                          const month = Number.isNaN(startDate.getTime())
                            ? ''
                            : monthFormatter.format(startDate);
                          return (
                            <li
                              key={`${session.activity_slug}-${session.starts_at}-${idx}`}
                              className="py-3 first:pt-0 last:pb-0"
                            >
                              <Link
                                href={`/zajecia/${session.activity_slug}`}
                                className="group flex items-start gap-3 rounded-xl -mx-2 px-2 py-1.5 transition-colors hover:bg-surface-subtle/60 focus-ring"
                              >
                                <div className="flex w-12 shrink-0 flex-col items-center rounded-lg border border-line bg-canvas px-1 py-1.5 text-center">
                                  <span className="font-display text-lg font-bold leading-none tabular-nums text-ink">
                                    {day}
                                  </span>
                                  <span className="mt-0.5 text-[10px] font-semibold uppercase text-ink-muted">
                                    {month}
                                  </span>
                                </div>
                                <div className="min-w-0 flex-1">
                                  <p className="truncate text-sm font-semibold text-ink group-hover:text-brand-600">
                                    {session.activity_title}
                                  </p>
                                  <p className="truncate text-xs text-ink-secondary">
                                    {session.group_name} ·{' '}
                                    <span className="tabular-nums">
                                      {formatTimeLocalPl(session.starts_at)}–
                                      {formatTimeLocalPl(session.ends_at)}
                                    </span>
                                  </p>
                                  <div className="mt-1.5">
                                    {session.spots_left > 0 ? (
                                      <Badge tone="success">
                                        {tr(
                                          `Wolne miejsca: ${session.spots_left}`,
                                          `Spots left: ${session.spots_left}`,
                                        )}
                                      </Badge>
                                    ) : (
                                      <span className="inline-flex items-center rounded-full border border-danger-600/20 bg-danger-50 px-2.5 py-1 text-xs font-medium leading-none text-danger-600 whitespace-nowrap">
                                        {tr('Brak miejsc', 'No spots left')}
                                      </span>
                                    )}
                                  </div>
                                </div>
                              </Link>
                            </li>
                          );
                        })}
                      </ul>
                    )}
                  </Card>
                </div>
              </div>

              {/* Activities catalog */}
              <section className="space-y-4">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                  <h2 className="font-display text-xl font-bold text-ink">
                    {tr('Oferta zajęć', 'Activities')} ({profile.activities.length})
                  </h2>

                  {categories.length > 1 ? (
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setActiveCategory('all')}
                        className={`rounded-full px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer focus-ring ${
                          activeCategory === 'all'
                            ? 'bg-brand-500 text-white'
                            : 'border border-line bg-surface text-ink-secondary hover:border-brand-300 hover:text-ink'
                        }`}
                      >
                        {tr('Wszystkie', 'All')}
                      </button>
                      {categories.map((cat) => (
                        <button
                          key={cat.slug}
                          type="button"
                          onClick={() => setActiveCategory(cat.slug)}
                          className={`rounded-full px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer focus-ring ${
                            activeCategory === cat.slug
                              ? 'bg-brand-500 text-white'
                              : 'border border-line bg-surface text-ink-secondary hover:border-brand-300 hover:text-ink'
                          }`}
                        >
                          {cat.name}
                        </button>
                      ))}
                    </div>
                  ) : null}
                </div>

                {profile.activities.length === 0 ? (
                  <Card padding="lg" className="text-center">
                    <p className="text-sm text-ink-secondary">
                      {tr(
                        'Ten organizator nie ma obecnie opublikowanych zajęć.',
                        'This organizer currently has no published activities.',
                      )}
                    </p>
                  </Card>
                ) : (
                  <div className="grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3">
                    {filteredActivities.map((activity) => (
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
