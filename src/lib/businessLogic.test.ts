import test from 'node:test';
import assert from 'node:assert/strict';
import {
  allocatePaymentFIFO,
  calculateInstallment,
  computeDaysLate,
  deriveFixedPlanValues,
  generateKistSchedule,
} from './installment';
import { computeLateRiskScore, computeRiskFlags } from './risk';
import type {
  InstallmentAccount,
  InstallmentApplication,
  InstallmentKist,
  InstallmentPlanOption,
  KistPayment,
} from '../types/store';

test('Installment calculation: percent plan with last-kist adjustment', () => {
  const terms = calculateInstallment(100_000, 20_000, 12, 15, 20);
  assert.equal(terms.cashPrice, 100_000);
  assert.equal(terms.advance, 20_000);
  assert.equal(terms.advancePercent, 20);
  assert.equal(terms.months, 12);
  assert.equal(terms.markupPercent, 15);
  assert.equal(terms.financed, 80_000);
  assert.equal(terms.markup, 12_000);
  assert.equal(terms.totalPayable, 92_000);
  assert.equal(terms.kist, 7_670);
  assert.equal(terms.lastKist, 7_630);
  assert.equal(terms.kist * 11 + terms.lastKist, terms.totalPayable);
  assert.equal(terms.grandTotal, 112_000);
  assert.equal(terms.mode, 'percent');
  assert.equal(terms.advanceMode, 'flexible');
});

test('Installment calculation: fixed-price plan with fixed advance & explicit last kist', () => {
  const fixedPlan: InstallmentPlanOption = {
    months: 12,
    mode: 'fixed',
    advanceMode: 'fixed',
    advance: 20_000,
    kist: 7_500,
    lastKist: 6_500,
    markupPercent: 0,
    isActive: true,
    note: 'Fixed package',
  };
  // Fixed advance locks advance to 20,000 regardless of input advance
  const terms = calculateInstallment(100_000, 45_000, fixedPlan, 20);
  assert.equal(terms.advance, 20_000);
  assert.equal(terms.financed, 80_000);
  assert.equal(terms.kist, 7_500);
  assert.equal(terms.lastKist, 6_500);
  assert.equal(terms.totalPayable, 89_000);
  assert.equal(terms.markup, 9_000);
  assert.equal(terms.markupPercent, 11.25);
  assert.equal(terms.grandTotal, 109_000);
  assert.equal(terms.mode, 'fixed');
  assert.equal(terms.advanceMode, 'fixed');

  const derived = deriveFixedPlanValues({
    cashPrice: 100_000,
    advance: 20_000,
    months: 12,
    totalPayable: 91_000,
  });
  assert.equal(derived.kist, 7_590);
  assert.equal(derived.lastKist, 7_510);
  assert.equal(derived.kist * 11 + derived.lastKist, 91_000);
});

test('Installment calculation: flexible advance on percent and fixed plans', () => {
  const flexFixed: InstallmentPlanOption = {
    months: 12,
    mode: 'fixed',
    advanceMode: 'flexible',
    advance: 20_000,
    kist: 7_500,
    markupPercent: 0,
    isActive: true,
  };

  // Below minAdvance gets clamped up to minAdvance (20,000)
  const atMin = calculateInstallment(100_000, 5_000, flexFixed, 20);
  assert.equal(atMin.advance, 20_000);
  assert.equal(atMin.kist, 7_500);
  assert.equal(atMin.totalPayable, 90_000);

  // Higher customer advance uses derived 12.5% markup on lower financed balance
  const atHigher = calculateInstallment(100_000, 40_000, flexFixed, 20);
  assert.equal(atHigher.advance, 40_000);
  assert.equal(atHigher.financed, 60_000);
  assert.equal(atHigher.markupPercent, 12.5);
  assert.equal(atHigher.markup, 7_500);
  assert.equal(atHigher.totalPayable, 67_500);
  assert.equal(atHigher.kist, 5_630);
  assert.equal(atHigher.lastKist, 5_570);
  assert.equal(atHigher.kist * 11 + atHigher.lastKist, 67_500);

  // Percent flexible advance respects fixed minAdvanceOverride
  const withOverride = calculateInstallment(100_000, 10_000, 6, 10, 20, {
    type: 'fixed',
    value: 30_000,
  });
  assert.equal(withOverride.advance, 30_000);
  assert.equal(withOverride.financed, 70_000);
  assert.equal(withOverride.markup, 7_000);
  assert.equal(withOverride.totalPayable, 77_000);
});

