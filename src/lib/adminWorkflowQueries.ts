import type { Db, Filter } from 'mongodb';
import { sanitizeApplicationForAdmin, sanitizePaymentForAdmin } from './adminLogic';
import type { PaginationResult } from './adminNav';
import { parseDateRange } from './adminReportsPure';
import {
  classifyOverdueBucket,
  computeCustomerHistoryStats,
  type AccountDetailViewData,
  type AccountListRow,
  type AccountsPageData,
  type ApplicationDetailViewData,
  type ApplicationListRow,
  type ApplicationsPageData,
  type OverdueBucket,
  type OverdueGroupRow,
  type OverduePageData,
} from './adminWorkflowPure';
import { getShopSettingsForServer } from './customerStore';
import { collections, stripMongoId } from './db';
import { env } from './env';
import { computeDaysLate } from './installment';
import { maskCnic, maskPhone } from './masking';
import type {
  AccountStatus,
  ApplicationStatus,
  InstallmentAccount,
  InstallmentApplication,
  KistPayment,
  Product,
  RiskFlag,
} from '../types/store';

if (typeof window !== 'undefined') {
  throw new Error(
    'src/lib/adminWorkflowQueries.ts is server-only and must never be imported in browser code.'
  );
}

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

const APPLICATION_STATUSES: ApplicationStatus[] = [
  'Pending',
  'Under Review',
  'Approved',
  'Rejected',
  'Delivered',
  'Cancelled',
];

const ACCOUNT_STATUSES: AccountStatus[] = ['Active', 'Completed', 'Defaulted', 'Cancelled'];

/**
 * Server-paginated applications list (default 20, max 100) with status counts,
 * MongoDB search/date filters, and masked phone & CNIC in list rows.
 */
export async function getApplicationsPage(
  db: Db,
  filters: {
    status?: string | null;
    q?: string | null;
    from?: string | null;
    to?: string | null;
  } = {},
  pagination: PaginationResult = { limit: 20, page: 1, skip: 0 }
): Promise<ApplicationsPageData> {
  const cols = collections(db);
  const query: Filter<InstallmentApplication & { _id: string }> = {};

  const statusInput = (filters.status || '').trim();
  if (statusInput && statusInput !== 'All' && APPLICATION_STATUSES.includes(statusInput as ApplicationStatus)) {
    query.status = statusInput as ApplicationStatus;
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
      { applicationNo: re },
      { 'applicant.fullName': re },
      { 'applicant.mobile': re },
      { productName: re },
    ] as never;
  }

  const [docs, total, allCount, ...perStatusCounts] = await Promise.all([
    cols.applications
      .find(query, {
        projection: {
          _id: 1,
          id: 1,
          applicationNo: 1,
          'applicant.fullName': 1,
          'applicant.mobile': 1,
          'applicant.cnic': 1,
          productName: 1,
          cashPrice: 1,
          'terms.advance': 1,
          'terms.months': 1,
          'terms.kist': 1,
          status: 1,
          riskFlags: 1,
          createdAt: 1,
        },
      })
      .sort({ createdAt: -1 })
      .skip(pagination.skip)
      .limit(pagination.limit)
      .toArray(),
    cols.applications.countDocuments(query),
    cols.applications.countDocuments({}),
    ...APPLICATION_STATUSES.map((st) => cols.applications.countDocuments({ status: st })),
  ]);

  const statusCounts: Record<'All' | ApplicationStatus, number> = {
    All: allCount,
    Pending: 0,
    'Under Review': 0,
    Approved: 0,
    Rejected: 0,
    Delivered: 0,
    Cancelled: 0,
  };
  APPLICATION_STATUSES.forEach((st, idx) => {
    statusCounts[st] = perStatusCounts[idx] || 0;
  });

  const items: ApplicationListRow[] = docs.map((doc) => {
    const flags = Array.isArray(doc.riskFlags) ? (doc.riskFlags as RiskFlag[]) : [];
    return {
      id: String(doc.id || doc._id),
      applicationNo: String(doc.applicationNo || ''),
      applicantName: String(doc.applicant?.fullName || 'Customer'),
      maskedPhone: maskPhone(doc.applicant?.mobile),
      maskedCnic: maskCnic(doc.applicant?.cnic),
      productName: String(doc.productName || ''),
      cashPrice: Number(doc.cashPrice || 0),
      advance: Number(doc.terms?.advance || 0),
      months: Number(doc.terms?.months || 0),
      monthlyKist: Number(doc.terms?.kist || 0),
      status: (doc.status || 'Pending') as ApplicationStatus,
      riskFlagsCount: flags.length,
      highRiskCount: flags.filter((f) => f.severity === 'high').length,
      createdAt: String(doc.createdAt || ''),
    };
  });

  return {
    items,
    total,
    page: pagination.page,
    limit: pagination.limit,
    totalPages: Math.max(1, Math.ceil(total / pagination.limit)),
    statusCounts,
  };
}

