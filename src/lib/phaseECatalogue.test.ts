import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import type { Db } from 'mongodb';
import { validateAndNormalizeProductPlans } from './adminLogic';
import {
  evaluatePriceImportRow,
  formatPriceChangePercent,
  isPriceChangeOverThreshold,
  summarizeProductPlans,
} from './adminCataloguePure';
import { getCategoriesPage, getProductsPage } from './adminCatalogueQueries';
import { SESSION_COOKIE_NAME, signSessionJwt } from './jwt';
import { calculateInstallment, crossCheckExtractedItem } from './installment';
import { SEED_SETTINGS } from './seedData';
import type { Category, Product, ShopSettings } from '../types/store';
import { POST as planExtractPost } from '../app/api/admin/ai/plan-extract/route';
import { POST as priceImportPost } from '../app/api/admin/ai/price-import/route';

function makeSampleProducts(): Product[] {
  return [
    {
      id: 'prod-dawlance-9191',
      name: 'Dawlance 9191WB Chrome Fridge',
      slug: 'dawlance-9191wb-chrome-fridge',
      brand: 'Dawlance',
      categorySlug: 'refrigerators',
      categoryName: 'Refrigerators',
      shortDescription: 'Inverter refrigerator',
      description: 'Official warranty',
      descriptionUrdu: '',
      specs: [],
      illustrationKey: 'freezer',
      imageAlt: 'Dawlance Fridge',
      cashPrice: 100_000,
      stock: 4,
      warranty: '1 Year',
      installmentAvailable: true,
      isFeatured: true,
      isActive: true,
      seoTitle: 'Dawlance',
      seoDescription: 'Dawlance',
      tags: ['fridge'],
    },
    {
      id: 'prod-honda-cd70',
      name: 'Honda CD 70 (2026)',
      slug: 'honda-cd-70-2026',
      brand: 'Honda',
      categorySlug: 'bikes',
      categoryName: 'Bikes',
      shortDescription: '70cc motorcycle',
      description: 'Official warranty',
      descriptionUrdu: '',
      specs: [],
      illustrationKey: 'bike',
      imageAlt: 'Honda CD 70',
      cashPrice: 160_000,
      stock: 2,
      warranty: '1 Year',
      installmentAvailable: true,
      customPlans: [
        {
          months: 12,
          mode: 'fixed',
          advanceMode: 'fixed',
          advance: 30_000,
          kist: 13_000,
          lastKist: 13_000,
          totalPayable: 156_000,
          markupPercent: 20,
          isActive: true,
        },
      ],
      isFeatured: true,
      isActive: true,
      seoTitle: 'Honda',
      seoDescription: 'Honda',
      tags: ['bike'],
    },
  ];
}

test('Phase E: plans table calculations for percent and fixed plans + validation guards', () => {
  const settings: ShopSettings = structuredClone(SEED_SETTINGS);

  // Percent plan calculation
  const pctTerms = calculateInstallment(
    100_000,
    20_000,
    { months: 6, mode: 'percent', advanceMode: 'flexible', markupPercent: 15, isActive: true },
    20
  );
  assert.equal(pctTerms.financed, 80_000);
  assert.equal(pctTerms.markup, 12_000);
  assert.equal(pctTerms.totalPayable, 92_000);
  assert.equal(pctTerms.kist * 5 + pctTerms.lastKist, pctTerms.totalPayable);

  // Fixed plan calculation (locked advance & exact monthly kist)
  const fixedCheck = validateAndNormalizeProductPlans(settings, {
    cashPrice: 100_000,
    installmentAvailable: true,
    customPlans: [
      {
        months: 12,
        mode: 'fixed',
        advanceMode: 'fixed',
        advance: 25_000,
        kist: 7_500,
        totalPayable: 90_000,
        markupPercent: 0,
        isActive: true,
      },
      {
        months: 6,
        mode: 'percent',
        advanceMode: 'flexible',
        markupPercent: 12,
        isActive: true,
      },
    ],
  });
  assert.equal(fixedCheck.ok, true);
  if (fixedCheck.ok) {
    assert.equal(fixedCheck.normalizedPlans?.length, 2);
    // Sorted by months ascending
    assert.equal(fixedCheck.normalizedPlans?.[0].months, 6);
    const f12 = fixedCheck.normalizedPlans?.[1];
    assert.equal(f12?.mode, 'fixed');
    assert.equal(f12?.advanceMode, 'fixed');
    assert.equal(f12?.advance, 25_000);
    assert.equal(f12?.kist, 7_500);
    assert.equal(f12?.totalPayable, 90_000);
    assert.equal(f12?.markupPercent, 20); // (90000 - 75000) / 75000 = 20%
  }

  // Reject duplicate durations
  const dup = validateAndNormalizeProductPlans(settings, {
    cashPrice: 100_000,
    installmentAvailable: true,
    customPlans: [
      { months: 6, mode: 'percent', advanceMode: 'flexible', markupPercent: 10, isActive: true },
      { months: 6, mode: 'percent', advanceMode: 'flexible', markupPercent: 12, isActive: true },
    ],
  });
  assert.equal(dup.ok, false);
  if (!dup.ok) assert.match(dup.error, /Duplicate installment duration/i);

  // Reject fixed plan where total payable < financed
  const loss = validateAndNormalizeProductPlans(settings, {
    cashPrice: 100_000,
    installmentAvailable: true,
    customPlans: [
      {
        months: 10,
        mode: 'fixed',
        advanceMode: 'fixed',
        advance: 20_000,
        kist: 5_000,
        totalPayable: 50_000,
        markupPercent: 0,
        isActive: true,
      },
    ],
  });
  assert.equal(loss.ok, false);
  if (!loss.ok) assert.match(loss.error, /less than financed/i);

  // Reject minAdvance fixed >= cashPrice
  const badAdv = validateAndNormalizeProductPlans(settings, {
    cashPrice: 50_000,
    minAdvance: { type: 'fixed', value: 50_000 },
    installmentAvailable: true,
  });
  assert.equal(badAdv.ok, false);

  // Plan summary label
  const products = makeSampleProducts();
  assert.equal(summarizeProductPlans(products[0]), 'Shop defaults');
  assert.equal(summarizeProductPlans(products[1]), '1 custom (12m, fixed)');
});

