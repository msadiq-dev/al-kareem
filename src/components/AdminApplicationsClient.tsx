'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { Filter, Search } from 'lucide-react';
import {
  getAppStatusPillClass,
  type ApplicationsPageData,
} from '../lib/adminWorkflowPure';
import { formatDatePK, formatRs } from '../lib/installment';
import type { ApplicationStatus } from '../types/store';

interface AdminApplicationsClientProps {
  initialData: ApplicationsPageData;
}

const STATUS_TABS: Array<'All' | ApplicationStatus> = [
  'All',
  'Pending',
  'Under Review',
  'Approved',
  'Delivered',
  'Rejected',
  'Cancelled',
];

export function AdminApplicationsClient({ initialData }: AdminApplicationsClientProps) {
  const [data, setData] = useState<ApplicationsPageData>(initialData);
  const [status, setStatus] = useState<'All' | ApplicationStatus>('All');
  const [search, setSearch] = useState('');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [limit, setLimit] = useState(initialData.limit || 20);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  async function loadPage(opts: {
    nextStatus?: 'All' | ApplicationStatus;
    nextQ?: string;
    nextFrom?: string;
    nextTo?: string;
    nextPage?: number;
    nextLimit?: number;
  }) {
    const targetStatus = opts.nextStatus ?? status;
    const targetQ = opts.nextQ ?? search;
    const targetFrom = opts.nextFrom ?? fromDate;
    const targetTo = opts.nextTo ?? toDate;
    const targetPage = opts.nextPage ?? 1;
    const targetLimit = opts.nextLimit ?? limit;

    setLoading(true);
    setError('');
    try {
      const qs = new URLSearchParams();
      if (targetStatus !== 'All') qs.set('status', targetStatus);
      if (targetQ.trim()) qs.set('q', targetQ.trim());
      if (targetFrom) qs.set('from', targetFrom);
      if (targetTo) qs.set('to', targetTo);
      qs.set('page', String(targetPage));
      qs.set('limit', String(targetLimit));

      const res = await fetch(`/api/admin/applications?${qs.toString()}`, {
        credentials: 'same-origin',
        cache: 'no-store',
      });
      const json = (await res.json().catch(() => null)) as {
        success?: boolean;
        message?: string;
        data?: ApplicationsPageData;
      } | null;

      if (!res.ok || !json?.success || !json.data) {
        setError(json?.message || 'Could not load applications.');
        return;
      }
      setData(json.data);
    } catch {
      setError('Network error while loading applications.');
    } finally {
      setLoading(false);
    }
  }

  function handleSelectStatus(tab: 'All' | ApplicationStatus) {
    setStatus(tab);
    void loadPage({ nextStatus: tab, nextPage: 1 });
  }

  function handleSearchSubmit(e: React.FormEvent) {
    e.preventDefault();
    void loadPage({ nextPage: 1 });
  }

  function handleResetFilters() {
    setSearch('');
    setFromDate('');
    setToDate('');
    setStatus('All');
    void loadPage({ nextStatus: 'All', nextQ: '', nextFrom: '', nextTo: '', nextPage: 1 });
  }

  return (
    <div className="stack-md">
      <div className="row-between">
        <div>
          <h1 className="page-title">Applications</h1>
          <p className="text-sm text-muted">
            Phone and CNIC numbers are masked in the list. Open a row to review full details and signed documents.
          </p>
        </div>
        <span className="status-pill status-pill--neutral font-mono-num">
          {data.total} matching
        </span>
      </div>

      {/* Status Tabs with Counts */}
      <div className="phase-c-tab-bar" role="tablist" aria-label="Application status filter">
        {STATUS_TABS.map((tab) => {
          const count = data.statusCounts[tab] ?? 0;
          const active = status === tab;
          return (
            <button
              key={tab}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => handleSelectStatus(tab)}
              className={`phase-c-tab${active ? ' phase-c-tab--active' : ''}`}
            >
              <span>{tab}</span>
              <span className="phase-c-tab-count font-mono-num">{count}</span>
            </button>
          );
        })}
      </div>

      {/* Search & Date Filters */}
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
            Page {data.page} of {data.totalPages} (max 100 rows per page)
          </span>
        </div>

        <form
          onSubmit={handleSearchSubmit}
          className={`phase-c-filter-form${filtersOpen ? ' phase-c-filter-form--open' : ''}`}
        >
          <div className="field phase-c-filter-grow">
            <label htmlFor="app-search" className="field-label">
              Search
            </label>
            <input
              id="app-search"
              type="search"
              className="input"
              placeholder="Name, phone, application #, or product"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>

          <div className="field">
            <label htmlFor="app-from" className="field-label">
              From Date
            </label>
            <input
              id="app-from"
              type="date"
              className="input"
              value={fromDate}
              onChange={(e) => setFromDate(e.target.value)}
            />
          </div>

          <div className="field">
            <label htmlFor="app-to" className="field-label">
              To Date
            </label>
            <input
              id="app-to"
              type="date"
              className="input"
              value={toDate}
              onChange={(e) => setToDate(e.target.value)}
            />
          </div>

          <div className="field">
            <label htmlFor="app-limit" className="field-label">
              Rows
            </label>
            <select
              id="app-limit"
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
              <span>{loading ? 'Loading...' : 'Apply'}</span>
            </button>
            <button
              type="button"
              className="btn btn-outline btn-sm"
              onClick={handleResetFilters}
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

      {/* Paginated Applications Table */}
      <section className="card stack-sm">
        {data.items.length === 0 ? (
          <p className="text-sm text-muted">No applications match the current filters.</p>
        ) : (
          <div className="table-scroll">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Application #</th>
                  <th>Applicant</th>
                  <th>Phone (Masked)</th>
                  <th>CNIC (Masked)</th>
                  <th>Product</th>
                  <th>Plan</th>
                  <th>Flags</th>
                  <th>Status</th>
                  <th>Submitted</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {data.items.map((row) => (
                  <tr key={row.id}>
                    <td className="font-mono-num">{row.applicationNo}</td>
                    <td>{row.applicantName}</td>
                    <td className="font-mono-num">{row.maskedPhone}</td>
                    <td className="font-mono-num">{row.maskedCnic}</td>
                    <td>{row.productName}</td>
                    <td className="text-xs font-mono-num">
                      {row.months}m · Adv {formatRs(row.advance)}
                      <br />
                      {formatRs(row.monthlyKist)}/mo
                    </td>
                    <td>
                      {row.riskFlagsCount > 0 ? (
                        <span
                          className={`status-pill ${
                            row.highRiskCount > 0 ? 'status-pill--danger' : 'status-pill--warning'
                          }`}
                        >
                          {row.riskFlagsCount} flag{row.riskFlagsCount === 1 ? '' : 's'}
                        </span>
                      ) : (
                        <span className="text-xs text-muted">None</span>
                      )}
                    </td>
                    <td>
                      <span className={getAppStatusPillClass(row.status)}>{row.status}</span>
                    </td>
                    <td className="text-xs text-muted">{formatDatePK(row.createdAt)}</td>
                    <td>
                      <Link
                        href={`/admin/applications/${encodeURIComponent(row.id)}`}
                        className="btn btn-outline btn-sm"
                      >
                        Review
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {/* Pagination Controls */}
        <div className="row-between">
          <span className="text-xs text-muted">
            Showing {data.items.length} of {data.total} applications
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
