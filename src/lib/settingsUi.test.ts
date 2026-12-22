import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { isSafeBannerButtonLink } from './bannerLogic';
import {
  SETTINGS_TABS,
  findInvertedMarkupPlanIndices,
  getNextSettingsTabIndex,
  hasUnsavedChanges,
  maskAccountNumber,
  resolveSettingsTabFromHash,
} from './settingsUiHelpers';

test('Settings tabs use required ARIA roles and URL hash maps cleanly', () => {
  assert.deepEqual(
    SETTINGS_TABS.map((t) => t.id),
    ['shop', 'plans', 'payments', 'banners']
  );

  assert.equal(resolveSettingsTabFromHash('#shop'), 'shop');
  assert.equal(resolveSettingsTabFromHash('#plans'), 'plans');
  assert.equal(resolveSettingsTabFromHash('#payments'), 'payments');
  assert.equal(resolveSettingsTabFromHash('#banners'), 'banners');
  assert.equal(resolveSettingsTabFromHash('plans'), 'plans');
  assert.equal(resolveSettingsTabFromHash('#unknown-tab'), 'shop');
  assert.equal(resolveSettingsTabFromHash(''), 'shop');
  assert.equal(resolveSettingsTabFromHash(undefined), 'shop');

  // Keyboard navigation
  assert.equal(getNextSettingsTabIndex(0, 'ArrowRight', 4), 1);
  assert.equal(getNextSettingsTabIndex(3, 'ArrowRight', 4), 0);
  assert.equal(getNextSettingsTabIndex(0, 'ArrowLeft', 4), 3);
  assert.equal(getNextSettingsTabIndex(2, 'Home', 4), 0);
  assert.equal(getNextSettingsTabIndex(1, 'End', 4), 3);
  assert.equal(getNextSettingsTabIndex(1, 'Enter', 4), null);

  // Required ARIA roles in AdminSettingsClient.tsx
  const clientPath = path.resolve(process.cwd(), 'src', 'components', 'AdminSettingsClient.tsx');
  const src = fs.readFileSync(clientPath, 'utf8');
  assert.match(src, /role="tablist"/);
  assert.match(src, /role="tab"/);
  assert.match(src, /aria-selected=/);
  assert.match(src, /aria-controls=/);
  assert.match(src, /role="tabpanel"/);
  assert.match(src, /aria-labelledby=/);
});

test('hasUnsavedChanges reports edits accurately and clears when reset', () => {
  const base = { shopName: 'AL-Sadie', city: 'Peshawar', notes: '' };
  assert.equal(hasUnsavedChanges(base, { ...base }), false);
  assert.equal(hasUnsavedChanges({ ...base, shopName: 'AL-Sadie Electronics' }, base), true);
  assert.equal(hasUnsavedChanges({ city: 'Peshawar', shopName: 'AL-Sadie', notes: undefined }, base), false);
  assert.equal(
    hasUnsavedChanges([{ months: 6, markupPercent: 18 }], [{ months: 6, markupPercent: 20 }]),
    true
  );
});

test('maskAccountNumber hides all but the last 4 characters', () => {
  assert.equal(maskAccountNumber('03001235678'), '****5678');
  assert.equal(maskAccountNumber('PK36 MEZN 0001 2345 6789'), '****6789');
  assert.equal(maskAccountNumber('1234'), '****');
  assert.equal(maskAccountNumber('12'), '****');
  assert.equal(maskAccountNumber(''), 'Not set');
});

test('findInvertedMarkupPlanIndices flags longer plans with lower markup percent', () => {
  const warned = findInvertedMarkupPlanIndices([
    { months: 3, markupPercent: 12, isActive: true },
    { months: 6, markupPercent: 20, isActive: true },
    { months: 12, markupPercent: 18, isActive: true },
    { months: 24, markupPercent: 30, isActive: true },
  ]);
  assert.equal(warned.has(2), true);
  assert.equal(warned.has(0), false);
  assert.equal(warned.has(1), false);
  assert.equal(warned.has(3), false);
});

test('Banner link validation blocks javascript:, //evil.com, and relative paths without /', () => {
  assert.equal(isSafeBannerButtonLink('/shop'), true);
  assert.equal(isSafeBannerButtonLink('https://alsadie.com/offers'), true);
  assert.equal(isSafeBannerButtonLink('javascript:alert(1)'), false);
  assert.equal(isSafeBannerButtonLink('//evil.com'), false);
  assert.equal(isSafeBannerButtonLink('shop/items'), false);
});