test('Phase E: duplicate detection and >30% price-change flag', () => {
  const products = makeSampleProducts();

  // Duplicate match with <=30% price change -> NO >30% flag
  const within30 = evaluatePriceImportRow(
    { name: 'Dawlance 9191WB Chrome Fridge', brand: 'Dawlance', cashPrice: 125_000 },
    products
  );
  assert.equal(within30.matchedProductId, 'prod-dawlance-9191');
  assert.ok(within30.warnings.includes('possible duplicate'));
  assert.equal(within30.priceChangedOver30, false);
  assert.ok(!within30.warnings.includes('price differs >30%'));

  // Exact boundary 30% -> strictly >30% rule means false
  assert.equal(isPriceChangeOverThreshold(100_000, 130_000), false);
  assert.equal(isPriceChangeOverThreshold(100_000, 130_001), true);
  assert.equal(formatPriceChangePercent(100_000, 135_000), '+35%');
  assert.equal(formatPriceChangePercent(100_000, 65_000), '-35%');

  // Duplicate match with >30% increase -> flagged
  const over30 = evaluatePriceImportRow(
    { name: 'Dawlance 9191WB Chrome', brand: 'Dawlance', cashPrice: 140_000 },
    products
  );
  assert.equal(over30.matchedProductId, 'prod-dawlance-9191');
  assert.ok(over30.warnings.includes('possible duplicate'));
  assert.equal(over30.priceChangedOver30, true);
  assert.ok(over30.warnings.includes('price differs >30%'));

  // Unreadable/missing price stays null warning, never invented
  const missingPrice = evaluatePriceImportRow(
    { name: 'New Inverter AC 1.5T', brand: 'Gree', cashPrice: null },
    products
  );
  assert.equal(missingPrice.matchedProductId, undefined);
  assert.ok(missingPrice.warnings.includes('price missing'));
  assert.equal(missingPrice.priceChangedOver30, false);

  // crossCheckExtractedItem keeps unreadable cashPrice as null and flags Problem
  const extracted = crossCheckExtractedItem(
    { productName: 'Honda CD 70 (2026)', brand: 'Honda', cashPrice: null, plans: [] },
    0,
    products
  );
  assert.equal(extracted.cashPrice, null);
  assert.equal(extracted.status, 'Problem');
  assert.equal(extracted.matchedProductId, 'prod-honda-cd70');
  assert.equal(extracted.applyAction, 'update_existing');
});

