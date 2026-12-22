import test from 'node:test';
import assert from 'node:assert/strict';
import type { Db } from 'mongodb';
import {
  buildManualWhatsAppHref,
  evaluateCustomerAnonymiseEligibility,
  formatAiStatusBadge,
} from './adminOpsPure';
import { getCustomersPage, getInboxPage } from './adminOpsQueries';
import { resolveSessionState } from './auth';
import { SESSION_COOKIE_NAME, signSessionJwt } from './jwt';
import { verifyPasswordHash } from './password';
import { toPublicSettings } from './publicStore';
import { SEED_SETTINGS } from './seedData';
import type {
  InboxMessage,
  InstallmentAccount,
  KistPayment,
  ShopSettings,
  UserProfile,
} from '../types/store';
import {
  DELETE as deleteCustomer,
  PATCH as patchCustomer,
} from '../app/api/admin/customers/[id]/route';
import { GET as getPublicProducts } from '../app/api/products/route';

type DocRecord = Record<string, unknown>;

function matchesQuery(doc: DocRecord, query: DocRecord): boolean {
  for (const [key, cond] of Object.entries(query)) {
    if (key === '$or' && Array.isArray(cond)) {
      if (!cond.some((sub) => matchesQuery(doc, sub as DocRecord))) return false;
      continue;
    }
    const val = doc[key];
    if (cond && typeof cond === 'object' && !Array.isArray(cond)) {
      const op = cond as DocRecord;
      if ('$ne' in op && val === op.$ne) return false;
      if ('$gt' in op && !(typeof val === 'number' && val > Number(op.$gt))) return false;
      if ('$in' in op && Array.isArray(op.$in) && !op.$in.includes(val)) return false;
      if ('$regex' in op) {
        const re = new RegExp(String(op.$regex), String(op.$options || ''));
        if (typeof val !== 'string' || !re.test(val)) return false;
      }
      continue;
    }
    if (val !== cond) return false;
  }
  return true;
}

