'use client';

import { useRef, useState, type FormEvent } from 'react';

import { composeButtonClasses } from '@/components/design-system/Button';
import { Modal } from '@/components/design-system/Modal';
import {
  IconChevronDown,
  IconPlus,
  IconTrash,
  IconUpload,
} from '@/components/design-system/icons';
import { errorMessage, postJson, putJson, uploadRawImage } from '@/lib/api';
import type {
  ActivityUpsertRequest,
  CategorySummary,
  OrganizerActivityDetail,
  UploadedImageResponse,
} from '@/lib/types';
import {
  ACTIVITY_STATUS_OPTIONS,
  DELIVERY_OPTIONS,
  INPUT_CLASS,
  LABEL_CLASS,
  PRICE_UNIT_OPTIONS,
  SELECT_CLASS,
  TEXTAREA_CLASS,
  activityFormIntoRequest,
  type ActivityForm,
} from '@/components/organizer/shared';

export function ActivityEditor({
  draft,
  categories,
  onSaved,
  onCancel,
}: {
  draft: ActivityForm;
  categories: CategorySummary[];
  onSaved: (detail: OrganizerActivityDetail) => void;
  onCancel: () => void;
}) {
  const isEditing = draft.id !== null;
  const editingId = draft.id;
  const coverInputRef = useRef<HTMLInputElement>(null);

  const [form, setForm] = useState<ActivityForm>(draft);
  const [nextGroupKey, setNextGroupKey] = useState(
    Math.max(1, ...draft.initialGroups.map((g) => g.key)) + 1,
  );
  const [saving, setSaving] = useState(false);
  const [uploadingCover, setUploadingCover] = useState(false);
  const [draggingCover, setDraggingCover] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const updateField = <K extends keyof ActivityForm>(key: K, value: ActivityForm[K]) => {
    setForm((current) => ({ ...current, [key]: value }));
  };

  const uploadCover = async (file: File | undefined | null) => {
    if (!file || uploadingCover) return;
    setUploadError(null);
    setUploadingCover(true);
    try {
      const uploaded = await uploadRawImage<UploadedImageResponse>(
        '/api/v1/organizer/uploads',
        file,
        'Nie udało się przesłać zdjęcia. Spróbuj ponownie.',
      );
      updateField('coverImageUrl', uploaded.url);
    } catch (error) {
      setUploadError(errorMessage(error, 'Nie udało się przesłać zdjęcia. Spróbuj ponownie.'));
    } finally {
      setUploadingCover(false);
    }
  };

  const onSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (saving || uploadingCover) return;

    let payload: ActivityUpsertRequest;
    try {
      payload = activityFormIntoRequest(form);
    } catch (error) {
      setErrorMsg(errorMessage(error));
      return;
    }

    setErrorMsg(null);
    setSaving(true);
    try {
      const detail = editingId
        ? await putJson<ActivityUpsertRequest, OrganizerActivityDetail>(
            `/api/v1/organizer/activities/${editingId}`,
            payload,
          )
        : await postJson<ActivityUpsertRequest, OrganizerActivityDetail>(
            '/api/v1/organizer/activities',
            payload,
          );
      onSaved(detail);
    } catch (error) {
      setErrorMsg(errorMessage(error));
    } finally {
      setSaving(false);
    }
  };

  const summaryLength = Array.from(form.summary).length;

  return (
    <Modal
      open
      onClose={saving ? () => {} : onCancel}
      title={isEditing ? 'Edytuj zajęcia' : 'Nowe zajęcia'}
      subtitle={
        isEditing
          ? 'Zaktualizuj ofertę — zmiany będą natychmiast widoczne dla uczestników.'
          : 'Uzupełnij podstawowe informacje, cenę oraz grupy początkowe.'
      }
      size="xl"
      footer={
        <>
          <button
            type="button"
            disabled={saving}
            onClick={onCancel}
            className={composeButtonClasses('secondary', 'sm', false)}
          >
            Anuluj
          </button>
          <button
            type="submit"
            form="activity-editor-modal-form"
            disabled={saving || uploadingCover}
            className={composeButtonClasses('primary', 'sm', false)}
          >
            {saving
              ? 'Zapisywanie...'
              : isEditing
                ? 'Zapisz zmiany'
                : 'Utwórz zajęcia'}
          </button>
        </>
      }
    >
      <form
        id="activity-editor-modal-form"
        onSubmit={onSubmit}
        noValidate
        className="space-y-7"
      >
        {/* Section 1: Basic Info */}
        <section className="space-y-4">
          <h3 className="text-xs font-semibold uppercase tracking-[0.08em] text-ink-muted">
            1. Podstawowe informacje
          </h3>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="flex flex-col gap-1.5 sm:col-span-2">
              <label htmlFor="activity-title" className={LABEL_CLASS}>
                Tytuł zajęć *
              </label>
              <input
                id="activity-title"
                type="text"
                required
                value={form.title}
                onChange={(event) => updateField('title', event.target.value)}
                placeholder="np. Ceramika dla dzieci — grupa początkująca"
                className={INPUT_CLASS}
              />
            </div>

            <div className="flex flex-col gap-1.5">
              <label htmlFor="activity-category" className={LABEL_CLASS}>
                Kategoria *
              </label>
              <div className="relative">
                <select
                  id="activity-category"
                  value={form.categorySlug}
                  onChange={(event) => updateField('categorySlug', event.target.value)}
                  className={SELECT_CLASS}
                >
                  {categories.map((cat) => (
                    <option key={cat.slug} value={cat.slug}>
                      {cat.name}
                    </option>
                  ))}
                </select>
                <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-ink-muted">
                  <IconChevronDown className="h-4 w-4" />
                </span>
              </div>
            </div>

            <div className="flex flex-col gap-1.5">
              <label htmlFor="activity-delivery" className={LABEL_CLASS}>
                Forma realizacji *
              </label>
              <div className="relative">
                <select
                  id="activity-delivery"
                  value={form.deliveryMode}
                  onChange={(event) => updateField('deliveryMode', event.target.value)}
                  className={SELECT_CLASS}
                >
                  {DELIVERY_OPTIONS.map(([value, label]) => (
                    <option key={value} value={value}>
                      {label}
                    </option>
                  ))}
                </select>
                <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-ink-muted">
                  <IconChevronDown className="h-4 w-4" />
                </span>
              </div>
            </div>

            <div className="flex flex-col gap-1.5">
              <label htmlFor="activity-status" className={LABEL_CLASS}>
                Status publikacji
              </label>
              <div className="relative">
                <select
                  id="activity-status"
                  value={form.status}
                  onChange={(event) => updateField('status', event.target.value)}
                  className={SELECT_CLASS}
                >
                  {ACTIVITY_STATUS_OPTIONS.map(([value, label]) => (
                    <option key={value} value={value}>
                      {label}
                    </option>
                  ))}
                </select>
                <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-ink-muted">
                  <IconChevronDown className="h-4 w-4" />
                </span>
              </div>
            </div>

            <div className="flex flex-col gap-1.5">
              <label htmlFor="activity-slug" className={LABEL_CLASS}>
                Adres URL / slug (opcjonalnie)
              </label>
              <input
                id="activity-slug"
                type="text"
                value={form.slug}
                onChange={(event) => updateField('slug', event.target.value)}
                placeholder="generowany automatycznie z tytułu"
                className={INPUT_CLASS}
              />
            </div>
          </div>
        </section>

        {/* Section 2: Descriptions */}
        <section className="space-y-4 border-t border-line pt-6">
          <h3 className="text-xs font-semibold uppercase tracking-[0.08em] text-ink-muted">
            2. Opis oferty
          </h3>
          <div className="space-y-4">
            <div className="flex flex-col gap-1.5">
              <div className="flex items-center justify-between">
                <label htmlFor="activity-summary" className={LABEL_CLASS}>
                  Krótki opis na liście *
                </label>
                <span
                  className={`text-[11px] tabular-nums ${
                    summaryLength > 280 ? 'font-semibold text-danger-600' : 'text-ink-muted'
                  }`}
                >
                  {summaryLength}/280
                </span>
              </div>
              <textarea
                id="activity-summary"
                rows={2}
                required
                value={form.summary}
                onChange={(event) => updateField('summary', event.target.value)}
                placeholder="Jedno lub dwa zdania, które zachęcą uczestników na liście wyników."
                className={TEXTAREA_CLASS}
              />
            </div>

            <div className="flex flex-col gap-1.5">
              <label htmlFor="activity-description" className={LABEL_CLASS}>
                Pełny opis zajęć *
              </label>
              <textarea
                id="activity-description"
                rows={5}
                required
                value={form.description}
                onChange={(event) => updateField('description', event.target.value)}
                placeholder="Program zajęć, dla kogo są przeznaczone, czego uczestnik się nauczy i co zabrać."
                className={TEXTAREA_CLASS}
              />
            </div>
          </div>
        </section>

        {/* Section 3: Cover Image */}
        <section className="space-y-3 border-t border-line pt-6">
          <h3 className="text-xs font-semibold uppercase tracking-[0.08em] text-ink-muted">
            3. Zdjęcie okładkowe
          </h3>
          <input
            ref={coverInputRef}
            type="file"
            accept="image/jpeg,image/png,image/webp,image/gif"
            className="sr-only"
            onChange={(event) => {
              const file = event.target.files?.[0];
              event.target.value = '';
              void uploadCover(file);
            }}
          />

          <div
            onDragOver={(event) => {
              event.preventDefault();
              setDraggingCover(true);
            }}
            onDragLeave={() => setDraggingCover(false)}
            onDrop={(event) => {
              event.preventDefault();
              setDraggingCover(false);
              void uploadCover(event.dataTransfer.files?.[0]);
            }}
            className={`rounded-2xl border border-dashed p-4 transition-colors ${
              draggingCover
                ? 'border-brand-500 bg-brand-50/70'
                : 'border-line-strong bg-surface-subtle/40'
            }`}
          >
            {form.coverImageUrl ? (
              <div className="flex flex-col gap-4 sm:flex-row sm:items-center">
                <div className="aspect-[16/9] w-full overflow-hidden rounded-xl border border-line bg-surface sm:w-52 sm:shrink-0">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={form.coverImageUrl}
                    alt="Podgląd okładki"
                    className="h-full w-full object-cover"
                  />
                </div>
                <div className="flex flex-1 flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={uploadingCover}
                    onClick={() => coverInputRef.current?.click()}
                    className={composeButtonClasses('secondary', 'sm', false)}
                  >
                    <IconUpload className="h-4 w-4" />
                    {uploadingCover ? 'Przesyłanie...' : 'Zmień okładkę'}
                  </button>
                  <button
                    type="button"
                    onClick={() => updateField('coverImageUrl', '')}
                    className="inline-flex h-9 items-center gap-1.5 rounded-[var(--radius-control)] px-3 text-sm font-medium text-danger-600 transition-colors hover:bg-danger-50 cursor-pointer"
                  >
                    <IconTrash className="h-4 w-4" />
                    Usuń
                  </button>
                </div>
              </div>
            ) : (
              <div className="flex flex-col items-center justify-center py-4 text-center">
                <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-brand-100 text-brand-600">
                  <IconUpload className="h-5 w-5" />
                </div>
                <p className="mt-2.5 text-sm font-medium text-ink">
                  Przeciągnij zdjęcie tutaj lub wybierz plik
                </p>
                <p className="mt-0.5 text-xs text-ink-muted">
                  JPG, PNG, WebP lub GIF (maks. 5 MB), rekomendowane proporcje 16:9
                </p>
                <button
                  type="button"
                  disabled={uploadingCover}
                  onClick={() => coverInputRef.current?.click()}
                  className={composeButtonClasses('secondary', 'sm', false, 'mt-3')}
                >
                  {uploadingCover ? 'Przesyłanie...' : 'Wybierz zdjęcie'}
                </button>
              </div>
            )}
          </div>

          {uploadError ? (
            <p role="alert" className="text-xs font-medium text-danger-600">
              {uploadError}
            </p>
          ) : null}
        </section>

        {/* Section 4: Pricing, Age, Location */}
        <section className="space-y-4 border-t border-line pt-6">
          <h3 className="text-xs font-semibold uppercase tracking-[0.08em] text-ink-muted">
            4. Cena, wiek i lokalizacja
          </h3>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div className="flex flex-col gap-1.5">
              <label htmlFor="activity-price" className={LABEL_CLASS}>
                Cena (PLN) *
              </label>
              <input
                id="activity-price"
                type="text"
                inputMode="decimal"
                required
                value={form.priceZloty}
                onChange={(event) => updateField('priceZloty', event.target.value)}
                placeholder="np. 95 lub 95,50"
                className={INPUT_CLASS}
              />
            </div>

            <div className="flex flex-col gap-1.5">
              <label htmlFor="activity-price-unit" className={LABEL_CLASS}>
                Jednostka ceny
              </label>
              <div className="relative">
                <select
                  id="activity-price-unit"
                  value={form.priceUnit}
                  onChange={(event) => updateField('priceUnit', event.target.value)}
                  className={SELECT_CLASS}
                >
                  {PRICE_UNIT_OPTIONS.map(([value, label]) => (
                    <option key={value} value={value}>
                      {label}
                    </option>
                  ))}
                </select>
                <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-ink-muted">
                  <IconChevronDown className="h-4 w-4" />
                </span>
              </div>
            </div>

            <div className="flex flex-col gap-1.5">
              <label htmlFor="activity-min-age" className={LABEL_CLASS}>
                Wiek od (lata)
              </label>
              <input
                id="activity-min-age"
                type="number"
                min={0}
                max={120}
                value={form.minAge}
                onChange={(event) => updateField('minAge', event.target.value)}
                placeholder="np. 7"
                className={INPUT_CLASS}
              />
            </div>

            <div className="flex flex-col gap-1.5">
              <label htmlFor="activity-max-age" className={LABEL_CLASS}>
                Wiek do (lata)
              </label>
              <input
                id="activity-max-age"
                type="number"
                min={0}
                max={120}
                value={form.maxAge}
                onChange={(event) => updateField('maxAge', event.target.value)}
                placeholder="np. 14"
                className={INPUT_CLASS}
              />
            </div>
          </div>

          {form.deliveryMode !== 'online' ? (
            <div className="grid gap-4 sm:grid-cols-3">
              <div className="flex flex-col gap-1.5">
                <label htmlFor="activity-city" className={LABEL_CLASS}>
                  Miasto
                </label>
                <input
                  id="activity-city"
                  type="text"
                  value={form.city}
                  onChange={(event) => updateField('city', event.target.value)}
                  placeholder="np. Warszawa"
                  className={INPUT_CLASS}
                />
              </div>
              <div className="flex flex-col gap-1.5">
                <label htmlFor="activity-district" className={LABEL_CLASS}>
                  Dzielnica
                </label>
                <input
                  id="activity-district"
                  type="text"
                  value={form.district}
                  onChange={(event) => updateField('district', event.target.value)}
                  placeholder="np. Mokotów"
                  className={INPUT_CLASS}
                />
              </div>
              <div className="flex flex-col gap-1.5">
                <label htmlFor="activity-address" className={LABEL_CLASS}>
                  Adres
                </label>
                <input
                  id="activity-address"
                  type="text"
                  value={form.addressLine}
                  onChange={(event) => updateField('addressLine', event.target.value)}
                  placeholder="np. ul. Kwiatowa 12"
                  className={INPUT_CLASS}
                />
              </div>
            </div>
          ) : null}
        </section>

        {/* Section 5: Initial Groups (only on create) */}
        {!isEditing ? (
          <section className="space-y-3 border-t border-line pt-6">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h3 className="text-xs font-semibold uppercase tracking-[0.08em] text-ink-muted">
                  5. Grupy początkowe
                </h3>
                <p className="mt-0.5 text-xs text-ink-secondary">
                  Każda grupa otrzyma własny czat grupowy i harmonogram terminów.
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  const key = nextGroupKey;
                  setNextGroupKey((v) => v + 1);
                  updateField('initialGroups', [
                    ...form.initialGroups,
                    { key, name: `Grupa ${form.initialGroups.length + 1}`, capacity: '12', scheduleLabel: '' },
                  ]);
                }}
                className={composeButtonClasses('soft', 'sm', false, 'h-8 px-3 text-xs')}
              >
                <IconPlus className="h-3.5 w-3.5" />
                Dodaj grupę
              </button>
            </div>

            <div className="space-y-2.5">
              {form.initialGroups.map((group, idx) => (
                <div
                  key={group.key}
                  className="grid gap-3 rounded-xl border border-line bg-surface-subtle/50 p-3.5 sm:grid-cols-[1.2fr_0.5fr_1.2fr_auto] sm:items-end"
                >
                  <div className="flex flex-col gap-1">
                    <label
                      htmlFor={`initial-group-name-${group.key}`}
                      className={LABEL_CLASS}
                    >
                      Nazwa grupy #{idx + 1} *
                    </label>
                    <input
                      id={`initial-group-name-${group.key}`}
                      type="text"
                      value={group.name}
                      onChange={(event) => {
                        const next = form.initialGroups.map((g) =>
                          g.key === group.key ? { ...g, name: event.target.value } : g,
                        );
                        updateField('initialGroups', next);
                      }}
                      placeholder="np. Grupa początkująca"
                      className={INPUT_CLASS}
                    />
                  </div>
                  <div className="flex flex-col gap-1">
                    <label
                      htmlFor={`initial-group-cap-${group.key}`}
                      className={LABEL_CLASS}
                    >
                      Miejsca *
                    </label>
                    <input
                      id={`initial-group-cap-${group.key}`}
                      type="number"
                      min={1}
                      max={10000}
                      value={group.capacity}
                      onChange={(event) => {
                        const next = form.initialGroups.map((g) =>
                          g.key === group.key ? { ...g, capacity: event.target.value } : g,
                        );
                        updateField('initialGroups', next);
                      }}
                      placeholder="12"
                      className={INPUT_CLASS}
                    />
                  </div>
                  <div className="flex flex-col gap-1">
                    <label
                      htmlFor={`initial-group-sched-${group.key}`}
                      className={LABEL_CLASS}
                    >
                      Harmonogram
                    </label>
                    <input
                      id={`initial-group-sched-${group.key}`}
                      type="text"
                      value={group.scheduleLabel}
                      onChange={(event) => {
                        const next = form.initialGroups.map((g) =>
                          g.key === group.key
                            ? { ...g, scheduleLabel: event.target.value }
                            : g,
                        );
                        updateField('initialGroups', next);
                      }}
                      placeholder="np. Wt. i czw., 17:00"
                      className={INPUT_CLASS}
                    />
                  </div>
                  <button
                    type="button"
                    aria-label="Usuń grupę"
                    onClick={() =>
                      updateField(
                        'initialGroups',
                        form.initialGroups.filter((g) => g.key !== group.key),
                      )
                    }
                    className="inline-flex h-11 w-11 items-center justify-center rounded-[var(--radius-control)] border border-line bg-surface text-ink-muted transition-colors hover:border-danger-600/30 hover:bg-danger-50 hover:text-danger-600 focus-ring cursor-pointer"
                  >
                    <IconTrash className="h-4 w-4" />
                  </button>
                </div>
              ))}
            </div>
          </section>
        ) : null}

        {errorMsg ? (
          <div
            role="alert"
            className="rounded-[var(--radius-control)] border border-danger-600/20 bg-danger-50 px-4 py-3 text-sm font-medium text-danger-600"
          >
            {errorMsg}
          </div>
        ) : null}
      </form>
    </Modal>
  );
}
