'use client';

import React, { useMemo, useState } from 'react';
import Link from 'next/link';
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  FileImage,
  RefreshCw,
  ShieldAlert,
  Sparkles,
  X,
  XCircle,
} from 'lucide-react';
import {
  getAppStatusPillClass,
  getRiskFlagPillClass,
  type ApplicationDetailViewData,
} from '../lib/adminWorkflowPure';
import { calculateInstallment, formatDatePK, formatRs } from '../lib/installment';
import type {
  ApplicationAiSummary,
  ApplicationDocumentItem,
  InstallmentAccount,
  InstallmentApplication,
  InstallmentPlanOption,
} from '../types/store';

interface AdminApplicationDetailClientProps {
  initialData: ApplicationDetailViewData;
}

type DetailTab = 'overview' | 'documents' | 'ai';

const DOC_KEYS: Array<{
  key: keyof InstallmentApplication['documents'];
  title: string;
}> = [
  { key: 'cnicFront', title: 'CNIC Front' },
  { key: 'cnicBack', title: 'CNIC Back' },
  { key: 'photo', title: 'Applicant Photo' },
  { key: 'bill', title: 'Utility Bill' },
  { key: 'incomeProof', title: 'Income Proof' },
  { key: 'guarantor1Cnic', title: 'Guarantor 1 CNIC' },
  { key: 'guarantor2Cnic', title: 'Guarantor 2 CNIC' },
];

