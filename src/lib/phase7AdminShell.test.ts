import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { maskPhone, maskCnic } from './masking';
import { parsePaginationParams, resolveLegacyAdminRedirect } from './adminNav';
import { createSessionTokenForUser } from './auth';
import type { Db } from 'mongodb';
import type { UserProfile } from '../types/store';

process.env.JWT_SECRET =
  process.env.JWT_SECRET || 'test-jwt-secret-key-at-least-32-characters-long-12345';

function findFiles(dir: string, filename: string): string[] {
  const results: string[] = [];
  if (!fs.existsSync(dir)) return results;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...findFiles(full, filename));
    } else if (entry.name === filename) {
      results.push(full);
    }
  }
  return results.sort();
}

function setMockUsersDb(users: Array<UserProfile & { _id: string; phoneNormalized: string }>) {
  const map = new Map(users.map((u) => [u._id, structuredClone(u)]));
  const mockDb = {
    collection(name: string) {
      if (name === 'users') {
        return {
          async findOne(filter: { _id?: string }) {
            const doc = filter._id ? map.get(filter._id) : undefined;
            return doc ? structuredClone(doc) : null;
          },
        };
      }
      return {
        async findOne() {
          return null;
        },
        async countDocuments() {
          return 0;
        },
      };
    },
  } as unknown as Db;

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
      dbReady: true,
      lastDbError: null,
      connectAttemptPromise: null,
      retryTimer: null,
      shuttingDown: false,
      indexesEnsured: true,
    };
  } else {
    g.__alsadieMongoCache.client = null;
    g.__alsadieMongoCache.db = mockDb;
    g.__alsadieMongoCache.dbReady = true;
    g.__alsadieMongoCache.lastDbError = null;
    g.__alsadieMongoCache.connectAttemptPromise = null;
    g.__alsadieMongoCache.indexesEnsured = true;
  }
}

