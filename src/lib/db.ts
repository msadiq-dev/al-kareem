import { MongoClient, type ClientSession, type Db } from 'mongodb';
import { env } from './env';
import { hashPassword, verifyPasswordHash } from './password';
import { createInitialShopSettings, SEED_CATEGORIES } from './seedData';
import type {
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
  throw new Error('src/lib/db.ts is server-only and must never be imported in browser code.');
}

export interface AuthSecretDoc {
  _id: string;
  hash: string;
  updatedAt: string;
}

export interface ChatSessionDoc {
  _id: string;
  userId?: string;
  messages: { role: 'user' | 'assistant'; text: string; createdAt: string }[];
  updatedAt: Date;
  expireAt: Date;
}

export interface AiUsageDoc {
  _id: string;
  day: string;
  userKey: string;
  feature: string;
  count: number;
  expireAt: Date;
}

export interface RateLimitDoc {
  _id: string;
  count: number;
  resetAt: Date;
}

export interface SupplierPriceListDoc {
  _id: string;
  id: string;
  fileName: string;
  mimeType: string;
  publicId?: string;
  url?: string;
  itemCount: number;
  createdBy: string;
  createdAt: string;
}

export interface CounterDoc {
  _id: string;
  seq: number;
}

export class DbUnavailableError extends Error {
  statusCode = 503;
  constructor(message = 'Database connection is unavailable or still starting. Please retry shortly.') {
    super(message);
    this.name = 'DbUnavailableError';
  }
}

interface MongoCache {
  client: MongoClient | null;
  db: Db | null;
  dbReady: boolean;
  lastDbError: string | null;
  lastFailedAt: number;
  connectAttemptPromise: Promise<boolean> | null;
  retryTimer: ReturnType<typeof setTimeout> | null;
  shuttingDown: boolean;
  indexesEnsured: boolean;
}

const globalForMongo = globalThis as typeof globalThis & {
  __alsadieMongoCache?: MongoCache;
};

const mongoCache: MongoCache =
  globalForMongo.__alsadieMongoCache ??
  (globalForMongo.__alsadieMongoCache = {
    client: null,
    db: null,
    dbReady: false,
    lastDbError: null,
    lastFailedAt: 0,
    connectAttemptPromise: null,
    retryTimer: null,
    shuttingDown: false,
    indexesEnsured: false,
  });

function resolveDbName(uri: string): string {
  if (env.mongodbDbName) return env.mongodbDbName;
  const match = uri.match(/^mongodb(?:\+srv)?:\/\/[^/]+\/([^?]+)/i);
  if (match && match[1] && match[1].trim()) {
    try {
      return decodeURIComponent(match[1].trim());
    } catch {
      return match[1].trim();
    }
  }
  return 'alsadie';
}

export function normalizePhoneDigits(phone: string): string {
  return phone.replace(/\D/g, '');
}

export function phoneDigitVariants(phone: string): string[] {
  const digits = normalizePhoneDigits(phone);
  if (!digits) return [];
  const variants = new Set<string>([digits]);
  if (digits.startsWith('0092') && digits.length >= 13) {
    const core = digits.slice(4);
    variants.add(`0${core}`);
    variants.add(`92${core}`);
  } else if (digits.startsWith('92') && digits.length === 12) {
    const core = digits.slice(2);
    variants.add(`0${core}`);
    variants.add(`0092${core}`);
  } else if (digits.startsWith('0') && digits.length === 11) {
    const core = digits.slice(1);
    variants.add(`92${core}`);
    variants.add(`0092${core}`);
  }
  return Array.from(variants);
}

async function resetMongoCache(errorMessage?: string): Promise<void> {
  const prevClient = mongoCache.client;
  mongoCache.client = null;
  mongoCache.db = null;
  mongoCache.dbReady = false;
  mongoCache.indexesEnsured = false;
  mongoCache.connectAttemptPromise = null;
  if (errorMessage) {
    mongoCache.lastDbError = errorMessage;
    mongoCache.lastFailedAt = Date.now();
  }
  if (prevClient) {
    try {
      await prevClient.close();
    } catch {
      // Ignore close errors while resetting a failed connection
    }
  }
}

