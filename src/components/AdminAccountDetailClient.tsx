'use client';

import React, { useMemo, useState } from 'react';
import Link from 'next/link';
import {
  AlertTriangle,
  ArrowLeft,
  Banknote,
  CheckCircle2,
  Clock,
  Phone,
  Save,
  ShieldAlert,
} from 'lucide-react';
import {
  buildTelUrl,
  buildWhatsAppReminderUrl,
  computeEarlySettlementQuote,
  getAccountStatusPillClass,
  type AccountDetailViewData,
} from '../lib/adminWorkflowPure';
import { formatDatePK, formatRs } from '../lib/installment';
import type { InstallmentAccount, KistPayment } from '../types/store';

interface AdminAccountDetailClientProps {
  initialData: AccountDetailViewData;
}

function getKistStatusPill(status: string): string {
  switch (status) {
    case 'Paid':
      return 'status-pill status-pill--info';
    case 'Overdue':
      return 'status-pill status-pill--danger';
    case 'Due':
    case 'Partially Paid':
    case 'Pending Verification':
      return 'status-pill status-pill--warning';
    default:
      return 'status-pill status-pill--neutral';
  }
}

export function AdminAccountDetailClient({ initialData }: AdminAccountDetailClientProps) {
  const [account, setAccount] = useState<InstallmentAccount>(initialData.account);
  const [payments, setPayments] = useState<KistPayment[]>(initialData.payments);
  const { customerHistory } = initialData;

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  // Record cash payment
  const [cashAmount, setCashAmount] = useState('');
  const [cashDate, setCashDate] = useState(new Date().toISOString().slice(0, 10));
  const [cashNote, setCashNote] = useState('');

  // Early settlement
  const [rebatePercent, setRebatePercent] = useState<string>(
    String(initialData.earlySettlementRebatePercent)
  );
  const [settlementNote, setSettlementNote] = useState('');
  const [confirmSettlement, setConfirmSettlement] = useState(false);

  // Notes
  const [notes, setNotes] = useState(initialData.account.notes || '');

  const settlementQuote = useMemo(() => {
    const pct = Number(rebatePercent);
    return computeEarlySettlementQuote(
      account,
      Number.isFinite(pct) ? pct : initialData.earlySettlementRebatePercent
    );
  }, [account, initialData.earlySettlementRebatePercent, rebatePercent]);

  const totalLateFeesPending = useMemo(
    () =>
      account.kists
        .filter((k) => k.status !== 'Paid')
        .reduce((sum, k) => sum + Number(k.lateFee || 0), 0),
    [account.kists]
  );

  const canRecordCash =
    (account.status === 'Active' || account.status === 'Defaulted') && account.balance > 0;

  async function refreshDetail() {
    const res = await fetch(`/api/admin/accounts/${encodeURIComponent(account.id)}`, {
      credentials: 'same-origin',
      cache: 'no-store',
    });
    const json = (await res.json().catch(() => null)) as {
      success?: boolean;
      data?: AccountDetailViewData;
    } | null;
    if (res.ok && json?.success && json.data) {
      setAccount(json.data.account);
      setPayments(json.data.payments);
      setNotes(json.data.account.notes || '');
    }
  }

  async function handleCashPayment(e: React.FormEvent) {
    e.preventDefault();
    const amt = Math.round(Number(cashAmount));
    if (!Number.isInteger(amt) || amt <= 0) {
      setError('Enter a valid positive whole-number cash amount.');
      return;
    }
    setBusy(true);
    setError('');
    setSuccess('');
    try {
      const res = await fetch('/api/admin/payments/cash', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          accountId: account.id,
          amount: amt,
          paidOn: cashDate || undefined,
          note: cashNote.trim() || undefined,
        }),
      });
      const json = (await res.json().catch(() => null)) as {
        success?: boolean;
        message?: string;
        data?: { payment: KistPayment; account: InstallmentAccount };
      } | null;
      if (!res.ok || !json?.success || !json.data) {
        setError(json?.message || 'Could not record cash payment.');
        return;
      }
      setAccount(json.data.account);
      setPayments((prev) => [json.data!.payment, ...prev]);
      setCashAmount('');
      setCashNote('');
      setSuccess(
        `Cash payment recorded (${formatRs(json.data.payment.amount)}). Receipt: ${
          json.data.payment.receiptNo || json.data.payment.id
        }.`
      );
    } catch {
      setError('Network error while recording cash payment.');
    } finally {
      setBusy(false);
    }
  }

  async function handleAccountAction(payload: {
    action: 'waive_late_fee' | 'early_settlement' | 'set_status' | 'update_notes';
    status?: 'Active' | 'Completed' | 'Defaulted' | 'Cancelled';
    rebatePercent?: number;
    note?: string;
  }) {
    setBusy(true);
    setError('');
    setSuccess('');
    try {
      const res = await fetch(`/api/admin/accounts/${encodeURIComponent(account.id)}`, {
        method: 'PATCH',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const json = (await res.json().catch(() => null)) as {
        success?: boolean;
        message?: string;
        data?: {
          account: InstallmentAccount;
          waivedTotal?: number;
          settlementReceipt?: KistPayment;
          netSettlement?: number;
          rebate?: number;
        };
      } | null;

      if (!res.ok || !json?.success || !json.data) {
        setError(json?.message || `Action failed (HTTP ${res.status}).`);
        return;
      }

      setAccount(json.data.account);
      setConfirmSettlement(false);

      if (payload.action === 'waive_late_fee') {
        setSuccess(`Waived ${formatRs(json.data.waivedTotal || 0)} in pending late fees.`);
      } else if (payload.action === 'early_settlement') {
        setSuccess(
          `Early settlement completed: ${formatRs(json.data.netSettlement || 0)} paid with ${formatRs(
            json.data.rebate || 0
          )} markup rebate.`
        );
        await refreshDetail();
      } else if (payload.action === 'update_notes') {
        setSuccess('Internal owner notes saved.');
      } else if (payload.action === 'set_status') {
        setSuccess(`Account status changed to ${json.data.account.status}.`);
      }
    } catch {
      setError('Network error while updating account.');
    } finally {
      setBusy(false);
    }
  }

  const telUrl = buildTelUrl(account.customerPhone);
  const waUrl = buildWhatsAppReminderUrl(account.customerPhone);

  return (
    <div className="stack-md">
      <div className="row-between">
        <div className="stack-xs">
          <Link href="/admin/accounts" className="btn btn-outline btn-sm phase-c-back-link">
            <ArrowLeft size={14} />
            <span>Back to Accounts</span>
          </Link>
          <div className="row-wrap">
            <h1 className="page-title font-mono-num">{account.accountNo}</h1>
            <span className={getAccountStatusPillClass(account.status)}>{account.status}</span>
          </div>
          <p className="text-sm text-muted">
            {account.customerName} · {account.productName} · Delivered {formatDatePK(account.deliveryDate)}
          </p>
        </div>
        <div className="row-wrap">
          {telUrl && (
            <a href={telUrl} className="btn btn-outline btn-sm">
              <Phone size={14} />
              <span className="font-mono-num">{account.customerPhone}</span>
            </a>
          )}
          {waUrl && (
            <a
              href={waUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="btn btn-outline btn-sm"
            >
              WhatsApp
            </a>
          )}
        </div>
      </div>

      {error && (
        <div className="alert alert-danger" role="alert">
          <AlertTriangle size={16} />
          <span className="text-sm">{error}</span>
        </div>
      )}

      {success && (
        <div className="alert alert-success" role="status">
          <CheckCircle2 size={16} />
          <span className="text-sm">{success}</span>
        </div>
      )}

      {/* Account Totals KPIs */}
      <div className="kpi-grid">
        <div className="card">
          <p className="text-xs text-muted">Total Payable</p>
          <p className="font-mono-num kpi-value">{formatRs(account.totalPayable)}</p>
        </div>
        <div className="card">
          <p className="text-xs text-muted">Total Paid</p>
          <p className="font-mono-num kpi-value badge-text-primary">{formatRs(account.totalPaid)}</p>
        </div>
        <div className="card">
          <p className="text-xs text-muted">Remaining Balance</p>
          <p className={`font-mono-num kpi-value${account.balance > 0 ? ' text-danger' : ''}`}>
            {formatRs(account.balance)}
          </p>
        </div>
        <div className="card">
          <p className="text-xs text-muted">Pending Late Fees</p>
          <p className={`font-mono-num kpi-value${totalLateFeesPending > 0 ? ' text-warning' : ''}`}>
            {formatRs(totalLateFeesPending)}
          </p>
        </div>
      </div>

      {/* Customer History Card */}
      <section className="card stack-sm" aria-labelledby="customer-history-heading">
        <div className="row-wrap">
          <Clock size={16} className="text-primary" />
          <h2 id="customer-history-heading" className="card-title">
            Customer History
          </h2>
        </div>
        <div className="phase-c-history-grid">
          <div className="phase-c-subcard">
            <p className="text-xs text-muted">Active Accounts</p>
            <p className="font-mono-num font-bold">{customerHistory.activeAccountsCount}</p>
          </div>
          <div className="phase-c-subcard">
            <p className="text-xs text-muted">Late Kists Count</p>
            <p className={`font-mono-num font-bold${customerHistory.lateKistsCount > 0 ? ' text-danger' : ''}`}>
              {customerHistory.lateKistsCount}
            </p>
          </div>
          <div className="phase-c-subcard">
            <p className="text-xs text-muted">Average Days Late</p>
            <p className="font-mono-num font-bold">
              {customerHistory.averageDaysLate} day{customerHistory.averageDaysLate === 1 ? '' : 's'}
            </p>
          </div>
          <div className="phase-c-subcard">
            <p className="text-xs text-muted">Completed / Defaulted</p>
            <p className="font-mono-num font-bold">
              {customerHistory.completedAccountsCount} / {customerHistory.defaultedAccountsCount}
            </p>
          </div>
        </div>
      </section>

      <div className="split-2col">
        {/* Kist Schedule Ledger */}
        <section className="card stack-sm">
          <h2 className="card-title">Kist Schedule Ledger ({account.kists.length})</h2>
          <div className="table-scroll">
            <table className="data-table data-table--sm">
              <thead>
                <tr>
                  <th>#</th>
                  <th>Due Date</th>
                  <th className="text-end">Amount</th>
                  <th className="text-end">Late Fee</th>
                  <th className="text-end">Paid</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {account.kists.map((k) => (
                  <tr key={k.id || k.number}>
                    <td className="font-mono-num">{k.number}</td>
                    <td className="text-xs">{formatDatePK(k.dueDate)}</td>
                    <td className="text-end font-mono-num">{formatRs(k.amount)}</td>
                    <td className="text-end font-mono-num">{k.lateFee > 0 ? formatRs(k.lateFee) : '—'}</td>
                    <td className="text-end font-mono-num">{formatRs(k.paidAmount)}</td>
                    <td>
                      <span className={getKistStatusPill(k.status)}>{k.status}</span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        {/* Actions Column */}
        <div className="stack-md">
          {/* Record Cash Payment */}
          <section className="card stack-sm">
            <div className="row-wrap">
              <Banknote size={16} className="text-primary" />
              <h2 className="card-title">Record Cash Payment</h2>
            </div>
            {canRecordCash ? (
              <form onSubmit={(e) => void handleCashPayment(e)} className="stack-sm">
                <div className="form-grid">
                  <div className="field">
                    <label htmlFor="cash-amount" className="field-label">Amount (Rs.)</label>
                    <input
                      id="cash-amount"
                      type="number"
                      min={1}
                      step={1}
                      className="input font-mono-num"
                      placeholder={String(account.terms.kist)}
                      value={cashAmount}
                      onChange={(e) => setCashAmount(e.target.value)}
                      required
                    />
                  </div>
                  <div className="field">
                    <label htmlFor="cash-date" className="field-label">Paid On</label>
                    <input
                      id="cash-date"
                      type="date"
                      className="input"
                      value={cashDate}
                      onChange={(e) => setCashDate(e.target.value)}
                    />
                  </div>
                </div>
                <div className="field">
                  <label htmlFor="cash-note" className="field-label">Note (optional)</label>
                  <input
                    id="cash-note"
                    type="text"
                    className="input"
                    placeholder="Paid at shop counter"
                    value={cashNote}
                    onChange={(e) => setCashNote(e.target.value)}
                  />
                </div>
                <button type="submit" className="btn btn-primary btn-sm" disabled={busy}>
                  {busy ? 'Recording...' : 'Record Cash Payment'}
                </button>
              </form>
            ) : (
              <p className="text-xs text-muted">
                Cash payments cannot be recorded on a {account.status} account with zero balance.
              </p>
            )}
          </section>

          {/* Waive Late Fee & Early Settlement */}
          <section className="card stack-sm">
            <h2 className="card-title">Waive Late Fee &amp; Early Settlement</h2>
            <div className="row-between">
              <span className="text-sm">Pending late fees: <strong className="font-mono-num">{formatRs(totalLateFeesPending)}</strong></span>
              <button
                type="button"
                className="btn btn-outline btn-sm"
                disabled={busy || totalLateFeesPending <= 0}
                onClick={() => void handleAccountAction({ action: 'waive_late_fee' })}
              >
                Waive Late Fee
              </button>
            </div>

            {account.status !== 'Completed' && account.balance > 0 && (
              <div className="phase-c-subcard stack-sm">
                <h3 className="text-sm font-semibold">Early Settlement Calculator</h3>
                <div className="field">
                  <label htmlFor="rebate-pct" className="field-label">
                    Markup Rebate % (Settings default: {initialData.earlySettlementRebatePercent}%)
                  </label>
                  <input
                    id="rebate-pct"
                    type="number"
                    min={0}
                    max={100}
                    className="input font-mono-num"
                    value={rebatePercent}
                    onChange={(e) => {
                      setRebatePercent(e.target.value);
                      setConfirmSettlement(false);
                    }}
                  />
                </div>
                <dl className="phase-c-dl text-xs">
                  <div className="spec-row"><dt>Remaining Balance</dt><dd className="font-mono-num">{formatRs(settlementQuote.remainingBefore)}</dd></div>
                  <div className="spec-row"><dt>Est. Remaining Markup</dt><dd className="font-mono-num">{formatRs(settlementQuote.estimatedRemainingMarkup)}</dd></div>
                  <div className="spec-row"><dt>Rebate ({settlementQuote.rebatePercent}%)</dt><dd className="font-mono-num">- {formatRs(settlementQuote.rebate)}</dd></div>
                  <div className="spec-row"><dt><strong>Net Settlement</strong></dt><dd className="font-mono-num font-bold">{formatRs(settlementQuote.netSettlement)}</dd></div>
                </dl>
                <input
                  type="text"
                  className="input"
                  placeholder="Settlement note (optional)"
                  value={settlementNote}
                  onChange={(e) => setSettlementNote(e.target.value)}
                />
                {!confirmSettlement ? (
                  <button
                    type="button"
                    className="btn btn-outline btn-sm"
                    disabled={busy}
                    onClick={() => setConfirmSettlement(true)}
                  >
                    Prepare Early Settlement
                  </button>
                ) : (
                  <div className="row-wrap">
                    <button
                      type="button"
                      className="btn btn-primary btn-sm"
                      disabled={busy}
                      onClick={() =>
                        void handleAccountAction({
                          action: 'early_settlement',
                          rebatePercent: settlementQuote.rebatePercent,
                          ...(settlementNote.trim() ? { note: settlementNote.trim() } : {}),
                        })
                      }
                    >
                      Confirm &amp; Settle ({formatRs(settlementQuote.netSettlement)})
                    </button>
                    <button
                      type="button"
                      className="btn btn-outline btn-sm"
                      onClick={() => setConfirmSettlement(false)}
                    >
                      Cancel
                    </button>
                  </div>
                )}
              </div>
            )}
          </section>

          {/* Status Controls */}
          <section className="card stack-sm">
            <h2 className="card-title">Account Status Controls</h2>
            <p className="text-xs text-muted">
              An account can only be marked Completed once remaining balance is Rs. 0.
            </p>
            <div className="row-wrap">
              <button
                type="button"
                className="btn btn-outline btn-sm"
                disabled={busy || account.balance > 0 || account.status === 'Completed'}
                onClick={() => void handleAccountAction({ action: 'set_status', status: 'Completed' })}
              >
                Mark Completed
              </button>
              <button
                type="button"
                className="btn btn-outline-danger btn-sm"
                disabled={busy || account.status === 'Defaulted' || account.status === 'Completed'}
                onClick={() => void handleAccountAction({ action: 'set_status', status: 'Defaulted' })}
              >
                <ShieldAlert size={14} />
                <span>Mark Defaulted</span>
              </button>
              {account.status === 'Defaulted' && (
                <button
                  type="button"
                  className="btn btn-outline btn-sm"
                  disabled={busy}
                  onClick={() => void handleAccountAction({ action: 'set_status', status: 'Active' })}
                >
                  Restore Active
                </button>
              )}
            </div>
            {account.balance > 0 && (
              <p className="text-xs text-warning">
                Mark Completed is blocked while {formatRs(account.balance)} remains unpaid.
              </p>
            )}
          </section>

          {/* Internal Owner Notes */}
          <section className="card stack-sm">
            <h2 className="card-title">Internal Owner Notes</h2>
            <textarea
              className="input"
              rows={4}
              maxLength={1000}
              placeholder="Call logs, promises to pay, or visit notes (private to owner)"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
            />
            <button
              type="button"
              className="btn btn-outline btn-sm"
              disabled={busy}
              onClick={() => void handleAccountAction({ action: 'update_notes', note: notes })}
            >
              <Save size={14} />
              <span>Save Notes</span>
            </button>
          </section>
        </div>
      </div>

      {/* Payment Ledger History */}
      <section className="card stack-sm">
        <h2 className="card-title">Payments &amp; Receipts ({payments.length})</h2>
        {payments.length === 0 ? (
          <p className="text-sm text-muted">No payments recorded yet.</p>
        ) : (
          <div className="table-scroll">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Receipt #</th>
                  <th>Date</th>
                  <th>Method</th>
                  <th>Source</th>
                  <th className="text-end">Amount</th>
                  <th>Allocated Kists</th>
                  <th>Status</th>
                  <th>Note</th>
                </tr>
              </thead>
              <tbody>
                {payments.map((p) => (
                  <tr key={p.id}>
                    <td className="font-mono-num">{p.receiptNo || p.id}</td>
                    <td className="text-xs">{formatDatePK(p.paidOn || p.createdAt)}</td>
                    <td>{p.method}</td>
                    <td className="text-xs">{p.source}</td>
                    <td className="text-end font-mono-num">{formatRs(p.amount)}</td>
                    <td className="text-xs font-mono-num">
                      {p.allocations && p.allocations.length > 0
                        ? p.allocations.map((a) => `#${a.kistNumber}: ${formatRs(a.amount)}`).join(', ')
                        : '—'}
                    </td>
                    <td>
                      <span
                        className={`status-pill ${
                          p.status === 'Verified'
                            ? 'status-pill--info'
                            : p.status === 'Rejected'
                              ? 'status-pill--danger'
                              : 'status-pill--warning'
                        }`}
                      >
                        {p.status}
                      </span>
                    </td>
                    <td className="text-xs text-muted">{p.note || p.rejectReason || '—'}</td>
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
