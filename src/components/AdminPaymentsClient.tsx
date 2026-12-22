'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import {
  AlertTriangle,
  Banknote,
  CheckCircle2,
  Copy,
  Eye,
  Filter,
  Printer,
  RefreshCw,
  Search,
  Sparkles,
  X,
  XCircle,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import {
  buildAlreadyProcessedMessage,
  getAiFlagPillClass,
  getPaymentStatusPillClass,
  isInterruptedVerification,
  type CashAccountOption,
  type PaymentDetailViewData,
  type PaymentFlagFilter,
  type PaymentListRow,
  type PaymentListStatusFilter,
  type PaymentMethodFilter,
  type PaymentsPageData,
  type ReceiptShopHeader,
} from '../lib/adminPaymentsPure';
import { formatDatePK, formatRs } from '../lib/installment';
import type {
  InstallmentAccount,
  KistPayment,
  PaymentAiAnalysis,
} from '../types/store';
import { AdminReceiptModal } from './AdminReceiptModal';

interface AdminPaymentsClientProps {
  initialData: PaymentsPageData;
  shopHeader: ReceiptShopHeader;
}

const STATUS_TABS: PaymentListStatusFilter[] = [
  'Pending Verification',
  'Verified',
  'Rejected',
  'All',
];

export function AdminPaymentsClient({
  initialData,
  shopHeader,
}: AdminPaymentsClientProps) {
  const [sectionTab, setSectionTab] = useState<'queue' | 'cash'>('queue');

  // Queue state
  const [data, setData] = useState<PaymentsPageData>(initialData);
  const [statusFilter, setStatusFilter] = useState<PaymentListStatusFilter>('Pending Verification');
  const [methodFilter, setMethodFilter] = useState<PaymentMethodFilter>('All');
  const [flagFilter, setFlagFilter] = useState<PaymentFlagFilter>('all');
  const [search, setSearch] = useState('');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [limit, setLimit] = useState(initialData.limit || 20);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [bannerMsg, setBannerMsg] = useState('');

  // Verification modal state
  const [detailLoading, setDetailLoading] = useState(false);
  const [detail, setDetail] = useState<PaymentDetailViewData | null>(null);
  const [proofZoom, setProofZoom] = useState(1);
  const [rejectReason, setRejectReason] = useState('');
  const [deciding, setDeciding] = useState(false);
  const [decisionError, setDecisionError] = useState('');
  const [decisionSuccess, setDecisionSuccess] = useState('');
  const [aiChecking, setAiChecking] = useState(false);
  const [aiError, setAiError] = useState('');

  // Printable receipt state
  const [receiptState, setReceiptState] = useState<{
    payment: KistPayment;
    shop: ReceiptShopHeader;
    remainingBalance?: number;
  } | null>(null);

  // Cash entry tab state
  const [cashSearch, setCashSearch] = useState('');
  const [cashAccounts, setCashAccounts] = useState<CashAccountOption[]>([]);
  const [cashSearching, setCashSearching] = useState(false);
  const [selectedCashAccount, setSelectedCashAccount] = useState<CashAccountOption | null>(null);
  const [cashAmount, setCashAmount] = useState('');
  const [cashDate, setCashDate] = useState(new Date().toISOString().slice(0, 10));
  const [cashNote, setCashNote] = useState('');
  const [cashSubmitting, setCashSubmitting] = useState(false);
  const [cashError, setCashError] = useState('');
  const [cashSuccess, setCashSuccess] = useState('');

  const aiAvailable = data.aiPaymentCheckEnabled && data.aiEnvEnabled;

  async function loadPage(opts: {
    nextStatus?: PaymentListStatusFilter;
    nextMethod?: PaymentMethodFilter;
    nextFlag?: PaymentFlagFilter;
    nextQ?: string;
    nextFrom?: string;
    nextTo?: string;
    nextPage?: number;
    nextLimit?: number;
  }) {
    const targetStatus = opts.nextStatus ?? statusFilter;
    const targetMethod = opts.nextMethod ?? methodFilter;
    const targetFlag = opts.nextFlag ?? flagFilter;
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
      if (targetMethod !== 'All') qs.set('method', targetMethod);
      if (targetFlag !== 'all') qs.set('flag', targetFlag);
      if (targetQ.trim()) qs.set('q', targetQ.trim());
      if (targetFrom) qs.set('from', targetFrom);
      if (targetTo) qs.set('to', targetTo);
      qs.set('page', String(targetPage));
      qs.set('limit', String(targetLimit));

      const res = await fetch(`/api/admin/payments?${qs.toString()}`, {
        credentials: 'same-origin',
        cache: 'no-store',
      });
      const json = (await res.json().catch(() => null)) as {
        success?: boolean;
        message?: string;
        data?: PaymentsPageData;
      } | null;

      if (!res.ok || !json?.success || !json.data) {
        setError(json?.message || 'Could not load payments queue.');
        return;
      }
      setData(json.data);
    } catch {
      setError('Network error while loading payments.');
    } finally {
      setLoading(false);
    }
  }

  async function openPaymentModal(row: PaymentListRow) {
    setDetailLoading(true);
    setDecisionError('');
    setDecisionSuccess('');
    setAiError('');
    setRejectReason('');
    setProofZoom(1);
    setDetail(null);

    try {
      const res = await fetch(`/api/admin/payments/${encodeURIComponent(row.id)}`, {
        credentials: 'same-origin',
        cache: 'no-store',
      });
      const json = (await res.json().catch(() => null)) as {
        success?: boolean;
        message?: string;
        data?: PaymentDetailViewData;
      } | null;

      if (!res.ok || !json?.success || !json.data) {
        setError(json?.message || 'Could not load payment details.');
        return;
      }
      setDetail(json.data);
      if (json.data.payment.aiAnalysis?.suggestedRejectReason) {
        setRejectReason('');
      }
    } catch {
      setError('Network error while opening payment.');
    } finally {
      setDetailLoading(false);
    }
  }

  async function openReceiptForRow(row: PaymentListRow) {
    try {
      const res = await fetch(`/api/admin/payments/${encodeURIComponent(row.id)}`, {
        credentials: 'same-origin',
        cache: 'no-store',
      });
      const json = (await res.json().catch(() => null)) as {
        success?: boolean;
        data?: PaymentDetailViewData;
      } | null;
      if (!res.ok || !json?.success || !json.data) {
        setError('Could not load receipt details.');
        return;
      }
      setReceiptState({
        payment: json.data.payment,
        shop: json.data.shop,
        remainingBalance: json.data.account?.balance,
      });
    } catch {
      setError('Network error while loading receipt.');
    }
  }

  async function handleRunAiCheck() {
    if (!detail) return;
    setAiChecking(true);
    setAiError('');
    try {
      const res = await fetch('/api/admin/ai/payment-check', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ paymentId: detail.payment.id }),
      });
      const json = (await res.json().catch(() => null)) as {
        success?: boolean;
        message?: string;
        data?: PaymentAiAnalysis;
      } | null;

      if (!res.ok || !json?.success || !json.data) {
        setAiError(
          json?.message || 'AI check is unavailable. Please verify manually against your bank/wallet app.'
        );
        return;
      }

      // Strictly advisory: update ONLY aiAnalysis on client state, never status.
      setDetail((prev) =>
        prev
          ? {
              ...prev,
              payment: {
                ...prev.payment,
                aiAnalysis: json.data,
              },
            }
          : prev
      );
      setData((prev) => ({
        ...prev,
        items: prev.items.map((item) =>
          item.id === detail.payment.id
            ? { ...item, aiFlagLevel: json.data!.flagLevel }
            : item
        ),
      }));
    } catch {
      setAiError('Network error while running AI check.');
    } finally {
      setAiChecking(false);
    }
  }

  async function handleDecision(action: 'verify' | 'reject' | 'resume') {
    if (!detail || deciding) return;
    if (action === 'reject' && !rejectReason.trim()) {
      setDecisionError('Please enter a rejection reason before rejecting.');
      return;
    }

    setDeciding(true);
    setDecisionError('');
    setDecisionSuccess('');
    try {
      const res = await fetch(`/api/admin/payments/${encodeURIComponent(detail.payment.id)}`, {
        method: 'PATCH',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action,
          ...(action === 'reject' ? { rejectReason: rejectReason.trim() } : {}),
        }),
      });
      const json = (await res.json().catch(() => null)) as {
        success?: boolean;
        message?: string;
        data?: { payment: KistPayment; account: InstallmentAccount };
      } | null;

      if (res.status === 409) {
        setDecisionError(buildAlreadyProcessedMessage(json?.message, detail.payment.status));
        void loadPage({ nextPage: data.page });
        return;
      }

      if (!res.ok || !json?.success || !json.data) {
        setDecisionError(json?.message || `Action failed (HTTP ${res.status}).`);
        return;
      }

      const updatedPay = json.data.payment;
      const updatedAcc = json.data.account;
      setDetail((prev) =>
        prev
          ? {
              ...prev,
              payment: updatedPay,
              account: prev.account
                ? {
                    ...prev.account,
                    balance: updatedAcc.balance,
                    totalPaid: updatedAcc.totalPaid,
                    status: updatedAcc.status,
                    overdueCount: updatedAcc.kists.filter((k) => k.status === 'Overdue').length,
                  }
                : null,
            }
          : prev
      );

      if (updatedPay.status === 'Verified') {
        const msg = `Payment verified! Receipt ${updatedPay.receiptNo || updatedPay.id} allocated via FIFO. Remaining balance: ${formatRs(updatedAcc.balance)}.`;
        setDecisionSuccess(msg);
        setBannerMsg(msg);
      } else {
        const msg = `Payment rejected: ${updatedPay.rejectReason || rejectReason.trim()}`;
        setDecisionSuccess(msg);
        setBannerMsg(msg);
      }
      await loadPage({ nextPage: data.page });
    } catch {
      setDecisionError('Network error while processing payment decision.');
    } finally {
      setDeciding(false);
    }
  }

  async function handleSearchCashAccounts(e?: React.FormEvent) {
    if (e) e.preventDefault();
    setCashSearching(true);
    setCashError('');
    try {
      const qs = new URLSearchParams({ mode: 'cash_accounts', q: cashSearch.trim() });
      const res = await fetch(`/api/admin/payments?${qs.toString()}`, {
        credentials: 'same-origin',
        cache: 'no-store',
      });
      const json = (await res.json().catch(() => null)) as {
        success?: boolean;
        message?: string;
        data?: { accounts: CashAccountOption[] };
      } | null;
      if (!res.ok || !json?.success || !json.data) {
        setCashError(json?.message || 'Could not search active accounts.');
        return;
      }
      setCashAccounts(json.data.accounts);
    } catch {
      setCashError('Network error while searching accounts.');
    } finally {
      setCashSearching(false);
    }
  }

  async function handleSubmitCashPayment(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedCashAccount || cashSubmitting) return;
    const amt = Math.round(Number(cashAmount));
    if (!Number.isInteger(amt) || amt <= 0) {
      setCashError('Enter a valid positive whole-number amount.');
      return;
    }

    setCashSubmitting(true);
    setCashError('');
    setCashSuccess('');
    try {
      const res = await fetch('/api/admin/payments/cash', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          accountId: selectedCashAccount.id,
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
        setCashError(json?.message || 'Could not record cash payment.');
        return;
      }

      const { payment, account } = json.data;
      setCashSuccess(
        `Cash payment recorded (${formatRs(payment.amount)}). Receipt: ${
          payment.receiptNo || payment.id
        }. Remaining balance: ${formatRs(account.balance)}.`
      );
      setReceiptState({
        payment,
        shop: shopHeader,
        remainingBalance: account.balance,
      });
      setCashAmount('');
      setCashNote('');
      setSelectedCashAccount((prev) =>
        prev ? { ...prev, balance: account.balance, status: account.status } : null
      );
      void loadPage({ nextPage: 1 });
    } catch {
      setCashError('Network error while recording cash payment.');
    } finally {
      setCashSubmitting(false);
    }
  }

  const interrupted = detail ? isInterruptedVerification(detail.payment) : false;
  const isPending = detail?.payment.status === 'Pending Verification';

  return (
    <div className="stack-md">
      <div className="row-between">
        <div>
          <h1 className="page-title">Payments &amp; Verification</h1>
          <p className="text-sm text-muted">
            Verify or reject online payment proofs atomically with FIFO allocation, record shop-counter cash payments, and print official receipts.
          </p>
        </div>
        <span className="status-pill status-pill--neutral font-mono-num">
          {data.statusCounts['Pending Verification']} pending
        </span>
      </div>

      {/* Main Section Tabs */}
      <div className="phase-c-tab-bar" role="tablist" aria-label="Payments section tabs">
        <button
          type="button"
          role="tab"
          aria-selected={sectionTab === 'queue'}
          className={`phase-c-tab${sectionTab === 'queue' ? ' phase-c-tab--active' : ''}`}
          onClick={() => setSectionTab('queue')}
        >
          <span>Verification Queue &amp; History</span>
          <span className="phase-c-tab-count font-mono-num">{data.statusCounts.All}</span>
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={sectionTab === 'cash'}
          className={`phase-c-tab${sectionTab === 'cash' ? ' phase-c-tab--active' : ''}`}
          onClick={() => {
            setSectionTab('cash');
            if (cashAccounts.length === 0) void handleSearchCashAccounts();
          }}
        >
          <Banknote size={14} />
          <span>Record Cash Payment</span>
        </button>
      </div>

      {sectionTab === 'queue' && (
        <>
          {data.interruptedCount > 0 && (
            <div className="alert alert-warning row-between" role="alert">
              <div className="row-wrap">
                <AlertTriangle size={18} />
                <span className="text-sm">
                  <strong>{data.interruptedCount}</strong> payment verification
                  {data.interruptedCount === 1 ? '' : 's'} stopped mid-step and can be safely resumed without double-crediting.
                </span>
              </div>
              <button
                type="button"
                className="btn btn-outline btn-sm"
                onClick={() => {
                  setStatusFilter('Pending Verification');
                  void loadPage({ nextStatus: 'Pending Verification', nextPage: 1 });
                }}
              >
                Show Pending
              </button>
            </div>
          )}

          {bannerMsg && (
            <div className="alert alert-success row-between" role="status">
              <span className="text-sm">{bannerMsg}</span>
              <button
                type="button"
                className="btn btn-outline btn-sm"
                onClick={() => setBannerMsg('')}
              >
                Dismiss
              </button>
            </div>
          )}

          {/* Status Sub-tabs */}
          <div className="phase-c-tab-bar" role="tablist" aria-label="Payment status filter">
            {STATUS_TABS.map((tab) => {
              const active = statusFilter === tab;
              return (
                <button
                  key={tab}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  className={`phase-c-tab${active ? ' phase-c-tab--active' : ''}`}
                  onClick={() => {
                    setStatusFilter(tab);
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

          {/* Search & Filters */}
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
                <label htmlFor="pay-search" className="field-label">Search</label>
                <input
                  id="pay-search"
                  type="search"
                  className="input"
                  placeholder="Receipt #, account #, customer, TID, or item"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                />
              </div>

              <div className="field">
                <label htmlFor="pay-method" className="field-label">Method</label>
                <select
                  id="pay-method"
                  className="select"
                  value={methodFilter}
                  onChange={(e) => setMethodFilter(e.target.value as PaymentMethodFilter)}
                >
                  <option value="All">All Methods</option>
                  <option value="JazzCash">JazzCash</option>
                  <option value="Easypaisa">Easypaisa</option>
                  <option value="Bank Transfer">Bank Transfer</option>
                  <option value="Cash">Cash</option>
                  <option value="Other">Other</option>
                </select>
              </div>

              <div className="field">
                <label htmlFor="pay-flag" className="field-label">AI Flag</label>
                <select
                  id="pay-flag"
                  className="select"
                  value={flagFilter}
                  onChange={(e) => setFlagFilter(e.target.value as PaymentFlagFilter)}
                >
                  <option value="all">All</option>
                  <option value="suspicious">Suspicious</option>
                  <option value="review">Review</option>
                  <option value="ok">OK</option>
                  <option value="unchecked">Not Checked</option>
                </select>
              </div>

              <div className="field">
                <label htmlFor="pay-from" className="field-label">From</label>
                <input
                  id="pay-from"
                  type="date"
                  className="input"
                  value={fromDate}
                  onChange={(e) => setFromDate(e.target.value)}
                />
              </div>

              <div className="field">
                <label htmlFor="pay-to" className="field-label">To</label>
                <input
                  id="pay-to"
                  type="date"
                  className="input"
                  value={toDate}
                  onChange={(e) => setToDate(e.target.value)}
                />
              </div>

              <div className="field">
                <label htmlFor="pay-limit" className="field-label">Rows</label>
                <select
                  id="pay-limit"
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
                  onClick={() => {
                    setSearch('');
                    setMethodFilter('All');
                    setFlagFilter('all');
                    setFromDate('');
                    setToDate('');
                    setStatusFilter('Pending Verification');
                    void loadPage({
                      nextStatus: 'Pending Verification',
                      nextMethod: 'All',
                      nextFlag: 'all',
                      nextQ: '',
                      nextFrom: '',
                      nextTo: '',
                      nextPage: 1,
                    });
                  }}
                >
                  Reset
                </button>
              </div>
            </form>
          </section>

          {error && (
            <div className="alert alert-danger" role="alert">
              <AlertTriangle size={16} />
              <span className="text-sm">{error}</span>
            </div>
          )}

          {/* Payments Table */}
          <section className="card stack-sm">
            {data.items.length === 0 ? (
              <p className="text-sm text-muted">No payments match the current filters.</p>
            ) : (
              <div className="table-scroll">
                <table className="data-table">
                  <thead>
                    <tr>
                      <th>Receipt / TID</th>
                      <th>Account #</th>
                      <th>Customer</th>
                      <th>Sender (Masked)</th>
                      <th>Method</th>
                      <th className="text-end">Amount</th>
                      <th>AI Flag</th>
                      <th>Status</th>
                      <th>Date</th>
                      <th>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.items.map((row) => (
                      <tr key={row.id}>
                        <td className="font-mono-num text-xs">
                          <div>{row.receiptNo || '—'}</div>
                          <div className="text-muted">{row.transactionId}</div>
                        </td>
                        <td className="font-mono-num">
                          <Link href={`/admin/accounts/${encodeURIComponent(row.accountId)}`}>
                            {row.accountNo}
                          </Link>
                        </td>
                        <td>{row.customerName}</td>
                        <td className="text-xs text-muted">{row.senderMasked}</td>
                        <td>
                          {row.method}
                          {row.source === 'cash' && (
                            <span className="text-xs text-muted"> (cash)</span>
                          )}
                        </td>
                        <td className="text-end font-mono-num font-semibold">
                          {formatRs(row.amount)}
                        </td>
                        <td>
                          {row.aiFlagLevel ? (
                            <span className={getAiFlagPillClass(row.aiFlagLevel)}>
                              {row.aiFlagLevel}
                            </span>
                          ) : (
                            <span className="text-xs text-muted">Unchecked</span>
                          )}
                        </td>
                        <td>
                          <div className="stack-xs">
                            <span className={getPaymentStatusPillClass(row.status)}>
                              {row.status}
                            </span>
                            {isInterruptedVerification(row) && (
                              <span className="status-pill status-pill--danger">
                                Needs Resume
                              </span>
                            )}
                          </div>
                        </td>
                        <td className="text-xs text-muted">{formatDatePK(row.createdAt)}</td>
                        <td>
                          <div className="row-wrap">
                            <button
                              type="button"
                              className="btn btn-primary btn-sm"
                              onClick={() => void openPaymentModal(row)}
                            >
                              <Eye size={14} />
                              <span>{row.status === 'Pending Verification' ? 'Verify' : 'Details'}</span>
                            </button>
                            {row.status === 'Verified' && (
                              <button
                                type="button"
                                className="btn btn-outline btn-sm"
                                onClick={() => void openReceiptForRow(row)}
                              >
                                <Printer size={14} />
                                <span>Receipt</span>
                              </button>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            <div className="row-between">
              <span className="text-xs text-muted">
                Showing {data.items.length} of {data.total} payments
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
        </>
      )}

      {sectionTab === 'cash' && (
        <div className="split-2col">
          <section className="card stack-sm">
            <h2 className="card-title">1. Find Active Account</h2>
            <form onSubmit={(e) => void handleSearchCashAccounts(e)} className="row-wrap">
              <input
                type="search"
                className="input phase-c-filter-grow"
                placeholder="Account #, customer name, phone, or product"
                value={cashSearch}
                onChange={(e) => setCashSearch(e.target.value)}
              />
              <button type="submit" className="btn btn-outline btn-sm" disabled={cashSearching}>
                {cashSearching ? 'Searching...' : 'Search'}
              </button>
            </form>

            {cashAccounts.length === 0 ? (
              <p className="text-xs text-muted">
                No active accounts with remaining balance found for this search.
              </p>
            ) : (
              <div className="stack-xs">
                {cashAccounts.map((acc) => {
                  const selected = selectedCashAccount?.id === acc.id;
                  return (
                    <button
                      key={acc.id}
                      type="button"
                      className={`phase-d-acc-option${selected ? ' phase-d-acc-option--selected' : ''}`}
                      onClick={() => {
                        setSelectedCashAccount(acc);
                        setCashAmount(String(Math.min(acc.monthlyKist || acc.balance, acc.balance)));
                        setCashError('');
                        setCashSuccess('');
                      }}
                    >
                      <div className="row-between">
                        <strong className="font-mono-num">{acc.accountNo}</strong>
                        <span className="font-mono-num text-danger">Bal {formatRs(acc.balance)}</span>
                      </div>
                      <div className="text-xs text-muted">
                        {acc.customerName} ({acc.maskedPhone}) · {acc.productName}
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </section>

          <section className="card stack-sm">
            <h2 className="card-title">2. Record Shop Counter Cash Payment</h2>
            {cashError && (
              <div className="alert alert-danger" role="alert">
                <AlertTriangle size={16} />
                <span className="text-sm">{cashError}</span>
              </div>
            )}
            {cashSuccess && (
              <div className="alert alert-success" role="status">
                <CheckCircle2 size={16} />
                <span className="text-sm">{cashSuccess}</span>
              </div>
            )}

            {selectedCashAccount ? (
              <form onSubmit={(e) => void handleSubmitCashPayment(e)} className="stack-sm">
                <div className="phase-c-subcard text-xs stack-xs">
                  <div className="row-between">
                    <span>Selected Account</span>
                    <strong className="font-mono-num">{selectedCashAccount.accountNo}</strong>
                  </div>
                  <div className="row-between">
                    <span>Customer</span>
                    <strong>{selectedCashAccount.customerName}</strong>
                  </div>
                  <div className="row-between">
                    <span>Remaining Balance</span>
                    <strong className="font-mono-num text-danger">
                      {formatRs(selectedCashAccount.balance)}
                    </strong>
                  </div>
                </div>

                <div className="form-grid">
                  <div className="field">
                    <label htmlFor="d-cash-amt" className="field-label">Amount (Rs.)</label>
                    <input
                      id="d-cash-amt"
                      type="number"
                      min={1}
                      step={1}
                      required
                      className="input font-mono-num"
                      value={cashAmount}
                      onChange={(e) => setCashAmount(e.target.value)}
                    />
                  </div>
                  <div className="field">
                    <label htmlFor="d-cash-date" className="field-label">Paid On</label>
                    <input
                      id="d-cash-date"
                      type="date"
                      className="input"
                      value={cashDate}
                      onChange={(e) => setCashDate(e.target.value)}
                    />
                  </div>
                </div>

                <div className="field">
                  <label htmlFor="d-cash-note" className="field-label">Note (optional)</label>
                  <input
                    id="d-cash-note"
                    type="text"
                    className="input"
                    placeholder="Paid at shop counter"
                    value={cashNote}
                    onChange={(e) => setCashNote(e.target.value)}
                  />
                </div>

                <button
                  type="submit"
                  className="btn btn-primary btn-sm"
                  disabled={cashSubmitting || selectedCashAccount.balance <= 0}
                >
                  <Banknote size={14} />
                  <span>{cashSubmitting ? 'Recording...' : 'Record Cash & Issue Receipt'}</span>
                </button>
              </form>
            ) : (
              <p className="text-sm text-muted">
                Select an active account on the left to enter a cash payment and immediately generate a printable official receipt.
              </p>
            )}
          </section>
        </div>
      )}

      {/* Side-by-Side Verification Modal */}
      {(detail || detailLoading) && (
        <div
          className="modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="Payment Verification"
          onClick={() => {
            if (!deciding) {
              setDetail(null);
              setDetailLoading(false);
            }
          }}
        >
          <div className="modal-dialog modal-dialog--xl" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <div>
                <h2 className="card-title">
                  {detail ? `Payment Verification — ${detail.payment.accountNo}` : 'Loading payment...'}
                </h2>
                {detail && (
                  <p className="text-xs text-muted">
                    {detail.payment.customerName} · {detail.payment.method} · {formatRs(detail.payment.amount)}
                  </p>
                )}
              </div>
              <button
                type="button"
                className="btn btn-outline btn-sm"
                disabled={deciding}
                onClick={() => {
                  setDetail(null);
                  setDetailLoading(false);
                }}
              >
                <X size={16} />
                <span>Close</span>
              </button>
            </div>

            <div className="modal-body">
              {detailLoading || !detail ? (
                <p className="text-sm text-muted">Loading payment proof and account summary...</p>
              ) : (
                <div className="admin-pay-split">
                  {/* Left: Proof Screenshot + Submitted Fields */}
                  <div className="stack-sm">
                    <div className="row-between">
                      <h3 className="text-sm font-semibold">Submitted Proof Screenshot</h3>
                      {detail.payment.proofSignedUrl && (
                        <div className="row-wrap">
                          <button
                            type="button"
                            className="btn btn-outline btn-sm"
                            onClick={() => setProofZoom((z) => Math.max(1, Number((z - 0.5).toFixed(1))))}
                          >
                            <ZoomOut size={14} />
                          </button>
                          <span className="text-xs font-mono-num">{Math.round(proofZoom * 100)}%</span>
                          <button
                            type="button"
                            className="btn btn-outline btn-sm"
                            onClick={() => setProofZoom((z) => Math.min(2.5, Number((z + 0.5).toFixed(1))))}
                          >
                            <ZoomIn size={14} />
                          </button>
                        </div>
                      )}
                    </div>

                    <div className="phase-d-proof-viewport">
                      {detail.payment.proofSignedUrl ? (
                        detail.payment.proofResourceType === 'raw' ? (
                          <iframe
                            src={detail.payment.proofSignedUrl}
                            title="Payment proof PDF"
                            className="extract-pdf-embed"
                          />
                        ) : (
                          <img
                            src={detail.payment.proofSignedUrl}
                            alt="Payment proof screenshot"
                            className="phase-d-proof-img"
                            data-zoom={String(proofZoom)}
                          />
                        )
                      ) : (
                        <p className="text-xs text-muted">
                          No screenshot uploaded ({detail.payment.source === 'cash' ? 'shop counter cash payment' : 'missing file'}).
                        </p>
                      )}
                    </div>

                    <section className="phase-c-subcard">
                      <dl className="phase-c-dl text-xs">
                        <div className="spec-row"><dt>Receipt #</dt><dd className="font-mono-num">{detail.payment.receiptNo || 'Assigned on Verify'}</dd></div>
                        <div className="spec-row"><dt>Status</dt><dd><span className={getPaymentStatusPillClass(detail.payment.status)}>{detail.payment.status}</span></dd></div>
                        <div className="spec-row"><dt>Typed Amount</dt><dd className="font-mono-num font-bold">{formatRs(detail.payment.amount)}</dd></div>
                        <div className="spec-row"><dt>Typed TID</dt><dd className="font-mono-num font-bold">{detail.payment.transactionId}</dd></div>
                        <div className="spec-row"><dt>Method</dt><dd>{detail.payment.method}</dd></div>
                        <div className="spec-row"><dt>Paid On</dt><dd>{formatDatePK(detail.payment.paidOn || detail.payment.createdAt)}</dd></div>
                        <div className="spec-row"><dt>Sender Info</dt><dd>{detail.payment.senderInfo}</dd></div>
                        {detail.payment.note && (
                          <div className="spec-row"><dt>Customer Note</dt><dd>{detail.payment.note}</dd></div>
                        )}
                        {detail.account && (
                          <>
                            <div className="spec-row"><dt>Account Balance</dt><dd className="font-mono-num">{formatRs(detail.account.balance)}</dd></div>
                            <div className="spec-row"><dt>Overdue Kists</dt><dd className="font-mono-num">{detail.account.overdueCount}</dd></div>
                          </>
                        )}
                      </dl>
                    </section>
                  </div>

                  {/* Right: Advisory AI Check Panel + Owner Decision Buttons */}
                  <div className="stack-md">
                    <section className="card stack-sm">
                      <div className="row-between">
                        <div className="stack-xs">
                          <div className="row-wrap">
                            <Sparkles size={16} className="text-primary" />
                            <h3 className="card-title text-sm">AI Check Panel</h3>
                            {detail.payment.aiAnalysis && (
                              <span className={getAiFlagPillClass(detail.payment.aiAnalysis.flagLevel)}>
                                {detail.payment.aiAnalysis.flagLevel}
                              </span>
                            )}
                          </div>
                          <p className="text-xs font-semibold text-warning">
                            Advisory only. Only the owner&apos;s click decides.
                          </p>
                        </div>
                        <button
                          type="button"
                          className="btn btn-outline btn-sm"
                          disabled={
                            aiChecking ||
                            !aiAvailable ||
                            !detail.customerAiConsent ||
                            !detail.payment.proofPublicId
                          }
                          onClick={() => void handleRunAiCheck()}
                        >
                          <RefreshCw size={14} />
                          <span>{aiChecking ? 'Checking...' : detail.payment.aiAnalysis ? 'Re-run AI Check' : 'Run AI Check'}</span>
                        </button>
                      </div>

                      {!detail.customerAiConsent && detail.payment.proofPublicId && (
                        <p className="text-xs text-muted">
                          Customer has not opted in to AI screenshot checks. Verify manually against your JazzCash/Easypaisa/Bank app.
                        </p>
                      )}
                      {!aiAvailable && (
                        <p className="text-xs text-muted">
                          AI payment check is currently turned off in Settings. Verify manually before clicking Verify.
                        </p>
                      )}
                      {aiError && (
                        <div className="alert alert-danger" role="alert">
                          <span className="text-xs">{aiError}</span>
                        </div>
                      )}

                      {detail.payment.aiAnalysis ? (
                        <div className="stack-xs text-xs">
                          <div className="row-wrap">
                            <span className={`status-pill ${detail.payment.aiAnalysis.comparisons.tidMatches ? 'status-pill--info' : 'status-pill--danger'}`}>
                              TID {detail.payment.aiAnalysis.comparisons.tidMatches ? 'Match' : 'Mismatch'}
                            </span>
                            <span className={`status-pill ${detail.payment.aiAnalysis.comparisons.amountMatches ? 'status-pill--info' : 'status-pill--danger'}`}>
                              Amount {detail.payment.aiAnalysis.comparisons.amountMatches ? 'Match' : 'Mismatch'}
                            </span>
                            <span className={`status-pill ${detail.payment.aiAnalysis.comparisons.receiverMatchesShop ? 'status-pill--info' : 'status-pill--danger'}`}>
                              Receiver {detail.payment.aiAnalysis.comparisons.receiverMatchesShop ? 'OK' : 'Mismatch'}
                            </span>
                            <span className={`status-pill ${detail.payment.aiAnalysis.comparisons.dateWithin3Days ? 'status-pill--info' : 'status-pill--warning'}`}>
                              Date {detail.payment.aiAnalysis.comparisons.dateWithin3Days ? '<=3d' : '>3d'}
                            </span>
                            {detail.payment.aiAnalysis.comparisons.duplicateTid && (
                              <span className="status-pill status-pill--danger">Duplicate TID</span>
                            )}
                            {detail.payment.aiAnalysis.comparisons.duplicateImage && (
                              <span className="status-pill status-pill--danger">Duplicate Image</span>
                            )}
                          </div>
                          <ul className="phase-c-list">
                            {detail.payment.aiAnalysis.reasons.map((r, i) => (
                              <li key={i}>{r}</li>
                            ))}
                          </ul>
                          {detail.payment.aiAnalysis.suggestedRejectReason && isPending && (
                            <button
                              type="button"
                              className="btn btn-outline btn-sm"
                              onClick={() =>
                                setRejectReason(detail.payment.aiAnalysis!.suggestedRejectReason)
                              }
                            >
                              <Copy size={12} />
                              <span>Use suggested reject reason</span>
                            </button>
                          )}
                        </div>
                      ) : (
                        <p className="text-xs text-muted">
                          No AI check recorded yet. AI flags never change payment status or account balance.
                        </p>
                      )}
                    </section>

                    {decisionError && (
                      <div className="alert alert-danger" role="alert">
                        <AlertTriangle size={16} />
                        <span className="text-sm">{decisionError}</span>
                      </div>
                    )}

                    {decisionSuccess && (
                      <div className="alert alert-success" role="status">
                        <CheckCircle2 size={16} />
                        <span className="text-sm">{decisionSuccess}</span>
                      </div>
                    )}

                    {interrupted && (
                      <section className="card stack-sm">
                        <div className="row-wrap text-danger">
                          <AlertTriangle size={16} />
                          <h3 className="card-title text-sm">Interrupted Verification Detected</h3>
                        </div>
                        <p className="text-xs text-muted">
                          Processing stopped at step <strong>{detail.payment.processingStep}</strong>. Click Resume to finish cleanly without double-crediting the account.
                        </p>
                        <button
                          type="button"
                          className="btn btn-primary btn-sm"
                          disabled={deciding}
                          onClick={() => void handleDecision('resume')}
                        >
                          <RefreshCw size={14} />
                          <span>{deciding ? 'Resuming...' : 'Resume Verification'}</span>
                        </button>
                      </section>
                    )}

                    {isPending && !interrupted && (
                      <section className="card stack-sm">
                        <h3 className="card-title text-sm">Owner Decision</h3>
                        <button
                          type="button"
                          className="btn btn-primary btn-sm"
                          disabled={deciding}
                          onClick={() => void handleDecision('verify')}
                        >
                          <CheckCircle2 size={14} />
                          <span>{deciding ? 'Processing...' : `Verify & Allocate ${formatRs(detail.payment.amount)} (FIFO)`}</span>
                        </button>

                        <hr className="receipt-divider" />

                        <div className="field">
                          <label htmlFor="pay-reject-reason" className="field-label">
                            Rejection Reason (required to reject)
                          </label>
                          <textarea
                            id="pay-reject-reason"
                            className="input"
                            rows={3}
                            placeholder="Explain why this payment proof is rejected"
                            value={rejectReason}
                            onChange={(e) => setRejectReason(e.target.value)}
                          />
                        </div>
                        <button
                          type="button"
                          className="btn btn-outline-danger btn-sm"
                          disabled={deciding || !rejectReason.trim()}
                          onClick={() => void handleDecision('reject')}
                        >
                          <XCircle size={14} />
                          <span>{deciding ? 'Processing...' : 'Reject Payment'}</span>
                        </button>
                      </section>
                    )}

                    {detail.payment.status === 'Verified' && (
                      <section className="card stack-sm">
                        <p className="text-sm font-semibold">
                          Verified · Receipt {detail.payment.receiptNo || detail.payment.id}
                        </p>
                        <div className="row-wrap">
                          <button
                            type="button"
                            className="btn btn-primary btn-sm"
                            onClick={() =>
                              setReceiptState({
                                payment: detail.payment,
                                shop: detail.shop,
                                remainingBalance: detail.account?.balance,
                              })
                            }
                          >
                            <Printer size={14} />
                            <span>Print Official Receipt</span>
                          </button>
                          {detail.account && (
                            <Link
                              href={`/admin/accounts/${encodeURIComponent(detail.account.id)}`}
                              className="btn btn-outline btn-sm"
                            >
                              Open Account Ledger
                            </Link>
                          )}
                        </div>
                      </section>
                    )}

                    {detail.payment.status === 'Rejected' && (
                      <section className="card stack-xs">
                        <p className="text-sm font-semibold text-danger">Rejected</p>
                        <p className="text-xs text-muted">
                          Reason: {detail.payment.rejectReason || 'No reason stored.'}
                        </p>
                      </section>
                    )}
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {receiptState && (
        <AdminReceiptModal
          payment={receiptState.payment}
          shop={receiptState.shop}
          remainingBalance={receiptState.remainingBalance}
          onClose={() => setReceiptState(null)}
        />
      )}
    </div>
  );
}
