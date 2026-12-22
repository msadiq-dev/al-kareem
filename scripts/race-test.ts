import { MongoClient } from 'mongodb';
import assert from 'node:assert/strict';
import { executeAdminPaymentDecision, type AdminWorkflowStore } from '../src/lib/adminLogic';
import type { InstallmentAccount, InstallmentApplication, KistPayment } from '../src/types/store';
import { calculateInstallment, generateKistSchedule } from '../src/lib/installment';

async function runRaceTest() {
  const uri = process.env.MONGODB_URI;
  if (!uri) {
    console.error('ERROR: MONGODB_URI environment variable is required.');
    console.log('Run with: npx tsx --env-file=.env.local scripts/race-test.ts');
    process.exit(1);
  }

  const dbName = process.env.MONGODB_DB_NAME || 'alsadie_race_test_real';
  const forceFlag = process.argv.includes('--force');

  if (dbName.toLowerCase() === 'alsadie' && !forceFlag) {
    console.error(`REFUSING TO RUN: MONGODB_DB_NAME is set to production database "alsadie".`);
    console.error(`Pass --force if you really want to run against "alsadie", or use a test database name.`);
    console.error(`Exact command: npx tsx --env-file=.env.local scripts/race-test.ts --force`);
    process.exit(1);
  }

  console.log(`Connecting to MongoDB at ${uri} (db: ${dbName})...`);
  const client = new MongoClient(uri);
  await client.connect();
  const db = client.db(dbName);

  const paymentsCol: any = db.collection('payments');
  const accountsCol: any = db.collection('accounts');
  const applicationsCol: any = db.collection('applications');
  const auditLogsCol: any = db.collection('auditLogs');
  const countersCol: any = db.collection('counters');

  const testPayId = `pay-race-real-${Date.now()}`;
  const testAccId = `acc-race-real-${Date.now()}`;
  const testAppId = `app-race-real-${Date.now()}`;

  await paymentsCol.deleteOne({ id: testPayId });
  await accountsCol.deleteOne({ id: testAccId });
  await applicationsCol.deleteOne({ id: testAppId });
  await auditLogsCol.deleteMany({ entityId: testAccId });

  const terms = calculateInstallment(100_000, 20_000, 6, 15, 20);
  const account: InstallmentAccount = {
    id: testAccId,
    accountNo: 'ACC-RACE-REAL-1',
    applicationId: testAppId,
    customerId: 'cust-race-1',
    customerName: 'Real Racer',
    customerPhone: '03009998888',
    productName: 'Real AC',
    productSlug: 'real-ac',
    terms,
    deliveryDate: new Date().toISOString(),
    firstDueDate: new Date(Date.now() + 30 * 86400000).toISOString(),
    totalPayable: terms.totalPayable,
    totalPaid: 0,
    balance: terms.totalPayable,
    status: 'Active',
    kists: generateKistSchedule(testAccId, terms, new Date(Date.now() + 30 * 86400000).toISOString()),
  };

  const payment: KistPayment = {
    id: testPayId,
    accountId: testAccId,
    accountNo: 'ACC-RACE-REAL-1',
    customerId: 'cust-race-1',
    customerName: 'Real Racer',
    productName: 'Real AC',
    amount: 15_000,
    method: 'Easypaisa',
    transactionId: `TID-REAL-RACE-${Date.now()}`,
    paidOn: new Date().toISOString(),
    senderInfo: 'Real Racer',
    status: 'Pending Verification',
    allocations: [],
    source: 'online',
    createdAt: new Date().toISOString(),
  };

  const application: InstallmentApplication = {
    id: testAppId,
    applicationNo: 'APP-RACE-REAL-1',
    customerId: 'cust-race-1',
    productId: 'prod-race-1',
    productSlug: 'real-ac',
    productName: 'Real AC',
    cashPrice: 100_000,
    terms,
    applicant: {
      fullName: 'Real Racer',
      fatherName: 'Father',
      cnic: '17301-9999999-1',
      mobile: '03009998888',
      whatsapp: '03009998888',
      currentAddress: 'Peshawar',
      permanentAddress: 'Peshawar',
      city: 'Peshawar',
      yearsAtAddress: 3,
      houseStatus: 'Owned',
      occupation: 'Job',
      employerOrShop: 'Shop',
      officePhone: '',
      monthlyIncome: 50_000,
    },
    guarantors: [
      {
        name: 'G1',
        fatherName: 'F1',
        cnic: '17301-1111111-1',
        mobile: '03001111111',
        address: 'Peshawar',
        relation: 'Brother',
        occupation: 'Job',
      },
      {
        name: 'G2',
        fatherName: 'F2',
        cnic: '17301-2222222-2',
        mobile: '03002222222',
        address: 'Peshawar',
        relation: 'Uncle',
        occupation: 'Job',
      },
    ],
    documents: {
      cnicFront: { label: 'Front', fileName: 'f.jpg', publicId: 'al-sadie/private/docs/cust-race-1/f' },
      cnicBack: { label: 'Back', fileName: 'b.jpg', publicId: 'al-sadie/private/docs/cust-race-1/b' },
      photo: { label: 'Photo', fileName: 'p.jpg', publicId: 'al-sadie/private/docs/cust-race-1/p' },
      bill: { label: 'Bill', fileName: 'bi.jpg', publicId: 'al-sadie/private/docs/cust-race-1/bi' },
    },
    status: 'Pending',
    riskFlags: [],
    createdAt: new Date().toISOString(),
  };

  await accountsCol.insertOne(account);
  await paymentsCol.insertOne(payment);
  await applicationsCol.insertOne(application);

  const mongoStore: AdminWorkflowStore = {
    async getSettings() {
      return {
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
      };
    },
    async getPaymentById(id) {
      const doc = await paymentsCol.findOne({ id });
      return doc ? (doc as unknown as KistPayment) : null;
    },
    async claimPendingPayment(paymentId, claimSet) {
      const res = await paymentsCol.findOneAndUpdate(
        { id: paymentId, status: 'Pending Verification', processingStep: { $exists: false } },
        { $set: claimSet },
        { returnDocument: 'after' }
      );
      return res ? (res as unknown as KistPayment) : null;
    },
    async updatePaymentFields(paymentId, setFields) {
      await paymentsCol.updateOne({ id: paymentId }, { $set: setFields });
    },
    async allocateReceiptNo() {
      const counter = await countersCol.findOneAndUpdate(
        { _id: 'receipt' },
        { $inc: { seq: 1 } },
        { upsert: true, returnDocument: 'after' }
      );
      const seq = counter?.seq || 1000;
      return `ALK-2026-${String(seq).padStart(6, '0')}`;
    },
    async getAccountById(id) {
      const doc = await accountsCol.findOne({ id });
      return doc ? (doc as unknown as InstallmentAccount) : null;
    },
    async updateAccount(accountId, setFields) {
      await accountsCol.updateOne({ id: accountId }, { $set: setFields });
    },
    async insertPaymentIdempotent(p) {
      const existing = await paymentsCol.findOne({ id: p.id });
      if (existing) return false;
      await paymentsCol.insertOne(p);
      return true;
    },
    async getApplicationById(id) {
      const doc = await applicationsCol.findOne({ id });
      return doc ? (doc as unknown as InstallmentApplication) : null;
    },
    async updateApplicationFields(appId, setFields) {
      await applicationsCol.updateOne({ id: appId }, { $set: setFields });
    },
    async claimApplicationForDelivery(appId, claimSet) {
      const res = await applicationsCol.findOneAndUpdate(
        { id: appId, status: { $ne: 'Delivered' } },
        { $set: claimSet },
        { returnDocument: 'after' }
      );
      return res ? (res as unknown as InstallmentApplication) : null;
    },
    async allocateAccountNo() {
      const counter = await countersCol.findOneAndUpdate(
        { _id: 'account' },
        { $inc: { seq: 1 } },
        { upsert: true, returnDocument: 'after' }
      );
      const seq = counter?.seq || 100;
      return {
        seq,
        accountId: `acc-${seq}`,
        accountNo: `ACC-${seq}`,
      };
    },
    async insertAccount(acc) {
      await accountsCol.insertOne(acc);
    },
    async getProductById() {
      return null;
    },
    async getCategoryBySlug() {
      return null;
    },
    async decrementProductStockOnce() {
      return true;
    },
    async pushNotification() {},
    async pushAudit(actorName, action, entity, entityId, detail) {
      await auditLogsCol.insertOne({
        _id: `aud-${Date.now()}-${Math.random()}`,
        actorName,
        action,
        entity,
        entityId,
        detail,
        createdAt: new Date().toISOString(),
      });
    },
  };

  console.log(`Firing 2 concurrent verification requests for payment ${testPayId}...`);
  console.log(`Exact command: npx tsx --env-file=.env.local scripts/race-test.ts`);
  const promises = Promise.allSettled([
    executeAdminPaymentDecision(mongoStore, { paymentId: testPayId, action: 'verify', actorName: 'RaceTester1' }),
    executeAdminPaymentDecision(mongoStore, { paymentId: testPayId, action: 'verify', actorName: 'RaceTester2' }),
  ]);

  const results = await promises;
  const successes = results.filter((r) => r.status === 'fulfilled');
  const failures = results.filter((r) => r.status === 'rejected');

  console.log(`Results: ${successes.length} successes, ${failures.length} failures.`);

  assert.equal(successes.length, 1, 'Exactly one verification request must succeed');
  assert.equal(failures.length, 1, 'Exactly one verification request must fail with 409 Conflict');
  const err = (failures[0] as PromiseRejectedResult).reason as { statusCode?: number };
  assert.equal(err.statusCode, 409, 'Failed request must return status 409');

  const updatedAccount = await accountsCol.findOne({ id: testAccId });
  assert.equal(updatedAccount.totalPaid, 15_000);
  assert.equal(updatedAccount.balance, terms.totalPayable - 15_000);

  const updatedPayment = await paymentsCol.findOne({ id: testPayId });
  assert.equal(updatedPayment.status, 'Verified');
  assert.ok(updatedPayment.receiptNo, 'Receipt number must be generated');

  const auditCount = await auditLogsCol.countDocuments({ entityId: testAccId });
  assert.equal(auditCount, 1, 'Exactly one audit log entry must be created');

  await paymentsCol.deleteOne({ id: testPayId });
  await accountsCol.deleteOne({ id: testAccId });
  await applicationsCol.deleteOne({ id: testAppId });
  await auditLogsCol.deleteMany({ entityId: testAccId });
  await client.close();

  console.log('PASS');
}

runRaceTest().catch((err) => {
  console.error('Race test failed:', err);
  process.exit(1);
});
