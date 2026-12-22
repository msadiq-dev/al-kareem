import type { Db, Filter } from 'mongodb';
import {
  redactAuditEntry,
  type AdminDashboardViewData,
  type ApplicationStatsSummary,
  type CustomerOutstandingRow,
  type DateRangeFilter,
  type LatestApplicationRow,
  type LatestPendingProofRow,
  type MonthlyCollectionRow,
  type PaginatedResult,
  type ProductSalesReportRow,
  type TopOverdueAccountRow,
} from './adminReportsPure';
import type { PaginationResult } from './adminNav';
import { collections, stripMongoId } from './db';
import { env } from './env';
import { computeDaysLate } from './installment';
import { maskPhone } from './masking';
import type {
  ApplicationStatus,
  AuditLogEntry,
  DailyBriefInsight,
} from '../types/store';

if (typeof window !== 'undefined') {
  throw new Error('src/lib/adminReports.ts is server-only and must never be imported in browser code.');
}

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Loads all Phase B /admin dashboard KPI numbers and top-5 summary lists using
 * indexed MongoDB countDocuments() and aggregation pipelines only (never AI).
 */
export async function getAdminDashboardViewData(
  db: Db,
  now: Date = new Date()
): Promise<AdminDashboardViewData> {
  const cols = collections(db);

  const monthStartIso = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)).toISOString();
  const todayDateStr = now.toISOString().slice(0, 10);
  const weekEndStr = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 7, 23, 59, 59, 999)
  ).toISOString();

  const [
    totalCustomers,
    pendingApplications,
    pendingProofs,
    activeAccounts,
    urgentComplaints,
    collectedAgg,
    outstandingAgg,
    dueThisWeekAgg,
    overdueAgg,
    latestAppDocs,
    latestProofDocs,
    topOverdueDocs,
    briefDoc,
    settingsDoc,
  ] = await Promise.all([
    cols.users.countDocuments({ role: 'customer' }),
    cols.applications.countDocuments({ status: { $in: ['Pending', 'Under Review'] } }),
    cols.payments.countDocuments({ status: 'Pending Verification' }),
    cols.accounts.countDocuments({ status: 'Active' }),
    cols.inbox.countDocuments({
      isSpam: false,
      isRead: false,
      $or: [
        { 'aiTriage.urgency': 'high' },
        { 'aiTriage.category': 'complaint' },
        { 'aiTriage.category': 'payment_issue' },
      ],
    }),
    cols.payments
      .aggregate<{ _id: null; total: number }>([
        {
          $match: {
            status: 'Verified',
            $or: [
              { verifiedAt: { $gte: monthStartIso } },
              { verifiedAt: { $exists: false }, createdAt: { $gte: monthStartIso } },
            ],
          },
        },
        { $group: { _id: null, total: { $sum: { $ifNull: ['$amount', 0] } } } },
      ])
      .toArray(),
    cols.accounts
      .aggregate<{ _id: null; total: number }>([
        { $match: { status: 'Active' } },
        { $group: { _id: null, total: { $sum: { $ifNull: ['$balance', 0] } } } },
      ])
      .toArray(),
    cols.accounts
      .aggregate<{ _id: null; count: number; amount: number }>([
        { $match: { status: 'Active' } },
        { $unwind: '$kists' },
        {
          $match: {
            'kists.status': { $in: ['Upcoming', 'Due', 'Partially Paid'] },
            'kists.dueDate': { $gte: todayDateStr, $lte: weekEndStr },
          },
        },
        {
          $group: {
            _id: null,
            count: { $sum: 1 },
            amount: {
              $sum: {
                $max: [
                  0,
                  {
                    $subtract: [
                      { $add: [{ $ifNull: ['$kists.amount', 0] }, { $ifNull: ['$kists.lateFee', 0] }] },
                      { $ifNull: ['$kists.paidAmount', 0] },
                    ],
                  },
                ],
              },
            },
          },
        },
      ])
      .toArray(),
    cols.accounts
      .aggregate<{ _id: null; count: number; amount: number }>([
        { $match: { status: 'Active', 'kists.status': 'Overdue' } },
        { $unwind: '$kists' },
        { $match: { 'kists.status': 'Overdue' } },
        {
          $group: {
            _id: null,
            count: { $sum: 1 },
            amount: {
              $sum: {
                $max: [
                  0,
                  {
                    $subtract: [
                      { $add: [{ $ifNull: ['$kists.amount', 0] }, { $ifNull: ['$kists.lateFee', 0] }] },
                      { $ifNull: ['$kists.paidAmount', 0] },
                    ],
                  },
                ],
              },
            },
          },
        },
      ])
      .toArray(),
    cols.applications
      .find(
        {},
        {
          projection: {
            _id: 1,
            id: 1,
            applicationNo: 1,
            'applicant.fullName': 1,
            'applicant.mobile': 1,
            productName: 1,
            status: 1,
            createdAt: 1,
          },
        }
      )
      .sort({ createdAt: -1 })
      .limit(5)
      .toArray(),
    cols.payments
      .find(
        { status: 'Pending Verification' },
        {
          projection: {
            _id: 1,
            id: 1,
            accountId: 1,
            accountNo: 1,
            customerName: 1,
            senderInfo: 1,
            amount: 1,
            method: 1,
            createdAt: 1,
          },
        }
      )
      .sort({ createdAt: -1 })
      .limit(5)
      .toArray(),
    cols.accounts
      .aggregate<{
        accountId: string;
        accountNo: string;
        customerName: string;
        customerPhone: string;
        productName: string;
        overdueKistsCount: number;
        overdueAmount: number;
        oldestDueDate: string;
      }>([
        { $match: { status: 'Active', 'kists.status': 'Overdue' } },
        { $unwind: '$kists' },
        { $match: { 'kists.status': 'Overdue' } },
        {
          $group: {
            _id: '$_id',
            accountId: { $first: '$id' },
            accountNo: { $first: '$accountNo' },
            customerName: { $first: '$customerName' },
            customerPhone: { $first: '$customerPhone' },
            productName: { $first: '$productName' },
            overdueKistsCount: { $sum: 1 },
            overdueAmount: {
              $sum: {
                $max: [
                  0,
                  {
                    $subtract: [
                      { $add: [{ $ifNull: ['$kists.amount', 0] }, { $ifNull: ['$kists.lateFee', 0] }] },
                      { $ifNull: ['$kists.paidAmount', 0] },
                    ],
                  },
                ],
              },
            },
            oldestDueDate: { $min: '$kists.dueDate' },
          },
        },
        { $sort: { overdueAmount: -1, oldestDueDate: 1 } },
        { $limit: 5 },
      ])
      .toArray(),
    cols.aiInsights.findOne({ _id: 'daily_brief' }),
    cols.settings.findOne({ _id: 'shop' }, { projection: { 'ai.enabled': 1 } }),
  ]);

  const latestApplications: LatestApplicationRow[] = latestAppDocs.map((doc) => ({
    id: String(doc.id || doc._id),
    applicationNo: String(doc.applicationNo || ''),
    customerName: String(doc.applicant?.fullName || 'Customer'),
    maskedPhone: maskPhone(doc.applicant?.mobile),
    productName: String(doc.productName || ''),
    status: (doc.status || 'Pending') as ApplicationStatus,
    createdAt: String(doc.createdAt || ''),
  }));

  const latestPendingProofs: LatestPendingProofRow[] = latestProofDocs.map((doc) => ({
    id: String(doc.id || doc._id),
    accountId: String(doc.accountId || ''),
    accountNo: String(doc.accountNo || ''),
    customerName: String(doc.customerName || 'Customer'),
    maskedPhone: maskPhone(doc.senderInfo),
    amount: Number(doc.amount || 0),
    method: String(doc.method || 'Online'),
    createdAt: String(doc.createdAt || ''),
  }));

  const topOverdueAccounts: TopOverdueAccountRow[] = topOverdueDocs.map((doc) => ({
    accountId: String(doc.accountId || ''),
    accountNo: String(doc.accountNo || ''),
    customerName: String(doc.customerName || 'Customer'),
    maskedPhone: maskPhone(doc.customerPhone),
    productName: String(doc.productName || ''),
    overdueKistsCount: Number(doc.overdueKistsCount || 0),
    overdueAmount: Number(doc.overdueAmount || 0),
    maxDaysLate: Math.max(0, computeDaysLate(doc.oldestDueDate, now)),
  }));

  const plainBrief = stripMongoId<DailyBriefInsight>(briefDoc);

  return {
    kpis: {
      totalCustomers,
      pendingApplications,
      pendingProofs,
      activeAccounts,
      collectedThisMonth: Number(collectedAgg[0]?.total || 0),
      dueThisWeekCount: Number(dueThisWeekAgg[0]?.count || 0),
      dueThisWeekAmount: Number(dueThisWeekAgg[0]?.amount || 0),
      overdueCount: Number(overdueAgg[0]?.count || 0),
      overdueAmount: Number(overdueAgg[0]?.amount || 0),
      totalOutstanding: Number(outstandingAgg[0]?.total || 0),
      urgentComplaints,
    },
    latestApplications,
    latestPendingProofs,
    topOverdueAccounts,
    dailyBrief: plainBrief,
    aiEnabled: Boolean(settingsDoc?.ai?.enabled),
    aiEnvEnabled: env.aiEnabled,
    generatedAt: now.toISOString(),
  };
}

