'use client';

import { useMemo, useRef, useState, type FormEvent } from 'react';
import dynamic from 'next/dynamic';

import { Badge } from '@/components/design-system/Badge';
import { composeButtonClasses } from '@/components/design-system/Button';
import { Modal } from '@/components/design-system/Modal';
import {
  IconChevronDown,
  IconMapPin,
  IconPlus,
  IconTrash,
  IconUpload,
  IconX,
} from '@/components/design-system/icons';
import { errorMessage, postJson, putJson, uploadRawImage } from '@/lib/api';
import {
  formatAgeRangeOr,
  formatPriceMinor,
  parsePriceMinorInput,
  priceUnitSuffixPl,
} from '@/lib/format';
import { activityLanguageLabel, translateCategoryName } from '@/lib/i18n';
import type {
  ActivityTranslationDto,
  ActivityUpsertRequest,
  CancellationPolicyDto,
  CategorySummary,
  OrganizerActivityDetail,
  PriceUnitDto,
  UploadedImageResponse,
} from '@/lib/types';
import {
  INPUT_CLASS,
  LABEL_CLASS,
  SELECT_CLASS,
  TEXTAREA_CLASS,
  activityFormIntoRequest,
  getAgeCategoryPresets,
  getCancellationPolicyOptions,
  getDeliveryOptions,
  getPriceUnitOptions,
  getPublicationOptions,
  getScheduleTypeOptions,
  parseAgeCategoryInput,
  slugifyInput,
  type ActivityForm,
} from '@/components/organizer/shared';
import { useLocale } from '@/providers/LocaleProvider';

const LocationPinPicker = dynamic(
  () => import('@/components/LocationPinPicker').then((m) => m.LocationPinPicker),
  { ssr: false },
);

type EditorTab = 'basic' | 'content' | 'pricing' | 'groups';

function detectErrorTarget(
  form: ActivityForm,
  isEditing: boolean,
): { tab: EditorTab; lang: string } | null {
  if (form.title.trim() === '' || Array.from(form.title.trim()).length > 140) {
    return { tab: 'basic', lang: form.locale };
  }
  if (form.categorySlug.trim() === '') return { tab: 'basic', lang: form.locale };
  try {
    parseAgeCategoryInput(form.ageCategory);
  } catch {
    return { tab: 'basic', lang: form.locale };
  }
  if (
    form.summary.trim() === '' ||
    Array.from(form.summary.trim()).length > 280 ||
    form.description.trim() === ''
  ) {
    return { tab: 'content', lang: form.locale };
  }
  try {
    const minor = parsePriceMinorInput(form.priceZloty);
    if (minor < 0) return { tab: 'pricing', lang: form.locale };
  } catch {
    return { tab: 'pricing', lang: form.locale };
  }
  if (!isEditing) {
    for (const g of form.initialGroups) {
      if (g.name.trim() === '' || Number(g.capacity) <= 0) {
        return { tab: 'groups', lang: form.locale };
      }
    }
  }
  for (const t of form.translations) {
    if (t.title.trim() === '' || Array.from(t.title.trim()).length > 140) {
      return { tab: 'basic', lang: t.locale };
    }
    if (
      t.summary.trim() === '' ||
      Array.from(t.summary.trim()).length > 280 ||
      t.description.trim() === ''
    ) {
      return { tab: 'content', lang: t.locale };
    }
  }
  return null;
}

