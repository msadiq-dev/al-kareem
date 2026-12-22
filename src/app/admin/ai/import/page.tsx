import Link from 'next/link';
import { AdminAiImportClient } from '../../../../components/AdminAiImportClient';
import { getCatalogueEditorContext } from '../../../../lib/adminCatalogueQueries';
import { requireOwnerPage } from '../../../../lib/auth';
import { DbUnavailableError, requireDb } from '../../../../lib/db';

export const dynamic = 'force-dynamic';

export default async function AdminAiImportRoute() {
  await requireOwnerPage();
  try {
    const db = await requireDb();
    const ctx = await getCatalogueEditorContext(db);
    return (
      <AdminAiImportClient
        categories={ctx.categories}
        initialProducts={ctx.products}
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
          <Link href="/admin/ai" className="btn btn-outline btn-sm">
            Back to AI &amp; Diagnostics
          </Link>
        </div>
      );
    }
    throw err;
  }
}
