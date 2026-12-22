import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import {
  createOnceNavigator,
  resolveCustomerPostLoginPath,
  resolveOwnerPostLoginPath,
} from './publicNav';

const ROOT = process.cwd();

function readProjectFile(...segments: string[]): string {
  return fs.readFileSync(path.join(ROOT, ...segments), 'utf8');
}

function listAdminPageFiles(dir: string, out: string[] = []): string[] {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      listAdminPageFiles(full, out);
    } else if (entry.name === 'page.tsx') {
      out.push(full);
    }
  }
  return out;
}

test('resolveOwnerPostLoginPath allows safe /admin paths and blocks unsafe redirects', () => {
  assert.equal(resolveOwnerPostLoginPath(undefined), '/admin');
  assert.equal(resolveOwnerPostLoginPath(''), '/admin');
  assert.equal(resolveOwnerPostLoginPath('/admin'), '/admin');
  assert.equal(resolveOwnerPostLoginPath('/admin/payments'), '/admin/payments');
  assert.equal(resolveOwnerPostLoginPath('/admin/settings#banners'), '/admin/settings#banners');
  assert.equal(resolveOwnerPostLoginPath('/admin/login'), '/admin');
  assert.equal(resolveOwnerPostLoginPath('/admin/login?next=/admin'), '/admin');
  assert.equal(resolveOwnerPostLoginPath('/account'), '/admin');
  assert.equal(resolveOwnerPostLoginPath('//evil.com'), '/admin');
  assert.equal(resolveOwnerPostLoginPath('//evil.com/admin'), '/admin');
  assert.equal(resolveOwnerPostLoginPath('https://evil.com/admin'), '/admin');
  assert.equal(resolveOwnerPostLoginPath('http://evil.com'), '/admin');
  assert.equal(resolveOwnerPostLoginPath('/\\evil.com'), '/admin');
  assert.equal(resolveOwnerPostLoginPath('/admin\\..\\evil'), '/admin');
  assert.equal(resolveOwnerPostLoginPath('/%2F%2Fevil.com'), '/admin');
  assert.equal(resolveOwnerPostLoginPath('javascript:alert(1)'), '/admin');
});

test('resolveCustomerPostLoginPath defaults to /account and blocks unsafe or /admin paths', () => {
  assert.equal(resolveCustomerPostLoginPath(undefined), '/account');
  assert.equal(resolveCustomerPostLoginPath(''), '/account');
  assert.equal(resolveCustomerPostLoginPath('/shop'), '/shop');
  assert.equal(resolveCustomerPostLoginPath('/calculator?months=6'), '/calculator?months=6');
  assert.equal(resolveCustomerPostLoginPath('/admin'), '/account');
  assert.equal(resolveCustomerPostLoginPath('/admin/settings'), '/account');
  assert.equal(resolveCustomerPostLoginPath('//evil.com'), '/account');
  assert.equal(resolveCustomerPostLoginPath('https://evil.com'), '/account');
  assert.equal(resolveCustomerPostLoginPath('/\\evil.com'), '/account');
  assert.equal(resolveCustomerPostLoginPath('/account\\evil'), '/account');
});

test('createOnceNavigator triggers navigation exactly once even on double click', () => {
  const calls: string[] = [];
  const nav = createOnceNavigator((target) => {
    calls.push(target);
  });

  assert.equal(nav.hasNavigated(), false);
  assert.equal(nav.go('/admin'), true);
  assert.equal(nav.go('/admin'), false);
  assert.equal(nav.go('/admin/payments'), false);
  assert.deepEqual(calls, ['/admin']);
  assert.equal(nav.hasNavigated(), true);

  // Reset simulates bfcache restore via pageshow
  nav.reset();
  assert.equal(nav.hasNavigated(), false);
  assert.equal(nav.go('/admin'), true);
  assert.deepEqual(calls, ['/admin', '/admin']);
});

