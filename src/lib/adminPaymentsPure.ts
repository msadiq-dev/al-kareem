import type {
  InstallmentAccount,
  KistPayment,
  PaymentAiAnalysis,
  PaymentMethod,
  PaymentProcessingStep,
  PaymentStatus,
} from '../types/store';
import { maskPhone } from './masking';

export type PaymentListStatusFilter = 'All' | PaymentStatus;
export type PaymentMethodFilter = 'All' | PaymentMethod;
export type PaymentFlagFilter = 'all' | 'ok' | 'review' | 'suspicious' | 'unchecked';

export interface PaymentListRow {
  id: string;
  receiptNo?: string;
  accountId: string;
  accountNo: string;
  customerId: string;
  customerName: string;
  productName: string;
  amount: number;
  method: PaymentMethod;
  transactionId: string;
  paidOn: string;
  senderMasked: string;
  source: 'online' | 'cash';
  status: PaymentStatus;
  processingStep?: PaymentProcessingStep;
  hasProof: boolean;
  aiFlagLevel?: PaymentAiAnalysis['flagLevel'];
  verifiedAt?: string;
  createdAt: string;
}

export interface PaymentsPageData {
  items: PaymentListRow[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
  statusCounts: {
    All: number;
    'Pending Verification': number;
    Verified: number;
    Rejected: number;
  };
  interruptedCount: number;
  aiPaymentCheckEnabled: boolean;
  aiEnvEnabled: boolean;
}

export interface PaymentAccountSummary {
  id: string;
  accountNo: string;
  customerName: string;
  customerPhone: string;
  productName: string;
  totalPayable: number;
  totalPaid: number;
  balance: number;
  monthlyKist: number;
  status: InstallmentAccount['status'];
  overdueCount: number;
}

export interface ReceiptShopHeader {
  shopName: string;
  tagline: string;
  address: string;
  city: string;
  phones: string[];
}

export interface PaymentDetailViewData {
  payment: KistPayment;
  account: PaymentAccountSummary | null;
  customerAiConsent: boolean;
  shop: ReceiptShopHeader;
  aiPaymentCheckEnabled: boolean;
  aiEnvEnabled: boolean;
}

export interface CashAccountOption {
  id: string;
  accountNo: string;
  customerName: string;
  maskedPhone: string;
  productName: string;
  balance: number;
  monthlyKist: number;
  status: InstallmentAccount['status'];
}

export function formatReceiptNumber(seq: number): string {
  return `ALK-2026-${String(seq).padStart(6, '0')}`;
}

export function redactSenderForList(rawSender?: string | null): string {
  const input = String(rawSender || '').trim();
  if (!input) return '—';
  // Mask any Pakistani mobile numbers embedded in senderInfo.
  return input.replace(/(?:\+?92|0)3\d{2}[-\s]?\d{7}/g, (match) => maskPhone(match));
}

export function isInterruptedVerification(
  payment: Pick<KistPayment, 'status' | 'processingStep'>
): boolean {
  return (
    payment.status === 'Pending Verification' &&
    (payment.processingStep === 'claimed' || payment.processingStep === 'account_updated')
  );
}

export function getPaymentStatusPillClass(status: PaymentStatus): string {
  switch (status) {
    case 'Verified':
      return 'status-pill status-pill--info';
    case 'Rejected':
      return 'status-pill status-pill--danger';
    case 'Pending Verification':
    default:
      return 'status-pill status-pill--warning';
  }
}

export function getAiFlagPillClass(flagLevel?: PaymentAiAnalysis['flagLevel']): string {
  if (flagLevel === 'suspicious') return 'status-pill status-pill--danger';
  if (flagLevel === 'review') return 'status-pill status-pill--warning';
  if (flagLevel === 'ok') return 'status-pill status-pill--info';
  return 'status-pill status-pill--neutral';
}

export function buildAlreadyProcessedMessage(rawMessage?: string, status?: string): string {
  const msg = String(rawMessage || '').trim();
  if (/already/i.test(msg)) return msg;
  if (status) return `This payment was already processed (${status}). Refresh to see the latest status.`;
  return 'This payment was already processed by another click or request. Refresh to see the latest status.';
}

export function buildReceiptSummaryText(
  payment: KistPayment,
  shopName: string,
  remainingBalance?: number
): string {
  const lines = [
    `${shopName} — Payment Receipt`,
    `Receipt #: ${payment.receiptNo || payment.id}`,
    `Account #: ${payment.accountNo}`,
    `Customer: ${payment.customerName}`,
    `Item: ${payment.productName}`,
    `Amount Paid: Rs. ${Math.round(payment.amount).toLocaleString('en-PK')}`,
    `Method: ${payment.method} (${payment.source})`,
    `Ref / TID: ${payment.transactionId}`,
    `Status: ${payment.status}`,
  ];
  if (typeof remainingBalance === 'number') {
    lines.push(`Remaining Balance: Rs. ${Math.round(remainingBalance).toLocaleString('en-PK')}`);
  }
  return lines.join('\n');
}
