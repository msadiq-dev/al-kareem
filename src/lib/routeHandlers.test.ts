import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import type { Db } from 'mongodb';
import { createSessionTokenForUser } from './auth';
import { calculateInstallment, generateKistSchedule } from './installment';
import type {
  InstallmentAccount,
  KistPayment,
  ShopSettings,
  UserProfile,
} from '../types/store';

// Ensure test JWT secret is initialized consistently
process.env.JWT_SECRET =
  process.env.JWT_SECRET || 'test-jwt-secret-key-at-least-32-characters-long-12345';

type DocRecord = { _id: string; [key: string]: unknown };

function createInMemoryMongoDb(seed: Record<string, object[]> = {}) {
  const store = new Map<string, Map<string, DocRecord>>();
  for (const [colName, docs] of Object.entries(seed)) {
    const m = new Map<string, DocRecord>();
    for (const raw of docs) {
      const d = raw as DocRecord;
      m.set(String(d._id), structuredClone(d));
    }
    store.set(colName, m);
  }

  function matchesFilter(doc: DocRecord, filter: Record<string, unknown>): boolean {
    for (const [k, cond] of Object.entries(filter || {})) {
      if (k === '$or' && Array.isArray(cond)) {
        if (!cond.some((sub) => matchesFilter(doc, sub as Record<string, unknown>))) {
          return false;
        }
        continue;
      }
      const val = doc[k];
      if (cond && typeof cond === 'object' && !Array.isArray(cond) && !(cond instanceof Date)) {
        const c = cond as Record<string, unknown>;
        if ('$exists' in c) {
          const exists = val !== undefined && val !== null;
          if (Boolean(c.$exists) !== exists) return false;
        }
        if ('$in' in c && Array.isArray(c.$in)) {
          if (!c.$in.includes(val)) return false;
        }
        if ('$ne' in c) {
          if (val === c.$ne) return false;
        }
        if ('$gt' in c) {
          if (!(Number(val) > Number(c.$gt))) return false;
        }
        continue;
      }
      if (val !== cond) return false;
    }
    return true;
  }

  function getCol(name: string) {
    if (!store.has(name)) store.set(name, new Map());
    const colMap = store.get(name)!;

    return {
      async findOne(filter: Record<string, unknown> = {}) {
        for (const doc of colMap.values()) {
          if (matchesFilter(doc, filter)) return structuredClone(doc);
        }
        return null;
      },
      find(filter: Record<string, unknown> = {}) {
        const list = Array.from(colMap.values())
          .filter((doc) => matchesFilter(doc, filter))
          .map((d) => structuredClone(d));
        return {
          sort() {
            return this;
          },
          limit(n: number) {
            list.splice(n);
            return this;
          },
          async toArray() {
            return list;
          },
        };
      },
      async countDocuments(filter: Record<string, unknown> = {}) {
        let count = 0;
        for (const doc of colMap.values()) {
          if (matchesFilter(doc, filter)) count++;
        }
        return count;
      },
      async estimatedDocumentCount() {
        return colMap.size;
      },
      async insertOne(doc: DocRecord) {
        const id = String(doc._id ?? crypto.randomUUID());
        if (colMap.has(id)) {
          const err = new Error('E11000 duplicate key error') as Error & { code?: number };
          err.code = 11000;
          throw err;
        }
        colMap.set(id, structuredClone({ ...doc, _id: id }));
        return { insertedId: id };
      },
      async updateOne(
        filter: Record<string, unknown>,
        update: Record<string, unknown>,
        options?: { upsert?: boolean }
      ) {
        let target: DocRecord | null = null;
        for (const doc of colMap.values()) {
          if (matchesFilter(doc, filter)) {
            target = doc;
            break;
          }
        }
        if (!target && options?.upsert) {
          target = { _id: String(filter._id || crypto.randomUUID()), ...filter } as DocRecord;
          if (update.$setOnInsert && typeof update.$setOnInsert === 'object') {
            Object.assign(target, structuredClone(update.$setOnInsert));
          }
          colMap.set(String(target._id), target);
        }
        if (target) {
          if (update.$set && typeof update.$set === 'object') {
            Object.assign(target, structuredClone(update.$set));
          }
          if (update.$inc && typeof update.$inc === 'object') {
            for (const [ik, iv] of Object.entries(update.$inc as Record<string, number>)) {
              target[ik] = Number(target[ik] || 0) + Number(iv);
            }
          }
          if (update.$unset && typeof update.$unset === 'object') {
            for (const uk of Object.keys(update.$unset as Record<string, unknown>)) {
              delete target[uk];
            }
          }
        }
        return { modifiedCount: target ? 1 : 0 };
      },
      async findOneAndUpdate(
        filter: Record<string, unknown>,
        update: Record<string, unknown>,
        options?: { upsert?: boolean; returnDocument?: 'after' | 'before' }
      ) {
        let target: DocRecord | null = null;
        for (const doc of colMap.values()) {
          if (matchesFilter(doc, filter)) {
            target = doc;
            break;
          }
        }
        if (!target && options?.upsert) {
          target = { _id: String(filter._id || crypto.randomUUID()) } as DocRecord;
          if (update.$setOnInsert && typeof update.$setOnInsert === 'object') {
            Object.assign(target, structuredClone(update.$setOnInsert));
          }
          colMap.set(String(target._id), target);
        }
        if (!target) return null;
        const before = structuredClone(target);
        if (update.$set && typeof update.$set === 'object') {
          Object.assign(target, structuredClone(update.$set));
        }
        if (update.$inc && typeof update.$inc === 'object') {
          for (const [ik, iv] of Object.entries(update.$inc as Record<string, number>)) {
            target[ik] = Number(target[ik] || 0) + Number(iv);
          }
        }
        return options?.returnDocument === 'before' ? before : structuredClone(target);
      },
      async replaceOne(filter: Record<string, unknown>, doc: Record<string, unknown>, options?: { upsert?: boolean }) {
        const id = String(filter._id || doc._id || crypto.randomUUID());
        if (colMap.has(id) || options?.upsert) {
          colMap.set(id, structuredClone({ ...doc, _id: id }));
        }
      },
      async deleteOne(filter: Record<string, unknown>) {
        for (const [id, doc] of colMap.entries()) {
          if (matchesFilter(doc, filter)) {
            colMap.delete(id);
            return { deletedCount: 1 };
          }
        }
        return { deletedCount: 0 };
      },
    };
  }

  return {
    collection: (name: string) => getCol(name),
    async command() {
      return { ok: 1 };
    },
  } as unknown as Db;
}