test('admin segment and key sub-routes include loading.tsx and error.tsx with Retry', () => {
  const adminLoading = readProjectFile('src', 'app', 'admin', 'loading.tsx');
  assert.match(adminLoading, /admin-topbar/);
  assert.match(adminLoading, /admin-skeleton-sidebar/);
  assert.match(adminLoading, /admin-skeleton-kpi/);

  const adminError = readProjectFile('src', 'app', 'admin', 'error.tsx');
  assert.match(adminError, /AdminErrorFallback/);
  assert.match(adminError, /reset/);

  const errorFallback = readProjectFile('src', 'components', 'AdminErrorFallback.tsx');
  assert.match(errorFallback, /Retry/);
  assert.match(errorFallback, /reset\(\)/);
  assert.match(errorFallback, /window\.location\.reload\(\)/);

  const subRoutes = [
    'applications',
    'payments',
    'accounts',
    'overdue',
    'products',
    'messages',
    'orders',
    'customers',
    'settings',
  ];
  for (const route of subRoutes) {
    assert.equal(
      fs.existsSync(path.join(ROOT, 'src', 'app', 'admin', route, 'loading.tsx')),
      true,
      `Missing loading.tsx in /admin/${route}`
    );
    assert.equal(
      fs.existsSync(path.join(ROOT, 'src', 'app', 'admin', route, 'error.tsx')),
      true,
      `Missing error.tsx in /admin/${route}`
    );
  }
});

test('no admin page returns null and all admin pages/layout export force-dynamic', () => {
  const adminLayout = readProjectFile('src', 'app', 'admin', 'layout.tsx');
  assert.match(adminLayout, /export\s+const\s+dynamic\s*=\s*['"]force-dynamic['"]/);
  assert.doesNotMatch(adminLayout, /return\s+null\s*;/);

  const pages = listAdminPageFiles(path.join(ROOT, 'src', 'app', 'admin'));
  assert.ok(pages.length > 0, 'Expected admin pages to exist');
  for (const pageFile of pages) {
    const content = fs.readFileSync(pageFile, 'utf8');
    const rel = path.relative(ROOT, pageFile);
    assert.doesNotMatch(content, /return\s+null\s*;/, `${rel} must not return null`);
    assert.match(
      content,
      /export\s+const\s+dynamic\s*=\s*['"]force-dynamic['"]/,
      `${rel} must export dynamic = 'force-dynamic'`
    );
  }
});

test('login forms use full-page navigation, once-guard, spinner feedback, and no-store/no-prefetch protections', () => {
  const adminLogin = readProjectFile('src', 'components', 'AdminLoginClient.tsx');
  assert.match(adminLogin, /window\.location\.assign\(target\)/);
  assert.match(adminLogin, /createOnceNavigator/);
  assert.match(adminLogin, /submittingRef/);
  assert.match(adminLogin, /Signing you in\.\.\./);
  assert.match(adminLogin, /btn-spinner/);
  assert.doesNotMatch(adminLogin, /router\.push\(/);
  assert.doesNotMatch(adminLogin, /router\.refresh\(/);

  const accountAuth = readProjectFile('src', 'components', 'AccountAuthShell.tsx');
  assert.match(accountAuth, /window\.location\.assign\(target\)/);
  assert.match(accountAuth, /createOnceNavigator/);
  assert.match(accountAuth, /submittingRef/);
  assert.match(accountAuth, /Signing you in\.\.\./);
  assert.match(accountAuth, /btn-spinner/);
  assert.match(accountAuth, /href="\/admin"\s+prefetch=\{false\}/);

  const publicShell = readProjectFile('src', 'components', 'PublicShell.tsx');
  assert.match(publicShell, /prefetch=\{item\.key === 'admin' \? false : undefined\}/);

  const adminShell = readProjectFile('src', 'components', 'AdminLayoutShell.tsx');
  assert.match(adminShell, /prefetch=\{false\}/);
  assert.match(adminShell, /window\.location\.assign\('\/account'\)/);

  const proxy = readProjectFile('src', 'proxy.ts');
  assert.match(proxy, /Cache-Control.*no-store/);

  for (const authRoute of ['login', 'register', 'me']) {
    const content = readProjectFile('src', 'app', 'api', 'auth', authRoute, 'route.ts');
    assert.match(content, /Cache-Control.*no-store/, `/api/auth/${authRoute} must set Cache-Control: no-store`);
  }
});
