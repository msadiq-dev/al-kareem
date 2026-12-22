import Link from 'next/link';
import { AdminCustomersClient } from '../../../components/AdminCustomersClient';
import { parsePaginationParams } from '../../../lib/adminNav';
import { getCustomersPage } from '../../../lib/adminOpsQueries';
import { requireOwnerPage } from '../../../lib/auth';
import { DbUnavailableError, requireDb } from '../../../lib/db';

export const dynamic = 'force-dynamic';

export default async function CustomersPage({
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
    const initialData = await getCustomersPage(
      db,
      {
        q: typeof sp.q === 'string' ? sp.q : '',
        status: typeof sp.status === 'string' ? sp.status : 'all',
      },
      pagination
    );
    return <AdminCustomersClient initialData={initialData} />;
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
