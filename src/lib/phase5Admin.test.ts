import test from 'node:test';
import assert from 'node:assert/strict';
import {
  assertAdminUser,
  executeAdminApplicationDecision,
  executeAdminPaymentDecision,
  isPrivateOrReservedIp,
  validateAdminAccountStatusChange,
  type AdminWorkflowStore,
} from './adminLogic';
import { buildUtf8Csv } from './csv';
import { validateCloudinaryAssetMetadata } from './cloudinary';
import { isValidPrivatePublicIdFormat } from './customerLogic';
import { calculateInstallment, generateKistSchedule } from './installment';
import type {
  InstallmentAccount,
  InstallmentApplication,
  KistPayment,
  ShopSettings,
  UserProfile,
} from '../types/store';

function makeMockAdminWorkflowStore(initial: {
  payment: KistPayment;
  account: InstallmentAccount;
  application: InstallmentApplication;
  settings?: ShopSettings;
}): AdminWorkflowStore {
  let pay = { ...initial.payment };
  let acc = { ...initial.account };
  let app = { ...initial.application };
  let receiptSeq = 100;
  let accountSeq = 1000;
  let stock = 5;

  return {
    async getSettings() {
      return (
        initial.settings || {
          shopName: 'AL-Sadie',
          tagline: '',
          phones: [],
          whatsapp: '',
          address: '',
          city: 'Peshawar',
          timings: '',
          mapLink: '',
          minAdvancePercent: 20,
          graceDays: 5,
          lateFee: { type: 'fixed', amount: 200 },
          earlySettlementRebatePercent: 25,
          plans: [{ months: 6, mode: 'percent', markupPercent: 15, isActive: true }],
          paymentAccounts: [],
          ai: {
            enabled: false,
            dailyLimitPerUser: 10,
            dailyGlobalCap: 100,
            productWriterDailyLimit: 10,
            monthlyCostAlertUsd: 50,
            chatbotGreeting: '',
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
        }
      );
    },
    async getPaymentById(id) {
      return pay.id === id ? { ...pay } : null;
    },
    async claimPendingPayment(paymentId, claimSet) {
      if (pay.id !== paymentId || pay.status !== 'Pending Verification' || pay.processingStep) {
        return null;
      }
      pay = { ...pay, ...claimSet } as KistPayment;
      return { ...pay };
    },
    async updatePaymentFields(paymentId, setFields) {
      if (pay.id === paymentId) {
        pay = { ...pay, ...setFields } as KistPayment;
      }
    },
    async allocateReceiptNo() {
      receiptSeq++;
      return `ALK-2026-${String(receiptSeq).padStart(6, '0')}`;
    },
    async getAccountById(id) {
      return acc.id === id ? { ...acc } : null;
    },
    async updateAccount(accountId, setFields) {
      if (acc.id === accountId) {
        acc = { ...acc, ...setFields } as InstallmentAccount;
      }
    },
    async insertPaymentIdempotent(payment) {
      if (pay.id === payment.id) return false;
      pay = { ...payment };
      return true;
    },
    async getApplicationById(id) {
      return app.id === id ? { ...app } : null;
    },
    async updateApplicationFields(appId, setFields) {
      if (app.id === appId) {
        app = { ...app, ...setFields } as InstallmentApplication;
      }
    },
    async claimApplicationForDelivery(appId, claimSet) {
      if (app.id !== appId || app.status === 'Delivered' || app.status === 'Cancelled') {
        return null;
      }
      app = { ...app, ...claimSet } as InstallmentApplication;
      return { ...app };
    },
    async allocateAccountNo() {
      accountSeq++;
      return {
        seq: accountSeq,
        accountId: `acc-${accountSeq}`,
        accountNo: `ACC-${accountSeq}`,
      };
    },
    async insertAccount(account) {
      acc = { ...account };
    },
    async getProductById(productId) {
      return {
        id: productId,
        name: 'Gree AC 1.5T',
        slug: 'gree-ac',
        brand: 'Gree',
        categorySlug: 'air-conditioners',
        categoryName: 'Air Conditioners',
        shortDescription: 'AC',
        description: 'AC',
        descriptionUrdu: '',
        specs: [],
        illustrationKey: 'ac',
        imageAlt: 'AC',
        cashPrice: 100_000,
        stock,
        warranty: '1 Year',
        installmentAvailable: true,
        isFeatured: true,
        isActive: true,
        seoTitle: 'AC',
        seoDescription: 'AC',
        tags: [],
      };
    },
    async getCategoryBySlug(slug) {
      return {
        id: 'cat-ac',
        name: 'Air Conditioners',
        nameUrdu: '',
        slug,
        order: 1,
        maxInstallmentMonths: 24,
        isActive: true,
      };
    },
    async decrementProductStockOnce(productId) {
      if (stock <= 0) return false;
      stock--;
      return true;
    },
    async pushNotification() {},
    async pushAudit() {},
  };
}

test('Phase 5 #1: assertAdminUser enforces role and blocked checks', () => {
  const customerUser: UserProfile = {
    id: 'c1',
    name: 'Customer',
    phone: '03001112222',
    role: 'customer',
    isBlocked: false,
    aiDocCheckConsent: true,
  };
  const adminUser: UserProfile = {
    id: 'a1',
    name: 'Owner',
    phone: '03003334444',
    role: 'admin',
    isBlocked: false,
    aiDocCheckConsent: true,
  };
  const blockedAdmin: UserProfile = {
    id: 'a2',
    name: 'Blocked Owner',
    phone: '03005556666',
    role: 'admin',
    isBlocked: true,
    aiDocCheckConsent: true,
  };

  assert.throws(() => assertAdminUser(null), { message: /Owner sign-in required/ });
  assert.throws(() => assertAdminUser(customerUser), { message: /Forbidden: Shop Owner/ });
  assert.throws(() => assertAdminUser(blockedAdmin), { message: /Your account is blocked/ });
  assert.doesNotThrow(() => assertAdminUser(adminUser));
});

test('Phase 5 #2: executeAdminPaymentDecision is idempotent and rejects concurrent races', async () => {
  const terms = calculateInstallment(100_000, 20_000, 6, 15, 20);
  const account: InstallmentAccount = {
    id: 'acc-1',
    accountNo: 'ACC-1001',
    applicationId: 'app-1',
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
    kists: generateKistSchedule('acc-1', terms, '2026-07-01T00:00:00.000Z'),
  };

  const payment: KistPayment = {
    id: 'pay-1',
    accountId: 'acc-1',
    accountNo: 'ACC-1001',
    customerId: 'cust-1',
    customerName: 'Ali',
    productName: 'Fridge',
    amount: 15_000,
    method: 'Easypaisa',
    transactionId: 'EP123456',
    paidOn: '2026-06-05T00:00:00.000Z',
    senderInfo: 'Ali',
    status: 'Pending Verification',
    allocations: [],
    source: 'online',
    createdAt: '2026-06-05T00:00:00.000Z',
  };

  const appItem: InstallmentApplication = {
    id: 'app-1',
    applicationNo: 'APP-1',
    customerId: 'cust-1',
    productId: 'prod-1',
    productSlug: 'fridge',
    productName: 'Fridge',
    cashPrice: 100_000,
    terms,
    applicant: {
      fullName: 'Ali',
      fatherName: 'Ahmed',
      cnic: '17301-1234567-1',
      mobile: '03001234567',
      whatsapp: '03001234567',
      currentAddress: 'Peshawar',
      permanentAddress: 'Peshawar',
      city: 'Peshawar',
      yearsAtAddress: 2,
      houseStatus: 'Owned',
      occupation: 'Job',
      employerOrShop: 'Shop',
      officePhone: '',
      monthlyIncome: 40_000,
    },
    guarantors: [
      {
        name: 'G1',
        fatherName: 'F1',
        cnic: '17301-2222222-2',
        mobile: '03011111111',
        address: 'Peshawar',
        relation: 'Brother',
        occupation: 'Job',
      },
      {
        name: 'G2',
        fatherName: 'F2',
        cnic: '17301-3333333-3',
        mobile: '03022222222',
        address: 'Peshawar',
        relation: 'Uncle',
        occupation: 'Job',
      },
    ],
    documents: {
      cnicFront: { label: 'Front', fileName: 'f.jpg', publicId: 'al-sadie/private/docs/cust-1/f' },
      cnicBack: { label: 'Back', fileName: 'b.jpg', publicId: 'al-sadie/private/docs/cust-1/b' },
      photo: { label: 'Photo', fileName: 'p.jpg', publicId: 'al-sadie/private/docs/cust-1/p' },
      bill: { label: 'Bill', fileName: 'bi.jpg', publicId: 'al-sadie/private/docs/cust-1/bi' },
    },
    status: 'Pending',
    riskFlags: [],
    createdAt: '2026-06-01T00:00:00.000Z',
  };

  const store = makeMockAdminWorkflowStore({ payment, account, application: appItem });

  // First verify succeeds
  const res1 = await executeAdminPaymentDecision(store, {
    paymentId: 'pay-1',
    action: 'verify',
    actorName: 'Owner',
  });
  assert.equal(res1.payment.status, 'Verified');
  assert.equal(res1.account.totalPaid, 15_000);

  // Second verify on same payment fails with 409
  await assert.rejects(
    () =>
      executeAdminPaymentDecision(store, {
        paymentId: 'pay-1',
        action: 'verify',
        actorName: 'Owner',
      }),
    (err: unknown) => (err as { statusCode?: number })?.statusCode === 409
  );

  // Concurrent verification attempts via Promise.all ensure only 1 succeeds
  const store2 = makeMockAdminWorkflowStore({
    payment: { ...payment, id: 'pay-2', transactionId: 'EP99999' },
    account,
    application: appItem,
  });
  const results = await Promise.allSettled([
    executeAdminPaymentDecision(store2, { paymentId: 'pay-2', action: 'verify', actorName: 'Owner' }),
    executeAdminPaymentDecision(store2, { paymentId: 'pay-2', action: 'verify', actorName: 'Owner' }),
  ]);

  const fulfilled = results.filter((r) => r.status === 'fulfilled');
  const rejected = results.filter((r) => r.status === 'rejected');
  assert.equal(fulfilled.length, 1);
  assert.equal(rejected.length, 1);
});

test('Phase 5 #3: executeAdminApplicationDecision deliver is idempotent and stock is reduced once', async () => {
  const terms = calculateInstallment(100_000, 20_000, 6, 15, 20);
  const account: InstallmentAccount = {
    id: 'acc-1',
    accountNo: 'ACC-1001',
    applicationId: 'app-1',
    customerId: 'cust-1',
    customerName: 'Ali',
    customerPhone: '03001234567',
    productName: 'AC',
    productSlug: 'ac',
    terms,
    deliveryDate: '2026-06-01T00:00:00.000Z',
    firstDueDate: '2026-07-01T00:00:00.000Z',
    totalPayable: terms.totalPayable,
    totalPaid: 0,
    balance: terms.totalPayable,
    status: 'Active',
    kists: [],
  };

  const appItem: InstallmentApplication = {
    id: 'app-1',
    applicationNo: 'APP-1',
    customerId: 'cust-1',
    productId: 'prod-1',
    productSlug: 'ac',
    productName: 'AC',
    cashPrice: 100_000,
    terms,
    applicant: {
      fullName: 'Ali',
      fatherName: 'Ahmed',
      cnic: '17301-1234567-1',
      mobile: '03001234567',
      whatsapp: '03001234567',
      currentAddress: 'Peshawar',
      permanentAddress: 'Peshawar',
      city: 'Peshawar',
      yearsAtAddress: 2,
      houseStatus: 'Owned',
      occupation: 'Job',
      employerOrShop: 'Shop',
      officePhone: '',
      monthlyIncome: 40_000,
    },
    guarantors: [
      {
        name: 'G1',
        fatherName: 'F1',
        cnic: '17301-2222222-2',
        mobile: '03011111111',
        address: 'Peshawar',
        relation: 'Brother',
        occupation: 'Job',
      },
      {
        name: 'G2',
        fatherName: 'F2',
        cnic: '17301-3333333-3',
        mobile: '03022222222',
        address: 'Peshawar',
        relation: 'Uncle',
        occupation: 'Job',
      },
    ],
    documents: {
      cnicFront: { label: 'Front', fileName: 'f.jpg', publicId: 'al-sadie/private/docs/cust-1/f' },
      cnicBack: { label: 'Back', fileName: 'b.jpg', publicId: 'al-sadie/private/docs/cust-1/b' },
      photo: { label: 'Photo', fileName: 'p.jpg', publicId: 'al-sadie/private/docs/cust-1/p' },
      bill: { label: 'Bill', fileName: 'bi.jpg', publicId: 'al-sadie/private/docs/cust-1/bi' },
    },
    status: 'Approved',
    riskFlags: [],
    createdAt: '2026-06-01T00:00:00.000Z',
  };

  const payment: KistPayment = {
    id: 'pay-dummy',
    accountId: 'acc-1',
    accountNo: 'ACC-1001',
    customerId: 'cust-1',
    customerName: 'Ali',
    productName: 'AC',
    amount: 1000,
    method: 'Cash',
    transactionId: 'TID1',
    paidOn: '2026-06-01',
    senderInfo: '',
    status: 'Verified',
    allocations: [],
    source: 'cash',
    createdAt: '2026-06-01',
  };

  const store = makeMockAdminWorkflowStore({ payment, account, application: appItem });

  const res1 = await executeAdminApplicationDecision(store, {
    applicationId: 'app-1',
    action: 'deliver',
    actorName: 'Owner',
  });
  assert.equal(res1.application.status, 'Delivered');
  assert.ok(res1.account);
  assert.equal(res1.stockDecremented, true);

  // Deliver twice on same application fails with 409
  await assert.rejects(
    () =>
      executeAdminApplicationDecision(store, {
        applicationId: 'app-1',
        action: 'deliver',
        actorName: 'Owner',
      }),
    (err: unknown) => (err as { statusCode?: number })?.statusCode === 409
  );
});

test('Phase 5 #5: validateAdminAccountStatusChange blocks Completed when balance > 0', () => {
  assert.throws(
    () => validateAdminAccountStatusChange({ status: 'Active', balance: 15_000 }, 'Completed'),
    (err: unknown) => (err as { statusCode?: number })?.statusCode === 400
  );
  assert.doesNotThrow(() =>
    validateAdminAccountStatusChange({ status: 'Active', balance: 0 }, 'Completed')
  );
});

test('Phase 5 #9: buildUtf8Csv neutralizes formula injection and starts with BOM', () => {
  const csv = buildUtf8Csv(
    ['Name', 'Amount'],
    [
      ['=SUM(A1:A10)', 5000],
      ['+123456', 2000],
      ['-999', 1000],
      ['@foo', 3000],
      ['Normal User', 4000],
    ]
  );

  assert.ok(csv.startsWith('\uFEFF'));
  assert.ok(csv.includes("'=SUM(A1:A10)"));
  assert.ok(csv.includes("'+123456"));
  assert.ok(csv.includes("'-999"));
  assert.ok(csv.includes("'@foo"));
  assert.ok(csv.includes('"Normal User"'));
});

test('Phase 5 #6 & #8: Cloudinary asset validator and private publicId format enforcement', () => {
  assert.equal(isValidPrivatePublicIdFormat('al-sadie/private/docs/cust-1/cnic.jpg'), true);
  assert.equal(isValidPrivatePublicIdFormat('al-sadie/private/payments/cust-1/proof.png'), true);
  assert.equal(isValidPrivatePublicIdFormat('al-sadie/private/docs/cust-1/../cust-2/cnic.jpg'), false);

  const meta = {
    public_id: 'al-sadie/private/docs/cust-1/cnic.jpg',
    format: 'jpg',
    resource_type: 'image',
    type: 'authenticated',
    bytes: 1024 * 500,
    asset_folder: 'al-sadie/private/docs/cust-1',
  };

  const verified = validateCloudinaryAssetMetadata({
    meta,
    expectedPublicId: 'al-sadie/private/docs/cust-1/cnic.jpg',
    expectedFolder: 'al-sadie/private/docs/cust-1',
    allowedFormats: ['jpg', 'png', 'pdf'],
  });

  assert.equal(verified.publicId, 'al-sadie/private/docs/cust-1/cnic.jpg');
  assert.equal(verified.resourceType, 'image');

  // Wrong folder throws
  assert.throws(
    () =>
      validateCloudinaryAssetMetadata({
        meta,
        expectedPublicId: 'al-sadie/private/docs/cust-1/cnic.jpg',
        expectedFolder: 'al-sadie/private/docs/cust-2',
        allowedFormats: ['jpg', 'png'],
      }),
    (err: unknown) => (err as { statusCode?: number })?.statusCode === 403
  );

  // Wrong type 'upload' throws
  assert.throws(
    () =>
      validateCloudinaryAssetMetadata({
        meta: { ...meta, type: 'upload' },
        expectedPublicId: 'al-sadie/private/docs/cust-1/cnic.jpg',
        expectedFolder: 'al-sadie/private/docs/cust-1',
        allowedFormats: ['jpg', 'png'],
      }),
    (err: unknown) => (err as { statusCode?: number })?.statusCode === 400
  );
});

test('Phase 5 SSRF: isPrivateOrReservedIp blocks loopback, 0.0.0.0/8, CGNAT 100.64/10, and IPv4-mapped IPv6', async () => {
  assert.equal(isPrivateOrReservedIp('127.0.0.1'), true);
  assert.equal(isPrivateOrReservedIp('127.0.0.5'), true);
  assert.equal(isPrivateOrReservedIp('0.0.0.0'), true);
  assert.equal(isPrivateOrReservedIp('0.0.0.1'), true);
  assert.equal(isPrivateOrReservedIp('100.64.0.1'), true);
  assert.equal(isPrivateOrReservedIp('100.127.255.254'), true);
  assert.equal(isPrivateOrReservedIp('100.128.0.1'), false);
  assert.equal(isPrivateOrReservedIp('::ffff:127.0.0.1'), true);
  assert.equal(isPrivateOrReservedIp('::ffff:10.0.0.1'), true);
  assert.equal(isPrivateOrReservedIp('10.0.0.5'), true);
  assert.equal(isPrivateOrReservedIp('192.168.1.10'), true);
  assert.equal(isPrivateOrReservedIp('172.16.0.4'), true);
  assert.equal(isPrivateOrReservedIp('::1'), true);
  assert.equal(isPrivateOrReservedIp('fc00::1'), true);
  assert.equal(isPrivateOrReservedIp('fe80::1'), true);
  assert.equal(isPrivateOrReservedIp('8.8.8.8'), false);
});

test('Phase 5 Recovery: interrupted non-transaction payment verification is recoverable via resume without double-crediting', async () => {
  const terms = calculateInstallment(100_000, 20_000, 6, 15, 20);
  const kists = generateKistSchedule('acc-rec', terms, '2026-07-01T00:00:00.000Z');
  const account: InstallmentAccount = {
    id: 'acc-rec',
    accountNo: 'ACC-2001',
    applicationId: 'app-rec',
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
    kists,
  };

  // Simulate crash right after claimPendingPayment ('claimed') before account allocation ran
  const claimedPayment: KistPayment = {
    id: 'pay-rec-1',
    accountId: 'acc-rec',
    accountNo: 'ACC-2001',
    customerId: 'cust-1',
    customerName: 'Ali',
    productName: 'Fridge',
    amount: 15_000,
    method: 'JazzCash',
    transactionId: 'JC777777',
    paidOn: '2026-06-05T00:00:00.000Z',
    senderInfo: 'Ali',
    status: 'Pending Verification',
    processingStep: 'claimed',
    processingStartedAt: '2026-06-05T00:01:00.000Z',
    receiptNo: 'ALK-2026-000105',
    allocations: [],
    source: 'online',
    createdAt: '2026-06-05T00:00:00.000Z',
  };

  const appItem: InstallmentApplication = {
    id: 'app-rec',
    applicationNo: 'APP-99',
    customerId: 'cust-1',
    productId: 'prod-1',
    productSlug: 'fridge',
    productName: 'Fridge',
    cashPrice: 100_000,
    terms,
    applicant: {
      fullName: 'Ali',
      fatherName: 'Ahmed',
      cnic: '17301-1234567-1',
      mobile: '03001234567',
      whatsapp: '03001234567',
      currentAddress: 'Peshawar',
      permanentAddress: 'Peshawar',
      city: 'Peshawar',
      yearsAtAddress: 2,
      houseStatus: 'Owned',
      occupation: 'Job',
      employerOrShop: 'Shop',
      officePhone: '',
      monthlyIncome: 40_000,
    },
    guarantors: [
      {
        name: 'G1',
        fatherName: 'F1',
        cnic: '17301-2222222-2',
        mobile: '03011111111',
        address: 'Peshawar',
        relation: 'Brother',
        occupation: 'Job',
      },
      {
        name: 'G2',
        fatherName: 'F2',
        cnic: '17301-3333333-3',
        mobile: '03022222222',
        address: 'Peshawar',
        relation: 'Uncle',
        occupation: 'Job',
      },
    ],
    documents: {
      cnicFront: { label: 'Front', fileName: 'f.jpg' },
      cnicBack: { label: 'Back', fileName: 'b.jpg' },
      photo: { label: 'Photo', fileName: 'p.jpg' },
      bill: { label: 'Bill', fileName: 'bi.jpg' },
    },
    status: 'Delivered',
    riskFlags: [],
    createdAt: '2026-06-01T00:00:00.000Z',
  };

  const store = makeMockAdminWorkflowStore({
    payment: claimedPayment,
    account,
    application: appItem,
  });

  // Normal verify/reject refuses because claim marker already exists (409)
  await assert.rejects(
    () =>
      executeAdminPaymentDecision(store, {
        paymentId: 'pay-rec-1',
        action: 'verify',
        actorName: 'Owner',
      }),
    (err: unknown) => (err as { statusCode?: number })?.statusCode === 409
  );

  // Resume finishes allocation once, sets Verified + processingStep: 'completed'
  const resumed = await executeAdminPaymentDecision(store, {
    paymentId: 'pay-rec-1',
    action: 'resume',
    actorName: 'Owner',
  });
  assert.equal(resumed.payment.status, 'Verified');
  assert.equal(resumed.payment.processingStep, 'completed');
  assert.equal(resumed.payment.receiptNo, 'ALK-2026-000105');
  assert.equal(resumed.account.totalPaid, 15_000);
  assert.ok(resumed.account.appliedPaymentIds?.includes('pay-rec-1'));

  // Simulate crash at step 'account_updated' (after account credited, before payment marked Verified)
  const storeAfterAcc = makeMockAdminWorkflowStore({
    payment: {
      ...claimedPayment,
      id: 'pay-rec-2',
      processingStep: 'account_updated',
      allocations: resumed.payment.allocations,
    },
    account: {
      ...account,
      totalPaid: 15_000,
      balance: account.totalPayable - 15_000,
      kists: resumed.account.kists,
      appliedPaymentIds: ['pay-rec-2'],
    },
    application: appItem,
  });

  const resumed2 = await executeAdminPaymentDecision(storeAfterAcc, {
    paymentId: 'pay-rec-2',
    action: 'resume',
    actorName: 'Owner',
  });
  assert.equal(resumed2.payment.status, 'Verified');
  assert.equal(resumed2.payment.processingStep, 'completed');
  // Critical: totalPaid MUST remain 15,000, NOT 30,000!
  assert.equal(resumed2.account.totalPaid, 15_000);
});

test('Phase 5 DB: isTransactionUnsupportedError only matches unsupported transaction errors', async () => {
  const { isTransactionUnsupportedError } = await import('./db');
  assert.equal(isTransactionUnsupportedError({ code: 20, message: 'IllegalOperation' }), true);
  assert.equal(isTransactionUnsupportedError({ codeName: 'IllegalOperation' }), true);
  assert.equal(
    isTransactionUnsupportedError(new Error('Transaction numbers are only allowed on a replica set member')),
    true
  );
  assert.equal(isTransactionUnsupportedError(new Error('Transactions are not supported')), true);
  assert.equal(isTransactionUnsupportedError({ code: 11000, message: 'E11000 duplicate key' }), false);
  assert.equal(isTransactionUnsupportedError(new Error('Connection timed out')), false);
});

