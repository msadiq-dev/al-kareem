import Link from 'next/link';
import { notFound } from 'next/navigation';
import { AlertTriangle } from 'lucide-react';
import { AdminApplicationDetailClient } from '../../../../components/AdminApplicationDetailClient';
import { getApplicationDetailForOwner } from '../../../../lib/adminWorkflowQueries';
import { requireOwnerPage } from '../../../../lib/auth';
import { DbUnavailableError, requireDb } from '../../../../lib/db';

export const dynamic = 'force-dynamic';

export default async function AdminApplicationDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  await requireOwnerPage();
  const { id } = await params;

  let detail;
  try {
    const db = await requireDb();
    detail = await getApplicationDetailForOwner(db, decodeURIComponent(id));
  } catch (err) {
    if (err instanceof DbUnavailableError) {
      return (
        <div className="card stack-sm" role="alert">
          <div className="row-wrap">
            <AlertTriangle size={20} className="text-danger" />
            <h1 className="page-title">Application Detail Unavailable</h1>
          </div>
          <p className="text-sm text-muted">
            Service is busy, please try again in a minute.
          </p>
          <div className="row-wrap">
            <Link href="/admin/applications" className="btn btn-outline btn-sm">
              Back to Applications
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

  return <AdminApplicationDetailClient initialData={detail} />;
}
