'use client';

import { useCallback, useEffect, useState, type FormEvent } from 'react';

import { Badge } from '@/components/design-system/Badge';
import { composeButtonClasses } from '@/components/design-system/Button';
import { Card } from '@/components/design-system/Card';
import { ConfirmDialog, Modal } from '@/components/design-system/Modal';
import {
  IconCheck,
  IconChevronDown,
  IconCopy,
  IconCreditCard,
  IconEdit,
  IconPlus,
  IconSparkles,
  IconTrash,
  IconWallet,
} from '@/components/design-system/icons';
import {
  INPUT_CLASS,
  LABEL_CLASS,
  SELECT_CLASS,
  TEXTAREA_CLASS,
  datetimeLocalToRfc3339,
  isoToDatetimeLocal,
  trimmedOption,
} from '@/components/organizer/shared';
import { deleteJson, errorMessage, getJson, postJson, putJson } from '@/lib/api';
import {
  formatIsoDatePl,
  formatPriceMinor,
  parsePriceMinorInput,
  priceInputValue,
} from '@/lib/format';
import type {
  OrganizationMemberRole,
  OrganizerActivitySummary,
  PassKindDto,
  PassOfferDto,
  PassOfferListResponse,
  PassOfferUpsertRequest,
  PromoCodeDto,
  PromoCodeKindDto,
  PromoCodeListResponse,
  PromoCodeUpsertRequest,
} from '@/lib/types';
import { useLocale } from '@/providers/LocaleProvider';

function generateRandomCode(prefix: string): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let part = '';
  for (let i = 0; i < 6; i++) {
    part += chars[Math.floor(Math.random() * chars.length)];
  }
  return `${prefix}-${part}`;
}

