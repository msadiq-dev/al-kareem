import Link from 'next/link';
import { AlertTriangle } from 'lucide-react';
import { AdminPaymentsClient } from '../../../components/AdminPaymentsClient';
import { getPaymentsPage } from '../../../lib/adminPaymentsQueries';
import { requireOwnerPage } from '../../../lib/auth';
import { getShopSettingsForServer } from '../../../lib/customerStore';
import { DbUnavailableError, requireDb } from '../../../lib/db';

export const dynamic = 'force-dynamic';

export default async function AdminPaymentsPage() {
  await requireOwnerPage();

  let data;
  let shopHeader;
  try {
    const db = await requireDb();
    const [pageData, settings] = await Promise.all([
      getPaymentsPage(db, { status: 'Pending Verification' }, { limit: 20, page: 1, skip: 0 }),
      getShopSettingsForServer(db),
    ]);
    data = pageData;
    shopHeader = {
      shopName: settings.shopName,
      tagline: settings.tagline,
      address: settings.address,
      city: settings.city,
      phones: settings.phones,
    };
  } catch (err) {
    if (err instanceof DbUnavailableError) {
      return (
        <div className="card stack-sm" role="alert">
          <div className="row-wrap">
            <AlertTriangle size={20} className="text-danger" />
            <h1 className="page-title">Payments Queue Unavailable</h1>
          </div>
          <p className="text-sm text-muted">
            Service is busy, please try again in a minute.
          </p>
          <div className="row-wrap">
            <Link href="/admin" className="btn btn-outline btn-sm">
              Back to Overview
            </Link>
          </div>
        </div>
      );
    }
    throw err;
  }

  return <AdminPaymentsClient initialData={data} shopHeader={shopHeader} />;
}