/**
 * Full owner detail view for a single application with signed private document URLs.
 */
export async function getApplicationDetailForOwner(
  db: Db,
  id: string
): Promise<ApplicationDetailViewData | null> {
  const cols = collections(db);
  const appDoc = await cols.applications.findOne({ _id: id });
  const rawApp = stripMongoId<InstallmentApplication>(appDoc);
  if (!rawApp) return null;

  const [settings, productDoc] = await Promise.all([
    getShopSettingsForServer(db),
    cols.products.findOne({ _id: rawApp.productId }),
  ]);
  const product = stripMongoId<Product>(productDoc);

  const sourcePlans =
    product?.customPlans && product.customPlans.length > 0
      ? product.customPlans.filter((p) => p.isActive)
      : settings.plans.filter((p) => p.isActive);

  const productPlans = sourcePlans.map((p) => ({
    months: p.months,
    mode: p.mode || ('percent' as const),
    advanceMode: p.advanceMode || ('flexible' as const),
    markupPercent: p.markupPercent,
    ...(typeof p.advance === 'number' ? { advance: p.advance } : {}),
    ...(typeof p.kist === 'number' ? { kist: p.kist } : {}),
    ...(typeof p.lastKist === 'number' ? { lastKist: p.lastKist } : {}),
    ...(typeof p.totalPayable === 'number' ? { totalPayable: p.totalPayable } : {}),
  }));

  return {
    application: sanitizeApplicationForAdmin(rawApp),
    productPlans,
    minAdvancePercent: product?.minAdvancePercent ?? settings.minAdvancePercent,
    ...(product?.minAdvance ? { productMinAdvance: product.minAdvance } : {}),
    aiSummaryEnabled: Boolean(settings.ai.enabled && settings.ai.features.applicationSummary),
    aiEnvEnabled: env.aiEnabled,
  };
}

/**
 * Server-paginated accounts list (default 20, max 100) with masked phone numbers.
 */
export async function getAccountsPage(
  db: Db,
  filters: {
    status?: string | null;
    q?: string | null;
  } = {},
  pagination: PaginationResult = { limit: 20, page: 1, skip: 0 },
  now: Date = new Date()
): Promise<AccountsPageData> {
  const cols = collections(db);
  const query: Filter<InstallmentAccount & { _id: string }> = {};

  const statusInput = (filters.status || '').trim();
  if (statusInput && statusInput !== 'All' && ACCOUNT_STATUSES.includes(statusInput as AccountStatus)) {
    query.status = statusInput as AccountStatus;
  }

  const q = (filters.q || '').trim().slice(0, 80);
  if (q) {
    const re = new RegExp(escapeRegex(q), 'i');
    query.$or = [
      { accountNo: re },
      { customerName: re },
      { customerPhone: re },
      { productName: re },
    ] as never;
  }

  const [docs, total, allCount, ...perStatusCounts] = await Promise.all([
    cols.accounts
      .find(query, {
        projection: {
          _id: 1,
          id: 1,
          accountNo: 1,
          customerId: 1,
          customerName: 1,
          customerPhone: 1,
          productName: 1,
          'terms.months': 1,
          totalPayable: 1,
          totalPaid: 1,
          balance: 1,
          status: 1,
          deliveryDate: 1,
          'kists.status': 1,
          'kists.dueDate': 1,
        },
      })
      .sort({ deliveryDate: -1 })
      .skip(pagination.skip)
      .limit(pagination.limit)
      .toArray(),
    cols.accounts.countDocuments(query),
    cols.accounts.countDocuments({}),
    ...ACCOUNT_STATUSES.map((st) => cols.accounts.countDocuments({ status: st })),
  ]);

  const statusCounts: Record<'All' | AccountStatus, number> = {
    All: allCount,
    Active: 0,
    Completed: 0,
    Defaulted: 0,
    Cancelled: 0,
  };
  ACCOUNT_STATUSES.forEach((st, idx) => {
    statusCounts[st] = perStatusCounts[idx] || 0;
  });

  const items: AccountListRow[] = docs.map((doc) => {
    const kists = Array.isArray(doc.kists) ? doc.kists : [];
    const overdueKists = kists.filter((k) => k.status === 'Overdue');
    const maxDaysLate = overdueKists.reduce(
      (max, k) => Math.max(max, Math.max(0, computeDaysLate(k.dueDate, now))),
      0
    );
    return {
      id: String(doc.id || doc._id),
      accountNo: String(doc.accountNo || ''),
      customerId: String(doc.customerId || ''),
      customerName: String(doc.customerName || 'Customer'),
      maskedPhone: maskPhone(doc.customerPhone),
      productName: String(doc.productName || ''),
      months: Number(doc.terms?.months || 0),
      totalPayable: Number(doc.totalPayable || 0),
      totalPaid: Number(doc.totalPaid || 0),
      balance: Number(doc.balance || 0),
      status: (doc.status || 'Active') as AccountStatus,
      overdueKistsCount: overdueKists.length,
      maxDaysLate,
      deliveryDate: String(doc.deliveryDate || ''),
    };
  });

  return {
    items,
    total,
    page: pagination.page,
    limit: pagination.limit,
    totalPages: Math.max(1, Math.ceil(total / pagination.limit)),
    statusCounts,
  };
}

