'use client';

import { useMemo, useRef, useState, type FormEvent } from 'react';

import { Badge } from '@/components/design-system/Badge';
import { composeButtonClasses } from '@/components/design-system/Button';
import { Modal } from '@/components/design-system/Modal';
import {
  IconChevronDown,
  IconPlus,
  IconTrash,
  IconUpload,
} from '@/components/design-system/icons';
import { errorMessage, postJson, putJson, uploadRawImage } from '@/lib/api';
import {
  formatAgeRangeOr,
  formatPriceMinor,
  parsePriceMinorInput,
  priceUnitSuffixPl,
} from '@/lib/format';
import type {
  ActivityUpsertRequest,
  CategorySummary,
  OrganizerActivityDetail,
  PriceUnitDto,
  UploadedImageResponse,
} from '@/lib/types';
import {
  AGE_CATEGORY_PRESETS,
  DELIVERY_OPTIONS,
  INPUT_CLASS,
  LABEL_CLASS,
  PRICE_UNIT_OPTIONS,
  PUBLICATION_OPTIONS,
  SELECT_CLASS,
  TEXTAREA_CLASS,
  activityFormIntoRequest,
  parseAgeCategoryInput,
  type ActivityForm,
} from '@/components/organizer/shared';

type EditorTab = 'basic' | 'content' | 'pricing' | 'groups';

