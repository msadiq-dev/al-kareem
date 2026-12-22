'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import {
  Activity,
  Bot,
  Download,
  FileSpreadsheet,
  Save,
  Send,
  X,
} from 'lucide-react';
import type { AdminAiPageData } from '../lib/adminOpsPure';
import { buildUtf8Csv } from '../lib/csv';
import type { AiFeatureToggles } from '../types/store';

interface AdminAiClientProps {
  initialData: AdminAiPageData;
}

const FEATURE_LABELS: Array<{ key: keyof AiFeatureToggles; label: string; desc: string }> = [
  { key: 'chatbot', label: 'Storefront Chatbot', desc: 'Helps visitors browse products and installment rules.' },
  { key: 'smartSearch', label: 'Smart Search', desc: 'Improves product search keyword matching.' },
  { key: 'advisor', label: 'Budget Advisor', desc: 'Suggests matching products inside a customer budget.' },
  { key: 'productWriter', label: 'Product Copy Writer', desc: 'Drafts descriptions, Urdu copy, and alt text.' },
  { key: 'priceImport', label: 'Price & Plan Importer', desc: 'Extracts draft rows from uploaded price lists.' },
  { key: 'paymentCheck', label: 'Payment Proof Check', desc: 'Advisory check on payment screenshots.' },
  { key: 'docCheck', label: 'Document Check', desc: 'Checks uploaded documents for readability.' },
  { key: 'applicationSummary', label: 'Application Summary', desc: 'Advisory summary for owner review.' },
  { key: 'reminderWriter', label: 'Reminder Writer', desc: 'Drafts polite WhatsApp messages for manual sending.' },
  { key: 'dailyBrief', label: "Today's Brief", desc: 'Short summary beside indexed dashboard numbers.' },
  { key: 'businessAssistant', label: 'Business Assistant', desc: 'Answers owner questions from fixed read-only totals.' },
  { key: 'inboxTriage', label: 'Inbox Triage', desc: 'Categorises incoming messages and drafts replies.' },
];

