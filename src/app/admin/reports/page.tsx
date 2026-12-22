import Link from 'next/link';
import { AlertTriangle } from 'lucide-react';
import { AdminReportsClient } from '../../../components/AdminReportsClient';
import { parsePaginationParams } from '../../../lib/adminNav';
import {
  getApplicationStatsReport,
  getAuditLogsPage,
  getMonthlyCollectionReport,
  getOutstandingByCustomerReport,
  getProductSalesReport,
} from '../../../lib/adminReports';
import { parseDateRange } from '../../../lib/adminReportsPure';
import { requireOwnerPage } from '../../../lib/auth';
import { DbUnavailableError, requireDb } from '../../../lib/db';

export const dynamic = 'force-dynamic';

export default async function ReportsPage({
  searchParams,
}: {
  searchParams: Promise<{ from?: string; to?: string; page?: string }>;
}) {
  await requireOwnerPage();
  const sp = await searchParams;
  const range = parseDateRange(sp.from, sp.to);
  const pagination = parsePaginationParams(20, sp.page);

  let monthlyCollections;
  let productSales;
  let customerOutstanding;
  let applicationStats;
  let audit;

  try {
    const db = await requireDb();
    [monthlyCollections, productSales, customerOutstanding, applicationStats, audit] =
      await Promise.all([
        getMonthlyCollectionReport(db, range),
        getProductSalesReport(db, range),
        getOutstandingByCustomerReport(db, range, pagination),
        getApplicationStatsReport(db, range),
        getAuditLogsPage(db, { range }, { limit: 20, page: 1, skip: 0 }),
      ]);
  } catch (err) {
    if (err instanceof DbUnavailableError) {
      return (
        <div className="card stack-sm" role="alert">
          <div className="row-wrap">
            <AlertTriangle size={20} className="text-danger" />
            <h1 className="page-title">Reports Unavailable</h1>
          </div>
          <p className="text-sm text-muted">
            Service is busy, please try again in a minute.
          </p>
          <div className="row-wrap">
            <Link href="/" className="btn btn-outline btn-sm">
              Back to Storefront
            </Link>
          </div>
        </div>
      );
    }
    throw err;
  }

  return (
    <AdminReportsClient
      initialFrom={range.from || ''}
      initialTo={range.to || ''}
      initialMonthly={monthlyCollections}
      initialProducts={productSales}
      initialOutstanding={customerOutstanding}
      initialApplicationStats={applicationStats}
      initialAudit={audit}
    />
  );
}
