import { buildUtf8Csv } from './csv';
import { maskPhone } from './masking';
import type {
  ApplicationStatus,
  AuditLogEntry,
  DailyBriefInsight,
  InstallmentAccount,
  InstallmentApplication,
  KistPayment,
} from '../types/store';

export interface DateRangeFilter {
  from?: string; // YYYY-MM-DD
  to?: string; // YYYY-MM-DD
  fromIso?: string;
  toIso?: string;
}

export interface DashboardKpis {
  totalCustomers: number;
  pendingApplications: number;
  pendingProofs: number;
  activeAccounts: number;
  collectedThisMonth: number;
  dueThisWeekCount: number;
  dueThisWeekAmount: number;
  overdueCount: number;
  overdueAmount: number;
  totalOutstanding: number;
  urgentComplaints: number;
}

export interface LatestApplicationRow {
  id: string;
  applicationNo: string;
  customerName: string;
  maskedPhone: string;
  productName: string;
  status: ApplicationStatus;
  createdAt: string;
}

export interface LatestPendingProofRow {
  id: string;
  accountId: string;
  accountNo: string;
  customerName: string;
  maskedPhone: string;
  amount: number;
  method: string;
  createdAt: string;
}

export interface TopOverdueAccountRow {
  accountId: string;
  accountNo: string;
  customerName: string;
  maskedPhone: string;
  productName: string;
  overdueKistsCount: number;
  overdueAmount: number;
  maxDaysLate: number;
}

export interface AdminDashboardViewData {
  kpis: DashboardKpis;
  latestApplications: LatestApplicationRow[];
  latestPendingProofs: LatestPendingProofRow[];
  topOverdueAccounts: TopOverdueAccountRow[];
  dailyBrief: DailyBriefInsight | null;
  aiEnabled: boolean;
  aiEnvEnabled: boolean;
  generatedAt: string;
}

export interface MonthlyCollectionRow {
  month: string; // YYYY-MM
  count: number;
  totalAmount: number;
  cashAmount: number;
  onlineAmount: number;
}

export interface ProductSalesReportRow {
  productName: string;
  accountsCount: number;
  financedVolume: number;
  collectedVolume: number;
  balanceVolume: number;
}

export interface CustomerOutstandingRow {
  customerId: string;
  customerName: string;
  maskedPhone: string;
  accountsCount: number;
  totalPayable: number;
  totalPaid: number;
  balance: number;
}

export interface ApplicationStatsRow {
  status: string;
  count: number;
  totalFinanced: number;
}

export interface ApplicationStatsSummary {
  total: number;
  byStatus: ApplicationStatsRow[];
}

