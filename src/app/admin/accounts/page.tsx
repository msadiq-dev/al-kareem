import Link from 'next/link';
import { AlertTriangle } from 'lucide-react';
import { AdminAccountsClient } from '../../../components/AdminAccountsClient';
import { getAccountsPage } from '../../../lib/adminWorkflowQueries';
import { requireOwnerPage } from '../../../lib/auth';
import { DbUnavailableError, requireDb } from '../../../lib/db';

export const dynamic = 'force-dynamic';

export default async function AdminAccountsPage() {
  await requireOwnerPage();

  let data;
  try {
    const db = await requireDb();
    data = await getAccountsPage(db, {}, { limit: 20, page: 1, skip: 0 });
  } catch (err) {
    if (err instanceof DbUnavailableError) {
      return (
        <div className="card stack-sm" role="alert">
          <div className="row-wrap">
            <AlertTriangle size={20} className="text-danger" />
            <h1 className="page-title">Accounts Unavailable</h1>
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

  return <AdminAccountsClient initialData={data} />;
}
