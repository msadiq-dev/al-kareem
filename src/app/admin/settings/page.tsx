import Link from 'next/link';
import { AdminSettingsClient } from '../../../components/AdminSettingsClient';
import { getAdminSettingsPageData } from '../../../lib/adminOpsQueries';
import { requireOwnerPage } from '../../../lib/auth';
import { DbUnavailableError, requireDb } from '../../../lib/db';

export const dynamic = 'force-dynamic';

export default async function SettingsPage() {
  await requireOwnerPage();

  try {
    const db = await requireDb();
    const data = await getAdminSettingsPageData(db);
    return (
      <AdminSettingsClient
        initialSettings={data.settings}
        cloudinaryConfigured={data.cloudinaryConfigured}
      />
    );
  } catch (err) {
    if (err instanceof DbUnavailableError) {
      return (
        <div className="card error-page stack-md">
          <h1 className="page-title">Service Temporarily Busy</h1>
          <p className="text-sm text-muted">
            Service is busy, please try again in a minute.
          </p>
          <div className="row-wrap">
            <Link href="/admin/settings" className="btn btn-primary btn-sm">
              Retry
            </Link>
            <Link href="/admin" className="btn btn-outline btn-sm">
              Back to Overview
            </Link>
          </div>
        </div>
      );
    }
    throw err;
  }
}
