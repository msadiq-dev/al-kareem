import assert from 'node:assert/strict';
import {
  allocatePaymentFIFO,
  calculateInstallment,
  calculateMarkupPercentFromKist,
  deriveFixedPlanValues,
  generateKistSchedule,
  getLowestMonthlyPlan,
  getPlansForProduct,
  parsePlanCsvText,
  validatePlanOption,
} from './installment';
import { SEED_CATEGORIES, SEED_SETTINGS } from './seedData';
import type { InstallmentPlanOption, Product } from '../types/store';

const TEST_PRODUCT: Product = {
  id: 'test-prod-1',
  name: 'Test Appliance 100k',
  slug: 'test-appliance-100k',
  brand: 'TestBrand',
  categorySlug: SEED_CATEGORIES[0].slug,
  categoryName: SEED_CATEGORIES[0].name,
  shortDescription: 'Test product for installment unit assertions.',
  description: 'Test product description.',
  descriptionUrdu: '',
  specs: [],
  illustrationKey: 'freezer',
  imageAlt: 'Test product',
  cashPrice: 100_000,
  stock: 5,
  warranty: '1 Year',
  installmentAvailable: true,
  isFeatured: true,
  isActive: true,
  seoTitle: 'Test Appliance',
  seoDescription: 'Test product',
  tags: ['test'],
};

// 1. Existing RPD Section 6.3 worked example (percent mode)
{
  const terms = calculateInstallment(100_000, 20_000, 12, 15, 20);
  assert.equal(terms.financed, 80_000);
  assert.equal(terms.markup, 12_000);
  assert.equal(terms.totalPayable, 92_000);
  assert.equal(terms.kist, 7_670);
  assert.equal(terms.lastKist, 7_630);
  assert.equal(terms.grandTotal, 112_000);
  assert.equal(terms.kist * 11 + terms.lastKist, terms.totalPayable);
}

// 2. Fixed plan with fixed advance (cash 100000, advance 20000, 12 months, kist 7500)
{
  const fixedPlan: InstallmentPlanOption = {
    months: 12,
    mode: 'fixed',
    advanceMode: 'fixed',
    advance: 20_000,
    kist: 7_500,
    markupPercent: 0, // ignored/derived by server
    isActive: true,
    note: 'Showroom fixed package',
  };
  // Even if caller passes 40000 advance, advanceMode: 'fixed' locks advance to 20000
  const terms = calculateInstallment(100_000, 40_000, fixedPlan, 20);
  assert.equal(terms.advance, 20_000);
  assert.equal(terms.financed, 80_000);
  assert.equal(terms.totalPayable, 90_000);
  assert.equal(terms.markup, 10_000);
  assert.equal(terms.markupPercent, 12.5);
  assert.equal(terms.kist, 7_500);
  assert.equal(terms.lastKist, 7_500);
  assert.equal(terms.grandTotal, 110_000);
  assert.equal(terms.mode, 'fixed');
  assert.equal(terms.advanceMode, 'fixed');
}

// 3. Fixed plan with flexible advance (derives 12.5%, applies to customer's new financed amount)
{
  const flexFixedPlan: InstallmentPlanOption = {
    months: 12,
    mode: 'fixed',
    advanceMode: 'flexible',
    advance: 20_000,
    kist: 7_500,
    markupPercent: 0,
    isActive: true,
  };
  // Exact match at plan's base advance preserves exact shop numbers
  const atBase = calculateInstallment(100_000, 20_000, flexFixedPlan, 20);
  assert.equal(atBase.totalPayable, 90_000);
  assert.equal(atBase.markupPercent, 12.5);
  assert.equal(atBase.kist, 7_500);

  // Higher advance chosen by customer: financed = 60,000, derived markup = 12.5% -> 7,500
  const at40k = calculateInstallment(100_000, 40_000, flexFixedPlan, 20);
  assert.equal(at40k.advance, 40_000);
  assert.equal(at40k.financed, 60_000);
  assert.equal(at40k.markupPercent, 12.5);
  assert.equal(at40k.markup, 7_500);
  assert.equal(at40k.totalPayable, 67_500);
  assert.equal(at40k.kist, 5_630);
  assert.equal(at40k.lastKist, 5_570);
  assert.equal(at40k.kist * 11 + at40k.lastKist, 67_500);
  assert.equal(at40k.grandTotal, 107_500);
}

