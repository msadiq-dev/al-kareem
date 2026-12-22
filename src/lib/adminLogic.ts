import { PAYMENT_OVERPAYMENT_TOLERANCE_PKR } from './constants';
import {
  assertCustomerOwnership,
  computeMaxAllowedPayment,
  DomainValidationError,
  recalculateValidatedApplicationTerms,
} from './customerLogic';
import {
  allocatePaymentFIFO,
  calculateInstallment,
  computeDaysLate,
  formatDatePK,
  formatRs,
  generateKistSchedule,
  getEffectiveMinAdvance,
  validatePlanOption,
} from './installment';
import type {
  AccountStatus,
  CalculatedTerms,
  Category,
  InstallmentAccount,
  InstallmentApplication,
  InstallmentPlanOption,
  KistPayment,
  PlanHistoryEntry,
  Product,
  ShopSettings,
  UserProfile,
} from '../types/store';

export function assertAdminUser(user: UserProfile | null | undefined): asserts user is UserProfile {
  if (!user) {
    throw new DomainValidationError('Owner sign-in required for Admin Console.', 401);
  }
  if (user.isBlocked) {
    throw new DomainValidationError('Your account is blocked. Please contact the shop owner.', 403);
  }
  if (user.role !== 'admin') {
    throw new DomainValidationError('Forbidden: Shop Owner (admin) role required.', 403);
  }
}

export function sanitizeUserForAdmin(user: UserProfile): UserProfile {
  return {
    id: String(user.id),
    name: String(user.name),
    phone: String(user.phone),
    role: user.role,
    ...(user.cnic ? { cnic: String(user.cnic) } : {}),
    ...(user.fatherName ? { fatherName: String(user.fatherName) } : {}),
    ...(user.address ? { address: String(user.address) } : {}),
    ...(user.city ? { city: String(user.city) } : {}),
    ...(user.occupation ? { occupation: String(user.occupation) } : {}),
    ...(typeof user.monthlyIncome === 'number' ? { monthlyIncome: user.monthlyIncome } : {}),
    isBlocked: Boolean(user.isBlocked),
    aiDocCheckConsent: Boolean(user.aiDocCheckConsent),
    ...(user.aiDocCheckConsentAt ? { aiDocCheckConsentAt: String(user.aiDocCheckConsentAt) } : {}),
  };
}

export function sanitizeAuditDetail(rawDetail: string): string {
  return String(rawDetail || '')
    .replace(/\b\d{5}-\d{7}-\d\b/g, '[CNIC-REDACTED]')
    .replace(/\b\d{13}\b/g, '[CNIC-REDACTED]')
    .replace(/\b(?:\+?92|0)3\d{2}[-\s]?\d{7}\b/g, '[PHONE-REDACTED]')
    .replace(/https?:\/\/[^\s]+/gi, '[URL-REDACTED]')
    .slice(0, 300);
}

export function sanitizeApplicationForAdmin(
  appItem: InstallmentApplication
): InstallmentApplication {
  const copy = structuredClone(appItem);
  const docKeys = [
    'cnicFront',
    'cnicBack',
    'photo',
    'bill',
    'incomeProof',
    'guarantor1Cnic',
    'guarantor2Cnic',
  ] as const;

  for (const key of docKeys) {
    const doc = copy.documents[key];
    if (!doc) continue;
    delete doc.url;
    delete doc.previewDataUrl;
    if (doc.publicId) {
      const rt = doc.resourceType === 'raw' ? 'raw' : 'image';
      doc.signedUrl = `/api/admin/media?publicId=${encodeURIComponent(doc.publicId)}&resourceType=${rt}`;
    } else {
      delete doc.signedUrl;
    }
  }
  return copy;
}

export function sanitizePaymentForAdmin(pay: KistPayment): KistPayment {
  const copy = structuredClone(pay);
  delete copy.proofUrl;
  delete copy.proofDataUrl;
  if (copy.proofPublicId) {
    const rt = copy.proofResourceType === 'raw' ? 'raw' : 'image';
    copy.proofSignedUrl = `/api/admin/media?publicId=${encodeURIComponent(copy.proofPublicId)}&resourceType=${rt}`;
  } else {
    delete copy.proofSignedUrl;
  }
  return copy;
}

