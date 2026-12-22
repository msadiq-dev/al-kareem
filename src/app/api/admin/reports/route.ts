import { NextResponse } from 'next/server';
import { parsePaginationParams } from '../../../../lib/adminNav';
import {
  getAllOutstandingByCustomerForCsv,
  getApplicationStatsReport,
  getMonthlyCollectionReport,
  getOutstandingByCustomerReport,
  getProductSalesReport,
} from '../../../../lib/adminReports';
import {
  buildApplicationStatsCsv,
  buildCustomerOutstandingCsv,
  buildMonthlyCollectionsCsv,
  buildProductSalesCsv,
  parseDateRange,
} from '../../../../lib/adminReportsPure';
import { apiError, apiOk, handleRouteError } from '../../../../lib/apiResponse';
import { requireAdmin } from '../../../../lib/auth';
import { requireDb } from '../../../../lib/db';

export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  try {
    const auth = await requireAdmin(req);
    if (!auth.ok) return auth.response;

    const url = new URL(req.url);
    const reportType = (url.searchParams.get('type') || 'summary').trim().toLowerCase();
    const format = (url.searchParams.get('format') || 'json').trim().toLowerCase();
    const range = parseDateRange(url.searchParams.get('from'), url.searchParams.get('to'));
    const pagination = parsePaginationParams(
      url.searchParams.get('limit'),
      url.searchParams.get('page')
    );

    const db = await requireDb();

    if (format === 'csv') {
      let csv = '';
      let filename = 'alsadie-report.csv';

      if (reportType === 'monthly') {
        const rows = await getMonthlyCollectionReport(db, range);
        csv = buildMonthlyCollectionsCsv(rows);
        filename = 'alsadie-monthly-collections.csv';
      } else if (reportType === 'products') {
        const rows = await getProductSalesReport(db, range);
        csv = buildProductSalesCsv(rows);
        filename = 'alsadie-product-sales.csv';
      } else if (reportType === 'outstanding') {
        const rows = await getAllOutstandingByCustomerForCsv(db, range);
        csv = buildCustomerOutstandingCsv(rows);
        filename = 'alsadie-customer-outstanding.csv';
      } else if (reportType === 'applications') {
        const summary = await getApplicationStatsReport(db, range);
        csv = buildApplicationStatsCsv(summary);
        filename = 'alsadie-application-stats.csv';
      } else {
        return apiError('Invalid CSV report type. Use monthly, products, outstanding, or applications.', 400);
      }

      return new NextResponse(csv, {
        status: 200,
        headers: {
          'Content-Type': 'text/csv; charset=utf-8',
          'Content-Disposition': `attachment; filename="${filename}"`,
          'Cache-Control': 'no-store',
        },
      });
    }

    if (reportType === 'outstanding') {
      const data = await getOutstandingByCustomerReport(db, range, pagination);
      return apiOk(data);
    }

    const [monthlyCollections, productSales, customerOutstanding, applicationStats] =
      await Promise.all([
        getMonthlyCollectionReport(db, range),
        getProductSalesReport(db, range),
        getOutstandingByCustomerReport(db, range, pagination),
        getApplicationStatsReport(db, range),
      ]);

    return apiOk({
      range: { from: range.from || null, to: range.to || null },
      monthlyCollections,
      productSales,
      customerOutstanding,
      applicationStats,
    });
  } catch (err) {
    return handleRouteError(err);
  }
}
