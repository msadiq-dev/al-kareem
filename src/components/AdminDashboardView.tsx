'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import {
  AlertCircle,
  AlertTriangle,
  ArrowRight,
  Clock,
  RefreshCw,
  Sparkles,
} from 'lucide-react';
import { formatAiStatusBadge } from '../lib/adminOpsPure';
import { formatDatePK, formatRs } from '../lib/installment';
import type { AdminDashboardViewData } from '../lib/adminReportsPure';
import type { DailyBriefInsight } from '../types/store';

interface AdminDashboardViewProps {
  initialData: AdminDashboardViewData;
}

function formatTimestampPK(iso?: string): string {
  if (!iso) return 'Not generated yet';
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

export function AdminDashboardView({ initialData }: AdminDashboardViewProps) {
  const { kpis, latestApplications, latestPendingProofs, topOverdueAccounts, aiEnabled, aiEnvEnabled } =
    initialData;

  const [brief, setBrief] = useState<DailyBriefInsight | null>(initialData.dailyBrief);
  const [refreshingBrief, setRefreshingBrief] = useState(false);
  const [briefError, setBriefError] = useState('');

  const aiAvailable =
    formatAiStatusBadge({ aiEnabled, envEnabled: aiEnvEnabled }) !== 'Off';

  async function handleRefreshBrief() {
    setRefreshingBrief(true);
    setBriefError('');
    try {
      const res = await fetch('/api/admin/ai/brief', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
      });
      const json = (await res.json().catch(() => null)) as {
        success?: boolean;
        message?: string;
        data?: DailyBriefInsight;
      } | null;

      if (!res.ok || !json?.success || !json.data) {
        setBriefError(
          json?.message || 'AI brief is temporarily unavailable. Showing live database numbers.'
        );
        return;
      }
      setBrief(json.data);
    } catch {
      setBriefError('Network error while refreshing brief. Showing live database numbers.');
    } finally {
      setRefreshingBrief(false);
    }
  }

  return (
    <div className="stack-md">
      <div className="row-between">
        <div>
          <h1 className="page-title">Owner Dashboard</h1>
          <p className="text-sm text-muted">
            Live database summary as of {formatTimestampPK(initialData.generatedAt)}
          </p>
        </div>
        <div className="row-wrap">
          <Link href="/admin/reports" className="btn btn-outline btn-sm">
            View Reports &amp; Audit Log
          </Link>
        </div>
      </div>

      {kpis.urgentComplaints > 0 && (
        <div className="alert alert-danger row-between" role="status">
          <div className="row-wrap">
            <AlertTriangle size={18} />
            <span>
              <strong>{kpis.urgentComplaints}</strong> urgent complaint or payment issue message
              {kpis.urgentComplaints === 1 ? '' : 's'} waiting in Inbox.
            </span>
          </div>
          <Link href="/admin/messages" className="btn btn-outline-danger btn-sm">
            Open Messages
          </Link>
        </div>
      )}

      {/* 8 KPI Cards — Strictly from MongoDB aggregations */}
      <div className="kpi-grid">
        <div className="card">
          <p className="text-xs text-muted">Total Customers</p>
          <p className="font-mono-num kpi-value">{kpis.totalCustomers}</p>
        </div>

        <Link href="/admin/applications" className="card card-link">
          <p className="text-xs text-muted">Pending Applications</p>
          <p className="font-mono-num kpi-value text-warning">{kpis.pendingApplications}</p>
        </Link>

        <Link href="/admin/payments" className="card card-link">
          <p className="text-xs text-muted">Pending Payment Proofs</p>
          <p className="font-mono-num kpi-value text-danger">{kpis.pendingProofs}</p>
        </Link>

        <Link href="/admin/accounts" className="card card-link">
          <p className="text-xs text-muted">Active Accounts</p>
          <p className="font-mono-num kpi-value">{kpis.activeAccounts}</p>
        </Link>

        <div className="card">
          <p className="text-xs text-muted">Collected This Month</p>
          <p className="font-mono-num kpi-value badge-text-primary">
            {formatRs(kpis.collectedThisMonth)}
          </p>
        </div>

        <Link href="/admin/overdue" className="card card-link">
          <p className="text-xs text-muted">Due This Week ({kpis.dueThisWeekCount} kists)</p>
          <p className="font-mono-num kpi-value">{formatRs(kpis.dueThisWeekAmount)}</p>
        </Link>

        <Link href="/admin/overdue" className="card card-link">
          <p className="text-xs text-muted">Overdue ({kpis.overdueCount} kists)</p>
          <p className="font-mono-num kpi-value text-danger">{formatRs(kpis.overdueAmount)}</p>
        </Link>

        <div className="card">
          <p className="text-xs text-muted">Total Outstanding</p>
          <p className="font-mono-num kpi-value">{formatRs(kpis.totalOutstanding)}</p>
        </div>
      </div>

      {/* Today's Brief (AI, Advisory Only) */}
      <section className="card stack-sm" aria-labelledby="todays-brief-title">
        <div className="row-between">
          <div className="stack-xs">
            <div className="row-wrap">
              <Sparkles size={18} className="text-primary" />
              <h2 id="todays-brief-title" className="card-title">
                Today&apos;s Brief
              </h2>
              <span className="status-pill status-pill--info">
                Advisory only · AI-generated
              </span>
            </div>
            <p className="text-xs text-muted row-wrap">
              <Clock size={12} />
              <span>
                Last updated: {brief?.generatedAt ? formatTimestampPK(brief.generatedAt) : 'Not generated yet'}
              </span>
            </p>
          </div>
          <button
            type="button"
            onClick={() => void handleRefreshBrief()}
            disabled={refreshingBrief || !aiAvailable}
            className="btn btn-outline btn-sm"
          >
            <RefreshCw size={14} />
            <span>{refreshingBrief ? 'Refreshing...' : 'Refresh'}</span>
          </button>
        </div>

        {/* Numbers always come from live MongoDB aggregations */}
        <div className="row-wrap text-sm">
          <span className="status-pill status-pill--neutral">
            Due this week: <strong className="font-mono-num">{kpis.dueThisWeekCount}</strong> ({formatRs(kpis.dueThisWeekAmount)})
          </span>
          <span className="status-pill status-pill--danger">
            Overdue: <strong className="font-mono-num">{kpis.overdueCount}</strong> ({formatRs(kpis.overdueAmount)})
          </span>
          <span className="status-pill status-pill--warning">
            Pending proofs: <strong className="font-mono-num">{kpis.pendingProofs}</strong>
          </span>
          <span className="status-pill status-pill--neutral">
            Pending applications: <strong className="font-mono-num">{kpis.pendingApplications}</strong>
          </span>
        </div>

        {briefError && (
          <div className="alert alert-warning" role="status">
            <AlertCircle size={16} />
            <span className="text-xs">{briefError}</span>
          </div>
        )}

        {aiAvailable && brief?.summary ? (
          <p className="text-sm leading-relaxed">{brief.summary}</p>
        ) : (
          <p className="text-xs text-muted">
            {aiAvailable
              ? 'No written brief generated yet. Click Refresh to create an advisory summary from the live database numbers above.'
              : 'AI brief is currently turned off — showing live database numbers only.'}
          </p>
        )}
      </section>

      {/* Latest 5 Applications */}
      <section className="card stack-sm">
        <div className="row-between">
          <h2 className="card-title">Latest 5 Applications</h2>
          <Link href="/admin/applications" className="btn btn-outline btn-sm">
            <span>View All</span>
            <ArrowRight size={14} />
          </Link>
        </div>
        {latestApplications.length === 0 ? (
          <p className="text-sm text-muted">No applications yet.</p>
        ) : (
          <div className="table-scroll">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Application #</th>
                  <th>Applicant</th>
                  <th>Phone (Masked)</th>
                  <th>Product</th>
                  <th>Status</th>
                  <th>Submitted</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {latestApplications.map((app) => (
                  <tr key={app.id}>
                    <td className="font-mono-num">{app.applicationNo}</td>
                    <td>{app.customerName}</td>
                    <td className="font-mono-num">{app.maskedPhone}</td>
                    <td>{app.productName}</td>
                    <td>
                      <span className="status-pill status-pill--neutral">{app.status}</span>
                    </td>
                    <td className="text-xs text-muted">{formatDatePK(app.createdAt)}</td>
                    <td>
                      <Link
                        href={`/admin/applications/${encodeURIComponent(app.id)}`}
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
      </section>

      {/* Latest 5 Pending Payment Proofs */}
      <section className="card stack-sm">
        <div className="row-between">
          <h2 className="card-title">Latest 5 Pending Payment Proofs</h2>
          <Link href="/admin/payments" className="btn btn-outline btn-sm">
            <span>Verify Queue</span>
            <ArrowRight size={14} />
          </Link>
        </div>
        {latestPendingProofs.length === 0 ? (
          <p className="text-sm text-muted">No pending payment proofs right now.</p>
        ) : (
          <div className="table-scroll">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Account #</th>
                  <th>Customer</th>
                  <th>Phone (Masked)</th>
                  <th>Amount</th>
                  <th>Method</th>
                  <th>Submitted</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {latestPendingProofs.map((proof) => (
                  <tr key={proof.id}>
                    <td className="font-mono-num">{proof.accountNo}</td>
                    <td>{proof.customerName}</td>
                    <td className="font-mono-num">{proof.maskedPhone}</td>
                    <td className="font-mono-num">{formatRs(proof.amount)}</td>
                    <td>{proof.method}</td>
                    <td className="text-xs text-muted">{formatDatePK(proof.createdAt)}</td>
                    <td>
                      <Link href="/admin/payments" className="btn btn-outline btn-sm">
                        Open
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Top 5 Overdue Accounts */}
      <section className="card stack-sm">
        <div className="row-between">
          <h2 className="card-title">Top 5 Overdue Accounts</h2>
          <Link href="/admin/overdue" className="btn btn-outline btn-sm">
            <span>View Overdue</span>
            <ArrowRight size={14} />
          </Link>
        </div>
        {topOverdueAccounts.length === 0 ? (
          <p className="text-sm text-muted">No overdue accounts. All active accounts are up to date.</p>
        ) : (
          <div className="table-scroll">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Account #</th>
                  <th>Customer</th>
                  <th>Phone (Masked)</th>
                  <th>Item</th>
                  <th>Overdue Kists</th>
                  <th>Days Late</th>
                  <th>Overdue Amount</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {topOverdueAccounts.map((acc) => (
                  <tr key={acc.accountId}>
                    <td className="font-mono-num">{acc.accountNo}</td>
                    <td>{acc.customerName}</td>
                    <td className="font-mono-num">{acc.maskedPhone}</td>
                    <td>{acc.productName}</td>
                    <td className="font-mono-num">{acc.overdueKistsCount}</td>
                    <td className="font-mono-num text-danger">{acc.maxDaysLate} days</td>
                    <td className="font-mono-num text-danger">{formatRs(acc.overdueAmount)}</td>
                    <td>
                      <Link
                        href={`/admin/accounts/${encodeURIComponent(acc.accountId)}`}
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
      </section>
    </div>
  );
}