function buildDateMatch(field: string, range: DateRangeFilter): Record<string, unknown> | null {
  if (!range.fromIso && !range.toIso) return null;
  const cond: Record<string, string> = {};
  if (range.fromIso) cond.$gte = range.fromIso;
  if (range.toIso) cond.$lte = range.toIso;
  return { [field]: cond };
}

export async function getMonthlyCollectionReport(
  db: Db,
  range: DateRangeFilter = {}
): Promise<MonthlyCollectionRow[]> {
  const match: Record<string, unknown> = { status: 'Verified' };
  const pipeline: object[] = [
    { $match: match },
    {
      $addFields: {
        effectiveDate: {
          $ifNull: ['$verifiedAt', { $ifNull: ['$paidOn', '$createdAt'] }],
        },
      },
    },
  ];
  const dateFilter = buildDateMatch('effectiveDate', range);
  if (dateFilter) pipeline.push({ $match: dateFilter });

  pipeline.push(
    {
      $group: {
        _id: { $substrBytes: ['$effectiveDate', 0, 7] },
        count: { $sum: 1 },
        totalAmount: { $sum: { $ifNull: ['$amount', 0] } },
        cashAmount: {
          $sum: { $cond: [{ $eq: ['$source', 'cash'] }, { $ifNull: ['$amount', 0] }, 0] },
        },
        onlineAmount: {
          $sum: { $cond: [{ $ne: ['$source', 'cash'] }, { $ifNull: ['$amount', 0] }, 0] },
        },
      },
    },
    { $sort: { _id: -1 } },
    {
      $project: {
        _id: 0,
        month: '$_id',
        count: 1,
        totalAmount: 1,
        cashAmount: 1,
        onlineAmount: 1,
      },
    }
  );

  return collections(db).payments.aggregate<MonthlyCollectionRow>(pipeline).toArray();
}

