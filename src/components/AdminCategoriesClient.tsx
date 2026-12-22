'use client';

import Link from 'next/link';
import React, { useCallback, useState } from 'react';
import {
  CheckCircle2,
  Edit3,
  Layers,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import type { CategoriesPageData, CategoryListRow } from '../lib/adminCataloguePure';
import type { InstallmentPlanOption } from '../types/store';

interface AdminCategoriesClientProps {
  initialData: CategoriesPageData;
}

interface ApplyPlanDraftRow {
  uid: string;
  months: string;
  mode: 'percent' | 'fixed';
  advanceMode: 'flexible' | 'fixed';
  advance: string;
  markupPercent: string;
  kist: string;
  totalPayable: string;
  note: string;
  isActive: boolean;
}

function makeUid() {
  return `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
}

export const AdminCategoriesClient: React.FC<AdminCategoriesClientProps> = ({
  initialData,
}) => {
  const [data, setData] = useState<CategoriesPageData>(initialData);
  const [q, setQ] = useState('');
  const [activeFilter, setActiveFilter] = useState<'all' | 'active' | 'inactive'>('all');
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [okMsg, setOkMsg] = useState('');

  // Create form
  const [newName, setNewName] = useState('');
  const [newNameUrdu, setNewNameUrdu] = useState('');
  const [newMaxMonths, setNewMaxMonths] = useState('');

  // Edit modal
  const [editing, setEditing] = useState<CategoryListRow | null>(null);
  const [editName, setEditName] = useState('');
  const [editNameUrdu, setEditNameUrdu] = useState('');
  const [editMaxMonths, setEditMaxMonths] = useState('');
  const [editActive, setEditActive] = useState(true);

  // Apply plans to category modal
  const [applyTarget, setApplyTarget] = useState<CategoryListRow | null>(null);
  const [applyMode, setApplyMode] = useState<'defaults' | 'custom'>('defaults');
  const [applyRows, setApplyRows] = useState<ApplyPlanDraftRow[]>(() =>
    initialData.defaultPlans.slice(0, 4).map((p) => ({
      uid: makeUid(),
      months: String(p.months),
      mode: p.mode === 'fixed' ? 'fixed' : 'percent',
      advanceMode: p.advanceMode === 'fixed' ? 'fixed' : 'flexible',
      advance: typeof p.advance === 'number' ? String(p.advance) : '',
      markupPercent: String(p.markupPercent),
      kist: typeof p.kist === 'number' ? String(p.kist) : '',
      totalPayable: typeof p.totalPayable === 'number' ? String(p.totalPayable) : '',
      note: p.note || '',
      isActive: p.isActive,
    }))
  );
  const [applyPreview, setApplyPreview] = useState<{
    categoryName: string;
    productCount: number;
    sampleProducts: string[];
  } | null>(null);

  const fetchPage = useCallback(
    async (opts: { page?: number; q?: string; active?: 'all' | 'active' | 'inactive' }) => {
      setLoading(true);
      setErrorMsg('');
      try {
        const nextQ = opts.q ?? q;
        const nextActive = opts.active ?? activeFilter;
        const nextPage = opts.page ?? 1;

        const params = new URLSearchParams();
        params.set('limit', String(data.limit || 20));
        params.set('page', String(nextPage));
        if (nextActive !== 'all') params.set('active', nextActive);
        if (nextQ.trim()) params.set('q', nextQ.trim());

        const res = await fetch(`/api/admin/categories?${params.toString()}`, {
          credentials: 'same-origin',
        });
        const json = await res.json().catch(() => null);
        if (!res.ok || !json?.success || !json.data) {
          setErrorMsg(json?.message || json?.error || 'Could not load categories.');
          return;
        }
        setData(json.data as CategoriesPageData);
      } catch {
        setErrorMsg('Network error loading categories.');
      } finally {
        setLoading(false);
      }
    },
    [activeFilter, data.limit, q]
  );

  async function handleCreateCategory(e: React.FormEvent) {
    e.preventDefault();
    setErrorMsg('');
    setOkMsg('');
    if (newName.trim().length < 2) {
      setErrorMsg('Category name must be at least 2 characters.');
      return;
    }

    const maxM = newMaxMonths.trim() ? Number(newMaxMonths) : undefined;
    if (maxM !== undefined && (!Number.isInteger(maxM) || maxM < 3 || maxM > 36)) {
      setErrorMsg('Max installment months must be a whole number from 3 to 36.');
      return;
    }

    setBusy('Creating category...');
    try {
      const res = await fetch('/api/admin/categories', {
        method: 'POST',
        credentials: 'same-origin',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'AL-Sadie-Web',
        },
        body: JSON.stringify({
          name: newName.trim(),
          ...(newNameUrdu.trim() ? { nameUrdu: newNameUrdu.trim() } : {}),
          ...(maxM !== undefined ? { maxInstallmentMonths: maxM } : {}),
        }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.success) {
        setErrorMsg(json?.message || json?.error || 'Could not create category.');
        return;
      }
      setNewName('');
      setNewNameUrdu('');
      setNewMaxMonths('');
      setOkMsg(`Created category "${json.data.name}".`);
      await fetchPage({ page: 1 });
    } catch {
      setErrorMsg('Network error creating category.');
    } finally {
      setBusy('');
    }
  }

  function openEditModal(row: CategoryListRow) {
    setEditing(row);
    setEditName(row.name);
    setEditNameUrdu(row.nameUrdu || '');
    setEditMaxMonths(row.maxInstallmentMonths ? String(row.maxInstallmentMonths) : '');
    setEditActive(row.isActive);
    setErrorMsg('');
  }

  async function handleSaveEdit(e: React.FormEvent) {
    e.preventDefault();
    if (!editing) return;
    setErrorMsg('');
    setOkMsg('');

    const maxM = editMaxMonths.trim() ? Number(editMaxMonths) : null;
    if (maxM !== null && (!Number.isInteger(maxM) || maxM < 3 || maxM > 36)) {
      setErrorMsg('Max installment months must be between 3 and 36 (or leave blank).');
      return;
    }

    setBusy('Saving category...');
    try {
      const res = await fetch(`/api/admin/categories/${encodeURIComponent(editing.id)}`, {
        method: 'PATCH',
        credentials: 'same-origin',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'AL-Sadie-Web',
        },
        body: JSON.stringify({
          name: editName.trim(),
          nameUrdu: editNameUrdu.trim(),
          maxInstallmentMonths: maxM,
          isActive: editActive,
        }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.success) {
        setErrorMsg(json?.message || json?.error || 'Could not update category.');
        return;
      }
      setOkMsg(`Updated category "${editName.trim()}".`);
      setEditing(null);
      await fetchPage({ page: data.page });
    } catch {
      setErrorMsg('Network error saving category.');
    } finally {
      setBusy('');
    }
  }

  async function handleToggleActive(row: CategoryListRow) {
    setErrorMsg('');
    setOkMsg('');
    setBusy(`Updating ${row.name}...`);
    try {
      const res = await fetch(`/api/admin/categories/${encodeURIComponent(row.id)}`, {
        method: 'PATCH',
        credentials: 'same-origin',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'AL-Sadie-Web',
        },
        body: JSON.stringify({ isActive: !row.isActive }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.success) {
        setErrorMsg(json?.message || json?.error || 'Could not update category status.');
        return;
      }
      setOkMsg(`${row.name} marked ${!row.isActive ? 'Active' : 'Inactive'}.`);
      await fetchPage({ page: data.page });
    } catch {
      setErrorMsg('Network error updating category.');
    } finally {
      setBusy('');
    }
  }

  function buildCustomPlansPayload(): InstallmentPlanOption[] | null {
    if (applyMode === 'defaults') return null;
    return applyRows.map((r) => {
      const months = Math.round(Number(r.months));
      const markupPercent = Number(r.markupPercent || '0');
      const advance = r.advance.trim() ? Math.round(Number(r.advance)) : undefined;
      if (r.mode === 'fixed') {
        const kist = r.kist.trim() ? Math.round(Number(r.kist)) : undefined;
        const totalPayable = r.totalPayable.trim() ? Math.round(Number(r.totalPayable)) : undefined;
        return {
          months,
          mode: 'fixed',
          advanceMode: r.advanceMode,
          ...(advance !== undefined ? { advance } : {}),
          ...(kist !== undefined ? { kist } : {}),
          ...(totalPayable !== undefined ? { totalPayable } : {}),
          markupPercent: Number.isFinite(markupPercent) ? markupPercent : 0,
          isActive: r.isActive,
          ...(r.note.trim() ? { note: r.note.trim() } : {}),
        };
      }
      return {
        months,
        mode: 'percent',
        advanceMode: r.advanceMode,
        ...(advance !== undefined ? { advance } : {}),
        markupPercent: Number.isFinite(markupPercent) ? markupPercent : 0,
        isActive: r.isActive,
        ...(r.note.trim() ? { note: r.note.trim() } : {}),
      };
    });
  }

  function openApplyModal(row: CategoryListRow) {
    setApplyTarget(row);
    setApplyMode('defaults');
    setApplyPreview(null);
    setErrorMsg('');
  }

  async function handlePreviewApply() {
    if (!applyTarget) return;
    setErrorMsg('');
    setApplyPreview(null);
    setBusy('Checking affected products...');
    try {
      const customPlans = buildCustomPlansPayload();
      const res = await fetch('/api/admin/products/apply-category-plans', {
        method: 'POST',
        credentials: 'same-origin',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'AL-Sadie-Web',
        },
        body: JSON.stringify({
          categorySlug: applyTarget.slug,
          customPlans,
          preview: true,
        }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.success || !json.data) {
        setErrorMsg(json?.message || json?.error || 'Could not preview plans for this category.');
        return;
      }
      setApplyPreview({
        categoryName: json.data.categoryName,
        productCount: json.data.productCount,
        sampleProducts: json.data.sampleProducts || [],
      });
    } catch {
      setErrorMsg('Network error previewing category plans.');
    } finally {
      setBusy('');
    }
  }

  async function handleConfirmApply() {
    if (!applyTarget) return;
    setErrorMsg('');
    setOkMsg('');
    setBusy('Applying plans across category...');
    try {
      const customPlans = buildCustomPlansPayload();
      const res = await fetch('/api/admin/products/apply-category-plans', {
        method: 'POST',
        credentials: 'same-origin',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'AL-Sadie-Web',
        },
        body: JSON.stringify({
          categorySlug: applyTarget.slug,
          customPlans,
        }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.success) {
        setErrorMsg(json?.message || json?.error || 'Could not apply plans to category.');
        return;
      }
      setOkMsg(
        `Applied plans to ${json.data?.updatedCount ?? 0} product(s) in ${applyTarget.name}. Previous plans were saved to history.`
      );
      setApplyTarget(null);
      setApplyPreview(null);
    } catch {
      setErrorMsg('Network error applying category plans.');
    } finally {
      setBusy('');
    }
  }

  return (
    <div className="stack-md">
      <div className="row-between">
        <div>
          <h1 className="page-title">Categories &amp; Bulk Plan Rules</h1>
          <p className="text-sm text-muted">
            Manage product categories, maximum installment durations, and apply installment plans across a whole category with a preview step.
          </p>
        </div>
        <Link href="/admin/products" className="btn btn-outline btn-sm">
          Back to Products
        </Link>
      </div>

      {busy && <div className="alert alert-info">{busy}</div>}
      {errorMsg && <div className="alert alert-danger">{errorMsg}</div>}
      {okMsg && (
        <div className="alert alert-success">
          <CheckCircle2 size={16} />
          <span>{okMsg}</span>
        </div>
      )}

      {/* Create New Category */}
      <form onSubmit={handleCreateCategory} className="card stack-sm">
        <h2 className="card-title">Add Category</h2>
        <div className="form-grid">
          <div>
            <label htmlFor="cat-new-name" className="label">Category Name *</label>
            <input
              id="cat-new-name"
              required
              minLength={2}
              maxLength={50}
              placeholder="e.g. Solar Inverters"
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              className="input"
            />
          </div>
          <div>
            <label htmlFor="cat-new-urdu" className="label">Urdu Name (optional)</label>
            <input
              id="cat-new-urdu"
              dir="rtl"
              maxLength={60}
              placeholder="سولر انورٹرز"
              value={newNameUrdu}
              onChange={(e) => setNewNameUrdu(e.target.value)}
              className="input"
            />
          </div>
          <div>
            <label htmlFor="cat-new-months" className="label">Max Months (3–36, optional)</label>
            <input
              id="cat-new-months"
              type="number"
              min={3}
              max={36}
              placeholder="Default"
              value={newMaxMonths}
              onChange={(e) => setNewMaxMonths(e.target.value)}
              className="input font-mono-num"
            />
          </div>
          <div className="phase-e-form-end">
            <button type="submit" disabled={Boolean(busy)} className="btn btn-primary btn-sm">
              <Plus size={15} />
              <span>Add Category</span>
            </button>
          </div>
        </div>
      </form>

      {/* Tabs + Search */}
      <div className="phase-c-tab-bar" role="tablist" aria-label="Category status filter">
        {[
          { key: 'all' as const, label: 'All', count: data.counts.all },
          { key: 'active' as const, label: 'Active', count: data.counts.active },
          { key: 'inactive' as const, label: 'Inactive', count: data.counts.inactive },
        ].map((tab) => (
          <button
            key={tab.key}
            type="button"
            role="tab"
            aria-selected={activeFilter === tab.key}
            onClick={() => {
              setActiveFilter(tab.key);
              void fetchPage({ page: 1, active: tab.key });
            }}
            className={`phase-c-tab ${activeFilter === tab.key ? 'phase-c-tab--active' : ''}`}
          >
            <span>{tab.label}</span>
            <span className="phase-c-tab-count font-mono-num">{tab.count}</span>
          </button>
        ))}
      </div>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          void fetchPage({ page: 1 });
        }}
        className="card phase-c-filter-form phase-c-filter-form--open"
      >
        <div className="phase-c-filter-grow">
          <label htmlFor="cat-search-q" className="label">Search categories</label>
          <div className="phase-e-search-wrap">
            <Search size={15} className="phase-e-search-icon" aria-hidden="true" />
            <input
              id="cat-search-q"
              type="search"
              placeholder="Name or slug..."
              value={q}
              onChange={(e) => setQ(e.target.value)}
              className="input phase-e-search-input"
            />
          </div>
        </div>
        <div className="row-wrap phase-c-filter-actions">
          <button type="submit" disabled={loading} className="btn btn-primary btn-sm">
            Filter
          </button>
          <button
            type="button"
            disabled={loading}
            onClick={() => void fetchPage({ page: data.page })}
            className="btn btn-outline btn-sm"
            aria-label="Refresh categories"
          >
            <RefreshCw size={14} />
          </button>
        </div>
      </form>

      {/* Categories Table */}
      <div className="card stack-sm">
        <div className="row-between">
          <span className="text-xs text-muted">
            Showing {data.items.length} of {data.total} category(s) · Page {data.page} of {data.totalPages}
          </span>
        </div>

        <div className="table-scroll">
          <table className="data-table">
            <thead>
              <tr>
                <th>Category</th>
                <th>Slug</th>
                <th className="text-end">Max Months</th>
                <th className="text-end">Products</th>
                <th>Status</th>
                <th className="text-end">Actions</th>
              </tr>
            </thead>
            <tbody>
              {data.items.length === 0 ? (
                <tr>
                  <td colSpan={6} className="text-sm text-muted">
                    No categories found.
                  </td>
                </tr>
              ) : (
                data.items.map((row) => (
                  <tr key={row.id}>
                    <td>
                      <div className="fw-600">{row.name}</div>
                      {row.nameUrdu && row.nameUrdu !== row.name && (
                        <div className="text-xs text-muted" dir="rtl">
                          {row.nameUrdu}
                        </div>
                      )}
                    </td>
                    <td className="font-mono-num text-xs text-muted">{row.slug}</td>
                    <td className="text-end font-mono-num text-sm">
                      {row.maxInstallmentMonths ? `${row.maxInstallmentMonths}m` : 'Default'}
                    </td>
                    <td className="text-end font-mono-num text-sm">
                      <Link
                        href={`/admin/products?category=${encodeURIComponent(row.slug)}`}
                        className="btn-link-inline"
                      >
                        {row.productCount} ({row.activeProductCount} active)
                      </Link>
                    </td>
                    <td>
                      <button
                        type="button"
                        disabled={Boolean(busy)}
                        onClick={() => void handleToggleActive(row)}
                        className={`status-pill phase-e-toggle-pill ${
                          row.isActive ? 'status-pill--info' : 'status-pill--neutral'
                        }`}
                      >
                        {row.isActive ? 'Active' : 'Inactive'}
                      </button>
                    </td>
                    <td className="text-end">
                      <div className="row-end">
                        <button
                          type="button"
                          onClick={() => openApplyModal(row)}
                          disabled={row.productCount === 0}
                          className="btn btn-outline-primary btn-sm"
                        >
                          <Layers size={14} />
                          <span>Apply Plans</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => openEditModal(row)}
                          className="btn btn-outline btn-sm"
                        >
                          <Edit3 size={14} />
                          <span>Edit</span>
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {data.totalPages > 1 && (
          <div className="row-between divider-top">
            <span className="text-xs text-muted">
              Page {data.page} of {data.totalPages}
            </span>
            <div className="row-wrap">
              <button
                type="button"
                disabled={loading || data.page <= 1}
                onClick={() => void fetchPage({ page: data.page - 1 })}
                className="btn btn-outline btn-sm"
              >
                Previous
              </button>
              <button
                type="button"
                disabled={loading || data.page >= data.totalPages}
                onClick={() => void fetchPage({ page: data.page + 1 })}
                className="btn btn-outline btn-sm"
              >
                Next
              </button>
            </div>
          </div>
        )}
      </div>

      {/* Edit Category Modal */}
      {editing && (
        <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label={`Edit ${editing.name}`}>
          <div className="modal-dialog">
            <div className="modal-header">
              <h2 className="card-title">Edit Category: {editing.name}</h2>
              <button type="button" onClick={() => setEditing(null)} className="icon-btn" aria-label="Close">
                <X size={18} />
              </button>
            </div>
            <form onSubmit={handleSaveEdit} className="modal-body stack-md">
              <div>
                <label htmlFor="edit-cat-name" className="label">Name *</label>
                <input
                  id="edit-cat-name"
                  required
                  minLength={2}
                  maxLength={50}
                  value={editName}
                  onChange={(e) => setEditName(e.target.value)}
                  className="input"
                />
              </div>
              <div>
                <label htmlFor="edit-cat-urdu" className="label">Urdu Name</label>
                <input
                  id="edit-cat-urdu"
                  dir="rtl"
                  maxLength={60}
                  value={editNameUrdu}
                  onChange={(e) => setEditNameUrdu(e.target.value)}
                  className="input"
                />
              </div>
              <div>
                <label htmlFor="edit-cat-months" className="label">Max Installment Months (3–36)</label>
                <input
                  id="edit-cat-months"
                  type="number"
                  min={3}
                  max={36}
                  placeholder="Use shop default"
                  value={editMaxMonths}
                  onChange={(e) => setEditMaxMonths(e.target.value)}
                  className="input font-mono-num"
                />
              </div>
              <label className="checkbox-row">
                <input
                  type="checkbox"
                  checked={editActive}
                  onChange={(e) => setEditActive(e.target.checked)}
                  className="checkbox-input"
                />
                <span className="fw-600 text-sm">Active (visible in storefront filters)</span>
              </label>
              <div className="row-end">
                <button type="button" onClick={() => setEditing(null)} className="btn btn-outline btn-sm">
                  Cancel
                </button>
                <button type="submit" disabled={Boolean(busy)} className="btn btn-primary btn-sm">
                  Save Category
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Apply Plans to Category Modal */}
      {applyTarget && (
        <div
          className="modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label={`Apply plans to ${applyTarget.name}`}
        >
          <div className="modal-dialog modal-dialog--xl">
            <div className="modal-header">
              <div>
                <h2 className="card-title">Apply Plans to Category: {applyTarget.name}</h2>
                <p className="text-xs text-muted">
                  Updates all {applyTarget.productCount} product(s) in this category. Existing custom plans are automatically saved to Plan History.
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setApplyTarget(null);
                  setApplyPreview(null);
                }}
                className="icon-btn"
                aria-label="Close"
              >
                <X size={18} />
              </button>
            </div>
            <div className="modal-body stack-md">
              <div className="row-wrap">
                <button
                  type="button"
                  onClick={() => {
                    setApplyMode('defaults');
                    setApplyPreview(null);
                  }}
                  className={`tab-chip ${applyMode === 'defaults' ? 'tab-chip--active' : ''}`}
                >
                  Reset to Shop Default Plans
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setApplyMode('custom');
                    setApplyPreview(null);
                  }}
                  className={`tab-chip ${applyMode === 'custom' ? 'tab-chip--active' : ''}`}
                >
                  Apply Custom Plans Table
                </button>
              </div>

              {applyMode === 'defaults' ? (
                <div className="surface-muted text-sm">
                  Clears per-product custom plan overrides so every product in{' '}
                  <strong>{applyTarget.name}</strong> uses the Shop Default Plans from Settings.
                </div>
              ) : (
                <div className="stack-sm">
                  <div className="table-scroll">
                    <table className="data-table">
                      <thead>
                        <tr>
                          <th>Active</th>
                          <th>Months</th>
                          <th>Mode</th>
                          <th>Markup %</th>
                          <th>Advance (opt.)</th>
                          <th>Monthly Kist</th>
                          <th>Note</th>
                          <th></th>
                        </tr>
                      </thead>
                      <tbody>
                        {applyRows.map((row, idx) => (
                          <tr key={row.uid}>
                            <td>
                              <input
                                type="checkbox"
                                checked={row.isActive}
                                onChange={(e) => {
                                  setApplyPreview(null);
                                  setApplyRows((prev) =>
                                    prev.map((r, i) => (i === idx ? { ...r, isActive: e.target.checked } : r))
                                  );
                                }}
                                className="checkbox-input"
                              />
                            </td>
                            <td>
                              <input
                                type="number"
                                min={1}
                                max={36}
                                value={row.months}
                                onChange={(e) => {
                                  setApplyPreview(null);
                                  setApplyRows((prev) =>
                                    prev.map((r, i) => (i === idx ? { ...r, months: e.target.value } : r))
                                  );
                                }}
                                className="input w-compact-num font-mono-num"
                              />
                            </td>
                            <td>
                              <select
                                value={row.mode}
                                onChange={(e) => {
                                  setApplyPreview(null);
                                  setApplyRows((prev) =>
                                    prev.map((r, i) =>
                                      i === idx ? { ...r, mode: e.target.value as 'percent' | 'fixed' } : r
                                    )
                                  );
                                }}
                                className="select"
                              >
                                <option value="percent">Percent %</option>
                                <option value="fixed">Fixed Price</option>
                              </select>
                            </td>
                            <td>
                              <input
                                type="number"
                                min={0}
                                max={100}
                                step="0.1"
                                value={row.markupPercent}
                                disabled={row.mode === 'fixed'}
                                onChange={(e) => {
                                  setApplyPreview(null);
                                  setApplyRows((prev) =>
                                    prev.map((r, i) =>
                                      i === idx ? { ...r, markupPercent: e.target.value } : r
                                    )
                                  );
                                }}
                                className="input w-compact-num font-mono-num"
                              />
                            </td>
                            <td>
                              <input
                                type="number"
                                min={0}
                                placeholder="Default"
                                value={row.advance}
                                onChange={(e) => {
                                  setApplyPreview(null);
                                  setApplyRows((prev) =>
                                    prev.map((r, i) => (i === idx ? { ...r, advance: e.target.value } : r))
                                  );
                                }}
                                className="input w-compact-price font-mono-num"
                              />
                            </td>
                            <td>
                              <input
                                type="number"
                                min={0}
                                disabled={row.mode !== 'fixed'}
                                placeholder={row.mode === 'fixed' ? 'Required' : 'Auto'}
                                value={row.kist}
                                onChange={(e) => {
                                  setApplyPreview(null);
                                  setApplyRows((prev) =>
                                    prev.map((r, i) => (i === idx ? { ...r, kist: e.target.value } : r))
                                  );
                                }}
                                className="input w-compact-price font-mono-num"
                              />
                            </td>
                            <td>
                              <input
                                value={row.note}
                                placeholder="Optional"
                                onChange={(e) =>
                                  setApplyRows((prev) =>
                                    prev.map((r, i) => (i === idx ? { ...r, note: e.target.value } : r))
                                  )
                                }
                                className="input"
                              />
                            </td>
                            <td>
                              <button
                                type="button"
                                aria-label="Remove plan row"
                                onClick={() => {
                                  setApplyPreview(null);
                                  setApplyRows((prev) => prev.filter((_, i) => i !== idx));
                                }}
                                className="icon-btn icon-btn--danger"
                              >
                                <Trash2 size={14} />
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setApplyPreview(null);
                      setApplyRows((prev) => [
                        ...prev,
                        {
                          uid: makeUid(),
                          months: '12',
                          mode: 'percent',
                          advanceMode: 'flexible',
                          advance: '',
                          markupPercent: '20',
                          kist: '',
                          totalPayable: '',
                          note: '',
                          isActive: true,
                        },
                      ]);
                    }}
                    className="btn btn-outline btn-sm phase-e-fit-btn"
                  >
                    <Plus size={14} />
                    <span>Add Plan Row</span>
                  </button>
                </div>
              )}

              {applyPreview && (
                <div className="alert alert-warning stack-xs">
                  <strong>
                    Preview confirmed: {applyPreview.productCount} product(s) in {applyPreview.categoryName} will be updated.
                  </strong>
                  <span className="text-xs">
                    Sample: {applyPreview.sampleProducts.join(', ')}
                    {applyPreview.productCount > applyPreview.sampleProducts.length ? '...' : ''}
                  </span>
                </div>
              )}

              <div className="row-end">
                <button
                  type="button"
                  onClick={() => {
                    setApplyTarget(null);
                    setApplyPreview(null);
                  }}
                  className="btn btn-outline btn-sm"
                >
                  Cancel
                </button>
                {!applyPreview ? (
                  <button
                    type="button"
                    disabled={Boolean(busy) || (applyMode === 'custom' && applyRows.length === 0)}
                    onClick={() => void handlePreviewApply()}
                    className="btn btn-outline-primary btn-sm"
                  >
                    Preview Impact
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={Boolean(busy)}
                    onClick={() => void handleConfirmApply()}
                    className="btn btn-primary btn-sm"
                  >
                    Confirm &amp; Apply to {applyPreview.productCount} Product(s)
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
