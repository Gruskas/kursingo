'use client';

import { useMemo, useRef, useState, type ChangeEvent, type FormEvent } from 'react';

import { Badge } from '@/components/design-system/Badge';
import { composeButtonClasses } from '@/components/design-system/Button';
import { Card } from '@/components/design-system/Card';
import { ConfirmDialog, Modal } from '@/components/design-system/Modal';
import {
  IconBriefcase,
  IconChevronDown,
  IconEdit,
  IconMail,
  IconPhone,
  IconPlus,
  IconShieldCheck,
  IconSparkles,
  IconTrash,
  IconUpload,
  IconUsers,
} from '@/components/design-system/icons';
import {
  INPUT_CLASS,
  LABEL_CLASS,
  SELECT_CLASS,
  TEXTAREA_CLASS,
  trimmedOption,
} from '@/components/organizer/shared';
import {
  deleteJson,
  errorMessage,
  postJson,
  putJson,
  uploadRawImage,
} from '@/lib/api';
import { accountTypeLabel, initialOf, memberRoleLabel } from '@/lib/format';
import type {
  OrganizationMemberRole,
  OrganizationMemberStatus,
  OrganizerMemberDto,
  OrganizerMemberListResponse,
  OrganizerProfileDto,
  OrganizerProfileUpdate,
  UploadedImageResponse,
  UpsertOrganizerMemberRequest,
} from '@/lib/types';
import { useLocale } from '@/providers/LocaleProvider';

function roleTone(role: OrganizationMemberRole): 'brand' | 'success' | 'neutral' {
  if (role === 'owner') return 'brand';
  if (role === 'manager') return 'success';
  return 'neutral';
}

function statusTone(status: OrganizationMemberStatus): 'success' | 'warning' | 'neutral' {
  if (status === 'active') return 'success';
  if (status === 'invited') return 'warning';
  return 'neutral';
}

function memberStatusLabel(status: OrganizationMemberStatus, locale: 'pl' | 'en'): string {
  if (locale === 'en') {
    if (status === 'active') return 'Active';
    if (status === 'invited') return 'Invited';
    return 'Inactive';
  }
  if (status === 'active') return 'Aktywny';
  if (status === 'invited') return 'Zaproszony';
  return 'Nieaktywny';
}