export async function getProductSalesReport(
  db: Db,
  range: DateRangeFilter = {}
): Promise<ProductSalesReportRow[]> {
  const pipeline: object[] = [];
  const dateFilter = buildDateMatch('deliveryDate', range);
  if (dateFilter) pipeline.push({ $match: dateFilter });

  pipeline.push(
    {
      $group: {
        _id: '$productName',
        accountsCount: { $sum: 1 },
        financedVolume: { $sum: { $ifNull: ['$totalPayable', 0] } },
        collectedVolume: { $sum: { $ifNull: ['$totalPaid', 0] } },
        balanceVolume: { $sum: { $ifNull: ['$balance', 0] } },
      },
    },
    { $sort: { accountsCount: -1, financedVolume: -1 } },
    {
      $project: {
        _id: 0,
        productName: '$_id',
        accountsCount: 1,
        financedVolume: 1,
        collectedVolume: 1,
        balanceVolume: 1,
      },
    }
  );

  return collections(db).accounts.aggregate<ProductSalesReportRow>(pipeline).toArray();
}

export async function getOutstandingByCustomerReport(
  db: Db,
  range: DateRangeFilter = {},
  pagination: PaginationResult = { limit: 20, page: 1, skip: 0 }
): Promise<PaginatedResult<CustomerOutstandingRow>> {
  const match: Record<string, unknown> = { status: 'Active' };
  const dateFilter = buildDateMatch('deliveryDate', range);
  if (dateFilter) Object.assign(match, dateFilter);

  const [facet] = await collections(db)
    .accounts.aggregate<{
      items: Array<{
        customerId: string;
        customerName: string;
        customerPhone: string;
        accountsCount: number;
        totalPayable: number;
        totalPaid: number;
        balance: number;
      }>;
      meta: Array<{ total: number }>;
    }>([
      { $match: match },
      {
        $group: {
          _id: '$customerId',
          customerId: { $first: '$customerId' },
          customerName: { $first: '$customerName' },
          customerPhone: { $first: '$customerPhone' },
          accountsCount: { $sum: 1 },
          totalPayable: { $sum: { $ifNull: ['$totalPayable', 0] } },
          totalPaid: { $sum: { $ifNull: ['$totalPaid', 0] } },
          balance: { $sum: { $ifNull: ['$balance', 0] } },
        },
      },
      { $sort: { balance: -1, customerName: 1 } },
      {
        $facet: {
          items: [{ $skip: pagination.skip }, { $limit: pagination.limit }],
          meta: [{ $count: 'total' }],
        },
      },
    ])
    .toArray();

  const total = Number(facet?.meta?.[0]?.total || 0);
  const items: CustomerOutstandingRow[] = (facet?.items || []).map((row) => ({
    customerId: String(row.customerId || ''),
    customerName: String(row.customerName || 'Customer'),
    maskedPhone: maskPhone(row.customerPhone),
    accountsCount: Number(row.accountsCount || 0),
    totalPayable: Number(row.totalPayable || 0),
    totalPaid: Number(row.totalPaid || 0),
    balance: Number(row.balance || 0),
  }));

  return {
    items,
    total,
    page: pagination.page,
    limit: pagination.limit,
    totalPages: Math.max(1, Math.ceil(total / pagination.limit)),
  };
}

