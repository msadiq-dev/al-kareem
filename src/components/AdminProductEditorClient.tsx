'use client';

import { useRouter } from 'next/navigation';
import React, { useState } from 'react';
import { AdminProductForm } from './AdminProductForm';
import type { Category, Product, ShopSettings } from '../types/store';

interface AdminProductEditorClientProps {
  mode: 'create' | 'edit';
  initialProduct?: Product;
  allProducts: Product[];
  categories: Category[];
  settings: ShopSettings;
}

export const AdminProductEditorClient: React.FC<AdminProductEditorClientProps> = ({
  mode,
  initialProduct,
  allProducts,
  categories,
  settings,
}) => {
  const router = useRouter();
  const [dupError, setDupError] = useState('');

  async function handleDuplicate(source: Product, includeImages: boolean) {
    setDupError('');
    try {
      const res = await fetch('/api/admin/products', {
        method: 'POST',
        credentials: 'same-origin',
        headers: {
          'Content-Type': 'application/json',
          'X-Requested-With': 'AL-Sadie-Web',
        },
        body: JSON.stringify({
          name: `${source.name} (Copy)`,
          brand: source.brand,
          categorySlug: source.categorySlug,
          cashPrice: source.cashPrice,
          oldPrice: source.oldPrice ?? null,
          minAdvance: source.minAdvance ?? null,
          customPlans: source.customPlans,
          stock: source.stock,
          warranty: source.warranty,
          shortDescription: source.shortDescription,
          description: source.description,
          descriptionUrdu: source.descriptionUrdu || '',
          seoTitle: `${source.name} (Copy) — Al-Sadie`,
          seoDescription: source.seoDescription || source.shortDescription,
          images: includeImages ? source.images || [] : [],
          imageAlt: source.imageAlt || source.name,
          installmentAvailable: source.installmentAvailable,
          isFeatured: false,
          isActive: false,
          specs: source.specs || [],
          tags: source.tags || [],
        }),
      });
      const json = await res.json().catch(() => null);
      if (!res.ok || !json?.success || !json.data?.id) {
        setDupError(json?.message || json?.error || 'Could not duplicate product.');
        return;
      }
      router.push(`/admin/products/${encodeURIComponent(json.data.id)}`);
    } catch {
      setDupError('Network error duplicating product.');
    }
  }

  return (
    <div className="stack-sm">
      {dupError && <div className="alert alert-danger">{dupError}</div>}
      <AdminProductForm
        mode={mode}
        initialProduct={initialProduct}
        allProducts={allProducts}
        categories={categories}
        settings={settings}
        authToken={null}
        onBack={() => router.push('/admin/products')}
        onSaved={async (saved, stayOnEdit) => {
          if (mode === 'create' && stayOnEdit) {
            router.push(`/admin/products/${encodeURIComponent(saved.id)}`);
            return;
          }
          router.refresh();
        }}
        onCategoryPlansApplied={async () => {
          router.refresh();
        }}
        onDuplicate={mode === 'edit' ? (src, keepImgs) => void handleDuplicate(src, keepImgs) : undefined}
      />
    </div>
  );
};
