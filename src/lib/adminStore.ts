import dns from 'node:dns/promises';
import net from 'node:net';
import type { ClientSession, Db } from 'mongodb';
import {
  isPrivateOrReservedIp,
  sanitizeApplicationForAdmin,
  sanitizeAuditDetail,
  sanitizePaymentForAdmin,
  sanitizeUserForAdmin,
  type AdminWorkflowStore,
} from './adminLogic';
import { getCloudinaryCredentials } from './cloudinary';
import { DomainValidationError, isValidPrivatePublicIdFormat } from './customerLogic';
import { getShopSettingsForServer } from './customerStore';
import {
  collections,
  DbUnavailableError,
  nextCounter,
  requireDb,
  stripMongoId,
  stripMongoIds,
} from './db';
import { env } from './env';
import { computeDaysLate } from './installment';
import type {
  AdminAiDetails,
  AiLogEntry,
  AuditLogEntry,
  Category,
  DailyBriefInsight,
  InAppNotification,
  InboxMessage,
  InstallmentAccount,
  InstallmentApplication,
  KistPayment,
  Product,
  ShopSettings,
  UserProfile,
} from '../types/store';

if (typeof window !== 'undefined') {
  throw new Error('src/lib/adminStore.ts is server-only and must never be imported in browser code.');
}

export async function pushAdminAudit(
  db: Db,
  actorName: string,
  action: string,
  entity: string,
  entityId: string,
  detail: string,
  session?: ClientSession
): Promise<void> {
  const cleanDetail = sanitizeAuditDetail(detail);
  const id = `audit-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  await collections(db).auditLogs.insertOne(
    {
      _id: id,
      id,
      actorName: String(actorName || 'Owner'),
      action,
      entity,
      entityId: String(entityId),
      detail: cleanDetail,
      createdAt: new Date().toISOString(),
    },
    session ? { session } : undefined
  );
}

export function createMongoAdminWorkflowStore(db: Db, session?: ClientSession): AdminWorkflowStore {
  const cols = collections(db);
  const sOpt = session ? { session } : undefined;

  return {
    async getSettings() {
      return getShopSettingsForServer(db);
    },
    async getPaymentById(id) {
      const doc = await cols.payments.findOne({ _id: id }, sOpt);
      return stripMongoId<KistPayment>(doc);
    },
    async claimPendingPayment(paymentId, claimSet) {
      const doc = await cols.payments.findOneAndUpdate(
        {
          _id: paymentId,
          status: 'Pending Verification',
          processingStep: { $exists: false },
        },
        { $set: claimSet },
        { returnDocument: 'after', ...(session ? { session } : {}) }
      );
      return stripMongoId<KistPayment>(doc);
    },
    async updatePaymentFields(paymentId, setFields) {
      await cols.payments.updateOne({ _id: paymentId }, { $set: setFields }, sOpt);
    },
    async allocateReceiptNo() {
      const seq = await nextCounter(db, 'receipt', 100);
      return `ALK-2026-${String(seq).padStart(6, '0')}`;
    },
    async getAccountById(id) {
      const doc = await cols.accounts.findOne({ _id: id }, sOpt);
      return stripMongoId<InstallmentAccount>(doc);
    },
    async updateAccount(accountId, setFields) {
      await cols.accounts.updateOne({ _id: accountId }, { $set: setFields }, sOpt);
    },
    async insertPaymentIdempotent(payment) {
      const existing = await cols.payments.findOne({ _id: payment.id }, sOpt);
      if (existing) return false;
      try {
        await cols.payments.insertOne({ _id: payment.id, ...payment }, sOpt);
        return true;
      } catch (err: unknown) {
        const code = (err as { code?: number })?.code;
        if (code === 11000) return false;
        throw err;
      }
    },
    async getApplicationById(id) {
      const doc = await cols.applications.findOne({ _id: id }, sOpt);
      return stripMongoId<InstallmentApplication>(doc);
    },
    async updateApplicationFields(appId, setFields) {
      await cols.applications.updateOne({ _id: appId }, { $set: setFields }, sOpt);
    },
    async claimApplicationForDelivery(appId, claimSet) {
      const doc = await cols.applications.findOneAndUpdate(
        { _id: appId, status: { $in: ['Pending', 'Under Review', 'Approved'] } },
        { $set: claimSet },
        { returnDocument: 'after', ...(session ? { session } : {}) }
      );
      return stripMongoId<InstallmentApplication>(doc);
    },
    async allocateAccountNo() {
      const seq = await nextCounter(db, 'account', 1000);
      return {
        seq,
        accountId: `acc-${seq}`,
        accountNo: `ACC-${seq}`,
      };
    },
    async insertAccount(account) {
      await cols.accounts.insertOne({ _id: account.id, ...account }, sOpt);
    },
    async getProductById(productId) {
      const doc = await cols.products.findOne({ _id: productId }, sOpt);
      return stripMongoId<Product>(doc);
    },
    async getCategoryBySlug(slug) {
      const doc = await cols.categories.findOne({ slug }, sOpt);
      return stripMongoId<Category>(doc);
    },
    async decrementProductStockOnce(productId) {
      const res = await cols.products.findOneAndUpdate(
        { _id: productId, stock: { $gt: 0 } },
        { $inc: { stock: -1 } },
        { returnDocument: 'after', ...(session ? { session } : {}) }
      );
      return Boolean(res);
    },
    async pushNotification(userId, title, message) {
      const id = `notif-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      await cols.notifications.insertOne(
        {
          _id: id,
          id,
          userId,
          title,
          message,
          isRead: false,
          createdAt: new Date().toISOString(),
        },
        sOpt
      );
    },
    async pushAudit(actorName, action, entity, entityId, detail) {
      await pushAdminAudit(db, actorName, action, entity, entityId, detail, session);
    },
  };
}

