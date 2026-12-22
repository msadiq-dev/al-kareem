import Link from 'next/link';
import { notFound } from 'next/navigation';
import { AlertTriangle } from 'lucide-react';
import { AdminAccountDetailClient } from '../../../../components/AdminAccountDetailClient';
import { getAccountDetailForOwner } from '../../../../lib/adminWorkflowQueries';
import { requireOwnerPage } from '../../../../lib/auth';
import { DbUnavailableError, requireDb } from '../../../../lib/db';

export const dynamic = 'force-dynamic';

export default async function AdminAccountDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  await requireOwnerPage();
  const { id } = await params;

  let detail;
  try {
    const db = await requireDb();
    detail = await getAccountDetailForOwner(db, decodeURIComponent(id));
  } catch (err) {
    if (err instanceof DbUnavailableError) {
      return (
        <div className="card stack-sm" role="alert">
          <div className="row-wrap">
            <AlertTriangle size={20} className="text-danger" />
            <h1 className="page-title">Account Detail Unavailable</h1>
          </div>
          <p className="text-sm text-muted">
            Service is busy, please try again in a minute.
          </p>
          <div className="row-wrap">
            <Link href="/admin/accounts" className="btn btn-outline btn-sm">
              Back to Accounts
            </Link>
          </div>
        </div>
      );
    }
    throw err;
  }

  if (!detail) {
    notFound();
  }

  return <AdminAccountDetailClient initialData={detail} />;
}