test('Phase A (a): EVERY /admin/* page.tsx file (except /admin/login) calls requireOwnerPage()', () => {
  const adminRoot = path.resolve(process.cwd(), 'src', 'app', 'admin');
  const pageFiles = findFiles(adminRoot, 'page.tsx');
  assert.ok(pageFiles.length >= 19, `Expected at least 19 admin page.tsx files, found ${pageFiles.length}`);

  for (const file of pageFiles) {
    const content = fs.readFileSync(file, 'utf8');
    const rel = path.relative(process.cwd(), file).replace(/\\/g, '/');
    if (rel === 'src/app/admin/login/page.tsx') {
      assert.doesNotMatch(
        content,
        /\brequireOwnerPage\s*\(/,
        `${rel} must NOT be protected by requireOwnerPage()`
      );
      continue;
    }
    assert.match(
      content,
      /\bawait\s+requireOwnerPage\s*\(\s*\)/,
      `Admin page ${rel} must call await requireOwnerPage()`
    );
  }
});

test('Phase A (b): EVERY /api/admin/* GET route handler returns 401 without session and 403 for customer', async () => {
  const apiAdminRoot = path.resolve(process.cwd(), 'src', 'app', 'api', 'admin');
  const routeFiles = findFiles(apiAdminRoot, 'route.ts');

  const getRouteFiles = routeFiles.filter((file) => {
    const src = fs.readFileSync(file, 'utf8');
    return /export\s+async\s+function\s+GET\s*\(/.test(src);
  });

  assert.ok(getRouteFiles.length >= 4, `Expected at least 4 GET /api/admin/* routes, found ${getRouteFiles.length}`);

  const customer: UserProfile & { _id: string; phoneNormalized: string } = {
    _id: 'cust-phase-a',
    id: 'cust-phase-a',
    name: 'Phase A Customer',
    phone: '03001119988',
    phoneNormalized: '03001119988',
    role: 'customer',
    isBlocked: false,
    aiDocCheckConsent: false,
  };
  setMockUsersDb([customer]);
  const customerToken = await createSessionTokenForUser({ id: customer.id, role: 'customer' });

  for (const file of getRouteFiles) {
    const rel = path.relative(process.cwd(), file);
    const mod = (await import(pathToFileURL(file).href)) as {
      GET?: (req: Request, ctx?: { params: Promise<{ id: string }> }) => Promise<Response>;
    };
    assert.equal(typeof mod.GET, 'function', `Expected GET export in ${rel}`);

    const anonReq = new Request('http://localhost:3000/api/admin/check', { method: 'GET' });
    const anonRes = await mod.GET!(anonReq, { params: Promise.resolve({ id: 'test-1' }) });
    assert.equal(anonRes.status, 401, `Expected 401 without session for GET ${rel}, got ${anonRes.status}`);

    const custReq = new Request('http://localhost:3000/api/admin/check', {
      method: 'GET',
      headers: { cookie: `alsadie_session=${customerToken}` },
    });
    const custRes = await mod.GET!(custReq, { params: Promise.resolve({ id: 'test-1' }) });
    const custBody = custRes.status === 403 ? '' : await custRes.clone().text();
    assert.equal(custRes.status, 403, `Expected 403 for customer on GET ${rel}, got ${custRes.status}: ${custBody}`);
  }
});

test('Phase A (c): parsePaginationParams enforces default 20, max 100, and clamps invalid values', () => {
  assert.deepEqual(parsePaginationParams(undefined, undefined), { limit: 20, page: 1, skip: 0 });
  assert.deepEqual(parsePaginationParams(null, null), { limit: 20, page: 1, skip: 0 });
  assert.deepEqual(parsePaginationParams('abc', 'xyz'), { limit: 20, page: 1, skip: 0 });
  assert.deepEqual(parsePaginationParams(0, -3), { limit: 20, page: 1, skip: 0 });
  assert.deepEqual(parsePaginationParams(-50, 0), { limit: 20, page: 1, skip: 0 });
  assert.deepEqual(parsePaginationParams(500, 2), { limit: 100, page: 2, skip: 100 });
  assert.deepEqual(parsePaginationParams(Infinity, Infinity), { limit: 20, page: 1, skip: 0 });
  assert.deepEqual(parsePaginationParams('25.9', '3.7'), { limit: 25, page: 3, skip: 50 });
  assert.deepEqual(parsePaginationParams('20', '3'), { limit: 20, page: 3, skip: 40 });
});

test('Phase A (d): resolveLegacyAdminRedirect maps legacy ?tab= and ?product= URLs accurately', () => {
  assert.equal(resolveLegacyAdminRedirect('applications'), '/admin/applications');
  assert.equal(resolveLegacyAdminRedirect('payments'), '/admin/payments');
  assert.equal(resolveLegacyAdminRedirect('accounts'), '/admin/accounts');
  assert.equal(resolveLegacyAdminRedirect('overdue'), '/admin/overdue');
  assert.equal(resolveLegacyAdminRedirect('products'), '/admin/products');
  assert.equal(resolveLegacyAdminRedirect('catalogue'), '/admin/products');
  assert.equal(resolveLegacyAdminRedirect('categories'), '/admin/categories');
  assert.equal(resolveLegacyAdminRedirect('customers'), '/admin/customers');
  assert.equal(resolveLegacyAdminRedirect('orders'), '/admin/orders');
  assert.equal(resolveLegacyAdminRedirect('messages'), '/admin/messages');
  assert.equal(resolveLegacyAdminRedirect('inbox'), '/admin/messages');
  assert.equal(resolveLegacyAdminRedirect('reports'), '/admin/reports');
  assert.equal(resolveLegacyAdminRedirect('settings'), '/admin/settings');
  assert.equal(resolveLegacyAdminRedirect('ai'), '/admin/ai');
  assert.equal(resolveLegacyAdminRedirect('import'), '/admin/ai/import');
  assert.equal(resolveLegacyAdminRedirect(undefined, 'new'), '/admin/products/new');
  assert.equal(resolveLegacyAdminRedirect(undefined, 'prod-123'), '/admin/products/prod-123');
  assert.equal(resolveLegacyAdminRedirect('overview'), null);
  assert.equal(resolveLegacyAdminRedirect('unknown-tab'), null);
  assert.equal(resolveLegacyAdminRedirect(undefined, undefined), null);
});

test('Phase A (e): masking helpers mask phone and CNIC correctly', () => {
  assert.equal(maskPhone('03001234567'), '0300-XXX-4567');
  assert.equal(maskCnic('1710112345671'), '17101-XXXXXXX-1');
  assert.equal(maskPhone(''), '03XX-XXX-XXXX');
  assert.equal(maskPhone(null), '03XX-XXX-XXXX');
  assert.equal(maskCnic(''), 'XXXXX-XXXXXXX-X');
  assert.equal(maskCnic(null), 'XXXXX-XXXXXXX-X');
});
