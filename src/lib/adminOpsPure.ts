import type {
  AdminAiDetails,
  AiLogEntry,
  InboxMessage,
  ShopSettings,
  UserRole,
} from '../types/store';

export interface CustomerAnonymiseEligibility {
  eligible: boolean;
  reasons: string[];
}

export interface CustomerListRow {
  id: string;
  name: string;
  maskedPhone: string;
  maskedCnic: string;
  role: UserRole;
  city?: string;
  isBlocked: boolean;
  aiDocCheckConsent: boolean;
  activeBalanceAccounts: number;
  defaultedBalanceAccounts: number;
  totalOutstandingBalance: number;
  pendingPaymentsCount: number;
  totalAccountsCount: number;
  anonymiseEligibility: CustomerAnonymiseEligibility;
}

export interface CustomersPageData {
  items: CustomerListRow[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
  counts: {
    all: number;
    active: number;
    blocked: number;
  };
}

export interface InboxListRow {
  id: string;
  type: 'message' | 'cash_order';
  name: string;
  maskedPhone: string;
  phone: string;
  city?: string;
  address?: string;
  productName?: string;
  amount?: number;
  message: string;
  isRead: boolean;
  isSpam: boolean;
  aiTriage?: InboxMessage['aiTriage'];
  createdAt: string;
}

export interface InboxPageData {
  type: 'message' | 'cash_order';
  items: InboxListRow[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
  counts: {
    all: number;
    unread: number;
    spam: number;
  };
}

export interface AdminAiPageData {
  settings: ShopSettings;
  aiDetails: AdminAiDetails;
  aiStatusBadge: 'On' | 'Off' | 'Error';
  lastTestResult?: {
    status: 'ok' | 'error';
    createdAt: string;
    durationMs: number;
    errorMessage?: string;
  } | null;
  usageToday: {
    requests: number;
    errors: number;
    estimatedCostUsd: number;
  };
  monthCostUsd: number;
  recentLogs: {
    items: AiLogEntry[];
    total: number;
    page: number;
    limit: number;
    totalPages: number;
  };
}

/**
 * Shared eligibility check for customer personal-data anonymisation/deletion.
 * Blocks deletion when the customer still has any Active or Defaulted account
 * with an unpaid balance (> 0) OR any payment awaiting verification.
 */
export function evaluateCustomerAnonymiseEligibility(input: {
  activeBalanceAccounts: number;
  defaultedBalanceAccounts: number;
  pendingPaymentsCount: number;
}): CustomerAnonymiseEligibility {
  const reasons: string[] = [];

  if (input.activeBalanceAccounts > 0) {
    reasons.push(
      `Customer has ${input.activeBalanceAccounts} active account${input.activeBalanceAccounts === 1 ? '' : 's'} with unpaid balance.`
    );
  }
  if (input.defaultedBalanceAccounts > 0) {
    reasons.push(
      `Customer has ${input.defaultedBalanceAccounts} defaulted account${input.defaultedBalanceAccounts === 1 ? '' : 's'} with unpaid balance.`
    );
  }
  if (input.pendingPaymentsCount > 0) {
    reasons.push(
      `Customer has ${input.pendingPaymentsCount} payment${input.pendingPaymentsCount === 1 ? '' : 's'} pending verification.`
    );
  }

  return {
    eligible: reasons.length === 0,
    reasons,
  };
}

/**
 * Single shared helper for AI status across Admin Dashboard and Admin AI details.
 * Returns "Off" when AI is disabled by shop settings or env.
 * Returns "Error" only after a real failed AI call within 24h while AI is enabled.
 */
export function formatAiStatusBadge(input: {
  aiEnabled: boolean;
  envEnabled: boolean;
  apiKeyConfigured?: boolean;
  latestLogStatus?: string | null;
  latestLogCreatedAt?: string | null;
  nowMs?: number;
}): 'On' | 'Off' | 'Error' {
  if (!input.aiEnabled || !input.envEnabled) return 'Off';

  if (input.latestLogStatus === 'error' && input.latestLogCreatedAt) {
    const parsed = Date.parse(input.latestLogCreatedAt);
    const now = input.nowMs ?? Date.now();
    const twentyFourHoursMs = 24 * 60 * 60 * 1000;
    if (Number.isFinite(parsed) && now - parsed <= twentyFourHoursMs) {
      return 'Error';
    }
  }

  return 'On';
}

export function buildManualWhatsAppHref(phone: string, text: string): string | null {
  const digits = String(phone || '').replace(/\D/g, '');
  if (!digits) return null;
  let intl = digits;
  if (digits.startsWith('0')) {
    intl = `92${digits.slice(1)}`;
  } else if (digits.length === 10 && digits.startsWith('3')) {
    intl = `92${digits}`;
  }
  const encoded = encodeURIComponent(text || '');
  return `https://wa.me/${intl}${encoded ? `?text=${encoded}` : ''}`;
}