/**
 * Ensures indexes and seeds ONLY first-run shop Settings (from NEXT_PUBLIC_SHOP_* defaults),
 * default categories (if empty), and the Admin account (from ADMIN_PHONE & ADMIN_PASSWORD).
 * Demo/sample products and sample customers are NEVER auto-inserted in production;
 * run `npm run seed` (`scripts/seed-sample-data.ts`) explicitly if needed.
 */
async function ensurePaymentsTransactionIndex(db: Db): Promise<void> {
  const col = db.collection('payments');
  const keys = { transactionId: 1 } as const;
  const opts = {
    name: 'transactionId_1',
    unique: true,
    partialFilterExpression: {
      transactionId: { $type: 'string' },
      status: { $in: ['Pending Verification', 'Verified'] },
    },
  };
  try {
    await col.createIndex(keys, opts);
  } catch (err: unknown) {
    const mongoErr = err as { code?: number; codeName?: string } | null;
    const isConflict =
      mongoErr?.code === 85 ||
      mongoErr?.code === 86 ||
      mongoErr?.codeName === 'IndexOptionsConflict' ||
      mongoErr?.codeName === 'IndexKeySpecsConflict';
    if (!isConflict) throw err;
    await col.dropIndex('transactionId_1');
    await col.createIndex(keys, opts);
  }
}

