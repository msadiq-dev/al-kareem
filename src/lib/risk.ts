import type {
  InstallmentAccount,
  InstallmentApplication,
  KistPayment,
  RiskFlag,
} from '../types/store';
import { computeDaysLate } from './installment';

/**
 * Pure deterministic risk engine (RPD Section 7.7 & 7.8).
 * Never uses AI and never considers religion, ethnicity, gender, or neighborhood.
 */
export function computeRiskFlags(
  application: InstallmentApplication,
  allApplications: InstallmentApplication[],
  allAccounts: InstallmentAccount[],
  allPayments: KistPayment[]
): RiskFlag[] {
  const flags: RiskFlag[] = [];
  const income = Math.max(0, application.applicant.monthlyIncome || 0);
  const kist = application.terms.kist || 0;

  if (income > 0) {
    const ratio = (kist / income) * 100;
    if (ratio > 60) {
      flags.push({
        code: 'INCOME_RATIO_HIGH',
        severity: 'high',
        message: `Kist is ${Math.round(ratio)}% of stated monthly income (above 60% threshold)`,
      });
    } else if (ratio > 40) {
      flags.push({
        code: 'INCOME_RATIO_WARNING',
        severity: 'warning',
        message: `Kist is ${Math.round(ratio)}% of stated monthly income (above 40% threshold)`,
      });
    }
  } else {
    flags.push({
      code: 'INCOME_MISSING',
      severity: 'warning',
      message: 'Monthly income is missing or zero',
    });
  }

  if (application.terms.advancePercent < 25) {
    flags.push({
      code: 'LOW_ADVANCE',
      severity: 'info',
      message: `Advance is ${application.terms.advancePercent}% (below 25% standard comfort level)`,
    });
  }

  const applicantCnic = application.applicant.cnic.replace(/\D/g, '');
  const applicantPhone = application.applicant.mobile.replace(/\D/g, '');
  const applicantAddr = application.applicant.currentAddress.trim().toLowerCase();

  // Check if CNIC already exists on another customer's application or active account
  const otherAppsSameCnic = allApplications.filter(
    (a) =>
      a.id !== application.id &&
      a.applicant.cnic.replace(/\D/g, '') === applicantCnic &&
      a.customerId !== application.customerId
  );
  if (otherAppsSameCnic.length > 0) {
    flags.push({
      code: 'CNIC_OTHER_CUSTOMER',
      severity: 'high',
      message: 'Applicant CNIC appears on a different customer profile',
    });
  }

  const activeCustomerAccounts = allAccounts.filter(
    (acc) => acc.customerId === application.customerId && acc.status === 'Active'
  );
  if (activeCustomerAccounts.length > 0) {
    flags.push({
      code: 'EXISTING_ACTIVE_ACCOUNTS',
      severity: 'info',
      message: `Returning customer with ${activeCustomerAccounts.length} active installment account(s)`,
    });
  }

  // Guarantor checks
  for (const [idx, g] of application.guarantors.entries()) {
    const gCnic = g.cnic.replace(/\D/g, '');
    const gPhone = g.mobile.replace(/\D/g, '');
    if ((gCnic && gCnic === applicantCnic) || (gPhone && gPhone === applicantPhone)) {
      flags.push({
        code: `GUARANTOR_${idx + 1}_SELF`,
        severity: 'high',
        message: `Guarantor ${idx + 1} shares CNIC or mobile number with the applicant`,
      });
    }

    if (gCnic) {
      const guarantorActiveAccounts = allApplications.filter(
        (otherApp) =>
          otherApp.id !== application.id &&
          otherApp.status === 'Delivered' &&
          allAccounts.some((acc) => acc.applicationId === otherApp.id && acc.status === 'Active') &&
          otherApp.guarantors.some((og) => og.cnic.replace(/\D/g, '') === gCnic)
      );
      if (guarantorActiveAccounts.length > 2) {
        flags.push({
          code: `GUARANTOR_${idx + 1}_OVERUSED`,
          severity: 'warning',
          message: `Guarantor ${idx + 1} is backing ${guarantorActiveAccounts.length} active accounts (> 2 limit)`,
        });
      }
    }
  }

  // Same phone or address used under different CNICs
  const diffCnicSamePhoneOrAddr = allApplications.filter(
    (a) =>
      a.id !== application.id &&
      a.applicant.cnic.replace(/\D/g, '') !== applicantCnic &&
      ((applicantPhone && a.applicant.mobile.replace(/\D/g, '') === applicantPhone) ||
        (applicantAddr.length > 8 && a.applicant.currentAddress.trim().toLowerCase() === applicantAddr))
  );
  if (diffCnicSamePhoneOrAddr.length > 0) {
    flags.push({
      code: 'SHARED_CONTACT_DIFF_CNIC',
      severity: 'warning',
      message: 'Same mobile number or address appears under a different CNIC',
    });
  }

  // Returning customer history
  const customerAccounts = allAccounts.filter((acc) => acc.customerId === application.customerId);
  const defaultedCount = customerAccounts.filter((acc) => acc.status === 'Defaulted').length;
  if (defaultedCount > 0) {
    flags.push({
      code: 'PREVIOUS_DEFAULT',
      severity: 'high',
      message: `Customer has ${defaultedCount} previous defaulted account(s)`,
    });
  }

  const overdueKists = customerAccounts.flatMap((acc) =>
    acc.kists.filter((k) => k.status === 'Overdue')
  );
  const rejectedPayments = allPayments.filter(
    (p) => p.customerId === application.customerId && p.status === 'Rejected'
  );
  if (overdueKists.length > 0 || rejectedPayments.length > 0) {
    const avgLate =
      overdueKists.length > 0
        ? Math.round(
            overdueKists.reduce((sum, k) => sum + computeDaysLate(k.dueDate), 0) /
              overdueKists.length
          )
        : 0;
    flags.push({
      code: 'RETURNING_LATE_HISTORY',
      severity: overdueKists.length > 1 ? 'warning' : 'info',
      message: `History: ${overdueKists.length} overdue kist(s) (avg ${avgLate} days late), ${rejectedPayments.length} rejected proof(s)`,
    });
  }

  return flags;
}

/**
 * Deterministic 0-100 Late-Risk Score (RPD Section 7.8)
 */
export function computeLateRiskScore(
  account: InstallmentAccount,
  payments: KistPayment[]
): { score: number; label: 'Low' | 'Moderate' | 'High'; reasonText: string } {
  let score = 10;
  const overdueKists = account.kists.filter((k) => k.status === 'Overdue');
  const maxDaysLate = overdueKists.reduce((max, k) => Math.max(max, computeDaysLate(k.dueDate)), 0);
  const rejectedCount = payments.filter(
    (p) => p.accountId === account.id && p.status === 'Rejected'
  ).length;
  const paidCount = account.kists.filter((k) => k.status === 'Paid').length;

  score += Math.min(40, overdueKists.length * 18);
  score += Math.min(35, Math.floor(maxDaysLate * 1.4));
  score += Math.min(15, rejectedCount * 8);
  score -= Math.min(15, paidCount * 3);

  const clamped = Math.max(0, Math.min(100, score));
  const label = clamped >= 65 ? 'High' : clamped >= 35 ? 'Moderate' : 'Low';
  const reasonText =
    overdueKists.length === 0
      ? `Good payment standing with ${paidCount} paid kist(s) and zero overdue.`
      : `${overdueKists.length} overdue kist(s), up to ${maxDaysLate} days past due${
          rejectedCount > 0 ? `, and ${rejectedCount} rejected proof(s)` : ''
        }.`;

  return { score: clamped, label, reasonText };
}