export function normalizeSlug(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
}

function ipv4ToInt(ip: string): number {
  return ip.split('.').reduce((acc, oct) => ((acc << 8) | (Number(oct) & 255)) >>> 0, 0);
}

function isSimpleIpv4(ip: string): boolean {
  const parts = ip.split('.');
  if (parts.length !== 4) return false;
  return parts.every((p) => /^\d{1,3}$/.test(p) && Number(p) >= 0 && Number(p) <= 255);
}

function isSimpleIpv6(ip: string): boolean {
  const bare = ip.split('%')[0];
  return /^[0-9a-f:]+$/i.test(bare) && bare.includes(':');
}

export function isPrivateOrReservedIp(rawIp: string): boolean {
  const ip = rawIp.trim().toLowerCase();
  if (ip.startsWith('::ffff:')) {
    return isPrivateOrReservedIp(ip.slice(7));
  }
  if (isSimpleIpv4(ip)) {
    const n = ipv4ToInt(ip);
    const inCidr = (base: string, maskBits: number) => {
      const mask = maskBits === 0 ? 0 : (~0 << (32 - maskBits)) >>> 0;
      return (n & mask) === (ipv4ToInt(base) & mask);
    };
    return (
      inCidr('0.0.0.0', 8) ||
      inCidr('10.0.0.0', 8) ||
      inCidr('100.64.0.0', 10) ||
      inCidr('127.0.0.0', 8) ||
      inCidr('169.254.0.0', 16) ||
      inCidr('172.16.0.0', 12) ||
      inCidr('192.0.0.0', 24) ||
      inCidr('192.0.2.0', 24) ||
      inCidr('192.168.0.0', 16) ||
      inCidr('198.18.0.0', 15) ||
      inCidr('198.51.100.0', 24) ||
      inCidr('203.0.113.0', 24) ||
      inCidr('224.0.0.0', 4) ||
      inCidr('240.0.0.0', 4)
    );
  }
  if (isSimpleIpv6(ip)) {
    const bare = ip.split('%')[0];
    if (bare === '::' || bare === '::1') return true;
    const firstHextet = Number.parseInt(bare.split(':')[0] || '0', 16);
    if ((firstHextet & 0xfe00) === 0xfc00) return true;
    if ((firstHextet & 0xffc0) === 0xfe80) return true;
    if ((firstHextet & 0xff00) === 0xff00) return true;
    return false;
  }
  return true;
}

export function detectImageMagicMime(buf: Uint8Array): 'image/jpeg' | 'image/png' | 'image/webp' | null {
  if (buf.length < 12) return null;
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return 'image/jpeg';
  }
  if (
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47 &&
    buf[4] === 0x0d &&
    buf[5] === 0x0a &&
    buf[6] === 0x1a &&
    buf[7] === 0x0a
  ) {
    return 'image/png';
  }
  const riff = String.fromCharCode(buf[0], buf[1], buf[2], buf[3]);
  const webp = String.fromCharCode(buf[8], buf[9], buf[10], buf[11]);
  if (riff === 'RIFF' && webp === 'WEBP') {
    return 'image/webp';
  }
  return null;
}

export function validateAndNormalizeProductPlans(
  settings: Pick<ShopSettings, 'minAdvancePercent' | 'plans'>,
  input: {
    cashPrice: number;
    oldPrice?: number | null;
    minAdvance?: { type: 'percent' | 'fixed'; value: number } | null;
    customPlans?: InstallmentPlanOption[];
    installmentAvailable: boolean;
  }
): { ok: true; normalizedPlans?: InstallmentPlanOption[] } | { ok: false; error: string } {
  if (input.minAdvance) {
    if (input.minAdvance.type === 'percent' && input.minAdvance.value > 90) {
      return { ok: false, error: 'Minimum advance percentage cannot exceed 90%.' };
    }
    if (input.minAdvance.type === 'fixed' && input.minAdvance.value >= input.cashPrice) {
      return { ok: false, error: 'Fixed minimum advance must be less than the cash price.' };
    }
  }
  if (!input.customPlans || input.customPlans.length === 0) {
    return { ok: true, normalizedPlans: undefined };
  }

  const defaultAdv = getEffectiveMinAdvance(
    input.cashPrice,
    { minAdvance: input.minAdvance || undefined },
    settings
  );
  const seen = new Set<number>();
  const normalizedPlans: InstallmentPlanOption[] = [];

  for (const row of input.customPlans) {
    if (seen.has(row.months)) {
      return {
        ok: false,
        error: `Duplicate installment duration: ${row.months} months appears more than once.`,
      };
    }
    seen.add(row.months);
    const checked = validatePlanOption(input.cashPrice, row, defaultAdv);
    if (checked.ok === false) {
      return { ok: false, error: checked.error };
    }
    normalizedPlans.push(checked.normalized);
  }

  if (input.installmentAvailable && !normalizedPlans.some((r) => r.isActive)) {
    return {
      ok: false,
      error: 'At least one installment plan must be active when installment is enabled.',
    };
  }

  normalizedPlans.sort((a, b) => a.months - b.months);
  return { ok: true, normalizedPlans };
}

