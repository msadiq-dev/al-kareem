'use client';

import React, { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  AlertTriangle,
  Award,
  Bell,
  Check,
  CheckCircle2,
  Copy,
  CreditCard,
  FileText,
  LogOut,
  Printer,
  Upload,
  UserCheck,
  X,
} from 'lucide-react';
import { formatDatePK, formatRs } from '../lib/installment';
import type {
  InAppNotification,
  InstallmentAccount,
  InstallmentApplication,
  KistPayment,
  PaymentMethod,
  ShopSettings,
  UserProfile,
} from '../types/store';

interface CustomerPortalProps {
  customer: UserProfile;
  authToken?: string | null;
  onLogout: () => void;
  accounts: InstallmentAccount[];
  applications: InstallmentApplication[];
  payments: KistPayment[];
  notifications: InAppNotification[];
  settings: ShopSettings;
  onConsentChange: (consent: boolean) => Promise<void>;
  onRefresh: () => Promise<void>;
}

type PortalTab = 'accounts' | 'applications' | 'notifications' | 'profile';

const TIMELINE_STEPS = ['Pending', 'Under Review', 'Approved', 'Delivered'] as const;
const MAX_PROOF_BYTES = 3 * 1024 * 1024;
const ALLOWED_PROOF_MIMES = new Set(['image/jpeg', 'image/jpg', 'image/png', 'image/webp']);

