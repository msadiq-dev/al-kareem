import crypto from 'node:crypto';
import type { Db } from 'mongodb';
import { getAiConfig } from './ai/ai';
import { getCloudinaryCredentials } from './cloudinary';
import { getShopSettingsForServer } from './customerStore';
import { collections, stripMongoId, stripMongoIds } from './db';
import { maskCnic, maskPhone } from './masking';
import {
  evaluateCustomerAnonymiseEligibility,
  formatAiStatusBadge,
  type AdminAiPageData,
  type CustomerListRow,
  type CustomersPageData,
  type InboxListRow,
  type InboxPageData,
} from './adminOpsPure';
import type { PaginationResult } from './adminNav';
import type {
  AiLogEntry,
  InboxMessage,
  ShopSettings,
  UserProfile,
} from '../types/store';

if (typeof window !== 'undefined') {
  throw new Error('src/lib/adminOpsQueries.ts is server-only and must never be imported in browser code.');
}

/**
 * Generates a cryptographically random 12-character temporary password
 * (mixed uppercase, lowercase, digits) with no ambiguous characters.
 */
export function generateTemporaryPassword(length = 12): string {
  const safeAlphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789';
  const safeLen = Math.max(8, Math.min(32, Math.floor(length)));
  const bytes = crypto.randomBytes(safeLen);
  let out = '';
  for (let i = 0; i < safeLen; i++) {
    out += safeAlphabet[bytes[i] % safeAlphabet.length];
  }
  return out;
}