export async function getAllOutstandingByCustomerForCsv(
  db: Db,
  range: DateRangeFilter = {}
): Promise<CustomerOutstandingRow[]> {
  const match: Record<string, unknown> = { status: 'Active' };
  const dateFilter = buildDateMatch('deliveryDate', range);
  if (dateFilter) Object.assign(match, dateFilter);

  const rows = await collections(db)
    .accounts.aggregate<{
      customerId: string;
      customerName: string;
      customerPhone: string;
      accountsCount: number;
      totalPayable: number;
      totalPaid: number;
      balance: number;
    }>([
      { $match: match },
      {
        $group: {
          _id: '$customerId',
          customerId: { $first: '$customerId' },
          customerName: { $first: '$customerName' },
          customerPhone: { $first: '$customerPhone' },
          accountsCount: { $sum: 1 },
          totalPayable: { $sum: { $ifNull: ['$totalPayable', 0] } },
          totalPaid: { $sum: { $ifNull: ['$totalPaid', 0] } },
          balance: { $sum: { $ifNull: ['$balance', 0] } },
        },
      },
      { $sort: { balance: -1, customerName: 1 } },
      { $limit: 5000 },
    ])
    .toArray();

  return rows.map((row) => ({
    customerId: String(row.customerId || ''),
    customerName: String(row.customerName || 'Customer'),
    maskedPhone: maskPhone(row.customerPhone),
    accountsCount: Number(row.accountsCount || 0),
    totalPayable: Number(row.totalPayable || 0),
    totalPaid: Number(row.totalPaid || 0),
    balance: Number(row.balance || 0),
  }));
}

