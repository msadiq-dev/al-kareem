import {
  MAX_PENDING_PROOFS_PER_ACCOUNT,
  PAYMENT_OVERPAYMENT_TOLERANCE_PKR,
} from './constants';
import {
  calculateInstallment,
  getEffectiveMinAdvance,
  getProductPlans,
} from './installment';
import type {
  ApplicationDocumentItem,
  CalculatedTerms,
  InAppNotification,
  InstallmentAccount,
  InstallmentApplication,
  KistPayment,
  Product,
  ShopSettings,
  UserRole,
} from '../types/store';

export class DomainValidationError extends Error {
  statusCode: number;
  constructor(message: string, statusCode = 400) {
    super(message);
    this.name = 'DomainValidationError';
    this.statusCode = statusCode;
  }
}

export function isValidCnic13Digits(raw: string): boolean {
  const digits = raw.replace(/\D/g, '');
  return digits.length === 13;
}

export function isValidPkMobile(raw: string): boolean {
  const digits = raw.replace(/\D/g, '');
  return /^03\d{9}$/.test(digits) || /^923\d{9}$/.test(digits);
}

/**
 * Case-insensitive normalized Transaction ID key for duplicate detection.
 * Collapses whitespace and punctuation (e.g. "ep-123 456" === "EP123456").
 */
export function normalizeTransactionIdKey(raw: string): string {
  return raw.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
}

/**
 * Clean uppercase display format for stored Transaction IDs.
 */
export function formatNormalizedTransactionId(raw: string): string {
  return raw.trim().toUpperCase().replace(/\s+/g, '');
}

export function isOwnedByUser(recordOwnerId: string, sessionUserId: string): boolean {
  return Boolean(recordOwnerId && sessionUserId && recordOwnerId === sessionUserId);
}

/**
 * Strict session-scoped authorization check against IDOR.
 * Customers can only access records whose ownerId === sessionUserId.
 */
export function assertCustomerOwnership(
  recordOwnerId: string | undefined | null,
  sessionUserId: string,
  sessionRole: UserRole = 'customer',
  allowAdmin = false
): void {
  if (allowAdmin && sessionRole === 'admin') return;
  if (!recordOwnerId || !sessionUserId || recordOwnerId !== sessionUserId) {
    throw new DomainValidationError('You do not have permission to access this record.', 403);
  }
}

export function filterNotificationsForCustomer(
  notifications: InAppNotification[],
  sessionUserId: string
): InAppNotification[] {
  return notifications.filter((n) => n.userId === sessionUserId);
}

const STRICT_PUBLIC_ID_TAIL_RE = /^[a-zA-Z0-9][a-zA-Z0-9_.-]*$/;
const STRICT_USER_SEGMENT_RE = /^[a-zA-Z0-9_-]+$/;

export function isValidPrivatePublicIdFormat(publicId: string): boolean {
  if (
    !publicId ||
    publicId.includes('..') ||
    publicId.includes('%') ||
    publicId.includes('\\') ||
    publicId.includes('//') ||
    /\s/.test(publicId)
  ) {
    return false;
  }
  return /^al-sadie\/private\/(docs|payments)\/[a-zA-Z0-9_-]+\/[a-zA-Z0-9][a-zA-Z0-9_.-]*$/.test(
    publicId
  );
}

export function isPrivatePublicIdOwnedByUser(
  publicId: string,
  userId: string,
  scope: 'document' | 'payment' | 'any' = 'any'
): boolean {
  if (!isValidPrivatePublicIdFormat(publicId) || !userId || !STRICT_USER_SEGMENT_RE.test(userId)) {
    return false;
  }
  const docPrefix = `al-sadie/private/docs/${userId}/`;
  const payPrefix = `al-sadie/private/payments/${userId}/`;

  if (scope === 'document') {
    if (!publicId.startsWith(docPrefix)) return false;
    return STRICT_PUBLIC_ID_TAIL_RE.test(publicId.slice(docPrefix.length));
  }
  if (scope === 'payment') {
    if (!publicId.startsWith(payPrefix)) return false;
    return STRICT_PUBLIC_ID_TAIL_RE.test(publicId.slice(payPrefix.length));
  }
  if (publicId.startsWith(docPrefix)) {
    return STRICT_PUBLIC_ID_TAIL_RE.test(publicId.slice(docPrefix.length));
  }
  if (publicId.startsWith(payPrefix)) {
    return STRICT_PUBLIC_ID_TAIL_RE.test(publicId.slice(payPrefix.length));
  }
  return false;
}

/**
 * Recalculates installment terms strictly from stored MongoDB product/category/settings data.
 * Rejects inactive products/plans, plans exceeding category limits, and below-minimum advances.
 * Never trusts client-submitted kists, markup, or totals.
 */