export interface PaginatedResult<T> {
  items: T[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
}

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export function parseDateRange(rawFrom?: string | null, rawTo?: string | null): DateRangeFilter {
  const from = typeof rawFrom === 'string' && ISO_DATE_RE.test(rawFrom.trim()) ? rawFrom.trim() : undefined;
  const to = typeof rawTo === 'string' && ISO_DATE_RE.test(rawTo.trim()) ? rawTo.trim() : undefined;

  return {
    from,
    to,
    fromIso: from ? `${from}T00:00:00.000Z` : undefined,
    toIso: to ? `${to}T23:59:59.999Z` : undefined,
  };
}

function inDateRange(isoDate: string | undefined, range: DateRangeFilter): boolean {
  if (!range.fromIso && !range.toIso) return true;
  if (!isoDate) return false;
  const t = new Date(isoDate).getTime();
  if (Number.isNaN(t)) return false;
  if (range.fromIso && t < new Date(range.fromIso).getTime()) return false;
  if (range.toIso && t > new Date(range.toIso).getTime()) return false;
  return true;
}

/**
 * Strongly redacts CNICs, Pakistani mobile numbers (with or without dashes/spaces),
 * URLs, secrets, and transaction IDs/TIDs before displaying or storing audit log text.
 */
export function redactAuditText(raw: string | null | undefined): string {
  if (!raw) return '';
  return String(raw)
    // CNIC dashed or bare 13 digits
    .replace(/\b\d{5}-\d{7}-\d\b/g, '[CNIC-REDACTED]')
    .replace(/\b\d{13}\b/g, '[CNIC-REDACTED]')
    // Pakistani phone numbers: +92 300 1234567, 923001234567, 0300-123-4567, 03001234567
    .replace(/(?:\+?92|0)[-\s]?3\d{2}[-\s]?\d{3}[-\s]?\d{4}\b/g, '[PHONE-REDACTED]')
    .replace(/\b(?:\+?92|0)3\d{2}[-\s]?\d{7}\b/g, '[PHONE-REDACTED]')
    // Explicit transaction ID / TID / reference labels
    .replace(/\b(tid|txid|trx|transaction[\s_-]?id|ref(?:erence)?)[\s:=#]+([A-Za-z0-9_-]{4,})/gi, '$1: [TID-REDACTED]')
    // Common wallet transaction prefixes (EP-, JC-, etc. with >= 6 digits)
    .replace(/\b(?:EP|JC|TXN|TID)[-_]?\d{6,}\b/gi, '[TID-REDACTED]')
    // Any standalone 10-20 digit number (possible TID / bank account / IBAN suffix)
    .replace(/\b\d{10,20}\b/g, '[ID-REDACTED]')
    // IBAN pattern
    .replace(/\bPK\d{2}[A-Z0-9]{10,24}\b/gi, '[IBAN-REDACTED]')
    // URLs
    .replace(/https?:\/\/[^\s]+/gi, '[URL-REDACTED]')
    .slice(0, 300);
}

export function redactAuditEntry(entry: AuditLogEntry): AuditLogEntry {
  return {
    id: String(entry.id),
    actorName: redactAuditText(entry.actorName) || 'Owner',
    action: String(entry.action || ''),
    entity: String(entry.entity || ''),
    entityId: redactAuditText(entry.entityId),
    detail: redactAuditText(entry.detail),
    createdAt: String(entry.createdAt || ''),
  };
}

/**
 * Pure reference aggregation functions (used by unit tests on fixed sample data
 * to cross-verify MongoDB aggregation pipeline outputs).
 */
export function computeMonthlyCollections(
  payments: Pick<KistPayment, 'status' | 'amount' | 'source' | 'verifiedAt' | 'paidOn' | 'createdAt'>[],
  range: DateRangeFilter = {}
): MonthlyCollectionRow[] {
  const map = new Map<string, MonthlyCollectionRow>();
  for (const p of payments) {
    if (p.status !== 'Verified') continue;
    const dateStr = p.verifiedAt || p.paidOn || p.createdAt;
    if (!inDateRange(dateStr, range)) continue;
    const month = dateStr.slice(0, 7);
    const cur = map.get(month) || {
      month,
      count: 0,
      totalAmount: 0,
      cashAmount: 0,
      onlineAmount: 0,
    };
    cur.count += 1;
    cur.totalAmount += Number(p.amount || 0);
    if (p.source === 'cash') cur.cashAmount += Number(p.amount || 0);
    else cur.onlineAmount += Number(p.amount || 0);
    map.set(month, cur);
  }
  return Array.from(map.values()).sort((a, b) => b.month.localeCompare(a.month));
}

export function computeProductWiseSales(
  accounts: Pick<InstallmentAccount, 'productName' | 'totalPayable' | 'totalPaid' | 'balance' | 'deliveryDate'>[],
  range: DateRangeFilter = {}
): ProductSalesReportRow[] {
  const map = new Map<string, ProductSalesReportRow>();
  for (const acc of accounts) {
    if (!inDateRange(acc.deliveryDate, range)) continue;
    const cur = map.get(acc.productName) || {
      productName: acc.productName,
      accountsCount: 0,
      financedVolume: 0,
      collectedVolume: 0,
      balanceVolume: 0,
    };
    cur.accountsCount += 1;
    cur.financedVolume += Number(acc.totalPayable || 0);
    cur.collectedVolume += Number(acc.totalPaid || 0);
    cur.balanceVolume += Number(acc.balance || 0);
    map.set(acc.productName, cur);
  }
  return Array.from(map.values()).sort((a, b) => b.accountsCount - a.accountsCount);
}

export function computeOutstandingByCustomer(
  accounts: Pick<
    InstallmentAccount,
    'customerId' | 'customerName' | 'customerPhone' | 'totalPayable' | 'totalPaid' | 'balance' | 'status' | 'deliveryDate'
  >[],
  range: DateRangeFilter = {}
): CustomerOutstandingRow[] {
  const map = new Map<string, CustomerOutstandingRow>();
  for (const acc of accounts) {
    if (acc.status !== 'Active') continue;
    if (!inDateRange(acc.deliveryDate, range)) continue;
    const cur = map.get(acc.customerId) || {
      customerId: acc.customerId,
      customerName: acc.customerName,
      maskedPhone: maskPhone(acc.customerPhone),
      accountsCount: 0,
      totalPayable: 0,
      totalPaid: 0,
      balance: 0,
    };
    cur.accountsCount += 1;
    cur.totalPayable += Number(acc.totalPayable || 0);
    cur.totalPaid += Number(acc.totalPaid || 0);
    cur.balance += Number(acc.balance || 0);
    map.set(acc.customerId, cur);
  }
  return Array.from(map.values()).sort((a, b) => b.balance - a.balance);
}

const KNOWN_APP_STATUSES: ApplicationStatus[] = [
  'Pending',
  'Under Review',
  'Approved',
  'Rejected',
  'Delivered',
  'Cancelled',
];

export function computeApplicationStats(
  applications: Pick<InstallmentApplication, 'status' | 'createdAt' | 'terms'>[],
  range: DateRangeFilter = {}
): ApplicationStatsSummary {
  const map = new Map<string, ApplicationStatsRow>();
  for (const st of KNOWN_APP_STATUSES) {
    map.set(st, { status: st, count: 0, totalFinanced: 0 });
  }
  let total = 0;
  for (const app of applications) {
    if (!inDateRange(app.createdAt, range)) continue;
    total += 1;
    const cur = map.get(app.status) || { status: app.status, count: 0, totalFinanced: 0 };
    cur.count += 1;
    cur.totalFinanced += Number(app.terms?.totalPayable || 0);
    map.set(app.status, cur);
  }
  return {
    total,
    byStatus: Array.from(map.values()),
  };
}

export function computeDashboardKpisReference(input: {
  totalCustomers: number;
  applications: Pick<InstallmentApplication, 'status'>[];
  payments: Pick<KistPayment, 'status' | 'amount' | 'verifiedAt' | 'createdAt'>[];
  accounts: Pick<InstallmentAccount, 'status' | 'balance' | 'kists'>[];
  urgentComplaints: number;
  now?: Date;
}): DashboardKpis {
  const now = input.now || new Date();
  const monthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
  const todayStartIso = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate())).toISOString();
  const weekEnd = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 7, 23, 59, 59, 999));
  const weekEndIso = weekEnd.toISOString();

  const pendingApplications = input.applications.filter(
    (a) => a.status === 'Pending' || a.status === 'Under Review'
  ).length;
  const pendingProofs = input.payments.filter((p) => p.status === 'Pending Verification').length;

  const collectedThisMonth = input.payments
    .filter((p) => p.status === 'Verified' && new Date(p.verifiedAt || p.createdAt) >= monthStart)
    .reduce((sum, p) => sum + Number(p.amount || 0), 0);

  const activeAccountsList = input.accounts.filter((a) => a.status === 'Active');
  const totalOutstanding = activeAccountsList.reduce((sum, a) => sum + Number(a.balance || 0), 0);

  let dueThisWeekCount = 0;
  let dueThisWeekAmount = 0;
  let overdueCount = 0;
  let overdueAmount = 0;

  for (const acc of activeAccountsList) {
    for (const k of acc.kists) {
      const owed = Math.max(0, Number(k.amount || 0) + Number(k.lateFee || 0) - Number(k.paidAmount || 0));
      if (k.status === 'Overdue') {
        overdueCount += 1;
        overdueAmount += owed;
      } else if (
        (k.status === 'Upcoming' || k.status === 'Due' || k.status === 'Partially Paid') &&
        k.dueDate >= todayStartIso.slice(0, 10) &&
        k.dueDate <= weekEndIso
      ) {
        dueThisWeekCount += 1;
        dueThisWeekAmount += owed;
      }
    }
  }

  return {
    totalCustomers: input.totalCustomers,
    pendingApplications,
    pendingProofs,
    activeAccounts: activeAccountsList.length,
    collectedThisMonth,
    dueThisWeekCount,
    dueThisWeekAmount,
    overdueCount,
    overdueAmount,
    totalOutstanding,
    urgentComplaints: input.urgentComplaints,
  };
}

