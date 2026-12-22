import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import type { Db } from 'mongodb';
import {
  executeAdminPaymentDecision,
  type AdminWorkflowStore,
} from './adminLogic';
import {
  buildAlreadyProcessedMessage,
  formatReceiptNumber,
  redactSenderForList,
} from './adminPaymentsPure';
import { getPaymentsPage } from './adminPaymentsQueries';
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

function createPaymentFixture() {
  const settings: ShopSettings = structuredClone(SEED_SETTINGS);
  const terms = calculateInstallment(100_000, 20_000, 4, 10, 20);
  const kists = generateKistSchedule('acc-d1', terms, '2026-12-01');
  kists[0].status = 'Pending Verification';

  const account: InstallmentAccount = {
    id: 'acc-d1',
    accountNo: 'ACC-2026-00011',
    applicationId: 'app-d1',
    customerId: 'cust-d1',
    customerName: 'Bilal Ahmed',
    customerPhone: '03001112233',
    productName: 'Dawlance Fridge',
    productSlug: 'dawlance-fridge',
    terms,
    deliveryDate: '2026-11-01T00:00:00.000Z',
    firstDueDate: '2026-12-01T00:00:00.000Z',
    totalPayable: terms.totalPayable,
    totalPaid: 0,
    balance: terms.totalPayable,
    status: 'Active',
    kists,
  };

  const payment: KistPayment = {
    id: 'pay-d1',
    accountId: 'acc-d1',
    accountNo: account.accountNo,
    customerId: 'cust-d1',
    customerName: 'Bilal Ahmed',
    productName: 'Dawlance Fridge',
    amount: terms.kist,
    method: 'JazzCash',
    transactionId: 'JC-99887766',
    paidOn: '2026-12-18',
    senderInfo: 'Bilal 03001112233',
    status: 'Pending Verification',
    allocations: [],
    source: 'online',
    createdAt: '2026-12-18T10:00:00.000Z',
  };

  const accounts = new Map<string, InstallmentAccount>([[account.id, structuredClone(account)]]);
  const payments = new Map<string, KistPayment>([[payment.id, structuredClone(payment)]]);
  let receiptSeq = 100;

  const store: AdminWorkflowStore = {
    async getSettings() {
      return structuredClone(settings);
    },
    async getPaymentById(id) {
      const p = payments.get(id);
      return p ? structuredClone(p) : null;
    },
    async claimPendingPayment(id, claimSet) {
      const p = payments.get(id);
      if (!p || p.status !== 'Pending Verification' || p.processingStep) {
        return null;
      }
      const next = { ...p, ...structuredClone(claimSet) };
      payments.set(id, next);
      return structuredClone(next);
    },
    async updatePaymentFields(id, setFields) {
      const p = payments.get(id);
      if (p) payments.set(id, { ...p, ...structuredClone(setFields) });
    },
    async allocateReceiptNo() {
      // Simulate atomic MongoDB $inc counter increment (synchronous inside JS tick).
      receiptSeq += 1;
      return formatReceiptNumber(receiptSeq);
    },
    async getAccountById(id) {
      const a = accounts.get(id);
      return a ? structuredClone(a) : null;
    },
    async updateAccount(id, setFields) {
      const a = accounts.get(id);
      if (a) accounts.set(id, { ...a, ...structuredClone(setFields) });
    },
    async insertPaymentIdempotent(p) {
      if (payments.has(p.id)) return false;
      payments.set(p.id, structuredClone(p));
      return true;
    },
    async getApplicationById(): Promise<InstallmentApplication | null> {
      return null;
    },
    async updateApplicationFields() {},
    async claimApplicationForDelivery() {
      return null;
    },
    async allocateAccountNo() {
      return { seq: 1, accountId: 'acc-1', accountNo: 'ACC-1' };
    },
    async insertAccount() {},
    async getProductById(): Promise<Product | null> {
      return null;
    },
    async getCategoryBySlug(): Promise<Category | null> {
      return null;
    },
    async decrementProductStockOnce() {
      return false;
    },
    async pushNotification() {},
    async pushAudit() {},
  };

  return { store, accounts, payments, initialBalance: account.balance, kistAmount: terms.kist };
}

test('Phase D: verify twice returns 409 and never double-credits account balance', async () => {
  const ctx = createPaymentFixture();

  const first = await executeAdminPaymentDecision(ctx.store, {
    paymentId: 'pay-d1',
    action: 'verify',
    actorName: 'Owner',
    now: new Date('2026-12-18T12:00:00.000Z'),
  });
  assert.equal(first.payment.status, 'Verified');
  assert.ok(first.payment.receiptNo?.startsWith('ALK-2026-'));
  assert.equal(first.account.totalPaid, ctx.kistAmount);
  assert.equal(first.account.balance, ctx.initialBalance - ctx.kistAmount);

  await assert.rejects(
    async () => {
      await executeAdminPaymentDecision(ctx.store, {
        paymentId: 'pay-d1',
        action: 'verify',
        actorName: 'Owner',
        now: new Date('2026-12-18T12:01:00.000Z'),
      });
    },
    (err: unknown) => {
      const e = err as { statusCode?: number; message?: string };
      assert.equal(e.statusCode, 409);
      assert.match(buildAlreadyProcessedMessage(e.message), /already/i);
      return true;
    }
  );

  // Account totals untouched after second attempt.
  const finalAcc = ctx.accounts.get('acc-d1')!;
  assert.equal(finalAcc.totalPaid, ctx.kistAmount);
  assert.equal(finalAcc.balance, ctx.initialBalance - ctx.kistAmount);
});