function setGlobalMockDb(mockDb: Db | null) {
  const g = globalThis as typeof globalThis & {
    __alsadieMongoCache?: {
      client: unknown;
      db: Db | null;
      dbReady: boolean;
      lastDbError: string | null;
      connectAttemptPromise: Promise<boolean> | null;
      retryTimer: ReturnType<typeof setTimeout> | null;
      shuttingDown: boolean;
      indexesEnsured: boolean;
    };
  };
  if (!g.__alsadieMongoCache) {
    g.__alsadieMongoCache = {
      client: null,
      db: mockDb,
      dbReady: Boolean(mockDb),
      lastDbError: null,
      connectAttemptPromise: null,
      retryTimer: null,
      shuttingDown: false,
      indexesEnsured: Boolean(mockDb),
    };
  } else {
    g.__alsadieMongoCache.client = null;
    g.__alsadieMongoCache.db = mockDb;
    g.__alsadieMongoCache.dbReady = Boolean(mockDb);
    g.__alsadieMongoCache.lastDbError = null;
    g.__alsadieMongoCache.connectAttemptPromise = null;
    g.__alsadieMongoCache.indexesEnsured = Boolean(mockDb);
  }
}

function makeBaseSettings(): ShopSettings {
  return {
    shopName: 'AL-Sadie',
    tagline: '',
    phones: ['091-1234567'],
    whatsapp: '923001234567',
    address: 'Warsak Road',
    city: 'Peshawar',
    timings: 'Mon-Sat',
    mapLink: '',
    minAdvancePercent: 20,
    graceDays: 5,
    lateFee: { type: 'fixed', amount: 200 },
    earlySettlementRebatePercent: 25,
    plans: [{ months: 6, mode: 'percent', markupPercent: 15, isActive: true }],
    paymentAccounts: [],
    ai: {
      enabled: false,
      dailyLimitPerUser: 5,
      dailyGlobalCap: 100,
      productWriterDailyLimit: 10,
      monthlyCostAlertUsd: 50,
      chatbotGreeting: 'Salam',
      features: {
        chatbot: false,
        smartSearch: false,
        advisor: false,
        productWriter: false,
        priceImport: false,
        paymentCheck: false,
        docCheck: false,
        applicationSummary: false,
        reminderWriter: false,
        dailyBrief: false,
        businessAssistant: false,
        inboxTriage: false,
      },
    },
  };
}

