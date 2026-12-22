import test from 'node:test';
import assert from 'node:assert/strict';
import {
  assertCustomerOwnership,
  DomainValidationError,
  filterNotificationsForCustomer,
  isPrivatePublicIdOwnedByUser,
  isValidCnic13Digits,
  isValidPkMobile,
  normalizeTransactionIdKey,
  recalculateValidatedApplicationTerms,
  sanitizeApplicationForCustomer,
  sanitizePaymentForCustomer,
  validateCustomerPaymentSubmission,
} from './customerLogic';
import { calculateInstallment, generateKistSchedule } from './installment';
import type {
  InAppNotification,
  InstallmentAccount,
  InstallmentApplication,
  KistPayment,
  Product,
  ShopSettings,
} from '../types/store';

function makeProduct(overrides: Partial<Product> = {}): Product {
  return {
    id: 'prod-ac-1',
    name: 'Inverter AC 1.5 Ton',
    slug: 'inverter-ac-1-5-ton',
    brand: 'Gree',
    categorySlug: 'air-conditioners',
    categoryName: 'Air Conditioners',
    shortDescription: 'DC Inverter',
    description: 'DC Inverter AC',
    descriptionUrdu: '',
    specs: [],
    illustrationKey: 'ac',
    imageAlt: 'Gree AC',
    cashPrice: 120_000,
    stock: 4,
    warranty: '1 Year',
    installmentAvailable: true,
    minAdvancePercent: 20,
    isFeatured: false,
    isActive: true,
    seoTitle: 'AC',
    seoDescription: 'AC',
    tags: [],
    ...overrides,
  };
}

function makeSettings(): Pick<ShopSettings, 'plans' | 'minAdvancePercent'> {
  return {
    minAdvancePercent: 20,
    plans: [
      { months: 3, mode: 'percent', advanceMode: 'flexible', markupPercent: 10, isActive: true },
      { months: 6, mode: 'percent', advanceMode: 'flexible', markupPercent: 15, isActive: true },
      { months: 9, mode: 'percent', advanceMode: 'flexible', markupPercent: 20, isActive: false },
      { months: 18, mode: 'percent', advanceMode: 'flexible', markupPercent: 30, isActive: true },
    ],
  };
}

function makeAccount(customerId = 'cust-A'): InstallmentAccount {
  const terms = calculateInstallment(100_000, 20_000, 4, 10, 20);
  return {
    id: 'acc-1',
    accountNo: 'ACC-1001',
    applicationId: 'app-1',
    customerId,
    customerName: 'Customer A',
    customerPhone: '0300-1111111',
    productName: 'Test Item',
    productSlug: 'test-item',
    terms,
    deliveryDate: '2026-05-01T00:00:00.000Z',
    firstDueDate: '2026-06-01T00:00:00.000Z',
    totalPayable: terms.totalPayable, // 88,000
    totalPaid: 44_000,
    balance: 44_000,
    status: 'Active',
    kists: generateKistSchedule('acc-1', terms, '2026-06-01T00:00:00.000Z'),
  };
}

test('Phase 4 IDOR #1: customer cannot access another customer account, notification, or private file', () => {
  // Ownership check passes for owner, throws 403 for different customer even when allowAdmin=false
  assert.doesNotThrow(() => assertCustomerOwnership('cust-A', 'cust-A', 'customer'));
  assert.throws(
    () => assertCustomerOwnership('cust-A', 'cust-B', 'customer'),
    (err: unknown) => err instanceof DomainValidationError && err.statusCode === 403
  );

  // Payment submission for someone else's account fails with 403
  const accountOwnedByA = makeAccount('cust-A');
  assert.throws(
    () =>
      validateCustomerPaymentSubmission({
        account: accountOwnedByA,
        sessionUserId: 'cust-B',
        amount: 10_000,
        pendingCount: 0,
      }),
    (err: unknown) => err instanceof DomainValidationError && err.statusCode === 403
  );

  // Notifications strictly filtered to session user only
  const notifications: InAppNotification[] = [
    { id: 'n1', userId: 'cust-A', title: 'Yours', message: 'hi', isRead: false, createdAt: '2026-06-01' },
    { id: 'n2', userId: 'cust-B', title: 'Secret', message: 'other', isRead: false, createdAt: '2026-06-01' },
  ];
  const filtered = filterNotificationsForCustomer(notifications, 'cust-A');
  assert.equal(filtered.length, 1);
  assert.equal(filtered[0].id, 'n1');

  // Private Cloudinary folder scoping & path traversal rejection
  assert.equal(isPrivatePublicIdOwnedByUser('al-sadie/private/docs/cust-A/cnic.jpg', 'cust-A', 'document'), true);
  assert.equal(isPrivatePublicIdOwnedByUser('al-sadie/private/docs/cust-B/cnic.jpg', 'cust-A', 'document'), false);
  assert.equal(isPrivatePublicIdOwnedByUser('al-sadie/private/payments/cust-A/proof.jpg', 'cust-A', 'document'), false);
  assert.equal(isPrivatePublicIdOwnedByUser('al-sadie/private/docs/cust-A/../cust-B/cnic.jpg', 'cust-A', 'document'), false);
});