function detectErrorTab(form: ActivityForm, isEditing: boolean): EditorTab | null {
  if (form.title.trim() === '' || Array.from(form.title.trim()).length > 140) {
    return 'basic';
  }
  if (form.categorySlug.trim() === '') return 'basic';
  try {
    parseAgeCategoryInput(form.ageCategory);
  } catch {
    return 'basic';
  }
  if (
    form.summary.trim() === '' ||
    Array.from(form.summary.trim()).length > 280 ||
    form.description.trim() === ''
  ) {
    return 'content';
  }
  try {
    const minor = parsePriceMinorInput(form.priceZloty);
    if (minor < 0) return 'pricing';
  } catch {
    return 'pricing';
  }
  if (!isEditing) {
    for (const g of form.initialGroups) {
      if (g.name.trim() === '' || Number(g.capacity) <= 0) return 'groups';
    }
  }
  return null;
}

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
  const galleryInputRef = useRef<HTMLInputElement>(null);

  const [activeTab, setActiveTab] = useState<EditorTab>('basic');
  const [form, setForm] = useState<ActivityForm>(draft);
  const [nextGroupKey, setNextGroupKey] = useState(
    Math.max(1, ...draft.initialGroups.map((g) => g.key)) + 1,
  );
  const [saving, setSaving] = useState(false);
  const [uploadingCover, setUploadingCover] = useState(false);
  const [uploadingGallery, setUploadingGallery] = useState(false);
  const [draggingCover, setDraggingCover] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const updateField = <K extends keyof ActivityForm>(key: K, value: ActivityForm[K]) => {
    setForm((current) => ({ ...current, [key]: value }));
  };

  const agePreview = useMemo(() => {
    try {
      const { minAge, maxAge } = parseAgeCategoryInput(form.ageCategory);
      return {
        ok: true as const,
        label: formatAgeRangeOr(minAge, maxAge),
      };
    } catch (error) {
      return {
        ok: false as const,
        error: errorMessage(error),
      };
    }
  }, [form.ageCategory]);

  const pricePreview = useMemo(() => {
    if (form.priceZloty.trim() === '') return null;
    try {
      const minor = parsePriceMinorInput(form.priceZloty);
      if (minor < 0) return null;
      return `${formatPriceMinor(minor, 'PLN')} ${priceUnitSuffixPl(form.priceUnit as PriceUnitDto)}`;
    } catch {
      return null;
    }
  }, [form.priceZloty, form.priceUnit]);

  const tabs = useMemo(() => {
    const base: Array<{ id: EditorTab; label: string; badge?: string }> = [
      { id: 'basic', label: 'Podstawowe i wiek' },
      { id: 'content', label: 'Opis i zdjęcie' },
      { id: 'pricing', label: 'Cena', badge: pricePreview ?? undefined },
    ];
    if (!isEditing) {
      base.push({
        id: 'groups',
        label: 'Grupy',
        badge: String(form.initialGroups.length),
      });
    }
    return base;
  }, [isEditing, pricePreview, form.initialGroups.length]);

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

  const uploadGalleryFiles = async (files: FileList | null) => {
    if (!files || files.length === 0 || uploadingGallery) return;
    const remaining = Math.max(0, 10 - form.galleryImages.length);
    if (remaining === 0) {
      setUploadError('Galeria może zawierać maksymalnie 10 zdjęć.');
      return;
    }
    setUploadError(null);
    setUploadingGallery(true);
    try {
      const selected = Array.from(files).slice(0, remaining);
      const urls: string[] = [];
      for (const file of selected) {
        const uploaded = await uploadRawImage<UploadedImageResponse>(
          '/api/v1/organizer/uploads',
          file,
          'Nie udało się przesłać zdjęcia do galerii.',
        );
        urls.push(uploaded.url);
      }
      setForm((current) => ({
        ...current,
        galleryImages: [...current.galleryImages, ...urls].slice(0, 10),
      }));
    } catch (error) {
      setUploadError(errorMessage(error, 'Nie udało się przesłać zdjęcia do galerii.'));
    } finally {
      setUploadingGallery(false);
    }
  };

  const onSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (saving || uploadingCover) return;

    let payload: ActivityUpsertRequest;
    try {
      payload = activityFormIntoRequest(form);
    } catch (error) {
      const errorTab = detectErrorTab(form, isEditing);
      if (errorTab) setActiveTab(errorTab);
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
          : 'Uzupełnij informacje o zajęciach, kategorię wiekową, cenę oraz grupy początkowe.'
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
        className="space-y-6"
      >
        {/* Editor Tabs */}
        <div
          role="tablist"
          aria-label="Sekcje formularza zajęć"
          className="flex flex-wrap gap-1.5 rounded-xl border border-line bg-surface-subtle/60 p-1.5"
        >
          {tabs.map((tab) => {
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setActiveTab(tab.id)}
                className={`inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-xs font-semibold transition-all cursor-pointer focus-ring ${
                  active
                    ? 'bg-brand-500 text-white shadow-xs'
                    : 'text-ink-secondary hover:bg-surface hover:text-ink'
                }`}
              >
                <span>{tab.label}</span>
                {tab.badge ? (
                  <span
                    className={`rounded-full px-1.5 py-0.5 text-[10px] font-semibold tabular-nums ${
                      active
                        ? 'bg-white/20 text-white'
                        : 'bg-brand-100 text-brand-700'
                    }`}
                  >
                    {tab.badge}
                  </span>
                ) : null}
              </button>
            );
          })}
        </div>

        {/* Tab 1: Basic Info, Age Category & Location */}
        {activeTab === 'basic' ? (
          <div className="space-y-6">
            <section className="space-y-4">
              <h3 className="text-xs font-semibold uppercase tracking-[0.08em] text-ink-muted">
                Podstawowe informacje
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
                    placeholder="np. Warsztaty ceramiczne — grupa początkująca"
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
                  <label htmlFor="activity-visibility" className={LABEL_CLASS}>
                    Opublikuj jako
                  </label>
                  <div className="relative">
                    <select
                      id="activity-visibility"
                      value={form.status === 'published' ? 'published' : 'draft'}
                      onChange={(event) => updateField('status', event.target.value)}
                      className={SELECT_CLASS}
                    >
                      {PUBLICATION_OPTIONS.map(([value, label]) => (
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

            {/* Dedicated Age Category Section */}
            <section className="space-y-3 border-t border-line pt-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-xs font-semibold uppercase tracking-[0.08em] text-ink-muted">
                    Kategoria wiekowa
                  </h3>
                  <p className="mt-0.5 text-xs text-ink-secondary">
                    Określ grupę wiekową uczestników zamiast osobnej kategorii ogólnej.
                  </p>
                </div>
                {agePreview.ok ? (
                  <Badge tone="brand">{agePreview.label}</Badge>
                ) : (
                  <Badge tone="warning">Sprawdź format</Badge>
                )}
              </div>

              <div className="flex flex-col gap-1.5">
                <label htmlFor="activity-age-category" className={LABEL_CLASS}>
                  Zakres wieku uczestników
                </label>
                <input
                  id="activity-age-category"
                  type="text"
                  value={form.ageCategory}
                  onChange={(event) => updateField('ageCategory', event.target.value)}
                  placeholder="np. 8-17 lat, 18+, do 12 lat (puste = dla każdego)"
                  className={INPUT_CLASS}
                />
                {!agePreview.ok ? (
                  <p className="text-xs font-medium text-danger-600">{agePreview.error}</p>
                ) : null}
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                <span className="mr-1 text-[11px] font-medium text-ink-muted">
                  Szybki wybór:
                </span>
                {AGE_CATEGORY_PRESETS.map(([presetValue, presetLabel]) => {
                  const selected =
                    form.ageCategory.trim().toLowerCase() === presetValue.toLowerCase();
                  return (
                    <button
                      key={presetLabel}
                      type="button"
                      onClick={() => updateField('ageCategory', presetValue)}
                      className={`rounded-full px-2.5 py-1 text-xs font-medium transition-colors cursor-pointer focus-ring ${
                        selected
                          ? 'bg-brand-500 text-white'
                          : 'border border-line bg-surface text-ink-secondary hover:border-brand-300 hover:text-brand-600'
                      }`}
                    >
                      {presetLabel}
                    </button>
                  );
                })}
              </div>
            </section>

            {/* Location Section */}
            {form.deliveryMode !== 'online' ? (
              <section className="space-y-4 border-t border-line pt-5">
                <h3 className="text-xs font-semibold uppercase tracking-[0.08em] text-ink-muted">
                  Lokalizacja
                </h3>
                <div className="grid gap-4 sm:grid-cols-2">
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
              </section>
            ) : null}
          </div>
        ) : null}

        {/* Tab 2: Descriptions & Cover Image */}
        {activeTab === 'content' ? (
          <div className="space-y-6">
            <section className="space-y-4">
              <h3 className="text-xs font-semibold uppercase tracking-[0.08em] text-ink-muted">
                Opis oferty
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

            <section className="space-y-3 border-t border-line pt-5">
              <h3 className="text-xs font-semibold uppercase tracking-[0.08em] text-ink-muted">
                Zdjęcie okładkowe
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

            <section className="space-y-3 border-t border-line pt-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-xs font-semibold uppercase tracking-[0.08em] text-ink-muted">
                    Galeria zdjęć ({form.galleryImages.length}/10)
                  </h3>
                  <p className="mt-0.5 text-xs text-ink-secondary">
                    Dodatkowe zdjęcia sali, sprzętu lub prac uczestników wyświetlane na stronie oferty.
                  </p>
                </div>
                <input
                  ref={galleryInputRef}
                  type="file"
                  multiple
                  accept="image/jpeg,image/png,image/webp,image/gif"
                  className="sr-only"
                  onChange={(event) => {
                    void uploadGalleryFiles(event.target.files);
                    event.target.value = '';
                  }}
                />
                <button
                  type="button"
                  disabled={uploadingGallery || form.galleryImages.length >= 10}
                  onClick={() => galleryInputRef.current?.click()}
                  className={composeButtonClasses('secondary', 'sm', false)}
                >
                  <IconPlus className="h-4 w-4" />
                  {uploadingGallery ? 'Przesyłanie...' : 'Dodaj zdjęcia'}
                </button>
              </div>

              {form.galleryImages.length > 0 ? (
                <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                  {form.galleryImages.map((url, idx) => (
                    <div
                      key={`${url}-${idx}`}
                      className="group relative overflow-hidden rounded-xl border border-line bg-surface"
                    >
                      <div className="aspect-[4/3] w-full overflow-hidden">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                          src={url}
                          alt={`Zdjęcie w galerii ${idx + 1}`}
                          className="h-full w-full object-cover"
                        />
                      </div>
                      <button
                        type="button"
                        aria-label="Usuń zdjęcie z galerii"
                        onClick={() =>
                          setForm((current) => ({
                            ...current,
                            galleryImages: current.galleryImages.filter((_, i) => i !== idx),
                          }))
                        }
                        className="absolute right-1.5 top-1.5 inline-flex h-7 w-7 items-center justify-center rounded-full bg-surface/90 text-danger-600 shadow-xs transition-colors hover:bg-danger-50 cursor-pointer"
                      >
                        <IconTrash className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="rounded-xl border border-dashed border-line bg-canvas/50 px-4 py-4 text-center text-xs text-ink-muted">
                  Brak dodatkowych zdjęć w galerii.
                </p>
              )}
            </section>
          </div>
        ) : null}

        {/* Tab 3: Dedicated Pricing Tab */}
        {activeTab === 'pricing' ? (
          <section className="space-y-5">
            <div>
              <h3 className="text-xs font-semibold uppercase tracking-[0.08em] text-ink-muted">
                Cennik i okres rozliczeniowy
              </h3>
              <p className="mt-1 text-xs text-ink-secondary">
                Wpisz kwotę w PLN oraz wybierz okres, za który obowiązuje podana cena.
              </p>
            </div>

            <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] sm:items-end">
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

              <span
                aria-hidden="true"
                className="hidden pb-2.5 text-center font-display text-xl font-semibold text-ink-muted sm:block"
              >
                /
              </span>

              <div className="flex flex-col gap-1.5">
                <label htmlFor="activity-price-unit" className={LABEL_CLASS}>
                  Okres / rozliczenie *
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
            </div>

            <div className="space-y-2">
              <p className="text-xs font-medium text-ink-secondary">
                Wybierz okres rozliczeniowy:
              </p>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                {PRICE_UNIT_OPTIONS.map(([value, label]) => {
                  const selected = form.priceUnit === value;
                  return (
                    <button
                      key={value}
                      type="button"
                      onClick={() => updateField('priceUnit', value)}
                      className={`rounded-xl border px-3.5 py-2.5 text-left text-xs font-semibold transition-all cursor-pointer focus-ring ${
                        selected
                          ? 'border-brand-500 bg-brand-50 text-brand-700 shadow-xs dark:bg-brand-500/20 dark:text-brand-800'
                          : 'border-line bg-surface text-ink-secondary hover:border-brand-300 hover:text-ink'
                      }`}
                    >
                      {label}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="rounded-xl border border-line bg-surface-subtle/60 p-4">
              <p className="text-[11px] font-semibold uppercase tracking-[0.06em] text-ink-muted">
                Podgląd ceny w ofercie
              </p>
              <p className="mt-1.5 font-display text-2xl font-bold tracking-tight text-ink tabular-nums">
                {pricePreview ?? `— ${priceUnitSuffixPl(form.priceUnit as PriceUnitDto)}`}
              </p>
            </div>
          </section>
        ) : null}

        {/* Tab 4: Initial Groups (only on create) */}
        {activeTab === 'groups' && !isEditing ? (
          <section className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h3 className="text-xs font-semibold uppercase tracking-[0.08em] text-ink-muted">
                  Grupy początkowe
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
                    {
                      key,
                      name: `Grupa ${form.initialGroups.length + 1}`,
                      capacity: '12',
                      scheduleLabel: '',
                    },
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