// 4. Last kist adjustment (totalPayable specified directly OR kist + lastKist specified)
{
  const fromTotal = deriveFixedPlanValues({
    cashPrice: 100_000,
    advance: 20_000,
    months: 12,
    totalPayable: 91_000,
  });
  assert.equal(fromTotal.kist, 7_590);
  assert.equal(fromTotal.lastKist, 7_510);
  assert.equal(fromTotal.kist * 11 + fromTotal.lastKist, 91_000);
  assert.equal(fromTotal.markup, 11_000);
  assert.equal(fromTotal.markupPercent, 13.75);

  const explicitLast = deriveFixedPlanValues({
    cashPrice: 100_000,
    advance: 20_000,
    months: 12,
    kist: 7_500,
    lastKist: 6_500,
  });
  assert.equal(explicitLast.totalPayable, 89_000);
  assert.equal(explicitLast.markup, 9_000);
  assert.equal(explicitLast.markupPercent, 11.25);
}

// 5. Reject invalid fixed plan where kist * months < financed
{
  assert.throws(
    () =>
      deriveFixedPlanValues({
        cashPrice: 100_000,
        advance: 20_000,
        months: 12,
        kist: 6_000, // 72,000 < 80,000 financed
      }),
    /less than financed/i
  );

  const check = validatePlanOption(100_000, {
    months: 12,
    mode: 'fixed',
    advanceMode: 'fixed',
    advance: 20_000,
    kist: 6_000,
    markupPercent: 0,
    isActive: true,
  });
  assert.equal(check.ok, false);
}

// 6. getPlansForProduct & getLowestMonthlyPlan unified common shape
{
  const mixedProduct: Product = {
    ...TEST_PRODUCT,
    cashPrice: 100_000,
    installmentAvailable: true,
    customPlans: [
      { months: 10, mode: 'percent', markupPercent: 10, advanceMode: 'flexible', isActive: true },
      {
        months: 15,
        mode: 'fixed',
        advanceMode: 'fixed',
        advance: 20_000,
        kist: 6_400,
        markupPercent: 0,
        isActive: true,
        note: 'Includes 1st service free',
      },
    ],
  };
  const resolved = getPlansForProduct(mixedProduct, SEED_SETTINGS, 12);
  assert.equal(resolved.length, 2);
  assert.equal(resolved[0].months, 10);
  assert.equal(resolved[0].mode, 'percent');
  assert.equal(resolved[1].months, 15);
  assert.equal(resolved[1].mode, 'fixed');
  assert.equal(resolved[1].totalPayable, 96_000);
  assert.equal(resolved[1].markupPercent, 20);
  assert.equal(resolved[1].note, 'Includes 1st service free');

  const lowest = getLowestMonthlyPlan(mixedProduct, SEED_SETTINGS, SEED_CATEGORIES[0].maxInstallmentMonths);
  assert.ok(lowest);
  assert.equal(lowest.kist, 6_400);
  assert.equal(lowest.months, 15);
}

// 7. Existing FIFO allocation & schedule & reverse kist helper
{
  const terms = calculateInstallment(100_000, 20_000, 12, 15, 20);
  const kists = generateKistSchedule('acc-1', terms, '2026-06-01T00:00:00.000Z');
  assert.equal(kists.length, 12);
  assert.equal(kists[11].amount, 7_630);
  const alloc = allocatePaymentFIFO(kists, 10_000, '2026-06-01T00:00:00.000Z');
  assert.equal(alloc.updatedKists[0].status, 'Paid');
  assert.equal(alloc.updatedKists[1].status, 'Partially Paid');
  assert.equal(alloc.updatedKists[1].paidAmount, 2_330);
  assert.equal(calculateMarkupPercentFromKist(100_000, 20_000, 12, 7_500), 12.5);
}

// 8. CSV parser & code cross-check flags invalid rows as Problem
{
  const csv = [
    'name,cashPrice,advance,months,kist,totalPayable,note',
    'Honda CD 70,100000,20000,12,7500,90000,Popular plan',
    'Honda CD 70,100000,20000,12,6000,,Too low kist',
  ].join('\n');
  const parsed = parsePlanCsvText(csv, [TEST_PRODUCT]);
  assert.equal(parsed.items.length, 1);
  assert.equal(parsed.items[0].plans[0].status, 'OK');
  assert.equal(parsed.items[0].plans[0].derivedMarkupPercent, 12.5);
  assert.equal(parsed.items[0].plans[1].status, 'Problem');
  assert.equal(parsed.items[0].status, 'Problem');
}

console.log('ALL_INSTALLMENT_TESTS_PASSED');
