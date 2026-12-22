import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { NextRequest } from 'next/server';
import {
  getActiveNavKey,
  getHeaderApplyHref,
  resolveOwnerPostLoginPath,
  sanitizeAdminNextPath,
  sanitizeInternalNextPath,
} from './publicNav';
import { createSessionTokenForUser } from './auth';
import { DbUnavailableError, phoneDigitVariants, tryRequireDbPublic } from './db';
import { SESSION_COOKIE_NAME } from './jwt';
import { proxy } from '../proxy';

process.env.JWT_SECRET =
  process.env.JWT_SECRET || 'test-jwt-secret-key-at-least-32-characters-long-12345';

function findAdminPageRoutes(): string[] {
  const adminRoot = path.resolve(process.cwd(), 'src', 'app', 'admin');
  const routes: string[] = [];

  function walk(dir: string, urlPrefix: string) {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (entry.isDirectory()) {
        const segment = entry.name.startsWith('[') ? 'sample-id' : entry.name;
        walk(path.join(dir, entry.name), `${urlPrefix}/${segment}`);
      } else if (entry.name === 'page.tsx') {
        routes.push(urlPrefix || '/admin');
      }
    }
  }

  walk(adminRoot, '/admin');
  return routes.sort();
}

test('getActiveNavKey maps all required routes accurately', () => {
  assert.equal(getActiveNavKey('/'), 'shop');
  assert.equal(getActiveNavKey('/shop'), 'shop');
  assert.equal(getActiveNavKey('/product/x'), 'shop');
  assert.equal(getActiveNavKey('/calculator'), 'calculator');
  assert.equal(getActiveNavKey('/support'), 'support');
  assert.equal(getActiveNavKey('/privacy'), 'support');
  assert.equal(getActiveNavKey('/terms'), 'support');
  assert.equal(getActiveNavKey('/account'), 'my_kist');
  assert.equal(getActiveNavKey('/account/applications'), 'my_kist');
  assert.equal(getActiveNavKey('/admin'), 'admin');
  assert.equal(getActiveNavKey('/admin/login'), 'admin');
  assert.equal(getActiveNavKey('/admin/payments'), 'admin');
});

test('getHeaderApplyHref redirects guests to /account and signed-in customers to /shop', () => {
  assert.equal(getHeaderApplyHref(null, '/'), '/account');
  assert.equal(getHeaderApplyHref(null, '/shop'), '/account');
  assert.equal(getHeaderApplyHref(null, '/calculator'), '/account');
  assert.equal(getHeaderApplyHref(null, '/product/dawlance-fridge'), '/account');
  assert.equal(getHeaderApplyHref(null, '/account'), '/shop');
  assert.equal(getHeaderApplyHref('customer', '/'), '/shop');
  assert.equal(getHeaderApplyHref('customer', '/account'), '/shop');
  assert.equal(getHeaderApplyHref('customer', '/calculator'), '/shop');
  assert.equal(getHeaderApplyHref('admin', '/'), '/account');
});

test('phoneDigitVariants normalizes 03xx, +923xx, and 00923xx formats interchangeably', () => {
  const local = phoneDigitVariants('0342-5718101');
  assert.ok(local.includes('03425718101'));
  assert.ok(local.includes('923425718101'));
  assert.ok(local.includes('00923425718101'));

  const intl = phoneDigitVariants('+92 342 5718101');
  assert.ok(intl.includes('03425718101'));
  assert.ok(intl.includes('923425718101'));
  assert.ok(intl.includes('00923425718101'));

  const zeroZero = phoneDigitVariants('00923425718101');
  assert.ok(zeroZero.includes('03425718101'));
  assert.ok(zeroZero.includes('923425718101'));
});

