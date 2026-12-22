'use client';

import React, { useState } from 'react';
import {
  CheckCircle2,
  Copy,
  ExternalLink,
  Mail,
  MailOpen,
  Search,
  ShieldAlert,
  X,
} from 'lucide-react';
import { buildManualWhatsAppHref, type InboxListRow, type InboxPageData } from '../lib/adminOpsPure';
import { formatRs } from '../lib/installment';

interface AdminInboxClientProps {
  initialData: InboxPageData;
  title: string;
  subtitle: string;
}

export function AdminInboxClient({ initialData, title, subtitle }: AdminInboxClientProps) {
  const [data, setData] = useState<InboxPageData>(initialData);
  const [filter, setFilter] = useState<'all' | 'unread' | 'spam'>('all');
  const [q, setQ] = useState('');
  const [loading, setLoading] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [selected, setSelected] = useState<InboxListRow | null>(null);
  const [notice, setNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [copiedReply, setCopiedReply] = useState(false);

  async function fetchInbox(next: { filter?: 'all' | 'unread' | 'spam'; q?: string; page?: number }) {
    const queryFilter = next.filter ?? filter;
    const queryQ = next.q ?? q;
    const queryPage = next.page ?? 1;

    setLoading(true);
    setNotice(null);
    try {
      const params = new URLSearchParams();
      params.set('type', initialData.type);
      params.set('filter', queryFilter);
      params.set('page', String(queryPage));
      params.set('limit', String(data.limit));
      if (queryQ.trim()) params.set('q', queryQ.trim());

      const res = await fetch(`/api/admin/inbox?${params.toString()}`, {
        credentials: 'same-origin',
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        setNotice({ type: 'err', text: json.message || 'Could not load inbox items.' });
        return;
      }
      setData(json.data);
    } catch {
      setNotice({ type: 'err', text: 'Network error while loading inbox.' });
    } finally {
      setLoading(false);
    }
  }

  async function updateItem(row: InboxListRow, patch: { isRead?: boolean; isSpam?: boolean }) {
    setBusyId(row.id);
    setNotice(null);
    try {
      const res = await fetch(`/api/admin/inbox/${encodeURIComponent(row.id)}`, {
        method: 'PATCH',
        credentials: 'same-origin',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'AL-Sadie-Web',
        },
        body: JSON.stringify(patch),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        setNotice({ type: 'err', text: json.message || 'Failed to update item.' });
        return;
      }
      if (selected && selected.id === row.id) {
        setSelected({
          ...selected,
          isRead: typeof patch.isRead === 'boolean' ? patch.isRead : selected.isRead,
          isSpam: typeof patch.isSpam === 'boolean' ? patch.isSpam : selected.isSpam,
        });
      }
      await fetchInbox({ page: data.page });
    } catch {
      setNotice({ type: 'err', text: 'Network error updating item.' });
    } finally {
      setBusyId(null);
    }
  }

  function formatDateShort(iso: string): string {
    try {
      return new Date(iso).toLocaleDateString('en-PK', {
        day: '2-digit',
        month: 'short',
        year: 'numeric',
      });
    } catch {
      return iso.slice(0, 10);
    }
  }

  const isCashOrder = initialData.type === 'cash_order';

  return (
    <div className="stack-md">
      <div className="page-head">
        <div>
          <h1 className="page-title">{title}</h1>
          <p className="text-sm text-muted">{subtitle}</p>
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

      <div className="card stack-sm">
        <div className="phase-f-toolbar">
          <div className="tab-row">
            {(
              [
                { id: 'all', label: `All (${data.counts.all})` },
                { id: 'unread', label: `Unread (${data.counts.unread})` },
                { id: 'spam', label: `Spam (${data.counts.spam})` },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                className={`filter-btn ${filter === tab.id ? 'active' : ''}`}
                onClick={() => {
                  setFilter(tab.id);
                  void fetchInbox({ filter: tab.id, page: 1 });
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
              void fetchInbox({ q, page: 1 });
            }}
          >
            <div className="phase-e-search-wrap">
              <Search size={15} className="phase-e-search-icon" />
              <input
                type="search"
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder={isCashOrder ? 'Search name, product, city...' : 'Search sender or message...'}
                className="input phase-e-search-input"
              />
            </div>
            <button type="submit" className="btn btn-outline btn-sm" disabled={loading}>
              Search
            </button>
          </form>
        </div>
      </div>

      <div className="card phase-f-table-card">
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>Sender</th>
                <th>Phone (masked)</th>
                <th>{isCashOrder ? 'Product & Amount' : 'Preview'}</th>
                <th>Date</th>
                <th>Status</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {data.items.length === 0 ? (
                <tr>
                  <td colSpan={6} className="text-center text-muted text-sm">
                    {loading ? 'Loading...' : isCashOrder ? 'No cash orders found.' : 'No messages found.'}
                  </td>
                </tr>
              ) : (
                data.items.map((row) => (
                  <tr key={row.id} className={!row.isRead && !row.isSpam ? 'phase-f-unread-row' : ''}>
                    <td>
                      <div className="stack-xs">
                        <button
                          type="button"
                          className="phase-f-link-btn"
                          onClick={() => {
                            setSelected(row);
                            setCopiedReply(false);
                          }}
                        >
                          {row.name}
                        </button>
                        {row.city && <span className="text-xs text-muted">{row.city}</span>}
                      </div>
                    </td>
                    <td className="tabular text-sm">{row.maskedPhone}</td>
                    <td>
                      <div className="stack-xs">
                        {isCashOrder && row.productName && (
                          <span className="text-sm font-medium">
                            {row.productName}
                            {typeof row.amount === 'number' ? ` · ${formatRs(row.amount)}` : ''}
                          </span>
                        )}
                        <span className="text-xs text-muted phase-f-clip">
                          {row.message}
                        </span>
                      </div>
                    </td>
                    <td className="text-xs tabular text-muted">{formatDateShort(row.createdAt)}</td>
                    <td>
                      <div className="row-wrap">
                        {row.isSpam ? (
                          <span className="status-badge badge-danger">Spam</span>
                        ) : row.isRead ? (
                          <span className="status-badge badge-neutral">Read</span>
                        ) : (
                          <span className="status-badge badge-warning">Unread</span>
                        )}
                        {row.aiTriage?.urgency === 'high' && (
                          <span className="status-badge badge-danger">Urgent</span>
                        )}
                      </div>
                    </td>
                    <td>
                      <div className="phase-f-actions">
                        <button
                          type="button"
                          className="btn btn-outline btn-sm"
                          onClick={() => {
                            setSelected(row);
                            setCopiedReply(false);
                          }}
                        >
                          Open
                        </button>
                        <button
                          type="button"
                          className="btn btn-outline btn-sm"
                          disabled={busyId === row.id}
                          onClick={() => void updateItem(row, { isRead: !row.isRead })}
                          title={row.isRead ? 'Mark unread' : 'Mark read'}
                        >
                          {row.isRead ? <Mail size={14} /> : <MailOpen size={14} />}
                        </button>
                        <button
                          type="button"
                          className="btn btn-outline-danger btn-sm"
                          disabled={busyId === row.id}
                          onClick={() => void updateItem(row, { isSpam: !row.isSpam })}
                          title={row.isSpam ? 'Not spam' : 'Mark spam'}
                        >
                          <ShieldAlert size={14} />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        <div className="phase-f-pagination">
          <span className="text-xs text-muted">
            Showing page {data.page} of {data.totalPages} ({data.total} total)
          </span>
          <div className="row-wrap">
            <button
              type="button"
              className="btn btn-outline btn-sm"
              disabled={loading || data.page <= 1}
              onClick={() => void fetchInbox({ page: data.page - 1 })}
            >
              Previous
            </button>
            <button
              type="button"
              className="btn btn-outline btn-sm"
              disabled={loading || data.page >= data.totalPages}
              onClick={() => void fetchInbox({ page: data.page + 1 })}
            >
              Next
            </button>
          </div>
        </div>
      </div>

      {/* Owner detail modal */}
      {selected && (
        <div className="modal-backdrop" onClick={() => setSelected(null)}>
          <div className="modal-dialog" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true">
            <div className="modal-header">
              <h2 className="section-title">
                {selected.type === 'cash_order' ? 'Cash Order Details' : 'Customer Message'}
              </h2>
              <button
                type="button"
                className="btn btn-outline btn-sm"
                onClick={() => setSelected(null)}
                aria-label="Close"
              >
                <X size={16} />
              </button>
            </div>
            <div className="modal-body stack-sm">
              <div className="phase-f-detail-grid">
                <div>
                  <span className="text-xs text-muted">Name</span>
                  <div className="font-semibold">{selected.name}</div>
                </div>
                <div>
                  <span className="text-xs text-muted">Phone (owner view)</span>
                  <div className="font-semibold tabular">{selected.phone}</div>
                </div>
                {selected.city && (
                  <div>
                    <span className="text-xs text-muted">City</span>
                    <div>{selected.city}</div>
                  </div>
                )}
                {selected.productName && (
                  <div>
                    <span className="text-xs text-muted">Product</span>
                    <div className="font-medium">
                      {selected.productName}
                      {typeof selected.amount === 'number' ? ` · ${formatRs(selected.amount)}` : ''}
                    </div>
                  </div>
                )}
              </div>

              {selected.address && (
                <div>
                  <span className="text-xs text-muted">Delivery Address</span>
                  <p className="text-sm">{selected.address}</p>
                </div>
              )}

              <div>
                <span className="text-xs text-muted">Message</span>
                <p className="phase-f-msg-body text-sm">{selected.message}</p>
              </div>

              {selected.aiTriage && (
                <div className="phase-f-advisory-box stack-xs">
                  <div className="text-xs font-semibold">
                    AI Triage (Advisory only — no reply is sent automatically)
                  </div>
                  <div className="text-xs text-muted">
                    Category: {selected.aiTriage.category} · Urgency: {selected.aiTriage.urgency} · Sentiment: {selected.aiTriage.sentiment}
                  </div>
                  {selected.aiTriage.summary && <p className="text-sm">{selected.aiTriage.summary}</p>}
                  {selected.aiTriage.suggestedReply && (
                    <div className="stack-xs">
                      <span className="text-xs text-muted">Suggested reply:</span>
                      <p className="phase-f-reply-draft text-sm">{selected.aiTriage.suggestedReply}</p>
                    </div>
                  )}
                </div>
              )}

              <div className="row-wrap">
                {(() => {
                  const replyText =
                    selected.aiTriage?.suggestedReply ||
                    `Assalam-o-Alaikum ${selected.name}, thank you for contacting AL-Kareem.`;
                  const waHref = buildManualWhatsAppHref(selected.phone, replyText);
                  return (
                    <>
                      {waHref && (
                        <a
                          href={waHref}
                          target="_blank"
                          rel="noreferrer"
                          className="btn btn-primary btn-sm"
                        >
                          <ExternalLink size={14} />
                          <span>Open WhatsApp</span>
                        </a>
                      )}
                      <button
                        type="button"
                        className="btn btn-outline btn-sm"
                        onClick={() => {
                          void navigator.clipboard?.writeText(replyText);
                          setCopiedReply(true);
                        }}
                      >
                        {copiedReply ? <CheckCircle2 size={14} /> : <Copy size={14} />}
                        <span>{copiedReply ? 'Reply Copied' : 'Copy Reply'}</span>
                      </button>
                    </>
                  );
                })()}
              </div>
            </div>
            <div className="modal-footer">
              <button
                type="button"
                className="btn btn-outline btn-sm"
                disabled={busyId === selected.id}
                onClick={() => void updateItem(selected, { isRead: !selected.isRead })}
              >
                {selected.isRead ? 'Mark Unread' : 'Mark Read'}
              </button>
              <button
                type="button"
                className="btn btn-outline-danger btn-sm"
                disabled={busyId === selected.id}
                onClick={() => void updateItem(selected, { isSpam: !selected.isSpam })}
              >
                {selected.isSpam ? 'Not Spam' : 'Mark Spam'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