test('Phase 4 Private Media #3: sanitization strips raw public URLs and emits scoped signed media paths', () => {
  const terms = calculateInstallment(100_000, 20_000, 6, 15, 20);
  const rawApp: InstallmentApplication = {
    id: 'app-priv-1',
    applicationNo: 'APP-2026-0001',
    customerId: 'cust-A',
    productId: 'prod-1',
    productSlug: 'fridge',
    productName: 'Fridge',
    cashPrice: 100_000,
    terms,
    applicant: {
      fullName: 'Bilal',
      fatherName: 'Tariq',
      cnic: '17301-1234567-1',
      mobile: '0300-1112233',
      whatsapp: '0300-1112233',
      currentAddress: 'Peshawar',
      permanentAddress: 'Peshawar',
      city: 'Peshawar',
      yearsAtAddress: 3,
      houseStatus: 'Owned',
      occupation: 'Job',
      employerOrShop: 'School',
      officePhone: '',
      monthlyIncome: 50_000,
    },
    guarantors: [
      {
        name: 'G1',
        fatherName: 'F1',
        cnic: '17301-2222222-2',
        mobile: '0301-1111111',
        address: 'Peshawar',
        relation: 'Brother',
        occupation: 'Shop',
      },
      {
        name: 'G2',
        fatherName: 'F2',
        cnic: '17301-3333333-3',
        mobile: '0302-2222222',
        address: 'Peshawar',
        relation: 'Uncle',
        occupation: 'Job',
      },
    ],
    documents: {
      cnicFront: {
        label: 'CNIC Front',
        fileName: 'front.jpg',
        url: 'https://res.cloudinary.com/demo/image/upload/public_leak.jpg',
        publicId: 'al-sadie/private/docs/cust-A/front',
        resourceType: 'image',
        previewDataUrl: 'data:image/jpeg;base64,abc',
      },
      cnicBack: {
        label: 'CNIC Back',
        fileName: 'back.jpg',
        publicId: 'al-sadie/private/docs/cust-A/back',
        resourceType: 'image',
      },
      photo: {
        label: 'Photo',
        fileName: 'photo.jpg',
        publicId: 'al-sadie/private/docs/cust-A/photo',
        resourceType: 'image',
      },
      bill: {
        label: 'Bill',
        fileName: 'bill.pdf',
        publicId: 'al-sadie/private/docs/cust-A/bill',
        resourceType: 'raw',
      },
    },
    status: 'Pending',
    riskFlags: [],
    createdAt: '2026-06-01T00:00:00.000Z',
  };

  const safeApp = sanitizeApplicationForCustomer(rawApp);
  assert.equal(safeApp.documents.cnicFront.url, undefined);
  assert.equal(safeApp.documents.cnicFront.previewDataUrl, undefined);
  assert.equal(
    safeApp.documents.cnicFront.signedUrl,
    '/api/me/media?publicId=al-sadie%2Fprivate%2Fdocs%2Fcust-A%2Ffront&resourceType=image&preview=1'
  );
  assert.equal(
    safeApp.documents.bill.signedUrl,
    '/api/me/media?publicId=al-sadie%2Fprivate%2Fdocs%2Fcust-A%2Fbill&resourceType=raw&preview=1'
  );

  const rawPayment: KistPayment = {
    id: 'pay-1',
    accountId: 'acc-1',
    accountNo: 'ACC-1001',
    customerId: 'cust-A',
    customerName: 'Bilal',
    productName: 'Fridge',
    amount: 10_000,
    method: 'Easypaisa',
    transactionId: 'EP9999',
    paidOn: '2026-06-01T00:00:00.000Z',
    senderInfo: 'Bilal',
    proofFileName: 'proof.png',
    proofUrl: 'https://res.cloudinary.com/demo/image/upload/leak.png',
    proofPublicId: 'al-sadie/private/payments/cust-A/proof',
    proofResourceType: 'image',
    imageHash: 'secret-hash',
    status: 'Pending Verification',
    allocations: [],
    source: 'online',
    createdAt: '2026-06-01T00:00:00.000Z',
  };

  const safePay = sanitizePaymentForCustomer(rawPayment);
  assert.equal(safePay.proofUrl, undefined);
  assert.equal(safePay.imageHash, undefined);
  assert.equal(
    safePay.proofSignedUrl,
    '/api/me/media?publicId=al-sadie%2Fprivate%2Fpayments%2Fcust-A%2Fproof&resourceType=image&preview=1'
  );
});