test('tryRequireDbPublic fails fast during cooldown window without waiting for network', async () => {
  const globalForMongo = globalThis as typeof globalThis & {
    __alsadieMongoCache?: {
      client: unknown;
      db: unknown;
      dbReady: boolean;
      lastDbError: string | null;
      lastFailedAt: number;
      connectAttemptPromise: unknown;
      retryTimer: unknown;
      shuttingDown: boolean;
      indexesEnsured: boolean;
    };
  };
  const cacheRef = globalForMongo.__alsadieMongoCache;
  assert.ok(cacheRef, 'Expected __alsadieMongoCache to be initialized');
  const prevDb = cacheRef.db;
  const prevDbReady = cacheRef.dbReady;
  const prevLastFailedAt = cacheRef.lastFailedAt;
  const prevLastDbError = cacheRef.lastDbError;

  try {
    cacheRef.db = null;
    cacheRef.dbReady = false;
    cacheRef.lastDbError = 'auth failed';
    cacheRef.lastFailedAt = Date.now();

    const start = Date.now();
    await assert.rejects(() => tryRequireDbPublic(15000), (err: unknown) => {
      return err instanceof DbUnavailableError;
    });
    const elapsedMs = Date.now() - start;
    assert.ok(elapsedMs < 50, `Expected cooldown fast-fail in <50ms, took ${elapsedMs}ms`);
  } finally {
    cacheRef.db = prevDb;
    cacheRef.dbReady = prevDbReady;
    cacheRef.lastFailedAt = prevLastFailedAt;
    cacheRef.lastDbError = prevLastDbError;
  }
});

test('safe-redirect helpers allow /admin/* and block malicious or non-string inputs', () => {
  assert.equal(sanitizeAdminNextPath('/admin/payments'), '/admin/payments');
  assert.equal(sanitizeAdminNextPath('/admin'), '/admin');
  assert.equal(sanitizeAdminNextPath('/admin/applications?status=Pending'), '/admin/applications?status=Pending');

  assert.equal(sanitizeAdminNextPath('//evil.com'), '');
  assert.equal(sanitizeAdminNextPath('https://evil.com'), '');
  assert.equal(sanitizeAdminNextPath('http://evil.com/admin'), '');
  assert.equal(sanitizeAdminNextPath('/\\evil.com'), '');
  assert.equal(sanitizeAdminNextPath(''), '');
  assert.equal(sanitizeAdminNextPath('   '), '');
  assert.equal(sanitizeAdminNextPath('/administer'), '');
  assert.equal(sanitizeAdminNextPath('/account'), '');
  assert.equal(sanitizeAdminNextPath(null), '');
  assert.equal(sanitizeAdminNextPath(undefined), '');
  assert.equal(sanitizeAdminNextPath(123), '');
  assert.equal(sanitizeAdminNextPath({ path: '/admin' }), '');

  assert.equal(sanitizeInternalNextPath('//evil.com'), '');
  assert.equal(sanitizeInternalNextPath('/\\evil.com'), '');
  assert.equal(sanitizeInternalNextPath('https://evil.com'), '');
  assert.equal(sanitizeInternalNextPath(''), '');
  assert.equal(sanitizeInternalNextPath(null), '');

  assert.equal(resolveOwnerPostLoginPath('/admin/payments'), '/admin/payments');
  assert.equal(resolveOwnerPostLoginPath('/admin/login'), '/admin');
  assert.equal(resolveOwnerPostLoginPath('//evil.com'), '/admin');
});

test('unauthenticated requests to every /admin/* page (except /admin/login) redirect to /admin/login', async () => {
  const routes = findAdminPageRoutes();
  assert.ok(routes.includes('/admin'));
  assert.ok(routes.includes('/admin/login'));
  assert.ok(routes.includes('/admin/payments'));

  for (const route of routes) {
    const req = new NextRequest(`http://localhost:3000${route}`, { method: 'GET' });
    const res = await proxy(req);
    if (route === '/admin/login') {
      assert.equal(res.status, 200, `Expected /admin/login not to redirect when unauthenticated`);
      assert.equal(res.headers.get('location'), null);
    } else {
      assert.equal(res.status, 307, `Expected redirect for unauthenticated GET ${route}`);
      const location = res.headers.get('location') || '';
      const parsed = new URL(location);
      assert.equal(parsed.pathname, '/admin/login', `Expected /admin/login redirect for ${route}, got ${location}`);
      assert.equal(parsed.searchParams.get('next'), route);
    }
  }
});