test('Route Handlers: EVERY /api/admin/* route returns 401 when unauthenticated and 403 for a customer session', async () => {
  const customer: UserProfile & { _id: string; phoneNormalized: string } = {
    _id: 'cust-1',
    id: 'cust-1',
    name: 'Test Customer',
    phone: '03001112233',
    phoneNormalized: '03001112233',
    role: 'customer',
    isBlocked: false,
    aiDocCheckConsent: false,
  };
  const owner: UserProfile & { _id: string; phoneNormalized: string } = {
    _id: 'admin-owner',
    id: 'admin-owner',
    name: 'Shop Owner',
    phone: '03009998877',
    phoneNormalized: '03009998877',
    role: 'admin',
    isBlocked: false,
    aiDocCheckConsent: true,
  };

  const mockDb = createInMemoryMongoDb({
    users: [customer, owner],
    settings: [{ _id: 'shop', ...makeBaseSettings() }],
  });
  setGlobalMockDb(mockDb);

  const customerToken = await createSessionTokenForUser({ id: customer.id, role: 'customer' });

  const idCtx = { params: Promise.resolve({ id: 'test-id-1' }) };
  const adminRoutes: Array<{
    name: string;
    call: (req: Request) => Promise<Response>;
    method: string;
    body?: string;
  }> = [
    { name: 'GET /api/admin/status', method: 'GET', call: async (r) => (await import('../app/api/admin/status/route')).GET(r) },
    { name: 'GET /api/admin/customers', method: 'GET', call: async (r) => (await import('../app/api/admin/customers/route')).GET(r) },
    { name: 'GET /api/admin/inbox', method: 'GET', call: async (r) => (await import('../app/api/admin/inbox/route')).GET(r) },
    { name: 'GET /api/admin/settings', method: 'GET', call: async (r) => (await import('../app/api/admin/settings/route')).GET(r) },
    { name: 'GET /api/admin/ai/logs', method: 'GET', call: async (r) => (await import('../app/api/admin/ai/logs/route')).GET(r) },
    { name: 'GET /api/admin/media', method: 'GET', call: async (r) => (await import('../app/api/admin/media/route')).GET(r) },
    { name: 'POST /api/admin/products', method: 'POST', body: '{}', call: async (r) => (await import('../app/api/admin/products/route')).POST(r) },
    { name: 'PATCH /api/admin/products/[id]', method: 'PATCH', body: '{}', call: async (r) => (await import('../app/api/admin/products/[id]/route')).PATCH(r, idCtx) },
    { name: 'POST /api/admin/products/[id]/restore-plans', method: 'POST', body: '{}', call: async (r) => (await import('../app/api/admin/products/[id]/restore-plans/route')).POST(r, idCtx) },
    { name: 'POST /api/admin/products/bulk-import', method: 'POST', body: '{}', call: async (r) => (await import('../app/api/admin/products/bulk-import/route')).POST(r) },
    { name: 'POST /api/admin/products/apply-category-plans', method: 'POST', body: '{}', call: async (r) => (await import('../app/api/admin/products/apply-category-plans/route')).POST(r) },
    { name: 'POST /api/admin/categories', method: 'POST', body: '{}', call: async (r) => (await import('../app/api/admin/categories/route')).POST(r) },
    { name: 'PATCH /api/admin/categories/[id]', method: 'PATCH', body: '{}', call: async (r) => (await import('../app/api/admin/categories/[id]/route')).PATCH(r, idCtx) },
    { name: 'PATCH /api/admin/settings', method: 'PATCH', body: '{}', call: async (r) => (await import('../app/api/admin/settings/route')).PATCH(r) },
    { name: 'PATCH /api/admin/applications/[id]', method: 'PATCH', body: '{}', call: async (r) => (await import('../app/api/admin/applications/[id]/route')).PATCH(r, idCtx) },
    { name: 'PATCH /api/admin/accounts/[id]', method: 'PATCH', body: '{}', call: async (r) => (await import('../app/api/admin/accounts/[id]/route')).PATCH(r, idCtx) },
    { name: 'PATCH /api/admin/payments/[id]', method: 'PATCH', body: '{}', call: async (r) => (await import('../app/api/admin/payments/[id]/route')).PATCH(r, idCtx) },
    { name: 'POST /api/admin/payments/cash', method: 'POST', body: '{}', call: async (r) => (await import('../app/api/admin/payments/cash/route')).POST(r) },
    { name: 'PATCH /api/admin/customers/[id]', method: 'PATCH', body: '{}', call: async (r) => (await import('../app/api/admin/customers/[id]/route')).PATCH(r, idCtx) },
    { name: 'DELETE /api/admin/customers/[id]', method: 'DELETE', call: async (r) => (await import('../app/api/admin/customers/[id]/route')).DELETE(r, idCtx) },
    { name: 'PATCH /api/admin/inbox/[id]', method: 'PATCH', body: '{}', call: async (r) => (await import('../app/api/admin/inbox/[id]/route')).PATCH(r, idCtx) },
    { name: 'POST /api/admin/images/import', method: 'POST', body: '{}', call: async (r) => (await import('../app/api/admin/images/import/route')).POST(r) },
    { name: 'POST /api/admin/cron/daily', method: 'POST', body: '{}', call: async (r) => (await import('../app/api/admin/cron/daily/route')).POST(r) },
    { name: 'POST /api/admin/ai/product-draft', method: 'POST', body: '{}', call: async (r) => (await import('../app/api/admin/ai/product-draft/route')).POST(r) },
    { name: 'POST /api/admin/ai/translate', method: 'POST', body: '{}', call: async (r) => (await import('../app/api/admin/ai/translate/route')).POST(r) },
    { name: 'POST /api/admin/ai/alt-text', method: 'POST', body: '{}', call: async (r) => (await import('../app/api/admin/ai/alt-text/route')).POST(r) },
    { name: 'POST /api/admin/ai/price-import', method: 'POST', body: '{}', call: async (r) => (await import('../app/api/admin/ai/price-import/route')).POST(r) },
    { name: 'POST /api/admin/ai/plan-extract', method: 'POST', body: '{}', call: async (r) => (await import('../app/api/admin/ai/plan-extract/route')).POST(r) },
    { name: 'POST /api/admin/ai/payment-check', method: 'POST', body: '{}', call: async (r) => (await import('../app/api/admin/ai/payment-check/route')).POST(r) },
    { name: 'POST /api/admin/ai/application-summary', method: 'POST', body: '{}', call: async (r) => (await import('../app/api/admin/ai/application-summary/route')).POST(r) },
    { name: 'POST /api/admin/ai/reminder', method: 'POST', body: '{}', call: async (r) => (await import('../app/api/admin/ai/reminder/route')).POST(r) },
    { name: 'POST /api/admin/ai/brief', method: 'POST', body: '{}', call: async (r) => (await import('../app/api/admin/ai/brief/route')).POST(r) },
    { name: 'POST /api/admin/ai/ask', method: 'POST', body: '{}', call: async (r) => (await import('../app/api/admin/ai/ask/route')).POST(r) },
    { name: 'GET /api/admin/ai/test', method: 'GET', call: async (r) => (await import('../app/api/admin/ai/test/route')).GET(r) },
    { name: 'POST /api/admin/ai/test', method: 'POST', body: '{}', call: async (r) => (await import('../app/api/admin/ai/test/route')).POST(r) },
  ];

  for (const route of adminRoutes) {
    const anonReq = new Request('http://localhost/api/admin/test', {
      method: route.method,
      ...(route.body ? { body: route.body, headers: { 'content-type': 'application/json' } } : {}),
    });
    const anonRes = await route.call(anonReq);
    assert.equal(anonRes.status, 401, `Expected 401 unauthenticated for ${route.name}, got ${anonRes.status}`);

    const custReq = new Request('http://localhost/api/admin/test', {
      method: route.method,
      headers: {
        cookie: `alsadie_session=${customerToken}`,
        ...(route.body ? { 'content-type': 'application/json' } : {}),
      },
      ...(route.body ? { body: route.body } : {}),
    });
    const custRes = await route.call(custReq);
    assert.equal(custRes.status, 403, `Expected 403 forbidden for customer on ${route.name}, got ${custRes.status}`);
  }
});

