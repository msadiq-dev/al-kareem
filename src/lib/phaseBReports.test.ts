import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildApplicationStatsCsv,
  buildCustomerOutstandingCsv,
  buildMonthlyCollectionsCsv,
  buildProductSalesCsv,
  computeApplicationStats,
  computeDashboardKpisReference,
  computeMonthlyCollections,
  computeOutstandingByCustomer,
  computeProductWiseSales,
  parseDateRange,
  redactAuditEntry,
  redactAuditText,
} from './adminReportsPure';
import { buildUtf8Csv, escapeCsvCell } from './csv';
import { calculateInstallment, generateKistSchedule } from './installment';
import type {
  InstallmentAccount,
  InstallmentApplication,
  KistPayment,
} from '../types/store';

test('Phase B Aggregations: KPIs, monthly collections (online vs cash), product sales, customer outstanding, and application stats on fixed sample data', () => {
  const now = new Date('2026-12-18T12:00:00.000Z');
  const terms1 = calculateInstallment(100_000, 20_000, 4, 10, 20);
  const terms2 = calculateInstallment(50_000, 10_000, 4, 10, 20);

  const schedule1 = generateKistSchedule('acc-1', terms1, '2026-12-10');
  // 1 overdue kist, 1 due within 7 days from 2026-12-18
  schedule1[0].status = 'Overdue';
  schedule1[0].dueDate = '2026-12-01';
  schedule1[0].lateFee = 200;
  schedule1[0].paidAmount = 2000;
  schedule1[1].status = 'Due';
  schedule1[1].dueDate = '2026-12-22';
  schedule1[2].status = 'Upcoming';
  schedule1[2].dueDate = '2027-01-22';
  schedule1[3].status = 'Upcoming';
  schedule1[3].dueDate = '2027-02-22';

  const schedule2 = generateKistSchedule('acc-2', terms2, '2026-12-12');
  schedule2[0].status = 'Due';
  schedule2[0].dueDate = '2026-12-20';
  schedule2[1].status = 'Upcoming';
  schedule2[1].dueDate = '2027-01-20';

  const accounts: Array<Pick<InstallmentAccount, 'customerId' | 'customerName' | 'customerPhone' | 'productName' | 'totalPayable' | 'totalPaid' | 'balance' | 'status' | 'deliveryDate' | 'kists'>> = [
    {
      customerId: 'c1',
      customerName: 'Ali Khan',
      customerPhone: '03001234567',
      productName: 'Gree AC 1.5T',
      totalPayable: 88_000,
      totalPaid: 20_000,
      balance: 68_000,
      status: 'Active',
      deliveryDate: '2026-11-05T00:00:00.000Z',
      kists: schedule1,
    },
    {
      customerId: 'c1',
      customerName: 'Ali Khan',
      customerPhone: '03001234567',
      productName: 'Gree AC 1.5T',
      totalPayable: 44_000,
      totalPaid: 10_000,
      balance: 34_000,
      status: 'Active',
      deliveryDate: '2026-12-05T00:00:00.000Z',
      kists: schedule2,
    },
    {
      customerId: 'c2',
      customerName: 'Sara Bibi',
      customerPhone: '03119876543',
      productName: 'Dawlance Fridge',
      totalPayable: 60_000,
      totalPaid: 60_000,
      balance: 0,
      status: 'Completed',
      deliveryDate: '2026-10-01T00:00:00.000Z',
      kists: [],
    },
  ];

  const payments: Array<Pick<KistPayment, 'status' | 'amount' | 'source' | 'verifiedAt' | 'paidOn' | 'createdAt'>> = [
    { status: 'Verified', amount: 15_000, source: 'online', verifiedAt: '2026-12-04T10:00:00.000Z', paidOn: '2026-12-04', createdAt: '2026-12-04T09:00:00.000Z' },
    { status: 'Verified', amount: 5_000, source: 'cash', verifiedAt: '2026-12-10T10:00:00.000Z', paidOn: '2026-12-10', createdAt: '2026-12-10T10:00:00.000Z' },
    { status: 'Verified', amount: 12_000, source: 'online', verifiedAt: '2026-11-15T10:00:00.000Z', paidOn: '2026-11-15', createdAt: '2026-11-15T10:00:00.000Z' },
    { status: 'Pending Verification', amount: 8_000, source: 'online', paidOn: '2026-12-17', createdAt: '2026-12-17T10:00:00.000Z' },
    { status: 'Rejected', amount: 9_000, source: 'online', paidOn: '2026-12-02', createdAt: '2026-12-02T10:00:00.000Z' },
  ];

  const applications: Array<Pick<InstallmentApplication, 'status' | 'createdAt' | 'terms'>> = [
    { status: 'Pending', createdAt: '2026-12-15T10:00:00.000Z', terms: terms1 },
    { status: 'Under Review', createdAt: '2026-12-16T10:00:00.000Z', terms: terms2 },
    { status: 'Delivered', createdAt: '2026-11-01T10:00:00.000Z', terms: terms1 },
  ];

  const kpis = computeDashboardKpisReference({
    totalCustomers: 2,
    applications,
    payments,
    accounts,
    urgentComplaints: 1,
    now,
  });

  assert.equal(kpis.totalCustomers, 2);
  assert.equal(kpis.pendingApplications, 2);
  assert.equal(kpis.pendingProofs, 1);
  assert.equal(kpis.activeAccounts, 2);
  assert.equal(kpis.collectedThisMonth, 20_000);
  assert.equal(kpis.totalOutstanding, 102_000);
  assert.equal(kpis.overdueCount, 1);
  assert.equal(kpis.overdueAmount, schedule1[0].amount + 200 - 2000);
  assert.equal(kpis.dueThisWeekCount, 2);
  assert.equal(kpis.dueThisWeekAmount, schedule1[1].amount + schedule2[0].amount);
  assert.equal(kpis.urgentComplaints, 1);

  // Monthly collections full & date-filtered
  const monthlyAll = computeMonthlyCollections(payments);
  assert.equal(monthlyAll.length, 2);
  assert.deepEqual(monthlyAll[0], {
    month: '2026-12',
    count: 2,
    totalAmount: 20_000,
    cashAmount: 5_000,
    onlineAmount: 15_000,
  });
  const monthlyDec = computeMonthlyCollections(payments, parseDateRange('2026-12-01', '2026-12-31'));
  assert.equal(monthlyDec.length, 1);
  assert.equal(monthlyDec[0].totalAmount, 20_000);

  // Product-wise sales
  const sales = computeProductWiseSales(accounts);
  assert.equal(sales[0].productName, 'Gree AC 1.5T');
  assert.equal(sales[0].accountsCount, 2);
  assert.equal(sales[0].financedVolume, 132_000);
  assert.equal(sales[0].collectedVolume, 30_000);
  assert.equal(sales[0].balanceVolume, 102_000);

  // Outstanding by customer (Active only, phone masked)
  const outstanding = computeOutstandingByCustomer(accounts);
  assert.equal(outstanding.length, 1);
  assert.equal(outstanding[0].customerName, 'Ali Khan');
  assert.equal(outstanding[0].maskedPhone, '0300-XXX-4567');
  assert.equal(outstanding[0].balance, 102_000);

  // Application statistics
  const stats = computeApplicationStats(applications, parseDateRange('2026-12-01', '2026-12-31'));
  assert.equal(stats.total, 2);
  assert.equal(stats.byStatus.find((s) => s.status === 'Pending')?.count, 1);
  assert.equal(stats.byStatus.find((s) => s.status === 'Under Review')?.count, 1);
  assert.equal(stats.byStatus.find((s) => s.status === 'Delivered')?.count, 0);
});

