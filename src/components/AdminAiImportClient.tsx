'use client';

import Link from 'next/link';
import React, { useState } from 'react';
import { ArrowLeft, FolderKanban, ShieldCheck } from 'lucide-react';
import { PlanExtractModal } from './PlanExtractModal';
import type { Category, Product } from '../types/store';

interface AdminAiImportClientProps {
  categories: Category[];
  initialProducts: Product[];
}

export const AdminAiImportClient: React.FC<AdminAiImportClientProps> = ({
  categories,
  initialProducts,
}) => {
  const [products, setProducts] = useState<Product[]>(initialProducts);

  async function handleRefreshProducts() {
    try {
      const res = await fetch('/api/admin/products?limit=100', {
        credentials: 'same-origin',
      });
      const json = await res.json().catch(() => null);
      if (res.ok && json?.success && Array.isArray(json.data?.items)) {
        setProducts(
          json.data.items.map((item: Product) => ({
            ...item,
          }))
        );
      }
    } catch {
      // Non-fatal refresh error
    }
  }

  return (
    <div className="stack-md">
      <div className="row-between">
        <div>
          <h1 className="page-title">Price List &amp; AI Product Import</h1>
          <p className="text-sm text-muted">
            Upload supplier rate-list photos/PDFs, paste WhatsApp text, or import CSV offline. Every new product is saved as an inactive draft only when you click Apply.
          </p>
        </div>
        <div className="row-wrap">
          <Link href="/admin/categories" className="btn btn-outline btn-sm">
            <FolderKanban size={15} />
            <span>Categories</span>
          </Link>
          <Link href="/admin/products" className="btn btn-outline btn-sm">
            <ArrowLeft size={15} />
            <span>Back to Products</span>
          </Link>
        </div>
      </div>

      <div className="surface-soft-primary phase-e-policy-strip">
        <ShieldCheck size={18} className="icon-primary" aria-hidden="true" />
        <p className="text-xs">
          <strong>Safety rules active:</strong> Files upload directly from your browser to Cloudinary (API receives <code>publicId</code> only, never raw base64). Temporary uploads are deleted after extraction unless you choose to keep them. Unreadable numbers stay empty. New imported products are always created <strong>INACTIVE</strong> until you review and publish them.
        </p>
      </div>

      <PlanExtractModal
        mode="bulk"
        inline
        authToken={null}
        categories={categories}
        products={products}
        onBulkApplied={handleRefreshProducts}
      />
    </div>
  );
};