/**
 * Verifies a private Cloudinary publicId strictly matches a persisted customer document
 * or payment proof record in MongoDB before signing a short-lived admin download URL.
 */
export async function verifyAdminMediaExists(db: Db, publicId: string): Promise<boolean> {
  if (!isValidPrivatePublicIdFormat(publicId)) {
    return false;
  }
  const cols = collections(db);
  const [appHit, payHit] = await Promise.all([
    cols.applications.findOne({
      $or: [
        { 'documents.cnicFront.publicId': publicId },
        { 'documents.cnicBack.publicId': publicId },
        { 'documents.photo.publicId': publicId },
        { 'documents.bill.publicId': publicId },
        { 'documents.incomeProof.publicId': publicId },
        { 'documents.guarantor1Cnic.publicId': publicId },
        { 'documents.guarantor2Cnic.publicId': publicId },
      ],
    }),
    cols.payments.findOne({ proofPublicId: publicId }),
  ]);
  return Boolean(appHit || payHit);
}

/**
 * SSRF protection for admin remote image import: enforces http/https, blocks embedded credentials,
 * blocks internal/reserved TLDs and IP literals, and resolves DNS to block private/loopback/link-local IPs.
 */
export async function assertSafeExternalUrl(rawUrl: string): Promise<URL> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new DomainValidationError('Please enter a valid http:// or https:// image URL.', 400);
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new DomainValidationError('Only http:// and https:// image links are allowed.', 400);
  }
  if (parsed.username || parsed.password) {
    throw new DomainValidationError('Image URLs with embedded credentials are not allowed.', 400);
  }
  const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (
    !host ||
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host.endsWith('.internal')
  ) {
    throw new DomainValidationError('Local or internal network URLs are blocked for security.', 400);
  }
  if (net.isIP(host)) {
    if (isPrivateOrReservedIp(host)) {
      throw new DomainValidationError('Private or internal IP addresses are blocked for security.', 400);
    }
    return parsed;
  }
  const records = await dns.lookup(host, { all: true, verbatim: true }).catch(() => []);
  if (!records || records.length === 0) {
    throw new DomainValidationError('Could not resolve image host domain.', 400);
  }
  for (const rec of records) {
    if (isPrivateOrReservedIp(rec.address)) {
      throw new DomainValidationError(
        'Image host resolves to a private or internal IP address and was blocked.',
        400
      );
    }
  }
  return parsed;
}