test('Route Handlers: blocked customer is rejected immediately with 403 on the next request (and cookie cleared)', async () => {
  const customer: UserProfile & { _id: string; phoneNormalized: string } = {
    _id: 'cust-block-1',
    id: 'cust-block-1',
    name: 'Blocked Soon',
    phone: '03005551122',
    phoneNormalized: '03005551122',
    role: 'customer',
    isBlocked: false,
    aiDocCheckConsent: false,
  };
  const mockDb = createInMemoryMongoDb({ users: [customer] });
  setGlobalMockDb(mockDb);

  const token = await createSessionTokenForUser({ id: customer.id, role: 'customer' });
  const { GET: meGet } = await import('../app/api/auth/me/route');
  const { GET: portalGet } = await import('../app/api/me/portal/route');

  // Initially authenticated
  const okRes = await meGet(
    new Request('http://localhost/api/auth/me', {
      headers: { cookie: `alsadie_session=${token}` },
    })
  );
  assert.equal(okRes.status, 200);

  // Admin blocks customer in DB
  await (mockDb.collection('users') as unknown as {
    updateOne: (f: Record<string, unknown>, u: Record<string, unknown>) => Promise<unknown>;
  }).updateOne({ _id: customer.id }, { $set: { isBlocked: true } });

  // Next request on /api/auth/me returns 403 & clears cookie
  const blockedMe = await meGet(
    new Request('http://localhost/api/auth/me', {
      headers: { cookie: `alsadie_session=${token}` },
    })
  );
  assert.equal(blockedMe.status, 403);
  assert.ok((blockedMe.headers.get('set-cookie') || '').includes('alsadie_session=;'));

  // Next request on /api/me/portal also returns 403
  const blockedPortal = await portalGet(
    new Request('http://localhost/api/me/portal', {
      headers: { cookie: `alsadie_session=${token}` },
    })
  );
  assert.equal(blockedPortal.status, 403);
});

