'use client';

import React, { useState } from 'react';
import {
  Ban,
  CheckCircle2,
  Copy,
  KeyRound,
  Search,
  Trash2,
  UserCheck,
  X,
} from 'lucide-react';
import type { CustomerListRow, CustomersPageData } from '../lib/adminOpsPure';
import { formatRs } from '../lib/installment';

interface AdminCustomersClientProps {
  initialData: CustomersPageData;
}

export function AdminCustomersClient({ initialData }: AdminCustomersClientProps) {
  const [data, setData] = useState<CustomersPageData>(initialData);
  const [q, setQ] = useState('');
  const [status, setStatus] = useState<'all' | 'active' | 'blocked'>('all');
  const [loading, setLoading] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const [resetResult, setResetResult] = useState<{
    customerName: string;
    temporaryPassword: string;
    copied: boolean;
  } | null>(null);

  const [anonymiseTarget, setAnonymiseTarget] = useState<CustomerListRow | null>(null);
  const [anonymiseConfirm, setAnonymiseConfirm] = useState('');

  async function fetchCustomers(next: { q?: string; status?: 'all' | 'active' | 'blocked'; page?: number; limit?: number }) {
    const queryQ = next.q ?? q;
    const queryStatus = next.status ?? status;
    const queryPage = next.page ?? 1;
    const queryLimit = next.limit ?? data.limit;

    setLoading(true);
    setNotice(null);
    try {
      const params = new URLSearchParams();
      params.set('page', String(queryPage));
      params.set('limit', String(queryLimit));
      params.set('status', queryStatus);
      if (queryQ.trim()) params.set('q', queryQ.trim());

      const res = await fetch(`/api/admin/customers?${params.toString()}`, {
        credentials: 'same-origin',
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        setNotice({ type: 'err', text: json.message || 'Could not load customers.' });
        return;
      }
      setData(json.data);
    } catch {
      setNotice({ type: 'err', text: 'Network error while loading customers.' });
    } finally {
      setLoading(false);
    }
  }

  async function handleBlockToggle(row: CustomerListRow) {
    const action = row.isBlocked ? 'unblock' : 'block';
    setBusyId(row.id);
    setNotice(null);
    try {
      const res = await fetch(`/api/admin/customers/${encodeURIComponent(row.id)}`, {
        method: 'PATCH',
        credentials: 'same-origin',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'AL-Sadie-Web',
        },
        body: JSON.stringify({ action }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        setNotice({ type: 'err', text: json.message || `Failed to ${action} customer.` });
        return;
      }
      setNotice({
        type: 'ok',
        text: `${row.name} is now ${action === 'block' ? 'blocked (effective immediately on next request)' : 'unblocked'}.`,
      });
      await fetchCustomers({ page: data.page });
    } catch {
      setNotice({ type: 'err', text: 'Network error updating customer status.' });
    } finally {
      setBusyId(null);
    }
  }

  async function handleResetPassword(row: CustomerListRow) {
    setBusyId(row.id);
    setNotice(null);
    try {
      const res = await fetch(`/api/admin/customers/${encodeURIComponent(row.id)}`, {
        method: 'PATCH',
        credentials: 'same-origin',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'AL-Sadie-Web',
        },
        body: JSON.stringify({ action: 'reset_password' }),
      });
      const json = await res.json();
      if (!res.ok || !json.success || !json.data?.temporaryPassword) {
        setNotice({ type: 'err', text: json.message || 'Could not reset password.' });
        return;
      }
      setResetResult({
        customerName: row.name,
        temporaryPassword: String(json.data.temporaryPassword),
        copied: false,
      });
    } catch {
      setNotice({ type: 'err', text: 'Network error resetting password.' });
    } finally {
      setBusyId(null);
    }
  }

  async function handleCopyTempPassword() {
    if (!resetResult) return;
    try {
      await navigator.clipboard.writeText(resetResult.temporaryPassword);
      setResetResult((prev) => (prev ? { ...prev, copied: true } : null));
    } catch {
      // Fallback: user can manually select the visible password box
    }
  }

  async function handleConfirmAnonymise() {
    if (!anonymiseTarget) return;
    setBusyId(anonymiseTarget.id);
    setNotice(null);
    try {
      const res = await fetch(`/api/admin/customers/${encodeURIComponent(anonymiseTarget.id)}`, {
        method: 'DELETE',
        credentials: 'same-origin',
        headers: { 'X-Requested-With': 'AL-Sadie-Web' },
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        setNotice({ type: 'err', text: json.message || 'Could not anonymise customer.' });
        return;
      }
      setAnonymiseTarget(null);
      setAnonymiseConfirm('');
      setNotice({
        type: 'ok',
        text: 'Customer personal data and documents have been permanently anonymised.',
      });
      await fetchCustomers({ page: data.page });
    } catch {
      setNotice({ type: 'err', text: 'Network error anonymising customer.' });
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="stack-md">
      <div className="page-head">
        <div>
          <h1 className="page-title">Customers</h1>
          <p className="text-sm text-muted">
            Phone numbers and CNIC values are masked in list view. Blocking takes effect immediately on the customer&apos;s next request.
          </p>
        </div>
      </div>

      {notice && (
        <div
          className={`phase-f-notice ${notice.type === 'err' ? 'phase-f-notice--err' : 'phase-f-notice--ok'}`}
          role={notice.type === 'err' ? 'alert' : 'status'}
        >
          <span>{notice.text}</span>
          <button
            type="button"
            className="btn btn-outline btn-sm"
            onClick={() => setNotice(null)}
            aria-label="Dismiss notice"
          >
            <X size={14} />
          </button>
        </div>
      )}

      {/* KPI / Filter Tabs */}
      <div className="card stack-sm">
        <div className="phase-f-toolbar">
          <div className="tab-row">
            {(
              [
                { id: 'all', label: `All (${data.counts.all})` },
                { id: 'active', label: `Active (${data.counts.active})` },
                { id: 'blocked', label: `Blocked (${data.counts.blocked})` },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                className={`filter-btn ${status === tab.id ? 'active' : ''}`}
                onClick={() => {
                  setStatus(tab.id);
                  void fetchCustomers({ status: tab.id, page: 1 });
                }}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <form
            className="phase-f-search-form"
            onSubmit={(e) => {
              e.preventDefault();
              void fetchCustomers({ q, page: 1 });
            }}
          >
            <div className="phase-e-search-wrap">
              <Search size={15} className="phase-e-search-icon" />
              <input
                type="search"
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder="Search name, phone, city..."
                className="input phase-e-search-input"
              />
            </div>
            <button type="submit" className="btn btn-outline btn-sm" disabled={loading}>
              Search
            </button>
          </form>
        </div>
      </div>

      {/* Table */}
      <div className="card phase-f-table-card">
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>Customer</th>
                <th>Phone (masked)</th>
                <th>CNIC (masked)</th>
                <th>Accounts &amp; Balance</th>
                <th>Status</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {data.items.length === 0 ? (
                <tr>
                  <td colSpan={6} className="text-center text-muted text-sm">
                    {loading ? 'Loading customers...' : 'No customers matched your filter.'}
                  </td>
                </tr>
              ) : (
                data.items.map((row) => (
                  <tr key={row.id}>
                    <td>
                      <div className="stack-xs">
                        <span className="font-semibold">{row.name}</span>
                        {row.city && <span className="text-xs text-muted">{row.city}</span>}
                      </div>
                    </td>
                    <td className="tabular text-sm">{row.maskedPhone}</td>
                    <td className="tabular text-sm">{row.maskedCnic}</td>
                    <td>
                      <div className="stack-xs">
                        <span className="text-sm tabular">
                          {row.totalAccountsCount} account{row.totalAccountsCount === 1 ? '' : 's'} ·{' '}
                          {row.totalOutstandingBalance > 0
                            ? formatRs(row.totalOutstandingBalance)
                            : 'No unpaid balance'}
                        </span>
                        {!row.anonymiseEligibility.eligible && (
                          <span className="text-xs text-muted">
                            {row.anonymiseEligibility.reasons[0]}
                          </span>
                        )}
                      </div>
                    </td>
                    <td>
                      {row.isBlocked ? (
                        <span className="status-badge badge-danger">Blocked</span>
                      ) : (
                        <span className="status-badge badge-success">Active</span>
                      )}
                    </td>
                    <td>
                      <div className="phase-f-actions">
                        <button
                          type="button"
                          className={`btn btn-sm ${row.isBlocked ? 'btn-outline-primary' : 'btn-outline-danger'}`}
                          disabled={busyId === row.id}
                          onClick={() => void handleBlockToggle(row)}
                        >
                          {row.isBlocked ? <UserCheck size={14} /> : <Ban size={14} />}
                          <span>{row.isBlocked ? 'Unblock' : 'Block'}</span>
                        </button>
                        <button
                          type="button"
                          className="btn btn-outline btn-sm"
                          disabled={busyId === row.id}
                          onClick={() => void handleResetPassword(row)}
                        >
                          <KeyRound size={14} />
                          <span>Reset Password</span>
                        </button>
                        <button
                          type="button"
                          className="btn btn-outline-danger btn-sm"
                          disabled={busyId === row.id || !row.anonymiseEligibility.eligible}
                          title={
                            row.anonymiseEligibility.eligible
                              ? 'Anonymise personal data'
                              : row.anonymiseEligibility.reasons.join(' ')
                          }
                          onClick={() => {
                            setAnonymiseTarget(row);
                            setAnonymiseConfirm('');
                          }}
                        >
                          <Trash2 size={14} />
                          <span>Anonymise</span>
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination */}
        <div className="phase-f-pagination">
          <span className="text-xs text-muted">
            Showing page {data.page} of {data.totalPages} ({data.total} total)
          </span>
          <div className="row-wrap">
            <button
              type="button"
              className="btn btn-outline btn-sm"
              disabled={loading || data.page <= 1}
              onClick={() => void fetchCustomers({ page: data.page - 1 })}
            >
              Previous
            </button>
            <button
              type="button"
              className="btn btn-outline btn-sm"
              disabled={loading || data.page >= data.totalPages}
              onClick={() => void fetchCustomers({ page: data.page + 1 })}
            >
              Next
            </button>
          </div>
        </div>
      </div>

      {/* One-time temporary password modal */}
      {resetResult && (
        <div className="modal-backdrop" onClick={() => setResetResult(null)}>
          <div className="modal-dialog" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true">
            <div className="modal-header">
              <h2 className="section-title">Temporary Password Issued</h2>
              <button
                type="button"
                className="btn btn-outline btn-sm"
                onClick={() => setResetResult(null)}
                aria-label="Close"
              >
                <X size={16} />
              </button>
            </div>
            <div className="modal-body stack-sm">
              <p className="text-sm">
                A new password has been set for <strong>{resetResult.customerName}</strong>. Only a secure hash is stored on the server.
              </p>
              <div className="phase-f-temp-pw-box">
                <code className="phase-f-temp-pw">{resetResult.temporaryPassword}</code>
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  onClick={() => void handleCopyTempPassword()}
                >
                  {resetResult.copied ? <CheckCircle2 size={14} /> : <Copy size={14} />}
                  <span>{resetResult.copied ? 'Copied' : 'Copy'}</span>
                </button>
              </div>
              <p className="text-xs text-danger font-medium">
                Shown once — copy it now. You cannot view this temporary password again after closing this window.
              </p>
            </div>
            <div className="modal-footer">
              <button type="button" className="btn btn-primary btn-sm" onClick={() => setResetResult(null)}>
                I Have Copied It
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Anonymise confirmation modal */}
      {anonymiseTarget && (
        <div className="modal-backdrop" onClick={() => setAnonymiseTarget(null)}>
          <div className="modal-dialog" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true">
            <div className="modal-header">
              <h2 className="section-title">Anonymise Customer Data</h2>
              <button
                type="button"
                className="btn btn-outline btn-sm"
                onClick={() => setAnonymiseTarget(null)}
                aria-label="Close"
              >
                <X size={16} />
              </button>
            </div>
            <div className="modal-body stack-sm">
              <p className="text-sm">
                This permanently erases personal details, login credentials, and uploaded documents for{' '}
                <strong>{anonymiseTarget.name}</strong>. Historical payment amounts remain intact for accounting.
              </p>
              <label className="stack-xs text-sm">
                <span>Type <strong>ANONYMISE</strong> to confirm:</span>
                <input
                  type="text"
                  className="input"
                  value={anonymiseConfirm}
                  onChange={(e) => setAnonymiseConfirm(e.target.value)}
                  placeholder="ANONYMISE"
                />
              </label>
            </div>
            <div className="modal-footer">
              <button
                type="button"
                className="btn btn-outline btn-sm"
                onClick={() => setAnonymiseTarget(null)}
              >
                Cancel
              </button>
              <button
                type="button"
                className="btn btn-outline-danger btn-sm"
                disabled={anonymiseConfirm !== 'ANONYMISE' || busyId === anonymiseTarget.id}
                onClick={() => void handleConfirmAnonymise()}
              >
                {busyId === anonymiseTarget.id ? 'Anonymising...' : 'Confirm Anonymise'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
