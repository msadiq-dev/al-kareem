'use client';

import React, { useState } from 'react';
import {
  AlertCircle,
  ChevronLeft,
  ChevronRight,
  Download,
  Filter,
  Search,
  ShieldCheck,
} from 'lucide-react';
import { formatRs } from '../lib/installment';
import type {
  ApplicationStatsSummary,
  CustomerOutstandingRow,
  MonthlyCollectionRow,
  PaginatedResult,
  ProductSalesReportRow,
} from '../lib/adminReportsPure';
import type { AuditLogEntry } from '../types/store';

interface AdminReportsClientProps {
  initialFrom?: string;
  initialTo?: string;
  initialMonthly: MonthlyCollectionRow[];
  initialProducts: ProductSalesReportRow[];
  initialOutstanding: PaginatedResult<CustomerOutstandingRow>;
  initialApplicationStats: ApplicationStatsSummary;
  initialAudit: PaginatedResult<AuditLogEntry> & { actions: string[]; entities: string[] };
}

function formatAuditTime(iso?: string): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString('en-PK', {
    timeZone: 'Asia/Karachi',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function AdminReportsClient({
  initialFrom = '',
  initialTo = '',
  initialMonthly,
  initialProducts,
  initialOutstanding,
  initialApplicationStats,
  initialAudit,
}: AdminReportsClientProps) {
  const [fromDate, setFromDate] = useState(initialFrom);
  const [toDate, setToDate] = useState(initialTo);
  const [loadingReports, setLoadingReports] = useState(false);
  const [reportError, setReportError] = useState('');

  const [monthly, setMonthly] = useState<MonthlyCollectionRow[]>(initialMonthly);
  const [products, setProducts] = useState<ProductSalesReportRow[]>(initialProducts);
  const [outstanding, setOutstanding] =
    useState<PaginatedResult<CustomerOutstandingRow>>(initialOutstanding);
  const [appStats, setAppStats] = useState<ApplicationStatsSummary>(initialApplicationStats);

  // Audit Log state
  const [audit, setAudit] = useState(initialAudit);
  const [auditAction, setAuditAction] = useState('');
  const [auditEntity, setAuditEntity] = useState('');
  const [auditSearch, setAuditSearch] = useState('');
  const [auditFrom, setAuditFrom] = useState(initialFrom);
  const [auditTo, setAuditTo] = useState(initialTo);
  const [loadingAudit, setLoadingAudit] = useState(false);
  const [auditError, setAuditError] = useState('');
  const [auditFiltersOpen, setAuditFiltersOpen] = useState(false);

  function csvHref(type: 'monthly' | 'products' | 'outstanding' | 'applications') {
    const qs = new URLSearchParams({ type, format: 'csv' });
    if (fromDate) qs.set('from', fromDate);
    if (toDate) qs.set('to', toDate);
    return `/api/admin/reports?${qs.toString()}`;
  }

  async function fetchReports(page = 1, nextFrom = fromDate, nextTo = toDate) {
    setLoadingReports(true);
    setReportError('');
    try {
      const qs = new URLSearchParams({ type: 'summary', page: String(page), limit: '20' });
      if (nextFrom) qs.set('from', nextFrom);
      if (nextTo) qs.set('to', nextTo);

      const res = await fetch(`/api/admin/reports?${qs.toString()}`, {
        method: 'GET',
        credentials: 'same-origin',
        cache: 'no-store',
      });
      const json = (await res.json().catch(() => null)) as {
        success?: boolean;
        message?: string;
        data?: {
          monthlyCollections: MonthlyCollectionRow[];
          productSales: ProductSalesReportRow[];
          customerOutstanding: PaginatedResult<CustomerOutstandingRow>;
          applicationStats: ApplicationStatsSummary;
        };
      } | null;

      if (!res.ok || !json?.success || !json.data) {
        setReportError(json?.message || 'Unable to load reports. Please try again.');
        return;
      }

      setMonthly(json.data.monthlyCollections);
      setProducts(json.data.productSales);
      setOutstanding(json.data.customerOutstanding);
      setAppStats(json.data.applicationStats);
    } catch {
      setReportError('Network error while loading reports.');
    } finally {
      setLoadingReports(false);
    }
  }

  async function fetchAudit(
    page = 1,
    overrides?: { action?: string; entity?: string; q?: string; from?: string; to?: string }
  ) {
    setLoadingAudit(true);
    setAuditError('');
    try {
      const qs = new URLSearchParams({ page: String(page), limit: '20' });
      const act = overrides?.action ?? auditAction;
      const ent = overrides?.entity ?? auditEntity;
      const q = overrides?.q ?? auditSearch;
      const f = overrides?.from ?? auditFrom;
      const t = overrides?.to ?? auditTo;

      if (act) qs.set('action', act);
      if (ent) qs.set('entity', ent);
      if (q.trim()) qs.set('q', q.trim());
      if (f) qs.set('from', f);
      if (t) qs.set('to', t);

      const res = await fetch(`/api/admin/audit?${qs.toString()}`, {
        method: 'GET',
        credentials: 'same-origin',
        cache: 'no-store',
      });
      const json = (await res.json().catch(() => null)) as {
        success?: boolean;
        message?: string;
        data?: PaginatedResult<AuditLogEntry> & { actions: string[]; entities: string[] };
      } | null;

      if (!res.ok || !json?.success || !json.data) {
        setAuditError(json?.message || 'Unable to load audit log.');
        return;
      }

      setAudit(json.data);
    } catch {
      setAuditError('Network error while loading audit log.');
    } finally {
      setLoadingAudit(false);
    }
  }

  return (
    <div className="stack-md">
      <div className="row-between">
        <div>
          <h1 className="page-title">Reports &amp; Audit Log</h1>
          <p className="text-sm text-muted">
            All metrics are computed directly from MongoDB aggregations. CSV exports use UTF-8 with BOM and formula-injection protection.
          </p>
        </div>
      </div>

      {/* Global Date-Range Filter for Reports */}
      <form
        className="card row-wrap"
        onSubmit={(e) => {
          e.preventDefault();
          void fetchReports(1);
        }}
      >
        <div>
          <label htmlFor="report-from" className="label">
            From Date
          </label>
          <input
            id="report-from"
            type="date"
            value={fromDate}
            onChange={(e) => setFromDate(e.target.value)}
            className="input"
          />
        </div>
        <div>
          <label htmlFor="report-to" className="label">
            To Date
          </label>
          <input
            id="report-to"
            type="date"
            value={toDate}
            onChange={(e) => setToDate(e.target.value)}
            className="input"
          />
        </div>
        <div className="row-wrap">
          <button type="submit" disabled={loadingReports} className="btn btn-primary btn-sm">
            {loadingReports ? 'Loading...' : 'Apply Date Filter'}
          </button>
          <button
            type="button"
            disabled={loadingReports}
            className="btn btn-outline btn-sm"
            onClick={() => {
              setFromDate('');
              setToDate('');
              void fetchReports(1, '', '');
            }}
          >
            Clear
          </button>
        </div>
      </form>

      {reportError && (
        <div className="alert alert-danger" role="alert">
          <AlertCircle size={16} />
          <span>{reportError}</span>
        </div>
      )}

      {/* 1. Monthly Collection */}
      <section className="card stack-sm">
        <div className="row-between">
          <div>
            <h2 className="card-title">Monthly Collection</h2>
            <p className="text-xs text-muted">Verified payments grouped by month (online vs cash)</p>
          </div>
          <a href={csvHref('monthly')} className="btn btn-outline btn-sm" download>
            <Download size={14} />
            <span>Export CSV</span>
          </a>
        </div>
        {monthly.length === 0 ? (
          <p className="text-sm text-muted">No verified collections found for the selected range.</p>
        ) : (
          <div className="table-scroll">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Month</th>
                  <th>Count</th>
                  <th>Online</th>
                  <th>Cash</th>
                  <th>Total Collected</th>
                </tr>
              </thead>
              <tbody>
                {monthly.map((row) => (
                  <tr key={row.month}>
                    <td className="font-mono-num">{row.month}</td>
                    <td className="font-mono-num">{row.count}</td>
                    <td className="font-mono-num">{formatRs(row.onlineAmount)}</td>
                    <td className="font-mono-num">{formatRs(row.cashAmount)}</td>
                    <td className="font-mono-num badge-text-primary">{formatRs(row.totalAmount)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* 2. Product-wise Installment Sales */}
      <section className="card stack-sm">
        <div className="row-between">
          <div>
            <h2 className="card-title">Product-wise Installment Sales</h2>
            <p className="text-xs text-muted">Accounts, financed volume, collected, and remaining balance</p>
          </div>
          <a href={csvHref('products')} className="btn btn-outline btn-sm" download>
            <Download size={14} />
            <span>Export CSV</span>
          </a>
        </div>
        {products.length === 0 ? (
          <p className="text-sm text-muted">No installment sales found for the selected range.</p>
        ) : (
          <div className="table-scroll">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Product</th>
                  <th>Accounts</th>
                  <th>Financed Volume</th>
                  <th>Collected</th>
                  <th>Remaining Balance</th>
                </tr>
              </thead>
              <tbody>
                {products.map((row) => (
                  <tr key={row.productName}>
                    <td>{row.productName}</td>
                    <td className="font-mono-num">{row.accountsCount}</td>
                    <td className="font-mono-num">{formatRs(row.financedVolume)}</td>
                    <td className="font-mono-num badge-text-primary">{formatRs(row.collectedVolume)}</td>
                    <td className="font-mono-num">{formatRs(row.balanceVolume)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* 3. Outstanding by Customer (Server-paginated: 20 default, max 100) */}
      <section className="card stack-sm">
        <div className="row-between">
          <div>
            <h2 className="card-title">Outstanding by Customer</h2>
            <p className="text-xs text-muted">
              Active accounts grouped by customer ({outstanding.total} total, phone masked)
            </p>
          </div>
          <a href={csvHref('outstanding')} className="btn btn-outline btn-sm" download>
            <Download size={14} />
            <span>Export CSV</span>
          </a>
        </div>
        {outstanding.items.length === 0 ? (
          <p className="text-sm text-muted">No active outstanding balances for the selected range.</p>
        ) : (
          <>
            <div className="table-scroll">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Customer</th>
                    <th>Phone (Masked)</th>
                    <th>Active Accounts</th>
                    <th>Total Payable</th>
                    <th>Total Paid</th>
                    <th>Balance</th>
                  </tr>
                </thead>
                <tbody>
                  {outstanding.items.map((row) => (
                    <tr key={row.customerId}>
                      <td>{row.customerName}</td>
                      <td className="font-mono-num">{row.maskedPhone}</td>
                      <td className="font-mono-num">{row.accountsCount}</td>
                      <td className="font-mono-num">{formatRs(row.totalPayable)}</td>
                      <td className="font-mono-num badge-text-primary">{formatRs(row.totalPaid)}</td>
                      <td className="font-mono-num text-danger">{formatRs(row.balance)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="row-between text-xs text-muted">
              <span>
                Page {outstanding.page} of {outstanding.totalPages} ({outstanding.total} customers)
              </span>
              <div className="row-wrap">
                <button
                  type="button"
                  className="btn btn-outline btn-sm"
                  disabled={loadingReports || outstanding.page <= 1}
                  onClick={() => void fetchReports(outstanding.page - 1)}
                >
                  <ChevronLeft size={14} />
                  <span>Previous</span>
                </button>
                <button
                  type="button"
                  className="btn btn-outline btn-sm"
                  disabled={loadingReports || outstanding.page >= outstanding.totalPages}
                  onClick={() => void fetchReports(outstanding.page + 1)}
                >
                  <span>Next</span>
                  <ChevronRight size={14} />
                </button>
              </div>
            </div>
          </>
        )}
      </section>

      {/* 4. Application Statistics */}
      <section className="card stack-sm">
        <div className="row-between">
          <div>
            <h2 className="card-title">Application Statistics</h2>
            <p className="text-xs text-muted">Total applications: {appStats.total}</p>
          </div>
          <a href={csvHref('applications')} className="btn btn-outline btn-sm" download>
            <Download size={14} />
            <span>Export CSV</span>
          </a>
        </div>
        <div className="table-scroll">
          <table className="data-table">
            <thead>
              <tr>
                <th>Status</th>
                <th>Count</th>
                <th>Total Financed Volume</th>
              </tr>
            </thead>
            <tbody>
              {appStats.byStatus.map((row) => (
                <tr key={row.status}>
                  <td>
                    <span className="status-pill status-pill--neutral">{row.status}</span>
                  </td>
                  <td className="font-mono-num">{row.count}</td>
                  <td className="font-mono-num">{formatRs(row.totalFinanced)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* 5. Audit Log Viewer (ADM-14, Strictly Redacted, Server-Paginated) */}
      <section className="card stack-sm" id="audit-log">
        <div className="row-between">
          <div>
            <div className="row-wrap">
              <ShieldCheck size={18} className="text-primary" />
              <h2 className="card-title">Audit Log</h2>
            </div>
            <p className="text-xs text-muted">
              CNIC, full phone numbers, and transaction IDs are automatically redacted ({audit.total} entries).
            </p>
          </div>
          <button
            type="button"
            className="btn btn-outline btn-sm admin-filters-toggle"
            onClick={() => setAuditFiltersOpen((v) => !v)}
          >
            <Filter size={14} />
            <span>Filters</span>
          </button>
        </div>

        <form
          className={`admin-filters-panel ${auditFiltersOpen ? 'admin-filters-panel--open' : ''}`}
          onSubmit={(e) => {
            e.preventDefault();
            void fetchAudit(1);
          }}
        >
          <div className="row-wrap">
            <div>
              <label htmlFor="audit-action" className="label">
                Action
              </label>
              <select
                id="audit-action"
                value={auditAction}
                onChange={(e) => setAuditAction(e.target.value)}
                className="select"
              >
                <option value="">All Actions</option>
                {audit.actions.map((act) => (
                  <option key={act} value={act}>
                    {act}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="audit-entity" className="label">
                Entity
              </label>
              <select
                id="audit-entity"
                value={auditEntity}
                onChange={(e) => setAuditEntity(e.target.value)}
                className="select"
              >
                <option value="">All Entities</option>
                {audit.entities.map((ent) => (
                  <option key={ent} value={ent}>
                    {ent}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="audit-search" className="label">
                Search
              </label>
              <input
                id="audit-search"
                type="text"
                value={auditSearch}
                onChange={(e) => setAuditSearch(e.target.value)}
                placeholder="Actor, entity ID, or detail..."
                className="input"
              />
            </div>
            <div>
              <label htmlFor="audit-from" className="label">
                From
              </label>
              <input
                id="audit-from"
                type="date"
                value={auditFrom}
                onChange={(e) => setAuditFrom(e.target.value)}
                className="input"
              />
            </div>
            <div>
              <label htmlFor="audit-to" className="label">
                To
              </label>
              <input
                id="audit-to"
                type="date"
                value={auditTo}
                onChange={(e) => setAuditTo(e.target.value)}
                className="input"
              />
            </div>
          </div>
          <div className="row-wrap">
            <button type="submit" disabled={loadingAudit} className="btn btn-primary btn-sm">
              <Search size={14} />
              <span>{loadingAudit ? 'Searching...' : 'Filter Log'}</span>
            </button>
            <button
              type="button"
              disabled={loadingAudit}
              className="btn btn-outline btn-sm"
              onClick={() => {
                setAuditAction('');
                setAuditEntity('');
                setAuditSearch('');
                setAuditFrom('');
                setAuditTo('');
                void fetchAudit(1, { action: '', entity: '', q: '', from: '', to: '' });
              }}
            >
              Reset
            </button>
          </div>
        </form>

        {auditError && (
          <div className="alert alert-danger" role="alert">
            <AlertCircle size={16} />
            <span>{auditError}</span>
          </div>
        )}

        {audit.items.length === 0 ? (
          <p className="text-sm text-muted">No audit log entries match the current filters.</p>
        ) : (
          <>
            <div className="table-scroll">
              <table className="data-table">
                <thead>
                  <tr>
                    <th>Who</th>
                    <th>What</th>
                    <th>Entity</th>
                    <th>ID</th>
                    <th>Detail (Redacted)</th>
                    <th>Time</th>
                  </tr>
                </thead>
                <tbody>
                  {audit.items.map((entry) => (
                    <tr key={entry.id}>
                      <td>{entry.actorName}</td>
                      <td className="font-mono-num text-xs">{entry.action}</td>
                      <td>{entry.entity}</td>
                      <td className="font-mono-num text-xs">{entry.entityId}</td>
                      <td className="text-xs">{entry.detail}</td>
                      <td className="text-xs text-muted">{formatAuditTime(entry.createdAt)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="row-between text-xs text-muted">
              <span>
                Page {audit.page} of {audit.totalPages} ({audit.total} entries)
              </span>
              <div className="row-wrap">
                <button
                  type="button"
                  className="btn btn-outline btn-sm"
                  disabled={loadingAudit || audit.page <= 1}
                  onClick={() => void fetchAudit(audit.page - 1)}
                >
                  <ChevronLeft size={14} />
                  <span>Previous</span>
                </button>
                <button
                  type="button"
                  className="btn btn-outline btn-sm"
                  disabled={loadingAudit || audit.page >= audit.totalPages}
                  onClick={() => void fetchAudit(audit.page + 1)}
                >
                  <span>Next</span>
                  <ChevronRight size={14} />
                </button>
              </div>
            </div>
          </>
        )}
      </section>
    </div>
  );
}
