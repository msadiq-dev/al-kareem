'use client';

import Link from 'next/link';
import React, { useCallback, useState } from 'react';
import {
  Edit3,
  FileSpreadsheet,
  FolderKanban,
  ImageOff,
  Plus,
  RefreshCw,
  Search,
} from 'lucide-react';
import type { ProductListRow, ProductsPageData } from '../lib/adminCataloguePure';
import { formatRs, optimizeImageUrl } from '../lib/installment';

interface AdminProductsClientProps {
  initialData: ProductsPageData;
  initialFilters?: {
    status?: string;
    category?: string;
    stock?: string;
    q?: string;
  };
}

export const AdminProductsClient: React.FC<AdminProductsClientProps> = ({
  initialData,
  initialFilters,
}) => {
  const [data, setData] = useState<ProductsPageData>(initialData);
  const [status, setStatus] = useState(initialFilters?.status || 'all');
  const [category, setCategory] = useState(initialFilters?.category || 'all');
  const [stock, setStock] = useState(initialFilters?.stock || 'all');
  const [q, setQ] = useState(initialFilters?.q || '');
  const [loading, setLoading] = useState(false);
  const [togglingId, setTogglingId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState('');
  const [okMsg, setOkMsg] = useState('');

  const fetchPage = useCallback(
    async (opts: {
      page?: number;
      status?: string;
      category?: string;
      stock?: string;
      q?: string;
    }) => {
      setLoading(true);
      setErrorMsg('');
      try {
        const nextStatus = opts.status ?? status;
        const nextCat = opts.category ?? category;
        const nextStock = opts.stock ?? stock;
        const nextQ = opts.q ?? q;
        const nextPage = opts.page ?? 1;

        const params = new URLSearchParams();
        params.set('limit', String(data.limit || 20));
        params.set('page', String(nextPage));
        if (nextStatus !== 'all') params.set('status', nextStatus);
        if (nextCat !== 'all') params.set('category', nextCat);
        if (nextStock !== 'all') params.set('stock', nextStock);
        if (nextQ.trim()) params.set('q', nextQ.trim());

        const res = await fetch(`/api/admin/products?${params.toString()}`, {
          credentials: 'same-origin',
        });
        const json = await res.json().catch(() => null);
        if (!res.ok || !json?.success || !json.data) {
          setErrorMsg(json?.message || json?.error || 'Could not load products.');
          return;
        }
        setData(json.data as ProductsPageData);
      } catch {
        setErrorMsg('Network error loading products.');
      } finally {
        setLoading(false);
      }
    },
    [category, data.limit, q, status, stock]
  );

  async function handleToggleActive(row: ProductListRow) {
    setTogglingId(row.id);
    setErrorMsg('');
    setOkMsg('');
    try {
      const res = await fetch(`/api/admin/products/${encodeURIComponent(row.id)}`, {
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
        setErrorMsg(json?.message || json?.error || 'Could not update product visibility.');
        return;
      }
      setOkMsg(`${row.name} marked ${!row.isActive ? 'Active' : 'Inactive'}.`);
      await fetchPage({ page: data.page });
    } catch {
      setErrorMsg('Network error updating product status.');
    } finally {
      setTogglingId(null);
    }
  }

  function handleStatusTab(nextStatus: string) {
    setStatus(nextStatus);
    void fetchPage({ page: 1, status: nextStatus });
  }

  function handleFilterSubmit(e: React.FormEvent) {
    e.preventDefault();
    void fetchPage({ page: 1 });
  }

  function handleReset() {
    setStatus('all');
    setCategory('all');
    setStock('all');
    setQ('');
    void fetchPage({ page: 1, status: 'all', category: 'all', stock: 'all', q: '' });
  }

  return (
    <div className="stack-md">
      <div className="row-between">
        <div>
          <h1 className="page-title">Products Catalogue</h1>
          <p className="text-sm text-muted">
            Server-paginated inventory with installment plan summaries, stock alerts, and quick visibility toggles.
          </p>
        </div>
        <div className="row-wrap">
          <Link href="/admin/categories" className="btn btn-outline btn-sm">
            <FolderKanban size={15} />
            <span>Categories</span>
          </Link>
          <Link href="/admin/ai/import" className="btn btn-outline-primary btn-sm">
            <FileSpreadsheet size={15} />
            <span>AI Price Import</span>
          </Link>
          <Link href="/admin/products/new" className="btn btn-primary btn-sm">
            <Plus size={15} />
            <span>Add Product</span>
          </Link>
        </div>
      </div>

      {/* Status Tabs */}
      <div className="phase-c-tab-bar" role="tablist" aria-label="Product status filter">
        {[
          { key: 'all', label: 'All Products', count: data.counts.all },
          { key: 'active', label: 'Active', count: data.counts.active },
          { key: 'inactive', label: 'Inactive / Drafts', count: data.counts.inactive },
        ].map((tab) => (
          <button
            key={tab.key}
            type="button"
            role="tab"
            aria-selected={status === tab.key}
            onClick={() => handleStatusTab(tab.key)}
            className={`phase-c-tab ${status === tab.key ? 'phase-c-tab--active' : ''}`}
          >
            <span>{tab.label}</span>
            <span className="phase-c-tab-count font-mono-num">{tab.count}</span>
          </button>
        ))}
        <button
          type="button"
          onClick={() => {
            const nextStock = stock === 'low' ? 'all' : 'low';
            setStock(nextStock);
            void fetchPage({ page: 1, stock: nextStock });
          }}
          className={`phase-c-tab ${stock === 'low' ? 'phase-c-tab--active' : ''}`}
        >
          <span>Low Stock (1–3)</span>
          <span className="phase-c-tab-count font-mono-num">{data.counts.lowStock}</span>
        </button>
        <button
          type="button"
          onClick={() => {
            const nextStock = stock === 'out' ? 'all' : 'out';
            setStock(nextStock);
            void fetchPage({ page: 1, stock: nextStock });
          }}
          className={`phase-c-tab ${stock === 'out' ? 'phase-c-tab--active' : ''}`}
        >
          <span>Out of Stock</span>
          <span className="phase-c-tab-count font-mono-num">{data.counts.outOfStock}</span>
        </button>
      </div>

      {/* Filters */}
      <form onSubmit={handleFilterSubmit} className="card phase-c-filter-form phase-c-filter-form--open">
        <div className="phase-c-filter-grow">
          <label htmlFor="prod-search-q" className="label">Search name, brand, or slug</label>
          <div className="phase-e-search-wrap">
            <Search size={15} className="phase-e-search-icon" aria-hidden="true" />
            <input
              id="prod-search-q"
              type="search"
              placeholder="e.g. Dawlance, Honda, AC..."
              value={q}
              onChange={(e) => setQ(e.target.value)}
              className="input phase-e-search-input"
            />
          </div>
        </div>

        <div>
          <label htmlFor="prod-filter-cat" className="label">Category</label>
          <select
            id="prod-filter-cat"
            value={category}
            onChange={(e) => {
              const val = e.target.value;
              setCategory(val);
              void fetchPage({ page: 1, category: val });
            }}
            className="select"
          >
            <option value="all">All categories</option>
            {data.categories.map((c) => (
              <option key={c.slug} value={c.slug}>
                {c.name}{c.isActive ? '' : ' (Inactive)'}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label htmlFor="prod-filter-stock" className="label">Stock</label>
          <select
            id="prod-filter-stock"
            value={stock}
            onChange={(e) => {
              const val = e.target.value;
              setStock(val);
              void fetchPage({ page: 1, stock: val });
            }}
            className="select"
          >
            <option value="all">Any stock</option>
            <option value="in_stock">In stock (&gt;3)</option>
            <option value="low">Low stock (1–3)</option>
            <option value="out">Out of stock (0)</option>
          </select>
        </div>

        <div className="row-wrap phase-c-filter-actions">
          <button type="submit" disabled={loading} className="btn btn-primary btn-sm">
            Apply
          </button>
          <button type="button" disabled={loading} onClick={handleReset} className="btn btn-outline btn-sm">
            Reset
          </button>
          <button
            type="button"
            disabled={loading}
            onClick={() => void fetchPage({ page: data.page })}
            className="btn btn-outline btn-sm"
            aria-label="Refresh products"
          >
            <RefreshCw size={14} />
          </button>
        </div>
      </form>

      {errorMsg && <div className="alert alert-danger">{errorMsg}</div>}
      {okMsg && <div className="alert alert-success">{okMsg}</div>}

      {/* Table */}
      <div className="card stack-sm">
        <div className="row-between">
          <span className="text-xs text-muted">
            Showing {data.items.length} of {data.total} product(s) · Page {data.page} of {data.totalPages}
          </span>
          {loading && <span className="text-xs text-muted">Loading...</span>}
        </div>

        {data.items.length === 0 ? (
          <div className="surface-muted stack-xs">
            <p className="text-sm fw-600">No products match the current filters.</p>
            <p className="text-xs text-muted">Adjust your search or add a new product to the catalogue.</p>
          </div>
        ) : (
          <div className="table-scroll">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Product</th>
                  <th>Category</th>
                  <th className="text-end">Cash Price</th>
                  <th className="text-end">Stock</th>
                  <th>Installment Plans</th>
                  <th>Visibility</th>
                  <th className="text-end">Actions</th>
                </tr>
              </thead>
              <tbody>
                {data.items.map((row) => (
                  <tr key={row.id}>
                    <td>
                      <div className="phase-e-prod-cell">
                        {row.thumbnailUrl ? (
                          <img
                            src={optimizeImageUrl(row.thumbnailUrl, 120)}
                            alt={row.thumbnailAlt}
                            width={48}
                            height={48}
                            loading="lazy"
                            className="phase-e-thumb"
                          />
                        ) : (
                          <div className="phase-e-thumb-empty" aria-hidden="true">
                            <ImageOff size={16} />
                          </div>
                        )}
                        <div className="stack-xs">
                          <Link
                            href={`/admin/products/${encodeURIComponent(row.id)}`}
                            className="phase-e-prod-title"
                          >
                            {row.name}
                          </Link>
                          <span className="text-xs text-muted">
                            {row.brand}
                            {row.isFeatured ? ' · Featured' : ''}
                          </span>
                        </div>
                      </div>
                    </td>
                    <td className="text-sm">{row.categoryName}</td>
                    <td className="text-end font-mono-num">
                      <span className="fw-600">{formatRs(row.cashPrice)}</span>
                      {typeof row.oldPrice === 'number' && row.oldPrice > row.cashPrice && (
                        <div className="text-xs text-muted price-old-strike">
                          {formatRs(row.oldPrice)}
                        </div>
                      )}
                    </td>
                    <td className="text-end font-mono-num">
                      <span
                        className={`status-pill ${
                          row.stock <= 0
                            ? 'status-pill--danger'
                            : row.stock <= 3
                            ? 'status-pill--warning'
                            : 'status-pill--info'
                        }`}
                      >
                        {row.stock}
                      </span>
                    </td>
                    <td className="text-xs">{row.planSummary}</td>
                    <td>
                      <button
                        type="button"
                        disabled={togglingId === row.id}
                        onClick={() => void handleToggleActive(row)}
                        className={`status-pill phase-e-toggle-pill ${
                          row.isActive ? 'status-pill--info' : 'status-pill--neutral'
                        }`}
                        aria-label={`Toggle ${row.name} visibility`}
                      >
                        {togglingId === row.id
                          ? 'Updating...'
                          : row.isActive
                          ? 'Active'
                          : 'Inactive'}
                      </button>
                    </td>
                    <td className="text-end">
                      <Link
                        href={`/admin/products/${encodeURIComponent(row.id)}`}
                        className="btn btn-outline btn-sm"
                      >
                        <Edit3 size={14} />
                        <span>Edit</span>
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {/* Pagination */}
        {data.totalPages > 1 && (
          <div className="row-between divider-top">
            <span className="text-xs text-muted">
              Page {data.page} of {data.totalPages} ({data.limit} per page)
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
    </div>
  );
};