const KNOWN_STATUSES: ApplicationStatus[] = [
  'Pending',
  'Under Review',
  'Approved',
  'Rejected',
  'Delivered',
  'Cancelled',
];

export async function getApplicationStatsReport(
  db: Db,
  range: DateRangeFilter = {}
): Promise<ApplicationStatsSummary> {
  const pipeline: object[] = [];
  const dateFilter = buildDateMatch('createdAt', range);
  if (dateFilter) pipeline.push({ $match: dateFilter });

  pipeline.push({
    $group: {
      _id: '$status',
      count: { $sum: 1 },
      totalFinanced: { $sum: { $ifNull: ['$terms.totalPayable', 0] } },
    },
  });

  const rows = await collections(db)
    .applications.aggregate<{ _id: string; count: number; totalFinanced: number }>(pipeline)
    .toArray();

  const map = new Map<string, { status: string; count: number; totalFinanced: number }>();
  for (const st of KNOWN_STATUSES) {
    map.set(st, { status: st, count: 0, totalFinanced: 0 });
  }
  let total = 0;
  for (const row of rows) {
    const status = String(row._id || 'Pending');
    const count = Number(row.count || 0);
    const totalFinanced = Number(row.totalFinanced || 0);
    total += count;
    map.set(status, { status, count, totalFinanced });
  }

  return {
    total,
    byStatus: Array.from(map.values()),
  };
}

export interface AuditLogFilters {
  action?: string;
  entity?: string;
  q?: string;
  range?: DateRangeFilter;
}

export async function getAuditLogsPage(
  db: Db,
  filters: AuditLogFilters = {},
  pagination: PaginationResult = { limit: 20, page: 1, skip: 0 }
): Promise<PaginatedResult<AuditLogEntry> & { actions: string[]; entities: string[] }> {
  const cols = collections(db);
  const query: Filter<AuditLogEntry & { _id: string }> = {};

  if (filters.action && filters.action.trim()) {
    query.action = filters.action.trim();
  }
  if (filters.entity && filters.entity.trim()) {
    query.entity = filters.entity.trim();
  }
  if (filters.range?.fromIso || filters.range?.toIso) {
    const createdAtCond: Record<string, string> = {};
    if (filters.range.fromIso) createdAtCond.$gte = filters.range.fromIso;
    if (filters.range.toIso) createdAtCond.$lte = filters.range.toIso;
    query.createdAt = createdAtCond as never;
  }
  if (filters.q && filters.q.trim()) {
    const re = new RegExp(escapeRegex(filters.q.trim().slice(0, 80)), 'i');
    query.$or = [{ actorName: re }, { entityId: re }, { detail: re }, { action: re }, { entity: re }] as never;
  }

  const [docs, total, actions, entities] = await Promise.all([
    cols.auditLogs
      .find(query, {
        projection: {
          _id: 1,
          id: 1,
          actorName: 1,
          action: 1,
          entity: 1,
          entityId: 1,
          detail: 1,
          createdAt: 1,
        },
      })
      .sort({ createdAt: -1 })
      .skip(pagination.skip)
      .limit(pagination.limit)
      .toArray(),
    cols.auditLogs.countDocuments(query),
    cols.auditLogs.distinct('action'),
    cols.auditLogs.distinct('entity'),
  ]);

  const items = docs.map((doc) =>
    redactAuditEntry({
      id: String(doc.id || doc._id),
      actorName: String(doc.actorName || 'Owner'),
      action: String(doc.action || ''),
      entity: String(doc.entity || ''),
      entityId: String(doc.entityId || ''),
      detail: String(doc.detail || ''),
      createdAt: String(doc.createdAt || ''),
    })
  );

  return {
    items,
    total,
    page: pagination.page,
    limit: pagination.limit,
    totalPages: Math.max(1, Math.ceil(total / pagination.limit)),
    actions: actions.map(String).filter(Boolean).sort(),
    entities: entities.map(String).filter(Boolean).sort(),
  };
}