test('Route Handlers: payment reject->verify returns 409 and verify->reject returns 409', async () => {
  const terms = calculateInstallment(100_000, 20_000, 6, 15, 20);
  const account: InstallmentAccount & { _id: string } = {
    _id: 'acc-rh-1',
    id: 'acc-rh-1',
    accountNo: 'ACC-3001',
    applicationId: 'app-rh-1',
    customerId: 'cust-1',
    customerName: 'Ali',
    customerPhone: '03001234567',
    productName: 'Fridge',
    productSlug: 'fridge',
    terms,
    deliveryDate: '2026-06-01T00:00:00.000Z',
    firstDueDate: '2026-07-01T00:00:00.000Z',
    totalPayable: terms.totalPayable,
    totalPaid: 0,
    balance: terms.totalPayable,
    status: 'Active',
    kists: generateKistSchedule('acc-rh-1', terms, '2026-07-01T00:00:00.000Z'),
  };

  const payA: KistPayment & { _id: string } = {
    _id: 'pay-rh-a',
    id: 'pay-rh-a',
    accountId: 'acc-rh-1',
    accountNo: 'ACC-3001',
    customerId: 'cust-1',
    customerName: 'Ali',
    productName: 'Fridge',
    amount: 15_000,
    method: 'JazzCash',
    transactionId: 'JC111',
    paidOn: '2026-06-05T00:00:00.000Z',
    senderInfo: 'Ali',
    status: 'Pending Verification',
    allocations: [],
    source: 'online',
    createdAt: '2026-06-05T00:00:00.000Z',
  };

  const payB: KistPayment & { _id: string } = {
    ...payA,
    _id: 'pay-rh-b',
    id: 'pay-rh-b',
    transactionId: 'JC222',
  };

  const owner: UserProfile & { _id: string; phoneNormalized: string } = {
    _id: 'admin-owner',
    id: 'admin-owner',
    name: 'Shop Owner',
    phone: '03009998877',
    phoneNormalized: '03009998877',
    role: 'admin',
    isBlocked: false,
    aiDocCheckConsent: true,
  };

  const mockDb = createInMemoryMongoDb({
    users: [owner],
    settings: [{ _id: 'shop', ...makeBaseSettings() }],
    accounts: [account],
    payments: [payA, payB],
    counters: [{ _id: 'receipt', seq: 100 }],
  });
  setGlobalMockDb(mockDb);

  const adminToken = await createSessionTokenForUser({ id: owner.id, role: 'admin' });
  const { PATCH } = await import('../app/api/admin/payments/[id]/route');

  // Case 1: reject then verify => second call returns 409
  const rej1 = await PATCH(
    new Request('http://localhost/api/admin/payments/pay-rh-a', {
      method: 'PATCH',
      headers: {
        cookie: `alsadie_session=${adminToken}`,
        'content-type': 'application/json',
      },
      body: JSON.stringify({ action: 'reject', rejectReason: 'Wrong TID' }),
    }),
    { params: Promise.resolve({ id: 'pay-rh-a' }) }
  );
  assert.equal(rej1.status, 200);

  const verAfterRej = await PATCH(
    new Request('http://localhost/api/admin/payments/pay-rh-a', {
      method: 'PATCH',
      headers: {
        cookie: `alsadie_session=${adminToken}`,
        'content-type': 'application/json',
      },
      body: JSON.stringify({ action: 'verify' }),
    }),
    { params: Promise.resolve({ id: 'pay-rh-a' }) }
  );
  assert.equal(verAfterRej.status, 409);

  // Case 2: verify then reject => second call returns 409
  const ver1 = await PATCH(
    new Request('http://localhost/api/admin/payments/pay-rh-b', {
      method: 'PATCH',
      headers: {
        cookie: `alsadie_session=${adminToken}`,
        'content-type': 'application/json',
      },
      body: JSON.stringify({ action: 'verify' }),
    }),
    { params: Promise.resolve({ id: 'pay-rh-b' }) }
  );
  assert.equal(ver1.status, 200);

  const rejAfterVer = await PATCH(
    new Request('http://localhost/api/admin/payments/pay-rh-b', {
      method: 'PATCH',
      headers: {
        cookie: `alsadie_session=${adminToken}`,
        'content-type': 'application/json',
      },
      body: JSON.stringify({ action: 'reject', rejectReason: 'Late reject' }),
    }),
    { params: Promise.resolve({ id: 'pay-rh-b' }) }
  );
  assert.equal(rejAfterVer.status, 409);
});

