import Link from 'next/link';
import { redirect } from 'next/navigation';
import { AlertTriangle } from 'lucide-react';
import { AdminDashboardView } from '../../components/AdminDashboardView';
import { resolveLegacyAdminRedirect } from '../../lib/adminNav';
import { getAdminDashboardViewData } from '../../lib/adminReports';
import { requireOwnerPage } from '../../lib/auth';
import { DbUnavailableError, requireDb } from '../../lib/db';

export const dynamic = 'force-dynamic';

export default async function AdminOverviewPage({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string; product?: string }>;
}) {
  await requireOwnerPage();
  const resolvedParams = await searchParams;

  const legacyTarget = resolveLegacyAdminRedirect(resolvedParams.tab, resolvedParams.product);
  if (legacyTarget) {
    redirect(legacyTarget);
  }

  let data;
  try {
    const db = await requireDb();
    data = await getAdminDashboardViewData(db);
  } catch (err) {
    if (err instanceof DbUnavailableError) {
      return (
        <div className="card stack-sm" role="alert">
          <div className="row-wrap">
            <AlertTriangle size={20} className="text-danger" />
            <h1 className="page-title">Admin Dashboard Unavailable</h1>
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

  return <AdminDashboardView initialData={data} />;
}
