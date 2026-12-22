import Link from 'next/link';
import { notFound } from 'next/navigation';
import { AdminProductEditorClient } from '../../../../components/AdminProductEditorClient';
import { getProductDetailForOwner } from '../../../../lib/adminCatalogueQueries';
import { requireOwnerPage } from '../../../../lib/auth';
import { DbUnavailableError, requireDb } from '../../../../lib/db';

export const dynamic = 'force-dynamic';

export default async function AdminProductsEditRoute({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  await requireOwnerPage();
  const { id } = await params;

  try {
    const db = await requireDb();
    const detail = await getProductDetailForOwner(db, id);
    if (!detail) {
      notFound();
    }
    return (
      <AdminProductEditorClient
        mode="edit"
        initialProduct={detail.product}
        allProducts={detail.copyCandidates}
        categories={detail.categories}
        settings={detail.settings}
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