export function recalculateValidatedApplicationTerms(input: {
  product: Product | null | undefined;
  categoryMaxMonths?: number;
  settings: Pick<ShopSettings, 'plans' | 'minAdvancePercent'>;
  months: number;
  advance: number;
}): CalculatedTerms {
  const { product, categoryMaxMonths, settings, months, advance } = input;
  if (!product || !product.isActive || !product.installmentAvailable) {
    throw new DomainValidationError('Selected product is not available on installment.', 400);
  }

  if (!Number.isInteger(months) || months < 1 || months > 36) {
    throw new DomainValidationError('Selected installment plan duration is invalid.', 400);
  }

  if (!Number.isFinite(advance) || advance < 0) {
    throw new DomainValidationError('Advance amount must be zero or greater.', 400);
  }

  // Enforce active plans respecting category ceiling when using global plans
  const hasCustomPlans = Array.isArray(product.customPlans) && product.customPlans.length > 0;
  if (!hasCustomPlans && categoryMaxMonths && months > categoryMaxMonths) {
    throw new DomainValidationError(
      `This product category allows a maximum of ${categoryMaxMonths} months.`,
      400
    );
  }

  const activePlans = getProductPlans(product, settings, categoryMaxMonths);
  const chosenPlan = activePlans.find((p) => p.months === months);
  if (!chosenPlan || !chosenPlan.isActive) {
    throw new DomainValidationError('Selected installment plan is not active for this product.', 400);
  }

  const cleanCash = Math.max(1000, Math.round(product.cashPrice));
  const maxAdvanceCap = Math.max(0, cleanCash - 1000);
  const minAdvanceRequired = getEffectiveMinAdvance(cleanCash, product, settings);

  if (chosenPlan.advanceMode === 'fixed') {
    const fixedAdvance =
      typeof chosenPlan.advance === 'number' && Number.isFinite(chosenPlan.advance)
        ? Math.min(maxAdvanceCap, Math.max(0, Math.round(chosenPlan.advance)))
        : minAdvanceRequired;
    if (Math.round(advance) < fixedAdvance) {
      throw new DomainValidationError(
        `Minimum required advance for this fixed plan is Rs. ${fixedAdvance.toLocaleString('en-PK')}.`,
        400
      );
    }
  } else {
    const planBaseMin =
      chosenPlan.mode === 'fixed' && typeof chosenPlan.advance === 'number'
        ? Math.min(minAdvanceRequired, Math.max(0, Math.round(chosenPlan.advance)))
        : minAdvanceRequired;
    if (Math.round(advance) < planBaseMin) {
      throw new DomainValidationError(
        `Advance cannot be below the minimum required Rs. ${planBaseMin.toLocaleString('en-PK')}.`,
        400
      );
    }
    if (Math.round(advance) > maxAdvanceCap) {
      throw new DomainValidationError(
        `Advance cannot exceed Rs. ${maxAdvanceCap.toLocaleString('en-PK')}.`,
        400
      );
    }
  }

  const minPct = product.minAdvancePercent ?? settings.minAdvancePercent;
  try {
    return calculateInstallment(
      product.cashPrice,
      Math.round(advance),
      chosenPlan,
      minPct,
      product.minAdvance
    );
  } catch (err) {
    throw new DomainValidationError(
      err instanceof Error ? err.message : 'Selected installment plan is invalid.',
      400
    );
  }
}

export function computeMaxAllowedPayment(
  account: Pick<InstallmentAccount, 'balance' | 'kists'>,
  tolerance = PAYMENT_OVERPAYMENT_TOLERANCE_PKR
): number {
  const unpaidLateFees = Array.isArray(account.kists)
    ? account.kists.reduce((sum, k) => {
        if (k.status === 'Paid') return sum;
        const alreadyCovered = Math.max(0, k.paidAmount - k.amount);
        return sum + Math.max(0, k.lateFee - alreadyCovered);
      }, 0)
    : 0;
  return Math.max(0, Math.round(account.balance) + Math.round(unpaidLateFees) + Math.max(0, Math.round(tolerance)));
}

export function validateCustomerPaymentSubmission(input: {
  account: InstallmentAccount | null | undefined;
  sessionUserId: string;
  amount: number;
  pendingCount: number;
  tolerance?: number;
}): { maxAllowed: number } {
  const {
    account,
    sessionUserId,
    amount,
    pendingCount,
    tolerance = PAYMENT_OVERPAYMENT_TOLERANCE_PKR,
  } = input;

  if (!account) {
    throw new DomainValidationError('Account not found.', 404);
  }

  assertCustomerOwnership(account.customerId, sessionUserId, 'customer', false);

  if (account.status !== 'Active') {
    throw new DomainValidationError(
      `Online payments can only be submitted for Active accounts (current status: ${account.status}).`,
      400
    );
  }

  if (pendingCount >= MAX_PENDING_PROOFS_PER_ACCOUNT) {
    throw new DomainValidationError(
      `Maximum ${MAX_PENDING_PROOFS_PER_ACCOUNT} pending payment proofs allowed per account at one time.`,
      429
    );
  }

  if (!Number.isInteger(amount) || amount <= 0) {
    throw new DomainValidationError('Payment amount must be a positive whole number.', 400);
  }

  if (account.balance <= 0) {
    throw new DomainValidationError('This installment account has no remaining balance.', 400);
  }

  const maxAllowed = computeMaxAllowedPayment(account, tolerance);
  if (amount > maxAllowed) {
    throw new DomainValidationError(
      `Payment amount (Rs. ${amount.toLocaleString('en-PK')}) exceeds remaining account balance (Rs. ${account.balance.toLocaleString('en-PK')}).`,
      400
    );
  }

  return { maxAllowed };
}