function escapeRegex(raw: string): string {
  return raw.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export async function getCustomersPage(
  db: Db,
  filters: { q?: string; status?: string },
  pagination: PaginationResult
): Promise<CustomersPageData> {
  const cols = collections(db);
  const query: Record<string, unknown> = { role: 'customer' };

  const statusFilter = (filters.status || 'all').toLowerCase();
  if (statusFilter === 'blocked') {
    query.isBlocked = true;
  } else if (statusFilter === 'active') {
    query.isBlocked = { $ne: true };
  }

  const trimmedQ = (filters.q || '').trim();
  if (trimmedQ) {
    const safe = escapeRegex(trimmedQ);
    query.$or = [
      { name: { $regex: safe, $options: 'i' } },
      { phone: { $regex: safe, $options: 'i' } },
      { city: { $regex: safe, $options: 'i' } },
    ];
  }

  const [docs, total, allCount, activeCount, blockedCount] = await Promise.all([
    cols.users
      .find(query)
      .sort({ name: 1, _id: 1 })
      .skip(pagination.skip)
      .limit(pagination.limit)
      .toArray(),
    cols.users.countDocuments(query),
    cols.users.countDocuments({ role: 'customer' }),
    cols.users.countDocuments({ role: 'customer', isBlocked: { $ne: true } }),
    cols.users.countDocuments({ role: 'customer', isBlocked: true }),
  ]);

  const users = stripMongoIds<UserProfile>(docs);
  const userIds = users.map((u) => u.id);

  const accountStatsMap = new Map<
    string,
    {
      totalAccounts: number;
      activeBalanceAccounts: number;
      defaultedBalanceAccounts: number;
      totalOutstandingBalance: number;
    }
  >();
  const pendingPaymentsMap = new Map<string, number>();

  if (userIds.length > 0) {
    const [accAgg, payAgg] = await Promise.all([
      cols.accounts
        .aggregate<{
          _id: string;
          totalAccounts: number;
          activeBalanceAccounts: number;
          defaultedBalanceAccounts: number;
          totalOutstandingBalance: number;
        }>([
          { $match: { customerId: { $in: userIds } } },
          {
            $group: {
              _id: '$customerId',
              totalAccounts: { $sum: 1 },
              activeBalanceAccounts: {
                $sum: {
                  $cond: [
                    { $and: [{ $eq: ['$status', 'Active'] }, { $gt: ['$balance', 0] }] },
                    1,
                    0,
                  ],
                },
              },
              defaultedBalanceAccounts: {
                $sum: {
                  $cond: [
                    { $and: [{ $eq: ['$status', 'Defaulted'] }, { $gt: ['$balance', 0] }] },
                    1,
                    0,
                  ],
                },
              },
              totalOutstandingBalance: {
                $sum: {
                  $cond: [
                    {
                      $and: [
                        { $in: ['$status', ['Active', 'Defaulted']] },
                        { $gt: ['$balance', 0] },
                      ],
                    },
                    '$balance',
                    0,
                  ],
                },
              },
            },
          },
        ])
        .toArray(),
      cols.payments
        .aggregate<{ _id: string; pendingCount: number }>([
          {
            $match: {
              customerId: { $in: userIds },
              status: 'Pending Verification',
            },
          },
          { $group: { _id: '$customerId', pendingCount: { $sum: 1 } } },
        ])
        .toArray(),
    ]);

    for (const row of accAgg) {
      accountStatsMap.set(row._id, {
        totalAccounts: row.totalAccounts || 0,
        activeBalanceAccounts: row.activeBalanceAccounts || 0,
        defaultedBalanceAccounts: row.defaultedBalanceAccounts || 0,
        totalOutstandingBalance: row.totalOutstandingBalance || 0,
      });
    }
    for (const row of payAgg) {
      pendingPaymentsMap.set(row._id, row.pendingCount || 0);
    }
  }

  const items: CustomerListRow[] = users.map((u) => {
    const acc = accountStatsMap.get(u.id) ?? {
      totalAccounts: 0,
      activeBalanceAccounts: 0,
      defaultedBalanceAccounts: 0,
      totalOutstandingBalance: 0,
    };
    const pendingPaymentsCount = pendingPaymentsMap.get(u.id) ?? 0;

    return {
      id: u.id,
      name: u.name,
      maskedPhone: maskPhone(u.phone),
      maskedCnic: maskCnic(u.cnic),
      role: u.role,
      ...(u.city ? { city: u.city } : {}),
      isBlocked: Boolean(u.isBlocked),
      aiDocCheckConsent: Boolean(u.aiDocCheckConsent),
      activeBalanceAccounts: acc.activeBalanceAccounts,
      defaultedBalanceAccounts: acc.defaultedBalanceAccounts,
      totalOutstandingBalance: acc.totalOutstandingBalance,
      pendingPaymentsCount,
      totalAccountsCount: acc.totalAccounts,
      anonymiseEligibility: evaluateCustomerAnonymiseEligibility({
        activeBalanceAccounts: acc.activeBalanceAccounts,
        defaultedBalanceAccounts: acc.defaultedBalanceAccounts,
        pendingPaymentsCount,
      }),
    };
  });

  return {
    items,
    total,
    page: pagination.page,
    limit: pagination.limit,
    totalPages: Math.max(1, Math.ceil(total / pagination.limit)),
    counts: {
      all: allCount,
      active: activeCount,
      blocked: blockedCount,
    },
  };
}

export async function getInboxPage(
  db: Db,
  filters: { type: 'message' | 'cash_order'; filter?: string; q?: string },
  pagination: PaginationResult
): Promise<InboxPageData> {
  const cols = collections(db);
  const type = filters.type === 'cash_order' ? 'cash_order' : 'message';
  const baseQuery: Record<string, unknown> = { type };
  const query: Record<string, unknown> = { ...baseQuery };

  const filterMode = (filters.filter || 'all').toLowerCase();
  if (filterMode === 'unread') {
    query.isSpam = false;
    query.isRead = false;
  } else if (filterMode === 'spam') {
    query.isSpam = true;
  } else {
    query.isSpam = false;
  }

  const trimmedQ = (filters.q || '').trim();
  if (trimmedQ) {
    const safe = escapeRegex(trimmedQ);
    query.$or = [
      { name: { $regex: safe, $options: 'i' } },
      { phone: { $regex: safe, $options: 'i' } },
      { message: { $regex: safe, $options: 'i' } },
      { productName: { $regex: safe, $options: 'i' } },
      { city: { $regex: safe, $options: 'i' } },
    ];
  }

  const [docs, total, allCount, unreadCount, spamCount] = await Promise.all([
    cols.inbox
      .find(query)
      .sort({ createdAt: -1 })
      .skip(pagination.skip)
      .limit(pagination.limit)
      .toArray(),
    cols.inbox.countDocuments(query),
    cols.inbox.countDocuments({ type, isSpam: false }),
    cols.inbox.countDocuments({ type, isSpam: false, isRead: false }),
    cols.inbox.countDocuments({ type, isSpam: true }),
  ]);

  const rows = stripMongoIds<InboxMessage>(docs);
  const items: InboxListRow[] = rows.map((m) => ({
    id: m.id,
    type: m.type,
    name: m.name,
    maskedPhone: maskPhone(m.phone),
    phone: m.phone,
    ...(m.city ? { city: m.city } : {}),
    ...(m.address ? { address: m.address } : {}),
    ...(m.productName ? { productName: m.productName } : {}),
    ...(typeof m.amount === 'number' ? { amount: m.amount } : {}),
    message: m.message,
    isRead: Boolean(m.isRead),
    isSpam: Boolean(m.isSpam),
    ...(m.aiTriage ? { aiTriage: m.aiTriage } : {}),
    createdAt: m.createdAt,
  }));

  return {
    type,
    items,
    total,
    page: pagination.page,
    limit: pagination.limit,
    totalPages: Math.max(1, Math.ceil(total / pagination.limit)),
    counts: {
      all: allCount,
      unread: unreadCount,
      spam: spamCount,
    },
  };
}

export async function getAdminSettingsPageData(db: Db): Promise<{
  settings: ShopSettings;
  cloudinaryConfigured: boolean;
}> {
  const settings = await getShopSettingsForServer(db);
  return {
    settings,
    cloudinaryConfigured: getCloudinaryCredentials().configured,
  };
}

export async function getAdminAiPageData(
  db: Db,
  pagination: PaginationResult
): Promise<AdminAiPageData> {
  const cols = collections(db);
  const settings = await getShopSettingsForServer(db);
  const aiCfg = getAiConfig();

  const todayPrefix = new Date().toISOString().slice(0, 10);
  const monthPrefix = todayPrefix.slice(0, 7);

  const [logDocs, logTotal, latestLogDoc, latestTestDoc, todayAgg, monthAgg] = await Promise.all([
    cols.aiLogs
      .find({})
      .sort({ createdAt: -1 })
      .skip(pagination.skip)
      .limit(pagination.limit)
      .toArray(),
    cols.aiLogs.countDocuments({}),
    cols.aiLogs.find({}, { sort: { createdAt: -1 }, limit: 1, projection: { status: 1, createdAt: 1 } }).toArray(),
    cols.aiLogs
      .find(
        { feature: 'ai_diagnostic_test' },
        { sort: { createdAt: -1 }, limit: 1, projection: { status: 1, createdAt: 1, durationMs: 1, errorMessage: 1 } }
      )
      .toArray(),
    cols.aiLogs
      .aggregate<{ requests: number; errors: number; estimatedCostUsd: number }>([
        { $match: { createdAt: { $gte: `${todayPrefix}T00:00:00.000Z` } } },
        {
          $group: {
            _id: null,
            requests: { $sum: 1 },
            errors: { $sum: { $cond: [{ $eq: ['$status', 'error'] }, 1, 0] } },
            estimatedCostUsd: { $sum: { $ifNull: ['$estimatedCostUsd', 0] } },
          },
        },
      ])
      .toArray(),
    cols.aiLogs
      .aggregate<{ estimatedCostUsd: number }>([
        { $match: { createdAt: { $gte: `${monthPrefix}-01T00:00:00.000Z` } } },
        {
          $group: {
            _id: null,
            estimatedCostUsd: { $sum: { $ifNull: ['$estimatedCostUsd', 0] } },
          },
        },
      ])
      .toArray(),
  ]);

  const latest = latestLogDoc[0] ? stripMongoId<Pick<AiLogEntry, 'status' | 'createdAt'>>(latestLogDoc[0]) : null;
  const latestTest = latestTestDoc[0]
    ? stripMongoId<Pick<AiLogEntry, 'status' | 'createdAt' | 'durationMs' | 'errorMessage'>>(latestTestDoc[0])
    : null;
  const aiStatusBadge = formatAiStatusBadge({
    aiEnabled: settings.ai.enabled,
    envEnabled: aiCfg.envEnabled,
    apiKeyConfigured: aiCfg.apiKeyConfigured,
    latestLogStatus: latest?.status ?? null,
    latestLogCreatedAt: latest?.createdAt ?? null,
  });

  const logs = stripMongoIds<AiLogEntry>(logDocs);

  return {
    settings,
    aiDetails: {
      provider: aiCfg.provider,
      modelFast: aiCfg.modelFast,
      modelVision: aiCfg.modelVision,
      apiKeyConfigured: aiCfg.apiKeyConfigured,
    },
    aiStatusBadge,
    lastTestResult: latestTest
      ? {
          status: latestTest.status === 'ok' ? 'ok' : 'error',
          createdAt: latestTest.createdAt,
          durationMs: latestTest.durationMs,
          ...(latestTest.errorMessage ? { errorMessage: latestTest.errorMessage } : {}),
        }
      : null,
    usageToday: {
      requests: todayAgg[0]?.requests ?? 0,
      errors: todayAgg[0]?.errors ?? 0,
      estimatedCostUsd: Number((todayAgg[0]?.estimatedCostUsd ?? 0).toFixed(4)),
    },
    monthCostUsd: Number((monthAgg[0]?.estimatedCostUsd ?? 0).toFixed(4)),
    recentLogs: {
      items: logs,
      total: logTotal,
      page: pagination.page,
      limit: pagination.limit,
      totalPages: Math.max(1, Math.ceil(logTotal / pagination.limit)),
    },
  };
}