function isTranslationComplete(t: ActivityTranslationDto): boolean {
  return (
    t.title.trim().length > 0 &&
    Array.from(t.title.trim()).length <= 140 &&
    t.summary.trim().length > 0 &&
    Array.from(t.summary.trim()).length <= 280 &&
    t.description.trim().length > 0
  );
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
  const { locale, tr } = useLocale();
  const isEditing = draft.id !== null;
  const editingId = draft.id;
  const coverInputRef = useRef<HTMLInputElement>(null);
  const galleryInputRef = useRef<HTMLInputElement>(null);

  const deliveryOptions = getDeliveryOptions(locale);
  const scheduleTypeOptions = getScheduleTypeOptions(locale);
  const priceUnitOptions = getPriceUnitOptions(locale);
  const ageCategoryPresets = getAgeCategoryPresets(locale);
  const publicationOptions = getPublicationOptions(locale);
  const cancellationPolicyOptions = getCancellationPolicyOptions(locale);

  const [activeTab, setActiveTab] = useState<EditorTab>('basic');
  const [form, setForm] = useState<ActivityForm>(draft);
  const [activeLang, setActiveLang] = useState<string>(draft.locale || 'pl');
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

  const primaryLocale = form.locale === 'en' ? 'en' : 'pl';
  const secondaryLocale = primaryLocale === 'pl' ? 'en' : 'pl';

  const secondaryTranslation = useMemo(
    () => form.translations.find((t) => t.locale === secondaryLocale) ?? null,
    [form.translations, secondaryLocale],
  );

  const activeTranslation = useMemo(
    () =>
      activeLang === primaryLocale
        ? null
        : (form.translations.find((t) => t.locale === activeLang) ?? null),
    [activeLang, primaryLocale, form.translations],
  );

  const addSecondLanguage = () => {
    if (!secondaryTranslation) {
      setForm((current) => ({
        ...current,
        translations: [
          ...current.translations,
          { locale: secondaryLocale, title: '', summary: '', description: '' },
        ],
      }));
    }
    setActiveLang(secondaryLocale);
    setErrorMsg(null);
  };

  const removeSecondLanguage = () => {
    setForm((current) => ({
      ...current,
      translations: current.translations.filter((t) => t.locale !== secondaryLocale),
    }));
    if (activeLang === secondaryLocale) {
      setActiveLang(primaryLocale);
    }
  };

  const updateTranslationField = (
    code: string,
    field: 'title' | 'summary' | 'description',
    value: string,
  ) => {
    setForm((current) => ({
      ...current,
      translations: current.translations.map((t) =>
        t.locale === code ? { ...t, [field]: value } : t,
      ),
    }));
  };

  const agePreview = useMemo(() => {
    try {
      const { minAge, maxAge } = parseAgeCategoryInput(form.ageCategory, locale);
      return {
        ok: true as const,
        label: formatAgeRangeOr(minAge, maxAge, locale),
      };
    } catch (error) {
      return {
        ok: false as const,
        error: errorMessage(error),
      };
    }
  }, [form.ageCategory, locale]);

  const pricePreview = useMemo(() => {
    if (form.priceZloty.trim() === '') return null;
    try {
      const minor = parsePriceMinorInput(form.priceZloty, locale);
      if (minor < 0) return null;
      return `${formatPriceMinor(minor, 'PLN', locale)} ${priceUnitSuffixPl(form.priceUnit as PriceUnitDto, locale)}`;
    } catch {
      return null;
    }
  }, [form.priceZloty, form.priceUnit, locale]);

  const tabs = useMemo(() => {
    const base: Array<{ id: EditorTab; label: string; badge?: string }> = [
      { id: 'basic', label: tr('Podstawowe', 'Basic') },
      { id: 'content', label: tr('Opis i zdjęcie', 'Description & photos') },
      { id: 'pricing', label: tr('Cena', 'Pricing'), badge: pricePreview ?? undefined },
    ];
    if (!isEditing) {
      base.push({
        id: 'groups',
        label: tr('Grupy', 'Groups'),
        badge: String(form.initialGroups.length),
      });
    }
    return base;
  }, [isEditing, pricePreview, form.initialGroups.length, tr]);

  const uploadCover = async (file: File | undefined | null) => {
    if (!file || uploadingCover) return;
    setUploadError(null);
    setUploadingCover(true);
    const fallbackErr = tr(
      'Nie udało się przesłać zdjęcia. Spróbuj ponownie.',
      'Failed to upload image. Please try again.',
    );
    try {
      const uploaded = await uploadRawImage<UploadedImageResponse>(
        '/api/v1/organizer/uploads',
        file,
        fallbackErr,
      );
      updateField('coverImageUrl', uploaded.url);
    } catch (error) {
      setUploadError(errorMessage(error, fallbackErr));
    } finally {
      setUploadingCover(false);
    }
  };

  const uploadGalleryFiles = async (files: FileList | null) => {
    if (!files || files.length === 0 || uploadingGallery) return;
    const remaining = Math.max(0, 10 - form.galleryImages.length);
    if (remaining === 0) {
      setUploadError(
        tr(
          'Galeria może zawierać maksymalnie 10 zdjęć.',
          'The gallery can contain at most 10 images.',
        ),
      );
      return;
    }
    setUploadError(null);
    setUploadingGallery(true);
    const fallbackErr = tr(
      'Nie udało się przesłać zdjęcia do galerii.',
      'Failed to upload gallery image.',
    );
    try {
      const selected = Array.from(files).slice(0, remaining);
      const urls: string[] = [];
      for (const file of selected) {
        const uploaded = await uploadRawImage<UploadedImageResponse>(
          '/api/v1/organizer/uploads',
          file,
          fallbackErr,
        );
        urls.push(uploaded.url);
      }
      setForm((current) => ({
        ...current,
        galleryImages: [...current.galleryImages, ...urls].slice(0, 10),
      }));
    } catch (error) {
      setUploadError(errorMessage(error, fallbackErr));
    } finally {
      setUploadingGallery(false);
    }
  };

  const onSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (saving || uploadingCover) return;

    let payload: ActivityUpsertRequest;
    try {
      payload = activityFormIntoRequest(form, locale);
    } catch (error) {
      const target = detectErrorTarget(form, isEditing);
      if (target) {
        setActiveTab(target.tab);
        setActiveLang(target.lang);
      }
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

  const activeTitle = activeTranslation ? activeTranslation.title : form.title;
  const activeSummary = activeTranslation ? activeTranslation.summary : form.summary;
  const activeDescription = activeTranslation
    ? activeTranslation.description
    : form.description;
  const summaryLength = Array.from(activeSummary).length;
  const activeLangCode = activeLang.toUpperCase();
  const hasSecondLang = secondaryTranslation !== null;

  return (
    <Modal
      open
      onClose={saving ? () => {} : onCancel}
      title={isEditing ? tr('Edytuj zajęcia', 'Edit activity') : tr('Nowe zajęcia', 'New activity')}
      subtitle={
        isEditing
          ? tr(
              'Zaktualizuj ofertę — zmiany będą natychmiast widoczne dla uczestników.',
              'Update your listing — changes will be visible to participants immediately.',
            )
          : tr(
              'Uzupełnij informacje o zajęciach, kategorię wiekową, cenę oraz grupy początkowe.',
              'Fill in activity details, age category, pricing, and initial groups.',
            )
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
            {tr('Anuluj', 'Cancel')}
          </button>
          <button
            type="submit"
            form="activity-editor-modal-form"
            disabled={saving || uploadingCover}
            className={composeButtonClasses('primary', 'sm', false)}
          >
            {saving
              ? tr('Zapisywanie...', 'Saving...')
              : isEditing
                ? tr('Zapisz zmiany', 'Save changes')
                : tr('Utwórz zajęcia', 'Create activity')}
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
        {/* Editor Tabs + compact PL / EN switcher */}
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line bg-surface-subtle/60 p-1.5">
          <div
            role="tablist"
            aria-label={tr('Sekcje formularza zajęć', 'Activity form sections')}
            className="flex flex-wrap gap-1.5"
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

          <div
            role="group"
            aria-label={tr('Język treści oferty', 'Listing content language')}
            className="inline-flex items-center gap-1 rounded-lg border border-line bg-surface p-0.5"
          >
            <button
              type="button"
              onClick={() => setActiveLang(primaryLocale)}
              className={`rounded-md px-2.5 py-1 text-xs font-semibold uppercase transition-colors cursor-pointer focus-ring ${
                activeLang === primaryLocale
                  ? 'bg-brand-500 text-white shadow-xs'
                  : 'text-ink-secondary hover:text-ink'
              }`}
            >
              {primaryLocale.toUpperCase()}
            </button>

            {secondaryTranslation ? (
              <div
                className={`inline-flex items-center rounded-md transition-colors ${
                  activeLang === secondaryLocale
                    ? 'bg-brand-500 text-white shadow-xs'
                    : 'text-ink-secondary hover:text-ink'
                }`}
              >
                <button
                  type="button"
                  onClick={() => setActiveLang(secondaryLocale)}
                  className="inline-flex items-center gap-1.5 py-1 pl-2.5 pr-1 text-xs font-semibold uppercase cursor-pointer focus-ring rounded-l-md"
                >
                  <span
                    className={`h-1.5 w-1.5 rounded-full ${
                      isTranslationComplete(secondaryTranslation)
                        ? activeLang === secondaryLocale
                          ? 'bg-emerald-200'
                          : 'bg-emerald-500'
                        : activeLang === secondaryLocale
                          ? 'bg-amber-200'
                          : 'bg-amber-500'
                    }`}
                    title={
                      isTranslationComplete(secondaryTranslation)
                        ? tr('Tłumaczenie kompletne', 'Translation complete')
                        : tr('Uzupełnij tytuł i opis', 'Complete title and description')
                    }
                  />
                  <span>{secondaryLocale.toUpperCase()}</span>
                </button>
                <button
                  type="button"
                  onClick={removeSecondLanguage}
                  aria-label={tr(
                    `Usuń wersję ${secondaryLocale.toUpperCase()}`,
                    `Remove ${secondaryLocale.toUpperCase()} version`,
                  )}
                  title={tr(
                    `Usuń wersję ${secondaryLocale.toUpperCase()}`,
                    `Remove ${secondaryLocale.toUpperCase()} version`,
                  )}
                  className={`mr-0.5 inline-flex h-5 w-5 items-center justify-center rounded transition-colors cursor-pointer ${
                    activeLang === secondaryLocale
                      ? 'text-white/80 hover:bg-white/20 hover:text-white'
                      : 'text-ink-muted hover:bg-danger-50 hover:text-danger-600'
                  }`}
                >
                  <IconX className="h-3 w-3" />
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={addSecondLanguage}
                title={tr(
                  `Dodaj wersję językową: ${activityLanguageLabel(secondaryLocale, locale)}`,
                  `Add language version: ${activityLanguageLabel(secondaryLocale, locale)}`,
                )}
                className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-semibold text-brand-600 transition-colors hover:bg-brand-50 cursor-pointer focus-ring"
              >
                <IconPlus className="h-3 w-3" />
                <span>{secondaryLocale.toUpperCase()}</span>
              </button>
            )}
          </div>
        </div>

        {/* Tab 1: Basic Info, Age Category & Location */}
        {activeTab === 'basic' ? (
          <div className="space-y-6">
            <section className="space-y-4">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-xs font-semibold uppercase tracking-[0.08em] text-ink-muted">
                  {tr('Podstawowe informacje', 'Basic information')}
                </h3>
                {hasSecondLang ? (
                  <Badge tone="brand">
                    {tr(`Edytujesz: ${activeLangCode}`, `Editing: ${activeLangCode}`)}
                  </Badge>
                ) : null}
              </div>
              <div className="grid gap-4 sm:grid-cols-2">
                <div className="flex flex-col gap-1.5 sm:col-span-2">
                  <label htmlFor="activity-title" className={LABEL_CLASS}>
                    {hasSecondLang
                      ? tr(
                          `Tytuł zajęć (${activeLangCode}) *`,
                          `Activity title (${activeLangCode}) *`,
                        )
                      : tr('Tytuł zajęć *', 'Activity title *')}
                  </label>
                  <input
                    id="activity-title"
                    type="text"
                    required
                    value={activeTitle}
                    onChange={(event) => {
                      if (activeTranslation) {
                        updateTranslationField(
                          activeTranslation.locale,
                          'title',
                          event.target.value,
                        );
                      } else {
                        updateField('title', event.target.value);
                      }
                    }}
                    placeholder={
                      activeTranslation && form.title.trim()
                        ? tr(`Oryginał: ${form.title}`, `Original: ${form.title}`)
                        : tr(
                            'np. Warsztaty ceramiczne — grupa początkująca',
                            'e.g. Ceramics workshop — beginner group',
                          )
                    }
                    className={INPUT_CLASS}
                  />
                </div>

                <div className="flex flex-col gap-1.5">
                  <label htmlFor="activity-category" className={LABEL_CLASS}>
                    {tr('Kategoria *', 'Category *')}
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
                          {translateCategoryName(cat.slug, cat.name, locale)}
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
                    {tr('Forma realizacji *', 'Delivery mode *')}
                  </label>
                  <div className="relative">
                    <select
                      id="activity-delivery"
                      value={form.deliveryMode}
                      onChange={(event) => updateField('deliveryMode', event.target.value)}
                      className={SELECT_CLASS}
                    >
                      {deliveryOptions.map(([value, label]) => (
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
                    {tr('Opublikuj jako', 'Publish as')}
                  </label>
                  <div className="relative">
                    <select
                      id="activity-visibility"
                      value={form.status === 'published' ? 'published' : 'draft'}
                      onChange={(event) => updateField('status', event.target.value)}
                      className={SELECT_CLASS}
                    >
                      {publicationOptions.map(([value, label]) => (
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
                    {tr('Link oferty (opcjonalnie)', 'Listing link (optional)')}
                  </label>
                  <div className="flex h-11 w-full items-center overflow-hidden rounded-[var(--radius-control)] border border-line-strong bg-surface shadow-xs transition-colors duration-150 hover:border-brand-300 focus-within:border-brand-500">
                    <span className="shrink-0 border-r border-line bg-surface-subtle/70 px-2.5 text-xs font-medium text-ink-muted select-none">
                      /zajecia/
                    </span>
                    <input
                      id="activity-slug"
                      type="text"
                      value={form.slug}
                      onChange={(event) => updateField('slug', event.target.value)}
                      onBlur={() => updateField('slug', slugifyInput(form.slug) ?? '')}
                      placeholder={tr(
                        'automatycznie z tytułu',
                        'auto-generated from title',
                      )}
                      className="h-full min-w-0 flex-1 bg-transparent px-3 text-sm text-ink placeholder:text-ink-muted focus:outline-none"
                    />
                  </div>
                </div>
              </div>
            </section>

            {/* Schedule Type Section: One-time / Recurring / Fixed-term */}
            <section className="space-y-3 border-t border-line pt-5">
              <div>
                <h3 className="text-xs font-semibold uppercase tracking-[0.08em] text-ink-muted">
                  {tr('Typ zajęć i czas trwania *', 'Schedule type & duration *')}
                </h3>
                <p className="mt-0.5 text-xs text-ink-secondary">
                  {tr(
                    'Zajęcia jednorazowe i na czas określony automatycznie znikają z katalogu do archiwum po zakończeniu.',
                    'One-time and fixed-term activities are automatically moved to archive once they end.',
                  )}
                </p>
              </div>

              <div className="grid gap-2.5 sm:grid-cols-3">
                {scheduleTypeOptions.map((opt) => {
                  const selected = form.scheduleType === opt.value;
                  return (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() =>
                        setForm((current) => ({
                          ...current,
                          scheduleType: opt.value,
                          scheduleEndsAt:
                            opt.value === 'recurring'
                              ? ''
                              : current.scheduleType === opt.value
                                ? current.scheduleEndsAt
                                : '',
                          oneTimeStartsAt:
                            opt.value === 'one_time' ? current.oneTimeStartsAt : '',
                          oneTimeEndsAt:
                            opt.value === 'one_time' ? current.oneTimeEndsAt : '',
                        }))
                      }
                      aria-pressed={selected}
                      className={`rounded-xl border p-3.5 text-left transition-all cursor-pointer focus-ring ${
                        selected
                          ? 'border-brand-500 bg-brand-50 shadow-xs dark:bg-brand-500/15'
                          : 'border-line bg-surface hover:border-brand-300'
                      }`}
                    >
                      <p
                        className={`text-sm font-semibold ${
                          selected
                            ? 'text-brand-700 dark:text-brand-200'
                            : 'text-ink'
                        }`}
                      >
                        {opt.label}
                      </p>
                      <p className="mt-1 text-[11px] leading-snug text-ink-secondary">
                        {opt.description}
                      </p>
                    </button>
                  );
                })}
              </div>

              {form.scheduleType === 'one_time' ? (
                <div className="rounded-xl border border-line bg-surface-subtle/40 p-3.5 space-y-3">
                  {!isEditing ? (
                    <>
                      <div className="grid gap-3 sm:grid-cols-2">
                        <div className="flex flex-col gap-1.5">
                          <label htmlFor="activity-onetime-start" className={LABEL_CLASS}>
                            {tr('Początek terminu (opcjonalnie)', 'Session start (optional)')}
                          </label>
                          <input
                            id="activity-onetime-start"
                            type="datetime-local"
                            value={form.oneTimeStartsAt}
                            onChange={(event) =>
                              updateField('oneTimeStartsAt', event.target.value)
                            }
                            className={INPUT_CLASS}
                          />
                        </div>
                        <div className="flex flex-col gap-1.5">
                          <label htmlFor="activity-onetime-end" className={LABEL_CLASS}>
                            {tr('Koniec terminu (opcjonalnie)', 'Session end (optional)')}
                          </label>
                          <input
                            id="activity-onetime-end"
                            type="datetime-local"
                            value={form.oneTimeEndsAt}
                            onChange={(event) =>
                              updateField('oneTimeEndsAt', event.target.value)
                            }
                            className={INPUT_CLASS}
                          />
                        </div>
                      </div>
                      <p className="text-[11px] text-ink-muted">
                        {tr(
                          'Podając termin tutaj, od razu utworzymy go w grupie — po jego zakończeniu oferta automatycznie trafi do archiwum. Możesz też dodać termin później w zakładce „Grupy i terminy”.',
                          'Entering a date here automatically creates the session in the group and archives the listing once it finishes. You can also add the date later under "Groups & sessions".',
                        )}
                      </p>
                    </>
                  ) : (
                    <div className="flex flex-col gap-1.5">
                      <label htmlFor="activity-onetime-ends-at" className={LABEL_CLASS}>
                        {tr(
                          'Data zakończenia / auto-archiwizacji (opcjonalnie)',
                          'End / auto-archive time (optional)',
                        )}
                      </label>
                      <input
                        id="activity-onetime-ends-at"
                        type="datetime-local"
                        value={form.scheduleEndsAt}
                        onChange={(event) =>
                          updateField('scheduleEndsAt', event.target.value)
                        }
                        className={INPUT_CLASS}
                      />
                      <p className="text-[11px] text-ink-muted">
                        {tr(
                          'Synchronizuje się automatycznie z końcem zaplanowanego terminu. Po zakończeniu oferta znika z wyszukiwarki i przechodzi do archiwum.',
                          'Syncs automatically with your scheduled session end. Once finished, the listing disappears from search and moves to archive.',
                        )}
                      </p>
                    </div>
                  )}
                </div>
              ) : form.scheduleType === 'fixed_term' ? (
                <div className="rounded-xl border border-line bg-surface-subtle/40 p-3.5 space-y-1.5">
                  <label htmlFor="activity-fixed-end-date" className={LABEL_CLASS}>
                    {tr(
                      'Data zakończenia kursu (opcjonalnie)',
                      'Course end date (optional)',
                    )}
                  </label>
                  <input
                    id="activity-fixed-end-date"
                    type="date"
                    value={form.scheduleEndsAt}
                    onChange={(event) =>
                      updateField('scheduleEndsAt', event.target.value)
                    }
                    className={INPUT_CLASS}
                  />
                  <p className="text-[11px] text-ink-muted">
                    {tr(
                      'Po tym dniu (oraz po zakończeniu ostatniego zaplanowanego terminu) kurs automatycznie przejdzie do archiwum. Jeśli zostawisz puste, zarchiwizuje się po ostatnim terminie.',
                      'After this date (and once the last scheduled session ends), the course automatically moves to archive. Leave empty to archive right after the final session.',
                    )}
                  </p>
                </div>
              ) : (
                <p className="text-[11px] text-ink-muted">
                  {tr(
                    'Zajęcia powtarzalne pozostają widoczne na czas nieokreślony i nie są automatycznie archiwizowane.',
                    'Recurring classes stay listed indefinitely and are not auto-archived.',
                  )}
                </p>
              )}
            </section>

            {/* Dedicated Age Category Section */}
            <section className="space-y-3 border-t border-line pt-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-xs font-semibold uppercase tracking-[0.08em] text-ink-muted">
                    {tr('Kategoria wiekowa', 'Age category')}
                  </h3>
                  <p className="mt-0.5 text-xs text-ink-secondary">
                    {tr(
                      'Określ grupę wiekową uczestników zamiast osobnej kategorii ogólnej.',
                      'Specify the participant age group instead of a separate general category.',
                    )}
                  </p>
                </div>
                {agePreview.ok ? (
                  <Badge tone="brand">{agePreview.label}</Badge>
                ) : (
                  <Badge tone="warning">{tr('Sprawdź format', 'Check format')}</Badge>
                )}
              </div>

              <div className="flex flex-col gap-1.5">
                <label htmlFor="activity-age-category" className={LABEL_CLASS}>
                  {tr('Zakres wieku uczestników', 'Participant age range')}
                </label>
                <input
                  id="activity-age-category"
                  type="text"
                  value={form.ageCategory}
                  onChange={(event) => updateField('ageCategory', event.target.value)}
                  placeholder={tr(
                    'np. 8-17 lat, 18+, do 12 lat (puste = dla każdego)',
                    'e.g. 8-17 yrs, 18+, up to 12 yrs (empty = all ages)',
                  )}
                  className={INPUT_CLASS}
                />
                {!agePreview.ok ? (
                  <p className="text-xs font-medium text-danger-600">{agePreview.error}</p>
                ) : null}
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                <span className="mr-1 text-[11px] font-medium text-ink-muted">
                  {tr('Szybki wybór:', 'Quick select:')}
                </span>
                {ageCategoryPresets.map(([presetValue, presetLabel]) => {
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
                  {tr('Lokalizacja', 'Location')}
                </h3>
                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="flex flex-col gap-1.5">
                    <label htmlFor="activity-city" className={LABEL_CLASS}>
                      {tr('Miasto', 'City')}
                    </label>
                    <input
                      id="activity-city"
                      type="text"
                      value={form.city}
                      onChange={(event) => updateField('city', event.target.value)}
                      placeholder={tr('np. Warszawa', 'e.g. Warsaw')}
                      className={INPUT_CLASS}
                    />
                  </div>
                  <div className="flex flex-col gap-1.5">
                    <label htmlFor="activity-address" className={LABEL_CLASS}>
                      {tr('Adres', 'Address')}
                    </label>
                    <input
                      id="activity-address"
                      type="text"
                      value={form.addressLine}
                      onChange={(event) => updateField('addressLine', event.target.value)}
                      placeholder={tr('np. ul. Kwiatowa 12', 'e.g. 12 Kwiatowa St')}
                      className={INPUT_CLASS}
                    />
                  </div>
                </div>

                {/* Exact map pin */}
                <div className="space-y-2 rounded-xl border border-line bg-surface-subtle/40 p-3.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5">
                      <IconMapPin className="h-4 w-4 text-brand-500" />
                      <span className="text-xs font-semibold text-ink">
                        {tr('Dokładna pinezka na mapie (opcjonalnie)', 'Exact map pin (optional)')}
                      </span>
                    </div>
                    {form.latitude !== null && form.longitude !== null ? (
                      <div className="flex items-center gap-2">
                        <span className="text-[11px] font-mono text-ink-muted">
                          {form.latitude.toFixed(5)}, {form.longitude.toFixed(5)}
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            setForm((cur) => ({ ...cur, latitude: null, longitude: null }))
                          }
                          className="text-xs font-medium text-danger-600 hover:underline cursor-pointer"
                        >
                          {tr('Usuń pinezkę', 'Clear pin')}
                        </button>
                      </div>
                    ) : (
                      <span className="text-[11px] text-ink-muted">
                        {tr('Kliknij na mapie, aby ustawić lokalizację', 'Click on the map to set the pin')}
                      </span>
                    )}
                  </div>
                  <LocationPinPicker
                    latitude={form.latitude}
                    longitude={form.longitude}
                    onChange={(lat, lon) =>
                      setForm((cur) => ({ ...cur, latitude: lat, longitude: lon }))
                    }
                  />
                </div>
              </section>
            ) : null}

            {/* Online / Hybrid meeting access */}
            {form.deliveryMode === 'online' || form.deliveryMode === 'hybrid' ? (
              <section className="space-y-4 border-t border-line pt-5">
                <div>
                  <h3 className="text-xs font-semibold uppercase tracking-[0.08em] text-ink-muted">
                    {tr('Prywatny link i instrukcje online', 'Private online meeting link & instructions')}
                  </h3>
                  <p className="mt-0.5 text-xs text-ink-secondary">
                    {tr(
                      'Link nigdy nie jest widoczny publicznie — wyświetla się wyłącznie potwierdzonym uczestnikom w panelu „Moje rezerwacje”.',
                      'This link is never shown publicly — it is revealed only to confirmed participants in "My bookings".',
                    )}
                  </p>
                </div>

                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="flex flex-col gap-1.5 sm:col-span-2">
                    <label htmlFor="activity-online-url" className={LABEL_CLASS}>
                      {tr('Link do spotkania (HTTPS — Zoom / Meet / Teams)', 'Meeting URL (HTTPS — Zoom / Meet / Teams)')}
                    </label>
                    <input
                      id="activity-online-url"
                      type="url"
                      value={form.onlineMeetingUrl}
                      onChange={(e) => updateField('onlineMeetingUrl', e.target.value)}
                      placeholder="https://meet.google.com/xxx-yyyy-zzz"
                      className={INPUT_CLASS}
                    />
                  </div>

                  <div className="flex flex-col gap-1.5">
                    <label htmlFor="activity-online-pass" className={LABEL_CLASS}>
                      {tr('Hasło / kod dostępu (opcjonalnie)', 'Meeting passcode (optional)')}
                    </label>
                    <input
                      id="activity-online-pass"
                      type="text"
                      maxLength={80}
                      value={form.onlineMeetingPassword}
                      onChange={(e) => updateField('onlineMeetingPassword', e.target.value)}
                      placeholder={tr('np. 482910', 'e.g. 482910')}
                      className={INPUT_CLASS}
                    />
                  </div>

                  <div className="flex flex-col gap-1.5">
                    <label htmlFor="activity-online-reveal" className={LABEL_CLASS}>
                      {tr('Kiedy pokazać link uczestnikowi', 'When to reveal link to participants')}
                    </label>
                    <div className="relative">
                      <select
                        id="activity-online-reveal"
                        value={form.onlineLinkRevealMinutes}
                        onChange={(e) => updateField('onlineLinkRevealMinutes', e.target.value)}
                        className={SELECT_CLASS}
                      >
                        <option value="0">
                          {tr('Natychmiast po rezerwacji', 'Immediately after booking')}
                        </option>
                        <option value="15">
                          {tr('15 min przed rozpoczęciem', '15 min before start')}
                        </option>
                        <option value="30">
                          {tr('30 min przed rozpoczęciem', '30 min before start')}
                        </option>
                        <option value="60">
                          {tr('1 godzinę przed rozpoczęciem', '1 hour before start')}
                        </option>
                        <option value="120">
                          {tr('2 godziny przed rozpoczęciem', '2 hours before start')}
                        </option>
                        <option value="1440">
                          {tr('24 godziny przed rozpoczęciem', '24 hours before start')}
                        </option>
                      </select>
                      <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-ink-muted">
                        <IconChevronDown className="h-4 w-4" />
                      </span>
                    </div>
                  </div>

                  <div className="flex flex-col gap-1.5 sm:col-span-2">
                    <label htmlFor="activity-online-instr" className={LABEL_CLASS}>
                      {tr('Instrukcje techniczne dla uczestników (opcjonalnie)', 'Joining instructions (optional)')}
                    </label>
                    <textarea
                      id="activity-online-instr"
                      rows={2}
                      maxLength={800}
                      value={form.onlineMeetingInstructions}
                      onChange={(e) => updateField('onlineMeetingInstructions', e.target.value)}
                      placeholder={tr(
                        'np. Dołącz 5 minut wcześniej, przydadzą się słuchawki i notatnik.',
                        'e.g. Join 5 minutes early, headphones and a notebook recommended.',
                      )}
                      className={TEXTAREA_CLASS}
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
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-xs font-semibold uppercase tracking-[0.08em] text-ink-muted">
                  {tr('Opis oferty', 'Listing description')}
                </h3>
                {hasSecondLang ? (
                  <Badge tone="brand">
                    {tr(`Edytujesz: ${activeLangCode}`, `Editing: ${activeLangCode}`)}
                  </Badge>
                ) : null}
              </div>
              <div className="space-y-4">
                <div className="flex flex-col gap-1.5">
                  <div className="flex items-center justify-between">
                    <label htmlFor="activity-summary" className={LABEL_CLASS}>
                      {hasSecondLang
                        ? tr(
                            `Krótki opis na liście (${activeLangCode}) *`,
                            `Short summary for listings (${activeLangCode}) *`,
                          )
                        : tr('Krótki opis na liście *', 'Short summary for listings *')}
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
                    value={activeSummary}
                    onChange={(event) => {
                      if (activeTranslation) {
                        updateTranslationField(
                          activeTranslation.locale,
                          'summary',
                          event.target.value,
                        );
                      } else {
                        updateField('summary', event.target.value);
                      }
                    }}
                    placeholder={
                      activeTranslation && form.summary.trim()
                        ? tr(`Oryginał: ${form.summary}`, `Original: ${form.summary}`)
                        : tr(
                            'Jedno lub dwa zdania, które zachęcą uczestników na liście wyników.',
                            'One or two sentences that highlight your activity in search results.',
                          )
                    }
                    className={TEXTAREA_CLASS}
                  />
                </div>

                <div className="flex flex-col gap-1.5">
                  <label htmlFor="activity-description" className={LABEL_CLASS}>
                    {hasSecondLang
                      ? tr(
                          `Pełny opis zajęć (${activeLangCode}) *`,
                          `Full activity description (${activeLangCode}) *`,
                        )
                      : tr('Pełny opis zajęć *', 'Full activity description *')}
                  </label>
                  <textarea
                    id="activity-description"
                    rows={5}
                    required
                    value={activeDescription}
                    onChange={(event) => {
                      if (activeTranslation) {
                        updateTranslationField(
                          activeTranslation.locale,
                          'description',
                          event.target.value,
                        );
                      } else {
                        updateField('description', event.target.value);
                      }
                    }}
                    placeholder={tr(
                      'Program zajęć, dla kogo są przeznaczone, czego uczestnik się nauczy i co zabrać.',
                      'Curriculum, who it is for, what participants will learn, and what to bring.',
                    )}
                    className={TEXTAREA_CLASS}
                  />
                </div>

                {activeTranslation &&
                (form.summary.trim() || form.description.trim()) ? (
                  <details className="rounded-xl border border-line bg-surface-subtle/50 px-3.5 py-2.5 text-xs">
                    <summary className="cursor-pointer font-medium text-ink-secondary">
                      {tr(
                        `Podgląd tekstu oryginalnego (${primaryLocale.toUpperCase()})`,
                        `View original text (${primaryLocale.toUpperCase()})`,
                      )}
                    </summary>
                    <div className="mt-2.5 space-y-2 border-t border-line pt-2.5 text-ink-secondary">
                      {form.summary.trim() ? (
                        <p>
                          <strong className="text-ink">
                            {tr('Krótki opis:', 'Summary:')}
                          </strong>{' '}
                          {form.summary}
                        </p>
                      ) : null}
                      {form.description.trim() ? (
                        <p className="whitespace-pre-line">
                          <strong className="text-ink">
                            {tr('Pełny opis:', 'Description:')}
                          </strong>{' '}
                          {form.description}
                        </p>
                      ) : null}
                    </div>
                  </details>
                ) : null}
              </div>
            </section>

            <section className="space-y-3 border-t border-line pt-5">
              <h3 className="text-xs font-semibold uppercase tracking-[0.08em] text-ink-muted">
                {tr('Zdjęcie okładkowe', 'Cover photo')}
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
                        alt={tr('Podgląd okładki', 'Cover preview')}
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
                        {uploadingCover
                          ? tr('Przesyłanie...', 'Uploading...')
                          : tr('Zmień okładkę', 'Change cover')}
                      </button>
                      <button
                        type="button"
                        onClick={() => updateField('coverImageUrl', '')}
                        className="inline-flex h-9 items-center gap-1.5 rounded-[var(--radius-control)] px-3 text-sm font-medium text-danger-600 transition-colors hover:bg-danger-50 cursor-pointer"
                      >
                        <IconTrash className="h-4 w-4" />
                        {tr('Usuń', 'Remove')}
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="flex flex-col items-center justify-center py-4 text-center">
                    <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-brand-100 text-brand-600">
                      <IconUpload className="h-5 w-5" />
                    </div>
                    <p className="mt-2.5 text-sm font-medium text-ink">
                      {tr(
                        'Przeciągnij zdjęcie tutaj lub wybierz plik',
                        'Drag an image here or choose a file',
                      )}
                    </p>
                    <p className="mt-0.5 text-xs text-ink-muted">
                      {tr(
                        'JPG, PNG, WebP lub GIF (maks. 5 MB), rekomendowane proporcje 16:9',
                        'JPG, PNG, WebP, or GIF (max 5 MB), recommended 16:9 aspect ratio',
                      )}
                    </p>
                    <button
                      type="button"
                      disabled={uploadingCover}
                      onClick={() => coverInputRef.current?.click()}
                      className={composeButtonClasses('secondary', 'sm', false, 'mt-3')}
                    >
                      {uploadingCover
                        ? tr('Przesyłanie...', 'Uploading...')
                        : tr('Wybierz zdjęcie', 'Choose image')}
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
                    {tr(
                      `Galeria zdjęć (${form.galleryImages.length}/10)`,
                      `Photo gallery (${form.galleryImages.length}/10)`,
                    )}
                  </h3>
                  <p className="mt-0.5 text-xs text-ink-secondary">
                    {tr(
                      'Dodatkowe zdjęcia sali, sprzętu lub prac uczestników wyświetlane na stronie oferty.',
                      'Additional photos of the venue, equipment, or participant work shown on the listing page.',
                    )}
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
                  {uploadingGallery
                    ? tr('Przesyłanie...', 'Uploading...')
                    : tr('Dodaj zdjęcia', 'Add photos')}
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
                          alt={tr(
                            `Zdjęcie w galerii ${idx + 1}`,
                            `Gallery photo ${idx + 1}`,
                          )}
                          className="h-full w-full object-cover"
                        />
                      </div>
                      <button
                        type="button"
                        aria-label={tr('Usuń zdjęcie z galerii', 'Remove photo from gallery')}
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
                  {tr(
                    'Brak dodatkowych zdjęć w galerii.',
                    'No additional photos in the gallery.',
                  )}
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
                {tr('Cennik i okres rozliczeniowy', 'Pricing & billing period')}
              </h3>
              <p className="mt-1 text-xs text-ink-secondary">
                {tr(
                  'Wpisz kwotę w PLN oraz wybierz okres, za który obowiązuje podana cena.',
                  'Enter the amount in PLN and choose the billing period for this price.',
                )}
              </p>
            </div>

            <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] sm:items-end">
              <div className="flex flex-col gap-1.5">
                <label htmlFor="activity-price" className={LABEL_CLASS}>
                  {tr('Cena (PLN) *', 'Price (PLN) *')}
                </label>
                <input
                  id="activity-price"
                  type="text"
                  inputMode="decimal"
                  required
                  value={form.priceZloty}
                  onChange={(event) => updateField('priceZloty', event.target.value)}
                  placeholder={tr('np. 95 lub 95,50', 'e.g. 95 or 95.50')}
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
                  {tr('Okres / rozliczenie *', 'Billing period *')}
                </label>
                <div className="relative">
                  <select
                    id="activity-price-unit"
                    value={form.priceUnit}
                    onChange={(event) => updateField('priceUnit', event.target.value)}
                    className={SELECT_CLASS}
                  >
                    {priceUnitOptions.map(([value, label]) => (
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
                {tr('Wybierz okres rozliczeniowy:', 'Select billing period:')}
              </p>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                {priceUnitOptions.map(([value, label]) => {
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
                {tr('Podgląd ceny w ofercie', 'Listing price preview')}
              </p>
              <p className="mt-1.5 font-display text-2xl font-bold tracking-tight text-ink tabular-nums">
                {pricePreview ??
                  `— ${priceUnitSuffixPl(form.priceUnit as PriceUnitDto, locale)}`}
              </p>
            </div>

            {/* Cancellation Policy & Sibling Discount */}
            <div className="space-y-4 border-t border-line pt-5">
              <div>
                <h4 className="text-xs font-semibold uppercase tracking-[0.08em] text-ink-muted">
                  {tr('Polityka anulacji i zniżka rodzinna', 'Cancellation policy & sibling discount')}
                </h4>
                <p className="mt-0.5 text-xs text-ink-secondary">
                  {tr(
                    'Zasady zwrotów zapisywane są przy każdej rezerwacji w momencie zakupu.',
                    'Refund rules are snapshotted onto each booking at checkout.',
                  )}
                </p>
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <div className="flex flex-col gap-1.5 sm:col-span-2">
                  <label htmlFor="activity-cancel-policy" className={LABEL_CLASS}>
                    {tr('Polityka anulacji i zwrotów', 'Cancellation & refund policy')}
                  </label>
                  <div className="relative">
                    <select
                      id="activity-cancel-policy"
                      value={form.cancellationPolicy}
                      onChange={(e) =>
                        updateField('cancellationPolicy', e.target.value as CancellationPolicyDto)
                      }
                      className={SELECT_CLASS}
                    >
                      {cancellationPolicyOptions.map(([val, lbl]) => (
                        <option key={val} value={val}>
                          {lbl}
                        </option>
                      ))}
                    </select>
                    <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-ink-muted">
                      <IconChevronDown className="h-4 w-4" />
                    </span>
                  </div>
                </div>

                {form.cancellationPolicy === 'custom_hours' ? (
                  <div className="flex flex-col gap-1.5">
                    <label htmlFor="activity-free-hours" className={LABEL_CLASS}>
                      {tr('Bezpłatne anulowanie (godz. przed)', 'Free cancellation (hours before)')}
                    </label>
                    <input
                      id="activity-free-hours"
                      type="number"
                      min={0}
                      max={720}
                      value={form.freeCancellationHours}
                      onChange={(e) => updateField('freeCancellationHours', e.target.value)}
                      className={INPUT_CLASS}
                    />
                  </div>
                ) : null}

                <div className="flex flex-col gap-1.5">
                  <label htmlFor="activity-sibling-pct" className={LABEL_CLASS}>
                    {tr('Zniżka dla rodzeństwa (%)', 'Sibling discount (%)')}
                  </label>
                  <input
                    id="activity-sibling-pct"
                    type="number"
                    min={0}
                    max={50}
                    value={form.siblingDiscountPercent}
                    onChange={(e) => updateField('siblingDiscountPercent', e.target.value)}
                    className={INPUT_CLASS}
                  />
                  <p className="text-[11px] text-ink-muted">
                    {tr(
                      '0% = użyj domyślnego ustawienia z profilu organizatora.',
                      '0% = inherit your organizer profile default.',
                    )}
                  </p>
                </div>

                <div className="flex flex-col gap-1.5 sm:col-span-2">
                  <label htmlFor="activity-cancel-note" className={LABEL_CLASS}>
                    {tr('Dodatkowa uwaga o zwrotach (opcjonalnie)', 'Additional refund note (optional)')}
                  </label>
                  <input
                    id="activity-cancel-note"
                    type="text"
                    maxLength={240}
                    value={form.cancellationNote}
                    onChange={(e) => updateField('cancellationNote', e.target.value)}
                    placeholder={tr(
                      'np. W razie choroby możliwość odrobienia zajęć w innej grupie.',
                      'e.g. Makeup session available in another group in case of illness.',
                    )}
                    className={INPUT_CLASS}
                  />
                </div>
              </div>
            </div>
          </section>
        ) : null}

        {/* Tab 4: Initial Groups (only on create) */}
        {activeTab === 'groups' && !isEditing ? (
          <section className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div>
                <h3 className="text-xs font-semibold uppercase tracking-[0.08em] text-ink-muted">
                  {tr('Grupy początkowe', 'Initial groups')}
                </h3>
                <p className="mt-0.5 text-xs text-ink-secondary">
                  {tr(
                    'Każda grupa otrzyma własny czat grupowy i harmonogram terminów.',
                    'Each group gets its own group chat and session schedule.',
                  )}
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
                      name: tr(
                        `Grupa ${form.initialGroups.length + 1}`,
                        `Group ${form.initialGroups.length + 1}`,
                      ),
                      capacity: '12',
                      scheduleLabel: '',
                    },
                  ]);
                }}
                className={composeButtonClasses('soft', 'sm', false, 'h-8 px-3 text-xs')}
              >
                <IconPlus className="h-3.5 w-3.5" />
                {tr('Dodaj grupę', 'Add group')}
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
                      {tr(`Nazwa grupy #${idx + 1} *`, `Group name #${idx + 1} *`)}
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
                      placeholder={tr('np. Grupa początkująca', 'e.g. Beginner group')}
                      className={INPUT_CLASS}
                    />
                  </div>
                  <div className="flex flex-col gap-1">
                    <label
                      htmlFor={`initial-group-cap-${group.key}`}
                      className={LABEL_CLASS}
                    >
                      {tr('Miejsca *', 'Seats *')}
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
                      {tr('Harmonogram', 'Schedule')}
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
                      placeholder={tr('np. Wt. i czw., 17:00', 'e.g. Tue & Thu, 17:00')}
                      className={INPUT_CLASS}
                    />
                  </div>
                  <button
                    type="button"
                    aria-label={tr('Usuń grupę', 'Remove group')}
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