function createIdempotencyKey(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `pay-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export const CustomerPortal: React.FC<CustomerPortalProps> = ({
  customer,
  onLogout,
  accounts,
  applications,
  payments,
  notifications,
  settings,
  onConsentChange,
  onRefresh,
}) => {
  const [subTab, setSubTab] = useState<PortalTab>('accounts');

  const myAccounts = useMemo(
    () => accounts.filter((a) => a.customerId === customer.id),
    [accounts, customer.id]
  );
  const myApps = useMemo(
    () => applications.filter((a) => a.customerId === customer.id),
    [applications, customer.id]
  );
  const myPayments = useMemo(
    () => payments.filter((p) => p.customerId === customer.id),
    [payments, customer.id]
  );
  const myNotifications = useMemo(
    () => notifications.filter((n) => n.userId === customer.id),
    [notifications, customer.id]
  );
  const unreadCount = myNotifications.filter((n) => !n.isRead).length;

  const [selectedAccountId, setSelectedAccountId] = useState<string>(myAccounts[0]?.id || '');
  const activeAccount = myAccounts.find((a) => a.id === selectedAccountId) || myAccounts[0] || null;

  const [showPayModal, setShowPayModal] = useState(false);
  const [payAmount, setPayAmount] = useState<number>(0);
  const [payMethod, setPayMethod] = useState<Exclude<PaymentMethod, 'Cash'>>('Easypaisa');
  const [payTid, setPayTid] = useState('');
  const [senderInfo, setSenderInfo] = useState(`${customer.name} · ${customer.phone.slice(-4)}`);
  const [payNote, setPayNote] = useState('');
  const [proofFileName, setProofFileName] = useState('');
  const [proofPublicId, setProofPublicId] = useState<string | undefined>(undefined);
  const [proofSignedPreviewUrl, setProofSignedPreviewUrl] = useState<string | undefined>(undefined);
  const [proofImageHash, setProofImageHash] = useState<string | undefined>(undefined);
  const [payIdempotencyKey, setPayIdempotencyKey] = useState<string>('');
  const [uploadingProof, setUploadingProof] = useState(false);
  const [payError, setPayError] = useState('');
  const [paySuccess, setPaySuccess] = useState('');
  const [submittingPay, setSubmittingPay] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const [receiptModalPayment, setReceiptModalPayment] = useState<KistPayment | null>(null);
  const [agreementAccount, setAgreementAccount] = useState<InstallmentAccount | null>(null);
  const [nocAccount, setNocAccount] = useState<InstallmentAccount | null>(null);

  const [profileForm, setProfileForm] = useState({
    name: customer.name || '',
    fatherName: customer.fatherName || '',
    cnic: customer.cnic || '',
    address: customer.address || '',
    city: customer.city || settings.city,
    occupation: customer.occupation || '',
    monthlyIncome: customer.monthlyIncome || 0,
  });
  const [profileSavedMsg, setProfileSavedMsg] = useState('');
  const [profileErrMsg, setProfileErrMsg] = useState('');
  const [savingProfile, setSavingProfile] = useState(false);

  useEffect(() => {
    setProfileForm({
      name: customer.name || '',
      fatherName: customer.fatherName || '',
      cnic: customer.cnic || '',
      address: customer.address || '',
      city: customer.city || settings.city,
      occupation: customer.occupation || '',
      monthlyIncome: customer.monthlyIncome || 0,
    });
    setSenderInfo(`${customer.name} · ${customer.phone.slice(-4)}`);
  }, [customer, settings.city]);

  const jsonHeaders: Record<string, string> = {
    'Content-Type': 'application/json',
    'X-Requested-With': 'AL-Sadie-Web',
  };

  const totalPaid = myAccounts.reduce((s, a) => s + a.totalPaid, 0);
  const totalRemaining = myAccounts.reduce((s, a) => s + a.balance, 0);
  const overdueKists = myAccounts.flatMap((a) => a.kists.filter((k) => k.status === 'Overdue'));
  const nextDueKist = activeAccount?.kists.find(
    (k) => k.status === 'Overdue' || k.status === 'Due' || k.status === 'Partially Paid'
  );

  function openPayModal(acc: InstallmentAccount) {
    const kist = acc.kists.find(
      (k) => k.status === 'Overdue' || k.status === 'Due' || k.status === 'Partially Paid'
    );
    const defaultAmt = kist ? kist.amount + kist.lateFee - kist.paidAmount : acc.terms.kist;
    setSelectedAccountId(acc.id);
    setPayAmount(Math.max(100, defaultAmt));
    setPayTid('');
    setPayNote('');
    setProofFileName('');
    setProofPublicId(undefined);
    setProofSignedPreviewUrl(undefined);
    setProofImageHash(undefined);
    setPayIdempotencyKey(createIdempotencyKey());
    setPayError('');
    setPaySuccess('');
    setShowPayModal(true);
  }

  async function handleProofUpload(file?: File) {
    if (!file) return;
    const rawMime = file.type.toLowerCase();
    const normalizedMime = rawMime === 'image/jpg' ? 'image/jpeg' : rawMime;
    if (!ALLOWED_PROOF_MIMES.has(normalizedMime)) {
      setPayError('Only JPG, PNG, or WEBP screenshot images are allowed.');
      return;
    }
    if (file.size <= 0 || file.size > MAX_PROOF_BYTES) {
      setPayError('Screenshot file must be 3 MB or less.');
      return;
    }
    setPayError('');
    setUploadingProof(true);
    try {
      const buf = await file.arrayBuffer();
      const digest = await crypto.subtle.digest('SHA-256', buf);
      const hashHex = Array.from(new Uint8Array(digest))
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('')
        .slice(0, 24);

      const signRes = await fetch('/api/upload/sign', {
        method: 'POST',
        headers: jsonHeaders,
        credentials: 'same-origin',
        body: JSON.stringify({
          purpose: 'payment',
          mimeType: normalizedMime,
          fileSize: file.size,
        }),
      });
      const signJson = await signRes.json();
      if (!signRes.ok || !signJson.success || !signJson.data?.configured) {
        throw new Error(
          signJson.message || signJson.error || 'Cloudinary upload could not be authorized.'
        );
      }
      const s = signJson.data;
      const form = new FormData();
      form.append('file', file);
      form.append('api_key', s.apiKey);
      form.append('timestamp', String(s.timestamp));
      form.append('folder', s.folder);
      form.append('type', s.uploadType);
      if (s.allowedFormats) {
        form.append('allowed_formats', s.allowedFormats);
      }
      form.append('signature', s.signature);

      const cldRes = await fetch(`https://api.cloudinary.com/v1_1/${s.cloudName}/image/upload`, {
        method: 'POST',
        body: form,
      });
      const cldJson = await cldRes.json();
      if (!cldRes.ok || !cldJson.public_id) {
        throw new Error(cldJson.error?.message || 'Cloudinary upload failed.');
      }

      setProofFileName(file.name);
      setProofPublicId(cldJson.public_id);
      setProofSignedPreviewUrl(URL.createObjectURL(file));
      setProofImageHash(hashHex);
    } catch (err) {
      setPayError(err instanceof Error ? err.message : 'Could not upload screenshot.');
    } finally {
      setUploadingProof(false);
    }
  }

  async function submitPayment(e: React.FormEvent) {
    e.preventDefault();
    if (!activeAccount || submittingPay) return;
    if (uploadingProof) {
      setPayError('Please wait for screenshot upload to finish.');
      return;
    }
    if (!proofPublicId) {
      setPayError('Please upload your payment screenshot before submitting.');
      return;
    }

    const idemKey = payIdempotencyKey || createIdempotencyKey();
    if (!payIdempotencyKey) setPayIdempotencyKey(idemKey);

    setSubmittingPay(true);
    setPayError('');
    try {
      const res = await fetch('/api/payments', {
        method: 'POST',
        headers: {
          ...jsonHeaders,
          'Idempotency-Key': idemKey,
        },
        credentials: 'same-origin',
        body: JSON.stringify({
          accountId: activeAccount.id,
          amount: Number(payAmount),
          method: payMethod,
          transactionId: payTid.trim(),
          paidOn: new Date().toISOString(),
          senderInfo,
          ...(payNote.trim() ? { note: payNote.trim() } : {}),
          proofFileName: proofFileName || 'payment_screenshot.jpg',
          proofPublicId,
          proofResourceType: 'image',
          ...(proofImageHash ? { imageHash: proofImageHash } : {}),
          idempotencyKey: idemKey,
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        setPayError(json.message || json.error || 'Could not submit payment proof.');
        setSubmittingPay(false);
        return;
      }
      setPaySuccess('Payment proof submitted and marked Pending Verification.');
      setProofPublicId(undefined);
      setProofSignedPreviewUrl(undefined);
      setProofImageHash(undefined);
      setPayIdempotencyKey('');
      setShowPayModal(false);
      await onRefresh();
    } catch (err) {
      setPayError(err instanceof Error ? err.message : 'Network error.');
    } finally {
      setSubmittingPay(false);
    }
  }

  async function handleSaveProfile(e: React.FormEvent) {
    e.preventDefault();
    setSavingProfile(true);
    setProfileErrMsg('');
    setProfileSavedMsg('');
    try {
      const res = await fetch('/api/me/profile', {
        method: 'PUT',
        headers: jsonHeaders,
        credentials: 'same-origin',
        body: JSON.stringify({
          name: profileForm.name,
          fatherName: profileForm.fatherName,
          cnic: profileForm.cnic,
          address: profileForm.address,
          city: profileForm.city,
          occupation: profileForm.occupation,
          monthlyIncome: Number(profileForm.monthlyIncome) || 0,
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        setProfileErrMsg(json.message || json.error || 'Could not save profile.');
        return;
      }
      setProfileSavedMsg('Profile saved.');
      await onRefresh();
    } catch (err) {
      setProfileErrMsg(err instanceof Error ? err.message : 'Network error.');
    } finally {
      setSavingProfile(false);
    }
  }

  async function markNotificationRead(id: string) {
    await fetch(`/api/notifications/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      headers: jsonHeaders,
      credentials: 'same-origin',
    });
    await onRefresh();
  }

  function copyAccount(text: string, id: string) {
    void navigator.clipboard.writeText(text);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 1800);
  }

  const progressPct = activeAccount
    ? Math.min(100, Math.round((activeAccount.totalPaid / Math.max(1, activeAccount.totalPayable)) * 100))
    : 0;

  return (
    <section className="container page-section stack-md">
      <div className="row-between divider-bottom">
        <div>
          <p className="text-xs text-muted fw-600">Customer Portal · My Kist &amp; Applications</p>
          <h1 className="page-title">Assalam-o-Alaikum, {customer.name}</h1>
        </div>
        <div className="row-wrap">
          <Link href="/shop" className="btn btn-outline btn-sm">
            Browse Products
          </Link>
          <button
            type="button"
            onClick={onLogout}
            className="btn btn-outline-danger btn-sm"
          >
            <LogOut size={16} />
            <span>Sign Out</span>
          </button>
        </div>
      </div>

      <div className="portal-layout">
        <aside className="no-print portal-sidebar" aria-label="Customer Navigation">
          <div className="card portal-sidebar-nav">
            <button
              type="button"
              onClick={() => setSubTab('accounts')}
              className={`portal-side-btn ${subTab === 'accounts' ? 'portal-side-btn--active' : ''}`}
            >
              <CreditCard size={18} />
              <span>Accounts &amp; Kists ({myAccounts.length})</span>
            </button>
            <button
              type="button"
              onClick={() => setSubTab('applications')}
              className={`portal-side-btn ${subTab === 'applications' ? 'portal-side-btn--active' : ''}`}
            >
              <FileText size={18} />
              <span>Applications &amp; Receipts ({myApps.length})</span>
            </button>
            <button
              type="button"
              onClick={() => setSubTab('notifications')}
              className={`portal-side-btn ${subTab === 'notifications' ? 'portal-side-btn--active' : ''}`}
            >
              <Bell size={18} />
              <span>Notifications{unreadCount > 0 ? ` (${unreadCount})` : ''}</span>
            </button>
            <button
              type="button"
              onClick={() => setSubTab('profile')}
              className={`portal-side-btn ${subTab === 'profile' ? 'portal-side-btn--active' : ''}`}
            >
              <UserCheck size={18} />
              <span>My Profile</span>
            </button>
          </div>
        </aside>

        <div className="stack-md">
          {paySuccess && (
            <div className="alert alert-success" role="status">
              <CheckCircle2 size={18} className="shrink-0" />
              <span>{paySuccess}</span>
            </div>
          )}

          {subTab === 'accounts' && (
            <>
              {overdueKists.length > 0 && (
                <div className="alert alert-danger row-between">
                  <div className="row-nowrap-top">
                    <AlertTriangle size={20} className="shrink-0" />
                    <div>
                      <p className="fw-700">
                        {overdueKists.length} Overdue Kist ({formatRs(overdueKists.reduce((s, k) => s + k.amount + k.lateFee - k.paidAmount, 0))})
                      </p>
                      <p className="text-xs text-dark">
                        Please upload your JazzCash, Easypaisa, or Bank transfer proof to clear your schedule.
                      </p>
                    </div>
                  </div>
                  {activeAccount && activeAccount.status === 'Active' && (
                    <button
                      type="button"
                      onClick={() => openPayModal(activeAccount)}
                      className="btn btn-danger btn-sm"
                    >
                      Pay Overdue Kist Now
                    </button>
                  )}
                </div>
              )}

              <div className="kpi-grid">
                <div className="card">
                  <p className="text-xs text-muted">Installment Accounts</p>
                  <p className="font-mono-num kpi-value">{myAccounts.length}</p>
                </div>
                <div className="card">
                  <p className="text-xs text-muted">Total Paid (Kists)</p>
                  <p className="font-mono-num kpi-value badge-text-primary">{formatRs(totalPaid)}</p>
                </div>
                <div className="card">
                  <p className="text-xs text-muted">Remaining Balance</p>
                  <p className="font-mono-num kpi-value">{formatRs(totalRemaining)}</p>
                </div>
                <div className="surface-warm">
                  <p className="text-xs fw-600 text-accent-ink">Next Due Kist</p>
                  <p className="font-mono-num kpi-value">
                    {nextDueKist
                      ? formatRs(nextDueKist.amount + nextDueKist.lateFee - nextDueKist.paidAmount)
                      : 'All Clear'}
                  </p>
                  <p className="text-xs text-accent-ink">
                    {nextDueKist
                      ? `Due ${formatDatePK(nextDueKist.dueDate)} · ${nextDueKist.status}`
                      : 'No pending dues'}
                  </p>
                </div>
              </div>

              {myAccounts.length > 1 && (
                <div className="row-wrap">
                  {myAccounts.map((acc) => (
                    <button
                      key={acc.id}
                      type="button"
                      onClick={() => setSelectedAccountId(acc.id)}
                      className={`btn btn-sm ${
                        activeAccount?.id === acc.id ? 'btn-soft-primary' : 'btn-outline'
                      }`}
                    >
                      {acc.accountNo} · {acc.productName}
                    </button>
                  ))}
                </div>
              )}

              {activeAccount ? (
                <div className="card stack-md">
                  <div className="row-between divider-bottom">
                    <div>
                      <p className="font-mono-num text-xs badge-text-primary">
                        {activeAccount.accountNo} · {activeAccount.status}
                      </p>
                      <h2 className="card-title mt-xs">{activeAccount.productName}</h2>
                      <p className="text-xs text-muted mt-xs">
                        Delivered {formatDatePK(activeAccount.deliveryDate)} · Advance{' '}
                        {formatRs(activeAccount.terms.advance)} · {activeAccount.terms.months} Months Plan
                      </p>
                    </div>
                    <div className="row-wrap">
                      {activeAccount.balance > 0 && activeAccount.status === 'Active' && (
                        <button
                          type="button"
                          onClick={() => openPayModal(activeAccount)}
                          className="btn btn-primary"
                        >
                          Pay Kist Online
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => setAgreementAccount(activeAccount)}
                        className="btn btn-outline btn-sm"
                      >
                        <FileText size={16} />
                        <span>Print Agreement</span>
                      </button>
                      {(activeAccount.status === 'Completed' || activeAccount.balance === 0) && (
                        <button
                          type="button"
                          onClick={() => setNocAccount(activeAccount)}
                          className="btn btn-accent btn-sm"
                        >
                          <Award size={16} />
                          <span>Clearance Certificate (NOC)</span>
                        </button>
                      )}
                    </div>
                  </div>

                  <div>
                    <div className="row-between text-xs text-muted fw-600">
                      <span>Installment Repayment Progress</span>
                      <span className="font-mono-num text-dark">{progressPct}% paid</span>
                    </div>
                    <progress
                      value={progressPct}
                      max={100}
                      aria-label="Installment repayment progress"
                      className="progress-native"
                    />
                  </div>

                  <div>
                    <table className="responsive-table">
                      <thead>
                        <tr>
                          <th>Kist #</th>
                          <th>Due Date</th>
                          <th className="text-end">Amount</th>
                          <th className="text-end">Late Fee</th>
                          <th className="text-end">Paid</th>
                          <th>Status</th>
                        </tr>
                      </thead>
                      <tbody>
                        {activeAccount.kists.map((k) => {
                          const statusTone =
                            k.status === 'Paid'
                              ? 'badge-text-ok'
                              : k.status === 'Overdue'
                              ? 'badge-text-danger'
                              : k.status === 'Due'
                              ? 'badge-text-due'
                              : k.status === 'Pending Verification'
                              ? 'badge-text-primary'
                              : 'badge-text-muted';
                          return (
                            <tr key={k.id} className={k.status === 'Overdue' ? 'is-overdue' : ''}>
                              <td data-label="Kist #" className="font-mono-num fw-600">#{k.number}</td>
                              <td data-label="Due Date">{formatDatePK(k.dueDate)}</td>
                              <td data-label="Amount" className="text-end font-mono-num">
                                {formatRs(k.amount)}
                              </td>
                              <td data-label="Late Fee" className="text-end font-mono-num">
                                {k.lateFee > 0 ? formatRs(k.lateFee) : '—'}
                              </td>
                              <td data-label="Paid" className="text-end font-mono-num">
                                {formatRs(k.paidAmount)}
                              </td>
                              <td data-label="Status" className={statusTone}>{k.status}</td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>
              ) : (
                <div className="card text-center text-sm text-muted stack-sm">
                  <p>
                    No delivered installment account yet. Check Applications &amp; Receipts or apply on any product in the catalogue.
                  </p>
                  <div>
                    <Link href="/shop" className="btn btn-primary btn-sm">
                      Explore Installment Products
                    </Link>
                  </div>
                </div>
              )}
            </>
          )}

          {subTab === 'applications' && (
            <div className="split-2col">
              <div className="card stack-sm">
                <h2 className="card-title">My Applications &amp; Status Timeline ({myApps.length})</h2>
                {myApps.length === 0 ? (
                  <p className="text-xs text-muted">
                    You have not submitted any installment applications yet.
                  </p>
                ) : (
                  myApps.map((app) => {
                    const isRejected = app.status === 'Rejected' || app.status === 'Cancelled';
                    const currentIdx = TIMELINE_STEPS.indexOf(
                      app.status as (typeof TIMELINE_STEPS)[number]
                    );
                    const appDocs = [
                      app.documents.cnicFront,
                      app.documents.cnicBack,
                      app.documents.photo,
                      app.documents.bill,
                    ].filter((d) => Boolean(d?.signedUrl));

                    return (
                      <div key={app.id} className="surface-muted stack-xs text-xs">
                        <div className="row-between">
                          <span className="font-mono-num badge-text-primary">
                            {app.applicationNo}
                          </span>
                          <span
                            className={
                              isRejected
                                ? 'badge-text-danger'
                                : app.status === 'Delivered'
                                ? 'badge-text-ok'
                                : 'fw-600'
                            }
                          >
                            {app.status}
                          </span>
                        </div>
                        <p className="text-sm fw-700">{app.productName}</p>
                        <p className="text-muted">
                          Advance {formatRs(app.terms.advance)} · {formatRs(app.terms.kist)}/mo ×{' '}
                          {app.terms.months}m · Applied {formatDatePK(app.createdAt)}
                        </p>

                        {!isRejected && (
                          <div className="timeline-grid">
                            {TIMELINE_STEPS.map((st, idx) => {
                              const reached = currentIdx >= idx;
                              return (
                                <div key={st}>
                                  <div
                                    className={`timeline-bar ${
                                      reached ? 'timeline-bar--done' : ''
                                    }`}
                                  />
                                  <span className={reached ? 'badge-text-primary' : 'text-muted'}>
                                    {st}
                                  </span>
                                </div>
                              );
                            })}
                          </div>
                        )}

                        {appDocs.length > 0 && (
                          <div className="wizard-docs-previews">
                            {appDocs.map((d) =>
                              d.resourceType === 'raw' ? (
                                <a
                                  key={d.publicId}
                                  href={d.signedUrl}
                                  target="_blank"
                                  rel="noreferrer"
                                  className="btn btn-outline btn-sm"
                                >
                                  {d.label} (PDF)
                                </a>
                              ) : (
                                <div key={d.publicId} className="doc-preview-tile">
                                  <img
                                    src={d.signedUrl}
                                    alt={d.label}
                                    width={120}
                                    height={80}
                                    loading="lazy"
                                    className="doc-preview-img"
                                  />
                                  <p className="doc-preview-caption">{d.label}</p>
                                </div>
                              )
                            )}
                          </div>
                        )}

                        {app.adminRemarks && (
                          <p className="card text-xs">
                            <strong>Shop Remarks:</strong> {app.adminRemarks}
                          </p>
                        )}
                      </div>
                    );
                  })
                )}
              </div>

              <div className="card stack-sm">
                <h2 className="card-title">Payment History &amp; Receipts ({myPayments.length})</h2>
                {myPayments.length === 0 ? (
                  <p className="text-xs text-muted">No payments recorded yet.</p>
                ) : (
                  myPayments.map((pay) => (
                    <div key={pay.id} className="surface-muted row-between text-xs">
                      <div className="stack-xs">
                        <p className="font-mono-num fw-700">
                          {formatRs(pay.amount)} · {pay.method}
                        </p>
                        <p className="text-muted">
                          TID: {pay.transactionId} · {formatDatePK(pay.paidOn)} ·{' '}
                          <span
                            className={
                              pay.status === 'Verified'
                                ? 'badge-text-ok'
                                : pay.status === 'Rejected'
                                ? 'badge-text-danger'
                                : 'badge-text-due'
                            }
                          >
                            {pay.status}
                          </span>
                        </p>
                        {pay.rejectReason && (
                          <p className="badge-text-danger mt-xs">Reason: {pay.rejectReason}</p>
                        )}
                        {pay.proofSignedUrl && (
                          <img
                            src={pay.proofSignedUrl}
                            alt={`Proof ${pay.transactionId}`}
                            width={100}
                            height={64}
                            loading="lazy"
                            className="doc-preview-img"
                          />
                        )}
                      </div>
                      {pay.status === 'Verified' && (
                        <button
                          type="button"
                          onClick={() => setReceiptModalPayment(pay)}
                          className="btn btn-outline-primary btn-sm"
                        >
                          <Printer size={15} />
                          <span>Receipt</span>
                        </button>
                      )}
                    </div>
                  ))
                )}
              </div>
            </div>
          )}

          {subTab === 'notifications' && (
            <div className="card stack-md">
              <div className="row-between divider-bottom">
                <h2 className="card-title">In-App Notifications ({myNotifications.length})</h2>
                {unreadCount > 0 && (
                  <button
                    type="button"
                    onClick={() => void markNotificationRead('mark-all-read')}
                    className="btn btn-outline-primary btn-sm"
                  >
                    Mark all read
                  </button>
                )}
              </div>
              {myNotifications.length === 0 ? (
                <p className="text-xs text-muted">No notifications yet.</p>
              ) : (
                <div className="stack-sm">
                  {myNotifications.map((n) => (
                    <div
                      key={n.id}
                      className={`row-between text-xs ${
                        n.isRead ? 'surface-muted' : 'surface-soft-primary'
                      }`}
                    >
                      <div className="stack-xs">
                        <p className="fw-700">{n.title}</p>
                        <p className="text-muted prose-copy">{n.message}</p>
                        <p className="text-muted">{formatDatePK(n.createdAt)}</p>
                      </div>
                      {!n.isRead && (
                        <button
                          type="button"
                          onClick={() => void markNotificationRead(n.id)}
                          className="btn btn-outline-primary btn-sm"
                        >
                          Mark read
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {subTab === 'profile' && (
            <div className="split-2col">
              <form onSubmit={handleSaveProfile} className="card stack-md">
                <div>
                  <h2 className="card-title">Customer Profile Details</h2>
                  <p className="text-xs text-muted prose-copy mt-xs">
                    Keep your CNIC, home address, and income details updated to speed up future installment approvals.
                  </p>
                </div>
                {profileSavedMsg && <div className="alert alert-success">{profileSavedMsg}</div>}
                {profileErrMsg && <div className="alert alert-danger">{profileErrMsg}</div>}

                <div className="form-grid">
                  <div>
                    <label htmlFor="prof-name" className="label">Full Name</label>
                    <input
                      id="prof-name"
                      required
                      value={profileForm.name}
                      onChange={(e) => setProfileForm({ ...profileForm, name: e.target.value })}
                      className="input"
                    />
                  </div>
                  <div>
                    <label htmlFor="prof-father" className="label">Father / Husband Name</label>
                    <input
                      id="prof-father"
                      value={profileForm.fatherName}
                      onChange={(e) =>
                        setProfileForm({ ...profileForm, fatherName: e.target.value })
                      }
                      className="input"
                    />
                  </div>
                  <div>
                    <label htmlFor="prof-cnic" className="label">CNIC (13 digits)</label>
                    <input
                      id="prof-cnic"
                      value={profileForm.cnic}
                      onChange={(e) => setProfileForm({ ...profileForm, cnic: e.target.value })}
                      placeholder="17301-xxxxxxx-x"
                      className="input font-mono-num"
                    />
                  </div>
                  <div>
                    <label htmlFor="prof-phone" className="label">Registered Mobile (Login ID)</label>
                    <input
                      id="prof-phone"
                      disabled
                      value={customer.phone}
                      className="input font-mono-num"
                    />
                  </div>
                  <div className="form-span-full">
                    <label htmlFor="prof-addr" className="label">Current Address</label>
                    <input
                      id="prof-addr"
                      value={profileForm.address}
                      onChange={(e) => setProfileForm({ ...profileForm, address: e.target.value })}
                      className="input"
                    />
                  </div>
                  <div>
                    <label htmlFor="prof-city" className="label">City</label>
                    <input
                      id="prof-city"
                      value={profileForm.city}
                      onChange={(e) => setProfileForm({ ...profileForm, city: e.target.value })}
                      className="input"
                    />
                  </div>
                  <div>
                    <label htmlFor="prof-occ" className="label">
                      Occupation &amp; Monthly Income (PKR)
                    </label>
                    <div className="row-wrap">
                      <input
                        id="prof-occ"
                        value={profileForm.occupation}
                        placeholder="Occupation"
                        onChange={(e) =>
                          setProfileForm({ ...profileForm, occupation: e.target.value })
                        }
                        className="input flex-1"
                      />
                      <input
                        id="prof-income"
                        name="monthlyIncome"
                        type="number"
                        aria-label="Monthly Income PKR"
                        min={0}
                        value={profileForm.monthlyIncome}
                        onChange={(e) =>
                          setProfileForm({
                            ...profileForm,
                            monthlyIncome: Number(e.target.value),
                          })
                        }
                        className="input font-mono-num w-compact-price"
                      />
                    </div>
                  </div>
                </div>
                <div>
                  <button type="submit" disabled={savingProfile} className="btn btn-primary">
                    {savingProfile ? 'Saving...' : 'Save Profile Changes'}
                  </button>
                </div>
              </form>

              <div className="card stack-sm">
                <h3 className="card-title">AI Privacy &amp; Consent</h3>
                <label htmlFor="portal-ai-consent" className="checkbox-row">
                  <input
                    id="portal-ai-consent"
                    name="aiDocCheckConsent"
                    type="checkbox"
                    checked={customer.aiDocCheckConsent}
                    onChange={(e) => void onConsentChange(e.target.checked)}
                    className="checkbox-input"
                  />
                  <span className="text-xs">
                    <strong>AI Document Clarity Consent:</strong> Allow AI quality checks on my uploaded CNIC and photo images to detect blur or missing corners.{' '}
                    {customer.aiDocCheckConsentAt &&
                      `(Consented on ${formatDatePK(customer.aiDocCheckConsentAt)})`}
                  </span>
                </label>
                <p className="text-xs text-muted prose-copy">
                  To request password reset or personal data deletion (after account completion), please contact Al-Sadie Showroom Desk.
                </p>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Mobile & Tablet Fixed Bottom Tab Bar (<1024px) */}
      <nav className="no-print portal-bottom-nav" aria-label="Customer Portal Tabs">
        <button
          type="button"
          onClick={() => setSubTab('accounts')}
          className={`portal-bottom-btn ${
            subTab === 'accounts' ? 'portal-bottom-btn--active' : ''
          }`}
        >
          <CreditCard size={20} />
          <span>Accounts</span>
        </button>
        <button
          type="button"
          onClick={() => setSubTab('applications')}
          className={`portal-bottom-btn ${
            subTab === 'applications' ? 'portal-bottom-btn--active' : ''
          }`}
        >
          <FileText size={20} />
          <span>Apps</span>
        </button>
        <button
          type="button"
          onClick={() => setSubTab('notifications')}
          className={`portal-bottom-btn ${
            subTab === 'notifications' ? 'portal-bottom-btn--active' : ''
          }`}
        >
          <Bell size={20} />
          {unreadCount > 0 && <span className="portal-bottom-badge">{unreadCount}</span>}
          <span>Alerts</span>
        </button>
        <button
          type="button"
          onClick={() => setSubTab('profile')}
          className={`portal-bottom-btn ${
            subTab === 'profile' ? 'portal-bottom-btn--active' : ''
          }`}
        >
          <UserCheck size={20} />
          <span>Profile</span>
        </button>
      </nav>

      {/* Pay Kist Modal */}
      {showPayModal && activeAccount && (
        <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="Pay Kist Online">
          <form onSubmit={submitPayment} className="modal-dialog">
            <div className="modal-header">
              <div>
                <h3 className="card-title">Pay Kist Online — {activeAccount.accountNo}</h3>
                <p className="text-xs text-muted">
                  Step 1: Send payment to an Al-Sadie account below. Step 2: Enter TID and upload screenshot.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowPayModal(false)}
                aria-label="Close pay kist modal"
                className="icon-btn"
              >
                <X size={20} />
              </button>
            </div>

            <div className="modal-body stack-md">
              {payError && (
                <div className="alert alert-danger" role="alert">
                  {payError}
                </div>
              )}

              <div className="stack-xs">
                {settings.paymentAccounts
                  .filter((pa) => pa.isActive)
                  .map((pa) => (
                    <div key={pa.id} className="surface-muted row-between text-xs">
                      <div>
                        <p className="fw-700">
                          {pa.method} · {pa.accountTitle}
                        </p>
                        <p className="font-mono-num badge-text-primary">
                          {pa.accountNumber} {pa.iban ? `(${pa.iban})` : ''}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => copyAccount(pa.iban || pa.accountNumber, pa.id)}
                        className="btn btn-outline btn-sm"
                      >
                        {copiedId === pa.id ? (
                          <Check size={14} className="badge-text-ok" />
                        ) : (
                          <Copy size={14} />
                        )}
                        <span>{copiedId === pa.id ? 'Copied' : 'Copy'}</span>
                      </button>
                    </div>
                  ))}
              </div>

              <div className="form-grid">
                <div>
                  <label htmlFor="pay-amount" className="label">Amount Sent (PKR)</label>
                  <input
                    id="pay-amount"
                    type="number"
                    required
                    min={100}
                    value={payAmount}
                    onChange={(e) => setPayAmount(Number(e.target.value))}
                    className="input font-mono-num"
                  />
                </div>
                <div>
                  <label htmlFor="pay-method" className="label">Payment Method</label>
                  <select
                    id="pay-method"
                    value={payMethod}
                    onChange={(e) =>
                      setPayMethod(e.target.value as Exclude<PaymentMethod, 'Cash'>)
                    }
                    className="select"
                  >
                    <option value="Easypaisa">Easypaisa</option>
                    <option value="JazzCash">JazzCash</option>
                    <option value="Bank Transfer">Bank Transfer (IBFT)</option>
                    <option value="Other">Other</option>
                  </select>
                </div>
                <div>
                  <label htmlFor="pay-tid" className="label">Transaction ID (TID)</label>
                  <input
                    id="pay-tid"
                    required
                    minLength={4}
                    placeholder="e.g. EP1234567890"
                    value={payTid}
                    onChange={(e) => setPayTid(e.target.value)}
                    className="input font-mono-num text-upper"
                  />
                </div>
                <div>
                  <label htmlFor="pay-sender" className="label">Sender Name &amp; Last 4</label>
                  <input
                    id="pay-sender"
                    required
                    value={senderInfo}
                    onChange={(e) => setSenderInfo(e.target.value)}
                    className="input"
                  />
                </div>
              </div>

              <div className="stack-xs">
                <p className="label">Transaction Screenshot (JPG, PNG, WEBP · max 3 MB) *</p>
                <label htmlFor="pay-proof-file" className="btn btn-soft-primary btn-full border-dashed">
                  <Upload size={16} />
                  <span>
                    {uploadingProof
                      ? 'Uploading screenshot securely...'
                      : proofPublicId
                      ? `Attached: ${proofFileName}`
                      : 'Click to attach payment screenshot'}
                  </span>
                  <input
                    id="pay-proof-file"
                    name="proofFile"
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    className="sr-only-input"
                    disabled={uploadingProof}
                    onChange={(e) => void handleProofUpload(e.target.files?.[0])}
                  />
                </label>
                {proofSignedPreviewUrl && (
                  <img
                    src={proofSignedPreviewUrl}
                    alt="Uploaded payment screenshot preview"
                    width={180}
                    height={110}
                    className="doc-preview-img"
                  />
                )}
              </div>

              <div>
                <label htmlFor="pay-note" className="label">Optional Note</label>
                <input
                  id="pay-note"
                  value={payNote}
                  onChange={(e) => setPayNote(e.target.value)}
                  placeholder="e.g. Monthly kist #3"
                  className="input"
                />
              </div>
            </div>

            <div className="modal-footer">
              <button
                type="button"
                onClick={() => setShowPayModal(false)}
                className="btn btn-outline"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submittingPay || uploadingProof}
                className="btn btn-primary"
              >
                {uploadingProof
                  ? 'Uploading...'
                  : submittingPay
                  ? 'Submitting...'
                  : 'Submit Proof'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Printable Digital Receipt Modal */}
      {receiptModalPayment && (
        <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="Payment Receipt">
          <div className="modal-dialog">
            <div className="modal-body stack-md">
              <div className="divider-bottom text-center">
                <p className="page-title badge-text-primary">{settings.shopName}</p>
                <p className="text-xs text-muted">{settings.address}, {settings.city}</p>
                <p className="font-mono-num text-xs fw-700 mt-xs">
                  PAYMENT RECEIPT · {receiptModalPayment.receiptNo}
                </p>
              </div>
              <div className="stack-xs text-sm">
                <div className="row-between">
                  <span className="text-muted">Customer</span>
                  <span className="fw-600">{receiptModalPayment.customerName}</span>
                </div>
                <div className="row-between">
                  <span className="text-muted">Account No</span>
                  <span className="font-mono-num fw-600">{receiptModalPayment.accountNo}</span>
                </div>
                <div className="row-between">
                  <span className="text-muted">Item</span>
                  <span className="text-end fw-600">{receiptModalPayment.productName}</span>
                </div>
                <div className="row-between">
                  <span className="text-muted">Method / TID</span>
                  <span className="font-mono-num">
                    {receiptModalPayment.method} · {receiptModalPayment.transactionId}
                  </span>
                </div>
                <div className="row-between">
                  <span className="text-muted">Paid Date</span>
                  <span>
                    {formatDatePK(receiptModalPayment.verifiedAt || receiptModalPayment.paidOn)}
                  </span>
                </div>
                <div className="row-between divider-top text-base fw-700 badge-text-primary">
                  <span>Amount Received</span>
                  <span className="font-mono-num">{formatRs(receiptModalPayment.amount)}</span>
                </div>
              </div>
            </div>
            <div className="no-print modal-footer">
              <button
                type="button"
                onClick={() => setReceiptModalPayment(null)}
                className="btn btn-outline"
              >
                Close
              </button>
              <button type="button" onClick={() => window.print()} className="btn btn-primary">
                Print Receipt
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Printable Agreement Modal */}
      {agreementAccount && (
        <div
          className="modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="Installment Agreement"
        >
          <div className="modal-dialog modal-dialog--wide">
            <div className="modal-body stack-md">
              <div className="text-center">
                <h3 className="page-title badge-text-primary">
                  {settings.shopName} — Fixed Installment (Kist) Agreement
                </h3>
                <p className="text-xs text-muted mt-xs">
                  Account {agreementAccount.accountNo} · Delivered{' '}
                  {formatDatePK(agreementAccount.deliveryDate)}
                </p>
              </div>
              <div className="surface-muted stack-xs text-xs">
                <p>
                  <strong>Buyer:</strong> {agreementAccount.customerName} (
                  {agreementAccount.customerPhone})
                </p>
                <p>
                  <strong>Item:</strong> {agreementAccount.productName}
                </p>
                <p>
                  <strong>Agreed Fixed Terms:</strong> Cash{' '}
                  {formatRs(agreementAccount.terms.cashPrice)} | Advance{' '}
                  {formatRs(agreementAccount.terms.advance)} | Total Kist Payable{' '}
                  {formatRs(agreementAccount.terms.totalPayable)} |{' '}
                  {agreementAccount.terms.months} Monthly Kists of{' '}
                  {formatRs(agreementAccount.terms.kist)}
                </p>
                <p className="text-muted prose-copy">
                  Monthly kists are due on the scheduled date with a {settings.graceDays}-day grace period. Clearance (NOC) is issued once balance reaches Rs. 0.
                </p>
              </div>
            </div>
            <div className="no-print modal-footer">
              <button
                type="button"
                onClick={() => setAgreementAccount(null)}
                className="btn btn-outline"
              >
                Close
              </button>
              <button type="button" onClick={() => window.print()} className="btn btn-primary">
                Print Agreement
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Printable NOC Clearance Certificate Modal */}
      {nocAccount && (
        <div
          className="modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="Clearance Certificate"
        >
          <div className="modal-dialog modal-dialog--noc">
            <div className="modal-body stack-md">
              <div className="divider-bottom text-center">
                <Award size={40} className="icon-accent-center" />
                <p className="page-title badge-text-primary mt-xs">{settings.shopName}</p>
                <p className="text-xs fw-700 text-upper">
                  No Objection &amp; Full Clearance Certificate (NOC)
                </p>
                <p className="text-xs text-muted mt-xs">
                  {settings.address}, {settings.city} · Tel: {settings.phones[0]}
                </p>
              </div>
              <div className="stack-sm text-xs">
                <p className="prose-copy">
                  This is to certify that installment account{' '}
                  <strong className="font-mono-num">{nocAccount.accountNo}</strong> in the name of{' '}
                  <strong>{nocAccount.customerName}</strong> ({nocAccount.customerPhone}) for{' '}
                  <strong>{nocAccount.productName}</strong> has been paid in full.
                </p>
                <div className="surface-muted font-mono-num stack-xs">
                  <p>Total Installment Payable: {formatRs(nocAccount.totalPayable)}</p>
                  <p>Total Received: {formatRs(nocAccount.totalPaid)}</p>
                  {nocAccount.earlyRebateGranted ? (
                    <p>Early Settlement Rebate: {formatRs(nocAccount.earlyRebateGranted)}</p>
                  ) : null}
                  <p className="badge-text-ok">Remaining Balance: Rs. 0 (CLEARED)</p>
                </div>
                <p className="text-muted prose-copy">
                  Al-Sadie holds no further financial claim against this item. Issued on{' '}
                  {formatDatePK(new Date())}.
                </p>
              </div>
            </div>
            <div className="no-print modal-footer">
              <button
                type="button"
                onClick={() => setNocAccount(null)}
                className="btn btn-outline"
              >
                Close
              </button>
              <button type="button" onClick={() => window.print()} className="btn btn-primary">
                Print NOC Certificate
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
};
