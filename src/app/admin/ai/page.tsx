import Link from 'next/link';
import { AdminAiClient } from '../../../components/AdminAiClient';
import { parsePaginationParams } from '../../../lib/adminNav';
import { getAdminAiPageData } from '../../../lib/adminOpsQueries';
import { requireOwnerPage } from '../../../lib/auth';
import { DbUnavailableError, requireDb } from '../../../lib/db';

export const dynamic = 'force-dynamic';

export default async function AiManagementPage({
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
    const initialData = await getAdminAiPageData(db, pagination);
    return <AdminAiClient initialData={initialData} />;
  } catch (err) {
    if (err instanceof DbUnavailableError) {
      return (
        <div className="card error-page stack-md">
          <h1 className="page-title">Database Diagnostics</h1>
          <p className="text-sm text-muted">
            MongoDB is currently unreachable. Check <code>/api/health</code> and confirm <code>MONGODB_URI</code>, database credentials, and Atlas Network Access (<code>0.0.0.0/0</code>).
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