function PassOfferModal({
  offer,
  activities,
  onSaved,
  onClose,
}: {
  offer: PassOfferDto | null;
  activities: OrganizerActivitySummary[];
  onSaved: (res: PassOfferListResponse, isEdit: boolean) => void;
  onClose: () => void;
}) {
  const { locale, tr } = useLocale();
  const isEditing = Boolean(offer);

  const [name, setName] = useState(offer?.name ?? '');
  const [description, setDescription] = useState(offer?.description ?? '');
  const [passKind, setPassKind] = useState<PassKindDto>(offer?.pass_kind ?? 'pack');
  const [totalCredits, setTotalCredits] = useState(
    offer?.total_credits != null ? String(offer.total_credits) : '8',
  );
  const [validityDays, setValidityDays] = useState(
    offer ? String(offer.validity_days) : '60',
  );
  const [priceZloty, setPriceZloty] = useState(
    offer ? priceInputValue(offer.price_minor) : '',
  );
  const [activityId, setActivityId] = useState(offer?.activity_id ?? '');
  const [isActive, setIsActive] = useState(offer ? offer.is_active : true);

  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const onSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (saving) return;

    const trimmedName = name.trim();
    if (trimmedName.length < 2 || trimmedName.length > 120) {
      setErrorMsg(
        tr('Podaj nazwę karnetu (2–120 znaków).', 'Enter a pass name (2–120 characters).'),
      );
      return;
    }

    let priceMinor: number;
    try {
      priceMinor = parsePriceMinorInput(priceZloty, locale);
    } catch (err) {
      setErrorMsg(errorMessage(err));
      return;
    }
    if (priceMinor <= 0) {
      setErrorMsg(
        tr('Cena karnetu musi być większa niż 0 zł.', 'Pass price must be greater than 0.'),
      );
      return;
    }

    const parsedValidity = Number(validityDays);
    if (!Number.isInteger(parsedValidity) || parsedValidity < 1 || parsedValidity > 730) {
      setErrorMsg(
        tr(
          'Ważność karnetu musi wynosić od 1 do 730 dni.',
          'Validity must be between 1 and 730 days.',
        ),
      );
      return;
    }

    let parsedCredits: number | null = null;
    if (passKind === 'pack') {
      const c = Number(totalCredits);
      if (!Number.isInteger(c) || c < 1 || c > 200) {
        setErrorMsg(
          tr(
            'Liczba wejść w pakiecie musi wynosić od 1 do 200.',
            'Credit pack count must be between 1 and 200.',
          ),
        );
        return;
      }
      parsedCredits = c;
    }

    const payload: PassOfferUpsertRequest = {
      activity_id: trimmedOption(activityId),
      name: trimmedName,
      description: trimmedOption(description),
      pass_kind: passKind,
      total_credits: parsedCredits,
      validity_days: parsedValidity,
      price_minor: priceMinor,
      is_active: isActive,
    };

    setSaving(true);
    setErrorMsg(null);
    try {
      const res = offer
        ? await putJson<PassOfferUpsertRequest, PassOfferListResponse>(
            `/api/v1/organizer/passes/${offer.id}`,
            payload,
          )
        : await postJson<PassOfferUpsertRequest, PassOfferListResponse>(
            '/api/v1/organizer/passes',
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
          ? tr(`Edytuj karnet — ${offer?.name}`, `Edit pass — ${offer?.name}`)
          : tr('Nowy karnet', 'New pass offer')
      }
      subtitle={tr(
        'Uczestnicy mogą kupić karnet w koszyku i jednym kliknięciem wykorzystywać wejścia na zajęcia.',
        'Customers can purchase passes at checkout and redeem them for 1-click bookings.',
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
            form="pass-offer-form"
            disabled={saving}
            className={composeButtonClasses('primary', 'sm', false)}
          >
            {saving
              ? tr('Zapisywanie...', 'Saving...')
              : isEditing
                ? tr('Zapisz zmiany', 'Save changes')
                : tr('Utwórz karnet', 'Create pass')}
          </button>
        </>
      }
    >
      <form id="pass-offer-form" onSubmit={onSubmit} noValidate className="space-y-4">
        <div className="flex flex-col gap-1.5">
          <label htmlFor="pass-name" className={LABEL_CLASS}>
            {tr('Nazwa karnetu *', 'Pass name *')}
          </label>
          <input
            id="pass-name"
            type="text"
            required
            maxLength={120}
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder={tr('np. Karnet 8 wejść lub Karnet OPEN 30 dni', 'e.g. 8-Class Pack or 30-Day OPEN Pass')}
            className={INPUT_CLASS}
          />
        </div>

        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => setPassKind('pack')}
            className={`rounded-xl border px-3 py-2.5 text-left transition-all cursor-pointer ${
              passKind === 'pack'
                ? 'border-brand-500 bg-brand-50 text-brand-700'
                : 'border-line bg-surface text-ink-secondary hover:border-brand-300'
            }`}
          >
            <p className="text-xs font-bold">{tr('Pakiet wejść', 'Credit pack')}</p>
            <p className="mt-0.5 text-[11px] opacity-80">
              {tr('Określona liczba zajęć (np. 4, 8, 12)', 'Fixed number of sessions (e.g. 4, 8, 12)')}
            </p>
          </button>
          <button
            type="button"
            onClick={() => setPassKind('unlimited')}
            className={`rounded-xl border px-3 py-2.5 text-left transition-all cursor-pointer ${
              passKind === 'unlimited'
                ? 'border-brand-500 bg-brand-50 text-brand-700'
                : 'border-line bg-surface text-ink-secondary hover:border-brand-300'
            }`}
          >
            <p className="text-xs font-bold">{tr('Karnet OPEN', 'Unlimited OPEN')}</p>
            <p className="mt-0.5 text-[11px] opacity-80">
              {tr('Nielimitowane wejścia w okresie ważności', 'Unlimited sessions within validity period')}
            </p>
          </button>
        </div>

        <div className="grid gap-4 sm:grid-cols-3">
          {passKind === 'pack' ? (
            <div className="flex flex-col gap-1.5">
              <label htmlFor="pass-credits" className={LABEL_CLASS}>
                {tr('Liczba wejść *', 'Credits *')}
              </label>
              <input
                id="pass-credits"
                type="number"
                min={1}
                max={200}
                required
                value={totalCredits}
                onChange={(e) => setTotalCredits(e.target.value)}
                className={INPUT_CLASS}
              />
            </div>
          ) : null}

          <div className="flex flex-col gap-1.5">
            <label htmlFor="pass-validity" className={LABEL_CLASS}>
              {tr('Ważność (dni) *', 'Validity (days) *')}
            </label>
            <input
              id="pass-validity"
              type="number"
              min={1}
              max={730}
              required
              value={validityDays}
              onChange={(e) => setValidityDays(e.target.value)}
              className={INPUT_CLASS}
            />
          </div>

          <div className="flex flex-col gap-1.5">
            <label htmlFor="pass-price" className={LABEL_CLASS}>
              {tr('Cena (PLN) *', 'Price (PLN) *')}
            </label>
            <input
              id="pass-price"
              type="text"
              inputMode="decimal"
              required
              value={priceZloty}
              onChange={(e) => setPriceZloty(e.target.value)}
              placeholder={tr('np. 320', 'e.g. 320')}
              className={INPUT_CLASS}
            />
          </div>
        </div>

        <div className="flex flex-col gap-1.5">
          <label htmlFor="pass-activity" className={LABEL_CLASS}>
            {tr('Zakres obowiązywania', 'Valid for')}
          </label>
          <div className="relative">
            <select
              id="pass-activity"
              value={activityId}
              onChange={(e) => setActivityId(e.target.value)}
              className={SELECT_CLASS}
            >
              <option value="">
                {tr('Wszystkie moje zajęcia (karnet uniwersalny)', 'All my activities (universal pass)')}
              </option>
              {activities.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.title}
                </option>
              ))}
            </select>
            <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-ink-muted">
              <IconChevronDown className="h-4 w-4" />
            </span>
          </div>
        </div>

        <div className="flex flex-col gap-1.5">
          <label htmlFor="pass-desc" className={LABEL_CLASS}>
            {tr('Krótki opis (opcjonalnie)', 'Short description (optional)')}
          </label>
          <textarea
            id="pass-desc"
            rows={2}
            maxLength={400}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder={tr('np. Idealny na 2 zajęcia w tygodniu — oszczędzasz 15%.', 'e.g. Great for 2 classes per week — save 15%.')}
            className={TEXTAREA_CLASS}
          />
        </div>

        <label className="flex items-center gap-2.5 rounded-xl border border-line bg-surface-subtle/50 px-3.5 py-2.5 text-xs text-ink cursor-pointer">
          <input
            type="checkbox"
            checked={isActive}
            onChange={(e) => setIsActive(e.target.checked)}
            className="h-4 w-4 accent-brand-500"
          />
          <span>
            {tr('Aktywny w sprzedaży (widoczny dla klientów)', 'Active for sale (visible to customers)')}
          </span>
        </label>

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

