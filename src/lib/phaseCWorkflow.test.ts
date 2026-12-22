import test from 'node:test';
import assert from 'node:assert/strict';
import type { Db } from 'mongodb';
import {
  executeAdminApplicationDecision,
  validateAdminAccountStatusChange,
  type AdminWorkflowStore,
} from './adminLogic';
import {
  buildWhatsAppReminderUrl,
  classifyOverdueBucket,
  computeCustomerHistoryStats,
  computeEarlySettlementQuote,
} from './adminWorkflowPure';
import {
  getAccountsPage,
  getApplicationsPage,
  getOverduePage,
} from './adminWorkflowQueries';
import { calculateInstallment, generateKistSchedule } from './installment';
import { SEED_SETTINGS } from './seedData';
import type {
  Category,
  InstallmentAccount,
  InstallmentApplication,
  KistPayment,
  Product,
  ShopSettings,
} from '../types/store';

function createSampleProduct(): Product {
  return {
    id: 'prod-ac-1',
    name: 'Gree Inverter AC 1.5T',
    slug: 'gree-inverter-ac-15t',
    brand: 'Gree',
    categorySlug: 'air-conditioners',
    categoryName: 'Air Conditioners',
    shortDescription: 'Inverter AC',
    description: 'Inverter AC',
    descriptionUrdu: '',
    specs: [],
    illustrationKey: 'ac',
    imageAlt: 'Gree AC',
    cashPrice: 100_000,
    stock: 5,
    warranty: '1 year',
    installmentAvailable: true,
    minAdvancePercent: 20,
    isFeatured: true,
    isActive: true,
    seoTitle: '',
    seoDescription: '',
    tags: [],
  };
}

function createSampleApplication(id = 'app-c1'): InstallmentApplication {
  const terms = calculateInstallment(100_000, 20_000, 6, 15, 20);
  return {
    id,
    applicationNo: 'APP-2026-000101',
    customerId: 'cust-c1',
    productId: 'prod-ac-1',
    productSlug: 'gree-inverter-ac-15t',
    productName: 'Gree Inverter AC 1.5T',
    cashPrice: 100_000,
    terms,
    applicant: {
      fullName: 'Tariq Mahmood',
      fatherName: 'Rashid Mahmood',
      cnic: '1710112345671',
      mobile: '03001234567',
      whatsapp: '03001234567',
      currentAddress: 'Street 4, Peshawar',
      permanentAddress: 'Street 4, Peshawar',
      city: 'Peshawar',
      yearsAtAddress: 5,
      houseStatus: 'Owned',
      occupation: 'Job',
      employerOrShop: 'City School',
      officePhone: '0915551234',
      monthlyIncome: 85_000,
    },
    guarantors: [
      {
        name: 'G1',
        fatherName: 'GF1',
        cnic: '1710198765431',
        mobile: '03119876543',
        address: 'Charsadda',
        relation: 'Brother',
        occupation: 'Business',
      },
      {
        name: 'G2',
        fatherName: 'GF2',
        cnic: '1710198765432',
        mobile: '03219876543',
        address: 'Peshawar',
        relation: 'Uncle',
        occupation: 'Job',
      },
    ],
    documents: {
      cnicFront: { label: 'CNIC Front', fileName: 'front.jpg', publicId: 'alsadie/private/front' },
      cnicBack: { label: 'CNIC Back', fileName: 'back.jpg', publicId: 'alsadie/private/back' },
      photo: { label: 'Photo', fileName: 'photo.jpg', publicId: 'alsadie/private/photo' },
      bill: { label: 'Bill', fileName: 'bill.jpg', publicId: 'alsadie/private/bill' },
    },
    status: 'Pending',
    riskFlags: [],
    createdAt: '2026-12-10T10:00:00.000Z',
  };
}