test('Phase 4 Recalculation #2: server recalculates terms and rejects below-min advance, inactive plans, and category ceiling', () => {
  const product = makeProduct(); // 120,000 PKR, minAdvance 20% = 24,000 PKR
  const settings = makeSettings();

  // Valid recalculation from stored product price (not browser payload)
  const terms = recalculateValidatedApplicationTerms({
    product,
    categoryMaxMonths: 12,
    settings,
    months: 6,
    advance: 30_000,
  });
  assert.equal(terms.cashPrice, 120_000);
  assert.equal(terms.advance, 30_000);
  assert.equal(terms.financed, 90_000);
  assert.equal(terms.markup, 13_500); // 15% of 90,000
  assert.equal(terms.totalPayable, 103_500);
  assert.equal(terms.kist * 5 + terms.lastKist, 103_500);

  // Below minimum advance (23,999 < 24,000) MUST be rejected
  assert.throws(
    () =>
      recalculateValidatedApplicationTerms({
        product,
        categoryMaxMonths: 12,
        settings,
        months: 6,
        advance: 23_999,
      }),
    (err: unknown) => err instanceof DomainValidationError && err.statusCode === 400
  );

  // Fixed-advance plan rejects advance below plan's fixed advance
  const fixedAdvanceProduct = makeProduct({
    customPlans: [
      {
        months: 6,
        mode: 'fixed',
        advanceMode: 'fixed',
        advance: 40_000,
        kist: 15_000,
        markupPercent: 0,
        isActive: true,
      },
    ],
  });
  assert.throws(
    () =>
      recalculateValidatedApplicationTerms({
        product: fixedAdvanceProduct,
        settings,
        months: 6,
        advance: 25_000,
      }),
    (err: unknown) => err instanceof DomainValidationError && err.statusCode === 400
  );

  // Inactive plan (9 months isActive=false) MUST be rejected
  assert.throws(
    () =>
      recalculateValidatedApplicationTerms({
        product,
        categoryMaxMonths: 18,
        settings,
        months: 9,
        advance: 30_000,
      }),
    (err: unknown) => err instanceof DomainValidationError && err.statusCode === 400
  );

  // Exceeding category max months (18m when category max is 12m) MUST be rejected
  assert.throws(
    () =>
      recalculateValidatedApplicationTerms({
        product,
        categoryMaxMonths: 12,
        settings,
        months: 18,
        advance: 30_000,
      }),
    (err: unknown) => err instanceof DomainValidationError && err.statusCode === 400
  );

  // Inactive product MUST be rejected
  assert.throws(
    () =>
      recalculateValidatedApplicationTerms({
        product: makeProduct({ isActive: false }),
        settings,
        months: 6,
        advance: 30_000,
      }),
    (err: unknown) => err instanceof DomainValidationError && err.statusCode === 400
  );
});

test('Phase 4 Payments #2 & #4: overpayment above balance+tolerance, pending cap, and normalized TID rules', () => {
  const account = makeAccount('cust-A'); // balance 44,000

  // Within balance + 50 tolerance passes
  assert.doesNotThrow(() =>
    validateCustomerPaymentSubmission({
      account,
      sessionUserId: 'cust-A',
      amount: 44_050,
      pendingCount: 2,
    })
  );

  // Overpayment beyond balance + 50 tolerance is rejected
  assert.throws(
    () =>
      validateCustomerPaymentSubmission({
        account,
        sessionUserId: 'cust-A',
        amount: 44_051,
        pendingCount: 0,
      }),
    (err: unknown) => err instanceof DomainValidationError && err.statusCode === 400
  );

  // Account with 500 unpaid late fee allows up to balance + 500 + 50
  const withLateFee: InstallmentAccount = {
    ...account,
    kists: account.kists.map((k, idx) =>
      idx === 0 ? { ...k, lateFee: 500, status: 'Overdue' } : k
    ),
  };
  assert.doesNotThrow(() =>
    validateCustomerPaymentSubmission({
      account: withLateFee,
      sessionUserId: 'cust-A',
      amount: 44_550,
      pendingCount: 0,
    })
  );

  // Pending proof limit >= 3 is rejected with 429
  assert.throws(
    () =>
      validateCustomerPaymentSubmission({
        account,
        sessionUserId: 'cust-A',
        amount: 10_000,
        pendingCount: 3,
      }),
    (err: unknown) => err instanceof DomainValidationError && err.statusCode === 429
  );

  // Normalized TID collapses case, whitespace, and punctuation
  assert.equal(normalizeTransactionIdKey('  ep-987 654  '), 'EP987654');
  assert.equal(normalizeTransactionIdKey('EP987654'), 'EP987654');

  // CNIC & PK mobile format checks
  assert.equal(isValidCnic13Digits('17301-1234567-1'), true);
  assert.equal(isValidCnic13Digits('1730112345671'), true);
  assert.equal(isValidCnic13Digits('17301-123456-1'), false);

  assert.equal(isValidPkMobile('0300-1234567'), true);
  assert.equal(isValidPkMobile('+92 300 1234567'), true);
  assert.equal(isValidPkMobile('042-1234567'), false);
});