/**
 * Owner detail view for a single installment account with full ledger, payments,
 * customer history card stats, and settings for early settlement.
 */
export async function getAccountDetailForOwner(
  db: Db,
  id: string,
  now: Date = new Date()
): Promise<AccountDetailViewData | null> {
  const cols = collections(db);
  const accDoc = await cols.accounts.findOne({ _id: id });
  const account = stripMongoId<InstallmentAccount>(accDoc);
  if (!account) return null;

  const [paymentDocs, customerAccDocs, settings] = await Promise.all([
    cols.payments
      .find({ accountId: account.id })
      .sort({ createdAt: -1 })
      .limit(200)
      .toArray(),
    cols.accounts
      .find(
        { customerId: account.customerId },
        { projection: { status: 1, 'kists.status': 1, 'kists.dueDate': 1, 'kists.paidAt': 1 } }
      )
      .limit(100)
      .toArray(),
    getShopSettingsForServer(db),
  ]);

  const payments = paymentDocs
    .map((d) => stripMongoId<KistPayment>(d))
    .filter((p): p is KistPayment => Boolean(p))
    .map((p) => sanitizePaymentForAdmin(p));

  const customerHistory = computeCustomerHistoryStats(
    customerAccDocs.map((d) => ({
      status: (d.status || 'Active') as AccountStatus,
      kists: Array.isArray(d.kists) ? d.kists : [],
    })),
    now
  );

  return {
    account,
    payments,
    customerHistory,
    earlySettlementRebatePercent: settings.earlySettlementRebatePercent,
    paymentAccounts: settings.paymentAccounts.filter((p) => p.isActive),
    aiReminderEnabled: Boolean(settings.ai.enabled && settings.ai.features.reminderWriter),
    aiEnvEnabled: env.aiEnabled,
  };
}

/**
 * Server-paginated overdue & due-soon (next 7 days) queue grouped by account.
 * List rows strictly emit maskedPhone only (never raw phone strings).
 */
