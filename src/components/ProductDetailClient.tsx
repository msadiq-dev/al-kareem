'use client';

import React, { useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useLang } from './AppProviders';
import { CashOrderModal } from './CashOrderModal';
import { InstallmentCalculator } from './InstallmentCalculator';
import { ProductVisual } from './ProductVisual';
import { PublicShell } from './PublicShell';
import { COPY } from '../lib/i18n';
import {
  formatRs,
  getLowestMonthlyPlan,
  getProductImages,
  optimizeImageUrl,
} from '../lib/installment';
import type {
  CalculatedTerms,
  Category,
  Product,
  ShopSettings,
  UserRole,
} from '../types/store';

interface ProductDetailClientProps {
  initialProduct: Product | null;
  allProducts: Product[];
  categories: Category[];
  settings: ShopSettings;
  activeRoute: 'calculator' | 'shop';
  userRole?: UserRole | null;
}

export function ProductDetailClient({
  initialProduct,
  allProducts,
  categories,
  settings,
  activeRoute,
  userRole,
}: ProductDetailClientProps) {
  const router = useRouter();
  const { lang } = useLang();
  const t = COPY[lang];

  const [selectedProduct, setSelectedProduct] = useState<Product | null>(
    initialProduct || allProducts[0] || null
  );
  const [activeThumbIdx, setActiveThumbIdx] = useState(0);
  const [cashOrderProduct, setCashOrderProduct] = useState<Product | null>(null);

  const selectedCategory = useMemo(
    () =>
      selectedProduct
        ? categories.find((c) => c.slug === selectedProduct.categorySlug)
        : undefined,
    [categories, selectedProduct]
  );

  const lowestPlan = useMemo(
    () =>
      selectedProduct
        ? getLowestMonthlyPlan(
            selectedProduct,
            settings,
            selectedCategory?.maxInstallmentMonths
          )
        : null,
    [selectedProduct, settings, selectedCategory?.maxInstallmentMonths]
  );

  function handleApply(terms: CalculatedTerms) {
    if (!selectedProduct) return;
    router.push(
      `/account?apply=${encodeURIComponent(selectedProduct.slug)}&months=${terms.months}&advance=${terms.advance}`
    );
  }

  return (
    <PublicShell
      settings={settings}
      activeRoute={activeRoute}
      userRole={userRole}
      hasStickyDetailBar={Boolean(selectedProduct)}
      primaryProductSlug={selectedProduct?.slug}
    >
      <section className="container page-section">
        <div className="detail-topbar">
          <div>
            <Link href="/" className="btn btn-outline btn-sm">
              &larr; Back to All Products
            </Link>
          </div>

          {selectedProduct && allProducts.length > 0 && (
            <div className="detail-switcher">
              <label htmlFor="select-prod-calc" className="label mb-0">
                Switch Product:
              </label>
              <select
                id="select-prod-calc"
                name="productId"
                value={selectedProduct.id}
                onChange={(e) => {
                  const found = allProducts.find((p) => p.id === e.target.value);
                  if (found) {
                    setSelectedProduct(found);
                    setActiveThumbIdx(0);
                    if (activeRoute === 'shop') {
                      router.push(`/product/${found.slug}`);
                    }
                  }
                }}
                className="select w-auto"
              >
                {allProducts
                  .filter((p) => p.isActive)
                  .map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} ({formatRs(p.cashPrice)})
                    </option>
                  ))}
              </select>
            </div>
          )}
        </div>

        {!selectedProduct ? (
          <div className="card text-center stack-sm">
            <p className="text-sm fw-600">
              No products available yet to calculate plans.
            </p>
            <div className="row-center">
              <Link href="/shop" className="btn btn-primary btn-sm">
                Browse Shop
              </Link>
              <Link href="/account" className="btn btn-outline-primary btn-sm">
                Customer Sign In
              </Link>
            </div>
          </div>
        ) : (
          <>
            <div className="detail-layout">
              <div className="card-flush">
                {(() => {
                  const detailImages = getProductImages(selectedProduct);
                  const activeImg = detailImages[activeThumbIdx];
                  const showFallback = !activeImg || activeThumbIdx >= detailImages.length;
                  return (
                    <div className="detail-gallery-wrap">
                      <ProductVisual
                        product={
                          activeImg
                            ? {
                                ...selectedProduct,
                                images: [activeImg],
                                imageUrl: activeImg.url,
                                imageAlt: activeImg.alt || selectedProduct.imageAlt,
                              }
                            : selectedProduct
                        }
                        forceFallback={showFallback}
                      />
                      <div className="detail-thumbs" aria-label="Product gallery thumbnails">
                        {detailImages.map((img, idx) => (
                          <button
                            key={`${idx}-${img.url.slice(0, 24)}`}
                            type="button"
                            onClick={() => setActiveThumbIdx(idx)}
                            className={`detail-thumb-btn ${
                              activeThumbIdx === idx ? 'detail-thumb-btn--active' : ''
                            }`}
                          >
                            <img
                              src={optimizeImageUrl(img.url, 220)}
                              alt={img.alt || selectedProduct.imageAlt || selectedProduct.name}
                              width={64}
                              height={48}
                              loading="lazy"
                              className="detail-thumb-img"
                              referrerPolicy="no-referrer"
                            />
                            <span>{idx === 0 ? 'Main' : `Photo ${idx + 1}`}</span>
                          </button>
                        ))}
                        <button
                          type="button"
                          onClick={() => setActiveThumbIdx(detailImages.length)}
                          className={`detail-thumb-btn ${
                            showFallback ? 'detail-thumb-btn--active' : ''
                          }`}
                        >
                          <span>Specs Badge ({selectedProduct.brand})</span>
                        </button>
                      </div>
                    </div>
                  );
                })()}

                <div className="card card-plain">
                  <p className="text-xs text-muted fw-600">
                    {selectedProduct.brand} · {selectedProduct.categoryName} ·{' '}
                    {selectedProduct.warranty}
                  </p>
                  <h1 className="page-title mt-xs">{selectedProduct.name}</h1>
                  <div className="row-wrap mt-sm">
                    {selectedProduct.oldPrice &&
                      selectedProduct.oldPrice > selectedProduct.cashPrice && (
                        <span className="font-mono-num price-old-strike">
                          {formatRs(selectedProduct.oldPrice)}
                        </span>
                      )}
                    <p className="font-mono-num badge-text-primary price-lg">
                      Cash Price: {formatRs(selectedProduct.cashPrice)}
                    </p>
                  </div>
                  <p className="text-sm text-muted prose-copy mt-sm">
                    {selectedProduct.description}
                  </p>
                  {selectedProduct.descriptionUrdu && (
                    <p dir="rtl" className="surface-muted text-sm mt-sm">
                      {selectedProduct.descriptionUrdu}
                    </p>
                  )}

                  {selectedProduct.specs.length > 0 && (
                    <div className="divider-top mt-md">
                      <h2 className="card-title">Specifications</h2>
                      <dl className="mt-sm">
                        {selectedProduct.specs.map((sp) => (
                          <div key={sp.key} className="spec-row">
                            <dt className="text-muted">{sp.key}</dt>
                            <dd className="text-end fw-600">{sp.value}</dd>
                          </div>
                        ))}
                      </dl>
                    </div>
                  )}
                </div>
              </div>

              <div>
                <InstallmentCalculator
                  product={selectedProduct}
                  category={selectedCategory}
                  settings={settings}
                  lang={lang}
                  onApply={handleApply}
                  onCashOrder={(prod) => setCashOrderProduct(prod)}
                />
              </div>
            </div>

            <div className="no-print detail-sticky-bar">
              <div>
                <span className="price-label">
                  {lowestPlan
                    ? `${t.shop.fromMonth} (${lowestPlan.months}m)`
                    : t.shop.cashPrice}
                </span>
                <span className="font-mono-num price-kist">
                  {lowestPlan
                    ? `${formatRs(lowestPlan.kist)} / mo`
                    : formatRs(selectedProduct.cashPrice)}
                </span>
              </div>
              {selectedProduct.installmentAvailable && lowestPlan ? (
                <button
                  type="button"
                  onClick={() => handleApply(lowestPlan)}
                  className="btn btn-primary"
                >
                  {t.calc.applyBtn}
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => setCashOrderProduct(selectedProduct)}
                  className="btn btn-primary"
                >
                  {t.calc.cashOrderBtn}
                </button>
              )}
            </div>
          </>
        )}
      </section>

      <CashOrderModal
        product={cashOrderProduct}
        onClose={() => setCashOrderProduct(null)}
      />
    </PublicShell>
  );
}