test('Phase B CSV Escaping: UTF-8 BOM, formula-injection neutralization, quoting, and zero raw phones/CNIC', () => {
  assert.equal(escapeCsvCell('=CMD|"/C calc"!A0'), '"\'=CMD|""/C calc""!A0"');
  assert.equal(escapeCsvCell('+1+1'), '"\'+1+1"');
  assert.equal(escapeCsvCell('-100'), '"\'-100"');
  assert.equal(escapeCsvCell('@SUM(A1:A2)'), '"\'@SUM(A1:A2)"');
  assert.equal(escapeCsvCell('\tmalicious'), '"\'\tmalicious"');
  assert.equal(escapeCsvCell('Normal "quoted", cell'), '"Normal ""quoted"", cell"');

  const csv = buildUtf8Csv(['Name', 'Note'], [['=EVIL()', 'Hello, "World"']]);
  assert.equal(csv.startsWith('\uFEFF'), true);
  assert.ok(csv.includes('"\'=EVIL()"'));
  assert.ok(csv.includes('"Hello, ""World"""'));

  const monthlyCsv = buildMonthlyCollectionsCsv([
    { month: '2026-12', count: 2, onlineAmount: 15000, cashAmount: 5000, totalAmount: 20000 },
  ]);
  assert.equal(monthlyCsv.startsWith('\uFEFF'), true);

  const productCsv = buildProductSalesCsv([
    { productName: '+Danger AC', accountsCount: 1, financedVolume: 50000, collectedVolume: 10000, balanceVolume: 40000 },
  ]);
  assert.ok(productCsv.includes('"\'+Danger AC"'));

  const outstandingCsv = buildCustomerOutstandingCsv([
    { customerId: 'c1', customerName: 'Ali', maskedPhone: '0300-XXX-4567', accountsCount: 1, totalPayable: 50000, totalPaid: 10000, balance: 40000 },
  ]);
  assert.ok(outstandingCsv.includes('0300-XXX-4567'));
  assert.ok(!outstandingCsv.includes('03001234567'));

  const appCsv = buildApplicationStatsCsv({
    total: 1,
    byStatus: [{ status: 'Pending', count: 1, totalFinanced: 50000 }],
  });
  assert.equal(appCsv.startsWith('\uFEFF'), true);
});