export function snapshotPlanHistory(
  product: Product,
  previousPlans: InstallmentPlanOption[] | undefined,
  actorName: string,
  summary: string
): void {
  const prevList = Array.isArray(previousPlans) ? previousPlans : [];
  const entry: PlanHistoryEntry = {
    id: `ph-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    updatedAt: new Date().toISOString(),
    updatedBy: actorName,
    summary,
    plans: structuredClone(prevList),
  };
  product.planHistory = [entry, ...(product.planHistory || [])].slice(0, 10);
}

/**
 * Abstract store interface allowing payment verification, cash entry, account updates,
 * and application delivery/approval workflows to run atomically against MongoDB transactions
 * AND be tested directly under concurrent Promise.all races in Node unit tests.
 */
export interface AdminWorkflowStore {
  getSettings(): Promise<ShopSettings>;
  getPaymentById(id: string): Promise<KistPayment | null>;
  claimPendingPayment(
    paymentId: string,
    claimSet: Partial<KistPayment>
  ): Promise<KistPayment | null>;
  updatePaymentFields(paymentId: string, setFields: Partial<KistPayment>): Promise<void>;
  allocateReceiptNo(): Promise<string>;
  getAccountById(id: string): Promise<InstallmentAccount | null>;
  updateAccount(accountId: string, setFields: Partial<InstallmentAccount>): Promise<void>;
  insertPaymentIdempotent(payment: KistPayment): Promise<boolean>;
  getApplicationById(id: string): Promise<InstallmentApplication | null>;
  updateApplicationFields(
    appId: string,
    setFields: Partial<InstallmentApplication>
  ): Promise<void>;
  claimApplicationForDelivery(
    appId: string,
    claimSet: Partial<InstallmentApplication>
  ): Promise<InstallmentApplication | null>;
  allocateAccountNo(): Promise<{ seq: number; accountId: string; accountNo: string }>;
  insertAccount(account: InstallmentAccount): Promise<void>;
  getProductById(productId: string): Promise<Product | null>;
  getCategoryBySlug(slug: string): Promise<Category | null>;
  decrementProductStockOnce(productId: string): Promise<boolean>;
  pushNotification(userId: string, title: string, message: string): Promise<void>;
  pushAudit(
    actorName: string,
    action: string,
    entity: string,
    entityId: string,
    detail: string
  ): Promise<void>;
}

/**
 * Idempotent, concurrency-safe, and crash-recoverable payment verification / rejection.
 * Uses a conditional atomic claim (`status === 'Pending Verification'` AND no active `processingStep`)
 * so concurrent requests return 409, AND writes step markers (`claimed` -> `account_updated` -> `completed`)
 * so status is NEVER marked `'Verified'` before allocation & account totals are saved.
 * Interrupted non-transaction runs can be safely retried with `action: 'resume'` without double-crediting.
 */
export async function executeAdminPaymentDecision(
  store: AdminWorkflowStore,
  input: {
    paymentId: string;
    action: 'verify' | 'reject' | 'resume';
    rejectReason?: string;
    actorName: string;
    now?: Date;
  }
): Promise<{ payment: KistPayment; account: InstallmentAccount }> {
  const { paymentId, action, rejectReason, actorName } = input;
  const now = input.now ?? new Date();
  const nowIso = now.toISOString();

  if (action === 'reject' && !rejectReason?.trim()) {
    throw new DomainValidationError('Rejection reason is required.', 400);
  }

  const existingPay = await store.getPaymentById(paymentId);
  if (!existingPay) {
    throw new DomainValidationError('Payment not found.', 404);
  }
  if (existingPay.status !== 'Pending Verification') {
    throw new DomainValidationError(`Payment is already ${existingPay.status}.`, 409);
  }

  const account = await store.getAccountById(existingPay.accountId);
  if (!account) {
    throw new DomainValidationError('Linked installment account not found.', 404);
  }

  const settings = await store.getSettings();

  if (action === 'reject') {
    if (
      existingPay.processingStep === 'claimed' ||
      existingPay.processingStep === 'account_updated'
    ) {
      throw new DomainValidationError(
        'Payment verification is partially complete or in progress. Use resume instead of rejecting.',
        409
      );
    }

    const cleanReason = rejectReason!.trim();
    const claimed = await store.claimPendingPayment(paymentId, {
      status: 'Rejected',
      processingStep: 'completed',
      rejectReason: cleanReason,
    });
    if (!claimed) {
      throw new DomainValidationError('Payment was already processed by another request.', 409);
    }

    const updatedKists = account.kists.map((k) =>
      k.status === 'Pending Verification'
        ? {
            ...k,
            status:
              computeDaysLate(k.dueDate, now) > settings.graceDays
                ? ('Overdue' as const)
                : ('Due' as const),
          }
        : k
    );
    await store.updateAccount(account.id, { kists: updatedKists });
    const updatedAccount: InstallmentAccount = { ...account, kists: updatedKists };
    const updatedPayment: KistPayment = {
      ...claimed,
      status: 'Rejected',
      processingStep: 'completed',
      rejectReason: cleanReason,
    };

    await store.pushNotification(
      account.customerId,
      `Payment Rejected (${claimed.accountNo})`,
      `Your proof for ${formatRs(claimed.amount)} was rejected: ${cleanReason}`
    );
    await store.pushAudit(
      actorName,
      'REJECT_PAYMENT',
      'Payment',
      claimed.id,
      `Rejected ${formatRs(claimed.amount)} on ${account.accountNo}: ${cleanReason}`
    );

    return { payment: updatedPayment, account: updatedAccount };
  }

  // Resume path: completes an interrupted non-transaction verification without double-crediting.
  let workingPayment: KistPayment;
  if (action === 'resume') {
    if (
      existingPay.processingStep !== 'claimed' &&
      existingPay.processingStep !== 'account_updated'
    ) {
      throw new DomainValidationError(
        'Payment does not have a pending interrupted verification to resume.',
        400
      );
    }
    workingPayment = existingPay;
  } else {
    // Verify branch: fail with 409 if already claimed or processed by another request.
    if (existingPay.processingStep) {
      throw new DomainValidationError(
        'Payment verification is already in progress. Retry with resume if interrupted.',
        409
      );
    }
    const receiptNo = existingPay.receiptNo || (await store.allocateReceiptNo());
    const { allocations } = allocatePaymentFIFO(
      account.kists,
      existingPay.amount,
      nowIso
    );

    // Step 1: Claim payment while keeping status = 'Pending Verification' until account totals succeed.
    const claimed = await store.claimPendingPayment(paymentId, {
      processingStep: 'claimed',
      processingStartedAt: nowIso,
      allocations,
      receiptNo,
      verifiedAt: nowIso,
    });
    if (!claimed) {
      throw new DomainValidationError('Payment was already verified, rejected, or claimed.', 409);
    }
    workingPayment = claimed;
  }

  const finalReceiptNo = workingPayment.receiptNo || (await store.allocateReceiptNo());
  const finalVerifiedAt = workingPayment.verifiedAt || nowIso;

  // Step 2: Idempotently update account kists, totalPaid, balance, and status once per paymentId.
  const alreadyApplied =
    Array.isArray(account.appliedPaymentIds) &&
    account.appliedPaymentIds.includes(workingPayment.id);

  let updatedAccount: InstallmentAccount = account;
  let finalAllocations = workingPayment.allocations || [];

  if (!alreadyApplied && workingPayment.processingStep !== 'account_updated') {
    const allocated = allocatePaymentFIFO(
      account.kists,
      workingPayment.amount,
      finalVerifiedAt
    );
    finalAllocations = allocated.allocations;

    const nextTotalPaid = account.totalPaid + workingPayment.amount;
    const nextBalance = Math.max(0, account.totalPayable - nextTotalPaid);
    const allPaid = allocated.updatedKists.every((k) => k.status === 'Paid');
    const nextStatus: AccountStatus =
      nextBalance === 0 || allPaid ? 'Completed' : account.status;
    const nextAppliedIds = [...(account.appliedPaymentIds || []), workingPayment.id];

    await store.updateAccount(account.id, {
      kists: allocated.updatedKists,
      totalPaid: nextTotalPaid,
      balance: nextBalance,
      status: nextStatus,
      appliedPaymentIds: nextAppliedIds,
    });

    updatedAccount = {
      ...account,
      kists: allocated.updatedKists,
      totalPaid: nextTotalPaid,
      balance: nextBalance,
      status: nextStatus,
      appliedPaymentIds: nextAppliedIds,
    };

    await store.updatePaymentFields(workingPayment.id, {
      processingStep: 'account_updated',
      allocations: finalAllocations,
      receiptNo: finalReceiptNo,
      verifiedAt: finalVerifiedAt,
    });
  } else if (workingPayment.processingStep === 'claimed') {
    // Account already contains paymentId; advance step cleanly without re-adding totalPaid.
    await store.updatePaymentFields(workingPayment.id, {
      processingStep: 'account_updated',
      receiptNo: finalReceiptNo,
      verifiedAt: finalVerifiedAt,
    });
  }

  // Step 3: Only after account allocation & balance update succeed, mark payment Verified.
  await store.updatePaymentFields(workingPayment.id, {
    status: 'Verified',
    processingStep: 'completed',
    allocations: finalAllocations,
    receiptNo: finalReceiptNo,
    verifiedAt: finalVerifiedAt,
  });

  const updatedPayment: KistPayment = {
    ...workingPayment,
    status: 'Verified',
    processingStep: 'completed',
    allocations: finalAllocations,
    receiptNo: finalReceiptNo,
    verifiedAt: finalVerifiedAt,
  };

  await store.pushNotification(
    account.customerId,
    `Payment Verified — Receipt ${finalReceiptNo}`,
    `${formatRs(workingPayment.amount)} received for ${account.accountNo}. Remaining balance: ${formatRs(updatedAccount.balance)}.`
  );
  await store.pushAudit(
    actorName,
    action === 'resume' ? 'RESUME_VERIFY_PAYMENT' : 'VERIFY_PAYMENT',
    'Payment',
    finalReceiptNo,
    `Verified ${formatRs(workingPayment.amount)} (${workingPayment.method}) on ${account.accountNo}.`
  );

  return { payment: updatedPayment, account: updatedAccount };
}

export async function executeAdminCashPayment(
  store: AdminWorkflowStore,
  input: {
    accountId: string;
    amount: number;
    paidOn?: string;
    note?: string;
    actorName: string;
    now?: Date;
  }
): Promise<{ payment: KistPayment; account: InstallmentAccount }> {
  const now = input.now ?? new Date();
  const nowIso = now.toISOString();

  if (!Number.isInteger(input.amount) || input.amount <= 0) {
    throw new DomainValidationError('Cash payment amount must be a positive whole number.', 400);
  }

  let paidOnIso = nowIso;
  if (input.paidOn && input.paidOn.trim()) {
    const parsedDate = new Date(input.paidOn);
    if (Number.isNaN(parsedDate.getTime())) {
      throw new DomainValidationError('Invalid payment date.', 400);
    }
    if (parsedDate.getTime() > now.getTime() + 24 * 60 * 60 * 1000) {
      throw new DomainValidationError('Payment date cannot be in the future.', 400);
    }
    paidOnIso = parsedDate.toISOString();
  }

  const account = await store.getAccountById(input.accountId);
  if (!account) {
    throw new DomainValidationError('Account not found.', 404);
  }
  if (account.status !== 'Active' && account.status !== 'Defaulted') {
    throw new DomainValidationError(
      `Cash payment cannot be recorded on a ${account.status} account.`,
      400
    );
  }
  if (account.balance <= 0) {
    throw new DomainValidationError('This account has no remaining balance.', 400);
  }

  const maxAllowed = computeMaxAllowedPayment(account, PAYMENT_OVERPAYMENT_TOLERANCE_PKR);
  if (input.amount > maxAllowed) {
    throw new DomainValidationError(
      `Cash amount (${formatRs(input.amount)}) exceeds remaining balance (${formatRs(account.balance)}).`,
      400
    );
  }

  const { updatedKists, allocations } = allocatePaymentFIFO(account.kists, input.amount, nowIso);
  const nextTotalPaid = account.totalPaid + input.amount;
  const nextBalance = Math.max(0, account.totalPayable - nextTotalPaid);
  const nextStatus: AccountStatus =
    nextBalance === 0 || updatedKists.every((k) => k.status === 'Paid')
      ? 'Completed'
      : 'Active';

  const receiptNo = await store.allocateReceiptNo();
  const payment: KistPayment = {
    id: `pay-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    receiptNo,
    accountId: account.id,
    accountNo: account.accountNo,
    customerId: account.customerId,
    customerName: account.customerName,
    productName: account.productName,
    amount: input.amount,
    method: 'Cash',
    transactionId: `CASH-${Date.now().toString().slice(-6)}`,
    paidOn: paidOnIso,
    senderInfo: 'Paid at shop counter',
    note: input.note?.trim() || 'Paid at shop counter',
    status: 'Verified',
    allocations,
    source: 'cash',
    verifiedAt: nowIso,
    createdAt: nowIso,
  };

  await store.insertPaymentIdempotent(payment);
  await store.updateAccount(account.id, {
    kists: updatedKists,
    totalPaid: nextTotalPaid,
    balance: nextBalance,
    status: nextStatus,
  });

  const updatedAccount: InstallmentAccount = {
    ...account,
    kists: updatedKists,
    totalPaid: nextTotalPaid,
    balance: nextBalance,
    status: nextStatus,
  };

  await store.pushNotification(
    account.customerId,
    `Cash Receipt ${receiptNo}`,
    `Recorded ${formatRs(payment.amount)} cash payment for ${account.accountNo}. Remaining balance: ${formatRs(nextBalance)}.`
  );
  await store.pushAudit(
    input.actorName,
    'RECORD_CASH_PAYMENT',
    'Payment',
    receiptNo,
    `Recorded ${formatRs(payment.amount)} on ${account.accountNo}.`
  );

  return { payment, account: updatedAccount };
}