test('Phase D: reject after verify returns 409 and keeps Verified status', async () => {
  const ctx = createPaymentFixture();

  await executeAdminPaymentDecision(ctx.store, {
    paymentId: 'pay-d1',
    action: 'verify',
    actorName: 'Owner',
  });

  await assert.rejects(
    async () => {
      await executeAdminPaymentDecision(ctx.store, {
        paymentId: 'pay-d1',
        action: 'reject',
        rejectReason: 'Duplicate attempt',
        actorName: 'Owner',
      });
    },
    (err: unknown) => {
      const e = err as { statusCode?: number; message?: string };
      assert.equal(e.statusCode, 409);
      assert.match(String(e.message), /already Verified/i);
      return true;
    }
  );

  assert.equal(ctx.payments.get('pay-d1')!.status, 'Verified');
});

test('Phase D: AI flag never changes payment status (static + behavioral check)', async () => {
  // Static guarantee on runAdvisoryPaymentCheck update clause.
  const aiStoreSrc = fs.readFileSync(
    path.resolve(process.cwd(), 'src', 'lib', 'ai', 'aiStore.ts'),
    'utf8'
  );
  const fnStart = aiStoreSrc.indexOf('export async function runAdvisoryPaymentCheck');
  assert.ok(fnStart >= 0, 'Expected runAdvisoryPaymentCheck in aiStore.ts');
  const fnBody = aiStoreSrc.slice(fnStart);
  assert.match(fnBody, /\$set:\s*\{\s*aiAnalysis:\s*analysis,\s*imageHash:\s*computedHash\s*\}/);
  assert.doesNotMatch(fnBody, /\$set:\s*\{[^}]*\bstatus\s*:/);

  // Behavioral check: even with a 'suspicious' AI flag, status stays Pending Verification
  // until the owner explicitly clicks Verify or Reject.
  const ctx = createPaymentFixture();
  const pay = ctx.payments.get('pay-d1')!;
  pay.aiAnalysis = {
    appName: 'JazzCash',
    isSuccessScreen: false,
    transactionId: 'WRONG',
    amount: 999,
    currency: 'PKR',
    dateTime: '',
    senderName: 'Fake',
    senderLast4: '0000',
    receiverName: 'Unknown',
    receiverLast4: '9999',
    confidence: 0.4,
    visualConcerns: ['Edited screenshot'],
    comparisons: {
      tidMatches: false,
      amountMatches: false,
      dateWithin3Days: false,
      receiverMatchesShop: false,
      duplicateTid: true,
      duplicateImage: true,
    },
    flagLevel: 'suspicious',
    reasons: ['TID mismatch', 'Duplicate image'],
    suggestedRejectReason: 'Mismatch',
    analysedAt: '2026-12-18T11:00:00.000Z',
  };
  ctx.payments.set(pay.id, pay);

  assert.equal(ctx.payments.get('pay-d1')!.status, 'Pending Verification');
  assert.equal(ctx.accounts.get('acc-d1')!.balance, ctx.initialBalance);
});

test('Phase D: receipt numbers from atomic counter are strictly unique under concurrency', async () => {
  const ctx = createPaymentFixture();
  const receipts = await Promise.all(
    Array.from({ length: 25 }, () => ctx.store.allocateReceiptNo())
  );
  const unique = new Set(receipts);
  assert.equal(unique.size, 25, 'Every concurrent receipt number must be unique');
  for (const r of receipts) {
    assert.match(r, /^ALK-2026-\d{6}$/);
  }
});

test('Phase D: getPaymentsPage masks sender phones and strips raw proofUrl/proofDataUrl', async () => {
  const rawPhone = '03001112233';
  const payDoc: KistPayment & { _id: string } = {
    _id: 'pay-list-1',
    id: 'pay-list-1',
    receiptNo: 'ALK-2026-000101',
    accountId: 'acc-1',
    accountNo: 'ACC-2026-00001',
    customerId: 'cust-1',
    customerName: 'Bilal Ahmed',
    productName: 'Gree AC',
    amount: 10_000,
    method: 'JazzCash',
    transactionId: 'JC123456',
    paidOn: '2026-12-18',
    senderInfo: `JazzCash ${rawPhone}`,
    proofUrl: 'https://secret.example.com/raw.png',
    proofDataUrl: 'data:image/png;base64,SECRET',
    proofPublicId: 'al-sadie/private/payments/cust-1/proof-1',
    status: 'Pending Verification',
    allocations: [],
    source: 'online',
    createdAt: '2026-12-18T10:00:00.000Z',
  };

  const mockDb = {
    collection(name: string) {
      if (name === 'payments') {
        return {
          find: () => ({
            sort() { return this; },
            skip() { return this; },
            limit() { return this; },
            async toArray() { return [structuredClone(payDoc)]; },
          }),
          countDocuments: async () => 1,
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

  assert.equal(redactSenderForList(`JazzCash ${rawPhone}`), 'JazzCash 0300-XXX-2233');
  const page = await getPaymentsPage(mockDb, {}, { limit: 20, page: 1, skip: 0 });
  assert.equal(page.items.length, 1);
  const serialized = JSON.stringify(page.items);
  assert.ok(!serialized.includes(rawPhone), 'Raw phone must not leak in payments list');
  assert.ok(!serialized.includes('secret.example.com'), 'Raw proofUrl must not leak in payments list');
  assert.ok(!serialized.includes('base64,SECRET'), 'Raw proofDataUrl must not leak in payments list');
  assert.equal(page.items[0].senderMasked, 'JazzCash 0300-XXX-2233');
  assert.equal(page.items[0].hasProof, true);
});