async function ensureIndexesAndSeed(db: Db): Promise<void> {
  if (mongoCache.indexesEnsured) return;

  await Promise.all([
    db.collection('categories').createIndex({ slug: 1 }, { unique: true }),
    db.collection('categories').createIndex({ order: 1 }),
    db.collection('products').createIndex({ slug: 1 }, { unique: true }),
    db.collection('products').createIndex({ categorySlug: 1, isActive: 1 }),
    db.collection('products').createIndex({ isActive: 1, name: 1 }),
    db.collection('products').createIndex({ stock: 1 }),
    db.collection('users').createIndex({ phoneNormalized: 1 }, { unique: true }),
    db.collection('users').createIndex({ role: 1 }),
    db.collection('users').createIndex({ role: 1, isBlocked: 1 }),
    db.collection('applications').createIndex({ applicationNo: 1 }, { unique: true }),
    db.collection('applications').createIndex({ customerId: 1, createdAt: -1 }),
    db.collection('applications').createIndex({ status: 1, createdAt: -1 }),
    db.collection('applications').createIndex(
      { customerId: 1, idempotencyKey: 1 },
      { unique: true, partialFilterExpression: { idempotencyKey: { $type: 'string' } } }
    ),
    db.collection('accounts').createIndex({ accountNo: 1 }, { unique: true }),
    db.collection('accounts').createIndex({ customerId: 1, status: 1 }),
    db.collection('accounts').createIndex({ status: 1, 'kists.status': 1, 'kists.dueDate': 1 }),
    db.collection('accounts').createIndex({ status: 1, deliveryDate: -1 }),
    db.collection('payments').createIndex({ accountId: 1, status: 1 }),
    db.collection('payments').createIndex({ customerId: 1, createdAt: -1 }),
    db.collection('payments').createIndex({ status: 1, createdAt: -1 }),
    db.collection('payments').createIndex({ status: 1, verifiedAt: -1 }),
    db.collection('payments').createIndex(
      { receiptNo: 1 },
      { unique: true, partialFilterExpression: { receiptNo: { $type: 'string' } } }
    ),
    ensurePaymentsTransactionIndex(db),
    db.collection('payments').createIndex(
      { tidNormalized: 1 },
      {
        unique: true,
        partialFilterExpression: {
          tidNormalized: { $type: 'string' },
          status: { $in: ['Pending Verification', 'Verified'] },
        },
      }
    ),
    db.collection('payments').createIndex(
      { customerId: 1, idempotencyKey: 1 },
      { unique: true, partialFilterExpression: { idempotencyKey: { $type: 'string' } } }
    ),
    db.collection('payments').createIndex({ imageHash: 1 }),
    db.collection('inbox').createIndex({ isSpam: 1, isRead: 1, createdAt: -1 }),
    db.collection('inbox').createIndex({ type: 1, isSpam: 1, isRead: 1, createdAt: -1 }),
    db.collection('notifications').createIndex({ userId: 1, createdAt: -1 }),
    db.collection('auditLogs').createIndex({ createdAt: -1 }),
    db.collection('auditLogs').createIndex({ action: 1, createdAt: -1 }),
    db.collection('auditLogs').createIndex({ entity: 1, createdAt: -1 }),
    db.collection('aiLogs').createIndex({ expireAt: 1 }, { expireAfterSeconds: 0 }),
    db.collection('aiLogs').createIndex({ createdAt: -1 }),
    db.collection('aiUsage').createIndex({ expireAt: 1 }, { expireAfterSeconds: 0 }),
    db.collection('chatSessions').createIndex({ expireAt: 1 }, { expireAfterSeconds: 0 }),
    db.collection('rateLimits').createIndex({ resetAt: 1 }, { expireAfterSeconds: 0 }),
  ]);

  const cols = collections(db);

  // 1. Seed shop settings once from NEXT_PUBLIC_SHOP_* defaults when empty.
  const initialSettings = createInitialShopSettings({
    shopName: env.shopName,
    shopPhone: env.shopPhone,
    shopWhatsapp: env.shopWhatsapp,
    shopAddress: env.shopAddress,
    mapsLink: env.mapsLink,
    aiEnabled: env.aiEnabled,
  });

  await cols.settings.updateOne(
    { _id: 'shop' },
    { $setOnInsert: { _id: 'shop', ...initialSettings } },
    { upsert: true }
  );

  // 2. Seed starter categories if the categories collection is empty.
  const categoryCount = await cols.categories.estimatedDocumentCount();
  if (categoryCount === 0 && SEED_CATEGORIES.length > 0) {
    try {
      await cols.categories.insertMany(
        SEED_CATEGORIES.map((c) => ({ _id: c.id, ...structuredClone(c) })),
        { ordered: false }
      );
    } catch {
      // Ignore concurrent startup duplicate inserts
    }
  }

  // 3. Ensure owner account exists and stays synced strictly from ADMIN_PHONE & ADMIN_PASSWORD.
  if (env.adminPhone && env.adminPassword) {
    const adminPhoneNorm = normalizePhoneDigits(env.adminPhone);
    const existingAdmin = await cols.users.findOne({ role: 'admin' });
    if (!existingAdmin) {
      await cols.users.updateOne(
        { _id: 'admin-owner' },
        {
          $set: {
            phone: env.adminPhone,
            phoneNormalized: adminPhoneNorm,
            role: 'admin',
            isBlocked: false,
          },
          $setOnInsert: {
            _id: 'admin-owner',
            id: 'admin-owner',
            name: `${env.shopName} Owner`,
            city: 'Peshawar',
            aiDocCheckConsent: true,
          },
        },
        { upsert: true }
      );
    } else if (existingAdmin.phoneNormalized !== adminPhoneNorm || existingAdmin.phone !== env.adminPhone || existingAdmin.isBlocked) {
      await cols.users.updateOne(
        { _id: existingAdmin._id },
        { $set: { phone: env.adminPhone, phoneNormalized: adminPhoneNorm, isBlocked: false } }
      );
    }

    const existingSecret = await cols.authSecrets.findOne({ _id: '__admin_passcode__' });
    if (!existingSecret?.hash || !verifyPasswordHash(env.adminPassword, existingSecret.hash)) {
      await cols.authSecrets.updateOne(
        { _id: '__admin_passcode__' },
        { $set: { hash: hashPassword(env.adminPassword), updatedAt: new Date().toISOString() } },
        { upsert: true }
      );
    }
  }

  await db.collection<CounterDoc>('counters').bulkWrite([
    { updateOne: { filter: { _id: 'application' }, update: { $setOnInsert: { seq: 0 } }, upsert: true } },
    { updateOne: { filter: { _id: 'account' }, update: { $setOnInsert: { seq: 1000 } }, upsert: true } },
    { updateOne: { filter: { _id: 'receipt' }, update: { $setOnInsert: { seq: 100 } }, upsert: true } },
  ]);

  mongoCache.indexesEnsured = true;
}

