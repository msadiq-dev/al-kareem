'use client';

import React, { useState } from 'react';
import { CheckCircle2, Copy, Printer, X } from 'lucide-react';
import {
  buildReceiptSummaryText,
  type ReceiptShopHeader,
} from '../lib/adminPaymentsPure';
import { formatDatePK, formatRs } from '../lib/installment';
import type { KistPayment } from '../types/store';

interface AdminReceiptModalProps {
  payment: KistPayment;
  shop: ReceiptShopHeader;
  remainingBalance?: number;
  onClose: () => void;
}

export function AdminReceiptModal({
  payment,
  shop,
  remainingBalance,
  onClose,
}: AdminReceiptModalProps) {
  const [copied, setCopied] = useState(false);

  async function handleCopy() {
    try {
      await navigator.clipboard.writeText(
        buildReceiptSummaryText(payment, shop.shopName, remainingBalance)
      );
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Clipboard blocked in restricted browser contexts.
    }
  }

  return (
    <div
      className="modal-backdrop receipt-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Printable Payment Receipt"
      onClick={onClose}
    >
      <div
        className="modal-dialog modal-dialog--wide receipt-print-sheet"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-header no-print">
          <h2 className="card-title">Payment Receipt</h2>
          <button
            type="button"
            className="btn btn-outline btn-sm"
            onClick={onClose}
            aria-label="Close receipt"
          >
            <X size={16} />
            <span>Close</span>
          </button>
        </div>

        <div className="modal-body stack-md">
          <div className="receipt-header">
            <div className="stack-xs">
              <h1 className="receipt-shop-name">{shop.shopName}</h1>
              {shop.tagline && <p className="text-xs text-muted">{shop.tagline}</p>}
              <p className="text-xs text-muted">
                {shop.address}, {shop.city}
                {shop.phones.length > 0 ? ` · ${shop.phones.join(' / ')}` : ''}
              </p>
            </div>
            <div className="receipt-stamp">
              <CheckCircle2 size={16} />
              <span>{payment.status.toUpperCase()}</span>
            </div>
          </div>

          <hr className="receipt-divider" />

          <div className="receipt-meta-grid">
            <div>
              <p className="text-xs text-muted">Receipt #</p>
              <p className="font-mono-num font-bold">{payment.receiptNo || payment.id}</p>
            </div>
            <div>
              <p className="text-xs text-muted">Verified / Date</p>
              <p className="font-mono-num">{formatDatePK(payment.verifiedAt || payment.paidOn || payment.createdAt)}</p>
            </div>
            <div>
              <p className="text-xs text-muted">Account #</p>
              <p className="font-mono-num">{payment.accountNo}</p>
            </div>
            <div>
              <p className="text-xs text-muted">Customer</p>
              <p className="font-semibold">{payment.customerName}</p>
            </div>
          </div>

          <dl className="phase-c-dl">
            <div className="spec-row"><dt>Product / Item</dt><dd>{payment.productName}</dd></div>
            <div className="spec-row"><dt>Payment Method</dt><dd>{payment.method} ({payment.source})</dd></div>
            <div className="spec-row"><dt>Transaction Ref / TID</dt><dd className="font-mono-num">{payment.transactionId}</dd></div>
            <div className="spec-row"><dt>Paid On</dt><dd>{formatDatePK(payment.paidOn || payment.createdAt)}</dd></div>
            <div className="spec-row"><dt>Sender / Source</dt><dd>{payment.senderInfo}</dd></div>
            {payment.note && (
              <div className="spec-row"><dt>Note</dt><dd>{payment.note}</dd></div>
            )}
            <div className="spec-row receipt-total-row">
              <dt>Amount Received</dt>
              <dd className="font-mono-num font-bold">{formatRs(payment.amount)}</dd>
            </div>
            {typeof remainingBalance === 'number' && (
              <div className="spec-row">
                <dt>Remaining Account Balance</dt>
                <dd className="font-mono-num font-semibold">{formatRs(remainingBalance)}</dd>
              </div>
            )}
          </dl>

          {payment.allocations && payment.allocations.length > 0 && (
            <div className="phase-c-subcard stack-xs">
              <p className="text-xs font-semibold text-muted">FIFO Kist Allocations</p>
              <div className="row-wrap text-xs font-mono-num">
                {payment.allocations.map((a, idx) => (
                  <span key={`${a.kistNumber}-${idx}`} className="status-pill status-pill--neutral">
                    Kist #{a.kistNumber}: {formatRs(a.amount)}
                  </span>
                ))}
              </div>
            </div>
          )}

          <p className="text-xs text-muted receipt-footer-note">
            Computer-generated official receipt from {shop.shopName}. Thank you for your timely payment.
          </p>
        </div>

        <div className="modal-footer no-print">
          <button
            type="button"
            className="btn btn-outline btn-sm"
            onClick={() => void handleCopy()}
          >
            <Copy size={14} />
            <span>{copied ? 'Copied!' : 'Copy Summary'}</span>
          </button>
          <button
            type="button"
            className="btn btn-primary btn-sm"
            onClick={() => window.print()}
          >
            <Printer size={14} />
            <span>Print Receipt</span>
          </button>
        </div>
      </div>
    </div>
  );
}