function createPhaseFMockDb(seed: {
  users?: Array<UserProfile & { _id: string; phoneNormalized: string }>;
  authSecrets?: Array<{ _id: string; hash: string; updatedAt: string }>;
  accounts?: Array<Partial<InstallmentAccount> & { _id: string }>;
  payments?: Array<Partial<KistPayment> & { _id: string }>;
  applications?: Array<DocRecord>;
  inbox?: Array<InboxMessage & { _id: string }>;
  settings?: Array<ShopSettings & { _id: string }>;
  auditLogs?: Array<DocRecord>;
  notifications?: Array<DocRecord>;
  products?: Array<DocRecord>;
  categories?: Array<DocRecord>;
  aiLogs?: Array<DocRecord>;
}) {
  const store: Record<string, DocRecord[]> = {
    users: (seed.users ?? []).map((d) => ({ ...d })),
    authSecrets: (seed.authSecrets ?? []).map((d) => ({ ...d })),
    accounts: (seed.accounts ?? []).map((d) => ({ ...d })),
    payments: (seed.payments ?? []).map((d) => ({ ...d })),
    applications: (seed.applications ?? []).map((d) => ({ ...d })),
    inbox: (seed.inbox ?? []).map((d) => ({ ...d })),
    settings: (seed.settings ?? [{ _id: 'shop', ...SEED_SETTINGS }]).map((d) => ({ ...d })),
    auditLogs: (seed.auditLogs ?? []).map((d) => ({ ...d })),
    notifications: (seed.notifications ?? []).map((d) => ({ ...d })),
    products: (seed.products ?? []).map((d) => ({ ...d })),
    categories: (seed.categories ?? []).map((d) => ({ ...d })),
    aiLogs: (seed.aiLogs ?? []).map((d) => ({ ...d })),
  };

  function makeCollection(name: string) {
    if (!store[name]) store[name] = [];
    const col = () => store[name];
    return {
      async findOne(query: DocRecord) {
        return col().find((d) => matchesQuery(d, query)) ?? null;
      },
      async countDocuments(query: DocRecord = {}) {
        return col().filter((d) => matchesQuery(d, query)).length;
      },
      async insertOne(doc: DocRecord) {
        col().push({ ...doc });
        return { acknowledged: true, insertedId: doc._id };
      },
      async updateOne(query: DocRecord, update: { $set?: DocRecord; $unset?: DocRecord }, opts?: { upsert?: boolean }) {
        let doc = col().find((d) => matchesQuery(d, query));
        if (!doc && opts?.upsert) {
          doc = { ...query };
          col().push(doc);
        }
        if (!doc) return { matchedCount: 0, modifiedCount: 0 };
        if (update.$set) {
          for (const [k, v] of Object.entries(update.$set)) {
            if (!k.includes('.')) {
              doc[k] = v;
            }
          }
        }
        if (update.$unset) {
          for (const k of Object.keys(update.$unset)) {
            delete doc[k];
          }
        }
        return { matchedCount: 1, modifiedCount: 1 };
      },
      async deleteOne(query: DocRecord) {
        const idx = col().findIndex((d) => matchesQuery(d, query));
        if (idx >= 0) {
          col().splice(idx, 1);
          return { deletedCount: 1 };
        }
        return { deletedCount: 0 };
      },
      async deleteMany(query: DocRecord) {
        const before = col().length;
        store[name] = col().filter((d) => !matchesQuery(d, query));
        return { deletedCount: before - col().length };
      },
      find(query: DocRecord = {}) {
        let rows = col().filter((d) => matchesQuery(d, query));
        const cursor = {
          sort(spec: Record<string, 1 | -1>) {
            const entries = Object.entries(spec);
            rows = [...rows].sort((a, b) => {
              for (const [field, dir] of entries) {
                const av = a[field];
                const bv = b[field];
                if (av === bv) continue;
                if (av === undefined || av === null) return dir;
                if (bv === undefined || bv === null) return -dir;
                return av < bv ? -dir : dir;
              }
              return 0;
            });
            return cursor;
          },
          skip(n: number) {
            rows = rows.slice(n);
            return cursor;
          },
          limit(n: number) {
            rows = rows.slice(0, n);
            return cursor;
          },
          async toArray() {
            return rows.map((r) => ({ ...r }));
          },
        };
        return cursor;
      },
      aggregate(pipeline: DocRecord[]) {
        return {
          async toArray() {
            let rows = [...col()];
            for (const stage of pipeline) {
              if (stage.$match) {
                rows = rows.filter((r) => matchesQuery(r, stage.$match as DocRecord));
              }
              if (stage.$group) {
                const groupSpec = stage.$group as DocRecord;
                const idExpr = groupSpec._id as string;
                const fieldName = idExpr.startsWith('$') ? idExpr.slice(1) : idExpr;
                const buckets = new Map<unknown, DocRecord[]>();
                for (const r of rows) {
                  const key = r[fieldName];
                  if (!buckets.has(key)) buckets.set(key, []);
                  buckets.get(key)!.push(r);
                }
                const out: DocRecord[] = [];
                for (const [k, items] of buckets.entries()) {
                  if (name === 'accounts') {
                    out.push({
                      _id: k,
                      totalAccounts: items.length,
                      activeBalanceAccounts: items.filter((a) => a.status === 'Active' && Number(a.balance || 0) > 0).length,
                      defaultedBalanceAccounts: items.filter((a) => a.status === 'Defaulted' && Number(a.balance || 0) > 0).length,
                      totalOutstandingBalance: items
                        .filter((a) => (a.status === 'Active' || a.status === 'Defaulted') && Number(a.balance || 0) > 0)
                        .reduce((s, a) => s + Number(a.balance || 0), 0),
                    });
                  } else if (name === 'payments') {
                    out.push({ _id: k, pendingCount: items.length });
                  }
                }
                rows = out;
              }
            }
            return rows;
          },
        };
      },
    };
  }

  return {
    db: { collection: makeCollection } as unknown as Db,
    store,
  };
}

function withMockDb<T>(mockDb: Db, fn: () => Promise<T>): Promise<T> {
  const globalForMongo = globalThis as typeof globalThis & {
    __alsadieMongoCache?: {
      client: unknown;
      db: Db | null;
      dbReady: boolean;
      lastDbError: string | null;
      indexesEnsured: boolean;
    };
  };
  if (!globalForMongo.__alsadieMongoCache) {
    globalForMongo.__alsadieMongoCache = {
      client: null,
      db: null,
      dbReady: false,
      lastDbError: null,
      indexesEnsured: false,
    };
  }
  const cache = globalForMongo.__alsadieMongoCache;
  const prevDb = cache.db;
  const prevReady = cache.dbReady;
  const prevErr = cache.lastDbError;
  const prevIdx = cache.indexesEnsured;

  cache.db = mockDb;
  cache.dbReady = true;
  cache.lastDbError = null;
  cache.indexesEnsured = true;

  return fn().finally(() => {
    cache.db = prevDb;
    cache.dbReady = prevReady;
    cache.lastDbError = prevErr;
    cache.indexesEnsured = prevIdx;
  });
}

