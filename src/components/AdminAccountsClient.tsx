'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { Filter, Search } from 'lucide-react';
import {
  getAccountStatusPillClass,
  type AccountsPageData,
} from '../lib/adminWorkflowPure';
import { formatDatePK, formatRs } from '../lib/installment';
import type { AccountStatus } from '../types/store';

interface AdminAccountsClientProps {
  initialData: AccountsPageData;
}

const STATUS_TABS: Array<'All' | AccountStatus> = [
  'All',
  'Active',
  'Completed',
  'Defaulted',
  'Cancelled',
];

export function AdminAccountsClient({ initialData }: AdminAccountsClientProps) {
  const [data, setData] = useState<AccountsPageData>(initialData);
  const [status, setStatus] = useState<'All' | AccountStatus>('All');
  const [search, setSearch] = useState('');
  const [limit, setLimit] = useState(initialData.limit || 20);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  async function loadPage(opts: {
    nextStatus?: 'All' | AccountStatus;
    nextQ?: string;
    nextPage?: number;
    nextLimit?: number;
  }) {
    const targetStatus = opts.nextStatus ?? status;
    const targetQ = opts.nextQ ?? search;
    const targetPage = opts.nextPage ?? 1;
    const targetLimit = opts.nextLimit ?? limit;

    setLoading(true);
    setError('');
    try {
      const qs = new URLSearchParams();
      if (targetStatus !== 'All') qs.set('status', targetStatus);
      if (targetQ.trim()) qs.set('q', targetQ.trim());
      qs.set('page', String(targetPage));
      qs.set('limit', String(targetLimit));

      const res = await fetch(`/api/admin/accounts?${qs.toString()}`, {
        credentials: 'same-origin',
        cache: 'no-store',
      });
      const json = (await res.json().catch(() => null)) as {
        success?: boolean;
        message?: string;
        data?: AccountsPageData;
      } | null;

      if (!res.ok || !json?.success || !json.data) {
        setError(json?.message || 'Could not load accounts.');
        return;
      }
      setData(json.data);
    } catch {
      setError('Network error while loading accounts.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="stack-md">
      <div className="row-between">
        <div>
          <h1 className="page-title">Installment Accounts</h1>
          <p className="text-sm text-muted">
            Phone numbers are masked in the list. Open an account to inspect the full kist ledger, customer history, and settlement controls.
          </p>
        </div>
        <span className="status-pill status-pill--neutral font-mono-num">
          {data.total} matching
        </span>
      </div>

      {/* Status Tabs */}
      <div className="phase-c-tab-bar" role="tablist" aria-label="Account status filter">
        {STATUS_TABS.map((tab) => {
          const active = status === tab;
          return (
            <button
              key={tab}
              type="button"
              role="tab"
              aria-selected={active}
              className={`phase-c-tab${active ? ' phase-c-tab--active' : ''}`}
              onClick={() => {
                setStatus(tab);
                void loadPage({ nextStatus: tab, nextPage: 1 });
              }}
            >
              <span>{tab}</span>
              <span className="phase-c-tab-count font-mono-num">
                {data.statusCounts[tab] ?? 0}
              </span>
            </button>
          );
        })}
      </div>

      {/* Search Bar */}
      <section className="card stack-sm">
        <div className="row-between">
          <button
            type="button"
            className="btn btn-outline btn-sm admin-filters-toggle"
            onClick={() => setFiltersOpen((v) => !v)}
            aria-expanded={filtersOpen}
          >
            <Filter size={14} />
            <span>{filtersOpen ? 'Hide Filters' : 'Filters'}</span>
          </button>
          <span className="text-xs text-muted">
            Page {data.page} of {data.totalPages} (max 100 rows)
          </span>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            void loadPage({ nextPage: 1 });
          }}
          className={`phase-c-filter-form${filtersOpen ? ' phase-c-filter-form--open' : ''}`}
        >
          <div className="field phase-c-filter-grow">
            <label htmlFor="acc-search" className="field-label">Search</label>
            <input
              id="acc-search"
              type="search"
              className="input"
              placeholder="Account #, customer name, phone, or item"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>

          <div className="field">
            <label htmlFor="acc-limit" className="field-label">Rows</label>
            <select
              id="acc-limit"
              className="select"
              value={limit}
              onChange={(e) => {
                const next = Number(e.target.value);
                setLimit(next);
                void loadPage({ nextLimit: next, nextPage: 1 });
              }}
            >
              <option value={20}>20</option>
              <option value={50}>50</option>
              <option value={100}>100</option>
            </select>
          </div>

          <div className="row-wrap phase-c-filter-actions">
            <button type="submit" className="btn btn-primary btn-sm" disabled={loading}>
              <Search size={14} />
              <span>{loading ? 'Loading...' : 'Search'}</span>
            </button>
            <button
              type="button"
              className="btn btn-outline btn-sm"
              onClick={() => {
                setSearch('');
                setStatus('All');
                void loadPage({ nextStatus: 'All', nextQ: '', nextPage: 1 });
              }}
              disabled={loading}
            >
              Reset
            </button>
          </div>
        </form>
      </section>

      {error && (
        <div className="alert alert-danger" role="alert">
          <span className="text-sm">{error}</span>
        </div>
      )}

      <section className="card stack-sm">
        {data.items.length === 0 ? (
          <p className="text-sm text-muted">No accounts match the current filters.</p>
        ) : (
          <div className="table-scroll">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Account #</th>
                  <th>Customer</th>
                  <th>Phone (Masked)</th>
                  <th>Product</th>
                  <th className="text-end">Total Payable</th>
                  <th className="text-end">Paid</th>
                  <th className="text-end">Balance</th>
                  <th>Overdue</th>
                  <th>Status</th>
                  <th>Delivered</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {data.items.map((row) => (
                  <tr key={row.id}>
                    <td className="font-mono-num">{row.accountNo}</td>
                    <td>{row.customerName}</td>
                    <td className="font-mono-num">{row.maskedPhone}</td>
                    <td>{row.productName}</td>
                    <td className="text-end font-mono-num">{formatRs(row.totalPayable)}</td>
                    <td className="text-end font-mono-num">{formatRs(row.totalPaid)}</td>
                    <td className="text-end font-mono-num font-semibold">{formatRs(row.balance)}</td>
                    <td>
                      {row.overdueKistsCount > 0 ? (
                        <span className="status-pill status-pill--danger">
                          {row.overdueKistsCount} late ({row.maxDaysLate}d)
                        </span>
                      ) : (
                        <span className="text-xs text-muted">OK</span>
                      )}
                    </td>
                    <td>
                      <span className={getAccountStatusPillClass(row.status)}>{row.status}</span>
                    </td>
                    <td className="text-xs text-muted">{formatDatePK(row.deliveryDate)}</td>
                    <td>
                      <Link
                        href={`/admin/accounts/${encodeURIComponent(row.id)}`}
                        className="btn btn-outline btn-sm"
                      >
                        Ledger
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        <div className="row-between">
          <span className="text-xs text-muted">
            Showing {data.items.length} of {data.total} accounts
          </span>
          <div className="row-wrap">
            <button
              type="button"
              className="btn btn-outline btn-sm"
              disabled={loading || data.page <= 1}
              onClick={() => void loadPage({ nextPage: data.page - 1 })}
            >
              Previous
            </button>
            <span className="text-xs font-mono-num">
              Page {data.page} / {data.totalPages}
            </span>
            <button
              type="button"
              className="btn btn-outline btn-sm"
              disabled={loading || data.page >= data.totalPages}
              onClick={() => void loadPage({ nextPage: data.page + 1 })}
            >
              Next
            </button>
          </div>
        </div>
      </section>
    </div>
  );
}
