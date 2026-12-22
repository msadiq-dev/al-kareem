import Link from 'next/link';
import { AdminInboxClient } from '../../../components/AdminInboxClient';
import { parsePaginationParams } from '../../../lib/adminNav';
import { getInboxPage } from '../../../lib/adminOpsQueries';
import { requireOwnerPage } from '../../../lib/auth';
import { DbUnavailableError, requireDb } from '../../../lib/db';

export const dynamic = 'force-dynamic';

export default async function OrdersPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  await requireOwnerPage();
  const sp = await searchParams;
  const pagination = parsePaginationParams(
    typeof sp.limit === 'string' ? sp.limit : null,
    typeof sp.page === 'string' ? sp.page : null
  );

  try {
    const db = await requireDb();
    const initialData = await getInboxPage(
      db,
      {
        type: 'cash_order',
        filter: typeof sp.filter === 'string' ? sp.filter : 'all',
        q: typeof sp.q === 'string' ? sp.q : '',
      },
      pagination
    );
    return (
      <AdminInboxClient
        initialData={initialData}
        title="Cash Orders"
        subtitle="Cash purchase requests from the storefront. Phone numbers are masked in the list and shown in full inside the order detail modal."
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
          <Link href="/admin" className="btn btn-outline btn-sm">
            Back to Overview
          </Link>
        </div>
      );
    }
    throw err;
  }
}
