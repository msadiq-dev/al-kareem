import type {
  AccountStatus,
  ApplicationStatus,
  InstallmentAccount,
  KistPayment,
  RiskFlag,
  ShopSettings,
} from '../types/store';
import { computeDaysLate, formatDatePK, formatRs } from './installment';

export type OverdueBucket = 'all' | 'due_soon' | '1-7' | '8-30' | '30+';

export interface ApplicationListRow {
  id: string;
  applicationNo: string;
  applicantName: string;
  maskedPhone: string;
  maskedCnic: string;
  productName: string;
  cashPrice: number;
  advance: number;
  months: number;
  monthlyKist: number;
  status: ApplicationStatus;
  riskFlagsCount: number;
  highRiskCount: number;
  createdAt: string;
}

export interface ApplicationsPageData {
  items: ApplicationListRow[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
  statusCounts: Record<'All' | ApplicationStatus, number>;
}

export interface AccountListRow {
  id: string;
  accountNo: string;
  customerId: string;
  customerName: string;
  maskedPhone: string;
  productName: string;
  months: number;
  totalPayable: number;
  totalPaid: number;
  balance: number;
  status: AccountStatus;
  overdueKistsCount: number;
  maxDaysLate: number;
  deliveryDate: string;
}

export interface AccountsPageData {
  items: AccountListRow[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
  statusCounts: Record<'All' | AccountStatus, number>;
}

export interface CustomerHistoryStats {
  totalAccounts: number;
  activeAccountsCount: number;
  completedAccountsCount: number;
  defaultedAccountsCount: number;
  lateKistsCount: number;
  averageDaysLate: number;
}

export interface OverdueGroupRow {
  accountId: string;
  accountNo: string;
  customerId: string;
  customerName: string;
  maskedPhone: string;
  productName: string;
  overdueKistsCount: number;
  dueSoonKistsCount: number;
  amount: number;
  overdueAmount: number;
  dueSoonAmount: number;
  daysLate: number;
  nextDueDate: string;
  bucket: 'due_soon' | '1-7' | '8-30' | '30+';
  notes?: string;
}

export interface OverduePageData {
  items: OverdueGroupRow[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
  bucketCounts: {
    all: number;
    due_soon: number;
    '1-7': number;
    '8-30': number;
    '30+': number;
  };
  aiReminderEnabled: boolean;
  aiEnvEnabled: boolean;
}

export interface EarlySettlementQuote {
  remainingBefore: number;
  rebatePercent: number;
  estimatedRemainingMarkup: number;
  rebate: number;
  netSettlement: number;
}

/**
 * Exact early settlement quote matching PATCH /api/admin/accounts/[id].
 */
export function computeEarlySettlementQuote(
  account: Pick<InstallmentAccount, 'balance' | 'totalPayable' | 'terms'>,
  rebatePercent: number
): EarlySettlementQuote {
  const remainingBefore = Math.max(0, account.balance);
  const pct = Number.isFinite(rebatePercent) ? Math.min(100, Math.max(0, rebatePercent)) : 0;
  const estimatedRemainingMarkup = Math.round(
    (account.terms.markup * remainingBefore) / Math.max(1, account.totalPayable)
  );
  const rebate = Math.round((estimatedRemainingMarkup * pct) / 100);
  const netSettlement = Math.max(0, remainingBefore - rebate);

  return {
    remainingBefore,
    rebatePercent: pct,
    estimatedRemainingMarkup,
    rebate,
    netSettlement,
  };
}

/**
 * Computes customer repayment history card stats across all accounts of a customer.
 */
export function computeCustomerHistoryStats(
  accounts: Array<Pick<InstallmentAccount, 'status' | 'kists'>>,
  now: Date = new Date()
): CustomerHistoryStats {
  let activeAccountsCount = 0;
  let completedAccountsCount = 0;
  let defaultedAccountsCount = 0;
  let lateKistsCount = 0;
  let totalDaysLate = 0;

  for (const acc of accounts) {
    if (acc.status === 'Active') activeAccountsCount += 1;
    if (acc.status === 'Completed') completedAccountsCount += 1;
    if (acc.status === 'Defaulted') defaultedAccountsCount += 1;

    for (const k of acc.kists || []) {
      if (k.status === 'Overdue') {
        const days = Math.max(1, computeDaysLate(k.dueDate, now));
        lateKistsCount += 1;
        totalDaysLate += days;
      } else if (k.status === 'Paid' && k.paidAt) {
        const days = computeDaysLate(k.dueDate, new Date(k.paidAt));
        if (days > 0) {
          lateKistsCount += 1;
          totalDaysLate += days;
        }
      }
    }
  }

  return {
    totalAccounts: accounts.length,
    activeAccountsCount,
    completedAccountsCount,
    defaultedAccountsCount,
    lateKistsCount,
    averageDaysLate: lateKistsCount > 0 ? Math.round(totalDaysLate / lateKistsCount) : 0,
  };
}

export function classifyOverdueBucket(
  daysLate: number,
  hasOverdue: boolean,
  hasDueSoon: boolean
): 'due_soon' | '1-7' | '8-30' | '30+' | null {
  if (hasOverdue) {
    if (daysLate >= 31) return '30+';
    if (daysLate >= 8) return '8-30';
    return '1-7';
  }
  if (hasDueSoon) return 'due_soon';
  return null;
}

/**
 * Normalizes a Pakistani mobile number into international digits for wa.me links.
 */
export function normalizePkWhatsAppDigits(rawPhone?: string | null): string {
  const digits = String(rawPhone || '').replace(/\D+/g, '');
  if (!digits) return '';
  if (digits.startsWith('92')) return digits;
  if (digits.startsWith('0') && digits.length === 11) return `92${digits.slice(1)}`;
  return digits;
}

export function buildWhatsAppReminderUrl(phone?: string | null, message?: string): string {
  const digits = normalizePkWhatsAppDigits(phone);
  if (!digits) return '';
  const textParam = message ? `?text=${encodeURIComponent(message)}` : '';
  return `https://wa.me/${digits}${textParam}`;
}

export function buildTelUrl(phone?: string | null): string {
  const digits = String(phone || '').replace(/[^\d+]+/g, '');
  return digits ? `tel:${digits}` : '';
}

export function buildFallbackReminderMessage(input: {
  customerName: string;
  productName: string;
  amount: number;
  dueDate: string;
  daysLate: number;
  paymentAccountsText: string;
  tone: 'friendly' | 'firm' | 'final';
  language: 'roman_urdu' | 'urdu' | 'english';
}): string {
  const amt = formatRs(input.amount);
  const due = formatDatePK(input.dueDate);
  const acctLine = input.paymentAccountsText ? `\nPayment: ${input.paymentAccountsText}` : '';

  if (input.language === 'english') {
    if (input.tone === 'final') {
      return `Assalam-o-Alaikum ${input.customerName}, this is a final polite reminder from Al-Sadie that your installment of ${amt} for ${input.productName} (due ${due}, ${input.daysLate} days overdue) is pending. Please clear it at your earliest or contact the shop.${acctLine}`;
    }
    if (input.tone === 'firm') {
      return `Assalam-o-Alaikum ${input.customerName}, your installment of ${amt} for ${input.productName} due on ${due} is overdue by ${input.daysLate} days. Kindly arrange payment soon.${acctLine}`;
    }
    return `Assalam-o-Alaikum ${input.customerName}, friendly reminder that your installment of ${amt} for ${input.productName} is due on ${due}. Thank you for shopping with Al-Sadie.${acctLine}`;
  }

  if (input.language === 'urdu') {
    if (input.tone === 'final') {
      return `السلام علیکم ${input.customerName}، آپ کی ${input.productName} کی قسط ${amt} (تاریخِ ادائیگی ${due}، ${input.daysLate} دن تاخیر) واجب الادا ہے۔ براہِ کرم جلد ادائیگی فرمائیں یا دکان پر رابطہ کریں۔${acctLine}`;
    }
    if (input.tone === 'firm') {
      return `السلام علیکم ${input.customerName}، آپ کی ${input.productName} کی قسط ${amt} (${due}) کو ${input.daysLate} دن ہو چکے ہیں۔ براہِ کرم ادائیگی کا انتظام فرمائیں۔${acctLine}`;
    }
    return `السلام علیکم ${input.customerName}، یاد دہانی ہے کہ آپ کی ${input.productName} کی قسط ${amt} کی تاریخ ${due} ہے۔ شکریہ۔${acctLine}`;
  }

  // Default: roman_urdu
  if (input.tone === 'final') {
    return `Assalam-o-Alaikum ${input.customerName}, Al-Sadie ki taraf se aakhri adab bhara yaad-dihani paigham hai ke aap ki ${input.productName} ki kist ${amt} (due ${due}, ${input.daysLate} din late) baaqi hai. Meharbani kar ke jald ada karein ya shop par rabta karein.${acctLine}`;
  }
  if (input.tone === 'firm') {
    return `Assalam-o-Alaikum ${input.customerName}, aap ki ${input.productName} ki kist ${amt} jo ${due} ko due thi ab ${input.daysLate} din late ho chuki hai. Meharbani kar ke jald jama karwa dein.${acctLine}`;
  }
  return `Assalam-o-Alaikum ${input.customerName}, yaad-dihani hai ke aap ki ${input.productName} ki kist ${amt} ki due date ${due} hai. Shukriya — Al-Sadie.${acctLine}`;
}

export interface ApplicationDetailViewData {
  application: import('../types/store').InstallmentApplication;
  productPlans: Array<{
    months: number;
    mode: 'percent' | 'fixed';
    advanceMode: 'fixed' | 'flexible';
    markupPercent: number;
    advance?: number;
    kist?: number;
    lastKist?: number;
    totalPayable?: number;
  }>;
  minAdvancePercent: number;
  productMinAdvance?: { type: 'percent' | 'fixed'; value: number };
  aiSummaryEnabled: boolean;
  aiEnvEnabled: boolean;
}

export interface AccountDetailViewData {
  account: InstallmentAccount;
  payments: KistPayment[];
  customerHistory: CustomerHistoryStats;
  earlySettlementRebatePercent: number;
  paymentAccounts: ShopSettings['paymentAccounts'];
  aiReminderEnabled: boolean;
  aiEnvEnabled: boolean;
}

export function getRiskFlagPillClass(severity: RiskFlag['severity']): string {
  if (severity === 'high') return 'status-pill status-pill--danger';
  if (severity === 'warning') return 'status-pill status-pill--warning';
  return 'status-pill status-pill--info';
}

export function getAppStatusPillClass(status: ApplicationStatus): string {
  switch (status) {
    case 'Approved':
    case 'Delivered':
      return 'status-pill status-pill--info';
    case 'Under Review':
    case 'Pending':
      return 'status-pill status-pill--warning';
    case 'Rejected':
    case 'Cancelled':
      return 'status-pill status-pill--danger';
    default:
      return 'status-pill status-pill--neutral';
  }
}

export function getAccountStatusPillClass(status: AccountStatus): string {
  switch (status) {
    case 'Completed':
      return 'status-pill status-pill--info';
    case 'Defaulted':
    case 'Cancelled':
      return 'status-pill status-pill--danger';
    case 'Active':
    default:
      return 'status-pill status-pill--neutral';
  }
}