test('Route Handlers: /api/health returns exact { success: true, db: "connected" } (200) and { success: false, db: "disconnected" } (503)', async () => {
  const prevUri = process.env.MONGODB_URI;
  const { GET: healthGet } = await import('../app/api/health/route');

  try {
    process.env.MONGODB_URI = 'mongodb://localhost:27017/alsadie_test';
    const mockDb = createInMemoryMongoDb();
    setGlobalMockDb(mockDb);

    const okRes = await healthGet();
    assert.equal(okRes.status, 200);
    assert.deepEqual(await okRes.json(), { success: true, db: 'connected' });

    delete process.env.MONGODB_URI;
    process.env.MONGODB_URI = '';
    setGlobalMockDb(null);

    const downRes = await healthGet();
    assert.equal(downRes.status, 503);
    assert.deepEqual(await downRes.json(), { success: false, db: 'disconnected' });
  } finally {
    if (prevUri === undefined) delete process.env.MONGODB_URI;
    else process.env.MONGODB_URI = prevUri;
  }
});

test('Route Handlers: /api/ai/doc-check rejects raw imageDataUrl and enforces consent; /api/ai/chat falls back gracefully when AI is disabled', async () => {
  const customerNoConsent: UserProfile & { _id: string; phoneNormalized: string } = {
    _id: 'cust-ai-1',
    id: 'cust-ai-1',
    name: 'No Consent Customer',
    phone: '03001119988',
    phoneNormalized: '03001119988',
    role: 'customer',
    isBlocked: false,
    aiDocCheckConsent: false,
  };
  const mockDb = createInMemoryMongoDb({
    users: [customerNoConsent],
    settings: [{ _id: 'shop', ...makeBaseSettings() }],
  });
  setGlobalMockDb(mockDb);

  const token = await createSessionTokenForUser({ id: customerNoConsent.id, role: 'customer' });
  const { POST: docCheckPost } = await import('../app/api/ai/doc-check/route');

  // 1. Rejects raw imageDataUrl bytes
  const rawBytesRes = await docCheckPost(
    new Request('http://localhost/api/ai/doc-check', {
      method: 'POST',
      headers: {
        cookie: `alsadie_session=${token}`,
        'content-type': 'application/json',
      },
      body: JSON.stringify({
        expectedType: 'cnic_front',
        fileName: 'cnic.jpg',
        imageDataUrl: 'data:image/jpeg;base64,/9j/4AAQ',
      }),
    })
  );
  assert.equal(rawBytesRes.status, 400);

  // 2. Skips cleanly if customer consent is false
  const noConsentRes = await docCheckPost(
    new Request('http://localhost/api/ai/doc-check', {
      method: 'POST',
      headers: {
        cookie: `alsadie_session=${token}`,
        'content-type': 'application/json',
      },
      body: JSON.stringify({
        expectedType: 'cnic_front',
        fileName: 'cnic.jpg',
        publicId: `al-sadie/private/docs/${customerNoConsent.id}/cnic.jpg`,
      }),
    })
  );
  assert.equal(noConsentRes.status, 200);
  const noConsentJson = await noConsentRes.json();
  assert.equal(noConsentJson.data.skipped, true);

  // 3. /api/ai/chat fails gracefully when AI is switched off
  const { POST: chatPost } = await import('../app/api/ai/chat/route');
  const chatRes = await chatPost(
    new Request('http://localhost/api/ai/chat', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ sessionId: 's1', message: 'Hello?' }),
    })
  );
  assert.equal(chatRes.status, 503);
  const chatJson = await chatRes.json();
  assert.equal(chatJson.success, false);
  assert.equal(chatJson.fallback, true);
});