/**
 * Handles approve (with server-recalculated final terms), under_review, reject,
 * and atomic idempotent deliver (creates account, kist schedule, single advance receipt,
 * and decrements product stock once only).
 */
export async function executeAdminApplicationDecision(
  store: AdminWorkflowStore,
  input: {
    applicationId: string;
    action: 'under_review' | 'approve' | 'reject' | 'deliver';
    remarks?: string;
    finalAdvance?: number;
    finalMonths?: number;
    actorName: string;
    now?: Date;
  }
): Promise<{
  application: InstallmentApplication;
  account?: InstallmentAccount;
  advancePayment?: KistPayment;
  stockDecremented?: boolean;
}> {
  const { applicationId, action, remarks, finalAdvance, finalMonths, actorName } = input;
  const now = input.now ?? new Date();
  const nowIso = now.toISOString();

  const application = await store.getApplicationById(applicationId);
  if (!application) {
    throw new DomainValidationError('Application not found.', 404);
  }

  if (action === 'under_review') {
    if (application.status === 'Delivered' || application.status === 'Cancelled') {
      throw new DomainValidationError(`Cannot mark ${application.status} application as Under Review.`, 400);
    }
    const adminRemarks =
      remarks?.trim() || 'Documents and guarantors are under verification call.';
    await store.updateApplicationFields(application.id, {
      status: 'Under Review',
      adminRemarks,
      reviewedAt: nowIso,
    });
    const updated: InstallmentApplication = {
      ...application,
      status: 'Under Review',
      adminRemarks,
      reviewedAt: nowIso,
    };
    await store.pushNotification(
      application.customerId,
      `Application Under Review (${application.applicationNo})`,
      `Our team is reviewing your documents for ${application.productName}.`
    );
    await store.pushAudit(
      actorName,
      'REVIEW_APPLICATION',
      'Application',
      application.applicationNo,
      adminRemarks
    );
    return { application: updated };
  }

  if (action === 'reject') {
    if (application.status === 'Delivered') {
      throw new DomainValidationError('Cannot reject an already Delivered application.', 400);
    }
    if (!remarks?.trim()) {
      throw new DomainValidationError('Rejection remarks are required.', 400);
    }
    const adminRemarks = remarks.trim();
    await store.updateApplicationFields(application.id, {
      status: 'Rejected',
      adminRemarks,
      reviewedAt: nowIso,
    });
    const updated: InstallmentApplication = {
      ...application,
      status: 'Rejected',
      adminRemarks,
      reviewedAt: nowIso,
    };
    await store.pushNotification(
      application.customerId,
      `Application Rejected (${application.applicationNo})`,
      `Remarks: ${adminRemarks}`
    );
    await store.pushAudit(
      actorName,
      'REJECT_APPLICATION',
      'Application',
      application.applicationNo,
      adminRemarks
    );
    return { application: updated };
  }

  if (action === 'approve') {
    if (application.status === 'Delivered') {
      throw new DomainValidationError('Application is already Delivered.', 400);
    }
    let nextTerms: CalculatedTerms = application.terms;
    if (finalAdvance !== undefined || finalMonths !== undefined) {
      const targetAdvance =
        typeof finalAdvance === 'number' && Number.isFinite(finalAdvance)
          ? Math.round(finalAdvance)
          : application.terms.advance;
      const targetMonths =
        typeof finalMonths === 'number' && Number.isInteger(finalMonths)
          ? finalMonths
          : application.terms.months;

      const [linkedProduct, settings] = await Promise.all([
        store.getProductById(application.productId),
        store.getSettings(),
      ]);
      const linkedCategory = linkedProduct
        ? await store.getCategoryBySlug(linkedProduct.categorySlug)
        : null;

      if (linkedProduct && linkedProduct.isActive && linkedProduct.installmentAvailable) {
        nextTerms = recalculateValidatedApplicationTerms({
          product: { ...linkedProduct, cashPrice: application.cashPrice },
          categoryMaxMonths: linkedCategory?.maxInstallmentMonths,
          settings,
          months: targetMonths,
          advance: targetAdvance,
        });
      } else {
        const fallbackPlan: InstallmentPlanOption = settings.plans.find(
          (p) => p.months === targetMonths
        ) || {
          months: targetMonths,
          mode: application.terms.mode || 'percent',
          advanceMode: application.terms.advanceMode || 'flexible',
          markupPercent: application.terms.markupPercent,
          isActive: true,
        };
        const minPct = linkedProduct?.minAdvancePercent ?? settings.minAdvancePercent;
        nextTerms = calculateInstallment(
          application.cashPrice,
          targetAdvance,
          fallbackPlan,
          minPct,
          linkedProduct?.minAdvance
        );
      }
    }

    const adminRemarks = remarks?.trim() || 'Approved for advance payment & handover.';
    await store.updateApplicationFields(application.id, {
      terms: nextTerms,
      status: 'Approved',
      adminRemarks,
      reviewedAt: nowIso,
    });
    const updated: InstallmentApplication = {
      ...application,
      terms: nextTerms,
      status: 'Approved',
      adminRemarks,
      reviewedAt: nowIso,
    };
    await store.pushNotification(
      application.customerId,
      `Application Approved (${application.applicationNo})`,
      `Your ${application.productName} plan is approved (${formatRs(nextTerms.advance)} advance). Visit showroom for handover.`
    );
    await store.pushAudit(
      actorName,
      'APPROVE_APPLICATION',
      'Application',
      application.applicationNo,
      adminRemarks
    );
    return { application: updated };
  }

  // DELIVER branch: atomic claim + create account once + create advance payment receipt once + decrement stock once
  if (application.status === 'Delivered') {
    throw new DomainValidationError('Application is already marked Delivered.', 409);
  }
  if (application.status === 'Rejected' || application.status === 'Cancelled') {
    throw new DomainValidationError(`Cannot deliver a ${application.status} application.`, 400);
  }

  const adminRemarks = remarks?.trim() || application.adminRemarks || 'Item delivered.';
  const claimed = await store.claimApplicationForDelivery(application.id, {
    status: 'Delivered',
    adminRemarks,
    reviewedAt: nowIso,
  });
  if (!claimed) {
    throw new DomainValidationError('Application was already marked Delivered.', 409);
  }

  const { accountId, accountNo } = await store.allocateAccountNo();
  const firstDue = new Date(now);
  firstDue.setDate(firstDue.getDate() + 30);

  const kists = generateKistSchedule(accountId, claimed.terms, firstDue.toISOString());
  const account: InstallmentAccount = {
    id: accountId,
    accountNo,
    applicationId: claimed.id,
    customerId: claimed.customerId,
    customerName: claimed.applicant.fullName,
    customerPhone: claimed.applicant.mobile,
    productName: claimed.productName,
    productSlug: claimed.productSlug,
    terms: claimed.terms,
    deliveryDate: nowIso,
    firstDueDate: firstDue.toISOString(),
    totalPayable: claimed.terms.totalPayable,
    totalPaid: 0,
    balance: claimed.terms.totalPayable,
    status: 'Active',
    kists,
  };

  await store.insertAccount(account);

  let advancePayment: KistPayment | undefined;
  if (claimed.terms.advance > 0) {
    const receiptNo = await store.allocateReceiptNo();
    const advPay: KistPayment = {
      id: `pay-adv-${claimed.id}`,
      receiptNo,
      accountId: account.id,
      accountNo: account.accountNo,
      customerId: claimed.customerId,
      customerName: claimed.applicant.fullName,
      productName: claimed.productName,
      amount: claimed.terms.advance,
      method: 'Cash',
      transactionId: `ADV-${claimed.applicationNo}`,
      paidOn: nowIso,
      senderInfo: 'Down payment on handover',
      note: 'Advance / Down payment on handover',
      status: 'Verified',
      allocations: [],
      source: 'cash',
      verifiedAt: nowIso,
      createdAt: nowIso,
    };
    await store.insertPaymentIdempotent(advPay);
    advancePayment = advPay;
  }

  const stockDecremented = await store.decrementProductStockOnce(claimed.productId);

  const deliveredApp: InstallmentApplication = {
    ...claimed,
    status: 'Delivered',
    adminRemarks,
    reviewedAt: nowIso,
  };

  await store.pushNotification(
    claimed.customerId,
    `Item Delivered — Account ${accountNo}`,
    `${claimed.productName} handed over. First kist of ${formatRs(kists[0]?.amount || claimed.terms.kist)} is due ${formatDatePK(firstDue)}.`
  );
  await store.pushAudit(
    actorName,
    'DELIVER_APPLICATION',
    'Account',
    accountNo,
    `Delivered ${claimed.productName} (${claimed.terms.months}m schedule${
      advancePayment ? `, advance receipt ${advancePayment.receiptNo}` : ''
    }${stockDecremented ? ', stock -1' : ''}).`
  );

  return {
    application: deliveredApp,
    account,
    advancePayment,
    stockDecremented,
  };
}

/**
 * Validates account status transitions, specifically enforcing balance === 0 before Completed.
 */
export function validateAdminAccountStatusChange(
  account: Pick<InstallmentAccount, 'status' | 'balance'>,
  nextStatus: AccountStatus
): void {
  if (nextStatus === 'Completed' && Math.round(account.balance) > 0) {
    throw new DomainValidationError(
      `Cannot mark account Completed while Rs. ${Math.round(account.balance).toLocaleString('en-PK')} balance remains unpaid. Record settlement first.`,
      400
    );
  }
}

export function assertAccountNotesValue(rawNotes: string): string {
  const cleaned = rawNotes.trim();
  if (cleaned.length > 1000) {
    throw new DomainValidationError('Account notes cannot exceed 1000 characters.', 400);
  }
  return cleaned;
}

export function assertCustomerOwnershipNotAdminBypass(
  customerId: string,
  targetCustomerId: string
): void {
  assertCustomerOwnership(customerId, targetCustomerId, 'customer', false);
}