export async function buildMetricsSnapshot(db: Db) {
  const now = new Date();
  const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);
  const cols = collections(db);

  const [allPayments, activeAccounts, pendingApplications, inboxMsgs] = await Promise.all([
    cols.payments.find({}).toArray(),
    cols.accounts.find({ status: 'Active' }).toArray(),
    cols.applications.countDocuments({ status: { $in: ['Pending', 'Under Review'] } }),
    cols.inbox.find({ isSpam: false, isRead: false }).toArray(),
  ]);

  const verifiedThisMonth = allPayments.filter(
    (p) => p.status === 'Verified' && new Date(p.verifiedAt || p.createdAt) >= monthStart
  );
  const collectedThisMonth = verifiedThisMonth.reduce((sum, p) => sum + p.amount, 0);
  const totalOutstanding = activeAccounts.reduce((sum, a) => sum + a.balance, 0);

  const overdueKists = activeAccounts.flatMap((acc) =>
    acc.kists
      .filter((k) => k.status === 'Overdue')
      .map((k) => ({
        accountId: acc.id,
        accountNo: acc.accountNo,
        customerName: acc.customerName,
        customerPhone: acc.customerPhone,
        productName: acc.productName,
        kistNumber: k.number,
        dueDate: k.dueDate,
        owed: Math.max(0, k.amount + k.lateFee - k.paidAmount),
        daysLate: computeDaysLate(k.dueDate, now),
      }))
  );

  const dueSoonKists = activeAccounts.flatMap((acc) =>
    acc.kists
      .filter((k) => k.status === 'Due')
      .map((k) => ({
        accountId: acc.id,
        accountNo: acc.accountNo,
        customerName: acc.customerName,
        productName: acc.productName,
        kistNumber: k.number,
        dueDate: k.dueDate,
        owed: Math.max(0, k.amount + k.lateFee - k.paidAmount),
      }))
  );

  const pendingProofs = allPayments.filter((p) => p.status === 'Pending Verification').length;
  const highUrgencyInbox = inboxMsgs.filter(
    (m) =>
      m.aiTriage?.urgency === 'high' ||
      m.aiTriage?.category === 'complaint' ||
      m.aiTriage?.category === 'payment_issue'
  ).length;

  return {
    collectedThisMonth,
    totalOutstanding,
    activeAccountsCount: activeAccounts.length,
    overdueCount: overdueKists.length,
    overdueAmount: overdueKists.reduce((s, k) => s + k.owed, 0),
    dueSoonCount: dueSoonKists.length,
    dueSoonAmount: dueSoonKists.reduce((s, k) => s + k.owed, 0),
    pendingApplications,
    pendingProofs,
    highUrgencyInbox,
    overdueKists,
    dueSoonKists,
  };
}

export async function buildReportsSnapshot(db: Db) {
  const cols = collections(db);
  const [verifiedPayments, accounts] = await Promise.all([
    cols.payments.find({ status: 'Verified' }).toArray(),
    cols.accounts.find({}).toArray(),
  ]);

  const monthlyMap = new Map<
    string,
    { month: string; count: number; totalAmount: number; cashAmount: number; onlineAmount: number }
  >();
  for (const p of verifiedPayments) {
    const month = (p.verifiedAt || p.paidOn || p.createdAt).slice(0, 7);
    const cur = monthlyMap.get(month) || {
      month,
      count: 0,
      totalAmount: 0,
      cashAmount: 0,
      onlineAmount: 0,
    };
    cur.count += 1;
    cur.totalAmount += p.amount;
    if (p.source === 'cash') cur.cashAmount += p.amount;
    else cur.onlineAmount += p.amount;
    monthlyMap.set(month, cur);
  }
  const monthlyCollections = Array.from(monthlyMap.values()).sort((a, b) =>
    b.month.localeCompare(a.month)
  );

  const productSalesMap = new Map<
    string,
    {
      productName: string;
      accountsCount: number;
      financedVolume: number;
      collectedVolume: number;
      balanceVolume: number;
    }
  >();
  for (const acc of accounts) {
    const cur = productSalesMap.get(acc.productName) || {
      productName: acc.productName,
      accountsCount: 0,
      financedVolume: 0,
      collectedVolume: 0,
      balanceVolume: 0,
    };
    cur.accountsCount += 1;
    cur.financedVolume += acc.totalPayable;
    cur.collectedVolume += acc.totalPaid;
    cur.balanceVolume += acc.balance;
    productSalesMap.set(acc.productName, cur);
  }
  const productWiseSales = Array.from(productSalesMap.values()).sort(
    (a, b) => b.accountsCount - a.accountsCount
  );

  return { monthlyCollections, productWiseSales };
}

