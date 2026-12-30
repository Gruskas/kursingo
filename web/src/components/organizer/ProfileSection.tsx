'use client';

import { useMemo, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import Link from 'next/link';

import { Badge } from '@/components/design-system/Badge';
import { composeButtonClasses } from '@/components/design-system/Button';
import { Card } from '@/components/design-system/Card';
import {
  IconCalendar,
  IconCheck,
  IconChevronDown,
  IconCopy,
  IconExternalLink,
  IconGlobe,
  IconMail,
  IconMapPin,
  IconPhone,
  IconShieldCheck,
  IconTrash,
  IconUpload,
} from '@/components/design-system/icons';
import {
  INPUT_CLASS,
  LABEL_CLASS,
  SELECT_CLASS,
  TEXTAREA_CLASS,
  getCancellationPolicyOptions,
  trimmedOption,
} from '@/components/organizer/shared';
import { deleteJson, errorMessage, putJson, uploadRawImage } from '@/lib/api';
import { accountTypeLabel, initialOf, safeWebsiteUrl } from '@/lib/format';
import type {
  AuthUserResponse,
  CancellationPolicyDto,
  OrganizerAccountType,
  OrganizerProfileDto,
  OrganizerProfileUpdate,
  UploadedImageResponse,
} from '@/lib/types';
import { normalizeAndValidateDisplayName } from '@/lib/validation';
import { useLocale } from '@/providers/LocaleProvider';

export function OrganizerProfileView({
  profile,
  email,
  avatarUrl,
  publishedCount,
  activitiesCount,
  onAvatarChanged,
  onNotify,
  onSaved,
}: {
  profile: OrganizerProfileDto;
  email: string;
  avatarUrl: string | null;
  publishedCount: number;
  activitiesCount: number;
  onAvatarChanged: (user: AuthUserResponse) => void;
  onNotify: (notice: { isError: boolean; message: string }) => void;
  onSaved: (profile: OrganizerProfileDto) => void;
}) {
  const { locale, tr } = useLocale();
  const [displayName, setDisplayName] = useState(profile.display_name);
  const [tagline, setTagline] = useState(profile.tagline ?? '');
  const [slug, setSlug] = useState(profile.slug);
  const [bio, setBio] = useState(profile.bio ?? '');
  const [city, setCity] = useState(profile.city ?? '');
  const [website, setWebsite] = useState(profile.website_url ?? '');
  const [contactEmail, setContactEmail] = useState(profile.contact_email ?? '');
  const [phone, setPhone] = useState(profile.phone ?? '');
  const [instagramUrl, setInstagramUrl] = useState(profile.instagram_url ?? '');
  const [facebookUrl, setFacebookUrl] = useState(profile.facebook_url ?? '');
  const [bannerImageUrl, setBannerImageUrl] = useState<string | null>(
    profile.banner_image_url ?? null,
  );
  const [accountType, setAccountType] = useState<OrganizerAccountType>(
    profile.account_type ?? 'individual',
  );
  const [defaultCancellationPolicy, setDefaultCancellationPolicy] =
    useState<CancellationPolicyDto>(profile.default_cancellation_policy ?? 'standard_24h');
  const [defaultFreeCancellationHours, setDefaultFreeCancellationHours] = useState(
    String(profile.default_free_cancellation_hours ?? 24),
  );
  const [siblingDiscountPercent, setSiblingDiscountPercent] = useState(
    String(profile.sibling_discount_percent ?? 0),
  );
  const [legalName, setLegalName] = useState(profile.legal_name ?? '');
  const [taxId, setTaxId] = useState(profile.tax_id ?? '');
  const [invoiceStreet, setInvoiceStreet] = useState(profile.invoice_street ?? '');
  const [invoicePostalCode, setInvoicePostalCode] = useState(
    profile.invoice_postal_code ?? '',
  );
  const [invoiceCity, setInvoiceCity] = useState(profile.invoice_city ?? '');

  const isOwner = (profile.member_role ?? 'owner') === 'owner';
  const cancellationPolicyOptions = getCancellationPolicyOptions(locale);

  const [saving, setSaving] = useState(false);
  const [bannerBusy, setBannerBusy] = useState(false);
  const [avatarBusy, setAvatarBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const bannerInputRef = useRef<HTMLInputElement | null>(null);
  const avatarInputRef = useRef<HTMLInputElement | null>(null);

  const previewName = displayName.trim() || profile.display_name;
  const previewSlug = slug.trim().toLowerCase() || profile.slug;
  const previewWebsite = safeWebsiteUrl(website.trim() || null);
  const previewInstagram = safeWebsiteUrl(instagramUrl.trim() || null);
  const previewFacebook = safeWebsiteUrl(facebookUrl.trim() || null);
  const previewEmail = contactEmail.trim() || null;
  const previewPhone = phone.trim() || null;

  const memberSinceRaw = profile.member_since ?? null;
  const memberSinceLabel = useMemo(() => {
    if (!memberSinceRaw) return null;
    const date = new Date(memberSinceRaw);
    if (Number.isNaN(date.getTime())) return null;
    return new Intl.DateTimeFormat(locale === 'en' ? 'en-GB' : 'pl-PL', {
      month: 'long',
      year: 'numeric',
    }).format(date);
  }, [memberSinceRaw, locale]);

  const isDirty =
    displayName !== profile.display_name ||
    accountType !== (profile.account_type ?? 'individual') ||
    tagline !== (profile.tagline ?? '') ||
    slug !== profile.slug ||
    bio !== (profile.bio ?? '') ||
    city !== (profile.city ?? '') ||
    website !== (profile.website_url ?? '') ||
    contactEmail !== (profile.contact_email ?? '') ||
    phone !== (profile.phone ?? '') ||
    instagramUrl !== (profile.instagram_url ?? '') ||
    facebookUrl !== (profile.facebook_url ?? '') ||
    (bannerImageUrl ?? '') !== (profile.banner_image_url ?? '') ||
    defaultCancellationPolicy !== (profile.default_cancellation_policy ?? 'standard_24h') ||
    defaultFreeCancellationHours !== String(profile.default_free_cancellation_hours ?? 24) ||
    siblingDiscountPercent !== String(profile.sibling_discount_percent ?? 0) ||
    legalName !== (profile.legal_name ?? '') ||
    taxId !== (profile.tax_id ?? '') ||
    invoiceStreet !== (profile.invoice_street ?? '') ||
    invoicePostalCode !== (profile.invoice_postal_code ?? '') ||
    invoiceCity !== (profile.invoice_city ?? '');

  const resetForm = () => {
    setDisplayName(profile.display_name);
    setAccountType(profile.account_type ?? 'individual');
    setTagline(profile.tagline ?? '');
    setSlug(profile.slug);
    setBio(profile.bio ?? '');
    setCity(profile.city ?? '');
    setWebsite(profile.website_url ?? '');
    setContactEmail(profile.contact_email ?? '');
    setPhone(profile.phone ?? '');
    setInstagramUrl(profile.instagram_url ?? '');
    setFacebookUrl(profile.facebook_url ?? '');
    setBannerImageUrl(profile.banner_image_url ?? null);
    setDefaultCancellationPolicy(profile.default_cancellation_policy ?? 'standard_24h');
    setDefaultFreeCancellationHours(String(profile.default_free_cancellation_hours ?? 24));
    setSiblingDiscountPercent(String(profile.sibling_discount_percent ?? 0));
    setLegalName(profile.legal_name ?? '');
    setTaxId(profile.tax_id ?? '');
    setInvoiceStreet(profile.invoice_street ?? '');
    setInvoicePostalCode(profile.invoice_postal_code ?? '');
    setInvoiceCity(profile.invoice_city ?? '');
    setErrorMsg(null);
  };

  const copyProfileLink = async () => {
    if (typeof window === 'undefined') return;
    const url = `${window.location.origin}/organizator/${profile.slug}`;
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2_000);
    } catch {
      onNotify({
        isError: true,
        message: tr('Nie udało się skopiować linku.', 'Could not copy the link.'),
      });
    }
  };

  const handleBannerUpload = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file || bannerBusy) return;
    setBannerBusy(true);
    setErrorMsg(null);
    try {
      const uploaded = await uploadRawImage<UploadedImageResponse>(
        '/api/v1/organizer/uploads',
        file,
        tr(
          'Nie udało się przesłać banera. Spróbuj ponownie.',
          'Failed to upload banner. Please try again.',
        ),
      );
      setBannerImageUrl(uploaded.url);
    } catch (error) {
      setErrorMsg(errorMessage(error));
    } finally {
      setBannerBusy(false);
    }
  };

  const handleAvatarUpload = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file || avatarBusy) return;
    setAvatarBusy(true);
    setErrorMsg(null);
    try {
      const updated = await uploadRawImage<AuthUserResponse>(
        '/api/v1/account/avatar',
        file,
        tr(
          'Nie udało się przesłać zdjęcia profilowego.',
          'Failed to upload profile photo.',
        ),
      );
      onAvatarChanged(updated);
      onNotify({
        isError: false,
        message: tr('Zdjęcie profilowe zostało zaktualizowane.', 'Profile photo updated.'),
      });
    } catch (error) {
      setErrorMsg(errorMessage(error));
    } finally {
      setAvatarBusy(false);
    }
  };

  const handleAvatarRemove = async () => {
    if (avatarBusy) return;
    setAvatarBusy(true);
    setErrorMsg(null);
    try {
      const updated = await deleteJson<AuthUserResponse>('/api/v1/account/avatar');
      onAvatarChanged(updated);
      onNotify({
        isError: false,
        message: tr('Zdjęcie profilowe zostało usunięte.', 'Profile photo removed.'),
      });
    } catch (error) {
      setErrorMsg(errorMessage(error));
    } finally {
      setAvatarBusy(false);
    }
  };

  const onSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (saving) return;

    const nameResult = normalizeAndValidateDisplayName(displayName);
    if (!nameResult.ok) {
      setErrorMsg(nameResult.error);
      return;
    }

    const parsedSibling = siblingDiscountPercent.trim() ? Number(siblingDiscountPercent) : 0;
    if (!Number.isInteger(parsedSibling) || parsedSibling < 0 || parsedSibling > 50) {
      setErrorMsg(
        tr(
          'Zniżka dla rodzeństwa musi wynosić od 0 do 50%.',
          'Sibling discount must be between 0 and 50%.',
        ),
      );
      return;
    }

    const parsedHours =
      defaultCancellationPolicy === 'custom_hours'
        ? Number(defaultFreeCancellationHours)
        : undefined;
    if (
      defaultCancellationPolicy === 'custom_hours' &&
      (!Number.isInteger(parsedHours) || (parsedHours ?? 0) < 0 || (parsedHours ?? 0) > 720)
    ) {
      setErrorMsg(
        tr(
          'Własne okno anulowania musi wynosić od 0 do 720 godzin.',
          'Custom cancellation window must be between 0 and 720 hours.',
        ),
      );
      return;
    }

    const payload: OrganizerProfileUpdate = {
      display_name: nameResult.value,
      account_type: isOwner ? accountType : undefined,
      slug: trimmedOption(slug.toLowerCase()),
      tagline: trimmedOption(tagline),
      bio: trimmedOption(bio),
      website_url: trimmedOption(website),
      city: trimmedOption(city),
      banner_image_url: trimmedOption(bannerImageUrl ?? ''),
      phone: trimmedOption(phone),
      contact_email: trimmedOption(contactEmail),
      instagram_url: trimmedOption(instagramUrl),
      facebook_url: trimmedOption(facebookUrl),
      legal_name: trimmedOption(legalName),
      tax_id: trimmedOption(taxId),
      invoice_street: trimmedOption(invoiceStreet),
      invoice_postal_code: trimmedOption(invoicePostalCode),
      invoice_city: trimmedOption(invoiceCity),
      default_cancellation_policy: defaultCancellationPolicy,
      default_free_cancellation_hours: parsedHours,
      sibling_discount_percent: parsedSibling,
    };

    setErrorMsg(null);
    setSaving(true);
    try {
      const updated = await putJson<OrganizerProfileUpdate, OrganizerProfileDto>(
        '/api/v1/organizer/profile',
        payload,
      );
      setDisplayName(updated.display_name);
      setAccountType(updated.account_type ?? 'individual');
      setSlug(updated.slug);
      setTagline(updated.tagline ?? '');
      setBio(updated.bio ?? '');
      setCity(updated.city ?? '');
      setWebsite(updated.website_url ?? '');
      setBannerImageUrl(updated.banner_image_url ?? null);
      setPhone(updated.phone ?? '');
      setContactEmail(updated.contact_email ?? '');
      setInstagramUrl(updated.instagram_url ?? '');
      setFacebookUrl(updated.facebook_url ?? '');
      setLegalName(updated.legal_name ?? '');
      setTaxId(updated.tax_id ?? '');
      setInvoiceStreet(updated.invoice_street ?? '');
      setInvoicePostalCode(updated.invoice_postal_code ?? '');
      setInvoiceCity(updated.invoice_city ?? '');
      setDefaultCancellationPolicy(updated.default_cancellation_policy ?? 'standard_24h');
      setDefaultFreeCancellationHours(String(updated.default_free_cancellation_hours ?? 24));
      setSiblingDiscountPercent(String(updated.sibling_discount_percent ?? 0));
      onSaved(updated);
    } catch (error) {
      setErrorMsg(errorMessage(error));
    } finally {
      setSaving(false);
    }
  };

  const completenessItems = [
    {
      done: Boolean(avatarUrl),
      label: tr('Zdjęcie profilowe', 'Profile photo'),
    },
    {
      done: Boolean(bannerImageUrl),
      label: tr('Baner w tle', 'Cover banner'),
    },
    {
      done: Boolean(bio.trim()),
      label: tr('Opis działalności', 'Bio / description'),
    },
    {
      done: Boolean(city.trim()),
      label: tr('Główne miasto', 'Main city'),
    },
    {
      done: Boolean(
        website.trim() ||
          contactEmail.trim() ||
          phone.trim() ||
          instagramUrl.trim() ||
          facebookUrl.trim(),
      ),
      label: tr('Strona www lub kontakt', 'Website or contact info'),
    },
  ];
  const completedCount = completenessItems.filter((item) => item.done).length;
  const completenessPct = Math.round((completedCount / completenessItems.length) * 100);
  const nextMissing = completenessItems.find((item) => !item.done);

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-[-0.025em] text-ink">
            {tr('Profil organizatora', 'Organizer profile')}
          </h1>
          <p className="mt-1 text-sm text-ink-secondary">
            {tr(
              'Ustawienia widoczne na Twoim publicznym profilu i przy ofertach zajęć.',
              'Settings shown on your public organizer profile and activity listings.',
            )}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Link
            href={`/organizator/${profile.slug}`}
            target="_blank"
            rel="noopener noreferrer"
            className={composeButtonClasses('secondary', 'sm', false)}
          >
            <IconExternalLink className="h-4 w-4" />
            {tr('Otwórz profil publiczny', 'Open public profile')}
          </Link>
          <button
            type="button"
            onClick={() => void copyProfileLink()}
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
                {tr('Kopiuj link', 'Copy link')}
              </>
            )}
          </button>
        </div>
      </div>

      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1.35fr)_minmax(290px,0.9fr)]">
        <Card padding="lg">
          <form onSubmit={onSubmit} noValidate className="space-y-6">
            {/* Section 1: Visual identity */}
            <section className="space-y-4">
              <p className="text-xs font-semibold uppercase tracking-[0.08em] text-ink-muted">
                {tr('Wygląd i zdjęcia', 'Visual identity')}
              </p>

              {/* Banner */}
              <div className="relative h-28 overflow-hidden rounded-xl border border-line bg-gradient-to-br from-brand-500 via-brand-400 to-brand-200 sm:h-32">
                {bannerImageUrl ? (
                  <>
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={bannerImageUrl}
                      alt=""
                      className="h-full w-full object-cover"
                    />
                    <div
                      aria-hidden="true"
                      className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/45 via-black/15 to-transparent"
                    />
                  </>
                ) : (
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_75%_55%_at_50%_0%,rgba(255,255,255,0.28),transparent_72%)]"
                  />
                )}

                <input
                  ref={bannerInputRef}
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  onChange={(e) => void handleBannerUpload(e)}
                  className="sr-only"
                />

                <div className="absolute right-3 bottom-3 flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={bannerBusy}
                    onClick={() => bannerInputRef.current?.click()}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-white/25 bg-black/55 px-2.5 py-1.5 text-xs font-medium text-white backdrop-blur-sm transition-colors hover:bg-black/70 disabled:opacity-60 cursor-pointer focus-ring"
                  >
                    <IconUpload className="h-3.5 w-3.5" />
                    {bannerBusy
                      ? tr('Przesyłanie...', 'Uploading...')
                      : tr('Zmień baner', 'Change banner')}
                  </button>
                  {bannerImageUrl ? (
                    <button
                      type="button"
                      disabled={bannerBusy}
                      onClick={() => setBannerImageUrl(null)}
                      aria-label={tr('Usuń baner', 'Remove banner')}
                      className="inline-flex items-center gap-1 rounded-lg border border-white/25 bg-black/55 px-2.5 py-1.5 text-xs font-medium text-white backdrop-blur-sm transition-colors hover:bg-danger-600/85 disabled:opacity-60 cursor-pointer focus-ring"
                    >
                      <IconTrash className="h-3.5 w-3.5" />
                      {tr('Usuń', 'Remove')}
                    </button>
                  ) : null}
                </div>
              </div>
              {(bannerImageUrl ?? '') !== (profile.banner_image_url ?? '') ? (
                <p className="text-[11px] text-ink-muted">
                  {tr(
                    'Zapisz profil, aby zatwierdzić zmianę banera.',
                    'Save the profile to persist your banner change.',
                  )}
                </p>
              ) : null}

              {/* Avatar */}
              <div className="flex flex-col gap-3 rounded-xl border border-line bg-canvas/60 p-3.5 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex items-center gap-3.5">
                  {avatarUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={avatarUrl}
                      alt={previewName}
                      className="h-14 w-14 shrink-0 rounded-full object-cover ring-2 ring-surface"
                    />
                  ) : (
                    <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-full bg-brand-100 font-display text-lg font-bold text-brand-700 ring-2 ring-surface">
                      {initialOf(previewName)}
                    </div>
                  )}
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-ink">
                      {tr('Zdjęcie profilowe', 'Profile photo')}
                    </p>
                    <p className="text-xs text-ink-secondary">
                      {tr(
                        'Widoczne na profilu publicznym i przy ofertach.',
                        'Shown on your public profile and activity listings.',
                      )}
                    </p>
                  </div>
                </div>

                <input
                  ref={avatarInputRef}
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  onChange={(e) => void handleAvatarUpload(e)}
                  className="sr-only"
                />

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={avatarBusy}
                    onClick={() => avatarInputRef.current?.click()}
                    className={composeButtonClasses('secondary', 'sm', false)}
                  >
                    <IconUpload className="h-3.5 w-3.5" />
                    {avatarBusy
                      ? tr('Przesyłanie...', 'Uploading...')
                      : tr('Zmień zdjęcie', 'Change photo')}
                  </button>
                  {avatarUrl ? (
                    <button
                      type="button"
                      disabled={avatarBusy}
                      onClick={() => void handleAvatarRemove()}
                      className={composeButtonClasses('ghost', 'sm', false, 'text-danger-600 hover:bg-danger-50 hover:text-danger-600')}
                    >
                      <IconTrash className="h-3.5 w-3.5" />
                      {tr('Usuń', 'Remove')}
                    </button>
                  ) : null}
                </div>
              </div>
            </section>

            {/* Section 2: Basic details */}
            <section className="space-y-4 border-t border-line pt-6">
              <p className="text-xs font-semibold uppercase tracking-[0.08em] text-ink-muted">
                {tr('Podstawowe informacje', 'Basic details')}
              </p>

              <div className="grid gap-4 sm:grid-cols-2">
                <div className="flex flex-col gap-1.5 sm:col-span-2">
                  <span className={LABEL_CLASS}>
                    {tr('Typ konta organizatora', 'Organizer account type')}
                  </span>
                  <div className="grid grid-cols-2 gap-2">
                    {(
                      [
                        [
                          'individual',
                          tr('Organizator indywidualny', 'Independent organizer'),
                          tr('Jednoosobowy instruktor lub korepetytor', 'Solo instructor or tutor'),
                        ],
                        [
                          'organization',
                          tr('Organizacja / Szkoła', 'Organization / School'),
                          tr('Zespół prowadzących, menedżerowie i grafik', 'Multiple instructors, managers & team'),
                        ],
                      ] as const
                    ).map(([val, title, sub]) => (
                      <button
                        key={val}
                        type="button"
                        disabled={!isOwner}
                        onClick={() => setAccountType(val)}
                        className={`rounded-xl border px-3.5 py-2.5 text-left transition-all cursor-pointer disabled:opacity-60 ${
                          accountType === val
                            ? 'border-brand-500 bg-brand-50 text-brand-700'
                            : 'border-line bg-surface text-ink-secondary hover:border-brand-300'
                        }`}
                      >
                        <p className="text-xs font-bold">{title}</p>
                        <p className="mt-0.5 text-[11px] opacity-80">{sub}</p>
                      </button>
                    ))}
                  </div>
                </div>

                <div className="flex flex-col gap-1.5 sm:col-span-2">
                  <label htmlFor="organizer-profile-name" className={LABEL_CLASS}>
                    {tr('Nazwa organizatora lub szkoły *', 'Organizer or school name *')}
                  </label>
                  <input
                    id="organizer-profile-name"
                    type="text"
                    required
                    value={displayName}
                    onChange={(event) => setDisplayName(event.target.value)}
                    placeholder={tr(
                      'np. Pracownia Ceramiki Glina & Ogień',
                      'e.g. Clay & Fire Ceramics Studio',
                    )}
                    className={INPUT_CLASS}
                  />
                </div>

                <div className="flex flex-col gap-1.5 sm:col-span-2">
                  <div className="flex items-center justify-between gap-2">
                    <label htmlFor="organizer-profile-tagline" className={LABEL_CLASS}>
                      {tr('Krótki nagłówek', 'Tagline / headline')}
                    </label>
                    <span className="text-[11px] tabular-nums text-ink-muted">
                      {tagline.length}/140
                    </span>
                  </div>
                  <input
                    id="organizer-profile-tagline"
                    type="text"
                    maxLength={140}
                    value={tagline}
                    onChange={(event) => setTagline(event.target.value)}
                    placeholder={tr(
                      'np. Szkoła pływania i zajęć ruchowych dla dzieci i dorosłych',
                      'e.g. Swimming & movement school for kids and adults',
                    )}
                    className={INPUT_CLASS}
                  />
                </div>

                <div className="flex flex-col gap-1.5 sm:col-span-2">
                  <label htmlFor="organizer-profile-bio" className={LABEL_CLASS}>
                    {tr('Opis działalności', 'About / bio')}
                  </label>
                  <textarea
                    id="organizer-profile-bio"
                    rows={5}
                    value={bio}
                    onChange={(event) => setBio(event.target.value)}
                    placeholder={tr(
                      'Opisz swoją pracownię, doświadczenie instruktorów i atmosferę na zajęciach.',
                      'Describe your studio, instructor experience, and class atmosphere.',
                    )}
                    className={TEXTAREA_CLASS}
                  />
                </div>

                <div className="flex flex-col gap-1.5">
                  <label htmlFor="organizer-profile-city" className={LABEL_CLASS}>
                    {tr('Główne miasto', 'Main city')}
                  </label>
                  <input
                    id="organizer-profile-city"
                    type="text"
                    value={city}
                    onChange={(event) => setCity(event.target.value)}
                    placeholder={tr('np. Kraków', 'e.g. Kraków')}
                    className={INPUT_CLASS}
                  />
                </div>

                <div className="flex flex-col gap-1.5">
                  <label htmlFor="organizer-profile-slug" className={LABEL_CLASS}>
                    {tr('Adres profilu (slug)', 'Profile URL slug')}
                  </label>
                  <div className="flex overflow-hidden rounded-[var(--radius-control)] border border-line bg-surface focus-within:border-brand-500 focus-within:ring-2 focus-within:ring-brand-500/20">
                    <span className="inline-flex items-center border-r border-line bg-surface-subtle px-2.5 text-xs text-ink-muted whitespace-nowrap">
                      /organizator/
                    </span>
                    <input
                      id="organizer-profile-slug"
                      type="text"
                      value={slug}
                      onChange={(event) =>
                        setSlug(event.target.value.toLowerCase().replace(/\s+/g, '-'))
                      }
                      placeholder="moja-szkola"
                      className="min-w-0 flex-1 bg-transparent px-3 py-2.5 text-sm text-ink outline-none placeholder:text-ink-muted"
                    />
                  </div>
                  <p className="text-[11px] text-ink-muted">
                    {tr('Tylko małe litery, cyfry i myślniki.', 'Lowercase letters, digits, and hyphens only.')}
                  </p>
                </div>
              </div>
            </section>

            {/* Section 3: Contact & social links */}
            <section className="space-y-4 border-t border-line pt-6">
              <p className="text-xs font-semibold uppercase tracking-[0.08em] text-ink-muted">
                {tr('Kontakt i media społecznościowe', 'Contact & social links')}
              </p>

              <div className="grid gap-4 sm:grid-cols-2">
                <div className="flex flex-col gap-1.5 sm:col-span-2">
                  <label htmlFor="organizer-profile-website" className={LABEL_CLASS}>
                    {tr('Strona internetowa', 'Website')}
                  </label>
                  <input
                    id="organizer-profile-website"
                    type="url"
                    value={website}
                    onChange={(event) => setWebsite(event.target.value)}
                    placeholder={tr('https://twojastrona.pl', 'https://yourwebsite.com')}
                    className={INPUT_CLASS}
                  />
                </div>

                <div className="flex flex-col gap-1.5">
                  <label htmlFor="organizer-profile-email" className={LABEL_CLASS}>
                    {tr('E-mail kontaktowy', 'Contact email')}
                  </label>
                  <input
                    id="organizer-profile-email"
                    type="email"
                    value={contactEmail}
                    onChange={(event) => setContactEmail(event.target.value)}
                    placeholder={tr('kontakt@twojaszkola.pl', 'hello@yourschool.com')}
                    className={INPUT_CLASS}
                  />
                </div>

                <div className="flex flex-col gap-1.5">
                  <label htmlFor="organizer-profile-phone" className={LABEL_CLASS}>
                    {tr('Telefon', 'Phone number')}
                  </label>
                  <input
                    id="organizer-profile-phone"
                    type="tel"
                    maxLength={32}
                    value={phone}
                    onChange={(event) => setPhone(event.target.value)}
                    placeholder="+48 600 000 000"
                    className={INPUT_CLASS}
                  />
                </div>

                <div className="flex flex-col gap-1.5">
                  <label htmlFor="organizer-profile-instagram" className={LABEL_CLASS}>
                    Instagram
                  </label>
                  <input
                    id="organizer-profile-instagram"
                    type="url"
                    value={instagramUrl}
                    onChange={(event) => setInstagramUrl(event.target.value)}
                    placeholder="https://instagram.com/..."
                    className={INPUT_CLASS}
                  />
                </div>

                <div className="flex flex-col gap-1.5">
                  <label htmlFor="organizer-profile-facebook" className={LABEL_CLASS}>
                    Facebook
                  </label>
                  <input
                    id="organizer-profile-facebook"
                    type="url"
                    value={facebookUrl}
                    onChange={(event) => setFacebookUrl(event.target.value)}
                    placeholder="https://facebook.com/..."
                    className={INPUT_CLASS}
                  />
                </div>
              </div>
            </section>

            {/* Section 4: Default cancellation policy & family discounts */}
            <section className="space-y-4 border-t border-line pt-6">
              <div>
                <p className="text-xs font-semibold uppercase tracking-[0.08em] text-ink-muted">
                  {tr('Domyślna polityka anulacji i zniżka rodzinna', 'Default cancellation policy & family discount')}
                </p>
                <p className="mt-0.5 text-xs text-ink-secondary">
                  {tr(
                    'Stosowane jako ustawienia domyślne dla Twoich ofert (możesz je też zmienić osobno dla każdych zajęć).',
                    'Applied as defaults across your listings (can also be customized per activity).',
                  )}
                </p>
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <div className="flex flex-col gap-1.5 sm:col-span-2">
                  <label htmlFor="organizer-default-policy" className={LABEL_CLASS}>
                    {tr('Domyślna polityka anulacji', 'Default cancellation policy')}
                  </label>
                  <div className="relative">
                    <select
                      id="organizer-default-policy"
                      value={defaultCancellationPolicy}
                      onChange={(e) =>
                        setDefaultCancellationPolicy(e.target.value as CancellationPolicyDto)
                      }
                      className={SELECT_CLASS}
                    >
                      {cancellationPolicyOptions.map(([val, label]) => (
                        <option key={val} value={val}>
                          {label}
                        </option>
                      ))}
                    </select>
                    <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-ink-muted">
                      <IconChevronDown className="h-4 w-4" />
                    </span>
                  </div>
                </div>

                {defaultCancellationPolicy === 'custom_hours' ? (
                  <div className="flex flex-col gap-1.5">
                    <label htmlFor="organizer-default-hours" className={LABEL_CLASS}>
                      {tr('Bezpłatne anulowanie (godz. przed)', 'Free cancellation (hours before)')}
                    </label>
                    <input
                      id="organizer-default-hours"
                      type="number"
                      min={0}
                      max={720}
                      value={defaultFreeCancellationHours}
                      onChange={(e) => setDefaultFreeCancellationHours(e.target.value)}
                      className={INPUT_CLASS}
                    />
                  </div>
                ) : null}

                <div className="flex flex-col gap-1.5">
                  <label htmlFor="organizer-sibling-discount" className={LABEL_CLASS}>
                    {tr('Zniżka dla rodzeństwa (%)', 'Sibling discount (%)')}
                  </label>
                  <input
                    id="organizer-sibling-discount"
                    type="number"
                    min={0}
                    max={50}
                    value={siblingDiscountPercent}
                    onChange={(e) => setSiblingDiscountPercent(e.target.value)}
                    className={INPUT_CLASS}
                  />
                  <p className="text-[11px] text-ink-muted">
                    {tr(
                      '0–50%. Naliczana automatycznie w koszyku przy zapisie 2. i kolejnego dziecka na te same zajęcia.',
                      '0–50%. Applied automatically in cart when booking a 2nd+ child for the same activity.',
                    )}
                  </p>
                </div>
              </div>
            </section>

            {/* Section 5: Seller invoice details */}
            <section className="space-y-4 border-t border-line pt-6">
              <div>
                <p className="text-xs font-semibold uppercase tracking-[0.08em] text-ink-muted">
                  {tr('Dane sprzedawcy do faktur i potwierdzeń', 'Seller invoice & receipt details')}
                </p>
                <p className="mt-0.5 text-xs text-ink-secondary">
                  {tr(
                    'Wyświetlane na dokumentach sprzedaży generowanych dla uczestników po opłaceniu zamówienia.',
                    'Displayed on receipts and invoices generated for customers after checkout.',
                  )}
                </p>
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <div className="flex flex-col gap-1.5">
                  <label htmlFor="organizer-legal-name" className={LABEL_CLASS}>
                    {tr('Pełna nazwa firmy / fundacji', 'Legal entity name')}
                  </label>
                  <input
                    id="organizer-legal-name"
                    type="text"
                    maxLength={160}
                    value={legalName}
                    onChange={(e) => setLegalName(e.target.value)}
                    placeholder={tr('np. Akademia Sportu Sp. z o.o.', 'e.g. Sport Academy Ltd.')}
                    className={INPUT_CLASS}
                  />
                </div>

                <div className="flex flex-col gap-1.5">
                  <label htmlFor="organizer-tax-id" className={LABEL_CLASS}>
                    {tr('NIP / VAT UE', 'Tax ID (NIP / EU VAT)')}
                  </label>
                  <input
                    id="organizer-tax-id"
                    type="text"
                    maxLength={32}
                    value={taxId}
                    onChange={(e) => setTaxId(e.target.value)}
                    placeholder="PL 5261040828"
                    className={INPUT_CLASS}
                  />
                </div>

                <div className="flex flex-col gap-1.5 sm:col-span-2">
                  <label htmlFor="organizer-inv-street" className={LABEL_CLASS}>
                    {tr('Ulica i numer siedziby', 'Registered street address')}
                  </label>
                  <input
                    id="organizer-inv-street"
                    type="text"
                    maxLength={160}
                    value={invoiceStreet}
                    onChange={(e) => setInvoiceStreet(e.target.value)}
                    placeholder={tr('np. ul. Marszałkowska 10/4', 'e.g. 10/4 Marszałkowska St')}
                    className={INPUT_CLASS}
                  />
                </div>

                <div className="flex flex-col gap-1.5">
                  <label htmlFor="organizer-inv-postal" className={LABEL_CLASS}>
                    {tr('Kod pocztowy', 'Postal code')}
                  </label>
                  <input
                    id="organizer-inv-postal"
                    type="text"
                    maxLength={24}
                    value={invoicePostalCode}
                    onChange={(e) => setInvoicePostalCode(e.target.value)}
                    placeholder="00-001"
                    className={INPUT_CLASS}
                  />
                </div>

                <div className="flex flex-col gap-1.5">
                  <label htmlFor="organizer-inv-city" className={LABEL_CLASS}>
                    {tr('Miejscowość', 'City')}
                  </label>
                  <input
                    id="organizer-inv-city"
                    type="text"
                    maxLength={100}
                    value={invoiceCity}
                    onChange={(e) => setInvoiceCity(e.target.value)}
                    placeholder={tr('Warszawa', 'Warsaw')}
                    className={INPUT_CLASS}
                  />
                </div>
              </div>
            </section>

            {errorMsg ? (
              <div
                role="alert"
                className="rounded-[var(--radius-control)] border border-danger-600/20 bg-danger-50 px-3.5 py-2.5 text-xs font-medium text-danger-600"
              >
                {errorMsg}
              </div>
            ) : null}

            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line pt-4">
              <p className="text-xs text-ink-muted">
                {isDirty
                  ? tr('Masz niezapisane zmiany.', 'You have unsaved changes.')
                  : tr('Profil jest aktualny.', 'Profile is up to date.')}
              </p>
              <div className="flex items-center gap-2">
                {isDirty ? (
                  <button
                    type="button"
                    disabled={saving}
                    onClick={resetForm}
                    className={composeButtonClasses('ghost', 'md', false)}
                  >
                    {tr('Cofnij zmiany', 'Reset')}
                  </button>
                ) : null}
                <button
                  type="submit"
                  disabled={saving}
                  className={composeButtonClasses('primary', 'md', false)}
                >
                  {saving
                    ? tr('Zapisywanie...', 'Saving...')
                    : tr('Zapisz profil', 'Save profile')}
                </button>
              </div>
            </div>
          </form>
        </Card>

        {/* Right sticky preview column */}
        <div className="space-y-4 lg:sticky lg:top-22">
          <div className="overflow-hidden rounded-[var(--radius-panel)] border border-line bg-surface shadow-xs">
            <div className="flex items-center justify-between border-b border-line bg-surface-subtle/60 px-4 py-2">
              <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-ink-muted">
                {tr('Podgląd profilu publicznego', 'Public profile preview')}
              </p>
            </div>

            {/* Mini banner */}
            <div className="relative h-20 bg-gradient-to-br from-brand-500 via-brand-400 to-brand-200">
              {bannerImageUrl ? (
                <>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={bannerImageUrl}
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

            <div className="px-4 pb-4">
              {avatarUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={avatarUrl}
                  alt={previewName}
                  className="relative -mt-8 h-16 w-16 rounded-full object-cover ring-4 ring-surface shadow-xs"
                />
              ) : (
                <div className="relative -mt-8 flex h-16 w-16 items-center justify-center rounded-full bg-brand-100 font-display text-xl font-bold text-brand-700 ring-4 ring-surface shadow-xs">
                  {initialOf(previewName)}
                </div>
              )}

              <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                <p className="truncate font-display text-base font-bold text-ink">
                  {previewName}
                </p>
                {accountType === 'organization' ? (
                  <Badge tone="brand">{accountTypeLabel('organization', locale)}</Badge>
                ) : null}
                {profile.verified ? (
                  <Badge tone="success">
                    <IconShieldCheck className="h-3 w-3" />
                    {tr('Zweryfikowany', 'Verified')}
                  </Badge>
                ) : null}
                {Number(siblingDiscountPercent) > 0 ? (
                  <Badge tone="outline">
                    {tr(
                      `-${siblingDiscountPercent}% rodzeństwo`,
                      `-${siblingDiscountPercent}% sibling`,
                    )}
                  </Badge>
                ) : null}
              </div>

              {tagline.trim() ? (
                <p className="mt-1 text-xs font-medium text-ink-secondary">
                  {tagline.trim()}
                </p>
              ) : null}

              <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-ink-muted">
                {city.trim() ? (
                  <span className="inline-flex items-center gap-1">
                    <IconMapPin className="h-3.5 w-3.5" />
                    {city.trim()}
                  </span>
                ) : null}
                {memberSinceLabel ? (
                  <span className="inline-flex items-center gap-1">
                    <IconCalendar className="h-3.5 w-3.5" />
                    {tr(`Od ${memberSinceLabel}`, `Since ${memberSinceLabel}`)}
                  </span>
                ) : (
                  <span className="truncate">{email}</span>
                )}
              </div>

              {bio.trim() ? (
                <p className="mt-3 line-clamp-4 whitespace-pre-line text-xs leading-relaxed text-ink-secondary">
                  {bio.trim()}
                </p>
              ) : (
                <p className="mt-3 text-xs italic text-ink-muted">
                  {tr(
                    'Dodaj opis działalności, aby uczestnicy lepiej poznali Twoje zajęcia.',
                    'Add a bio so participants can learn more about your classes.',
                  )}
                </p>
              )}

              {previewWebsite || previewEmail || previewPhone || previewInstagram || previewFacebook ? (
                <div className="mt-3 flex flex-wrap gap-1.5">
                  {previewWebsite ? (
                    <span className="inline-flex items-center gap-1 rounded-full border border-line bg-canvas px-2 py-0.5 text-[11px] font-medium text-ink-secondary">
                      <IconGlobe className="h-3 w-3 text-brand-500" />
                      {tr('Strona www', 'Website')}
                    </span>
                  ) : null}
                  {previewEmail ? (
                    <span className="inline-flex items-center gap-1 rounded-full border border-line bg-canvas px-2 py-0.5 text-[11px] font-medium text-ink-secondary">
                      <IconMail className="h-3 w-3 text-brand-500" />
                      {tr('E-mail', 'Email')}
                    </span>
                  ) : null}
                  {previewPhone ? (
                    <span className="inline-flex items-center gap-1 rounded-full border border-line bg-canvas px-2 py-0.5 text-[11px] font-medium text-ink-secondary">
                      <IconPhone className="h-3 w-3 text-brand-500" />
                      {previewPhone}
                    </span>
                  ) : null}
                  {previewInstagram ? (
                    <span className="inline-flex items-center gap-1 rounded-full border border-line bg-canvas px-2 py-0.5 text-[11px] font-medium text-ink-secondary">
                      Instagram
                    </span>
                  ) : null}
                  {previewFacebook ? (
                    <span className="inline-flex items-center gap-1 rounded-full border border-line bg-canvas px-2 py-0.5 text-[11px] font-medium text-ink-secondary">
                      Facebook
                    </span>
                  ) : null}
                </div>
              ) : null}
            </div>

            <div className="grid grid-cols-2 divide-x divide-line border-t border-line bg-canvas/40">
              <div className="px-4 py-2.5">
                <p className="text-[11px] text-ink-muted">
                  {tr('Opublikowane zajęcia', 'Published')}
                </p>
                <p className="font-display text-base font-bold tabular-nums text-ink">
                  {publishedCount}
                </p>
              </div>
              <div className="px-4 py-2.5">
                <p className="text-[11px] text-ink-muted">
                  {tr('Wszystkie oferty', 'Total listings')}
                </p>
                <p className="font-display text-base font-bold tabular-nums text-ink">
                  {activitiesCount}
                </p>
              </div>
            </div>
          </div>

          {/* Completeness & account settings */}
          <Card padding="md" className="space-y-4">
            <div>
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-semibold text-ink">
                  {tr('Kompletność profilu', 'Profile completeness')}
                </p>
                {completedCount === completenessItems.length ? (
                  <Badge tone="success">
                    <IconCheck className="h-3 w-3" />
                    {tr('Profil kompletny!', 'Complete!')}
                  </Badge>
                ) : (
                  <span className="text-xs font-semibold tabular-nums text-ink-secondary">
                    {completedCount}/{completenessItems.length}
                  </span>
                )}
              </div>
              <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-surface-subtle">
                <div
                  className="h-full rounded-full bg-brand-500 transition-all"
                  style={{ width: `${completenessPct}%` }}
                />
              </div>
              {nextMissing ? (
                <p className="mt-1.5 text-xs text-ink-muted">
                  {tr('Następny krok:', 'Next step:')}{' '}
                  <span className="font-medium text-ink-secondary">{nextMissing.label}</span>
                </p>
              ) : null}
            </div>

            <div className="space-y-2 border-t border-line pt-3 text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="text-ink-secondary">
                  {tr('Domyślna waluta', 'Default currency')}
                </span>
                <span className="font-semibold text-ink">{profile.default_currency}</span>
              </div>
              <div className="flex items-center justify-between gap-2">
                <span className="shrink-0 text-ink-secondary">
                  {tr('Adres publiczny', 'Public URL')}
                </span>
                <code className="truncate rounded bg-surface-subtle px-1.5 py-0.5 text-[11px] text-ink-secondary">
                  /organizator/{previewSlug}
                </code>
              </div>
            </div>
          </Card>
        </div>
      </div>
    </div>
  );
}
