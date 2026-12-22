import type { Db, Filter } from 'mongodb';
import { sanitizePaymentForAdmin } from './adminLogic';
import type { PaginationResult } from './adminNav';
import {
  redactSenderForList,
  type CashAccountOption,
  type PaymentDetailViewData,
  type PaymentFlagFilter,
  type PaymentListRow,
  type PaymentsPageData,
} from './adminPaymentsPure';
import { parseDateRange } from './adminReportsPure';
import { getShopSettingsForServer } from './customerStore';
import { collections, stripMongoId } from './db';
import { env } from './env';
import { maskPhone } from './masking';
import type {
  InstallmentAccount,
  KistPayment,
  PaymentMethod,
  PaymentStatus,
} from '../types/store';

if (typeof window !== 'undefined') {
  throw new Error(
    'src/lib/adminPaymentsQueries.ts is server-only and must never be imported in browser code.'
  );
}

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

const VALID_STATUSES: PaymentStatus[] = ['Pending Verification', 'Verified', 'Rejected'];
const VALID_METHODS: PaymentMethod[] = ['JazzCash', 'Easypaisa', 'Bank Transfer', 'Cash', 'Other'];

/**
 * Server-paginated payments queue and history (default 20, max 100).
 * List rows never leak raw proof URLs/base64 or unmasked sender phone numbers.
 */
export async function getPaymentsPage(
  db: Db,
  filters: {
    status?: string | null;
    method?: string | null;
    flag?: string | null;
    q?: string | null;
    from?: string | null;
    to?: string | null;
  } = {},
  pagination: PaginationResult = { limit: 20, page: 1, skip: 0 }
): Promise<PaymentsPageData> {
  const cols = collections(db);
  const query: Filter<KistPayment & { _id: string }> = {};

  const statusInput = (filters.status || '').trim();
  if (statusInput && statusInput !== 'All' && VALID_STATUSES.includes(statusInput as PaymentStatus)) {
    query.status = statusInput as PaymentStatus;
  }

  const methodInput = (filters.method || '').trim();
  if (methodInput && methodInput !== 'All' && VALID_METHODS.includes(methodInput as PaymentMethod)) {
    query.method = methodInput as PaymentMethod;
  }

  const flagInput = (filters.flag || 'all').trim() as PaymentFlagFilter;
  if (flagInput === 'ok' || flagInput === 'review' || flagInput === 'suspicious') {
    query['aiAnalysis.flagLevel'] = flagInput as never;
  } else if (flagInput === 'unchecked') {
    query.aiAnalysis = { $exists: false } as never;
  }

  const range = parseDateRange(filters.from || undefined, filters.to || undefined);
  if (range.fromIso || range.toIso) {
    const cond: Record<string, string> = {};
    if (range.fromIso) cond.$gte = range.fromIso;
    if (range.toIso) cond.$lte = range.toIso;
    query.createdAt = cond as never;
  }

  const q = (filters.q || '').trim().slice(0, 80);
  if (q) {
    const re = new RegExp(escapeRegex(q), 'i');
    query.$or = [
      { receiptNo: re },
      { accountNo: re },
      { customerName: re },
      { productName: re },
      { transactionId: re },
    ] as never;
  }

  const [
    docs,
    total,
    allCount,
    pendingCount,
    verifiedCount,
    rejectedCount,
    interruptedCount,
    settings,
  ] = await Promise.all([
    cols.payments
      .find(query, {
        projection: {
          _id: 1,
          id: 1,
          receiptNo: 1,
          accountId: 1,
          accountNo: 1,
          customerId: 1,
          customerName: 1,
          productName: 1,
          amount: 1,
          method: 1,
          transactionId: 1,
          paidOn: 1,
          senderInfo: 1,
          source: 1,
          status: 1,
          processingStep: 1,
          proofPublicId: 1,
          'aiAnalysis.flagLevel': 1,
          verifiedAt: 1,
          createdAt: 1,
        },
      })
      .sort({ createdAt: -1 })
      .skip(pagination.skip)
      .limit(pagination.limit)
      .toArray(),
    cols.payments.countDocuments(query),
    cols.payments.countDocuments({}),
    cols.payments.countDocuments({ status: 'Pending Verification' }),
    cols.payments.countDocuments({ status: 'Verified' }),
    cols.payments.countDocuments({ status: 'Rejected' }),
    cols.payments.countDocuments({
      status: 'Pending Verification',
      processingStep: { $in: ['claimed', 'account_updated'] },
    }),
    getShopSettingsForServer(db),
  ]);

  const items: PaymentListRow[] = docs.map((doc) => ({
    id: String(doc.id || doc._id),
    ...(doc.receiptNo ? { receiptNo: String(doc.receiptNo) } : {}),
    accountId: String(doc.accountId || ''),
    accountNo: String(doc.accountNo || ''),
    customerId: String(doc.customerId || ''),
    customerName: String(doc.customerName || 'Customer'),
    productName: String(doc.productName || ''),
    amount: Number(doc.amount || 0),
    method: (doc.method || 'Other') as PaymentMethod,
    transactionId: String(doc.transactionId || ''),
    paidOn: String(doc.paidOn || doc.createdAt || ''),
    senderMasked: redactSenderForList(doc.senderInfo),
    source: doc.source === 'cash' ? 'cash' : 'online',
    status: (doc.status || 'Pending Verification') as PaymentStatus,
    ...(doc.processingStep ? { processingStep: doc.processingStep } : {}),
    hasProof: Boolean(doc.proofPublicId),
    ...(doc.aiAnalysis?.flagLevel ? { aiFlagLevel: doc.aiAnalysis.flagLevel } : {}),
    ...(doc.verifiedAt ? { verifiedAt: String(doc.verifiedAt) } : {}),
    createdAt: String(doc.createdAt || ''),
  }));

  return {
    items,
    total,
    page: pagination.page,
    limit: pagination.limit,
    totalPages: Math.max(1, Math.ceil(total / pagination.limit)),
    statusCounts: {
      All: allCount,
      'Pending Verification': pendingCount,
      Verified: verifiedCount,
      Rejected: rejectedCount,
    },
    interruptedCount,
    aiPaymentCheckEnabled: Boolean(settings.ai.enabled && settings.ai.features.paymentCheck),
    aiEnvEnabled: env.aiEnabled,
  };
}