function MemberFormModal({
  member,
  onSaved,
  onClose,
}: {
  member: OrganizerMemberDto | null;
  onSaved: (res: OrganizerMemberListResponse, isEdit: boolean) => void;
  onClose: () => void;
}) {
  const { tr } = useLocale();
  const isEditing = Boolean(member);
  const isOwner = member?.role === 'owner';

  const [displayName, setDisplayName] = useState(member?.display_name ?? '');
  const [role, setRole] = useState<OrganizationMemberRole>(member?.role ?? 'instructor');
  const [title, setTitle] = useState(member?.title ?? '');
  const [bio, setBio] = useState(member?.bio ?? '');
  const [email, setEmail] = useState(member?.email ?? '');
  const [phone, setPhone] = useState(member?.phone ?? '');
  const [avatarUrl, setAvatarUrl] = useState<string | null>(member?.avatar_url ?? null);
  const [isPublic, setIsPublic] = useState(member ? member.is_public : true);
  const [status, setStatus] = useState<OrganizationMemberStatus>(member?.status ?? 'active');

  const [avatarBusy, setAvatarBusy] = useState(false);
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);

  const handleAvatarUpload = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file || avatarBusy) return;
    setAvatarBusy(true);
    setErrorMsg(null);
    try {
      const uploaded = await uploadRawImage<UploadedImageResponse>(
        '/api/v1/organizer/uploads',
        file,
        tr('Nie udało się przesłać zdjęcia.', 'Failed to upload photo.'),
      );
      setAvatarUrl(uploaded.url);
    } catch (err) {
      setErrorMsg(errorMessage(err));
    } finally {
      setAvatarBusy(false);
    }
  };

  const onSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (saving) return;

    const trimmedName = displayName.trim();
    if (trimmedName.length < 2 || trimmedName.length > 120) {
      setErrorMsg(
        tr(
          'Podaj imię i nazwisko lub pseudonim (2–120 znaków).',
          'Enter a name (2–120 characters).',
        ),
      );
      return;
    }

    const payload: UpsertOrganizerMemberRequest = {
      display_name: trimmedName,
      role: isOwner ? 'owner' : role,
      title: trimmedOption(title),
      bio: trimmedOption(bio),
      avatar_url: trimmedOption(avatarUrl ?? ''),
      email: trimmedOption(email),
      phone: trimmedOption(phone),
      is_public: isPublic,
      status: isEditing && !isOwner ? status : null,
    };

    setSaving(true);
    setErrorMsg(null);
    try {
      const res = member
        ? await putJson<UpsertOrganizerMemberRequest, OrganizerMemberListResponse>(
            `/api/v1/organizer/team/${member.id}`,
            payload,
          )
        : await postJson<UpsertOrganizerMemberRequest, OrganizerMemberListResponse>(
            '/api/v1/organizer/team',
            payload,
          );
      onSaved(res, isEditing);
    } catch (err) {
      setErrorMsg(errorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      open
      onClose={saving ? () => {} : onClose}
      title={
        isEditing
          ? tr(`Edytuj członka zespołu — ${member?.display_name}`, `Edit team member — ${member?.display_name}`)
          : tr('Dodaj prowadzącego lub menedżera', 'Add instructor or manager')
      }
      subtitle={tr(
        'Możesz przypisać istniejące konto Kursingo, zaprosić nową osobę po e-mailu albo utworzyć sam profil prowadzącego.',
        'Link an existing Kursingo account, invite someone by email, or create a public instructor profile.',
      )}
      size="md"
      footer={
        <>
          <button
            type="button"
            disabled={saving}
            onClick={onClose}
            className={composeButtonClasses('secondary', 'sm', false)}
          >
            {tr('Anuluj', 'Cancel')}
          </button>
          <button
            type="submit"
            form="org-member-form"
            disabled={saving}
            className={composeButtonClasses('primary', 'sm', false)}
          >
            {saving
              ? tr('Zapisywanie...', 'Saving...')
              : isEditing
                ? tr('Zapisz zmiany', 'Save changes')
                : tr('Dodaj do zespołu', 'Add to team')}
          </button>
        </>
      }
    >
      <form id="org-member-form" onSubmit={onSubmit} noValidate className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line bg-canvas/60 p-3">
          <div className="flex items-center gap-3">
            {avatarUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={avatarUrl}
                alt={displayName || 'Avatar'}
                className="h-12 w-12 rounded-full object-cover ring-2 ring-surface"
              />
            ) : (
              <div className="flex h-12 w-12 items-center justify-center rounded-full bg-brand-100 font-display text-base font-bold text-brand-700">
                {initialOf(displayName || 'P')}
              </div>
            )}
            <div>
              <p className="text-xs font-semibold text-ink">
                {tr('Zdjęcie prowadzącego', 'Instructor photo')}
              </p>
              <p className="text-[11px] text-ink-muted">
                {tr('Wyświetlane na profilu organizacji i przy zajęciach.', 'Displayed on your public organization page and listings.')}
              </p>
            </div>
          </div>
          <input
            ref={fileRef}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            onChange={(e) => void handleAvatarUpload(e)}
            className="sr-only"
          />
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={avatarBusy}
              onClick={() => fileRef.current?.click()}
              className={composeButtonClasses('secondary', 'sm', false, 'h-8 px-2.5 text-xs')}
            >
              <IconUpload className="h-3.5 w-3.5" />
              {avatarBusy ? tr('Przesyłanie...', 'Uploading...') : tr('Zdjęcie', 'Photo')}
            </button>
            {avatarUrl ? (
              <button
                type="button"
                onClick={() => setAvatarUrl(null)}
                className="inline-flex h-8 items-center rounded-lg px-2 text-xs font-medium text-danger-600 hover:bg-danger-50 cursor-pointer"
              >
                {tr('Usuń', 'Remove')}
              </button>
            ) : null}
          </div>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div className="flex flex-col gap-1.5">
            <label htmlFor="member-name" className={LABEL_CLASS}>
              {tr('Imię i nazwisko *', 'Full name *')}
            </label>
            <input
              id="member-name"
              type="text"
              required
              maxLength={120}
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              placeholder={tr('np. Anna Kowalska', 'e.g. Anna Kowalska')}
              className={INPUT_CLASS}
            />
          </div>

          <div className="flex flex-col gap-1.5">
            <label htmlFor="member-role" className={LABEL_CLASS}>
              {tr('Rola w organizacji *', 'Organization role *')}
            </label>
            <div className="relative">
              <select
                id="member-role"
                disabled={isOwner}
                value={role}
                onChange={(e) => setRole(e.target.value as OrganizationMemberRole)}
                className={`${SELECT_CLASS} disabled:opacity-60`}
              >
                {isOwner ? (
                  <option value="owner">{tr('Właściciel', 'Owner')}</option>
                ) : (
                  <>
                    <option value="instructor">
                      {tr('Prowadzący (grafik, zapisy, czaty grup)', 'Instructor (schedule, roster, group chats)')}
                    </option>
                    <option value="manager">
                      {tr('Menedżer (pełne zarządzanie ofertą i zespołem)', 'Manager (full catalog & team management)')}
                    </option>
                  </>
                )}
              </select>
              <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-ink-muted">
                <IconChevronDown className="h-4 w-4" />
              </span>
            </div>
          </div>
        </div>

        <div className="flex flex-col gap-1.5">
          <label htmlFor="member-title" className={LABEL_CLASS}>
            {tr('Stanowisko / specjalizacja', 'Title / specialization')}
          </label>
          <input
            id="member-title"
            type="text"
            maxLength={120}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder={tr('np. Trenerka pływania · certyfikat PZP', 'e.g. Lead Swim Coach · Certified Instructor')}
            className={INPUT_CLASS}
          />
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div className="flex flex-col gap-1.5">
            <label htmlFor="member-email" className={LABEL_CLASS}>
              {tr('E-mail konta (opcjonalnie)', 'Account email (optional)')}
            </label>
            <input
              id="member-email"
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="anna@szkola.pl"
              className={INPUT_CLASS}
            />
          </div>

          <div className="flex flex-col gap-1.5">
            <label htmlFor="member-phone" className={LABEL_CLASS}>
              {tr('Telefon (opcjonalnie)', 'Phone (optional)')}
            </label>
            <input
              id="member-phone"
              type="tel"
              maxLength={32}
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="+48 600 000 000"
              className={INPUT_CLASS}
            />
          </div>
        </div>
        <p className="-mt-2 text-[11px] leading-relaxed text-ink-muted">
          {tr(
            'Jeśli podasz e-mail istniejącego konta Kursingo, osoba od razu uzyska dostęp do panelu organizacji. Nowy e-mail otrzyma status „Zaproszony” i połączy się automatycznie po rejestracji. Zostaw puste, jeśli chcesz tylko wyświetlać prowadzącego przy zajęciach.',
            'If the email matches an existing Kursingo account, access is granted immediately. Unregistered emails are marked "Invited" and linked automatically on signup. Leave blank for a public profile only.',
          )}
        </p>

        <div className="flex flex-col gap-1.5">
          <div className="flex items-center justify-between">
            <label htmlFor="member-bio" className={LABEL_CLASS}>
              {tr('Krótki opis / doświadczenie', 'Short bio / experience')}
            </label>
            <span className="text-[11px] tabular-nums text-ink-muted">{bio.length}/600</span>
          </div>
          <textarea
            id="member-bio"
            rows={3}
            maxLength={600}
            value={bio}
            onChange={(e) => setBio(e.target.value)}
            placeholder={tr(
              'Kilka zdań o doświadczeniu, podejściu do uczestników i kwalifikacjach.',
              'A few sentences about experience, teaching style, and qualifications.',
            )}
            className={TEXTAREA_CLASS}
          />
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line bg-surface-subtle/50 px-3.5 py-3">
          <label className="flex items-center gap-2.5 text-xs font-medium text-ink cursor-pointer">
            <input
              type="checkbox"
              checked={isPublic}
              onChange={(e) => setIsPublic(e.target.checked)}
              className="h-4 w-4 accent-brand-500"
            />
            <span>
              {tr(
                'Widoczny publicznie w sekcji zespołu i na kartach zajęć',
                'Publicly visible in the team section and on activity listings',
              )}
            </span>
          </label>

          {isEditing && !isOwner ? (
            <div className="flex items-center gap-2">
              <label htmlFor="member-status" className="text-xs text-ink-secondary">
                {tr('Status:', 'Status:')}
              </label>
              <select
                id="member-status"
                value={status}
                onChange={(e) => setStatus(e.target.value as OrganizationMemberStatus)}
                className="h-8 rounded-lg border border-line-strong bg-surface px-2.5 text-xs font-medium text-ink"
              >
                <option value="active">{tr('Aktywny', 'Active')}</option>
                <option value="invited">{tr('Zaproszony', 'Invited')}</option>
                <option value="inactive">{tr('Nieaktywny', 'Inactive')}</option>
              </select>
            </div>
          ) : null}
        </div>

        {errorMsg ? (
          <div
            role="alert"
            className="rounded-[var(--radius-control)] border border-danger-600/20 bg-danger-50 px-3.5 py-2.5 text-xs font-medium text-danger-600"
          >
            {errorMsg}
          </div>
        ) : null}
      </form>
    </Modal>
  );
}

