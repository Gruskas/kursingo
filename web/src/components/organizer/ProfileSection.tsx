'use client';

import { useState, type FormEvent } from 'react';

import { Badge } from '@/components/design-system/Badge';
import { composeButtonClasses } from '@/components/design-system/Button';
import { Card } from '@/components/design-system/Card';
import {
  IconExternalLink,
  IconMapPin,
  IconShieldCheck,
} from '@/components/design-system/icons';
import { errorMessage, putJson } from '@/lib/api';
import { safeWebsiteUrl } from '@/lib/format';
import type { OrganizerProfileDto, OrganizerProfileUpdate } from '@/lib/types';
import { normalizeAndValidateDisplayName } from '@/lib/validation';
import {
  INPUT_CLASS,
  LABEL_CLASS,
  TEXTAREA_CLASS,
  displayInitial,
  trimmedOption,
} from '@/components/organizer/shared';
import { useLocale } from '@/providers/LocaleProvider';

export function OrganizerProfileView({
  profile,
  email,
  avatarUrl,
  onSaved,
}: {
  profile: OrganizerProfileDto;
  email: string;
  avatarUrl: string | null;
  onSaved: (profile: OrganizerProfileDto) => void;
}) {
  const { tr } = useLocale();
  const [displayName, setDisplayName] = useState(profile.display_name);
  const [bio, setBio] = useState(profile.bio ?? '');
  const [city, setCity] = useState(profile.city ?? '');
  const [website, setWebsite] = useState(profile.website_url ?? '');
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const previewWebsite = safeWebsiteUrl(website.trim() || null);
  const previewName = displayName.trim() || profile.display_name;

  const isDirty =
    displayName !== profile.display_name ||
    bio !== (profile.bio ?? '') ||
    city !== (profile.city ?? '') ||
    website !== (profile.website_url ?? '');

  const onSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (saving) return;

    const nameResult = normalizeAndValidateDisplayName(displayName);
    if (!nameResult.ok) {
      setErrorMsg(nameResult.error);
      return;
    }

    const payload: OrganizerProfileUpdate = {
      display_name: nameResult.value,
      bio: trimmedOption(bio),
      website_url: trimmedOption(website),
      city: trimmedOption(city),
    };

    setErrorMsg(null);
    setSaving(true);
    try {
      const updated = await putJson<OrganizerProfileUpdate, OrganizerProfileDto>(
        '/api/v1/organizer/profile',
        payload,
      );
      onSaved(updated);
    } catch (error) {
      setErrorMsg(errorMessage(error));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-2xl font-bold tracking-[-0.025em] text-ink">
          {tr('Profil organizatora', 'Organizer profile')}
        </h1>
        <p className="mt-1 text-sm text-ink-secondary">
          {tr(
            'Informacje widoczne publicznie na stronach Twoich zajęć i przy kontakcie z uczestnikami.',
            'Information publicly displayed on your activity pages and when messaging participants.',
          )}
        </p>
      </div>

      <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1.35fr)_minmax(260px,0.85fr)]">
        <Card padding="lg">
          <form onSubmit={onSubmit} noValidate className="space-y-5">
            <div className="grid gap-4 sm:grid-cols-2">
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
                <label htmlFor="organizer-profile-bio" className={LABEL_CLASS}>
                  {tr('Opis działalności', 'About / bio')}
                </label>
                <textarea
                  id="organizer-profile-bio"
                  rows={4}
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
            </div>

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
          </form>
        </Card>

        <div className="space-y-4">
          <Card padding="md" className="bg-surface">
            <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-ink-muted">
              {tr('Podgląd wizytówki', 'Public card preview')}
            </p>
            <div className="mt-4 flex items-start gap-3.5">
              {avatarUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={avatarUrl}
                  alt={previewName}
                  className="h-12 w-12 shrink-0 rounded-full object-cover"
                />
              ) : (
                <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-brand-100 font-display text-base font-bold text-brand-700">
                  {displayInitial(previewName)}
                </div>
              )}
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <p className="truncate font-display text-base font-bold text-ink">
                    {previewName}
                  </p>
                  {profile.verified ? (
                    <Badge tone="success">
                      <IconShieldCheck className="h-3.5 w-3.5" />
                      {tr('Zweryfikowany', 'Verified')}
                    </Badge>
                  ) : null}
                </div>
                <p className="mt-0.5 truncate text-xs text-ink-muted">{email}</p>
                {city.trim() ? (
                  <p className="mt-2 inline-flex items-center gap-1 text-xs text-ink-secondary">
                    <IconMapPin className="h-3.5 w-3.5 text-ink-muted" />
                    {city.trim()}
                  </p>
                ) : null}
              </div>
            </div>

            {bio.trim() ? (
              <p className="mt-4 whitespace-pre-line text-sm leading-relaxed text-ink-secondary">
                {bio.trim()}
              </p>
            ) : (
              <p className="mt-4 text-xs italic text-ink-muted">
                {tr(
                  'Dodaj opis działalności, aby uczestnicy lepiej poznali Twoje zajęcia.',
                  'Add a bio so participants can learn more about your classes.',
                )}
              </p>
            )}

            {previewWebsite ? (
              <a
                href={previewWebsite}
                target="_blank"
                rel="noopener noreferrer"
                className="mt-4 inline-flex items-center gap-1.5 text-xs font-medium text-brand-600 hover:text-brand-700"
              >
                <IconExternalLink className="h-3.5 w-3.5" />
                {previewWebsite.replace(/^https?:\/\//, '')}
              </a>
            ) : null}
          </Card>

          <Card padding="md" className="border-brand-200/70 bg-brand-50/50">
            <p className="text-xs font-semibold text-ink">
              {tr('Ustawienia konta', 'Account settings')}
            </p>
            <div className="mt-2 flex items-center justify-between text-sm">
              <span className="text-ink-secondary">
                {tr('Domyślna waluta', 'Default currency')}
              </span>
              <span className="font-semibold text-ink">{profile.default_currency}</span>
            </div>
            <div className="mt-2 flex items-center justify-between text-sm">
              <span className="text-ink-secondary">
                {tr('Identyfikator', 'Slug / identifier')}
              </span>
              <code className="rounded bg-surface px-1.5 py-0.5 text-xs text-ink-secondary">
                {profile.slug}
              </code>
            </div>
          </Card>
        </div>
      </div>
    </div>
  );
}
