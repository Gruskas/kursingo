'use client';

import { useRef, useState } from 'react';
import { useRouter } from 'next/navigation';

import { Badge } from '@/components/design-system/Badge';
import { LinkButton, composeButtonClasses } from '@/components/design-system/Button';
import { Card } from '@/components/design-system/Card';
import {
  IconBriefcase,
  IconCamera,
  IconShieldCheck,
  IconSwitchHorizontal,
  IconTrash,
  IconUpload,
} from '@/components/design-system/icons';
import { deleteJson, errorMessage, uploadRawImage } from '@/lib/api';
import { initialOf } from '@/lib/format';
import type { AccountRole, AuthUserResponse } from '@/lib/types';
import { useAuth } from '@/providers/AuthProvider';

function roleLabelPl(role: AccountRole): string {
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
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [avatarBusy, setAvatarBusy] = useState(false);
  const [dragging, setDragging] = useState(false);

  const user = auth.user;
  if (!user) return null;

  const uploadFile = async (file: File | null | undefined) => {
    if (!file || avatarBusy) return;
    setAvatarBusy(true);
    try {
      const updated = await uploadRawImage<AuthUserResponse>(
        '/api/v1/account/avatar',
        file,
      );
      auth.updateUser(() => updated);
      onNotify({ isError: false, message: 'Zdjęcie profilowe zostało zaktualizowane.' });
    } catch (err) {
      onNotify({
        isError: true,
        message: errorMessage(err, 'Nie udało się zapisać zdjęcia. Spróbuj ponownie.'),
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
      onNotify({ isError: false, message: 'Zdjęcie profilowe zostało usunięte.' });
    } catch (err) {
      onNotify({ isError: true, message: errorMessage(err) });
    } finally {
      setAvatarBusy(false);
    }
  };

  const activateOrOpenOrganizer = async () => {
    try {
      await auth.switchMode('organizer');
      router.push('/organizer');
    } catch (err) {
      onNotify({ isError: true, message: errorMessage(err) });
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-2xl font-bold tracking-[-0.025em] text-ink">
          Profil i ustawienia
        </h1>
        <p className="mt-1 text-sm text-ink-secondary">
          Zdjęcie profilowe, dane konta oraz zarządzanie trybem organizatora.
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
                  alt="Zdjęcie profilowe"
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
                aria-label="Zmień zdjęcie profilowe"
                className="absolute -bottom-0.5 -right-0.5 inline-flex h-7 w-7 items-center justify-center rounded-full border border-line bg-surface text-ink shadow-xs transition-colors hover:border-brand-300 hover:text-brand-600 focus-ring cursor-pointer"
              >
                <IconCamera className="h-3.5 w-3.5" />
              </button>
            </div>
            <div className="min-w-0">
              <h2 className="font-display text-base font-semibold text-ink">
                Zdjęcie profilowe
              </h2>
              <p className="mt-1 text-xs leading-relaxed text-ink-secondary">
                Przeciągnij plik tutaj lub wybierz z dysku. JPG, PNG, WebP lub GIF (maks. 5 MB).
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
                ? 'Zapisywanie...'
                : user.avatar_url
                  ? 'Zmień zdjęcie'
                  : 'Dodaj zdjęcie'}
            </button>
            {user.avatar_url ? (
              <button
                type="button"
                disabled={avatarBusy}
                onClick={() => void removeAvatar()}
                className="inline-flex h-9 items-center gap-1.5 rounded-[var(--radius-control)] px-3 text-sm font-medium text-danger-600 transition-colors hover:bg-danger-50 focus-ring disabled:opacity-50 cursor-pointer"
              >
                <IconTrash className="h-4 w-4" />
                Usuń
              </button>
            ) : null}
          </div>
        </div>

        <dl className="mt-6 grid gap-5 border-t border-line pt-6 sm:grid-cols-2">
          <div className="rounded-xl border border-line bg-canvas/60 px-4 py-3">
            <dt className="text-[11px] font-semibold uppercase tracking-[0.06em] text-ink-muted">
              Imię i nazwisko
            </dt>
            <dd className="mt-1 text-sm font-semibold text-ink">{user.display_name}</dd>
          </div>
          <div className="rounded-xl border border-line bg-canvas/60 px-4 py-3">
            <dt className="text-[11px] font-semibold uppercase tracking-[0.06em] text-ink-muted">
              Adres e-mail
            </dt>
            <dd className="mt-1 truncate text-sm font-semibold text-ink">{user.email}</dd>
          </div>
          <div className="rounded-xl border border-line bg-canvas/60 px-4 py-3">
            <dt className="text-[11px] font-semibold uppercase tracking-[0.06em] text-ink-muted">
              Uprawnienia konta
            </dt>
            <dd className="mt-1.5 flex flex-wrap gap-1.5">
              {user.roles.map((role) => (
                <Badge key={role} tone="brand">
                  {roleLabelPl(role)}
                </Badge>
              ))}
            </dd>
          </div>
          <div className="rounded-xl border border-line bg-canvas/60 px-4 py-3">
            <dt className="text-[11px] font-semibold uppercase tracking-[0.06em] text-ink-muted">
              Bezpieczeństwo sesji
            </dt>
            <dd className="mt-1.5 inline-flex items-center gap-1.5 text-sm font-medium text-success-600">
              <IconShieldCheck className="h-4 w-4" />
              Aktywna sesja HttpOnly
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
                  ? 'Panel organizatora'
                  : 'Prowadzisz zajęcia lub warsztaty?'}
              </h2>
              <p className="mt-1 max-w-xl text-sm leading-relaxed text-ink-secondary">
                {auth.hasOrganizerAccess
                  ? 'Twoje konto ma pełny dostęp do studia organizatora — publikuj zajęcia, zarządzaj grupami i odpowiadaj uczestnikom.'
                  : 'Aktywuj darmowe konto organizatora w jednym kliknięciu i zacznij publikować zajęcia oraz przyjmować zapisy.'}
              </p>
            </div>
          </div>

          <div className="flex shrink-0 flex-wrap items-center gap-2">
            {auth.hasOrganizerAccess ? (
              <LinkButton href="/organizer" variant="primary" size="md">
                Otwórz panel organizatora
              </LinkButton>
            ) : (
              <button
                type="button"
                disabled={auth.switchingMode}
                onClick={() => void activateOrOpenOrganizer()}
                className={composeButtonClasses('primary', 'md', false)}
              >
                <IconSwitchHorizontal className="h-4 w-4" />
                {auth.switchingMode
                  ? 'Aktywowanie...'
                  : 'Utwórz konto organizatora'}
              </button>
            )}
          </div>
        </div>
      </Card>
    </div>
  );
}