test('Phase F: customer blocked by admin takes effect on the very next request', async () => {
  const owner: UserProfile & { _id: string; phoneNormalized: string } = {
    _id: 'owner-1',
    id: 'owner-1',
    name: 'Shop Owner',
    phone: '03000000001',
    phoneNormalized: '03000000001',
    role: 'admin',
    isBlocked: false,
    aiDocCheckConsent: false,
  };
  const customer: UserProfile & { _id: string; phoneNormalized: string } = {
    _id: 'cust-1',
    id: 'cust-1',
    name: 'Ali Khan',
    phone: '03001234567',
    phoneNormalized: '03001234567',
    cnic: '1710112345671',
    role: 'customer',
    isBlocked: false,
    aiDocCheckConsent: true,
  };

  const { db } = createPhaseFMockDb({ users: [owner, customer] });
  const ownerToken = await signSessionJwt({ userId: owner.id, role: 'admin' });
  const custToken = await signSessionJwt({ userId: customer.id, role: 'customer' });

  await withMockDb(db, async () => {
    const before = await resolveSessionState(
      new Request('http://localhost:3000/api/customer/me', {
        headers: { cookie: `${SESSION_COOKIE_NAME}=${custToken}` },
      })
    );
    assert.equal(before.status, 'authenticated');

    // Admin blocks customer
    const blockRes = await patchCustomer(
      new Request('http://localhost:3000/api/admin/customers/cust-1', {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          cookie: `${SESSION_COOKIE_NAME}=${ownerToken}`,
        },
        body: JSON.stringify({ action: 'block' }),
      }),
      { params: Promise.resolve({ id: 'cust-1' }) }
    );
    assert.equal(blockRes.status, 200);

    // Very next request with the same valid JWT sees blocked immediately
    const afterBlock = await resolveSessionState(
      new Request('http://localhost:3000/api/customer/me', {
        headers: { cookie: `${SESSION_COOKIE_NAME}=${custToken}` },
      })
    );
    assert.equal(afterBlock.status, 'blocked');

    // Admin unblocks customer -> access restored immediately
    const unblockRes = await patchCustomer(
      new Request('http://localhost:3000/api/admin/customers/cust-1', {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          cookie: `${SESSION_COOKIE_NAME}=${ownerToken}`,
        },
        body: JSON.stringify({ action: 'unblock' }),
      }),
      { params: Promise.resolve({ id: 'cust-1' }) }
    );
    assert.equal(unblockRes.status, 200);

    const afterUnblock = await resolveSessionState(
      new Request('http://localhost:3000/api/customer/me', {
        headers: { cookie: `${SESSION_COOKIE_NAME}=${custToken}` },
      })
    );
    assert.equal(afterUnblock.status, 'authenticated');
  });
});

test('Phase F: reset_password issues one-time temporary password stored only as a hash', async () => {
  const owner: UserProfile & { _id: string; phoneNormalized: string } = {
    _id: 'owner-2',
    id: 'owner-2',
    name: 'Shop Owner',
    phone: '03000000002',
    phoneNormalized: '03000000002',
    role: 'admin',
    isBlocked: false,
    aiDocCheckConsent: false,
  };
  const customer: UserProfile & { _id: string; phoneNormalized: string } = {
    _id: 'cust-2',
    id: 'cust-2',
    name: 'Bilal Ahmed',
    phone: '03111234567',
    phoneNormalized: '03111234567',
    role: 'customer',
    isBlocked: false,
    aiDocCheckConsent: false,
  };

  const { db, store } = createPhaseFMockDb({ users: [owner, customer] });
  const ownerToken = await signSessionJwt({ userId: owner.id, role: 'admin' });

  await withMockDb(db, async () => {
    const res = await patchCustomer(
      new Request('http://localhost:3000/api/admin/customers/cust-2', {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          cookie: `${SESSION_COOKIE_NAME}=${ownerToken}`,
        },
        body: JSON.stringify({ action: 'reset_password' }),
      }),
      { params: Promise.resolve({ id: 'cust-2' }) }
    );
    assert.equal(res.status, 200);
    const json = (await res.json()) as { success: boolean; data: { temporaryPassword?: string } };
    assert.equal(json.success, true);
    const tempPw = json.data.temporaryPassword;
    assert.ok(tempPw && tempPw.length >= 12);

    const secretDoc = store.authSecrets.find((s) => s._id === 'cust-2');
    assert.ok(secretDoc, 'authSecrets entry must exist');
    assert.notEqual(secretDoc.hash, tempPw, 'plaintext password must never be stored');
    assert.equal(verifyPasswordHash(tempPw, String(secretDoc.hash)), true);

    const auditJson = JSON.stringify(store.auditLogs);
    assert.equal(auditJson.includes(tempPw), false, 'audit log must not contain temporary password');
  });
});