export function buildMonthlyCollectionsCsv(rows: MonthlyCollectionRow[]): string {
  return buildUtf8Csv(
    ['Month', 'Verified Payments Count', 'Online Amount (Rs)', 'Cash Amount (Rs)', 'Total Amount (Rs)'],
    rows.map((r) => [r.month, r.count, r.onlineAmount, r.cashAmount, r.totalAmount])
  );
}

export function buildProductSalesCsv(rows: ProductSalesReportRow[]): string {
  return buildUtf8Csv(
    ['Product', 'Accounts Count', 'Financed Volume (Rs)', 'Collected (Rs)', 'Remaining Balance (Rs)'],
    rows.map((r) => [r.productName, r.accountsCount, r.financedVolume, r.collectedVolume, r.balanceVolume])
  );
}

export function buildCustomerOutstandingCsv(rows: CustomerOutstandingRow[]): string {
  return buildUtf8Csv(
    ['Customer Name', 'Phone (Masked)', 'Active Accounts', 'Total Payable (Rs)', 'Total Paid (Rs)', 'Outstanding Balance (Rs)'],
    rows.map((r) => [r.customerName, r.maskedPhone, r.accountsCount, r.totalPayable, r.totalPaid, r.balance])
  );
}

export function buildApplicationStatsCsv(summary: ApplicationStatsSummary): string {
  return buildUtf8Csv(
    ['Application Status', 'Count', 'Total Financed Volume (Rs)'],
    summary.byStatus.map((r) => [r.status, r.count, r.totalFinanced])
  );
}