function createInMemoryWorkflowStore() {
  const settings: ShopSettings = structuredClone(SEED_SETTINGS);
  const products = new Map<string, Product>([['prod-ac-1', createSampleProduct()]]);
  const applications = new Map<string, InstallmentApplication>([['app-c1', createSampleApplication('app-c1')]]);
  const accounts = new Map<string, InstallmentAccount>();
  const payments = new Map<string, KistPayment>();
  const audits: Array<{ action: string; detail: string }> = [];
  let seqAccount = 1;
  let seqReceipt = 1;
  let stockDecrements = 0;

  const store: AdminWorkflowStore = {
    async getSettings() {
      return structuredClone(settings);
    },
    async getPaymentById(id) {
      const p = payments.get(id);
      return p ? structuredClone(p) : null;
    },
    async claimPendingPayment() {
      return null;
    },
    async updatePaymentFields() {},
    async allocateReceiptNo() {
      return `ALK-2026-${String(seqReceipt++).padStart(6, '0')}`;
    },
    async getAccountById(id) {
      const a = accounts.get(id);
      return a ? structuredClone(a) : null;
    },
    async updateAccount(id, setFields) {
      const existing = accounts.get(id);
      if (existing) accounts.set(id, { ...existing, ...structuredClone(setFields) });
    },
    async insertPaymentIdempotent(p) {
      if (payments.has(p.id)) return false;
      payments.set(p.id, structuredClone(p));
      return true;
    },
    async getApplicationById(id) {
      const a = applications.get(id);
      return a ? structuredClone(a) : null;
    },
    async updateApplicationFields(id, setFields) {
      const existing = applications.get(id);
      if (existing) applications.set(id, { ...existing, ...structuredClone(setFields) });
    },
    async claimApplicationForDelivery(id, claimSet) {
      const existing = applications.get(id);
      if (!existing || existing.status === 'Delivered') return null;
      const updated = { ...existing, ...structuredClone(claimSet) };
      applications.set(id, updated);
      return structuredClone(updated);
    },
    async allocateAccountNo() {
      const n = seqAccount++;
      return { seq: n, accountId: `acc-${n}`, accountNo: `ACC-2026-${String(n).padStart(5, '0')}` };
    },
    async insertAccount(acc) {
      accounts.set(acc.id, structuredClone(acc));
    },
    async getProductById(id) {
      const p = products.get(id);
      return p ? structuredClone(p) : null;
    },
    async getCategoryBySlug(): Promise<Category | null> {
      return null;
    },
    async decrementProductStockOnce(id) {
      const p = products.get(id);
      if (!p || p.stock <= 0) return false;
      p.stock -= 1;
      stockDecrements += 1;
      return true;
    },
    async pushNotification() {},
    async pushAudit(_actor, action, _entity, _entityId, detail) {
      audits.push({ action, detail });
    },
  };

  return {
    store,
    products,
    applications,
    accounts,
    payments,
    audits,
    getStockDecrements: () => stockDecrements,
  };
}

test('Phase C: approve with edited finalAdvance/finalMonths recalculates terms on server', async () => {
  const ctx = createInMemoryWorkflowStore();
  const settings = await ctx.store.getSettings();
  const targetPlan = settings.plans.find((p) => p.months === 12 && p.isActive)!;
  assert.ok(targetPlan, 'Expected active 12-month default plan');

  const expected = calculateInstallment(
    100_000,
    30_000,
    targetPlan,
    settings.minAdvancePercent
  );

  const result = await executeAdminApplicationDecision(ctx.store, {
    applicationId: 'app-c1',
    action: 'approve',
    finalMonths: 12,
    finalAdvance: 30_000,
    remarks: 'Revised to 12 months with higher advance',
    actorName: 'Owner',
    now: new Date('2026-12-18T10:00:00.000Z'),
  });

  assert.equal(result.application.status, 'Approved');
  assert.equal(result.application.terms.months, 12);
  assert.equal(result.application.terms.advance, 30_000);
  assert.equal(result.application.terms.markup, expected.markup);
  assert.equal(result.application.terms.kist, expected.kist);
  assert.equal(result.application.terms.totalPayable, expected.totalPayable);
  assert.equal(result.application.terms.grandTotal, expected.grandTotal);
});