test('Kist schedule generation: initial statuses and month-end date stepping', () => {
  const terms = calculateInstallment(100_000, 20_000, 4, 10, 20);
  const midMonth = generateKistSchedule('acc-mid', terms, '2026-06-15T12:00:00.000Z');
  assert.equal(midMonth.length, 4);
  assert.equal(midMonth[0].status, 'Due');
  assert.equal(midMonth[1].status, 'Upcoming');
  assert.equal(midMonth[2].status, 'Upcoming');
  assert.equal(midMonth[3].status, 'Upcoming');
  assert.equal(midMonth[0].amount, terms.kist);
  assert.equal(midMonth[3].amount, terms.lastKist);

  // Month-end start date preserves exact Date#setMonth stepping from baseline implementation
  const firstIso = '2026-01-31T12:00:00.000Z';
  const monthEnd = generateKistSchedule('acc-eom', terms, firstIso);
  assert.equal(monthEnd.length, 4);
  for (let i = 0; i < 4; i++) {
    const expectedDate = new Date(firstIso);
    expectedDate.setMonth(expectedDate.getMonth() + i);
    assert.equal(monthEnd[i].number, i + 1);
    assert.equal(monthEnd[i].dueDate, expectedDate.toISOString());
    assert.equal(monthEnd[i].status, i === 0 ? 'Due' : 'Upcoming');
  }
});

test('allocatePaymentFIFO: partial, exact (with late fee), and excess payments', () => {
  const terms = calculateInstallment(100_000, 20_000, 3, 10, 20);
  // financed = 80,000, markup = 8,000, total = 88,000 -> kist 29,340 x2 + lastKist 29,320
  const baseKists = generateKistSchedule('acc-fifo', terms, '2026-05-01T00:00:00.000Z');
  const paidAt = '2026-05-10T10:00:00.000Z';

  // 1. Partial payment on kist #1
  const partial = allocatePaymentFIFO(baseKists, 10_000, paidAt);
  assert.equal(partial.remainingUnallocated, 0);
  assert.deepEqual(partial.allocations, [{ kistNumber: 1, amount: 10_000 }]);
  assert.equal(partial.updatedKists[0].status, 'Partially Paid');
  assert.equal(partial.updatedKists[0].paidAmount, 10_000);
  assert.equal(partial.updatedKists[1].status, 'Upcoming');

  // 2. Exact payoff of remainder of kist #1 + kist #2 with 500 late fee
  const withLateFee: InstallmentKist[] = partial.updatedKists.map((k) =>
    k.number === 2 ? { ...k, lateFee: 500, status: 'Overdue' } : k
  );
  const exactNeeded = (29_340 - 10_000) + (29_340 + 500); // 19,340 + 29,840 = 49,180
  const exact = allocatePaymentFIFO(withLateFee, exactNeeded, paidAt);
  assert.equal(exact.remainingUnallocated, 0);
  assert.deepEqual(exact.allocations, [
    { kistNumber: 1, amount: 19_340 },
    { kistNumber: 2, amount: 29_840 },
  ]);
  assert.equal(exact.updatedKists[0].status, 'Paid');
  assert.equal(exact.updatedKists[0].paidAt, paidAt);
  assert.equal(exact.updatedKists[1].status, 'Paid');
  assert.equal(exact.updatedKists[2].status, 'Upcoming');

  // 3. Excess payment clears remaining kist #3 (29,320) and returns unallocated surplus
  const excess = allocatePaymentFIFO(exact.updatedKists, 35_000, paidAt);
  assert.equal(excess.remainingUnallocated, 35_000 - 29_320);
  assert.deepEqual(excess.allocations, [{ kistNumber: 3, amount: 29_320 }]);
  assert.equal(excess.updatedKists[2].status, 'Paid');
});

test('Kist status transitions & days late calculations (upcoming, due, overdue)', () => {
  const dueDate = '2026-06-15T00:00:00.000Z';
  const graceDays = 3;

  // 10 days before due -> Upcoming (0 days late, outside 7-day Due window)
  const upcomingRef = new Date('2026-06-05T00:00:00.000Z');
  assert.equal(computeDaysLate(dueDate, upcomingRef), 0);
  assert.equal(new Date(dueDate).getTime() - upcomingRef.getTime() > 7 * 86400_000, true);

  // 5 days before due -> Due (within 7-day window, 0 days late)
  const dueWindowRef = new Date('2026-06-10T00:00:00.000Z');
  assert.equal(computeDaysLate(dueDate, dueWindowRef), 0);
  assert.equal(new Date(dueDate).getTime() - dueWindowRef.getTime() <= 7 * 86400_000, true);

  // 2 days past due -> still within 3-day grace window
  const graceRef = new Date('2026-06-17T00:00:00.000Z');
  assert.equal(computeDaysLate(dueDate, graceRef), 2);
  assert.equal(computeDaysLate(dueDate, graceRef) <= graceDays, true);

  // 4 days past due -> exceeds 3-day grace window -> Overdue
  const overdueRef = new Date('2026-06-19T00:00:00.000Z');
  assert.equal(computeDaysLate(dueDate, overdueRef), 4);
  assert.equal(computeDaysLate(dueDate, overdueRef) > graceDays, true);
});