test('customer session on /admin/* pages gets 403 forbidden page', async () => {
  const customerToken = await createSessionTokenForUser({
    id: 'cust-proxy-403',
    role: 'customer',
  });

  for (const route of ['/admin', '/admin/payments', '/admin/settings']) {
    const req = new NextRequest(`http://localhost:3000${route}`, {
      method: 'GET',
      headers: {
        cookie: `${SESSION_COOKIE_NAME}=${customerToken}`,
      },
    });
    const res = await proxy(req);
    assert.equal(res.status, 403, `Expected HTTP 403 for customer session on ${route}`);
    assert.equal(
      res.headers.get('x-middleware-rewrite'),
      'http://localhost:3000/forbidden',
      `Expected rewrite to /forbidden for customer on ${route}`
    );
  }

  const forbiddenSrc = fs.readFileSync(
    path.join(process.cwd(), 'src', 'app', 'forbidden', 'page.tsx'),
    'utf8'
  );
  assert.match(forbiddenSrc, /This area is for the shop owner/);
  assert.match(forbiddenSrc, /Back to My Kist/);

  const adminLoginClientSrc = fs.readFileSync(
    path.join(process.cwd(), 'src', 'components', 'AdminLoginClient.tsx'),
    'utf8'
  );
  assert.match(adminLoginClientSrc, /This area is for the shop owner/);
  assert.match(adminLoginClientSrc, /Back to My Kist/);
  assert.doesNotMatch(adminLoginClientSrc, /Create Customer Account/);
});

test('PublicShell, forms, and DB notices follow clean UI and nav highlight rules', () => {
  const publicShellSrc = fs.readFileSync(
    path.join(process.cwd(), 'src', 'components', 'PublicShell.tsx'),
    'utf8'
  );
  const accountShellSrc = fs.readFileSync(
    path.join(process.cwd(), 'src', 'components', 'AccountAuthShell.tsx'),
    'utf8'
  );
  const adminLoginClientSrc = fs.readFileSync(
    path.join(process.cwd(), 'src', 'components', 'AdminLoginClient.tsx'),
    'utf8'
  );
  const storefrontClientSrc = fs.readFileSync(
    path.join(process.cwd(), 'src', 'components', 'PublicStorefrontClient.tsx'),
    'utf8'
  );
  const globalsCssSrc = fs.readFileSync(
    path.join(process.cwd(), 'src', 'app', 'globals.css'),
    'utf8'
  );

  assert.match(publicShellSrc, /getActiveNavKey\(pathname\)/);
  assert.match(publicShellSrc, /getHeaderApplyHref\(/);
  assert.match(publicShellSrc, /aria-current=\{isActive \? 'page' : undefined\}/);
  assert.match(publicShellSrc, /footer-link-btn--active/);

  assert.match(accountShellSrc, /setApplyIntent\(initialApplyIntent\)/);
  assert.match(accountShellSrc, /EMPTY_ACCOUNTS/);
  assert.doesNotMatch(accountShellSrc, /initialAccounts\s*=\s*\[\]/);
  assert.doesNotMatch(accountShellSrc, /Retry Connection/);
  assert.doesNotMatch(accountShellSrc, /MongoDB Atlas/);
  assert.doesNotMatch(adminLoginClientSrc, /Retry Connection/);
  assert.doesNotMatch(adminLoginClientSrc, /MongoDB Atlas/);
  assert.doesNotMatch(storefrontClientSrc, /MongoDB Atlas/);
  assert.equal(
    fs.existsSync(path.join(process.cwd(), 'src', 'components', 'DbRetryButton.tsx')),
    false
  );

  assert.match(globalsCssSrc, /@media \(hover: hover\)/);
});