test('Phase E: plan-extract and price-import reject base64 request bodies with HTTP 400', async () => {
  process.env.JWT_SECRET =
    process.env.JWT_SECRET || 'test-jwt-secret-key-at-least-32-characters-long-12345';

  const adminToken = await signSessionJwt({
    userId: 'owner-e-test',
    role: 'admin',
  });

  const mongoGlobal = globalThis as unknown as {
    __alsadieMongoCache?: {
      client: unknown;
      db: unknown;
      dbReady: boolean;
      lastDbError: string | null;
      connectAttemptPromise: Promise<boolean> | null;
      retryTimer: ReturnType<typeof setTimeout> | null;
      shuttingDown: boolean;
      indexesEnsured: boolean;
    };
  };
  if (!mongoGlobal.__alsadieMongoCache) {
    mongoGlobal.__alsadieMongoCache = {
      client: null,
      db: null,
      dbReady: false,
      lastDbError: null,
      connectAttemptPromise: null,
      retryTimer: null,
      shuttingDown: false,
      indexesEnsured: true,
    };
  }
  const cache = mongoGlobal.__alsadieMongoCache;
  const prevDb = cache.db;
  const prevReady = cache.dbReady;
  const prevErr = cache.lastDbError;
  const prevIndexes = cache.indexesEnsured;

  cache.db = {
    collection(name: string) {
      if (name === 'users') {
        return {
          findOne: async () => ({
            _id: 'owner-e-test',
            id: 'owner-e-test',
            role: 'admin',
            name: 'Test Owner',
            phone: '03000000001',
            isBlocked: false,
          }),
        };
      }
      return {
        findOne: async () => null,
        find: () => ({ toArray: async () => [] }),
      };
    },
  };
  cache.dbReady = true;
  cache.lastDbError = null;
  cache.indexesEnsured = true;

  try {
    const req1 = new Request('http://localhost:3000/api/admin/ai/plan-extract', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Requested-With': 'AL-Sadie-Web',
        Cookie: `${SESSION_COOKIE_NAME}=${adminToken}`,
      },
      body: JSON.stringify({
        files: [
          {
            name: 'list.png',
            mimeType: 'image/png',
            dataUrl: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUg==',
          },
        ],
      }),
    });
    const res1 = await planExtractPost(req1);
    assert.equal(res1.status, 400);
    const json1 = (await res1.json()) as { success: boolean; error?: string };
    assert.equal(json1.success, false);
    assert.match(String(json1.error), /publicId/i);

    const req2 = new Request('http://localhost:3000/api/admin/ai/price-import', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Requested-With': 'AL-Sadie-Web',
        Cookie: `${SESSION_COOKIE_NAME}=${adminToken}`,
      },
      body: JSON.stringify({
        imageDataUrl: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUg==',
      }),
    });
    const res2 = await priceImportPost(req2);
    assert.equal(res2.status, 400);
    const json2 = (await res2.json()) as { success: boolean; error?: string; message?: string };
    assert.equal(json2.success, false);
    assert.match(String(json2.message || json2.error), /publicId/i);
  } finally {
    cache.db = prevDb;
    cache.dbReady = prevReady;
    cache.lastDbError = prevErr;
    cache.indexesEnsured = prevIndexes;
  }
});

test('Phase E: bulk-import always creates drafts INACTIVE and temp uploads are cleaned in finally', () => {
  const bulkSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'src', 'app', 'api', 'admin', 'products', 'bulk-import', 'route.ts'),
    'utf8'
  );
  assert.match(bulkSrc, /isActive:\s*false/);
  assert.match(bulkSrc, /isFeatured:\s*false/);

  const extractSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'src', 'app', 'api', 'admin', 'ai', 'plan-extract', 'route.ts'),
    'utf8'
  );
  assert.match(extractSrc, /finally\s*\{[\s\S]*deleteCloudinaryAsset/);

  const priceImportSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'src', 'app', 'api', 'admin', 'ai', 'price-import', 'route.ts'),
    'utf8'
  );
  assert.match(priceImportSrc, /finally\s*\{[\s\S]*deleteCloudinaryAsset/);
});

test('Phase E: getProductsPage and getCategoriesPage paginate cleanly with product counts', async () => {
  const products = makeSampleProducts().map((p) => ({ _id: p.id, ...p }));
  const categories: (Category & { _id: string })[] = [
    {
      _id: 'cat-1',
      id: 'cat-1',
      name: 'Refrigerators',
      nameUrdu: 'فریج',
      slug: 'refrigerators',
      order: 1,
      isActive: true,
    },
    {
      _id: 'cat-2',
      id: 'cat-2',
      name: 'Bikes',
      nameUrdu: 'بائیکس',
      slug: 'bikes',
      order: 2,
      maxInstallmentMonths: 18,
      isActive: true,
    },
  ];

  const mockDb = {
    collection(name: string) {
      if (name === 'products') {
        return {
          find: () => ({
            sort() { return this; },
            skip() { return this; },
            limit() { return this; },
            async toArray() { return structuredClone(products); },
          }),
          countDocuments: async () => products.length,
          aggregate: () => ({
            async toArray() {
              return [
                { _id: 'refrigerators', total: 1, active: 1 },
                { _id: 'bikes', total: 1, active: 1 },
              ];
            },
          }),
        };
      }
      if (name === 'categories') {
        return {
          find: () => ({
            sort() { return this; },
            skip() { return this; },
            limit() { return this; },
            async toArray() { return structuredClone(categories); },
          }),
          countDocuments: async () => categories.length,
        };
      }
      if (name === 'settings') {
        return {
          findOne: async () => ({ _id: 'shop', ...SEED_SETTINGS }),
        };
      }
      return {
        findOne: async () => null,
        countDocuments: async () => 0,
      };
    },
  } as unknown as Db;

  const prodPage = await getProductsPage(mockDb, {}, { limit: 20, page: 1, skip: 0 });
  assert.equal(prodPage.items.length, 2);
  assert.equal(prodPage.categories.length, 2);
  assert.equal(prodPage.items[1].planSummary, '1 custom (12m, fixed)');

  const catPage = await getCategoriesPage(mockDb, {}, { limit: 20, page: 1, skip: 0 });
  assert.equal(catPage.items.length, 2);
  assert.equal(catPage.items[0].productCount, 1);
  assert.equal(catPage.items[1].maxInstallmentMonths, 18);
});