async function connectOnce(): Promise<boolean> {
  if (mongoCache.shuttingDown) return false;
  if (mongoCache.connectAttemptPromise) return mongoCache.connectAttemptPromise;

  mongoCache.connectAttemptPromise = (async () => {
    const uri = env.mongodbUri;
    if (!uri) {
      await resetMongoCache('MONGODB_URI is not configured in environment variables.');
      return false;
    }

    try {
      if (!mongoCache.client) {
        mongoCache.client = new MongoClient(uri, {
          maxPoolSize: 10,
          minPoolSize: 0,
          serverSelectionTimeoutMS: 3500,
          connectTimeoutMS: 4000,
          socketTimeoutMS: 20000,
          retryWrites: true,
          retryReads: true,
        });
        await mongoCache.client.connect();
      }
      const db = mongoCache.client.db(resolveDbName(uri));
      await db.command({ ping: 1 });
      await ensureIndexesAndSeed(db);
      mongoCache.db = db;
      mongoCache.dbReady = true;
      mongoCache.lastDbError = null;
      mongoCache.lastFailedAt = 0;
      return true;
    } catch (err) {
      const message = err instanceof Error ? err.message : 'MongoDB connection failed';
      // Reset the cached client/promise so subsequent requests start fresh instead of reusing a broken client.
      await resetMongoCache(message);
      return false;
    } finally {
      mongoCache.connectAttemptPromise = null;
    }
  })();

  return mongoCache.connectAttemptPromise;
}

/**
 * Legacy no-op in Next.js serverless; kept only while migrating old scripts.
 */
export function startMongoConnectionLoop(): void {
  // Serverless Route Handlers connect lazily per request via requireDb().
}

export async function pingMongo(): Promise<{ connected: boolean }> {
  const activeUri = process.env.MONGODB_URI !== undefined ? process.env.MONGODB_URI.trim() : env.mongodbUri;
  if (!activeUri) {
    return { connected: false };
  }
  const withTimeout = <T>(p: Promise<T>, ms: number, msg: string): Promise<T> =>
    Promise.race([
      p,
      new Promise<never>((_, reject) => {
        const t = setTimeout(() => reject(new Error(msg)), ms);
        t.unref();
      }),
    ]);

  if (!mongoCache.db) {
    try {
      const connected = await withTimeout(connectOnce(), 4000, 'MongoDB connection timed out');
      if (!connected || !mongoCache.db) {
        return { connected: false };
      }
    } catch {
      await resetMongoCache('MongoDB connection timed out');
      return { connected: false };
    }
  }
  try {
    await withTimeout(mongoCache.db.command({ ping: 1 }), 2500, 'MongoDB ping timed out');
    await ensureIndexesAndSeed(mongoCache.db);
    mongoCache.dbReady = true;
    mongoCache.lastDbError = null;
    mongoCache.lastFailedAt = 0;
    return { connected: true };
  } catch {
    await resetMongoCache('MongoDB ping failed');
    return { connected: false };
  }
}

export async function requireDb(): Promise<Db> {
  if (mongoCache.dbReady && mongoCache.db) return mongoCache.db;
  const activeUri = process.env.MONGODB_URI !== undefined ? process.env.MONGODB_URI.trim() : env.mongodbUri;
  if (!activeUri) {
    throw new DbUnavailableError('Database connection is not configured yet.');
  }
  const ok = await connectOnce();
  if (ok && mongoCache.db) return mongoCache.db;
  throw new DbUnavailableError('Database is currently unavailable. Please try again in a few seconds.');
}

/**
 * Fast-failing public DB accessor that short-circuits during recent connection outages
 * so page navigations remain instantaneous instead of stalling on repeated network/auth timeouts.
 */
export async function tryRequireDbPublic(cooldownMs = 15000): Promise<Db> {
  if (mongoCache.dbReady && mongoCache.db) return mongoCache.db;
  if (
    cooldownMs > 0 &&
    mongoCache.lastFailedAt > 0 &&
    Date.now() - mongoCache.lastFailedAt < cooldownMs
  ) {
    throw new DbUnavailableError('Database connection is temporarily unavailable.');
  }
  return requireDb();
}

export function getMongoClient(): MongoClient | null {
  return mongoCache.client;
}

