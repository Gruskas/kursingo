'use client';

import { useCallback, useEffect, useState, type FormEvent } from 'react';

import {
  AdminFeedbackBanner,
  type AdminNotice,
} from '@/components/admin/AdminFeedbackBanner';
import { AdminReasonDialog } from '@/components/admin/AdminReasonDialog';
import { Badge } from '@/components/design-system/Badge';
import { composeButtonClasses } from '@/components/design-system/Button';
import { Card } from '@/components/design-system/Card';
import { Modal } from '@/components/design-system/Modal';
import { IconEdit, IconPlus, IconTrash } from '@/components/design-system/icons';
import {
  createAdminCategory,
  deleteAdminCategory,
  listAdminCategories,
  updateAdminCategory,
} from '@/lib/admin';
import { errorMessage } from '@/lib/api';
import type { AdminCategoryRow, AdminCategoryUpsertRequest } from '@/lib/types';
import { useLocale } from '@/providers/LocaleProvider';

const EMPTY_FORM: AdminCategoryUpsertRequest = {
  slug: '',
  name: '',
  description: '',
  name_en: '',
  description_en: '',
  icon_key: 'grid',
  sort_order: 10,
  is_active: true,
};

export default function AdminCategoriesPage() {
  const { tr } = useLocale();
  const [categories, setCategories] = useState<AdminCategoryRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<AdminNotice | null>(null);

  const [form, setForm] = useState<AdminCategoryUpsertRequest>(EMPTY_FORM);
  const [editing, setEditing] = useState<AdminCategoryRow | null>(null);
  const [editForm, setEditForm] = useState<AdminCategoryUpsertRequest>(EMPTY_FORM);

  const [deleting, setDeleting] = useState<AdminCategoryRow | null>(null);
  const [reassignId, setReassignId] = useState('');

  const load = useCallback(async (signal?: AbortSignal) => {
    setLoading(true);
    try {
      const list = await listAdminCategories(signal);
      if (!signal?.aborted) {
        setCategories(list);
        setNotice(null);
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') return;
      setNotice({ isError: true, message: errorMessage(err) });
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    void load(controller.signal);
    return () => controller.abort();
  }, [load]);

  const handleCreate = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setBusy(true);
    setNotice(null);
    try {
      const updated = await createAdminCategory({
        ...form,
        slug: form.slug.trim().toLowerCase(),
        name: form.name.trim(),
        description: form.description?.trim() || null,
        name_en: form.name_en?.trim() || null,
        description_en: form.description_en?.trim() || null,
        icon_key: form.icon_key.trim() || 'grid',
      });
      setCategories(updated);
      setForm(EMPTY_FORM);
      setNotice({ isError: false, message: tr('Dodano nową kategorię.', 'New category created.') });
    } catch (err) {
      setNotice({ isError: true, message: errorMessage(err) });
    } finally {
      setBusy(false);
    }
  };

  const openEdit = (cat: AdminCategoryRow) => {
    setEditing(cat);
    setEditForm({
      slug: cat.slug,
      icon_key: cat.icon_key,
      sort_order: cat.sort_order,
      is_active: cat.is_active,
      name: cat.name,
      description: cat.description ?? '',
      name_en: cat.name_en ?? '',
      description_en: cat.description_en ?? '',
    });
  };

  const handleSaveEdit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!editing) return;
    setBusy(true);
    setNotice(null);
    try {
      const updated = await updateAdminCategory(editing.id, {
        ...editForm,
        slug: editForm.slug.trim().toLowerCase(),
        name: editForm.name.trim(),
        description: editForm.description?.trim() || null,
        name_en: editForm.name_en?.trim() || null,
        description_en: editForm.description_en?.trim() || null,
        icon_key: editForm.icon_key.trim() || 'grid',
      });
      setCategories(updated);
      setEditing(null);
      setNotice({ isError: false, message: tr('Zaktualizowano kategorię.', 'Category updated.') });
    } catch (err) {
      setNotice({ isError: true, message: errorMessage(err) });
    } finally {
      setBusy(false);
    }
  };

  const otherCategories = deleting
    ? categories.filter((c) => c.id !== deleting.id)
    : [];

  return (
    <div className="space-y-5">
      <div>
        <p className="text-xs font-semibold uppercase tracking-[0.08em] text-brand-600">
          {tr('Katalog wielojęzyczny (PL + EN)', 'Multilingual catalog (PL + EN)')}
        </p>
        <h1 className="mt-1 font-display text-2xl font-bold text-ink">
          {tr('Kategorie', 'Categories')}
        </h1>
      </div>

      <AdminFeedbackBanner notice={notice} onDismiss={() => setNotice(null)} />

      <Card padding="md">
        <h2 className="font-display text-sm font-bold text-ink">
          {tr('Dodaj kategorię', 'Add category')}
        </h2>
        <form onSubmit={handleCreate} className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <input
            type="text"
            required
            placeholder={tr('Slug (np. photography)', 'Slug (e.g. photography)')}
            value={form.slug}
            onChange={(e) => setForm((f) => ({ ...f, slug: e.target.value }))}
            className="h-9 rounded-[var(--radius-control)] border border-line-strong bg-canvas px-3 text-xs text-ink"
          />
          <input
            type="text"
            required
            placeholder={tr('Nazwa PL (np. Fotografia)', 'Polish name (e.g. Fotografia)')}
            value={form.name}
            onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
            className="h-9 rounded-[var(--radius-control)] border border-line-strong bg-canvas px-3 text-xs text-ink"
          />
          <input
            type="text"
            placeholder={tr('Nazwa EN (np. Photography)', 'English name (e.g. Photography)')}
            value={form.name_en ?? ''}
            onChange={(e) => setForm((f) => ({ ...f, name_en: e.target.value }))}
            className="h-9 rounded-[var(--radius-control)] border border-line-strong bg-canvas px-3 text-xs text-ink"
          />
          <div className="flex gap-2">
            <input
              type="text"
              placeholder={tr('Ikona', 'Icon')}
              value={form.icon_key}
              onChange={(e) => setForm((f) => ({ ...f, icon_key: e.target.value }))}
              className="h-9 w-full rounded-[var(--radius-control)] border border-line-strong bg-canvas px-2.5 text-xs text-ink"
            />
            <input
              type="number"
              value={form.sort_order}
              onChange={(e) => setForm((f) => ({ ...f, sort_order: Number(e.target.value) || 0 }))}
              className="h-9 w-16 rounded-[var(--radius-control)] border border-line-strong bg-canvas px-2 text-xs text-ink"
              title={tr('Kolejność', 'Sort order')}
            />
          </div>
          <input
            type="text"
            placeholder={tr('Opis PL (opcjonalny)', 'Polish description (optional)')}
            value={form.description ?? ''}
            onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))}
            className="h-9 rounded-[var(--radius-control)] border border-line-strong bg-canvas px-3 text-xs text-ink sm:col-span-2"
          />
          <input
            type="text"
            placeholder={tr('Opis EN (opcjonalny)', 'English description (optional)')}
            value={form.description_en ?? ''}
            onChange={(e) => setForm((f) => ({ ...f, description_en: e.target.value }))}
            className="h-9 rounded-[var(--radius-control)] border border-line-strong bg-canvas px-3 text-xs text-ink"
          />
          <button
            type="submit"
            disabled={busy}
            className={composeButtonClasses('primary', 'sm', true)}
          >
            <IconPlus className="h-4 w-4" />
            {tr('Dodaj kategorię', 'Add category')}
          </button>
        </form>
      </Card>

      <Card padding="none" className="overflow-hidden">
        {loading ? (
          <div className="p-6 text-sm text-ink-secondary">{tr('Ładowanie...', 'Loading...')}</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="min-w-full text-left text-xs">
              <thead className="bg-surface-subtle/80 text-[11px] uppercase tracking-wider text-ink-muted">
                <tr>
                  <th className="px-4 py-3 font-semibold">{tr('Nazwa PL / EN', 'Name PL / EN')}</th>
                  <th className="px-4 py-3 font-semibold">{tr('Slug / Ikona', 'Slug / Icon')}</th>
                  <th className="px-4 py-3 font-semibold">{tr('Kolejność', 'Order')}</th>
                  <th className="px-4 py-3 font-semibold">{tr('Oferty', 'Activities')}</th>
                  <th className="px-4 py-3 font-semibold">{tr('Status', 'Status')}</th>
                  <th className="px-4 py-3 font-semibold text-right">{tr('Akcje', 'Actions')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line bg-surface">
                {categories.map((cat) => (
                  <tr key={cat.id}>
                    <td className="px-4 py-3">
                      <p className="font-semibold text-ink">{cat.name}</p>
                      <p className="text-[11px] text-ink-muted">
                        EN: {cat.name_en ?? '—'}
                      </p>
                    </td>
                    <td className="px-4 py-3 text-ink-secondary">
                      <p className="font-mono">{cat.slug}</p>
                      <p className="text-[11px] text-ink-muted">{cat.icon_key}</p>
                    </td>
                    <td className="px-4 py-3 tabular-nums text-ink">{cat.sort_order}</td>
                    <td className="px-4 py-3 tabular-nums text-ink">{cat.activity_count}</td>
                    <td className="px-4 py-3">
                      <Badge tone={cat.is_active ? 'success' : 'neutral'}>
                        {cat.is_active ? tr('Aktywna', 'Active') : tr('Ukryta', 'Hidden')}
                      </Badge>
                    </td>
                    <td className="px-4 py-3 text-right">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => openEdit(cat)}
                          className={composeButtonClasses('secondary', 'sm', false, 'h-8 px-2.5 text-xs')}
                        >
                          <IconEdit className="h-3.5 w-3.5" />
                          {tr('Edytuj', 'Edit')}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setDeleting(cat);
                            setReassignId('');
                          }}
                          className={composeButtonClasses('secondary', 'sm', false, 'h-8 px-2.5 text-xs')}
                        >
                          <IconTrash className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <Modal
        open={editing !== null}
        onClose={() => !busy && setEditing(null)}
        title={tr('Edytuj kategorię', 'Edit category')}
        size="md"
      >
        <form onSubmit={handleSaveEdit} className="space-y-3 text-xs">
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label className="font-semibold text-ink">Slug</label>
              <input
                type="text"
                required
                value={editForm.slug}
                onChange={(e) => setEditForm((f) => ({ ...f, slug: e.target.value }))}
                className="mt-1 h-9 w-full rounded-lg border border-line-strong bg-canvas px-2.5 text-ink"
              />
            </div>
            <div>
              <label className="font-semibold text-ink">{tr('Ikona / Kolejność', 'Icon / Order')}</label>
              <div className="mt-1 flex gap-2">
                <input
                  type="text"
                  value={editForm.icon_key}
                  onChange={(e) => setEditForm((f) => ({ ...f, icon_key: e.target.value }))}
                  className="h-9 w-full rounded-lg border border-line-strong bg-canvas px-2.5 text-ink"
                />
                <input
                  type="number"
                  value={editForm.sort_order}
                  onChange={(e) => setEditForm((f) => ({ ...f, sort_order: Number(e.target.value) || 0 }))}
                  className="h-9 w-20 rounded-lg border border-line-strong bg-canvas px-2 text-ink"
                />
              </div>
            </div>
            <div>
              <label className="font-semibold text-ink">{tr('Nazwa PL', 'Name PL')}</label>
              <input
                type="text"
                required
                value={editForm.name}
                onChange={(e) => setEditForm((f) => ({ ...f, name: e.target.value }))}
                className="mt-1 h-9 w-full rounded-lg border border-line-strong bg-canvas px-2.5 text-ink"
              />
            </div>
            <div>
              <label className="font-semibold text-ink">{tr('Nazwa EN', 'Name EN')}</label>
              <input
                type="text"
                value={editForm.name_en ?? ''}
                onChange={(e) => setEditForm((f) => ({ ...f, name_en: e.target.value }))}
                className="mt-1 h-9 w-full rounded-lg border border-line-strong bg-canvas px-2.5 text-ink"
              />
            </div>
          </div>
          <div>
            <label className="font-semibold text-ink">{tr('Opis PL', 'Description PL')}</label>
            <input
              type="text"
              value={editForm.description ?? ''}
              onChange={(e) => setEditForm((f) => ({ ...f, description: e.target.value }))}
              className="mt-1 h-9 w-full rounded-lg border border-line-strong bg-canvas px-2.5 text-ink"
            />
          </div>
          <div>
            <label className="font-semibold text-ink">{tr('Opis EN', 'Description EN')}</label>
            <input
              type="text"
              value={editForm.description_en ?? ''}
              onChange={(e) => setEditForm((f) => ({ ...f, description_en: e.target.value }))}
              className="mt-1 h-9 w-full rounded-lg border border-line-strong bg-canvas px-2.5 text-ink"
            />
          </div>
          <label className="flex items-center gap-2 pt-1 font-semibold text-ink">
            <input
              type="checkbox"
              checked={editForm.is_active}
              onChange={(e) => setEditForm((f) => ({ ...f, is_active: e.target.checked }))}
              className="h-4 w-4 accent-brand-500"
            />
            {tr('Kategoria aktywna w katalogu', 'Category active in catalog')}
          </label>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              disabled={busy}
              onClick={() => setEditing(null)}
              className={composeButtonClasses('secondary', 'sm', false)}
            >
              {tr('Anuluj', 'Cancel')}
            </button>
            <button
              type="submit"
              disabled={busy}
              className={composeButtonClasses('primary', 'sm', false)}
            >
              {tr('Zapisz zmiany', 'Save changes')}
            </button>
          </div>
        </form>
      </Modal>

      <AdminReasonDialog
        open={deleting !== null}
        onClose={() => setDeleting(null)}
        title={deleting ? tr(`Usunąć kategorię "${deleting.name}"?`, `Delete category "${deleting.name}"?`) : ''}
        description={
          deleting && deleting.activity_count > 0
            ? tr(
                `Ta kategoria zawiera ${deleting.activity_count} ofert. Wybierz kategorię docelową, do której zostaną atomowo przeniesione.`,
                `This category has ${deleting.activity_count} activities. Select a target category for atomic reassignment.`,
              )
            : tr('Kategoria jest pusta i może zostać bezpiecznie usunięta.', 'Category is empty and can be safely deleted.')
        }
        confirmLabel={tr('Usuń kategorię', 'Delete category')}
        tone="danger"
        requirePassword
        busy={busy}
        onConfirm={async (reason, currentPassword) => {
          if (!deleting) return;
          setBusy(true);
          setNotice(null);
          try {
            const updated = await deleteAdminCategory(deleting.id, {
              reason,
              reassign_to_category_id: reassignId || null,
              current_password: currentPassword ?? '',
            });
            setCategories(updated);
            setDeleting(null);
            setNotice({ isError: false, message: tr('Usunięto kategorię.', 'Category deleted.') });
          } catch (err) {
            setNotice({ isError: true, message: errorMessage(err) });
          } finally {
            setBusy(false);
          }
        }}
      >
        {deleting && deleting.activity_count > 0 ? (
          <div>
            <label className="block text-xs font-semibold text-ink">
              {tr('Przenieś oferty do kategorii (wymagane)', 'Reassign activities to category (required)')}
            </label>
            <select
              required
              value={reassignId}
              onChange={(e) => setReassignId(e.target.value)}
              className="mt-1.5 h-10 w-full rounded-[var(--radius-control)] border border-line-strong bg-canvas px-3 text-xs text-ink"
            >
              <option value="">{tr('— Wybierz kategorię docelową —', '— Select target category —')}</option>
              {otherCategories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name} ({c.slug})
                </option>
              ))}
            </select>
          </div>
        ) : null}
      </AdminReasonDialog>
    </div>
  );
}