test('Phase B Audit Redaction: removes CNIC, PK phone numbers, IBANs, URLs, and full transaction IDs', () => {
  const raw =
    'Verified payment for CNIC 17101-1234567-1 and bare 1710112345671 phone 03001234567 alt 0311-987-6543 intl +92 300 5556677 TID: 998877665544 wallet EP-1234567890 IBAN PK36SCBL0000001123456702 proof https://example.com/secret.png';
  const redacted = redactAuditText(raw);

  assert.ok(!redacted.includes('17101-1234567-1'));
  assert.ok(!redacted.includes('1710112345671'));
  assert.ok(!redacted.includes('03001234567'));
  assert.ok(!redacted.includes('0311-987-6543'));
  assert.ok(!redacted.includes('300 5556677'));
  assert.ok(!redacted.includes('998877665544'));
  assert.ok(!redacted.includes('EP-1234567890'));
  assert.ok(!redacted.includes('PK36SCBL0000001123456702'));
  assert.ok(!redacted.includes('https://example.com/secret.png'));

  const entry = redactAuditEntry({
    id: 'audit-1',
    actorName: 'Owner 03001234567',
    action: 'payment.verified',
    entity: 'payment',
    entityId: 'pay-TID: 8877665544',
    detail: 'CNIC 17101-1234567-1 ref: JC9876543210',
    createdAt: '2026-12-18T10:00:00.000Z',
  });
  assert.ok(!entry.actorName.includes('03001234567'));
  assert.ok(!entry.entityId.includes('8877665544'));
  assert.ok(!entry.detail.includes('17101-1234567-1'));
  assert.ok(!entry.detail.includes('JC9876543210'));
});
