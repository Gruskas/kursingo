'use client';

import { useState, type FormEvent } from 'react';

import { Badge } from '@/components/design-system/Badge';
import { composeButtonClasses } from '@/components/design-system/Button';
import { Card } from '@/components/design-system/Card';
import { ConfirmDialog, Modal } from '@/components/design-system/Modal';
import {
  IconEdit,
  IconPlus,
  IconTrash,
  IconUsers,
} from '@/components/design-system/icons';
import { deleteVoid, errorMessage, postJson, putJson } from '@/lib/api';
import { ageLabelPl, initialOf, participantDisplayName } from '@/lib/format';
import type { ParticipantDto, ParticipantInput } from '@/lib/types';
import {
  MAX_PARTICIPANT_NOTES_LEN,
  MIN_BIRTH_YEAR,
  validateParticipantInput,
} from '@/lib/validation';
import { useLocale } from '@/providers/LocaleProvider';

const INPUT_CLASS =
  'h-11 w-full rounded-[var(--radius-control)] border border-line-strong bg-surface px-3.5 text-sm text-ink placeholder:text-ink-muted shadow-xs transition-colors hover:border-brand-300 focus:border-brand-500 focus-ring';

export function AccountParticipantsTab({
  participants,
  loading,
  error,
  onReload,
  onParticipantsChange,
  onNotify,
}: {
  participants: ParticipantDto[];
  loading: boolean;
  error: string | null;
  onReload: () => void;
  onParticipantsChange: (next: ParticipantDto[]) => void;
  onNotify: (notice: { isError: boolean; message: string }) => void;
}) {
  const { locale, tr } = useLocale();
  const currentYear = new Date().getFullYear();

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<ParticipantDto | null>(null);
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [birthYear, setBirthYear] = useState('');
  const [notes, setNotes] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const [deleteTarget, setDeleteTarget] = useState<ParticipantDto | null>(null);
  const [deleting, setDeleting] = useState(false);

  const openCreate = () => {
    setEditing(null);
    setFirstName('');
    setLastName('');
    setBirthYear('');
    setNotes('');
    setFormError(null);
    setModalOpen(true);
  };

  const openEdit = (participant: ParticipantDto) => {
    setEditing(participant);
    setFirstName(participant.first_name);
    setLastName(participant.last_name ?? '');
    setBirthYear(participant.birth_year ? String(participant.birth_year) : '');
    setNotes(participant.notes ?? '');
    setFormError(null);
    setModalOpen(true);
  };

  const parsedBirthYearPreview = (() => {
    const num = Number(birthYear.trim());
    if (!birthYear.trim() || !Number.isInteger(num)) return null;
    return ageLabelPl(num, currentYear, locale);
  })();

  const onSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (saving) return;

    const trimmedYear = birthYear.trim();
    let parsedYear: number | null = null;
    if (trimmedYear !== '') {
      const value = Number(trimmedYear);
      if (!Number.isInteger(value)) {
        setFormError(
          tr(
            'Rok urodzenia musi być liczbą całkowitą.',
            'Birth year must be a whole number.',
          ),
        );
        return;
      }
      parsedYear = value;
    }

    const input: ParticipantInput = {
      first_name: firstName,
      last_name: lastName.trim() || null,
      birth_year: parsedYear,
      notes: notes.trim() || null,
    };

    const validation = validateParticipantInput(input, currentYear);
    if (!validation.ok) {
      setFormError(validation.error);
      return;
    }

    setFormError(null);
    setSaving(true);
    try {
      if (editing) {
        const updated = await putJson<ParticipantInput, ParticipantDto>(
          `/api/v1/participants/${editing.id}`,
          validation.value,
        );
        onParticipantsChange(
          participants.map((item) => (item.id === updated.id ? updated : item)),
        );
        onNotify({
          isError: false,
          message: tr(
            `Zapisano zmiany dla profilu „${participantDisplayName(updated.first_name, updated.last_name)}”.`,
            `Saved changes for "${participantDisplayName(updated.first_name, updated.last_name)}".`,
          ),
        });
      } else {
        const created = await postJson<ParticipantInput, ParticipantDto>(
          '/api/v1/participants',
          validation.value,
        );
        onParticipantsChange([...participants, created]);
        onNotify({
          isError: false,
          message: tr(
            `Dodano uczestnika „${participantDisplayName(created.first_name, created.last_name)}”.`,
            `Added participant "${participantDisplayName(created.first_name, created.last_name)}".`,
          ),
        });
      }
      setModalOpen(false);
    } catch (err) {
      setFormError(errorMessage(err));
    } finally {
      setSaving(false);
    }
  };

  const confirmDelete = async () => {
    if (!deleteTarget || deleting) return;
    setDeleting(true);
    try {
      await deleteVoid(`/api/v1/participants/${deleteTarget.id}`);
      onParticipantsChange(participants.filter((item) => item.id !== deleteTarget.id));
      onNotify({
        isError: false,
        message: tr(
          `Usunięto profil „${participantDisplayName(deleteTarget.first_name, deleteTarget.last_name)}”.`,
          `Deleted profile "${participantDisplayName(deleteTarget.first_name, deleteTarget.last_name)}".`,
        ),
      });
      setDeleteTarget(null);
    } catch (err) {
      onNotify({ isError: true, message: errorMessage(err) });
      setDeleteTarget(null);
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-[-0.025em] text-ink">
            {tr('Profile uczestników', 'Participant profiles')}
          </h1>
          <p className="mt-1 text-sm text-ink-secondary">
            {tr(
              'Dodaj siebie lub dzieci, aby rezerwować zajęcia jednym kliknięciem bez ponownego wpisywania danych.',
              'Add yourself or your children to book activities in one click without re-entering details.',
            )}
          </p>
        </div>
        <button
          type="button"
          onClick={openCreate}
          className={composeButtonClasses('primary', 'sm', false)}
        >
          <IconPlus className="h-4 w-4" />
          {tr('Dodaj uczestnika', 'Add participant')}
        </button>
      </div>

      {error ? (
        <Card padding="md" className="border-danger-600/20 bg-danger-50/60">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-sm font-medium text-danger-600">{error}</p>
            <button
              type="button"
              onClick={onReload}
              className={composeButtonClasses('secondary', 'sm', false)}
            >
              {tr('Spróbuj ponownie', 'Try again')}
            </button>
          </div>
        </Card>
      ) : loading ? (
        <div className="grid gap-4 sm:grid-cols-2">
          {[1, 2].map((key) => (
            <div
              key={key}
              className="h-36 animate-pulse rounded-[var(--radius-card)] border border-line bg-surface"
            />
          ))}
        </div>
      ) : participants.length === 0 ? (
        <Card padding="lg" className="text-center">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-brand-100 text-brand-600">
            <IconUsers className="h-6 w-6" />
          </div>
          <h2 className="mt-4 font-display text-lg font-semibold text-ink">
            {tr('Brak profili uczestników', 'No participant profiles')}
          </h2>
          <p className="mx-auto mt-1.5 max-w-sm text-sm text-ink-secondary">
            {tr(
              'Dodaj pierwszy profil, aby móc zapisywać się na zajęcia i warsztaty.',
              'Add your first profile to start booking classes and workshops.',
            )}
          </p>
          <div className="mt-5 flex justify-center">
            <button
              type="button"
              onClick={openCreate}
              className={composeButtonClasses('primary', 'md', false)}
            >
              <IconPlus className="h-4 w-4" />
              {tr('Dodaj uczestnika', 'Add participant')}
            </button>
          </div>
        </Card>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2">
          {participants.map((participant) => {
            const fullName = participantDisplayName(
              participant.first_name,
              participant.last_name,
            );
            const age =
              participant.birth_year !== null
                ? ageLabelPl(participant.birth_year, currentYear, locale)
                : null;

            return (
              <div
                key={participant.id}
                className="flex flex-col justify-between rounded-[var(--radius-card)] border border-line bg-surface p-5 shadow-xs transition-all duration-150 hover:border-brand-200 hover:shadow-card"
              >
                <div className="flex items-start gap-3.5">
                  <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-brand-100 font-display text-base font-bold text-brand-700">
                    {initialOf(fullName)}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="truncate font-display text-base font-semibold text-ink">
                        {fullName}
                      </h2>
                      {participant.is_self ? (
                        <Badge tone="brand">{tr('To ja', 'Me')}</Badge>
                      ) : null}
                    </div>
                    <p className="mt-1 text-xs text-ink-secondary">
                      {participant.birth_year
                        ? `${tr('Rocznik', 'Born')} ${participant.birth_year}${age ? ` · ${age}` : ''}`
                        : tr('Nie podano roku urodzenia', 'Birth year not provided')}
                    </p>
                    {participant.notes ? (
                      <p className="mt-2.5 line-clamp-2 rounded-lg bg-surface-subtle/70 px-3 py-2 text-xs leading-relaxed text-ink-secondary">
                        {participant.notes}
                      </p>
                    ) : null}
                  </div>
                </div>

                <div className="mt-4 flex items-center justify-end gap-1.5 border-t border-line pt-3">
                  <button
                    type="button"
                    onClick={() => openEdit(participant)}
                    className={composeButtonClasses('ghost', 'sm', false, 'h-8 px-2.5 text-xs')}
                  >
                    <IconEdit className="h-3.5 w-3.5" />
                    {tr('Edytuj', 'Edit')}
                  </button>
                  {!participant.is_self ? (
                    <button
                      type="button"
                      onClick={() => setDeleteTarget(participant)}
                      className="inline-flex h-8 items-center gap-1.5 rounded-[var(--radius-control)] px-2.5 text-xs font-medium text-danger-600 transition-colors hover:bg-danger-50 focus-ring cursor-pointer"
                    >
                      <IconTrash className="h-3.5 w-3.5" />
                      {tr('Usuń', 'Delete')}
                    </button>
                  ) : null}
                </div>
              </div>
            );
          })}
        </div>
      )}

      <Modal
        open={modalOpen}
        onClose={saving ? () => {} : () => setModalOpen(false)}
        title={
          editing
            ? tr('Edytuj uczestnika', 'Edit participant')
            : tr('Dodaj uczestnika', 'Add participant')
        }
        subtitle={tr(
          'Dane te posłużą organizatorom podczas zapisu na zajęcia.',
          'This information will be shared with organizers when you book an activity.',
        )}
        size="md"
        footer={
          <>
            <button
              type="button"
              disabled={saving}
              onClick={() => setModalOpen(false)}
              className={composeButtonClasses('secondary', 'sm', false)}
            >
              {tr('Anuluj', 'Cancel')}
            </button>
            <button
              type="submit"
              form="participant-modal-form"
              disabled={saving}
              className={composeButtonClasses('primary', 'sm', false)}
            >
              {saving
                ? tr('Zapisywanie...', 'Saving...')
                : editing
                  ? tr('Zapisz zmiany', 'Save changes')
                  : tr('Dodaj profil', 'Add profile')}
            </button>
          </>
        }
      >
        <form id="participant-modal-form" onSubmit={onSubmit} noValidate className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="flex flex-col gap-1.5">
              <label htmlFor="participant-first-name" className="text-xs font-medium text-ink-secondary">
                {tr('Imię *', 'First name *')}
              </label>
              <input
                id="participant-first-name"
                type="text"
                required
                value={firstName}
                onChange={(event) => setFirstName(event.target.value)}
                placeholder={tr('np. Zofia', 'e.g. Sophie')}
                className={INPUT_CLASS}
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <label htmlFor="participant-last-name" className="text-xs font-medium text-ink-secondary">
                {tr('Nazwisko', 'Last name')}
              </label>
              <input
                id="participant-last-name"
                type="text"
                value={lastName}
                onChange={(event) => setLastName(event.target.value)}
                placeholder={tr('np. Kowalska', 'e.g. Smith')}
                className={INPUT_CLASS}
              />
            </div>
          </div>

          <div className="flex flex-col gap-1.5">
            <div className="flex items-center justify-between">
              <label htmlFor="participant-birth-year" className="text-xs font-medium text-ink-secondary">
                {tr('Rok urodzenia', 'Birth year')}
              </label>
              {parsedBirthYearPreview ? (
                <span className="text-xs font-medium text-brand-600">
                  {tr('Wiek:', 'Age:')} {parsedBirthYearPreview}
                </span>
              ) : null}
            </div>
            <input
              id="participant-birth-year"
              type="number"
              min={MIN_BIRTH_YEAR}
              max={currentYear}
              value={birthYear}
              onChange={(event) => setBirthYear(event.target.value)}
              placeholder={tr('np. 2016', 'e.g. 2016')}
              className={INPUT_CLASS}
            />
          </div>

          <div className="flex flex-col gap-1.5">
            <div className="flex items-center justify-between">
              <label htmlFor="participant-notes" className="text-xs font-medium text-ink-secondary">
                {tr('Notatki dla organizatora', 'Notes for organizer')}
              </label>
              <span className="text-[11px] tabular-nums text-ink-muted">
                {Array.from(notes).length}/{MAX_PARTICIPANT_NOTES_LEN}
              </span>
            </div>
            <textarea
              id="participant-notes"
              rows={3}
              value={notes}
              onChange={(event) => setNotes(event.target.value)}
              placeholder={tr(
                'np. alergie, poziom zaawansowania, ważne uwagi',
                'e.g. allergies, skill level, important notes',
              )}
              className="w-full resize-y rounded-[var(--radius-control)] border border-line-strong bg-surface px-3.5 py-2.5 text-sm text-ink placeholder:text-ink-muted shadow-xs transition-colors hover:border-brand-300 focus:border-brand-500 focus-ring"
            />
          </div>

          {formError ? (
            <div
              role="alert"
              className="rounded-[var(--radius-control)] border border-danger-600/20 bg-danger-50 px-3.5 py-2.5 text-xs font-medium text-danger-600"
            >
              {formError}
            </div>
          ) : null}
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        onClose={() => setDeleteTarget(null)}
        onConfirm={() => void confirmDelete()}
        title={tr('Usunąć profil uczestnika?', 'Delete participant profile?')}
        description={
          deleteTarget
            ? tr(
                `Profil „${participantDisplayName(deleteTarget.first_name, deleteTarget.last_name)}” zostanie trwale usunięty. Profile z historią rezerwacji są chronione przed usunięciem.`,
                `The profile "${participantDisplayName(deleteTarget.first_name, deleteTarget.last_name)}" will be permanently deleted. Profiles with booking history are protected from deletion.`,
              )
            : ''
        }
        confirmLabel={
          deleting ? tr('Usuwanie...', 'Deleting...') : tr('Tak, usuń', 'Yes, delete')
        }
        tone="danger"
        busy={deleting}
      />
    </div>
  );
}