export function isTransactionUnsupportedError(err: unknown): boolean {
  const mongoErr = err as { code?: number; codeName?: string; message?: string } | null;
  if (!mongoErr) return false;
  const msg = (mongoErr.message || '').toLowerCase();
  return (
    mongoErr.code === 20 ||
    mongoErr.codeName === 'IllegalOperation' ||
    msg.includes('transaction numbers are only allowed on a replica set') ||
    msg.includes('transactions are not supported') ||
    msg.includes('sessions are not supported')
  );
}

/**
 * Runs `fn` inside a MongoDB ACID transaction when supported by the deployment (Atlas / replica set).
 * Falls back to non-session execution ONLY for the specific "transactions not supported" error.
 * All other errors (validation, duplicate key, network failures) are rethrown cleanly.
 */
export async function withMongoTransaction<T>(
  fn: (session: ClientSession | undefined) => Promise<T>
): Promise<T> {
  const client = mongoCache.client;
  if (!client) {
    return fn(undefined);
  }
  const session = client.startSession();
  try {
    let result!: T;
    await session.withTransaction(async () => {
      result = await fn(session);
    });
    return result;
  } catch (err: unknown) {
    if (isTransactionUnsupportedError(err)) {
      return fn(undefined);
    }
    throw err;
  } finally {
    await session.endSession().catch(() => {});
  }
}

export async function closeMongo(): Promise<void> {
  mongoCache.shuttingDown = true;
  if (mongoCache.retryTimer) {
    clearTimeout(mongoCache.retryTimer);
    mongoCache.retryTimer = null;
  }
  mongoCache.lastFailedAt = 0;
  await resetMongoCache();
}

export function stripMongoId<T>(doc: (T & { _id?: unknown; phoneNormalized?: string }) | null | undefined): T | null {
  if (!doc) return null;
  const copy = { ...doc };
  delete copy._id;
  delete copy.phoneNormalized;
  return copy as T;
}

export function stripMongoIds<T>(docs: Array<T & { _id?: unknown; phoneNormalized?: string }>): T[] {
  return docs.map((d) => stripMongoId<T>(d)!).filter(Boolean);
}

export async function nextCounter(db: Db, key: 'application' | 'account' | 'receipt', startFloor = 0): Promise<number> {
  const col = db.collection<CounterDoc>('counters');
  const existing = await col.findOne({ _id: key });
  if (!existing && startFloor > 0) {
    await col.updateOne({ _id: key }, { $setOnInsert: { seq: startFloor } }, { upsert: true });
  }
  const res = await col.findOneAndUpdate(
    { _id: key },
    { $inc: { seq: 1 } },
    { upsert: true, returnDocument: 'after' }
  );
  return res?.seq ?? startFloor + 1;
}

export function collections(db: Db) {
  return {
    settings: db.collection<ShopSettings & { _id: string }>('settings'),
    categories: db.collection<Category & { _id: string }>('categories'),
    products: db.collection<Product & { _id: string }>('products'),
    users: db.collection<UserProfile & { _id: string; phoneNormalized: string }>('users'),
    authSecrets: db.collection<AuthSecretDoc>('authSecrets'),
    applications: db.collection<InstallmentApplication & { _id: string; idempotencyKey?: string }>('applications'),
    accounts: db.collection<InstallmentAccount & { _id: string }>('accounts'),
    payments: db.collection<KistPayment & { _id: string; tidNormalized?: string; idempotencyKey?: string }>('payments'),
    inbox: db.collection<InboxMessage & { _id: string }>('inbox'),
    notifications: db.collection<InAppNotification & { _id: string }>('notifications'),
    auditLogs: db.collection<AuditLogEntry & { _id: string }>('auditLogs'),
    aiLogs: db.collection<AiLogEntry & { _id: string; expireAt?: Date }>('aiLogs'),
    aiUsage: db.collection<AiUsageDoc>('aiUsage'),
    aiInsights: db.collection<DailyBriefInsight & { _id: string }>('aiInsights'),
    chatSessions: db.collection<ChatSessionDoc>('chatSessions'),
    supplierPriceLists: db.collection<SupplierPriceListDoc>('supplierPriceLists'),
    rateLimits: db.collection<RateLimitDoc>('rateLimits'),
  };
}