export function sanitizeDocumentForCustomer(
  doc?: ApplicationDocumentItem
): ApplicationDocumentItem | undefined {
  if (!doc) return undefined;
  const rt = doc.resourceType === 'raw' ? 'raw' : 'image';
  const signedUrl = doc.publicId
    ? `/api/me/media?publicId=${encodeURIComponent(doc.publicId)}&resourceType=${rt}&preview=1`
    : undefined;

  return {
    label: String(doc.label || ''),
    fileName: String(doc.fileName || 'not_attached'),
    ...(doc.publicId ? { publicId: String(doc.publicId) } : {}),
    ...(doc.resourceType ? { resourceType: rt } : {}),
    ...(signedUrl ? { signedUrl } : {}),
    ...(doc.aiCheck ? { aiCheck: doc.aiCheck } : {}),
  };
}

export function sanitizeApplicationForCustomer(
  appItem: InstallmentApplication
): InstallmentApplication {
  return {
    id: String(appItem.id),
    applicationNo: String(appItem.applicationNo),
    customerId: String(appItem.customerId),
    productId: String(appItem.productId),
    productSlug: String(appItem.productSlug),
    productName: String(appItem.productName),
    cashPrice: Number(appItem.cashPrice),
    terms: appItem.terms,
    applicant: appItem.applicant,
    guarantors: appItem.guarantors,
    documents: {
      cnicFront: sanitizeDocumentForCustomer(appItem.documents.cnicFront)!,
      cnicBack: sanitizeDocumentForCustomer(appItem.documents.cnicBack)!,
      photo: sanitizeDocumentForCustomer(appItem.documents.photo)!,
      ...(appItem.documents.bill
        ? { bill: sanitizeDocumentForCustomer(appItem.documents.bill) }
        : {}),
      ...(appItem.documents.incomeProof
        ? { incomeProof: sanitizeDocumentForCustomer(appItem.documents.incomeProof) }
        : {}),
      ...(appItem.documents.guarantor1Cnic
        ? { guarantor1Cnic: sanitizeDocumentForCustomer(appItem.documents.guarantor1Cnic) }
        : {}),
      ...(appItem.documents.guarantor2Cnic
        ? { guarantor2Cnic: sanitizeDocumentForCustomer(appItem.documents.guarantor2Cnic) }
        : {}),
    },
    status: appItem.status,
    ...(appItem.adminRemarks ? { adminRemarks: String(appItem.adminRemarks) } : {}),
    ...(appItem.reviewedAt ? { reviewedAt: String(appItem.reviewedAt) } : {}),
    riskFlags: Array.isArray(appItem.riskFlags) ? appItem.riskFlags : [],
    createdAt: String(appItem.createdAt),
  };
}

export function sanitizePaymentForCustomer(payment: KistPayment): KistPayment {
  const rt = payment.proofResourceType === 'raw' ? 'raw' : 'image';
  const proofSignedUrl = payment.proofPublicId
    ? `/api/me/media?publicId=${encodeURIComponent(payment.proofPublicId)}&resourceType=${rt}&preview=1`
    : undefined;

  return {
    id: String(payment.id),
    ...(payment.receiptNo ? { receiptNo: String(payment.receiptNo) } : {}),
    accountId: String(payment.accountId),
    accountNo: String(payment.accountNo),
    customerId: String(payment.customerId),
    customerName: String(payment.customerName),
    productName: String(payment.productName),
    amount: Number(payment.amount),
    method: payment.method,
    transactionId: String(payment.transactionId),
    paidOn: String(payment.paidOn),
    senderInfo: String(payment.senderInfo),
    ...(payment.note ? { note: String(payment.note) } : {}),
    ...(payment.proofFileName ? { proofFileName: String(payment.proofFileName) } : {}),
    ...(payment.proofPublicId ? { proofPublicId: String(payment.proofPublicId) } : {}),
    ...(payment.proofResourceType ? { proofResourceType: rt } : {}),
    ...(proofSignedUrl ? { proofSignedUrl } : {}),
    status: payment.status,
    ...(payment.rejectReason ? { rejectReason: String(payment.rejectReason) } : {}),
    allocations: Array.isArray(payment.allocations) ? payment.allocations : [],
    source: payment.source,
    ...(payment.verifiedAt ? { verifiedAt: String(payment.verifiedAt) } : {}),
    createdAt: String(payment.createdAt),
  };
}