test('Route Handlers: /api/cron/daily rejects missing or wrong CRON_SECRET with 401 and accepts valid Bearer secret', async () => {
  const { env } = await import('./env');
  const prevCron = process.env.CRON_SECRET;
  const activeSecret = env.cronSecret || 'phase7-cron-secret-0123456789abcdef';
  if (!env.cronSecret) {
    process.env.CRON_SECRET = activeSecret;
  }

  try {
    const mockDb = createInMemoryMongoDb({
      settings: [{ _id: 'shop', ...makeBaseSettings() }],
      accounts: [],
    });
    setGlobalMockDb(mockDb);

    const { GET: cronGet } = await import('../app/api/cron/daily/route');

    const noAuth = await cronGet(new Request('http://localhost/api/cron/daily'));
    assert.equal(noAuth.status, 401);

    const wrongLen = await cronGet(
      new Request('http://localhost/api/cron/daily', {
        headers: { authorization: 'Bearer wrong' },
      })
    );
    assert.equal(wrongLen.status, 401);

    const wrongSameLen = await cronGet(
      new Request('http://localhost/api/cron/daily', {
        headers: { authorization: `Bearer ${'x'.repeat(activeSecret.length)}` },
      })
    );
    assert.equal(wrongSameLen.status, 401);

    const validRes = await cronGet(
      new Request('http://localhost/api/cron/daily', {
        headers: { authorization: `Bearer ${activeSecret}` },
      })
    );
    assert.equal(validRes.status, 200);
    const validJson = await validRes.json();
    assert.equal(validJson.success, true);
  } finally {
    if (prevCron === undefined) delete process.env.CRON_SECRET;
    else process.env.CRON_SECRET = prevCron;
  }
});

test('Phase 7 Env: resolveVercelSiteUrl derives production or preview URL when NEXT_PUBLIC_SITE_URL is unset', async () => {
  const { resolveVercelSiteUrl } = await import('./env');

  assert.equal(
    resolveVercelSiteUrl({
      vercelEnv: 'production',
      vercelUrl: 'alsadie-git-preview.vercel.app',
      vercelProjectProductionUrl: 'alsadie.vercel.app',
    }),
    'https://alsadie.vercel.app'
  );

  assert.equal(
    resolveVercelSiteUrl({
      vercelEnv: 'preview',
      vercelUrl: 'alsadie-git-nextjs-migration.vercel.app',
      vercelProjectProductionUrl: 'alsadie.vercel.app',
    }),
    'https://alsadie-git-nextjs-migration.vercel.app'
  );

  assert.equal(
    resolveVercelSiteUrl({
      explicitSiteUrl: 'https://shop.alsadie.pk/',
      vercelEnv: 'preview',
      vercelUrl: 'alsadie-git-nextjs-migration.vercel.app',
      vercelProjectProductionUrl: 'alsadie.vercel.app',
    }),
    'https://shop.alsadie.pk'
  );
});