export function AdminAiClient({ initialData }: AdminAiClientProps) {
  const [data, setData] = useState<AdminAiPageData>(initialData);
  const [aiEnabled, setAiEnabled] = useState(initialData.settings.ai.enabled);
  const [dailyLimitPerUser, setDailyLimitPerUser] = useState(initialData.settings.ai.dailyLimitPerUser);
  const [dailyGlobalCap, setDailyGlobalCap] = useState(initialData.settings.ai.dailyGlobalCap);
  const [monthlyCostAlertUsd, setMonthlyCostAlertUsd] = useState(initialData.settings.ai.monthlyCostAlertUsd);
  const [features, setFeatures] = useState<AiFeatureToggles>({ ...initialData.settings.ai.features });

  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<{ ok: boolean; text: string } | null>(null);
  const [notice, setNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // Business Assistant (fixed read-only aggregations)
  const [question, setQuestion] = useState('');
  const [asking, setAsking] = useState(false);
  const [assistantResult, setAssistantResult] = useState<{
    answer: string;
    tableHeaders: string[];
    tableRows: string[][];
    dataAsOf: string;
  } | null>(null);

  const [loadingLogs, setLoadingLogs] = useState(false);

  async function saveAiSettings() {
    setSaving(true);
    setNotice(null);
    try {
      const res = await fetch('/api/admin/settings', {
        method: 'PATCH',
        credentials: 'same-origin',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'AL-Sadie-Web',
        },
        body: JSON.stringify({
          aiEnabled,
          dailyLimitPerUser: Math.round(Number(dailyLimitPerUser)),
          dailyGlobalCap: Math.round(Number(dailyGlobalCap)),
          monthlyCostAlertUsd: Number(monthlyCostAlertUsd),
          features,
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        setNotice({ type: 'err', text: json.message || 'Could not save AI settings.' });
        return;
      }
      setNotice({ type: 'ok', text: 'AI controls saved.' });
      await fetchLogsPage(data.recentLogs.page);
    } catch {
      setNotice({ type: 'err', text: 'Network error saving AI settings.' });
    } finally {
      setSaving(false);
    }
  }

  async function runDiagnosticTest() {
    setTesting(true);
    setTestResult(null);
    try {
      const res = await fetch('/api/admin/ai/test', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'X-Requested-With': 'AL-Sadie-Web' },
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        setTestResult({
          ok: false,
          text: json.message || 'AI test failed.',
        });
      } else {
        setTestResult({
          ok: true,
          text: `${json.data.message} (${json.data.durationMs} ms)`,
        });
      }
      await fetchLogsPage(1);
    } catch {
      setTestResult({ ok: false, text: 'Network error running AI test.' });
    } finally {
      setTesting(false);
    }
  }

  async function handleAskAssistant(e: React.FormEvent) {
    e.preventDefault();
    if (!question.trim()) return;
    setAsking(true);
    setNotice(null);
    try {
      const res = await fetch('/api/admin/ai/ask', {
        method: 'POST',
        credentials: 'same-origin',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'AL-Sadie-Web',
        },
        body: JSON.stringify({ question: question.trim() }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        setNotice({ type: 'err', text: json.message || 'Business Assistant is unavailable.' });
        return;
      }
      setAssistantResult({
        answer: String(json.data.answer || ''),
        tableHeaders: Array.isArray(json.data.tableHeaders) ? json.data.tableHeaders : [],
        tableRows: Array.isArray(json.data.tableRows) ? json.data.tableRows : [],
        dataAsOf: String(json.data.dataAsOf || ''),
      });
      await fetchLogsPage(1);
    } catch {
      setNotice({ type: 'err', text: 'Network error contacting Business Assistant.' });
    } finally {
      setAsking(false);
    }
  }

  function downloadAssistantCsv() {
    if (!assistantResult || !assistantResult.tableHeaders.length) return;
    const csv = buildUtf8Csv(assistantResult.tableHeaders, assistantResult.tableRows);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `al-sadie-assistant-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  async function fetchLogsPage(page: number) {
    setLoadingLogs(true);
    try {
      const res = await fetch(`/api/admin/ai/logs?page=${page}&limit=${data.recentLogs.limit}`, {
        credentials: 'same-origin',
      });
      const json = await res.json();
      if (res.ok && json.success) {
        setData(json.data);
      }
    } finally {
      setLoadingLogs(false);
    }
  }

  return (
    <div className="stack-md">
      <div className="page-head">
        <div>
          <h1 className="page-title">AI Management</h1>
          <p className="text-sm text-muted">
            Control AI switches, caps, diagnostic test, and the read-only Business Assistant.
          </p>
        </div>
        <div className="row-wrap">
          <Link href="/admin/ai/import" className="btn btn-outline btn-sm">
            <FileSpreadsheet size={14} />
            <span>Price &amp; Plan Import</span>
          </Link>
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

      {/* Summary & Test */}
      <div className="kpi-grid">
        <div className="kpi-card">
          <div className="kpi-label">Today&apos;s Requests</div>
          <div className="kpi-value tabular">{data.usageToday.requests}</div>
        </div>
        <div className="kpi-card">
          <div className="kpi-label">Today&apos;s Errors</div>
          <div className="kpi-value tabular">{data.usageToday.errors}</div>
        </div>
        <div className="kpi-card">
          <div className="kpi-label">Est. Cost Today</div>
          <div className="kpi-value tabular">${data.usageToday.estimatedCostUsd.toFixed(4)}</div>
        </div>
        <div className="kpi-card">
          <div className="kpi-label">Est. Cost This Month</div>
          <div className="kpi-value tabular">${data.monthCostUsd.toFixed(4)}</div>
        </div>
      </div>

      {/* Controls */}
      <div className="card stack-md">
        <div className="row-between">
          <div>
            <h2 className="section-title">Master Switch &amp; Limits</h2>
            <p className="text-xs text-muted">AI is always advisory; owner clicks remain authoritative.</p>
          </div>
        </div>

        <label className="phase-f-check-inline text-sm font-semibold">
          <input
            type="checkbox"
            checked={aiEnabled}
            onChange={(e) => setAiEnabled(e.target.checked)}
          />
          <span>Enable AI features across the shop</span>
        </label>

        <div className="phase-f-form-grid">
          <label className="stack-xs text-sm">
            <span>Daily Limit per User (chat)</span>
            <input
              type="number"
              className="input"
              min={1}
              max={200}
              value={dailyLimitPerUser}
              onChange={(e) => setDailyLimitPerUser(Number(e.target.value))}
            />
          </label>
          <label className="stack-xs text-sm">
            <span>Daily Global Cap</span>
            <input
              type="number"
              className="input"
              min={10}
              max={5000}
              value={dailyGlobalCap}
              onChange={(e) => setDailyGlobalCap(Number(e.target.value))}
            />
          </label>
          <label className="stack-xs text-sm">
            <span>Monthly Cost Alert (USD)</span>
            <input
              type="number"
              className="input"
              min={1}
              max={1000}
              value={monthlyCostAlertUsd}
              onChange={(e) => setMonthlyCostAlertUsd(Number(e.target.value))}
            />
          </label>
        </div>

        <div className="phase-f-feature-grid">
          {FEATURE_LABELS.map((item) => (
            <label key={item.key} className="phase-f-feature-tile">
              <input
                type="checkbox"
                checked={Boolean(features[item.key])}
                onChange={(e) =>
                  setFeatures((prev) => ({ ...prev, [item.key]: e.target.checked }))
                }
              />
              <span className="stack-xs">
                <span className="text-sm font-medium">{item.label}</span>
                <span className="text-xs text-muted">{item.desc}</span>
              </span>
            </label>
          ))}
        </div>

        <div className="row-wrap">
          <button type="button" className="btn btn-primary btn-sm" disabled={saving} onClick={() => void saveAiSettings()}>
            <Save size={14} />
            <span>{saving ? 'Saving...' : 'Save AI Settings'}</span>
          </button>
        </div>
      </div>

      {/* Business Assistant */}
      <div className="card stack-md">
        <div className="row-wrap">
          <Bot size={18} className="text-primary" />
          <h2 className="section-title">Business Assistant</h2>
        </div>
        <p className="text-xs text-muted">
          Fixed read-only tools only — answers strictly from pre-aggregated collections, overdue totals, top products, and masked account summaries. Cannot run dynamic queries or modify data.
        </p>

        <form className="phase-f-search-form" onSubmit={(e) => void handleAskAssistant(e)}>
          <input
            type="text"
            className="input"
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            placeholder="e.g. How much is overdue this month and which products lead applications?"
            maxLength={500}
          />
          <button type="submit" className="btn btn-primary btn-sm" disabled={asking || !question.trim()}>
            <Send size={14} />
            <span>{asking ? 'Asking...' : 'Ask'}</span>
          </button>
        </form>

        {assistantResult && (
          <div className="phase-f-advisory-box stack-sm">
            <div className="row-between">
              <span className="text-xs text-muted">Data as of {assistantResult.dataAsOf}</span>
              {assistantResult.tableHeaders.length > 0 && assistantResult.tableRows.length > 0 && (
                <button
                  type="button"
                  className="btn btn-outline btn-sm"
                  onClick={downloadAssistantCsv}
                >
                  <Download size={14} />
                  <span>Export CSV</span>
                </button>
              )}
            </div>
            <p className="text-sm">{assistantResult.answer}</p>
            {assistantResult.tableHeaders.length > 0 && assistantResult.tableRows.length > 0 && (
              <div className="table-wrap">
                <table className="table">
                  <thead>
                    <tr>
                      {assistantResult.tableHeaders.map((h, i) => (
                        <th key={i}>{h}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {assistantResult.tableRows.map((row, ri) => (
                      <tr key={ri}>
                        {row.map((cell, ci) => (
                          <td key={ci} className="text-sm">{cell}</td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}
      </div>

      {/* AI details kept collapsed */}
      <details className="card phase-f-details">
        <summary className="section-title phase-f-summary">AI details</summary>
        <div className="stack-sm phase-f-details-body">
          <div className="phase-f-detail-grid">
            <div>
              <span className="text-xs text-muted">Status</span>
              <div className="font-medium">{data.aiStatusBadge}</div>
            </div>
            <div>
              <span className="text-xs text-muted">Key present</span>
              <div className="font-medium">{data.aiDetails.apiKeyConfigured ? 'Yes' : 'No'}</div>
            </div>
            <div>
              <span className="text-xs text-muted">Provider</span>
              <div className="font-medium">{data.aiDetails.provider}</div>
            </div>
            <div>
              <span className="text-xs text-muted">Last test result</span>
              <div className="font-medium">
                {testResult
                  ? testResult.text
                  : data.lastTestResult
                  ? data.lastTestResult.status === 'ok'
                    ? `OK (${data.lastTestResult.durationMs} ms) · ${new Date(
                        data.lastTestResult.createdAt
                      ).toLocaleString('en-PK')}`
                    : `Failed: ${data.lastTestResult.errorMessage || 'Error'} · ${new Date(
                        data.lastTestResult.createdAt
                      ).toLocaleString('en-PK')}`
                  : 'No test run yet'}
              </div>
            </div>
            <div>
              <span className="text-xs text-muted">Fast Model</span>
              <div className="font-medium">{data.aiDetails.modelFast}</div>
            </div>
            <div>
              <span className="text-xs text-muted">Vision Model</span>
              <div className="font-medium">{data.aiDetails.modelVision}</div>
            </div>
          </div>

          <div className="row-wrap">
            <button
              type="button"
              className="btn btn-outline btn-sm"
              disabled={testing}
              onClick={() => void runDiagnosticTest()}
            >
              <Activity size={14} />
              <span>{testing ? 'Testing...' : 'Send test message'}</span>
            </button>
          </div>

          {testResult && (
            <div
              className={`phase-f-notice ${testResult.ok ? 'phase-f-notice--ok' : 'phase-f-notice--err'}`}
              role="status"
            >
              <span>{testResult.text}</span>
            </div>
          )}

          <div className="text-xs text-muted">
            <strong>Database Connectivity Notes:</strong> Check{' '}
            <a href="/api/health" target="_blank" rel="noopener noreferrer" className="text-underline">
              /api/health
            </a>{' '}
            to verify live MongoDB status. Common preview issues are: missing <code>MONGODB_URI</code> secret, wrong database user or password, or MongoDB Atlas Network Access not allowing <code>0.0.0.0/0</code>.
          </div>
        </div>
      </details>

      {/* Recent AI Logs */}
      <div className="card phase-f-table-card">
        <div className="phase-f-card-pad">
          <h2 className="section-title">Recent AI Logs</h2>
        </div>
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th>Time</th>
                <th>Feature</th>
                <th>Model</th>
                <th>Tokens</th>
                <th>Duration</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {data.recentLogs.items.length === 0 ? (
                <tr>
                  <td colSpan={6} className="text-center text-muted text-sm">
                    {loadingLogs ? 'Loading logs...' : 'No AI calls recorded yet.'}
                  </td>
                </tr>
              ) : (
                data.recentLogs.items.map((log) => (
                  <tr key={log.id}>
                    <td className="text-xs tabular text-muted">
                      {new Date(log.createdAt).toLocaleString('en-PK')}
                    </td>
                    <td className="text-sm">{log.feature}</td>
                    <td className="text-xs text-muted">{log.model}</td>
                    <td className="text-xs tabular">
                      {log.inputTokens}/{log.outputTokens}
                    </td>
                    <td className="text-xs tabular">{log.durationMs} ms</td>
                    <td>
                      <span
                        className={`status-badge ${
                          log.status === 'ok'
                            ? 'badge-success'
                            : log.status === 'error'
                              ? 'badge-danger'
                              : 'badge-warning'
                        }`}
                      >
                        {log.status}
                      </span>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
        <div className="phase-f-pagination">
          <span className="text-xs text-muted">
            Page {data.recentLogs.page} of {data.recentLogs.totalPages} ({data.recentLogs.total} entries)
          </span>
          <div className="row-wrap">
            <button
              type="button"
              className="btn btn-outline btn-sm"
              disabled={loadingLogs || data.recentLogs.page <= 1}
              onClick={() => void fetchLogsPage(data.recentLogs.page - 1)}
            >
              Previous
            </button>
            <button
              type="button"
              className="btn btn-outline btn-sm"
              disabled={loadingLogs || data.recentLogs.page >= data.recentLogs.totalPages}
              onClick={() => void fetchLogsPage(data.recentLogs.page + 1)}
            >
              Next
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