export function getAdminAiDetails(): AdminAiDetails {
  const apiKeyConfigured = Boolean(
    env.aiProvider === 'gemini' ? env.geminiApiKey || env.aiApiKey : env.aiApiKey
  );
  return {
    provider: env.aiProvider,
    modelFast: env.aiModelFast,
    modelVision: env.aiModelVision,
    apiKeyConfigured,
  };
}

export interface AdminDashboardBundle {
  settings: ShopSettings;
  categories: Category[];
  products: Product[];
  users: UserProfile[];
  applications: InstallmentApplication[];
  accounts: InstallmentAccount[];
  payments: KistPayment[];
  inbox: InboxMessage[];
  notifications: InAppNotification[];
  auditLogs: AuditLogEntry[];
  aiLogs: AiLogEntry[];
  dailyBrief: DailyBriefInsight | null;
  reports: Awaited<ReturnType<typeof buildReportsSnapshot>>;
  metrics: Awaited<ReturnType<typeof buildMetricsSnapshot>>;
  aiDetails: AdminAiDetails;
  aiKeyConfigured: boolean;
  cloudinaryConfigured: boolean;
}

export async function getAdminDashboardData(): Promise<AdminDashboardBundle> {
  const db = await requireDb();
  const cols = collections(db);

  const [
    settings,
    catDocs,
    prodDocs,
    userDocs,
    appDocs,
    accDocs,
    payDocs,
    inboxDocs,
    notifDocs,
    auditDocs,
    aiLogDocs,
    briefDoc,
    reports,
    metrics,
  ] = await Promise.all([
    getShopSettingsForServer(db),
    cols.categories.find({}).sort({ order: 1 }).toArray(),
    cols.products.find({}).toArray(),
    cols.users.find({}).toArray(),
    cols.applications.find({}).sort({ createdAt: -1 }).toArray(),
    cols.accounts.find({}).sort({ deliveryDate: -1 }).toArray(),
    cols.payments.find({}).sort({ createdAt: -1 }).toArray(),
    cols.inbox.find({}).sort({ createdAt: -1 }).limit(200).toArray(),
    cols.notifications.find({}).sort({ createdAt: -1 }).limit(200).toArray(),
    cols.auditLogs.find({}).sort({ createdAt: -1 }).limit(300).toArray(),
    cols.aiLogs.find({}).sort({ createdAt: -1 }).limit(120).toArray(),
    cols.aiInsights.findOne({ _id: 'daily_brief' }),
    buildReportsSnapshot(db),
    buildMetricsSnapshot(db),
  ]);

  const aiDetails = getAdminAiDetails();
  const plainBrief = stripMongoId<DailyBriefInsight>(briefDoc);

  return {
    settings: structuredClone(settings),
    categories: stripMongoIds<Category>(catDocs),
    products: stripMongoIds<Product>(prodDocs),
    users: stripMongoIds<UserProfile>(userDocs).map(sanitizeUserForAdmin),
    applications: stripMongoIds<InstallmentApplication>(appDocs).map(sanitizeApplicationForAdmin),
    accounts: stripMongoIds<InstallmentAccount>(accDocs),
    payments: stripMongoIds<KistPayment>(payDocs).map(sanitizePaymentForAdmin),
    inbox: stripMongoIds<InboxMessage>(inboxDocs),
    notifications: stripMongoIds<InAppNotification>(notifDocs),
    auditLogs: stripMongoIds<AuditLogEntry>(auditDocs),
    aiLogs: stripMongoIds<AiLogEntry>(aiLogDocs),
    dailyBrief: plainBrief,
    reports,
    metrics,
    aiDetails,
    aiKeyConfigured: aiDetails.apiKeyConfigured,
    cloudinaryConfigured: getCloudinaryCredentials().configured,
  };
}

export async function tryGetAdminDashboardData(): Promise<
  { ok: true; data: AdminDashboardBundle } | { ok: false; dbUnavailable: boolean }
> {
  try {
    const data = await getAdminDashboardData();
    return { ok: true, data };
  } catch (err) {
    if (err instanceof DbUnavailableError) {
      return { ok: false, dbUnavailable: true };
    }
    throw err;
  }
}
