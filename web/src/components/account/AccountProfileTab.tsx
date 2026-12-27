'use client';

import { useEffect, useRef, useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';

import { CityAutocomplete } from '@/components/CityAutocomplete';
import { LanguageToggle } from '@/components/LanguageToggle';
import { Badge } from '@/components/design-system/Badge';
import { composeButtonClasses } from '@/components/design-system/Button';
import { Card } from '@/components/design-system/Card';
import { Modal } from '@/components/design-system/Modal';
import {
  IconBriefcase,
  IconCamera,
  IconCheckCircle,
  IconShieldCheck,
  IconSwitchHorizontal,
  IconTrash,
  IconUpload,
} from '@/components/design-system/icons';
import {
  deleteJson,
  deleteJsonWithBody,
  errorMessage,
  putJson,
  uploadRawImage,
} from '@/lib/api';
import { initialOf } from '@/lib/format';
import type { Locale } from '@/lib/i18n';
import type {
  AccountRole,
  AuthUserResponse,
  ChangePasswordRequest,
  DeleteAccountRequest,
  UpdateAccountProfileRequest,
} from '@/lib/types';
import {
  MIN_REGISTRATION_AGE_YEARS,
  normalizeAndValidateFirstName,
  normalizeAndValidateLastName,
  normalizeAndValidateOptionalCity,
  normalizeAndValidateOptionalPhone,
  validateBirthDate,
} from '@/lib/validation';
import { useAuth } from '@/providers/AuthProvider';
import { useLocale } from '@/providers/LocaleProvider';

const FIELD_CLASS =
  'h-10 w-full rounded-[var(--radius-control)] border border-line-strong bg-surface px-3.5 text-sm text-ink placeholder:text-ink-muted shadow-xs transition-colors hover:border-brand-300 focus:border-brand-500 focus-ring';

function roleLabelPl(role: AccountRole, locale: Locale): string {
  if (locale === 'en') {
    switch (role) {
      case 'customer':
        return 'Customer';
      case 'organizer':
        return 'Organizer';
      case 'admin':
        return 'Administrator';
    }
  }
  switch (role) {
    case 'customer':
      return 'Klient';
    case 'organizer':
      return 'Organizator';
    case 'admin':
      return 'Administrator';
  }
}

export function AccountProfileTab({
  onNotify,
}: {
  onNotify: (notice: { isError: boolean; message: string }) => void;
}) {
  const auth = useAuth();
  const router = useRouter();
  const { locale, tr } = useLocale();
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [avatarBusy, setAvatarBusy] = useState(false);
  const [dragging, setDragging] = useState(false);

  const [displayName, setDisplayName] = useState(auth.user?.display_name ?? '');
  const [firstName, setFirstName] = useState(auth.user?.first_name ?? '');
  const [lastName, setLastName] = useState(auth.user?.last_name ?? '');
  const [dateOfBirth, setDateOfBirth] = useState(auth.user?.date_of_birth ?? '');
  const [phone, setPhone] = useState(auth.user?.phone ?? '');
  const [city, setCity] = useState(auth.user?.city ?? '');
  const [marketingConsent, setMarketingConsent] = useState(
    Boolean(auth.user?.marketing_consent),
  );
  const [profileSaving, setProfileSaving] = useState(false);
  const [profileError, setProfileError] = useState<string | null>(null);

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [passwordSaving, setPasswordSaving] = useState(false);
  const [passwordError, setPasswordError] = useState<string | null>(null);

  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deletePassword, setDeletePassword] = useState('');
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  useEffect(() => {
    if (!auth.user) return;
    setDisplayName(auth.user.display_name);
    setFirstName(auth.user.first_name ?? '');
    setLastName(auth.user.last_name ?? '');
    setDateOfBirth(auth.user.date_of_birth ?? '');
    setPhone(auth.user.phone ?? '');
    setCity(auth.user.city ?? '');
    setMarketingConsent(Boolean(auth.user.marketing_consent));
  }, [auth.user]);

  const user = auth.user;
  if (!user) return null;

  const maxDob = (() => {
    const now = new Date();
    const y = now.getFullYear() - MIN_REGISTRATION_AGE_YEARS;
    const m = String(now.getMonth() + 1).padStart(2, '0');
    const d = String(now.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  })();

  const profileDirty =
    displayName.trim() !== user.display_name ||
    firstName.trim() !== (user.first_name ?? '') ||
    lastName.trim() !== (user.last_name ?? '') ||
    dateOfBirth.trim() !== (user.date_of_birth ?? '') ||
    phone.trim() !== (user.phone ?? '') ||
    city.trim() !== (user.city ?? '') ||
    marketingConsent !== Boolean(user.marketing_consent);

  const saveProfile = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (profileSaving) return;
    const trimmed = displayName.trim();
    if (trimmed.length < 2 || trimmed.length > 80) {
      setProfileError(
        tr(
          'Imię lub nazwa musi mieć od 2 do 80 znaków.',
          'Name must be between 2 and 80 characters.',
        ),
      );
      return;
    }
    if (firstName.trim() !== '') {
      const res = normalizeAndValidateFirstName(firstName);
      if (!res.ok) {
        setProfileError(res.error);
        return;
      }
    }
    if (lastName.trim() !== '') {
      const res = normalizeAndValidateLastName(lastName);
      if (!res.ok) {
        setProfileError(res.error);
        return;
      }
    }
    const dobRes = validateBirthDate(dateOfBirth, false);
    if (!dobRes.ok) {
      setProfileError(dobRes.error);
      return;
    }
    const phoneRes = normalizeAndValidateOptionalPhone(phone);
    if (!phoneRes.ok) {
      setProfileError(phoneRes.error);
      return;
    }
    const cityRes = normalizeAndValidateOptionalCity(city);
    if (!cityRes.ok) {
      setProfileError(cityRes.error);
      return;
    }

    setProfileSaving(true);
    setProfileError(null);
    try {
      const updated = await putJson<UpdateAccountProfileRequest, AuthUserResponse>(
        '/api/v1/account/profile',
        {
          display_name: trimmed,
          first_name: firstName.trim(),
          last_name: lastName.trim(),
          date_of_birth: dobRes.value ?? '',
          phone: phoneRes.value ?? '',
          city: cityRes.value ?? '',
          marketing_consent: marketingConsent,
          preferred_locale: locale,
        },
      );
      auth.updateUser(() => updated);
      onNotify({
        isError: false,
        message: tr(
          'Dane profilu zostały zapisane.',
          'Profile details saved.',
        ),
      });
    } catch (err) {
      setProfileError(errorMessage(err));
    } finally {
      setProfileSaving(false);
    }
  };

  const submitPasswordChange = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (passwordSaving) return;
    if (!currentPassword) {
      setPasswordError(tr('Wpisz obecne hasło.', 'Enter your current password.'));
      return;
    }
    if (newPassword.length < 8) {
      setPasswordError(
        tr(
          'Nowe hasło musi mieć co najmniej 8 znaków.',
          'New password must be at least 8 characters.',
        ),
      );
      return;
    }
    if (newPassword !== confirmPassword) {
      setPasswordError(
        tr('Hasła nie są identyczne.', 'Passwords do not match.'),
      );
      return;
    }
    if (newPassword === currentPassword) {
      setPasswordError(
        tr(
          'Nowe hasło musi różnić się od obecnego.',
          'New password must be different from the current password.',
        ),
      );
      return;
    }

    setPasswordSaving(true);
    setPasswordError(null);
    try {
      await putJson<ChangePasswordRequest, void>('/api/v1/account/password', {
        current_password: currentPassword,
        new_password: newPassword,
      });
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      onNotify({
        isError: false,
        message: tr(
          'Hasło zostało zmienione. Inne aktywne sesje zostały wylogowane.',
          'Password changed. Other active sessions have been signed out.',
        ),
      });
    } catch (err) {
      setPasswordError(errorMessage(err));
    } finally {
      setPasswordSaving(false);
    }
  };

  const submitDeleteAccount = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (deleteBusy) return;
    if (!deletePassword) {
      setDeleteError(
        tr(
          'Wpisz hasło, aby potwierdzić usunięcie konta.',
          'Enter your password to confirm account deletion.',
        ),
      );
      return;
    }
    setDeleteBusy(true);
    setDeleteError(null);
    try {
      await deleteJsonWithBody<DeleteAccountRequest, void>('/api/v1/account', {
        current_password: deletePassword,
      });
      await auth.logout();
      setDeleteOpen(false);
      router.push('/');
    } catch (err) {
      setDeleteError(errorMessage(err));
    } finally {
      setDeleteBusy(false);
    }
  };

  const uploadFile = async (file: File | null | undefined) => {
    if (!file || avatarBusy) return;
    setAvatarBusy(true);
    try {
      const updated = await uploadRawImage<AuthUserResponse>(
        '/api/v1/account/avatar',
        file,
      );
      auth.updateUser(() => updated);
      onNotify({
        isError: false,
        message: tr(
          'Zdjęcie profilowe zostało zaktualizowane.',
          'Profile photo updated.',
        ),
      });
    } catch (err) {
      onNotify({
        isError: true,
        message: errorMessage(
          err,
          tr(
            'Nie udało się zapisać zdjęcia. Spróbuj ponownie.',
            'Failed to save the photo. Please try again.',
          ),
        ),
      });
    } finally {
      setAvatarBusy(false);
    }
  };

  const removeAvatar = async () => {
    if (avatarBusy) return;
    setAvatarBusy(true);
    try {
      const updated = await deleteJson<AuthUserResponse>('/api/v1/account/avatar');
      auth.updateUser(() => updated);
      onNotify({
        isError: false,
        message: tr(
          'Zdjęcie profilowe zostało usunięte.',
          'Profile photo removed.',
        ),
      });
    } catch (err) {
      onNotify({ isError: true, message: errorMessage(err) });
    } finally {
      setAvatarBusy(false);
    }
  };

  const activateOrOpenOrganizer = async () => {
    try {
      await auth.switchMode('organizer', { navigateTo: '/organizer' });
    } catch (err) {
      onNotify({ isError: true, message: errorMessage(err) });
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-2xl font-bold tracking-[-0.025em] text-ink">
          {tr('Profil i ustawienia', 'Profile & settings')}
        </h1>
        <p className="mt-1 text-sm text-ink-secondary">
          {tr(
            'Zdjęcie profilowe, dane konta oraz zarządzanie trybem organizatora.',
            'Profile photo, account details, and organizer mode settings.',
          )}
        </p>
      </div>

      <Card padding="lg">
        <div
          onDragOver={(event) => {
            event.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={(event) => {
            event.preventDefault();
            setDragging(false);
            void uploadFile(event.dataTransfer.files?.[0]);
          }}
          className={`flex flex-col gap-5 rounded-2xl border border-dashed p-5 transition-colors sm:flex-row sm:items-center sm:justify-between ${
            dragging
              ? 'border-brand-500 bg-brand-50/70'
              : 'border-line-strong bg-surface-subtle/40'
          }`}
        >
          <div className="flex items-center gap-4">
            <div className="relative h-20 w-20 shrink-0">
              {user.avatar_url ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={user.avatar_url}
                  alt={tr('Zdjęcie profilowe', 'Profile photo')}
                  className="h-20 w-20 rounded-full object-cover ring-2 ring-surface shadow-xs"
                />
              ) : (
                <div className="flex h-20 w-20 items-center justify-center rounded-full bg-brand-100 font-display text-2xl font-bold text-brand-700 ring-2 ring-surface shadow-xs">
                  {initialOf(user.display_name)}
                </div>
              )}
              <button
                type="button"
                disabled={avatarBusy}
                onClick={() => fileInputRef.current?.click()}
                aria-label={tr('Zmień zdjęcie profilowe', 'Change profile photo')}
                className="absolute -bottom-0.5 -right-0.5 inline-flex h-7 w-7 items-center justify-center rounded-full border border-line bg-surface text-ink shadow-xs transition-colors hover:border-brand-300 hover:text-brand-600 focus-ring cursor-pointer"
              >
                <IconCamera className="h-3.5 w-3.5" />
              </button>
            </div>
            <div className="min-w-0">
              <h2 className="font-display text-base font-semibold text-ink">
                {tr('Zdjęcie profilowe', 'Profile photo')}
              </h2>
              <p className="mt-1 text-xs leading-relaxed text-ink-secondary">
                {tr(
                  'Przeciągnij plik tutaj lub wybierz z dysku. JPG, PNG, WebP lub GIF (maks. 5 MB).',
                  'Drag a file here or choose from your device. JPG, PNG, WebP, or GIF (max. 5 MB).',
                )}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <input
              ref={fileInputRef}
              type="file"
              accept="image/jpeg,image/png,image/webp,image/gif"
              className="sr-only"
              onChange={(event) => {
                const file = event.target.files?.[0];
                event.target.value = '';
                void uploadFile(file);
              }}
            />
            <button
              type="button"
              disabled={avatarBusy}
              onClick={() => fileInputRef.current?.click()}
              className={composeButtonClasses('secondary', 'sm', false)}
            >
              <IconUpload className="h-4 w-4" />
              {avatarBusy
                ? tr('Zapisywanie...', 'Saving...')
                : user.avatar_url
                  ? tr('Zmień zdjęcie', 'Change photo')
                  : tr('Dodaj zdjęcie', 'Add photo')}
            </button>
            {user.avatar_url ? (
              <button
                type="button"
                disabled={avatarBusy}
                onClick={() => void removeAvatar()}
                className="inline-flex h-9 items-center gap-1.5 rounded-[var(--radius-control)] px-3 text-sm font-medium text-danger-600 transition-colors hover:bg-danger-50 focus-ring disabled:opacity-50 cursor-pointer"
              >
                <IconTrash className="h-4 w-4" />
                {tr('Usuń', 'Remove')}
              </button>
            ) : null}
          </div>
        </div>

        <dl className="mt-6 grid gap-5 border-t border-line pt-6 sm:grid-cols-2">
          <form
            onSubmit={(event) => void saveProfile(event)}
            className="space-y-4 rounded-xl border border-line bg-canvas/60 p-4 sm:col-span-2"
          >
            <div className="grid gap-3.5 sm:grid-cols-2">
              <div>
                <label
                  htmlFor="account-first-name"
                  className="block text-[11px] font-semibold uppercase tracking-[0.06em] text-ink-muted"
                >
                  {tr('Imię', 'First name')}
                </label>
                <input
                  id="account-first-name"
                  type="text"
                  maxLength={60}
                  value={firstName}
                  onChange={(event) => {
                    setFirstName(event.target.value);
                    setProfileError(null);
                  }}
                  placeholder={tr('np. Anna', 'e.g. Anna')}
                  className={`mt-1.5 ${FIELD_CLASS}`}
                />
              </div>

              <div>
                <label
                  htmlFor="account-last-name"
                  className="block text-[11px] font-semibold uppercase tracking-[0.06em] text-ink-muted"
                >
                  {tr('Nazwisko', 'Last name')}
                </label>
                <input
                  id="account-last-name"
                  type="text"
                  maxLength={60}
                  value={lastName}
                  onChange={(event) => {
                    setLastName(event.target.value);
                    setProfileError(null);
                  }}
                  placeholder={tr('np. Kowalska', 'e.g. Smith')}
                  className={`mt-1.5 ${FIELD_CLASS}`}
                />
              </div>

              <div className="sm:col-span-2">
                <label
                  htmlFor="account-display-name"
                  className="block text-[11px] font-semibold uppercase tracking-[0.06em] text-ink-muted"
                >
                  {tr('Nazwa wyświetlana', 'Display name')}
                </label>
                <input
                  id="account-display-name"
                  type="text"
                  maxLength={80}
                  value={displayName}
                  onChange={(event) => {
                    setDisplayName(event.target.value);
                    setProfileError(null);
                  }}
                  className={`mt-1.5 ${FIELD_CLASS}`}
                />
              </div>

              <div>
                <label
                  htmlFor="account-dob"
                  className="block text-[11px] font-semibold uppercase tracking-[0.06em] text-ink-muted"
                >
                  {tr('Data urodzenia', 'Date of birth')}
                </label>
                <input
                  id="account-dob"
                  type="date"
                  min="1906-01-01"
                  max={maxDob}
                  value={dateOfBirth}
                  onChange={(event) => {
                    setDateOfBirth(event.target.value);
                    setProfileError(null);
                  }}
                  className={`mt-1.5 ${FIELD_CLASS}`}
                />
              </div>

              <div>
                <label
                  htmlFor="account-phone"
                  className="block text-[11px] font-semibold uppercase tracking-[0.06em] text-ink-muted"
                >
                  {tr('Numer telefonu', 'Phone number')}
                </label>
                <input
                  id="account-phone"
                  type="tel"
                  maxLength={32}
                  value={phone}
                  onChange={(event) => {
                    setPhone(event.target.value);
                    setProfileError(null);
                  }}
                  placeholder="+48 500 123 456"
                  className={`mt-1.5 ${FIELD_CLASS}`}
                />
              </div>

              <div className="sm:col-span-2">
                <span className="mb-1.5 block text-[11px] font-semibold uppercase tracking-[0.06em] text-ink-muted">
                  {tr('Miasto', 'City')}
                </span>
                <CityAutocomplete
                  id="account-city"
                  value={city}
                  onChange={(next) => {
                    setCity(next);
                    setProfileError(null);
                  }}
                  placeholder={tr('np. Warszawa', 'e.g. Warsaw')}
                  ariaLabel={tr('Miasto', 'City')}
                />
              </div>
            </div>

            <label className="flex items-start gap-2.5 border-t border-line pt-3 cursor-pointer">
              <input
                type="checkbox"
                checked={marketingConsent}
                onChange={(event) => setMarketingConsent(event.target.checked)}
                className="mt-0.5 h-4 w-4 shrink-0 rounded border-line-strong text-brand-600 accent-brand-600 focus-ring cursor-pointer"
              />
              <span className="text-xs leading-relaxed text-ink-secondary">
                {tr(
                  'Zgoda na otrzymywanie rekomendacji kursów i informacji o promocjach.',
                  'Consent to receive course recommendations and promotional updates.',
                )}
              </span>
            </label>

            {profileError ? (
              <p role="alert" className="text-xs font-medium text-danger-600">
                {profileError}
              </p>
            ) : null}

            <div className="flex justify-end">
              <button
                type="submit"
                disabled={profileSaving || displayName.trim() === '' || !profileDirty}
                className={composeButtonClasses('primary', 'sm', false, 'h-10')}
              >
                {profileSaving
                  ? tr('Zapisywanie...', 'Saving...')
                  : tr('Zapisz zmiany profilu', 'Save profile changes')}
              </button>
            </div>
          </form>
          <div className="rounded-xl border border-line bg-canvas/60 px-4 py-3">
            <dt className="text-[11px] font-semibold uppercase tracking-[0.06em] text-ink-muted">
              {tr('Adres e-mail', 'Email address')}
            </dt>
            <dd className="mt-1 truncate text-sm font-semibold text-ink">{user.email}</dd>
          </div>
          <div className="rounded-xl border border-line bg-canvas/60 px-4 py-3">
            <dt className="text-[11px] font-semibold uppercase tracking-[0.06em] text-ink-muted">
              {tr('Uprawnienia konta', 'Account permissions')}
            </dt>
            <dd className="mt-1.5 flex flex-wrap gap-1.5">
              {user.roles.map((role) => (
                <Badge key={role} tone="brand">
                  {roleLabelPl(role, locale)}
                </Badge>
              ))}
            </dd>
          </div>
          <div className="rounded-xl border border-line bg-canvas/60 px-4 py-3">
            <dt className="text-[11px] font-semibold uppercase tracking-[0.06em] text-ink-muted">
              {tr('Bezpieczeństwo sesji', 'Session security')}
            </dt>
            <dd className="mt-1.5 inline-flex items-center gap-1.5 text-sm font-medium text-success-600">
              <IconShieldCheck className="h-4 w-4" />
              {tr('Aktywna sesja HttpOnly', 'Active HttpOnly session')}
            </dd>
          </div>
          <div className="flex flex-col gap-3 rounded-xl border border-line bg-canvas/60 px-4 py-3 sm:col-span-2 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <dt className="text-[11px] font-semibold uppercase tracking-[0.06em] text-ink-muted">
                {tr('Język interfejsu', 'Interface language')}
              </dt>
              <p className="mt-1 text-xs text-ink-secondary">
                {tr(
                  'Wybierz język wyświetlania platformy Kursingo.',
                  'Choose the display language for Kursingo.',
                )}
              </p>
            </div>
            <dd className="shrink-0">
              <LanguageToggle variant="settings" />
            </dd>
          </div>
        </dl>
      </Card>

      <Card
        padding="lg"
        className="border-brand-200/80 bg-gradient-to-br from-brand-50/90 via-surface to-surface"
      >
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-3.5">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-brand-500 text-white shadow-card">
              <IconBriefcase className="h-5 w-5" />
            </div>
            <div>
              <h2 className="font-display text-base font-semibold text-ink">
                {auth.hasOrganizerAccess
                  ? tr('Panel organizatora', 'Organizer studio')
                  : tr('Prowadzisz zajęcia lub warsztaty?', 'Do you run classes or workshops?')}
              </h2>
              <p className="mt-1 max-w-xl text-sm leading-relaxed text-ink-secondary">
                {auth.hasOrganizerAccess
                  ? tr(
                      'Twoje konto ma pełny dostęp do studia organizatora — publikuj zajęcia, zarządzaj grupami i odpowiadaj uczestnikom.',
                      'Your account has full access to the organizer studio — publish activities, manage groups, and reply to participants.',
                    )
                  : tr(
                      'Aktywuj darmowe konto organizatora w jednym kliknięciu i zacznij publikować zajęcia oraz przyjmować zapisy.',
                      'Activate a free organizer account in one click and start publishing activities and accepting bookings.',
                    )}
              </p>
            </div>
          </div>

          <div className="flex shrink-0 flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={auth.switchingMode}
              onClick={() => void activateOrOpenOrganizer()}
              className={composeButtonClasses('primary', 'md', false)}
            >
              <IconSwitchHorizontal className="h-4 w-4" />
              {auth.hasOrganizerAccess
                ? auth.switchingMode
                  ? tr('Przełączanie...', 'Switching...')
                  : tr('Otwórz panel organizatora', 'Open organizer studio')
                : auth.switchingMode
                  ? tr('Aktywowanie...', 'Activating...')
                  : tr('Utwórz konto organizatora', 'Create an organizer account')}
            </button>
          </div>
        </div>
      </Card>

      <Card padding="lg">
        <div className="flex items-start gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-brand-100 text-brand-600">
            <IconCheckCircle className="h-5 w-5" />
          </div>
          <div>
            <h2 className="font-display text-base font-semibold text-ink">
              {tr('Zmiana hasła', 'Change password')}
            </h2>
            <p className="mt-1 text-xs leading-relaxed text-ink-secondary">
              {tr(
                'Po zmianie hasła pozostałe urządzenia zostaną automatycznie wylogowane.',
                'Changing your password will sign out your other active devices.',
              )}
            </p>
          </div>
        </div>

        <form onSubmit={(event) => void submitPasswordChange(event)} className="mt-5 grid gap-4 sm:grid-cols-3">
          <div className="flex flex-col gap-1.5">
            <label htmlFor="pw-current" className="text-xs font-medium text-ink-secondary">
              {tr('Obecne hasło', 'Current password')}
            </label>
            <input
              id="pw-current"
              type="password"
              autoComplete="current-password"
              value={currentPassword}
              onChange={(event) => {
                setCurrentPassword(event.target.value);
                setPasswordError(null);
              }}
              className={FIELD_CLASS}
            />
          </div>
          <div className="flex flex-col gap-1.5">
            <label htmlFor="pw-new" className="text-xs font-medium text-ink-secondary">
              {tr('Nowe hasło', 'New password')}
            </label>
            <input
              id="pw-new"
              type="password"
              autoComplete="new-password"
              value={newPassword}
              onChange={(event) => {
                setNewPassword(event.target.value);
                setPasswordError(null);
              }}
              placeholder={tr('Minimum 8 znaków', 'At least 8 characters')}
              className={FIELD_CLASS}
            />
          </div>
          <div className="flex flex-col gap-1.5">
            <label htmlFor="pw-confirm" className="text-xs font-medium text-ink-secondary">
              {tr('Powtórz nowe hasło', 'Confirm new password')}
            </label>
            <input
              id="pw-confirm"
              type="password"
              autoComplete="new-password"
              value={confirmPassword}
              onChange={(event) => {
                setConfirmPassword(event.target.value);
                setPasswordError(null);
              }}
              className={FIELD_CLASS}
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 sm:col-span-3">
            {passwordError ? (
              <p role="alert" className="text-xs font-medium text-danger-600">
                {passwordError}
              </p>
            ) : (
              <span />
            )}
            <button
              type="submit"
              disabled={passwordSaving}
              className={composeButtonClasses('secondary', 'sm', false)}
            >
              {passwordSaving
                ? tr('Zapisywanie...', 'Updating...')
                : tr('Zmień hasło', 'Update password')}
            </button>
          </div>
        </form>
      </Card>

      <Card padding="lg" className="border-danger-600/25 bg-danger-50/25">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="font-display text-base font-semibold text-danger-600">
              {tr('Strefa niebezpieczna — usunięcie konta', 'Danger zone — delete account')}
            </h2>
            <p className="mt-1 max-w-xl text-xs leading-relaxed text-ink-secondary">
              {tr(
                'Trwale usuwa Twoje konto, profile uczestników (w tym dane dzieci), sesje oraz rezerwacje. Wiadomości na czacie zostaną zanonimizowane. Tej operacji nie można cofnąć.',
                'Permanently deletes your account, participant profiles (including children’s data), sessions, and bookings. Chat messages will be anonymized. This action cannot be undone.',
              )}
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              setDeletePassword('');
              setDeleteError(null);
              setDeleteOpen(true);
            }}
            className="inline-flex h-10 shrink-0 items-center justify-center gap-1.5 rounded-[var(--radius-control)] border border-danger-600/40 bg-surface px-4 text-sm font-semibold text-danger-600 transition-colors hover:bg-danger-50 focus-ring cursor-pointer"
          >
            <IconTrash className="h-4 w-4" />
            {tr('Usuń konto', 'Delete account')}
          </button>
        </div>
      </Card>

      <Modal
        open={deleteOpen}
        onClose={() => {
          if (!deleteBusy) setDeleteOpen(false);
        }}
        title={tr('Potwierdź trwałe usunięcie konta', 'Confirm permanent account deletion')}
        subtitle={tr(
          'Wpisz swoje hasło, aby trwale usunąć konto i powiązane dane osobowe.',
          'Enter your password to permanently delete your account and associated personal data.',
        )}
        size="sm"
      >
        <form onSubmit={(event) => void submitDeleteAccount(event)} className="space-y-4">
          <div className="flex flex-col gap-1.5">
            <label htmlFor="delete-account-password" className="text-xs font-medium text-ink-secondary">
              {tr('Obecne hasło', 'Current password')}
            </label>
            <input
              id="delete-account-password"
              type="password"
              autoComplete="current-password"
              value={deletePassword}
              onChange={(event) => {
                setDeletePassword(event.target.value);
                setDeleteError(null);
              }}
              className={FIELD_CLASS}
            />
          </div>

          {deleteError ? (
            <p role="alert" className="text-xs font-medium text-danger-600">
              {deleteError}
            </p>
          ) : null}

          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              disabled={deleteBusy}
              onClick={() => setDeleteOpen(false)}
              className={composeButtonClasses('secondary', 'sm', false)}
            >
              {tr('Anuluj', 'Cancel')}
            </button>
            <button
              type="submit"
              disabled={deleteBusy || !deletePassword}
              className="inline-flex h-9 items-center justify-center rounded-[var(--radius-control)] bg-danger-600 px-4 text-sm font-semibold text-white transition-colors hover:bg-danger-600/90 disabled:opacity-50 focus-ring cursor-pointer"
            >
              {deleteBusy
                ? tr('Usuwanie...', 'Deleting...')
                : tr('Usuń konto na zawsze', 'Delete account permanently')}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