test('Phase F: public endpoints never expose payment accounts', async () => {
  const secretAccountNo = 'PK36MEZN0009998887776665';
  const settingsWithAccounts: ShopSettings = {
    ...SEED_SETTINGS,
    paymentAccounts: [
      {
        id: 'pa-secret',
        method: 'Bank Transfer',
        accountTitle: 'AL-Sadie Private',
        accountNumber: secretAccountNo,
        iban: secretAccountNo,
        instructions: 'Send receipt screenshot.',
        isActive: true,
      },
    ],
  };

  const pub = toPublicSettings(settingsWithAccounts);
  assert.deepEqual(pub.paymentAccounts, []);
  assert.equal(JSON.stringify(pub).includes(secretAccountNo), false);

  const { db } = createPhaseFMockDb({
    settings: [{ _id: 'shop', ...settingsWithAccounts }],
    products: [
      {
        _id: 'p1',
        id: 'p1',
        name: 'Test Fridge',
        slug: 'test-fridge',
        brand: 'Dawlance',
        categorySlug: 'refrigerators',
        categoryName: 'Refrigerators',
        cashPrice: 95000,
        stock: 3,
        isActive: true,
        isFeatured: true,
        installmentAvailable: true,
        illustrationKey: 'freezer',
        imageAlt: 'Test Fridge',
        shortDescription: 'Cooling',
        description: 'Cooling',
        descriptionUrdu: '',
        specs: [],
        warranty: '1Y',
        seoTitle: 'Test',
        seoDescription: 'Test',
        tags: [],
      },
    ],
  });

  await withMockDb(db, async () => {
    const res = await getPublicProducts(new Request('http://localhost:3000/api/products'));
    assert.equal(res.status, 200);
    const bodyText = await res.text();
    assert.equal(bodyText.includes('paymentAccounts'), false);
    assert.equal(bodyText.includes(secretAccountNo), false);
  });
});

test('Phase F: anonymise eligibility blocks Active, Defaulted, and Pending Verification payments and succeeds when clean', async () => {
  assert.equal(
    evaluateCustomerAnonymiseEligibility({
      activeBalanceAccounts: 0,
      defaultedBalanceAccounts: 0,
      pendingPaymentsCount: 0,
    }).eligible,
    true
  );
  assert.equal(
    evaluateCustomerAnonymiseEligibility({
      activeBalanceAccounts: 1,
      defaultedBalanceAccounts: 0,
      pendingPaymentsCount: 0,
    }).eligible,
    false
  );
  assert.equal(
    evaluateCustomerAnonymiseEligibility({
      activeBalanceAccounts: 0,
      defaultedBalanceAccounts: 1,
      pendingPaymentsCount: 0,
    }).eligible,
    false
  );
  assert.equal(
    evaluateCustomerAnonymiseEligibility({
      activeBalanceAccounts: 0,
      defaultedBalanceAccounts: 0,
      pendingPaymentsCount: 1,
    }).eligible,
    false
  );

  const owner: UserProfile & { _id: string; phoneNormalized: string } = {
    _id: 'owner-3',
    id: 'owner-3',
    name: 'Owner',
    phone: '03000000003',
    phoneNormalized: '03000000003',
    role: 'admin',
    isBlocked: false,
    aiDocCheckConsent: false,
  };
  const makeCust = (id: string): UserProfile & { _id: string; phoneNormalized: string } => ({
    _id: id,
    id,
    name: `Customer ${id}`,
    phone: '03001112233',
    phoneNormalized: `03001112233-${id}`,
    cnic: '1710199988871',
    role: 'customer',
    isBlocked: false,
    aiDocCheckConsent: false,
  });

  const { db, store } = createPhaseFMockDb({
    users: [owner, makeCust('c-active'), makeCust('c-defaulted'), makeCust('c-pending'), makeCust('c-clean')],
    authSecrets: [{ _id: 'c-clean', hash: 'secret-hash', updatedAt: new Date().toISOString() }],
    accounts: [
      { _id: 'a-1', customerId: 'c-active', status: 'Active', balance: 5000 },
      { _id: 'a-2', customerId: 'c-defaulted', status: 'Defaulted', balance: 8000 },
      { _id: 'a-3', customerId: 'c-clean', status: 'Completed', balance: 0 },
    ],
    payments: [
      { _id: 'pay-1', customerId: 'c-pending', status: 'Pending Verification' },
    ],
  });
  const ownerToken = await signSessionJwt({ userId: owner.id, role: 'admin' });

  await withMockDb(db, async () => {
    for (const blockedId of ['c-active', 'c-defaulted', 'c-pending']) {
      const res = await deleteCustomer(
        new Request(`http://localhost:3000/api/admin/customers/${blockedId}`, {
          method: 'DELETE',
          headers: { cookie: `${SESSION_COOKIE_NAME}=${ownerToken}` },
        }),
        { params: Promise.resolve({ id: blockedId }) }
      );
      assert.equal(res.status, 400, `${blockedId} must be blocked from anonymisation`);
    }

    const cleanRes = await deleteCustomer(
      new Request('http://localhost:3000/api/admin/customers/c-clean', {
        method: 'DELETE',
        headers: { cookie: `${SESSION_COOKIE_NAME}=${ownerToken}` },
      }),
      { params: Promise.resolve({ id: 'c-clean' }) }
    );
    assert.equal(cleanRes.status, 200);
    const wipedUser = store.users.find((u) => u._id === 'c-clean');
    assert.equal(wipedUser?.cnic, undefined);
    assert.equal(wipedUser?.isBlocked, true);
    assert.equal(store.authSecrets.find((s) => s._id === 'c-clean'), undefined);
  });
});

