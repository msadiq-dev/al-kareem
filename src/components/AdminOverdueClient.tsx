'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import {
  AlertTriangle,
  CheckCircle2,
  Copy,
  ExternalLink,
  Filter,
  MessageSquare,
  Phone,
  Play,
  Search,
  Sparkles,
  X,
} from 'lucide-react';
import {
  buildFallbackReminderMessage,
  buildTelUrl,
  buildWhatsAppReminderUrl,
  type AccountDetailViewData,
  type OverdueBucket,
  type OverdueGroupRow,
  type OverduePageData,
} from '../lib/adminWorkflowPure';
import { formatDatePK, formatRs } from '../lib/installment';

interface AdminOverdueClientProps {
  initialData: OverduePageData;
}

const BUCKET_TABS: Array<{ key: OverdueBucket; label: string }> = [
  { key: 'all', label: 'All' },
  { key: 'due_soon', label: 'Due Soon (7d)' },
  { key: '1-7', label: '1-7 Days Late' },
  { key: '8-30', label: '8-30 Days Late' },
  { key: '30+', label: '30+ Days Late' },
];

export function AdminOverdueClient({ initialData }: AdminOverdueClientProps) {
  const [data, setData] = useState<OverduePageData>(initialData);
  const [bucket, setBucket] = useState<OverdueBucket>('all');
  const [search, setSearch] = useState('');
  const [limit, setLimit] = useState(initialData.limit || 20);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [statusMsg, setStatusMsg] = useState('');

  // Daily job
  const [runningJob, setRunningJob] = useState(false);

  // Reminder modal
  const [reminderRow, setReminderRow] = useState<OverdueGroupRow | null>(null);
  const [reminderPhone, setReminderPhone] = useState('');
  const [reminderTone, setReminderTone] = useState<'friendly' | 'firm' | 'final'>('friendly');
  const [reminderLang, setReminderLang] = useState<'roman_urdu' | 'urdu' | 'english'>('roman_urdu');
  const [reminderText, setReminderText] = useState('');
  const [reminderBusy, setReminderBusy] = useState(false);
  const [reminderNotice, setReminderNotice] = useState('');
  const [copied, setCopied] = useState(false);
  const [paymentAccountsText, setPaymentAccountsText] = useState('');

  // On-demand Call tel: modal/state
  const [callContact, setCallContact] = useState<{ name: string; phone: string; accountNo: string } | null>(null);

  // Log call note modal
  const [noteRow, setNoteRow] = useState<OverdueGroupRow | null>(null);
  const [callNoteText, setCallNoteText] = useState('');
  const [existingNoteText, setExistingNoteText] = useState('');
  const [savingNote, setSavingNote] = useState(false);

  // Bulk WhatsApp links panel (manual click only, never auto-sent)
  const [bulkLinksOpen, setBulkLinksOpen] = useState(false);
  const [bulkBusy, setBulkBusy] = useState(false);
  const [bulkLinks, setBulkLinks] = useState<
    Array<{ accountId: string; accountNo: string; customerName: string; waUrl: string; message: string }>
  >([]);

  const aiAvailable = data.aiReminderEnabled && data.aiEnvEnabled;

  async function loadPage(opts: {
    nextBucket?: OverdueBucket;
    nextQ?: string;
    nextPage?: number;
    nextLimit?: number;
  }) {
    const targetBucket = opts.nextBucket ?? bucket;
    const targetQ = opts.nextQ ?? search;
    const targetPage = opts.nextPage ?? 1;
    const targetLimit = opts.nextLimit ?? limit;

    setLoading(true);
    setError('');
    try {
      const qs = new URLSearchParams();
      if (targetBucket !== 'all') qs.set('bucket', targetBucket);
      if (targetQ.trim()) qs.set('q', targetQ.trim());
      qs.set('page', String(targetPage));
      qs.set('limit', String(targetLimit));

      const res = await fetch(`/api/admin/overdue?${qs.toString()}`, {
        credentials: 'same-origin',
        cache: 'no-store',
      });
      const json = (await res.json().catch(() => null)) as {
        success?: boolean;
        message?: string;
        data?: OverduePageData;
      } | null;

      if (!res.ok || !json?.success || !json.data) {
        setError(json?.message || 'Could not load overdue accounts.');
        return;
      }
      setData(json.data);
      setBulkLinks([]);
    } catch {
      setError('Network error while loading overdue queue.');
    } finally {
      setLoading(false);
    }
  }

  async function fetchOwnerAccountDetail(accountId: string): Promise<AccountDetailViewData | null> {
    try {
      const res = await fetch(`/api/admin/accounts/${encodeURIComponent(accountId)}`, {
        credentials: 'same-origin',
        cache: 'no-store',
      });
      const json = (await res.json().catch(() => null)) as {
        success?: boolean;
        data?: AccountDetailViewData;
      } | null;
      return res.ok && json?.success && json.data ? json.data : null;
    } catch {
      return null;
    }
  }

  async function handleRunDailyJob() {
    setRunningJob(true);
    setError('');
    setStatusMsg('');
    try {
      const res = await fetch('/api/admin/cron/daily', {
        method: 'POST',
        credentials: 'same-origin',
      });
      const json = (await res.json().catch(() => null)) as {
        success?: boolean;
        message?: string;
        data?: { updatedAccounts?: number; overdueCount?: number };
      } | null;
      if (!res.ok || !json?.success) {
        setError(json?.message || 'Daily overdue job failed.');
        return;
      }
      setStatusMsg(
        `Daily overdue job completed (${json.data?.updatedAccounts ?? 0} account(s) updated).`
      );
      await loadPage({ nextPage: 1 });
    } catch {
      setError('Network error while running daily overdue job.');
    } finally {
      setRunningJob(false);
    }
  }

  async function openReminderModal(row: OverdueGroupRow) {
    setReminderRow(row);
    setReminderTone(row.daysLate >= 31 ? 'final' : row.daysLate >= 8 ? 'firm' : 'friendly');
    setReminderLang('roman_urdu');
    setReminderNotice('');
    setCopied(false);
    setReminderBusy(true);
    setReminderText('');
    setReminderPhone('');

    const detail = await fetchOwnerAccountDetail(row.accountId);
    const phone = detail?.account.customerPhone || '';
    const payText = (detail?.paymentAccounts || [])
      .map((p) => `${p.method}: ${p.accountNumber}`)
      .join(' | ');
    setReminderPhone(phone);
    setPaymentAccountsText(payText);

    // Pre-fill safe editable fallback immediately so owner can always send manually.
    setReminderText(
      buildFallbackReminderMessage({
        customerName: row.customerName,
        productName: row.productName,
        amount: row.amount,
        dueDate: row.nextDueDate,
        daysLate: row.daysLate,
        paymentAccountsText: payText,
        tone: row.daysLate >= 31 ? 'final' : row.daysLate >= 8 ? 'firm' : 'friendly',
        language: 'roman_urdu',
      })
    );
    setReminderBusy(false);
  }

  async function generateAiReminder() {
    if (!reminderRow) return;
    setReminderBusy(true);
    setReminderNotice('');
    try {
      const res = await fetch('/api/admin/ai/reminder', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          accountId: reminderRow.accountId,
          tone: reminderTone,
          language: reminderLang,
        }),
      });
      const json = (await res.json().catch(() => null)) as {
        success?: boolean;
        message?: string;
        data?: { template: string; message: string };
      } | null;

      if (!res.ok || !json?.success || !json.data?.message) {
        setReminderText(
          buildFallbackReminderMessage({
            customerName: reminderRow.customerName,
            productName: reminderRow.productName,
            amount: reminderRow.amount,
            dueDate: reminderRow.nextDueDate,
            daysLate: reminderRow.daysLate,
            paymentAccountsText,
            tone: reminderTone,
            language: reminderLang,
          })
        );
        setReminderNotice(
          json?.message || 'AI reminder unavailable — filled polite editable template instead.'
        );
        return;
      }

      setReminderText(json.data.message);
      setReminderNotice('Draft generated by AI template (real values filled on server). Review before opening WhatsApp.');
    } catch {
      setReminderNotice('Network error — keeping editable template.');
    } finally {
      setReminderBusy(false);
    }
  }

  async function handleCopyText(text: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setReminderNotice('Copy failed — please select the text and copy manually.');
    }
  }

  async function openCallModal(row: OverdueGroupRow) {
    const detail = await fetchOwnerAccountDetail(row.accountId);
    if (!detail?.account.customerPhone) {
      setError('Could not load phone number for this account.');
      return;
    }
    setCallContact({
      name: row.customerName,
      accountNo: row.accountNo,
      phone: detail.account.customerPhone,
    });
  }

  async function openCallNoteModal(row: OverdueGroupRow) {
    setNoteRow(row);
    setCallNoteText('');
    setExistingNoteText(row.notes || '');
    const detail = await fetchOwnerAccountDetail(row.accountId);
    if (detail) {
      setExistingNoteText(detail.account.notes || '');
    }
  }

  async function handleSaveCallNote(e: React.FormEvent) {
    e.preventDefault();
    if (!noteRow || !callNoteText.trim()) return;
    setSavingNote(true);
    setError('');
    try {
      const stamp = new Date().toISOString().slice(0, 10);
      const nextNote = [existingNoteText.trim(), `[${stamp}] Call: ${callNoteText.trim()}`]
        .filter(Boolean)
        .join('\n')
        .slice(0, 1000);

      const res = await fetch(`/api/admin/accounts/${encodeURIComponent(noteRow.accountId)}`, {
        method: 'PATCH',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'update_notes', note: nextNote }),
      });
      const json = (await res.json().catch(() => null)) as {
        success?: boolean;
        message?: string;
      } | null;
      if (!res.ok || !json?.success) {
        setError(json?.message || 'Could not save call note.');
        return;
      }
      setStatusMsg(`Call note saved to ${noteRow.accountNo}.`);
      setNoteRow(null);
    } catch {
      setError('Network error while saving call note.');
    } finally {
      setSavingNote(false);
    }
  }

  async function handleBuildBulkLinks() {
    setBulkLinksOpen(true);
    setBulkBusy(true);
    const results: Array<{
      accountId: string;
      accountNo: string;
      customerName: string;
      waUrl: string;
      message: string;
    }> = [];
    for (const row of data.items) {
      const detail = await fetchOwnerAccountDetail(row.accountId);
      const phone = detail?.account.customerPhone || '';
      const payText = (detail?.paymentAccounts || [])
        .map((p) => `${p.method}: ${p.accountNumber}`)
        .join(' | ');
      const message = buildFallbackReminderMessage({
        customerName: row.customerName,
        productName: row.productName,
        amount: row.amount,
        dueDate: row.nextDueDate,
        daysLate: row.daysLate,
        paymentAccountsText: payText,
        tone: row.daysLate >= 31 ? 'final' : row.daysLate >= 8 ? 'firm' : 'friendly',
        language: 'roman_urdu',
      });
      const waUrl = buildWhatsAppReminderUrl(phone, message);
      if (waUrl) {
        results.push({
          accountId: row.accountId,
          accountNo: row.accountNo,
          customerName: row.customerName,
          waUrl,
          message,
        });
      }
    }
    setBulkLinks(results);
    setBulkBusy(false);
  }

  return (
    <div className="stack-md">
      <div className="row-between">
        <div>
          <h1 className="page-title">Overdue &amp; Due Soon</h1>
          <p className="text-sm text-muted">
            Grouped by account. Reminders are never sent automatically — review the message and open WhatsApp or copy manually.
          </p>
        </div>
        <div className="row-wrap">
          <button
            type="button"
            className="btn btn-outline btn-sm"
            disabled={bulkBusy || data.items.length === 0}
            onClick={() => void handleBuildBulkLinks()}
          >
            <ExternalLink size={14} />
            <span>{bulkBusy ? 'Preparing...' : 'Bulk WhatsApp Links'}</span>
          </button>
          <button
            type="button"
            className="btn btn-primary btn-sm"
            disabled={runningJob}
            onClick={() => void handleRunDailyJob()}
          >
            <Play size={14} />
            <span>{runningJob ? 'Running...' : 'Run daily job now'}</span>
          </button>
        </div>
      </div>

      {/* Bucket Tabs */}
      <div className="phase-c-tab-bar" role="tablist" aria-label="Overdue bucket filter">
        {BUCKET_TABS.map((tab) => {
          const active = bucket === tab.key;
          return (
            <button
              key={tab.key}
              type="button"
              role="tab"
              aria-selected={active}
              className={`phase-c-tab${active ? ' phase-c-tab--active' : ''}`}
              onClick={() => {
                setBucket(tab.key);
                void loadPage({ nextBucket: tab.key, nextPage: 1 });
              }}
            >
              <span>{tab.label}</span>
              <span className="phase-c-tab-count font-mono-num">
                {data.bucketCounts[tab.key]}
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
            <label htmlFor="overdue-search" className="field-label">Search</label>
            <input
              id="overdue-search"
              type="search"
              className="input"
              placeholder="Account #, customer name, phone, or item"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
          <div className="field">
            <label htmlFor="overdue-limit" className="field-label">Rows</label>
            <select
              id="overdue-limit"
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
                setBucket('all');
                void loadPage({ nextBucket: 'all', nextQ: '', nextPage: 1 });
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
          <AlertTriangle size={16} />
          <span className="text-sm">{error}</span>
        </div>
      )}

      {statusMsg && (
        <div className="alert alert-success" role="status">
          <CheckCircle2 size={16} />
          <span className="text-sm">{statusMsg}</span>
        </div>
      )}

      {/* Bulk WhatsApp Links Panel */}
      {bulkLinksOpen && (
        <section className="card stack-sm">
          <div className="row-between">
            <div>
              <h2 className="card-title">Bulk WhatsApp Links (Current Page)</h2>
              <p className="text-xs text-muted">
                Manual send only — click each link individually to open WhatsApp with the pre-filled message.
              </p>
            </div>
            <button
              type="button"
              className="btn btn-outline btn-sm"
              onClick={() => setBulkLinksOpen(false)}
            >
              Close
            </button>
          </div>
          {bulkBusy ? (
            <p className="text-sm text-muted">Preparing WhatsApp links...</p>
          ) : bulkLinks.length === 0 ? (
            <p className="text-sm text-muted">No WhatsApp links available for these rows.</p>
          ) : (
            <div className="table-scroll">
              <table className="data-table data-table--sm">
                <thead>
                  <tr>
                    <th>Account #</th>
                    <th>Customer</th>
                    <th>Open Manually</th>
                  </tr>
                </thead>
                <tbody>
                  {bulkLinks.map((item) => (
                    <tr key={item.accountId}>
                      <td className="font-mono-num">{item.accountNo}</td>
                      <td>{item.customerName}</td>
                      <td>
                        <a
                          href={item.waUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="btn btn-outline btn-sm"
                        >
                          <ExternalLink size={14} />
                          <span>Open WhatsApp</span>
                        </a>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      )}

      {/* Grouped Overdue Table */}
      <section className="card stack-sm">
        {data.items.length === 0 ? (
          <p className="text-sm text-muted">No overdue or due-soon accounts match the current filter.</p>
        ) : (
          <div className="table-scroll">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Account #</th>
                  <th>Customer</th>
                  <th>Phone (Masked)</th>
                  <th>Item</th>
                  <th>Bucket / Days Late</th>
                  <th>Earliest Due</th>
                  <th className="text-end">Amount</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {data.items.map((row) => (
                  <tr key={row.accountId}>
                    <td className="font-mono-num">
                      <Link href={`/admin/accounts/${encodeURIComponent(row.accountId)}`}>
                        {row.accountNo}
                      </Link>
                    </td>
                    <td>{row.customerName}</td>
                    <td className="font-mono-num">{row.maskedPhone}</td>
                    <td>{row.productName}</td>
                    <td>
                      {row.bucket === 'due_soon' ? (
                        <span className="status-pill status-pill--warning">
                          Due Soon ({row.dueSoonKistsCount})
                        </span>
                      ) : (
                        <span
                          className={`status-pill ${
                            row.bucket === '30+' ? 'status-pill--danger' : 'status-pill--warning'
                          }`}
                        >
                          {row.bucket}d ({row.daysLate} late)
                        </span>
                      )}
                    </td>
                    <td className="text-xs text-muted">{formatDatePK(row.nextDueDate)}</td>
                    <td className="text-end font-mono-num font-semibold">
                      <span className={row.overdueAmount > 0 ? 'text-danger' : ''}>
                        {formatRs(row.amount)}
                      </span>
                    </td>
                    <td>
                      <div className="row-wrap">
                        <button
                          type="button"
                          className="btn btn-primary btn-sm"
                          onClick={() => void openReminderModal(row)}
                        >
                          <MessageSquare size={14} />
                          <span>Write reminder</span>
                        </button>
                        <button
                          type="button"
                          className="btn btn-outline btn-sm"
                          onClick={() => void openCallModal(row)}
                        >
                          <Phone size={14} />
                          <span>Call</span>
                        </button>
                        <button
                          type="button"
                          className="btn btn-outline btn-sm"
                          onClick={() => void openCallNoteModal(row)}
                        >
                          Log call note
                        </button>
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

      {/* Reminder Writer Modal (Never auto-sent) */}
      {reminderRow && (
        <div
          className="modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="Write reminder"
          onClick={() => setReminderRow(null)}
        >
          <div className="modal-dialog modal-dialog--wide" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <div>
                <h2 className="card-title">Write Reminder — {reminderRow.customerName}</h2>
                <p className="text-xs text-muted">
                  {reminderRow.accountNo} · {reminderRow.productName} · {formatRs(reminderRow.amount)}
                </p>
              </div>
              <button
                type="button"
                className="btn btn-outline btn-sm"
                onClick={() => setReminderRow(null)}
              >
                <X size={16} />
              </button>
            </div>
            <div className="modal-body stack-sm">
              <div className="form-grid">
                <div className="field">
                  <label htmlFor="rem-tone" className="field-label">Tone</label>
                  <select
                    id="rem-tone"
                    className="select"
                    value={reminderTone}
                    onChange={(e) => setReminderTone(e.target.value as 'friendly' | 'firm' | 'final')}
                  >
                    <option value="friendly">Friendly</option>
                    <option value="firm">Firm</option>
                    <option value="final">Final</option>
                  </select>
                </div>
                <div className="field">
                  <label htmlFor="rem-lang" className="field-label">Language</label>
                  <select
                    id="rem-lang"
                    className="select"
                    value={reminderLang}
                    onChange={(e) =>
                      setReminderLang(e.target.value as 'roman_urdu' | 'urdu' | 'english')
                    }
                  >
                    <option value="roman_urdu">Roman Urdu</option>
                    <option value="urdu">Urdu</option>
                    <option value="english">English</option>
                  </select>
                </div>
              </div>

              <div className="row-wrap">
                <button
                  type="button"
                  className="btn btn-outline btn-sm"
                  disabled={reminderBusy || !aiAvailable}
                  onClick={() => void generateAiReminder()}
                >
                  <Sparkles size={14} />
                  <span>{reminderBusy ? 'Drafting...' : 'Draft with AI Template'}</span>
                </button>
                {!aiAvailable && (
                  <span className="text-xs text-muted">
                    AI reminder is off — edit the standard polite template below.
                  </span>
                )}
              </div>

              {reminderNotice && (
                <p className="text-xs text-muted">{reminderNotice}</p>
              )}

              <div className="field">
                <label htmlFor="rem-body" className="field-label">
                  Message (editable — never sent automatically)
                </label>
                <textarea
                  id="rem-body"
                  className="input"
                  rows={6}
                  value={reminderText}
                  onChange={(e) => setReminderText(e.target.value)}
                />
              </div>
            </div>
            <div className="modal-footer">
              <button
                type="button"
                className="btn btn-outline btn-sm"
                onClick={() => void handleCopyText(reminderText)}
              >
                <Copy size={14} />
                <span>{copied ? 'Copied!' : 'Copy'}</span>
              </button>
              {reminderPhone ? (
                <a
                  href={buildWhatsAppReminderUrl(reminderPhone, reminderText)}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="btn btn-primary btn-sm"
                >
                  <ExternalLink size={14} />
                  <span>Open WhatsApp</span>
                </a>
              ) : (
                <span className="text-xs text-muted">Phone unavailable</span>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Call Dialog */}
      {callContact && (
        <div
          className="modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="Call customer"
          onClick={() => setCallContact(null)}
        >
          <div className="modal-dialog" onClick={(e) => e.stopPropagation()}>
            <div className="modal-header">
              <h2 className="card-title">Call {callContact.name}</h2>
              <button
                type="button"
                className="btn btn-outline btn-sm"
                onClick={() => setCallContact(null)}
              >
                <X size={16} />
              </button>
            </div>
            <div className="modal-body stack-sm">
              <p className="text-sm text-muted">Account {callContact.accountNo}</p>
              <p className="font-mono-num kpi-value">{callContact.phone}</p>
              <a href={buildTelUrl(callContact.phone)} className="btn btn-primary btn-sm">
                <Phone size={14} />
                <span>Dial via Phone App</span>
              </a>
            </div>
          </div>
        </div>
      )}

      {/* Log Call Note Modal */}
      {noteRow && (
        <div
          className="modal-backdrop"
          role="dialog"
          aria-modal="true"
          aria-label="Log call note"
          onClick={() => setNoteRow(null)}
        >
          <div className="modal-dialog" onClick={(e) => e.stopPropagation()}>
            <form onSubmit={(e) => void handleSaveCallNote(e)} className="stack-sm">
              <div className="modal-header">
                <h2 className="card-title">Log Call Note — {noteRow.accountNo}</h2>
                <button
                  type="button"
                  className="btn btn-outline btn-sm"
                  onClick={() => setNoteRow(null)}
                >
                  <X size={16} />
                </button>
              </div>
              <div className="modal-body stack-sm">
                {existingNoteText && (
                  <div className="phase-c-subcard">
                    <p className="text-xs text-muted">Previous Notes</p>
                    <p className="text-xs phase-c-pre">{existingNoteText}</p>
                  </div>
                )}
                <div className="field">
                  <label htmlFor="call-note-input" className="field-label">New Call Note</label>
                  <textarea
                    id="call-note-input"
                    className="input"
                    rows={4}
                    required
                    placeholder="e.g., Customer promised to pay on Friday evening."
                    value={callNoteText}
                    onChange={(e) => setCallNoteText(e.target.value)}
                  />
                </div>
              </div>
              <div className="modal-footer">
                <button
                  type="button"
                  className="btn btn-outline btn-sm"
                  onClick={() => setNoteRow(null)}
                >
                  Cancel
                </button>
                <button type="submit" className="btn btn-primary btn-sm" disabled={savingNote}>
                  {savingNote ? 'Saving...' : 'Save Call Note'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