export async function getOverduePage(
  db: Db,
  filters: {
    bucket?: string | null;
    q?: string | null;
  } = {},
  pagination: PaginationResult = { limit: 20, page: 1, skip: 0 },
  now: Date = new Date()
): Promise<OverduePageData> {
  const cols = collections(db);
  const weekEndIso = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 7, 23, 59, 59, 999)
  ).toISOString();

  const q = (filters.q || '').trim().slice(0, 80);
  const query: Filter<InstallmentAccount & { _id: string }> = {
    status: 'Active',
    $or: [
      { 'kists.status': 'Overdue' },
      {
        kists: {
          $elemMatch: {
            status: { $in: ['Upcoming', 'Due', 'Partially Paid'] },
            dueDate: { $lte: weekEndIso },
          },
        },
      },
    ],
  };

  if (q) {
    const re = new RegExp(escapeRegex(q), 'i');
    query.$and = [
      {
        $or: [
          { accountNo: re },
          { customerName: re },
          { customerPhone: re },
          { productName: re },
        ],
      },
    ] as never;
  }

  const [docs, settings] = await Promise.all([
    cols.accounts
      .find(query, {
        projection: {
          _id: 1,
          id: 1,
          accountNo: 1,
          customerId: 1,
          customerName: 1,
          customerPhone: 1,
          productName: 1,
          notes: 1,
          kists: 1,
        },
      })
      .limit(1000)
      .toArray(),
    getShopSettingsForServer(db),
  ]);

  const bucketCounts = {
    all: 0,
    due_soon: 0,
    '1-7': 0,
    '8-30': 0,
    '30+': 0,
  };

  const groups: OverdueGroupRow[] = [];

  for (const doc of docs) {
    const kists = Array.isArray(doc.kists) ? doc.kists : [];
    let overdueKistsCount = 0;
    let dueSoonKistsCount = 0;
    let overdueAmount = 0;
    let dueSoonAmount = 0;
    let maxDaysLate = 0;
    let earliestDueDate = '';

    for (const k of kists) {
      if (k.status === 'Paid' || k.status === 'Pending Verification') continue;
      const dueAmt = Math.max(0, Number(k.amount || 0) + Number(k.lateFee || 0) - Number(k.paidAmount || 0));
      if (dueAmt <= 0) continue;

      if (k.status === 'Overdue') {
        overdueKistsCount += 1;
        overdueAmount += dueAmt;
        const days = Math.max(1, computeDaysLate(k.dueDate, now));
        if (days > maxDaysLate) maxDaysLate = days;
        if (!earliestDueDate || k.dueDate < earliestDueDate) earliestDueDate = k.dueDate;
      } else if (k.dueDate && k.dueDate <= weekEndIso) {
        dueSoonKistsCount += 1;
        dueSoonAmount += dueAmt;
        if (!earliestDueDate || k.dueDate < earliestDueDate) earliestDueDate = k.dueDate;
      }
    }

    const bucket = classifyOverdueBucket(maxDaysLate, overdueKistsCount > 0, dueSoonKistsCount > 0);
    if (!bucket) continue;

    bucketCounts.all += 1;
    bucketCounts[bucket] += 1;

    groups.push({
      accountId: String(doc.id || doc._id),
      accountNo: String(doc.accountNo || ''),
      customerId: String(doc.customerId || ''),
      customerName: String(doc.customerName || 'Customer'),
      maskedPhone: maskPhone(doc.customerPhone),
      productName: String(doc.productName || ''),
      overdueKistsCount,
      dueSoonKistsCount,
      amount: overdueKistsCount > 0 ? overdueAmount : dueSoonAmount,
      overdueAmount,
      dueSoonAmount,
      daysLate: maxDaysLate,
      nextDueDate: earliestDueDate,
      bucket,
      ...(doc.notes ? { notes: String(doc.notes) } : {}),
    });
  }

  const bucketFilter = (filters.bucket || 'all').trim() as OverdueBucket;
  const filtered =
    bucketFilter === 'due_soon' ||
    bucketFilter === '1-7' ||
    bucketFilter === '8-30' ||
    bucketFilter === '30+'
      ? groups.filter((g) => g.bucket === bucketFilter)
      : groups;

  // Sort: overdue first by days late desc, then amount desc; due soon by earliest due date asc.
  filtered.sort((a, b) => {
    if (a.daysLate !== b.daysLate) return b.daysLate - a.daysLate;
    if (a.overdueAmount !== b.overdueAmount) return b.overdueAmount - a.overdueAmount;
    return a.nextDueDate.localeCompare(b.nextDueDate);
  });

  const total = filtered.length;
  const items = filtered.slice(pagination.skip, pagination.skip + pagination.limit);

  return {
    items,
    total,
    page: pagination.page,
    limit: pagination.limit,
    totalPages: Math.max(1, Math.ceil(total / pagination.limit)),
    bucketCounts,
    aiReminderEnabled: Boolean(settings.ai.enabled && settings.ai.features.reminderWriter),
    aiEnvEnabled: env.aiEnabled,
  };
}