function PromoCodeModal({
  promo,
  activities,
  onSaved,
  onClose,
}: {
  promo: PromoCodeDto | null;
  activities: OrganizerActivitySummary[];
  onSaved: (res: PromoCodeListResponse, isEdit: boolean) => void;
  onClose: () => void;
}) {
  const { locale, tr } = useLocale();
  const isEditing = Boolean(promo);

  const [code, setCode] = useState(promo?.code ?? '');
  const [kind, setKind] = useState<PromoCodeKindDto>(promo?.kind ?? 'promo_percent');
  const [discountPercent, setDiscountPercent] = useState(
    promo?.discount_percent != null ? String(promo.discount_percent) : '15',
  );
  const [discountZloty, setDiscountZloty] = useState(
    promo?.discount_minor != null ? priceInputValue(promo.discount_minor) : '30',
  );
  const [voucherBalanceZloty, setVoucherBalanceZloty] = useState(
    promo?.initial_balance_minor != null
      ? priceInputValue(promo.initial_balance_minor)
      : '200',
  );
  const [minOrderZloty, setMinOrderZloty] = useState(
    promo && promo.min_order_minor > 0 ? priceInputValue(promo.min_order_minor) : '',
  );
  const [maxUses, setMaxUses] = useState(
    promo?.max_uses != null ? String(promo.max_uses) : '',
  );
  const [activityId, setActivityId] = useState(promo?.activity_id ?? '');
  const [validFrom, setValidFrom] = useState(
    promo?.valid_from ? isoToDatetimeLocal(promo.valid_from) : '',
  );
  const [validUntil, setValidUntil] = useState(
    promo?.valid_until ? isoToDatetimeLocal(promo.valid_until) : '',
  );
  const [note, setNote] = useState(promo?.note ?? '');
  const [isActive, setIsActive] = useState(promo ? promo.is_active : true);

  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const onSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (saving) return;

    const cleanCode = code.trim().toUpperCase();
    if (cleanCode.length < 3 || cleanCode.length > 32) {
      setErrorMsg(
        tr(
          'Kod musi mieć 3–32 znaki (litery, cyfry, myślniki).',
          'Code must be 3–32 characters (letters, digits, hyphens).',
        ),
      );
      return;
    }

    let minOrderMinor = 0;
    if (minOrderZloty.trim() !== '') {
      try {
        minOrderMinor = parsePriceMinorInput(minOrderZloty, locale);
      } catch (err) {
        setErrorMsg(errorMessage(err));
        return;
      }
    }

    let parsedPercent: number | null = null;
    let parsedDiscountMinor: number | null = null;
    let parsedVoucherMinor: number | null = null;

    if (kind === 'promo_percent') {
      const pct = Number(discountPercent);
      if (!Number.isInteger(pct) || pct < 1 || pct > 100) {
        setErrorMsg(tr('Rabat procentowy musi wynosić 1–100%.', 'Percent discount must be 1–100%.'));
        return;
      }
      parsedPercent = pct;
    } else if (kind === 'promo_fixed') {
      try {
        parsedDiscountMinor = parsePriceMinorInput(discountZloty, locale);
      } catch (err) {
        setErrorMsg(errorMessage(err));
        return;
      }
      if (parsedDiscountMinor <= 0) {
        setErrorMsg(tr('Kwota rabatu musi być większa od 0.', 'Discount amount must be > 0.'));
        return;
      }
    } else {
      try {
        parsedVoucherMinor = parsePriceMinorInput(voucherBalanceZloty, locale);
      } catch (err) {
        setErrorMsg(errorMessage(err));
        return;
      }
      if (parsedVoucherMinor <= 0) {
        setErrorMsg(tr('Wartość vouchera musi być większa od 0.', 'Voucher value must be > 0.'));
        return;
      }
    }

    let parsedMaxUses: number | null = null;
    if (maxUses.trim() !== '') {
      const u = Number(maxUses);
      if (!Number.isInteger(u) || u < 1) {
        setErrorMsg(tr('Limit użyć musi być liczbą całkowitą >= 1.', 'Max uses must be >= 1.'));
        return;
      }
      parsedMaxUses = u;
    }

    const payload: PromoCodeUpsertRequest = {
      code: cleanCode,
      kind,
      activity_id: trimmedOption(activityId),
      discount_percent: parsedPercent,
      discount_minor: parsedDiscountMinor,
      initial_balance_minor: parsedVoucherMinor,
      min_order_minor: minOrderMinor,
      max_uses: parsedMaxUses,
      valid_from: validFrom ? datetimeLocalToRfc3339(validFrom) : null,
      valid_until: validUntil ? datetimeLocalToRfc3339(validUntil) : null,
      is_active: isActive,
      note: trimmedOption(note),
    };

    setSaving(true);
    setErrorMsg(null);
    try {
      const res = promo
        ? await putJson<PromoCodeUpsertRequest, PromoCodeListResponse>(
            `/api/v1/organizer/promos/${promo.id}`,
            payload,
          )
        : await postJson<PromoCodeUpsertRequest, PromoCodeListResponse>(
            '/api/v1/organizer/promos',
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
          ? tr(`Edytuj kod ${promo?.code}`, `Edit code ${promo?.code}`)
          : tr('Nowy kod rabatowy lub voucher', 'New promo code or gift voucher')
      }
      subtitle={tr(
        'Kody działają w koszyku dla Twoich zajęć, cykli i karnetów. Vouchery przechowują saldo do wielokrotnego użycia.',
        'Codes apply at checkout to your activities, cycles, and passes. Gift vouchers keep remaining balance across orders.',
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
            form="promo-code-form"
            disabled={saving}
            className={composeButtonClasses('primary', 'sm', false)}
          >
            {saving
              ? tr('Zapisywanie...', 'Saving...')
              : isEditing
                ? tr('Zapisz zmiany', 'Save changes')
                : tr('Utwórz kod', 'Create code')}
          </button>
        </>
      }
    >
      <form id="promo-code-form" onSubmit={onSubmit} noValidate className="space-y-4">
        <div className="grid grid-cols-3 gap-2">
          {(
            [
              ['promo_percent', tr('Rabat %', 'Percent %')],
              ['promo_fixed', tr('Rabat kwotowy', 'Fixed PLN')],
              ['gift_voucher', tr('Voucher podarunkowy', 'Gift voucher')],
            ] as const
          ).map(([k, lbl]) => (
            <button
              key={k}
              type="button"
              disabled={isEditing}
              onClick={() => setKind(k)}
              className={`rounded-xl border px-2.5 py-2 text-xs font-semibold transition-all cursor-pointer disabled:opacity-60 ${
                kind === k
                  ? 'border-brand-500 bg-brand-50 text-brand-700'
                  : 'border-line bg-surface text-ink-secondary hover:border-brand-300'
              }`}
            >
              {lbl}
            </button>
          ))}
        </div>

        <div className="flex flex-col gap-1.5">
          <label htmlFor="promo-code-input" className={LABEL_CLASS}>
            {tr('Kod *', 'Code *')}
          </label>
          <div className="flex gap-2">
            <input
              id="promo-code-input"
              type="text"
              required
              maxLength={32}
              value={code}
              onChange={(e) => setCode(e.target.value.toUpperCase().replace(/\s+/g, ''))}
              placeholder={kind === 'gift_voucher' ? 'GIFT-7X9K2P' : 'START15'}
              className={`${INPUT_CLASS} font-mono uppercase tracking-wider`}
            />
            {!isEditing ? (
              <button
                type="button"
                onClick={() =>
                  setCode(generateRandomCode(kind === 'gift_voucher' ? 'VOUCHER' : 'PROMO'))
                }
                className={composeButtonClasses('secondary', 'sm', false, 'h-11 shrink-0')}
              >
                <IconSparkles className="h-4 w-4" />
                {tr('Losuj', 'Generate')}
              </button>
            ) : null}
          </div>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          {kind === 'promo_percent' ? (
            <div className="flex flex-col gap-1.5">
              <label htmlFor="promo-pct" className={LABEL_CLASS}>
                {tr('Zniżka (%) *', 'Discount (%) *')}
              </label>
              <input
                id="promo-pct"
                type="number"
                min={1}
                max={100}
                required
                value={discountPercent}
                onChange={(e) => setDiscountPercent(e.target.value)}
                className={INPUT_CLASS}
              />
            </div>
          ) : kind === 'promo_fixed' ? (
            <div className="flex flex-col gap-1.5">
              <label htmlFor="promo-fixed" className={LABEL_CLASS}>
                {tr('Kwota rabatu (PLN) *', 'Discount amount (PLN) *')}
              </label>
              <input
                id="promo-fixed"
                type="text"
                inputMode="decimal"
                required
                value={discountZloty}
                onChange={(e) => setDiscountZloty(e.target.value)}
                className={INPUT_CLASS}
              />
            </div>
          ) : (
            <div className="flex flex-col gap-1.5">
              <label htmlFor="promo-voucher" className={LABEL_CLASS}>
                {tr('Wartość vouchera (PLN) *', 'Voucher value (PLN) *')}
              </label>
              <input
                id="promo-voucher"
                type="text"
                inputMode="decimal"
                required
                disabled={isEditing}
                value={voucherBalanceZloty}
                onChange={(e) => setVoucherBalanceZloty(e.target.value)}
                className={`${INPUT_CLASS} disabled:opacity-60`}
              />
            </div>
          )}

          <div className="flex flex-col gap-1.5">
            <label htmlFor="promo-min-order" className={LABEL_CLASS}>
              {tr('Minimalne zamówienie (PLN)', 'Min order (PLN)')}
            </label>
            <input
              id="promo-min-order"
              type="text"
              inputMode="decimal"
              value={minOrderZloty}
              onChange={(e) => setMinOrderZloty(e.target.value)}
              placeholder={tr('0 (brak minimum)', '0 (no minimum)')}
              className={INPUT_CLASS}
            />
          </div>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div className="flex flex-col gap-1.5">
            <label htmlFor="promo-activity" className={LABEL_CLASS}>
              {tr('Dotyczy zajęć', 'Applies to activity')}
            </label>
            <div className="relative">
              <select
                id="promo-activity"
                value={activityId}
                onChange={(e) => setActivityId(e.target.value)}
                className={SELECT_CLASS}
              >
                <option value="">{tr('Wszystkie moje zajęcia', 'All my activities')}</option>
                {activities.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.title}
                  </option>
                ))}
              </select>
              <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-ink-muted">
                <IconChevronDown className="h-4 w-4" />
              </span>
            </div>
          </div>

          <div className="flex flex-col gap-1.5">
            <label htmlFor="promo-max-uses" className={LABEL_CLASS}>
              {tr('Maks. liczba użyć', 'Max uses')}
            </label>
            <input
              id="promo-max-uses"
              type="number"
              min={1}
              value={maxUses}
              onChange={(e) => setMaxUses(e.target.value)}
              placeholder={tr('Bez limitu', 'Unlimited')}
              className={INPUT_CLASS}
            />
          </div>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div className="flex flex-col gap-1.5">
            <label htmlFor="promo-from" className={LABEL_CLASS}>
              {tr('Ważny od (opcjonalnie)', 'Valid from (optional)')}
            </label>
            <input
              id="promo-from"
              type="datetime-local"
              value={validFrom}
              onChange={(e) => setValidFrom(e.target.value)}
              className={INPUT_CLASS}
            />
          </div>
          <div className="flex flex-col gap-1.5">
            <label htmlFor="promo-until" className={LABEL_CLASS}>
              {tr('Ważny do (opcjonalnie)', 'Valid until (optional)')}
            </label>
            <input
              id="promo-until"
              type="datetime-local"
              value={validUntil}
              onChange={(e) => setValidUntil(e.target.value)}
              className={INPUT_CLASS}
            />
          </div>
        </div>

        <div className="flex flex-col gap-1.5">
          <label htmlFor="promo-note" className={LABEL_CLASS}>
            {tr('Notatka wewnętrzna (opcjonalnie)', 'Internal note (optional)')}
          </label>
          <input
            id="promo-note"
            type="text"
            maxLength={240}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder={tr('np. Kampania jesienna / prezent dla p. Anny', 'e.g. Autumn campaign / gift voucher')}
            className={INPUT_CLASS}
          />
        </div>

        <label className="flex items-center gap-2.5 rounded-xl border border-line bg-surface-subtle/50 px-3.5 py-2.5 text-xs text-ink cursor-pointer">
          <input
            type="checkbox"
            checked={isActive}
            onChange={(e) => setIsActive(e.target.checked)}
            className="h-4 w-4 accent-brand-500"
          />
          <span>{tr('Kod aktywny', 'Code active')}</span>
        </label>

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