test('Phase C: deliver twice returns 409 on second call and decrements stock only once', async () => {
  const ctx = createInMemoryWorkflowStore();
  const initialStock = ctx.products.get('prod-ac-1')!.stock;

  const first = await executeAdminApplicationDecision(ctx.store, {
    applicationId: 'app-c1',
    action: 'deliver',
    remarks: 'Delivered with advance',
    actorName: 'Owner',
    now: new Date('2026-12-18T10:00:00.000Z'),
  });
  assert.equal(first.application.status, 'Delivered');
  assert.ok(first.account);
  assert.equal(ctx.products.get('prod-ac-1')!.stock, initialStock - 1);
  assert.equal(ctx.getStockDecrements(), 1);
  assert.equal(ctx.accounts.size, 1);
  assert.equal(ctx.payments.size, 1);

  await assert.rejects(
    async () => {
      await executeAdminApplicationDecision(ctx.store, {
        applicationId: 'app-c1',
        action: 'deliver',
        actorName: 'Owner',
        now: new Date('2026-12-18T10:05:00.000Z'),
      });
    },
    (err: unknown) => {
      const e = err as { statusCode?: number; message?: string };
      assert.equal(e.statusCode, 409);
      return true;
    }
  );

  // Idempotency preserved
  assert.equal(ctx.products.get('prod-ac-1')!.stock, initialStock - 1);
  assert.equal(ctx.getStockDecrements(), 1);
  assert.equal(ctx.accounts.size, 1);
  assert.equal(ctx.payments.size, 1);
});

test('Phase C: early settlement quote matches exact markup rebate formula', () => {
  const terms = calculateInstallment(100_000, 20_000, 10, 20, 20);
  // Half of totalPayable still unpaid
  const remaining = Math.round(terms.totalPayable / 2);
  const quote = computeEarlySettlementQuote(
    { balance: remaining, totalPayable: terms.totalPayable, terms },
    50
  );

  const expectedRemainingMarkup = Math.round(
    (terms.markup * remaining) / Math.max(1, terms.totalPayable)
  );
  const expectedRebate = Math.round((expectedRemainingMarkup * 50) / 100);
  assert.equal(quote.remainingBefore, remaining);
  assert.equal(quote.estimatedRemainingMarkup, expectedRemainingMarkup);
  assert.equal(quote.rebate, expectedRebate);
  assert.equal(quote.netSettlement, remaining - expectedRebate);
  assert.ok(quote.netSettlement < remaining);
});

test('Phase C: marking account Completed is blocked while balance > 0', () => {
  assert.throws(
    () => validateAdminAccountStatusChange({ status: 'Active', balance: 5000 }, 'Completed'),
    (err: unknown) => {
      const e = err as { statusCode?: number; message?: string };
      assert.equal(e.statusCode, 400);
      assert.match(String(e.message), /Completed/);
      return true;
    }
  );

  // Allowed once balance is 0
  assert.doesNotThrow(() =>
    validateAdminAccountStatusChange({ status: 'Active', balance: 0 }, 'Completed')
  );
});