test('Deterministic risk flags & late risk score', () => {
  const terms = calculateInstallment(100_000, 15_000, 12, 15, 10);
  const baseApp: InstallmentApplication = {
    id: 'app-new',
    applicationNo: 'ALK-0010',
    customerId: 'cust-1',
    productId: 'prod-1',
    productSlug: 'test-fridge',
    productName: 'Test Fridge',
    cashPrice: 100_000,
    terms,
    applicant: {
      fullName: 'Bilal Khan',
      fatherName: 'Tariq Khan',
      cnic: '17301-1234567-1',
      mobile: '0300-1112233',
      whatsapp: '0300-1112233',
      currentAddress: 'House 12, Warsak Road Peshawar',
      permanentAddress: 'House 12, Warsak Road Peshawar',
      city: 'Peshawar',
      occupation: 'Business',
      employerOrShop: 'Khan Traders',
      officePhone: '091-1234567',
      monthlyIncome: 10_000, // kist > 60% of income -> INCOME_RATIO_HIGH
      houseStatus: 'Rented',
      yearsAtAddress: 3,
    },
    guarantors: [
      {
        name: 'Self Ref',
        fatherName: 'Tariq Khan',
        relation: 'Brother',
        cnic: '17301-1234567-1', // matches applicant -> GUARANTOR_1_SELF
        mobile: '0301-9998877',
        address: 'Peshawar',
        occupation: 'Business',
      },
      {
        name: 'Second Ref',
        fatherName: 'Nadeem Khan',
        relation: 'Friend',
        cnic: '17301-9999999-9',
        mobile: '0302-5554433',
        address: 'Peshawar',
        occupation: 'Job',
      },
    ],
    documents: {
      cnicFront: { label: 'CNIC Front', fileName: 'front.jpg', url: 'https://example.com/f.jpg' },
      cnicBack: { label: 'CNIC Back', fileName: 'back.jpg', url: 'https://example.com/b.jpg' },
      photo: { label: 'Photo', fileName: 'photo.jpg', url: 'https://example.com/p.jpg' },
      bill: { label: 'Bill', fileName: 'bill.jpg', url: 'https://example.com/bill.jpg' },
    },
    riskFlags: [],
    status: 'Pending',
    createdAt: '2026-06-01T00:00:00.000Z',
  };

  const otherCustomerApp: InstallmentApplication = {
    ...baseApp,
    id: 'app-other',
    customerId: 'cust-2', // same CNIC on another customer -> CNIC_OTHER_CUSTOMER
  };

  const pastAccount: InstallmentAccount = {
    id: 'acc-prev',
    accountNo: 'ACC-1001',
    applicationId: 'app-prev',
    customerId: 'cust-1',
    customerName: 'Bilal Khan',
    customerPhone: '0300-1112233',
    productSlug: 'test-fridge',
    productName: 'Test Fridge',
    terms,
    deliveryDate: '2025-01-01T00:00:00.000Z',
    firstDueDate: '2025-02-01T00:00:00.000Z',
    totalPayable: terms.totalPayable,
    totalPaid: 0,
    balance: 50_000,
    status: 'Defaulted', // triggers PREVIOUS_DEFAULT
    kists: [
      {
        id: 'k1',
        accountId: 'acc-prev',
        number: 1,
        dueDate: new Date(Date.now() - 20 * 86400_000).toISOString(),
        amount: 8_000,
        lateFee: 0,
        paidAmount: 0,
        status: 'Overdue',
      },
    ],
  };

  const rejectedPayment: KistPayment = {
    id: 'pay-rej',
    accountId: 'acc-prev',
    accountNo: 'ACC-1001',
    customerId: 'cust-1',
    customerName: 'Bilal Khan',
    productName: 'Test Fridge',
    amount: 8_000,
    method: 'JazzCash',
    transactionId: 'TID-001',
    paidOn: '2026-05-01T00:00:00.000Z',
    senderInfo: '0300-1112233',
    allocations: [],
    source: 'online',
    createdAt: '2026-05-01T00:00:00.000Z',
    status: 'Rejected',
  };

  const flags = computeRiskFlags(baseApp, [otherCustomerApp], [pastAccount], [rejectedPayment]);
  const codes = new Set(flags.map((f) => f.code));
  assert.equal(codes.has('INCOME_RATIO_HIGH'), true);
  assert.equal(codes.has('LOW_ADVANCE'), true);
  assert.equal(codes.has('CNIC_OTHER_CUSTOMER'), true);
  assert.equal(codes.has('GUARANTOR_1_SELF'), true);
  assert.equal(codes.has('PREVIOUS_DEFAULT'), true);
  assert.equal(codes.has('RETURNING_LATE_HISTORY'), true);

  const riskScore = computeLateRiskScore(pastAccount, [rejectedPayment]);
  assert.equal(riskScore.label, 'Moderate'); // 10 + 18 + 28 + 8 = 64
  assert.equal(riskScore.score, 64);
});