export function AdminApplicationDetailClient({
  initialData,
}: AdminApplicationDetailClientProps) {
  const [app, setApp] = useState<InstallmentApplication>(initialData.application);
  const [activeTab, setActiveTab] = useState<DetailTab>('overview');
  const [viewerDoc, setViewerDoc] = useState<{ title: string; doc: ApplicationDocumentItem } | null>(
    null
  );

  // Action states
  const [submitting, setSubmitting] = useState(false);
  const [actionError, setActionError] = useState('');
  const [actionSuccess, setActionSuccess] = useState('');
  const [createdAccount, setCreatedAccount] = useState<InstallmentAccount | null>(null);

  // Approve editable final terms
  const [finalMonths, setFinalMonths] = useState<number>(initialData.application.terms.months);
  const [finalAdvance, setFinalAdvance] = useState<string>(
    String(initialData.application.terms.advance)
  );
  const [approveRemarks, setApproveRemarks] = useState('');

  // Reject
  const [rejectReason, setRejectReason] = useState('');

  // Deliver
  const todayIsoDate = new Date().toISOString().slice(0, 10);
  const defaultFirstDue = useMemo(() => {
    const d = new Date();
    d.setDate(d.getDate() + 30);
    return d.toISOString().slice(0, 10);
  }, []);
  const [deliveryDate, setDeliveryDate] = useState(todayIsoDate);
  const [firstDueDate, setFirstDueDate] = useState(defaultFirstDue);
  const [advanceReceived, setAdvanceReceived] = useState(true);
  const [deliverNote, setDeliverNote] = useState('');

  // AI Summary
  const [aiSummary, setAiSummary] = useState<ApplicationAiSummary | undefined>(
    initialData.application.aiSummary
  );
  const [aiLoading, setAiLoading] = useState(false);
  const [aiError, setAiError] = useState('');

  const aiAvailable = initialData.aiSummaryEnabled && initialData.aiEnvEnabled;

  // Live preview only — final terms are always recalculated and enforced on the server.
  const previewResult = useMemo(() => {
    const advNum = Math.round(Number(finalAdvance));
    if (!Number.isFinite(advNum) || advNum < 0) return { ok: false as const, error: 'Enter a valid advance amount.' };
    const selectedPlan: InstallmentPlanOption = initialData.productPlans.find(
      (p) => p.months === finalMonths
    )
      ? {
          ...initialData.productPlans.find((p) => p.months === finalMonths)!,
          isActive: true,
        }
      : {
          months: finalMonths,
          mode: app.terms.mode || 'percent',
          advanceMode: app.terms.advanceMode || 'flexible',
          markupPercent: app.terms.markupPercent,
          isActive: true,
        };
    try {
      const terms = calculateInstallment(
        app.cashPrice,
        advNum,
        selectedPlan,
        initialData.minAdvancePercent,
        initialData.productMinAdvance
      );
      return { ok: true as const, terms };
    } catch (err) {
      return {
        ok: false as const,
        error: err instanceof Error ? err.message : 'Invalid terms combination.',
      };
    }
  }, [
    app.cashPrice,
    app.terms.advanceMode,
    app.terms.markupPercent,
    app.terms.mode,
    finalAdvance,
    finalMonths,
    initialData.minAdvancePercent,
    initialData.productMinAdvance,
    initialData.productPlans,
  ]);

  const monthChoices = useMemo(() => {
    const set = new Set<number>(initialData.productPlans.map((p) => p.months));
    set.add(app.terms.months);
    return Array.from(set).sort((a, b) => a - b);
  }, [app.terms.months, initialData.productPlans]);

  async function submitDecision(payload: {
    action: 'under_review' | 'approve' | 'reject' | 'deliver';
    remarks?: string;
    finalAdvance?: number;
    finalMonths?: number;
  }) {
    setSubmitting(true);
    setActionError('');
    setActionSuccess('');
    try {
      const res = await fetch(`/api/admin/applications/${encodeURIComponent(app.id)}`, {
        method: 'PATCH',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const json = (await res.json().catch(() => null)) as {
        success?: boolean;
        message?: string;
        data?: {
          application: InstallmentApplication;
          account?: InstallmentAccount;
          stockDecremented?: boolean;
        };
      } | null;

      if (!res.ok || !json?.success || !json.data?.application) {
        setActionError(json?.message || `Action failed (HTTP ${res.status}).`);
        return;
      }

      const updated = json.data.application;
      setApp(updated);
      setFinalMonths(updated.terms.months);
      setFinalAdvance(String(updated.terms.advance));

      if (json.data.account) {
        setCreatedAccount(json.data.account);
        setActionSuccess(
          `Marked Delivered. Account ${json.data.account.accountNo} created${
            json.data.stockDecremented ? ' and stock decremented by 1' : ''
          }.`
        );
      } else {
        setActionSuccess(`Application status updated to ${updated.status}.`);
      }
    } catch {
      setActionError('Network error while saving decision.');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleGenerateAiSummary() {
    setAiLoading(true);
    setAiError('');
    try {
      const res = await fetch('/api/admin/ai/application-summary', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ applicationId: app.id }),
      });
      const json = (await res.json().catch(() => null)) as {
        success?: boolean;
        message?: string;
        data?: ApplicationAiSummary;
      } | null;

      if (!res.ok || !json?.success || !json.data) {
        setAiError(json?.message || 'AI summary unavailable right now.');
        return;
      }
      setAiSummary(json.data);
    } catch {
      setAiError('Network error while generating AI summary.');
    } finally {
      setAiLoading(false);
    }
  }

  const docs = DOC_KEYS.map((item) => ({
    ...item,
    doc: app.documents[item.key],
  })).filter(
    (
      entry
    ): entry is {
      key: keyof InstallmentApplication['documents'];
      title: string;
      doc: ApplicationDocumentItem;
    } => {
      if (!entry.doc) return false;
      if (entry.key === 'bill') {
        return Boolean(
          entry.doc.publicId ||
            entry.doc.signedUrl ||
            (entry.doc.fileName && entry.doc.fileName !== 'not_attached')
        );
      }
      return true;
    }
  );

  const canModifyDecision = app.status !== 'Delivered' && app.status !== 'Cancelled';

  return (
    <div className="stack-md">
      <div className="row-between">
        <div className="stack-xs">
          <Link href="/admin/applications" className="btn btn-outline btn-sm phase-c-back-link">
            <ArrowLeft size={14} />
            <span>Back to Applications</span>
          </Link>
          <div className="row-wrap">
            <h1 className="page-title font-mono-num">{app.applicationNo}</h1>
            <span className={getAppStatusPillClass(app.status)}>{app.status}</span>
          </div>
          <p className="text-sm text-muted">
            {app.productName} · Submitted {formatDatePK(app.createdAt)}
          </p>
        </div>
      </div>

      {/* Deterministic Risk Flag Chips */}
      {app.riskFlags.length > 0 && (
        <section className="card stack-xs" aria-label="Risk flags">
          <div className="row-wrap">
            <ShieldAlert size={16} className="text-warning" />
            <h2 className="card-title text-sm">Risk Flags</h2>
          </div>
          <div className="row-wrap">
            {app.riskFlags.map((flag, idx) => (
              <span key={`${flag.code}-${idx}`} className={getRiskFlagPillClass(flag.severity)}>
                {flag.message}
              </span>
            ))}
          </div>
        </section>
      )}

      {actionError && (
        <div className="alert alert-danger" role="alert">
          <AlertTriangle size={16} />
          <span className="text-sm">{actionError}</span>
        </div>
      )}

      {actionSuccess && (
        <div className="alert alert-success" role="status">
          <CheckCircle2 size={16} />
          <div className="stack-xs">
            <span className="text-sm">{actionSuccess}</span>
            {createdAccount && (
              <Link
                href={`/admin/accounts/${encodeURIComponent(createdAccount.id)}`}
                className="btn btn-outline btn-sm"
              >
                Open Account {createdAccount.accountNo}
              </Link>
            )}
          </div>
        </div>
      )}

      {/* Detail Tabs */}
      <div className="phase-c-tab-bar" role="tablist" aria-label="Application detail sections">
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'overview'}
          className={`phase-c-tab${activeTab === 'overview' ? ' phase-c-tab--active' : ''}`}
          onClick={() => setActiveTab('overview')}
        >
          Applicant &amp; Terms
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'documents'}
          className={`phase-c-tab${activeTab === 'documents' ? ' phase-c-tab--active' : ''}`}
          onClick={() => setActiveTab('documents')}
        >
          Documents ({docs.length})
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'ai'}
          className={`phase-c-tab${activeTab === 'ai' ? ' phase-c-tab--active' : ''}`}
          onClick={() => setActiveTab('ai')}
        >
          <Sparkles size={14} />
          <span>AI Summary</span>
        </button>
      </div>

      {activeTab === 'overview' && (
        <div className="split-2col">
          {/* Left column: Applicant, Employment, Guarantors */}
          <div className="stack-md">
            <section className="card stack-sm">
              <h2 className="card-title">Applicant Details (Owner View)</h2>
              <dl className="phase-c-dl">
                <div className="spec-row"><dt>Full Name</dt><dd>{app.applicant.fullName}</dd></div>
                <div className="spec-row"><dt>Father Name</dt><dd>{app.applicant.fatherName}</dd></div>
                <div className="spec-row"><dt>CNIC</dt><dd className="font-mono-num">{app.applicant.cnic}</dd></div>
                <div className="spec-row"><dt>Mobile</dt><dd className="font-mono-num">{app.applicant.mobile}</dd></div>
                <div className="spec-row"><dt>WhatsApp</dt><dd className="font-mono-num">{app.applicant.whatsapp}</dd></div>
                <div className="spec-row"><dt>City</dt><dd>{app.applicant.city}</dd></div>
                <div className="spec-row"><dt>House Status</dt><dd>{app.applicant.houseStatus} ({app.applicant.yearsAtAddress} yrs)</dd></div>
                <div className="spec-row"><dt>Current Address</dt><dd>{app.applicant.currentAddress}</dd></div>
                <div className="spec-row"><dt>Permanent Address</dt><dd>{app.applicant.permanentAddress}</dd></div>
              </dl>
            </section>

            <section className="card stack-sm">
              <h2 className="card-title">Employment &amp; Income</h2>
              <dl className="phase-c-dl">
                <div className="spec-row"><dt>Occupation</dt><dd>{app.applicant.occupation}</dd></div>
                <div className="spec-row"><dt>Employer / Shop</dt><dd>{app.applicant.employerOrShop}</dd></div>
                <div className="spec-row"><dt>Office Phone</dt><dd className="font-mono-num">{app.applicant.officePhone}</dd></div>
                <div className="spec-row"><dt>Monthly Income</dt><dd className="font-mono-num">{formatRs(app.applicant.monthlyIncome)}</dd></div>
                {typeof app.applicant.otherIncome === 'number' && app.applicant.otherIncome > 0 && (
                  <div className="spec-row"><dt>Other Income</dt><dd className="font-mono-num">{formatRs(app.applicant.otherIncome)}</dd></div>
                )}
              </dl>
            </section>

            <section className="card stack-sm">
              <h2 className="card-title">Guarantors (2 Required)</h2>
              <div className="stack-sm">
                {app.guarantors.map((g, i) => (
                  <div key={i} className="phase-c-subcard stack-xs">
                    <h3 className="text-sm font-semibold">Guarantor {i + 1}: {g.name}</h3>
                    <dl className="phase-c-dl">
                      <div className="spec-row"><dt>Father Name</dt><dd>{g.fatherName}</dd></div>
                      <div className="spec-row"><dt>CNIC</dt><dd className="font-mono-num">{g.cnic}</dd></div>
                      <div className="spec-row"><dt>Mobile</dt><dd className="font-mono-num">{g.mobile}</dd></div>
                      <div className="spec-row"><dt>Relation</dt><dd>{g.relation}</dd></div>
                      <div className="spec-row"><dt>Occupation</dt><dd>{g.occupation}</dd></div>
                      {typeof g.income === 'number' && g.income > 0 && (
                        <div className="spec-row"><dt>Income</dt><dd className="font-mono-num">{formatRs(g.income)}</dd></div>
                      )}
                      <div className="spec-row"><dt>Address</dt><dd>{g.address}</dd></div>
                    </dl>
                  </div>
                ))}
              </div>
            </section>
          </div>

          {/* Right column: Calculated Terms + Owner Actions */}
          <div className="stack-md">
            <section className="card stack-sm">
              <h2 className="card-title">Calculated Installment Terms</h2>
              <dl className="phase-c-dl">
                <div className="spec-row"><dt>Cash Price</dt><dd className="font-mono-num">{formatRs(app.terms.cashPrice)}</dd></div>
                <div className="spec-row"><dt>Advance</dt><dd className="font-mono-num">{formatRs(app.terms.advance)} ({app.terms.advancePercent}%)</dd></div>
                <div className="spec-row"><dt>Financed</dt><dd className="font-mono-num">{formatRs(app.terms.financed)}</dd></div>
                <div className="spec-row"><dt>Markup</dt><dd className="font-mono-num">{formatRs(app.terms.markup)} ({app.terms.markupPercent}%)</dd></div>
                <div className="spec-row"><dt>Duration</dt><dd className="font-mono-num">{app.terms.months} months</dd></div>
                <div className="spec-row"><dt>Monthly Kist</dt><dd className="font-mono-num font-bold">{formatRs(app.terms.kist)}</dd></div>
                <div className="spec-row"><dt>Last Kist</dt><dd className="font-mono-num">{formatRs(app.terms.lastKist)}</dd></div>
                <div className="spec-row"><dt>Total Payable</dt><dd className="font-mono-num">{formatRs(app.terms.totalPayable)}</dd></div>
                <div className="spec-row"><dt>Grand Total</dt><dd className="font-mono-num font-bold">{formatRs(app.terms.grandTotal)}</dd></div>
              </dl>
              {app.adminRemarks && (
                <div className="phase-c-subcard">
                  <p className="text-xs text-muted">Latest Owner Remarks</p>
                  <p className="text-sm">{app.adminRemarks}</p>
                </div>
              )}
            </section>

            {/* Mark Under Review */}
            {canModifyDecision && (
              <section className="card stack-sm">
                <h2 className="card-title">1. Mark Under Review</h2>
                <p className="text-xs text-muted">
                  Let the customer know you are verifying documents and guarantor calls.
                </p>
                <button
                  type="button"
                  className="btn btn-outline btn-sm"
                  disabled={submitting || app.status === 'Under Review'}
                  onClick={() => void submitDecision({ action: 'under_review' })}
                >
                  {app.status === 'Under Review' ? 'Already Under Review' : 'Mark Under Review'}
                </button>
              </section>
            )}

            {/* Approve with editable final terms (recalculated on server) */}
            {canModifyDecision && (
              <section className="card stack-sm">
                <h2 className="card-title">2. Approve (Editable Final Terms)</h2>
                <p className="text-xs text-muted">
                  Preview updates live below. When you click Approve, the server always recalculates final terms from product rules and settings.
                </p>
                <div className="form-grid">
                  <div className="field">
                    <label htmlFor="final-months" className="field-label">Final Months</label>
                    <select
                      id="final-months"
                      className="select"
                      value={finalMonths}
                      onChange={(e) => setFinalMonths(Number(e.target.value))}
                    >
                      {monthChoices.map((m) => (
                        <option key={m} value={m}>{m} months</option>
                      ))}
                    </select>
                  </div>
                  <div className="field">
                    <label htmlFor="final-advance" className="field-label">Final Advance (Rs.)</label>
                    <input
                      id="final-advance"
                      type="number"
                      min={0}
                      className="input font-mono-num"
                      value={finalAdvance}
                      onChange={(e) => setFinalAdvance(e.target.value)}
                    />
                  </div>
                </div>

                {previewResult.ok ? (
                  <div className="phase-c-subcard text-xs stack-xs">
                    <div className="row-between">
                      <span>Preview Monthly Kist</span>
                      <strong className="font-mono-num">{formatRs(previewResult.terms.kist)}</strong>
                    </div>
                    <div className="row-between">
                      <span>Preview Total Payable</span>
                      <strong className="font-mono-num">{formatRs(previewResult.terms.totalPayable)}</strong>
                    </div>
                    <div className="row-between">
                      <span>Preview Markup</span>
                      <strong className="font-mono-num">{formatRs(previewResult.terms.markup)} ({previewResult.terms.markupPercent}%)</strong>
                    </div>
                  </div>
                ) : (
                  <p className="text-xs text-danger">{previewResult.error}</p>
                )}

                <div className="field">
                  <label htmlFor="approve-remarks" className="field-label">Remarks (optional)</label>
                  <input
                    id="approve-remarks"
                    type="text"
                    className="input"
                    placeholder="Approved for advance payment & handover."
                    value={approveRemarks}
                    onChange={(e) => setApproveRemarks(e.target.value)}
                  />
                </div>

                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  disabled={submitting || !previewResult.ok}
                  onClick={() =>
                    void submitDecision({
                      action: 'approve',
                      finalMonths,
                      finalAdvance: Math.round(Number(finalAdvance)),
                      ...(approveRemarks.trim() ? { remarks: approveRemarks.trim() } : {}),
                    })
                  }
                >
                  <CheckCircle2 size={14} />
                  <span>{submitting ? 'Saving...' : 'Approve with Final Terms'}</span>
                </button>
              </section>
            )}

            {/* Mark Delivered */}
            {app.status !== 'Delivered' && app.status !== 'Rejected' && app.status !== 'Cancelled' && (
              <section className="card stack-sm">
                <h2 className="card-title">3. Mark Delivered &amp; Open Account</h2>
                <p className="text-xs text-muted">
                  Creates the installment account, generates the monthly kist schedule (+30 days default), records the single advance receipt, and decrements product stock once.
                </p>
                <div className="form-grid">
                  <div className="field">
                    <label htmlFor="deliver-date" className="field-label">Delivery Date</label>
                    <input
                      id="deliver-date"
                      type="date"
                      className="input"
                      value={deliveryDate}
                      onChange={(e) => setDeliveryDate(e.target.value)}
                    />
                  </div>
                  <div className="field">
                    <label htmlFor="first-due-date" className="field-label">First Due Date (Default +30d)</label>
                    <input
                      id="first-due-date"
                      type="date"
                      className="input"
                      value={firstDueDate}
                      onChange={(e) => setFirstDueDate(e.target.value)}
                    />
                  </div>
                </div>
                <label className="row-wrap text-sm">
                  <input
                    type="checkbox"
                    checked={advanceReceived}
                    onChange={(e) => setAdvanceReceived(e.target.checked)}
                  />
                  <span>Advance received ({formatRs(app.terms.advance)})</span>
                </label>
                <div className="field">
                  <label htmlFor="deliver-note" className="field-label">Handover Note (optional)</label>
                  <input
                    id="deliver-note"
                    type="text"
                    className="input"
                    placeholder="Serial number / handover confirmation"
                    value={deliverNote}
                    onChange={(e) => setDeliverNote(e.target.value)}
                  />
                </div>
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  disabled={submitting || !advanceReceived}
                  onClick={() => {
                    const summaryNote = [
                      `Delivered on ${deliveryDate}`,
                      `First due target ${firstDueDate}`,
                      advanceReceived ? `Advance ${formatRs(app.terms.advance)} received` : '',
                      deliverNote.trim(),
                    ]
                      .filter(Boolean)
                      .join('. ');
                    void submitDecision({
                      action: 'deliver',
                      remarks: summaryNote.slice(0, 500),
                    });
                  }}
                >
                  {submitting ? 'Processing...' : 'Mark Delivered'}
                </button>
              </section>
            )}

            {/* Reject */}
            {canModifyDecision && (
              <section className="card stack-sm">
                <h2 className="card-title text-danger">Reject Application</h2>
                <div className="field">
                  <label htmlFor="reject-reason" className="field-label">Rejection Reason (required)</label>
                  <textarea
                    id="reject-reason"
                    className="input"
                    rows={3}
                    placeholder="State the clear reason shown to the customer"
                    value={rejectReason}
                    onChange={(e) => setRejectReason(e.target.value)}
                  />
                </div>
                <button
                  type="button"
                  className="btn btn-outline-danger btn-sm"
                  disabled={submitting || !rejectReason.trim()}
                  onClick={() =>
                    void submitDecision({
                      action: 'reject',
                      remarks: rejectReason.trim(),
                    })
                  }
                >
                  <XCircle size={14} />
                  <span>Reject Application</span>
                </button>
              </section>
            )}
          </div>
        </div>
      )}

      {activeTab === 'documents' && (
        <section className="card stack-sm">
          <div>
            <h2 className="card-title">Submitted Documents</h2>
            <p className="text-xs text-muted">
              Private files are served exclusively through short-lived signed owner URLs. Click any thumbnail to open full-screen.
            </p>
          </div>
          {docs.length === 0 ? (
            <p className="text-sm text-muted">No documents attached.</p>
          ) : (
            <div className="phase-c-doc-grid">
              {docs.map(({ key, title, doc }) => (
                <button
                  key={key}
                  type="button"
                  className="phase-c-doc-card"
                  onClick={() => setViewerDoc({ title, doc })}
                >
                  {doc.signedUrl ? (
                    <img
                      src={doc.signedUrl}
                      alt={title}
                      className="phase-c-doc-thumb"
                    />
                  ) : (
                    <div className="phase-c-doc-placeholder">
                      <FileImage size={24} />
                      <span className="text-xs">No preview URL</span>
                    </div>
                  )}
                  <div className="phase-c-doc-meta">
                    <span className="text-sm font-semibold">{title}</span>
                    <span className="text-xs text-muted">{doc.fileName}</span>
                    {doc.aiCheck && (
                      <span
                        className={`status-pill ${
                          doc.aiCheck.overallOk ? 'status-pill--info' : 'status-pill--warning'
                        }`}
                      >
                        {doc.aiCheck.overallOk ? 'Check OK' : 'Review clarity'}
                      </span>
                    )}
                  </div>
                </button>
              ))}
            </div>
          )}
        </section>
      )}

      {activeTab === 'ai' && (
        <section className="card stack-sm">
          <div className="row-between">
            <div className="stack-xs">
              <div className="row-wrap">
                <Sparkles size={18} className="text-primary" />
                <h2 className="card-title">AI Application Summary</h2>
                <span className="status-pill status-pill--info">AI-generated</span>
              </div>
              <p className="text-xs font-semibold text-warning">
                Advisory only. The decision is yours.
              </p>
            </div>
            <button
              type="button"
              className="btn btn-outline btn-sm"
              disabled={aiLoading || !aiAvailable}
              onClick={() => void handleGenerateAiSummary()}
            >
              <RefreshCw size={14} />
              <span>{aiLoading ? 'Generating...' : aiSummary ? 'Regenerate Summary' : 'Generate Summary'}</span>
            </button>
          </div>

          {!aiAvailable && (
            <div className="alert alert-warning" role="status">
              <span className="text-xs">
                AI Application Summary is currently turned off in Settings. You can still review all deterministic risk flags and documents directly.
              </span>
            </div>
          )}

          {aiError && (
            <div className="alert alert-danger" role="alert">
              <span className="text-xs">{aiError}</span>
            </div>
          )}

          {aiSummary ? (
            <div className="stack-sm">
              <p className="text-sm leading-relaxed">{aiSummary.summary}</p>

              <div className="split-2col">
                <div className="phase-c-subcard stack-xs">
                  <h3 className="text-sm font-semibold">Strengths</h3>
                  {aiSummary.strengths.length === 0 ? (
                    <p className="text-xs text-muted">None noted.</p>
                  ) : (
                    <ul className="phase-c-list text-xs">
                      {aiSummary.strengths.map((s, i) => <li key={i}>{s}</li>)}
                    </ul>
                  )}
                </div>

                <div className="phase-c-subcard stack-xs">
                  <h3 className="text-sm font-semibold">Concerns</h3>
                  {aiSummary.concerns.length === 0 ? (
                    <p className="text-xs text-muted">None noted.</p>
                  ) : (
                    <ul className="phase-c-list text-xs">
                      {aiSummary.concerns.map((c, i) => <li key={i}>{c}</li>)}
                    </ul>
                  )}
                </div>
              </div>

              {aiSummary.missingInfo.length > 0 && (
                <div className="phase-c-subcard stack-xs">
                  <h3 className="text-sm font-semibold">Missing Info to Verify</h3>
                  <ul className="phase-c-list text-xs">
                    {aiSummary.missingInfo.map((m, i) => <li key={i}>{m}</li>)}
                  </ul>
                </div>
              )}

              {aiSummary.callQuestionsRomanUrdu.length > 0 && (
                <div className="phase-c-subcard stack-xs">
                  <h3 className="text-sm font-semibold">Verification Call Questions (Roman Urdu)</h3>
                  <ol className="phase-c-list text-xs">
                    {aiSummary.callQuestionsRomanUrdu.map((q, i) => <li key={i}>{q}</li>)}
                  </ol>
                </div>
              )}

              <p className="text-xs text-muted">
                Generated {formatDatePK(aiSummary.generatedAt)} · Advisory only. The decision is yours.
              </p>
            </div>
          ) : (
            <p className="text-sm text-muted">
              No AI summary generated yet. Only masked fields are sent to the AI assistant.
            </p>
          )}
        </section>
      )}

      {/* Full-Screen Signed Document Viewer Modal */}
      {viewerDoc && (
        <div
          className="modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label={viewerDoc.title}
          onClick={() => setViewerDoc(null)}
        >
          <div className="modal-dialog modal-dialog--xl" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <div>
                <h2 className="card-title">{viewerDoc.title}</h2>
                <p className="text-xs text-muted">{viewerDoc.doc.fileName} (Signed private URL)</p>
              </div>
              <button
                type="button"
                className="btn btn-outline btn-sm"
                onClick={() => setViewerDoc(null)}
                aria-label="Close document viewer"
              >
                <X size={16} />
                <span>Close</span>
              </button>
            </div>
            <div className="modal-body phase-c-lightbox-body">
              {viewerDoc.doc.signedUrl ? (
                viewerDoc.doc.resourceType === 'raw' ? (
                  <iframe
                    src={viewerDoc.doc.signedUrl}
                    title={viewerDoc.title}
                    className="extract-pdf-embed"
                  />
                ) : (
                  <img
                    src={viewerDoc.doc.signedUrl}
                    alt={viewerDoc.title}
                    className="phase-c-lightbox-img"
                  />
                )
              ) : (
                <p className="text-sm text-muted">Signed preview URL is unavailable for this file.</p>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