test('Phase C: masking enforced in applications, accounts, and overdue lists', async () => {
  const rawPhone = '03001234567';
  const rawCnic = '1710112345671';
  const now = new Date('2026-12-18T12:00:00.000Z');
  const terms = calculateInstallment(100_000, 20_000, 4, 10, 20);
  const kists = generateKistSchedule('acc-1', terms, '2026-12-01');
  kists[0].status = 'Overdue';
  kists[0].dueDate = '2026-12-01';

  const appDoc = createSampleApplication('app-m1');
  const accDoc: InstallmentAccount & { _id: string } = {
    _id: 'acc-1',
    id: 'acc-1',
    accountNo: 'ACC-2026-00001',
    applicationId: 'app-m1',
    customerId: 'cust-c1',
    customerName: 'Tariq Mahmood',
    customerPhone: rawPhone,
    productName: 'Gree Inverter AC 1.5T',
    productSlug: 'gree-inverter-ac-15t',
    terms,
    deliveryDate: '2026-11-01T00:00:00.000Z',
    firstDueDate: '2026-12-01T00:00:00.000Z',
    totalPayable: terms.totalPayable,
    totalPaid: 0,
    balance: terms.totalPayable,
    status: 'Active',
    kists,
  };

  function makeCursor<T>(rows: T[]) {
    return {
      sort() {
        return this;
      },
      skip() {
        return this;
      },
      limit() {
        return this;
      },
      async toArray() {
        return structuredClone(rows);
      },
    };
  }

  const mockDb = {
    collection(name: string) {
      if (name === 'applications') {
        return {
          find: () => makeCursor([{ _id: appDoc.id, ...appDoc }]),
          countDocuments: async () => 1,
        };
      }
      if (name === 'accounts') {
        return {
          find: () => makeCursor([accDoc]),
          countDocuments: async () => 1,
        };
      }
      if (name === 'settings') {
        return {
          findOne: async () => ({ _id: 'shop', ...SEED_SETTINGS }),
        };
      }
      return {
        find: () => makeCursor([]),
        findOne: async () => null,
        countDocuments: async () => 0,
      };
    },
  } as unknown as Db;

  const appsPage = await getApplicationsPage(mockDb, {}, { limit: 20, page: 1, skip: 0 });
  assert.equal(appsPage.items.length, 1);
  assert.equal(appsPage.items[0].maskedPhone, '0300-XXX-4567');
  assert.equal(appsPage.items[0].maskedCnic, '17101-XXXXXXX-1');
  const appsJson = JSON.stringify(appsPage.items);
  assert.ok(!appsJson.includes(rawPhone), 'Raw phone must not leak in applications list');
  assert.ok(!appsJson.includes(rawCnic), 'Raw CNIC must not leak in applications list');

  const accountsPage = await getAccountsPage(mockDb, {}, { limit: 20, page: 1, skip: 0 }, now);
  assert.equal(accountsPage.items.length, 1);
  assert.equal(accountsPage.items[0].maskedPhone, '0300-XXX-4567');
  assert.ok(!JSON.stringify(accountsPage.items).includes(rawPhone), 'Raw phone must not leak in accounts list');

  const overduePage = await getOverduePage(mockDb, {}, { limit: 20, page: 1, skip: 0 }, now);
  assert.equal(overduePage.items.length, 1);
  assert.equal(overduePage.items[0].maskedPhone, '0300-XXX-4567');
  assert.equal(overduePage.items[0].bucket, '8-30');
  assert.ok(!JSON.stringify(overduePage.items).includes(rawPhone), 'Raw phone must not leak in overdue list');
});

test('Phase C helpers: customer history stats, overdue buckets, and WhatsApp URL normalization', () => {
  const now = new Date('2026-12-20T00:00:00.000Z');
  const stats = computeCustomerHistoryStats(
    [
      {
        status: 'Active',
        kists: [
          { id: 'k1', accountId: 'a1', number: 1, dueDate: '2026-12-10', amount: 1000, lateFee: 0, paidAmount: 0, status: 'Overdue' },
          { id: 'k2', accountId: 'a1', number: 2, dueDate: '2026-11-10', amount: 1000, lateFee: 0, paidAmount: 1000, status: 'Paid', paidAt: '2026-11-14T00:00:00.000Z' },
        ],
      },
      {
        status: 'Completed',
        kists: [],
      },
    ],
    now
  );
  assert.equal(stats.activeAccountsCount, 1);
  assert.equal(stats.completedAccountsCount, 1);
  assert.equal(stats.lateKistsCount, 2);
  assert.equal(stats.averageDaysLate, 7); // (10 + 4) / 2

  assert.equal(classifyOverdueBucket(0, false, true), 'due_soon');
  assert.equal(classifyOverdueBucket(5, true, false), '1-7');
  assert.equal(classifyOverdueBucket(15, true, false), '8-30');
  assert.equal(classifyOverdueBucket(45, true, false), '30+');

  const url = buildWhatsAppReminderUrl('0300-1234567', 'Hello World');
  assert.equal(url, 'https://wa.me/923001234567?text=Hello%20World');
});