export function PassesAndPromosPanel({
  activities,
  myRole,
  onNotify,
}: {
  activities: OrganizerActivitySummary[];
  myRole: OrganizationMemberRole;
  onNotify: (notice: { isError: boolean; message: string }) => void;
}) {
  const { locale, tr } = useLocale();
  const canManage = myRole === 'owner' || myRole === 'manager';

  const [tab, setTab] = useState<'passes' | 'promos'>('passes');
  const [passes, setPasses] = useState<PassOfferDto[]>([]);
  const [promos, setPromos] = useState<PromoCodeDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [passModal, setPassModal] = useState<{ open: boolean; offer: PassOfferDto | null }>({
    open: false,
    offer: null,
  });
  const [promoModal, setPromoModal] = useState<{ open: boolean; promo: PromoCodeDto | null }>({
    open: false,
    promo: null,
  });
  const [deletePassTarget, setDeletePassTarget] = useState<PassOfferDto | null>(null);
  const [deletePromoTarget, setDeletePromoTarget] = useState<PromoCodeDto | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [copiedCode, setCopiedCode] = useState<string | null>(null);

  const loadAll = useCallback(() => {
    let active = true;
    setLoading(true);
    setErrorMsg(null);
    Promise.all([
      getJson<PassOfferListResponse>('/api/v1/organizer/passes'),
      getJson<PromoCodeListResponse>('/api/v1/organizer/promos'),
    ])
      .then(([p, c]) => {
        if (!active) return;
        setPasses(p.items);
        setPromos(c.items);
      })
      .catch((err: unknown) => {
        if (active) setErrorMsg(errorMessage(err));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    return loadAll();
  }, [loadAll]);

  const copyCode = async (code: string) => {
    try {
      await navigator.clipboard.writeText(code);
      setCopiedCode(code);
      window.setTimeout(() => setCopiedCode(null), 2000);
    } catch {
      // ignore
    }
  };

  const confirmDeletePass = async () => {
    if (!deletePassTarget || deleting) return;
    setDeleting(true);
    try {
      const res = await deleteJson<PassOfferListResponse>(
        `/api/v1/organizer/passes/${deletePassTarget.id}`,
      );
      setPasses(res.items);
      setDeletePassTarget(null);
      onNotify({
        isError: false,
        message: tr('Karnet został usunięty lub wycofany ze sprzedaży.', 'Pass removed or deactivated.'),
      });
    } catch (err) {
      onNotify({ isError: true, message: errorMessage(err) });
    } finally {
      setDeleting(false);
    }
  };

  const confirmDeletePromo = async () => {
    if (!deletePromoTarget || deleting) return;
    setDeleting(true);
    try {
      const res = await deleteJson<PromoCodeListResponse>(
        `/api/v1/organizer/promos/${deletePromoTarget.id}`,
      );
      setPromos(res.items);
      setDeletePromoTarget(null);
      onNotify({
        isError: false,
        message: tr('Kod został usunięty lub dezaktywowany.', 'Code removed or deactivated.'),
      });
    } catch (err) {
      onNotify({ isError: true, message: errorMessage(err) });
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-[-0.025em] text-ink">
            {tr('Karnety i rabaty', 'Passes & promotions')}
          </h1>
          <p className="mt-1 text-sm text-ink-secondary">
            {tr(
              'Twórz pakiety wejść, karnety OPEN, kody rabatowe oraz vouchery podarunkowe dla swoich uczestników.',
              'Create credit packs, unlimited OPEN passes, promo codes, and gift vouchers for your participants.',
            )}
          </p>
        </div>

        {canManage ? (
          <div className="flex items-center gap-2">
            {tab === 'passes' ? (
              <button
                type="button"
                onClick={() => setPassModal({ open: true, offer: null })}
                className={composeButtonClasses('primary', 'sm', false)}
              >
                <IconPlus className="h-4 w-4" />
                {tr('Nowy karnet', 'New pass')}
              </button>
            ) : (
              <button
                type="button"
                onClick={() => setPromoModal({ open: true, promo: null })}
                className={composeButtonClasses('primary', 'sm', false)}
              >
                <IconPlus className="h-4 w-4" />
                {tr('Nowy kod / voucher', 'New code / voucher')}
              </button>
            )}
          </div>
        ) : null}
      </div>

      {/* Sub-tabs */}
      <div className="inline-flex rounded-xl border border-line bg-surface p-1 shadow-xs">
        <button
          type="button"
          onClick={() => setTab('passes')}
          className={`inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-xs font-semibold transition-colors cursor-pointer ${
            tab === 'passes' ? 'bg-brand-500 text-white' : 'text-ink-secondary hover:text-ink'
          }`}
        >
          <IconCreditCard className="h-3.5 w-3.5" />
          {tr(`Karnety (${passes.length})`, `Passes (${passes.length})`)}
        </button>
        <button
          type="button"
          onClick={() => setTab('promos')}
          className={`inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-xs font-semibold transition-colors cursor-pointer ${
            tab === 'promos' ? 'bg-brand-500 text-white' : 'text-ink-secondary hover:text-ink'
          }`}
        >
          <IconWallet className="h-3.5 w-3.5" />
          {tr(`Kody i vouchery (${promos.length})`, `Codes & vouchers (${promos.length})`)}
        </button>
      </div>

      {errorMsg ? (
        <Card padding="md" className="text-center">
          <p className="text-sm text-danger-600">{errorMsg}</p>
        </Card>
      ) : loading ? (
        <div className="space-y-3">
          <div className="h-24 animate-pulse rounded-[var(--radius-card)] border border-line bg-surface" />
          <div className="h-24 animate-pulse rounded-[var(--radius-card)] border border-line bg-surface" />
        </div>
      ) : tab === 'passes' ? (
        passes.length === 0 ? (
          <Card padding="lg" className="text-center">
            <IconCreditCard className="mx-auto h-8 w-8 text-ink-muted" />
            <p className="mt-3 font-display text-base font-bold text-ink">
              {tr('Nie masz jeszcze ofert karnetów', 'No pass offers yet')}
            </p>
            <p className="mx-auto mt-1 max-w-md text-xs leading-relaxed text-ink-secondary">
              {tr(
                'Pakiety 4/8/12 wejść i karnety OPEN zwiększają regularność uczestników i zapewniają stały przychód z góry.',
                '4/8/12-class packs and OPEN passes boost retention and upfront revenue.',
              )}
            </p>
            {canManage ? (
              <button
                type="button"
                onClick={() => setPassModal({ open: true, offer: null })}
                className={composeButtonClasses('primary', 'sm', false, 'mt-4')}
              >
                <IconPlus className="h-4 w-4" />
                {tr('Utwórz pierwszy karnet', 'Create your first pass')}
              </button>
            ) : null}
          </Card>
        ) : (
          <div className="grid gap-4 md:grid-cols-2">
            {passes.map((p) => (
              <Card key={p.id} padding="md" className="flex flex-col justify-between gap-4">
                <div className="space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Badge tone={p.pass_kind === 'unlimited' ? 'brand' : 'outline'}>
                        {p.pass_kind === 'unlimited'
                          ? tr('OPEN bez limitu', 'Unlimited OPEN')
                          : tr(`${p.total_credits ?? 0} wejść`, `${p.total_credits ?? 0} credits`)}
                      </Badge>
                      <Badge tone={p.is_active ? 'success' : 'neutral'}>
                        {p.is_active ? tr('Aktywny', 'Active') : tr('Wycofany', 'Inactive')}
                      </Badge>
                    </div>
                    <span className="font-display text-lg font-bold tabular-nums text-ink">
                      {formatPriceMinor(p.price_minor, p.currency, locale)}
                    </span>
                  </div>

                  <h3 className="font-display text-base font-bold text-ink">{p.name}</h3>
                  {p.description ? (
                    <p className="text-xs leading-relaxed text-ink-secondary">{p.description}</p>
                  ) : null}

                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 pt-1 text-[11px] text-ink-muted">
                    <span>
                      {p.activity_title
                        ? tr(`Tylko: ${p.activity_title}`, `Only: ${p.activity_title}`)
                        : tr('Wszystkie zajęcia organizatora', 'All organizer activities')}
                    </span>
                    <span>·</span>
                    <span>{tr(`Ważny ${p.validity_days} dni`, `Valid ${p.validity_days} days`)}</span>
                    <span>·</span>
                    <span className="tabular-nums">
                      {tr(`Sprzedano: ${p.sold_count ?? 0}`, `Sold: ${p.sold_count ?? 0}`)}
                    </span>
                  </div>
                </div>

                {canManage ? (
                  <div className="flex items-center justify-end gap-1.5 border-t border-line pt-3">
                    <button
                      type="button"
                      onClick={() => setPassModal({ open: true, offer: p })}
                      className={composeButtonClasses('secondary', 'sm', false, 'h-8 px-2.5 text-xs')}
                    >
                      <IconEdit className="h-3.5 w-3.5" />
                      {tr('Edytuj', 'Edit')}
                    </button>
                    <button
                      type="button"
                      onClick={() => setDeletePassTarget(p)}
                      className="inline-flex h-8 items-center gap-1 rounded-[var(--radius-control)] px-2.5 text-xs font-medium text-danger-600 hover:bg-danger-50 cursor-pointer"
                    >
                      <IconTrash className="h-3.5 w-3.5" />
                      {(p.sold_count ?? 0) > 0
                        ? tr('Wycofaj', 'Deactivate')
                        : tr('Usuń', 'Delete')}
                    </button>
                  </div>
                ) : null}
              </Card>
            ))}
          </div>
        )
      ) : promos.length === 0 ? (
        <Card padding="lg" className="text-center">
          <IconWallet className="mx-auto h-8 w-8 text-ink-muted" />
          <p className="mt-3 font-display text-base font-bold text-ink">
            {tr('Brak kodów rabatowych i voucherów', 'No promo codes or vouchers yet')}
          </p>
          <p className="mx-auto mt-1 max-w-md text-xs leading-relaxed text-ink-secondary">
            {tr(
              'Utwórz kod procentowy, kwotowy lub voucher podarunkowy z saldem — klienci wpiszą go bezpośrednio w koszyku.',
              'Create percent discounts, fixed rebates, or gift vouchers with balance — customers redeem them right in the cart.',
            )}
          </p>
          {canManage ? (
            <button
              type="button"
              onClick={() => setPromoModal({ open: true, promo: null })}
              className={composeButtonClasses('primary', 'sm', false, 'mt-4')}
            >
              <IconPlus className="h-4 w-4" />
              {tr('Utwórz pierwszy kod', 'Create your first code')}
            </button>
          ) : null}
        </Card>
      ) : (
        <Card padding="none" className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="min-w-full text-left text-xs">
              <thead className="bg-surface-subtle/80 text-[11px] uppercase tracking-wider text-ink-muted">
                <tr>
                  <th className="px-4 py-3 font-semibold">{tr('Kod', 'Code')}</th>
                  <th className="px-4 py-3 font-semibold">{tr('Typ i wartość', 'Type & value')}</th>
                  <th className="px-4 py-3 font-semibold">{tr('Użycia / Zakres', 'Usage / Scope')}</th>
                  <th className="px-4 py-3 font-semibold">{tr('Status', 'Status')}</th>
                  {canManage ? (
                    <th className="px-4 py-3 text-right font-semibold">{tr('Akcje', 'Actions')}</th>
                  ) : null}
                </tr>
              </thead>
              <tbody className="divide-y divide-line bg-surface">
                {promos.map((c) => {
                  const valueText =
                    c.kind === 'promo_percent'
                      ? `-${c.discount_percent ?? 0}%`
                      : c.kind === 'promo_fixed'
                        ? `-${formatPriceMinor(c.discount_minor ?? 0, c.currency, locale)}`
                        : `${formatPriceMinor(c.remaining_balance_minor ?? 0, c.currency, locale)} / ${formatPriceMinor(c.initial_balance_minor ?? 0, c.currency, locale)}`;

                  return (
                    <tr key={c.id} className="hover:bg-surface-subtle/40">
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-2">
                          <code className="rounded-md border border-line bg-surface-subtle px-2 py-0.5 font-mono text-xs font-bold tracking-wider text-ink">
                            {c.code}
                          </code>
                          <button
                            type="button"
                            onClick={() => void copyCode(c.code)}
                            title={tr('Kopiuj kod', 'Copy code')}
                            className="rounded p-1 text-ink-muted hover:bg-surface-subtle hover:text-ink cursor-pointer"
                          >
                            {copiedCode === c.code ? (
                              <IconCheck className="h-3.5 w-3.5 text-success-600" />
                            ) : (
                              <IconCopy className="h-3.5 w-3.5" />
                            )}
                          </button>
                        </div>
                        {c.note ? (
                          <p className="mt-1 text-[11px] text-ink-muted">{c.note}</p>
                        ) : null}
                      </td>
                      <td className="px-4 py-3">
                        <p className="font-semibold text-ink tabular-nums">{valueText}</p>
                        <p className="text-[11px] text-ink-muted">
                          {c.kind === 'gift_voucher'
                            ? tr('Voucher podarunkowy', 'Gift voucher')
                            : c.kind === 'promo_percent'
                              ? tr('Rabat procentowy', 'Percent discount')
                              : tr('Rabat kwotowy', 'Fixed discount')}
                        </p>
                      </td>
                      <td className="px-4 py-3">
                        <p className="tabular-nums text-ink">
                          {c.used_count}
                          {c.max_uses != null ? ` / ${c.max_uses}` : ` (${tr('bez limitu', 'unlimited')})`}
                        </p>
                        <p className="text-[11px] text-ink-muted">
                          {c.activity_title ?? tr('Wszystkie zajęcia', 'All activities')}
                          {c.valid_until
                            ? ` · ${tr('do', 'until')} ${formatIsoDatePl(c.valid_until.slice(0, 10), locale)}`
                            : ''}
                        </p>
                      </td>
                      <td className="px-4 py-3">
                        <Badge tone={c.is_active ? 'success' : 'neutral'}>
                          {c.is_active ? tr('Aktywny', 'Active') : tr('Nieaktywny', 'Inactive')}
                        </Badge>
                      </td>
                      {canManage ? (
                        <td className="px-4 py-3 text-right">
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => setPromoModal({ open: true, promo: c })}
                              className="rounded-lg px-2 py-1 text-xs font-medium text-ink-secondary hover:bg-surface-subtle hover:text-ink cursor-pointer"
                            >
                              {tr('Edytuj', 'Edit')}
                            </button>
                            <button
                              type="button"
                              onClick={() => setDeletePromoTarget(c)}
                              className="rounded-lg px-2 py-1 text-xs font-medium text-danger-600 hover:bg-danger-50 cursor-pointer"
                            >
                              {tr('Usuń', 'Delete')}
                            </button>
                          </div>
                        </td>
                      ) : null}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {passModal.open ? (
        <PassOfferModal
          offer={passModal.offer}
          activities={activities}
          onSaved={(res, isEdit) => {
            setPassModal({ open: false, offer: null });
            setPasses(res.items);
            onNotify({
              isError: false,
              message: isEdit
                ? tr('Zapisano zmiany w karnecie.', 'Pass offer updated.')
                : tr('Dodano nowy karnet do sprzedaży.', 'New pass offer created.'),
            });
          }}
          onClose={() => setPassModal({ open: false, offer: null })}
        />
      ) : null}

      {promoModal.open ? (
        <PromoCodeModal
          promo={promoModal.promo}
          activities={activities}
          onSaved={(res, isEdit) => {
            setPromoModal({ open: false, promo: null });
            setPromos(res.items);
            onNotify({
              isError: false,
              message: isEdit
                ? tr('Zapisano zmiany w kodzie.', 'Promo code updated.')
                : tr('Utworzono nowy kod rabatowy / voucher.', 'Promo code / voucher created.'),
            });
          }}
          onClose={() => setPromoModal({ open: false, promo: null })}
        />
      ) : null}

      <ConfirmDialog
        open={Boolean(deletePassTarget)}
        onClose={() => setDeletePassTarget(null)}
        onConfirm={() => void confirmDeletePass()}
        title={tr('Usunąć / wycofać karnet?', 'Delete / deactivate pass?')}
        description={
          deletePassTarget
            ? tr(
                `Karnet „${deletePassTarget.name}” zostanie usunięty (lub wycofany ze sprzedaży, jeśli został już zakupiony — istniejące karnety uczestników pozostaną aktywne).`,
                `Pass "${deletePassTarget.name}" will be deleted (or deactivated if already sold — existing customer passes remain valid).`,
              )
            : ''
        }
        confirmLabel={deleting ? tr('Zapisywanie...', 'Working...') : tr('Potwierdź', 'Confirm')}
        cancelLabel={tr('Anuluj', 'Cancel')}
        tone="danger"
        busy={deleting}
      />

      <ConfirmDialog
        open={Boolean(deletePromoTarget)}
        onClose={() => setDeletePromoTarget(null)}
        onConfirm={() => void confirmDeletePromo()}
        title={tr('Usunąć kod rabatowy?', 'Delete promo code?')}
        description={
          deletePromoTarget
            ? tr(
                `Kod „${deletePromoTarget.code}” przestanie działać przy nowych zamówieniach.`,
                `Code "${deletePromoTarget.code}" will no longer work on new orders.`,
              )
            : ''
        }
        confirmLabel={deleting ? tr('Usuwanie...', 'Deleting...') : tr('Usuń kod', 'Delete code')}
        cancelLabel={tr('Anuluj', 'Cancel')}
        tone="danger"
        busy={deleting}
      />
    </div>
  );
}