export function OrganizationTeamPanel({
  profile,
  team,
  loading,
  onTeamChanged,
  onProfileChanged,
  onNotify,
}: {
  profile: OrganizerProfileDto;
  team: OrganizerMemberListResponse | null;
  loading: boolean;
  onTeamChanged: (updated: OrganizerMemberListResponse) => void;
  onProfileChanged: (updated: OrganizerProfileDto) => void;
  onNotify: (notice: { isError: boolean; message: string }) => void;
}) {
  const { locale, tr } = useLocale();
  const [modalState, setModalState] = useState<{
    open: boolean;
    member: OrganizerMemberDto | null;
  }>({ open: false, member: null });
  const [removeTarget, setRemoveTarget] = useState<OrganizerMemberDto | null>(null);
  const [removing, setRemoving] = useState(false);
  const [upgrading, setUpgrading] = useState(false);

  const accountType = team?.account_type ?? profile.account_type ?? 'individual';
  const myRole = team?.my_role ?? profile.member_role ?? 'owner';
  const canManageTeam = myRole === 'owner' || myRole === 'manager';
  const members = useMemo(() => team?.items ?? [], [team]);

  const summary = useMemo(() => {
    const active = members.filter((m) => m.status === 'active').length;
    const invited = members.filter((m) => m.status === 'invited').length;
    const instructors = members.filter((m) => m.role === 'instructor').length;
    const managers = members.filter((m) => m.role === 'manager' || m.role === 'owner').length;
    return { active, invited, instructors, managers };
  }, [members]);

  const switchToOrganization = async () => {
    if (upgrading) return;
    setUpgrading(true);
    try {
      const payload: OrganizerProfileUpdate = {
        display_name: profile.display_name,
        account_type: 'organization',
        slug: profile.slug,
        tagline: profile.tagline ?? null,
        bio: profile.bio ?? null,
        website_url: profile.website_url ?? null,
        city: profile.city ?? null,
        banner_image_url: profile.banner_image_url ?? null,
        phone: profile.phone ?? null,
        contact_email: profile.contact_email ?? null,
        instagram_url: profile.instagram_url ?? null,
        facebook_url: profile.facebook_url ?? null,
        legal_name: profile.legal_name ?? null,
        tax_id: profile.tax_id ?? null,
        invoice_street: profile.invoice_street ?? null,
        invoice_postal_code: profile.invoice_postal_code ?? null,
        invoice_city: profile.invoice_city ?? null,
        default_cancellation_policy: profile.default_cancellation_policy,
        default_free_cancellation_hours: profile.default_free_cancellation_hours,
        sibling_discount_percent: profile.sibling_discount_percent,
      };
      const updated = await putJson<OrganizerProfileUpdate, OrganizerProfileDto>(
        '/api/v1/organizer/profile',
        payload,
      );
      onProfileChanged(updated);
      if (team) {
        onTeamChanged({ ...team, account_type: 'organization' });
      }
      onNotify({
        isError: false,
        message: tr(
          'Profil został przełączony w tryb Organizacji / Szkoły.',
          'Profile switched to Organization / School mode.',
        ),
      });
    } catch (err) {
      onNotify({ isError: true, message: errorMessage(err) });
    } finally {
      setUpgrading(false);
    }
  };

  const confirmRemove = async () => {
    if (!removeTarget || removing) return;
    setRemoving(true);
    try {
      const updated = await deleteJson<OrganizerMemberListResponse>(
        `/api/v1/organizer/team/${removeTarget.id}`,
      );
      onTeamChanged(updated);
      setRemoveTarget(null);
      onNotify({
        isError: false,
        message: tr('Usunięto członka zespołu.', 'Team member removed.'),
      });
    } catch (err) {
      onNotify({ isError: true, message: errorMessage(err) });
    } finally {
      setRemoving(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="font-display text-2xl font-bold tracking-[-0.025em] text-ink">
              {tr('Organizacja i zespół', 'Organization & team')}
            </h1>
            <Badge tone={accountType === 'organization' ? 'brand' : 'neutral'}>
              {accountTypeLabel(accountType, locale)}
            </Badge>
            <Badge tone={roleTone(myRole)}>
              {tr('Twoja rola:', 'Your role:')} {memberRoleLabel(myRole, locale)}
            </Badge>
          </div>
          <p className="mt-1 text-sm text-ink-secondary">
            {tr(
              'Dodawaj prowadzących i menedżerów, przypisuj ich do grup i terminów oraz zarządzaj uprawnieniami w organizacji.',
              'Add instructors and managers, assign them to groups and sessions, and manage organization permissions.',
            )}
          </p>
        </div>

        {canManageTeam ? (
          <button
            type="button"
            onClick={() => setModalState({ open: true, member: null })}
            className={composeButtonClasses('primary', 'sm', false)}
          >
            <IconPlus className="h-4 w-4" />
            {tr('Dodaj prowadzącego', 'Add team member')}
          </button>
        ) : null}
      </div>

      {accountType === 'individual' && myRole === 'owner' ? (
        <Card
          padding="md"
          className="border-brand-200/80 bg-gradient-to-r from-brand-50/90 via-surface to-surface"
        >
          <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex items-start gap-3">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-brand-500 text-white">
                <IconSparkles className="h-5 w-5" />
              </div>
              <div>
                <p className="font-display text-sm font-bold text-ink">
                  {tr(
                    'Prowadzisz szkołę, klub lub zespół instruktorów?',
                    'Running a school, club, or team of instructors?',
                  )}
                </p>
                <p className="mt-0.5 text-xs leading-relaxed text-ink-secondary">
                  {tr(
                    'Przełącz konto na „Organizacja / Szkoła”, aby wyświetlać odznakę organizacji, pełną kadrę na profilu publicznym i przypisywać prowadzących do grup oraz grafiku.',
                    'Switch to "Organization / School" to display the organization badge, showcase your team publicly, and assign instructors across groups and schedules.',
                  )}
                </p>
              </div>
            </div>
            <button
              type="button"
              disabled={upgrading}
              onClick={() => void switchToOrganization()}
              className={composeButtonClasses('primary', 'sm', false, 'shrink-0')}
            >
              <IconBriefcase className="h-4 w-4" />
              {upgrading
                ? tr('Przełączanie...', 'Switching...')
                : tr('Przełącz na organizację', 'Switch to organization')}
            </button>
          </div>
        </Card>
      ) : null}

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {[
          { label: tr('Członkowie zespołu', 'Team members'), value: members.length },
          { label: tr('Aktywni', 'Active'), value: summary.active },
          { label: tr('Zaproszeni', 'Invited'), value: summary.invited },
          { label: tr('Prowadzący', 'Instructors'), value: summary.instructors },
        ].map((stat) => (
          <Card key={stat.label} padding="sm" className="space-y-1">
            <p className="text-[11px] font-medium text-ink-muted">{stat.label}</p>
            <p className="font-display text-xl font-bold tabular-nums text-ink">
              {stat.value}
            </p>
          </Card>
        ))}
      </div>

      <div className="grid gap-3 md:grid-cols-3">
        {[
          {
            role: 'owner' as const,
            title: tr('Właściciel', 'Owner'),
            desc: tr(
              'Pełne uprawnienia: profil organizacji, rozliczenia, zespół, oferta, karnety i grafik.',
              'Full access: organization profile, billing, team, catalog, passes, and schedule.',
            ),
          },
          {
            role: 'manager' as const,
            title: tr('Menedżer', 'Manager'),
            desc: tr(
              'Tworzenie i edycja zajęć, grup, terminów, karnetów, kodów rabatowych oraz dodawanie prowadzących.',
              'Create & edit activities, groups, sessions, passes, promo codes, and manage instructors.',
            ),
          },
          {
            role: 'instructor' as const,
            title: tr('Prowadzący', 'Instructor'),
            desc: tr(
              'Podgląd grafiku, zarządzanie obecnością na liście zapisów, przekładanie terminów i czaty przypisanych grup.',
              'View schedule, mark attendance on rosters, reschedule sessions, and join assigned group chats.',
            ),
          },
        ].map((info) => (
          <div
            key={info.role}
            className="rounded-xl border border-line bg-surface p-3.5"
          >
            <div className="flex items-center gap-2">
              <Badge tone={roleTone(info.role)}>{info.title}</Badge>
            </div>
            <p className="mt-2 text-xs leading-relaxed text-ink-secondary">{info.desc}</p>
          </div>
        ))}
      </div>

      <Card padding="md" className="space-y-4">
        <div className="flex items-center justify-between gap-2">
          <h2 className="font-display text-base font-bold text-ink">
            {tr('Kadra i uprawnienia', 'Team directory & access')}
          </h2>
          <span className="text-xs text-ink-muted tabular-nums">
            {tr(`${members.length} osób`, `${members.length} members`)}
          </span>
        </div>

        {loading && members.length === 0 ? (
          <div className="space-y-3">
            <div className="h-20 animate-pulse rounded-xl bg-surface-subtle" />
            <div className="h-20 animate-pulse rounded-xl bg-surface-subtle" />
          </div>
        ) : members.length === 0 ? (
          <div className="rounded-xl border border-dashed border-line-strong bg-canvas/60 px-6 py-8 text-center">
            <IconUsers className="mx-auto h-7 w-7 text-ink-muted" />
            <p className="mt-2 text-sm font-medium text-ink">
              {tr('Brak dodanych członków zespołu', 'No team members added yet')}
            </p>
            {canManageTeam ? (
              <button
                type="button"
                onClick={() => setModalState({ open: true, member: null })}
                className={composeButtonClasses('primary', 'sm', false, 'mt-4')}
              >
                <IconPlus className="h-4 w-4" />
                {tr('Dodaj pierwszego prowadzącego', 'Add your first instructor')}
              </button>
            ) : null}
          </div>
        ) : (
          <div className="divide-y divide-line">
            {members.map((m) => (
              <div
                key={m.id}
                className="flex flex-col gap-3 py-4 first:pt-1 last:pb-1 sm:flex-row sm:items-start sm:justify-between"
              >
                <div className="flex min-w-0 items-start gap-3.5">
                  {m.avatar_url ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={m.avatar_url}
                      alt={m.display_name}
                      className="h-12 w-12 shrink-0 rounded-full object-cover ring-2 ring-surface"
                    />
                  ) : (
                    <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-brand-100 font-display text-base font-bold text-brand-700">
                      {initialOf(m.display_name)}
                    </div>
                  )}

                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <p className="font-display text-sm font-bold text-ink">
                        {m.display_name}
                      </p>
                      <Badge tone={roleTone(m.role)}>
                        {memberRoleLabel(m.role, locale)}
                      </Badge>
                      <Badge tone={statusTone(m.status)}>
                        {memberStatusLabel(m.status, locale)}
                      </Badge>
                      {m.is_public ? (
                        <Badge tone="outline">{tr('Publiczny', 'Public')}</Badge>
                      ) : (
                        <Badge tone="neutral">{tr('Ukryty', 'Internal')}</Badge>
                      )}
                      {m.user_id ? (
                        <span
                          title={tr('Połączono z kontem Kursingo', 'Linked to Kursingo account')}
                          className="inline-flex items-center gap-1 text-[11px] font-medium text-success-600"
                        >
                          <IconShieldCheck className="h-3.5 w-3.5" />
                          {tr('Konto połączone', 'Linked')}
                        </span>
                      ) : null}
                    </div>

                    {m.title ? (
                      <p className="text-xs font-medium text-ink-secondary">{m.title}</p>
                    ) : null}

                    {m.bio ? (
                      <p className="line-clamp-2 text-xs leading-relaxed text-ink-muted">
                        {m.bio}
                      </p>
                    ) : null}

                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 pt-0.5 text-[11px] text-ink-muted">
                      {m.email ? (
                        <span className="inline-flex items-center gap-1">
                          <IconMail className="h-3 w-3" />
                          {m.email}
                        </span>
                      ) : null}
                      {m.phone ? (
                        <span className="inline-flex items-center gap-1">
                          <IconPhone className="h-3 w-3" />
                          {m.phone}
                        </span>
                      ) : null}
                      <span className="tabular-nums">
                        {tr(
                          `Grupy: ${m.assigned_groups_count ?? 0} · Nadchodzące terminy: ${m.upcoming_sessions_count ?? 0}`,
                          `Groups: ${m.assigned_groups_count ?? 0} · Upcoming sessions: ${m.upcoming_sessions_count ?? 0}`,
                        )}
                      </span>
                    </div>
                  </div>
                </div>

                {canManageTeam ? (
                  <div className="flex shrink-0 items-center gap-1.5 sm:self-center">
                    <button
                      type="button"
                      onClick={() => setModalState({ open: true, member: m })}
                      className={composeButtonClasses('secondary', 'sm', false, 'h-8 px-2.5 text-xs')}
                    >
                      <IconEdit className="h-3.5 w-3.5" />
                      {tr('Edytuj', 'Edit')}
                    </button>
                    {m.role !== 'owner' ? (
                      <button
                        type="button"
                        onClick={() => setRemoveTarget(m)}
                        className="inline-flex h-8 items-center gap-1 rounded-[var(--radius-control)] px-2.5 text-xs font-medium text-danger-600 transition-colors hover:bg-danger-50 cursor-pointer focus-ring"
                      >
                        <IconTrash className="h-3.5 w-3.5" />
                        {tr('Usuń', 'Remove')}
                      </button>
                    ) : null}
                  </div>
                ) : null}
              </div>
            ))}
          </div>
        )}
      </Card>

      {modalState.open ? (
        <MemberFormModal
          member={modalState.member}
          onSaved={(updated, isEdit) => {
            setModalState({ open: false, member: null });
            onTeamChanged(updated);
            onNotify({
              isError: false,
              message: isEdit
                ? tr('Zapisano dane członka zespołu.', 'Team member updated.')
                : tr('Dodano nowego członka zespołu.', 'New team member added.'),
            });
          }}
          onClose={() => setModalState({ open: false, member: null })}
        />
      ) : null}

      <ConfirmDialog
        open={Boolean(removeTarget)}
        onClose={() => setRemoveTarget(null)}
        onConfirm={() => void confirmRemove()}
        title={tr('Usunąć członka zespołu?', 'Remove team member?')}
        description={
          removeTarget
            ? tr(
                `„${removeTarget.display_name}” straci dostęp do panelu organizacji i zostanie odpięty od przypisanych grup oraz terminów.`,
                `"${removeTarget.display_name}" will lose access to this organization workspace and be unassigned from groups and sessions.`,
              )
            : ''
        }
        confirmLabel={
          removing
            ? tr('Usuwanie...', 'Removing...')
            : tr('Tak, usuń', 'Yes, remove')
        }
        cancelLabel={tr('Anuluj', 'Cancel')}
        tone="danger"
        busy={removing}
      />
    </div>
  );
}