test('Phase F: masked list views, AI header badge helper, and manual WhatsApp link', async () => {
  const now = Date.parse('2026-12-18T12:00:00.000Z');
  assert.equal(formatAiStatusBadge({ aiEnabled: false, envEnabled: true, apiKeyConfigured: true, nowMs: now }), 'Off');
  assert.equal(formatAiStatusBadge({ aiEnabled: true, envEnabled: false, apiKeyConfigured: true, nowMs: now }), 'Off');
  assert.equal(formatAiStatusBadge({ aiEnabled: true, envEnabled: true, apiKeyConfigured: false, nowMs: now }), 'On');
  assert.equal(formatAiStatusBadge({ aiEnabled: true, envEnabled: true, apiKeyConfigured: true, nowMs: now }), 'On');
  assert.equal(
    formatAiStatusBadge({
      aiEnabled: true,
      envEnabled: false,
      apiKeyConfigured: true,
      latestLogStatus: 'error',
      latestLogCreatedAt: '2026-12-18T10:00:00.000Z',
      nowMs: now,
    }),
    'Off'
  );
  assert.equal(
    formatAiStatusBadge({
      aiEnabled: true,
      envEnabled: true,
      apiKeyConfigured: true,
      latestLogStatus: 'error',
      latestLogCreatedAt: '2026-12-18T10:00:00.000Z',
      nowMs: now,
    }),
    'Error'
  );
  assert.equal(
    formatAiStatusBadge({
      aiEnabled: true,
      envEnabled: true,
      apiKeyConfigured: true,
      latestLogStatus: 'error',
      latestLogCreatedAt: '2026-12-16T10:00:00.000Z',
      nowMs: now,
    }),
    'On'
  );
  assert.equal(
    formatAiStatusBadge({
      aiEnabled: true,
      envEnabled: true,
      apiKeyConfigured: true,
      latestLogStatus: 'ok',
      latestLogCreatedAt: '2026-12-18T10:00:00.000Z',
      nowMs: now,
    }),
    'On'
  );

  assert.equal(
    buildManualWhatsAppHref('03001234567', 'Salam'),
    'https://wa.me/923001234567?text=Salam'
  );

  const { db } = createPhaseFMockDb({
    users: [
      {
        _id: 'cust-mask',
        id: 'cust-mask',
        name: 'Usman Raza',
        phone: '03001234567',
        phoneNormalized: '03001234567',
        cnic: '1710112345671',
        role: 'customer',
        isBlocked: false,
        aiDocCheckConsent: false,
      },
    ],
    inbox: [
      {
        _id: 'msg-1',
        id: 'msg-1',
        type: 'message',
        name: 'Sana',
        phone: '03219876543',
        message: 'Is Dawlance fridge available?',
        isRead: false,
        isSpam: false,
        createdAt: '2026-12-18T08:00:00.000Z',
      },
    ],
  });

  const custPage = await getCustomersPage(db, {}, { page: 1, limit: 20, skip: 0 });
  assert.equal(custPage.items.length, 1);
  assert.equal(custPage.items[0].maskedPhone, '0300-XXX-4567');
  assert.equal(custPage.items[0].maskedCnic, '17101-XXXXXXX-1');

  const inboxPage = await getInboxPage(db, { type: 'message', filter: 'unread' }, { page: 1, limit: 20, skip: 0 });
  assert.equal(inboxPage.items.length, 1);
  assert.equal(inboxPage.items[0].maskedPhone, '0321-XXX-6543');
});