/**
 * Loads a single payment for the owner verification modal or printable receipt,
 * using sanitizePaymentForAdmin() so screenshots use short-lived signed private URLs only.
 */
export async function getPaymentDetailForOwner(
  db: Db,
  id: string
): Promise<PaymentDetailViewData | null> {
  const cols = collections(db);
  const payDoc = await cols.payments.findOne({ _id: id });
  const rawPay = stripMongoId<KistPayment>(payDoc);
  if (!rawPay) return null;

  const [accDoc, customerDoc, settings] = await Promise.all([
    cols.accounts.findOne({ _id: rawPay.accountId }),
    cols.users.findOne(
      { _id: rawPay.customerId },
      { projection: { aiDocCheckConsent: 1 } }
    ),
    getShopSettingsForServer(db),
  ]);

  const rawAcc = stripMongoId<InstallmentAccount>(accDoc);

  return {
    payment: sanitizePaymentForAdmin(rawPay),
    account: rawAcc
      ? {
          id: rawAcc.id,
          accountNo: rawAcc.accountNo,
          customerName: rawAcc.customerName,
          customerPhone: rawAcc.customerPhone,
          productName: rawAcc.productName,
          totalPayable: rawAcc.totalPayable,
          totalPaid: rawAcc.totalPaid,
          balance: rawAcc.balance,
          monthlyKist: rawAcc.terms.kist,
          status: rawAcc.status,
          overdueCount: rawAcc.kists.filter((k) => k.status === 'Overdue').length,
        }
      : null,
    customerAiConsent: Boolean(customerDoc?.aiDocCheckConsent),
    shop: {
      shopName: settings.shopName,
      tagline: settings.tagline,
      address: settings.address,
      city: settings.city,
      phones: settings.phones,
    },
    aiPaymentCheckEnabled: Boolean(settings.ai.enabled && settings.ai.features.paymentCheck),
    aiEnvEnabled: env.aiEnabled,
  };
}

/**
 * Searches Active/Defaulted accounts with remaining balance > 0 for the cash payment entry form.
 */
export async function searchActiveAccountsForCash(
  db: Db,
  q: string
): Promise<CashAccountOption[]> {
  const cols = collections(db);
  const query: Filter<InstallmentAccount & { _id: string }> = {
    status: { $in: ['Active', 'Defaulted'] },
    balance: { $gt: 0 },
  };
  const cleanQ = q.trim().slice(0, 80);
  if (cleanQ) {
    const re = new RegExp(escapeRegex(cleanQ), 'i');
    query.$or = [
      { accountNo: re },
      { customerName: re },
      { customerPhone: re },
      { productName: re },
    ] as never;
  }

  const docs = await cols.accounts
    .find(query, {
      projection: {
        _id: 1,
        id: 1,
        accountNo: 1,
        customerName: 1,
        customerPhone: 1,
        productName: 1,
        balance: 1,
        'terms.kist': 1,
        status: 1,
      },
    })
    .sort({ deliveryDate: -1 })
    .limit(20)
    .toArray();

  return docs.map((d) => ({
    id: String(d.id || d._id),
    accountNo: String(d.accountNo || ''),
    customerName: String(d.customerName || 'Customer'),
    maskedPhone: maskPhone(d.customerPhone),
    productName: String(d.productName || ''),
    balance: Number(d.balance || 0),
    monthlyKist: Number(d.terms?.kist || 0),
    status: (d.status || 'Active') as InstallmentAccount['status'],
  }));
}
