import Link from 'next/link';
import { AdminProductEditorClient } from '../../../../components/AdminProductEditorClient';
import { getCatalogueEditorContext } from '../../../../lib/adminCatalogueQueries';
import { requireOwnerPage } from '../../../../lib/auth';
import { DbUnavailableError, requireDb } from '../../../../lib/db';

export const dynamic = 'force-dynamic';

export default async function AdminProductsNewRoute() {
  await requireOwnerPage();
  try {
    const db = await requireDb();
    const ctx = await getCatalogueEditorContext(db);
    return (
      <AdminProductEditorClient
        mode="create"
        allProducts={ctx.products}
        categories={ctx.categories}
        settings={ctx.settings}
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
          <Link href="/admin/products" className="btn btn-outline btn-sm">
            Back to Products
          </Link>
        </div>
      );
    }
    throw err;
  }
}
