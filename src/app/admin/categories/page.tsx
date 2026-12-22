import Link from 'next/link';
import { AdminCategoriesClient } from '../../../components/AdminCategoriesClient';
import { getCategoriesPage } from '../../../lib/adminCatalogueQueries';
import { parsePaginationParams } from '../../../lib/adminNav';
import { requireOwnerPage } from '../../../lib/auth';
import { DbUnavailableError, requireDb } from '../../../lib/db';

export const dynamic = 'force-dynamic';

export default async function CategoriesPage({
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
    const initialData = await getCategoriesPage(
      db,
      {
        q: typeof sp.q === 'string' ? sp.q : '',
        active: typeof sp.active === 'string' ? sp.active : 'all',
      },
      pagination
    );
    return <AdminCategoriesClient initialData={initialData} />;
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
