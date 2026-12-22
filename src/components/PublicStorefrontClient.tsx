'use client';

import React, { useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ChevronRight, Search, X } from 'lucide-react';
import { useLang } from './AppProviders';
import { CashOrderModal } from './CashOrderModal';
import { HeroBannerSlider } from './HeroBannerSlider';
import { ProductVisual } from './ProductVisual';
import { PublicShell } from './PublicShell';
import { COPY } from '../lib/i18n';
import { formatRs, getLowestMonthlyPlan } from '../lib/installment';
import type {
  CalculatedTerms,
  Category,
  Product,
  ShopSettings,
  UserRole,
} from '../types/store';

interface PublicStorefrontClientProps {
  settings: ShopSettings;
  categories: Category[];
  products: Product[];
  userRole?: UserRole | null;
  dbUnavailable?: boolean;
}

export function PublicStorefrontClient({
  settings,
  categories,
  products,
  userRole,
  dbUnavailable = false,
}: PublicStorefrontClientProps) {
  const router = useRouter();
  const { lang, toggleLang } = useLang();
  const t = COPY[lang];

  const [selectedCategory, setSelectedCategory] = useState<string>('all');
  const [brandFilter, setBrandFilter] = useState<string>('all');
  const [maxPriceFilter, setMaxPriceFilter] = useState<number>(0);
  const [installmentOnlyFilter, setInstallmentOnlyFilter] = useState<boolean>(false);
  const [sortOrder, setSortOrder] = useState<'featured' | 'price_asc' | 'price_desc' | 'newest'>(
    'featured'
  );
  const [pageLimit, setPageLimit] = useState<number>(6);
  const [searchInput, setSearchInput] = useState('');
  const [searchChips, setSearchChips] = useState<string[]>([]);
  const [searchResults, setSearchResults] = useState<Product[] | null>(null);
  const [searching, setSearching] = useState(false);

  const [advisorOpen, setAdvisorOpen] = useState(false);
  const [advisorForm, setAdvisorForm] = useState({
    categorySlug: 'all',
    monthlyBudget: 8000,
    priority: 'lowest_kist' as 'lowest_kist' | 'best_warranty' | 'energy_saving',
  });
  const [advisorResults, setAdvisorResults] = useState<
    { product: Product; lowestPlan: CalculatedTerms | null; reason: string }[] | null
  >(null);
  const [advisorBusy, setAdvisorBusy] = useState(false);
  const [advisorError, setAdvisorError] = useState('');

  const [cashOrderProduct, setCashOrderProduct] = useState<Product | null>(null);

  const uniqueBrands = useMemo(
    () => Array.from(new Set(products.filter((p) => p.isActive).map((p) => p.brand))).sort(),
    [products]
  );

  const filteredProducts = useMemo(() => {
    const base = searchResults ?? products;
    const list = base.filter((p) => {
      if (!p.isActive) return false;
      if (selectedCategory !== 'all' && p.categorySlug !== selectedCategory) return false;
      if (brandFilter !== 'all' && p.brand !== brandFilter) return false;
      if (maxPriceFilter > 0 && p.cashPrice > maxPriceFilter) return false;
      if (installmentOnlyFilter && !p.installmentAvailable) return false;
      return true;
    });

    if (sortOrder === 'price_asc') return [...list].sort((a, b) => a.cashPrice - b.cashPrice);
    if (sortOrder === 'price_desc') return [...list].sort((a, b) => b.cashPrice - a.cashPrice);
    if (sortOrder === 'newest') return [...list].reverse();
    return [...list].sort((a, b) => Number(b.isFeatured) - Number(a.isFeatured));
  }, [
    products,
    searchResults,
    selectedCategory,
    brandFilter,
    maxPriceFilter,
    installmentOnlyFilter,
    sortOrder,
  ]);

  const visibleProducts = useMemo(
    () => filteredProducts.slice(0, pageLimit),
    [filteredProducts, pageLimit]
  );

  function runLocalKeywordSearch(query: string) {
    const terms = query
      .toLowerCase()
      .split(/\s+/)
      .filter((w) => w.length >= 2);
    const matched = products.filter((p) => {
      if (!p.isActive) return false;
      const hay = `${p.name} ${p.brand} ${p.categoryName} ${p.shortDescription} ${p.tags.join(' ')}`.toLowerCase();
      return terms.length === 0 ? true : terms.every((term) => hay.includes(term));
    });
    setSearchResults(matched);
    setSearchChips([`Keyword: ${query}`]);
    setSelectedCategory('all');
    setPageLimit(12);
  }

  async function handleSmartSearch(e: React.FormEvent) {
    e.preventDefault();
    const q = searchInput.trim();
    if (!q) {
      setSearchResults(null);
      setSearchChips([]);
      return;
    }
    setSearching(true);
    try {
      const res = await fetch('/api/ai/search', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ query: q }),
      });
      if (res.status === 404 || res.status === 400 || res.status === 503) {
        runLocalKeywordSearch(q);
        return;
      }
      const json = (await res.json().catch(() => null)) as {
        success?: boolean;
        data?: { matched?: Product[]; chips?: string[] };
      } | null;
      if (json?.success && json.data?.matched) {
        setSearchResults(json.data.matched);
        setSearchChips(json.data.chips || []);
        setSelectedCategory('all');
        setPageLimit(12);
      } else {
        runLocalKeywordSearch(q);
      }
    } catch {
      runLocalKeywordSearch(q);
    } finally {
      setSearching(false);
    }
  }

  function runLocalBudgetAdvisor() {
    const scored = products
      .filter((p) => p.isActive && p.stock > 0)
      .filter((p) => advisorForm.categorySlug === 'all' || p.categorySlug === advisorForm.categorySlug)
      .map((p) => {
        const cat = categories.find((c) => c.slug === p.categorySlug);
        const lowestPlan = getLowestMonthlyPlan(p, settings, cat?.maxInstallmentMonths);
        return { product: p, lowestPlan };
      })
      .filter((entry) => !entry.lowestPlan || entry.lowestPlan.kist <= advisorForm.monthlyBudget)
      .sort((a, b) => {
        if (advisorForm.priority === 'lowest_kist') {
          return (a.lowestPlan?.kist ?? a.product.cashPrice) - (b.lowestPlan?.kist ?? b.product.cashPrice);
        }
        return b.product.cashPrice - a.product.cashPrice;
      })
      .slice(0, 3)
      .map((entry) => ({
        product: entry.product,
        lowestPlan: entry.lowestPlan,
        reason: entry.lowestPlan
          ? `Fits within ${formatRs(advisorForm.monthlyBudget)}/mo budget at ${formatRs(entry.lowestPlan.kist)}/mo (${entry.lowestPlan.months}m).`
          : `Cash price ${formatRs(entry.product.cashPrice)} (${entry.product.warranty}).`,
      }));
    setAdvisorResults(scored);
  }

  async function handleRunAdvisor(e: React.FormEvent) {
    e.preventDefault();
    setAdvisorBusy(true);
    setAdvisorError('');
    try {
      const res = await fetch('/api/ai/recommend', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(advisorForm),
      });
      if (res.status === 404 || res.status === 503) {
        runLocalBudgetAdvisor();
        return;
      }
      const json = (await res.json().catch(() => null)) as {
        success?: boolean;
        message?: string;
        data?: {
          recommendations?: {
            product: Product;
            lowestPlan: CalculatedTerms | null;
            reason: string;
          }[];
        };
      } | null;
      if (json?.success && json.data?.recommendations) {
        setAdvisorResults(json.data.recommendations);
      } else {
        runLocalBudgetAdvisor();
      }
    } catch {
      runLocalBudgetAdvisor();
    } finally {
      setAdvisorBusy(false);
    }
  }

  return (
    <PublicShell
      settings={settings}
      activeRoute="shop"
      userRole={userRole}
      primaryProductSlug={products[0]?.slug}
    >
      {dbUnavailable && (
        <div className="container mt-md">
          <div className="alert alert-warning" role="status">
            <span>
              Service is busy, please try again in a minute.
            </span>
          </div>
        </div>
      )}

      <section className="container page-section">
        <HeroBannerSlider
          banners={settings.banners || []}
          settings={settings}
          lang={lang}
          heroCopy={{
            eyebrow: t.hero.eyebrow,
            title: t.hero.title,
            subtitle: t.hero.subtitle,
            ctaPrimary: t.hero.ctaPrimary,
            ctaSecondary: t.hero.ctaSecondary,
          }}
          onToggleLang={toggleLang}
          onOpenAdvisor={() => setAdvisorOpen(true)}
          onNavigateLink={(href) => {
            const target = href.trim();
            if (target.startsWith('#')) {
              const el = document.querySelector(target);
              if (el) el.scrollIntoView({ behavior: 'smooth' });
              return;
            }
            if (target.startsWith('/') && !target.startsWith('//')) {
              router.push(target);
            }
          }}
        />

        <div className="hero-steps">
          {t.hero.steps.map((s) => (
            <div key={s.title} className="step-card">
              <h2 className="step-card-title">{s.title}</h2>
              <p className="step-card-desc">{s.desc}</p>
            </div>
          ))}
        </div>
      </section>

      <section id="catalog-section" className="container page-section">
        <div className="shop-header">
          <div>
            <h2 className="section-title">{t.shop.featuredTitle}</h2>
            <p className="text-sm text-muted prose-copy mt-xs">{t.shop.featuredSubtitle}</p>
          </div>

          <form onSubmit={handleSmartSearch} className="search-bar">
            <div className="search-input-wrap">
              <Search className="search-icon" />
              <input
                id="catalog-search"
                name="q"
                type="search"
                aria-label="Search products"
                autoComplete="off"
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                placeholder={t.shop.searchPlaceholder}
                className="input search-input"
              />
            </div>
            <button type="submit" disabled={searching} className="btn btn-primary">
              {searching ? '...' : t.shop.smartSearchBtn}
            </button>
          </form>
        </div>

        {searchChips.length > 0 && (
          <div className="row-wrap mt-md text-xs">
            <span className="text-muted fw-600">Search filters:</span>
            {searchChips.map((chip, idx) => (
              <span key={idx} className="badge-text-primary">
                {chip} {idx < searchChips.length - 1 ? '·' : ''}
              </span>
            ))}
            <button
              type="button"
              onClick={() => {
                setSearchResults(null);
                setSearchChips([]);
                setSearchInput('');
              }}
              className="btn btn-outline-danger btn-sm"
            >
              Clear search
            </button>
          </div>
        )}

        <div className="tabs-scroll mt-md">
          <button
            type="button"
            onClick={() => setSelectedCategory('all')}
            className={`tab-chip ${selectedCategory === 'all' ? 'tab-chip--active' : ''}`}
          >
            {t.shop.allCategories}
          </button>
          {categories
            .filter((c) => c.isActive)
            .map((cat) => (
              <button
                key={cat.id}
                type="button"
                onClick={() => setSelectedCategory(cat.slug)}
                className={`tab-chip ${selectedCategory === cat.slug ? 'tab-chip--active' : ''}`}
              >
                {lang === 'ur' ? cat.nameUrdu : cat.name}
              </button>
            ))}
        </div>

        <div className="filter-controls text-xs">
          <select
            id="filter-brand"
            name="brand"
            aria-label="Filter by brand"
            value={brandFilter}
            onChange={(e) => setBrandFilter(e.target.value)}
            className="select w-auto"
          >
            <option value="all">All Brands</option>
            {uniqueBrands.map((b) => (
              <option key={b} value={b}>
                {b}
              </option>
            ))}
          </select>

          <select
            id="filter-max-price"
            name="maxPrice"
            aria-label="Filter by maximum price"
            value={maxPriceFilter}
            onChange={(e) => setMaxPriceFilter(Number(e.target.value))}
            className="select w-auto"
          >
            <option value={0}>Any Cash Price</option>
            <option value={35000}>Under Rs. 35,000</option>
            <option value={80000}>Under Rs. 80,000</option>
            <option value={150000}>Under Rs. 150,000</option>
          </select>

          <select
            id="filter-sort"
            name="sort"
            aria-label="Sort products"
            value={sortOrder}
            onChange={(e) =>
              setSortOrder(e.target.value as 'featured' | 'price_asc' | 'price_desc' | 'newest')
            }
            className="select w-auto"
          >
            <option value="featured">Sort: Featured</option>
            <option value="price_asc">Price: Low to High</option>
            <option value="price_desc">Price: High to Low</option>
            <option value="newest">Sort: Newest</option>
          </select>

          <label htmlFor="filter-installment-only" className="checkbox-row">
            <input
              id="filter-installment-only"
              name="installmentOnly"
              type="checkbox"
              checked={installmentOnlyFilter}
              onChange={(e) => setInstallmentOnlyFilter(e.target.checked)}
              className="checkbox-input"
            />
            <span>Installment Eligible Only</span>
          </label>

          {(brandFilter !== 'all' ||
            maxPriceFilter > 0 ||
            installmentOnlyFilter ||
            selectedCategory !== 'all') && (
            <button
              type="button"
              onClick={() => {
                setSelectedCategory('all');
                setBrandFilter('all');
                setMaxPriceFilter(0);
                setInstallmentOnlyFilter(false);
                setSortOrder('featured');
              }}
              className="btn btn-outline-danger btn-sm"
            >
              Reset Filters
            </button>
          )}
        </div>

        {visibleProducts.length === 0 ? (
          <div className="card text-center stack-sm mt-lg">
            <p className="text-sm fw-600">
              {products.length === 0
                ? 'No products are published in the catalogue yet.'
                : 'No matching products found.'}
            </p>
            <div>
              <button
                type="button"
                onClick={() => {
                  setSelectedCategory('all');
                  setBrandFilter('all');
                  setMaxPriceFilter(0);
                  setInstallmentOnlyFilter(false);
                  setSearchResults(null);
                  setSearchChips([]);
                  setSearchInput('');
                  if (products.length === 0) router.refresh();
                }}
                className="btn btn-primary"
              >
                {products.length === 0 ? 'Refresh Catalogue' : 'Reset Filters'}
              </button>
            </div>
          </div>
        ) : (
          <>
            <div className="product-grid">
              {visibleProducts.map((prod) => {
                const cat = categories.find((c) => c.slug === prod.categorySlug);
                const lowPlan = getLowestMonthlyPlan(prod, settings, cat?.maxInstallmentMonths);
                return (
                  <article key={prod.id} className="product-card">
                    <ProductVisual product={prod} />

                    <div className="product-body">
                      <div>
                        <p className="product-meta">
                          {prod.brand} <span aria-hidden="true">·</span> {prod.categoryName}{' '}
                          <span aria-hidden="true">·</span>{' '}
                          <span className={prod.stock > 0 ? 'badge-text-ok' : 'badge-text-danger'}>
                            {prod.stock > 0 ? t.shop.inStock : t.shop.outOfStock}
                          </span>
                        </p>
                        <h3 className="product-title">{prod.name}</h3>
                        <p className="product-desc">
                          {lang === 'ur' && prod.descriptionUrdu
                            ? prod.descriptionUrdu
                            : prod.shortDescription}
                        </p>
                      </div>

                      <div className="product-pricing">
                        <div className="price-pair">
                          <div>
                            <span className="price-label">{t.shop.cashPrice}</span>
                            {prod.oldPrice && prod.oldPrice > prod.cashPrice && (
                              <span className="font-mono-num price-old-strike text-xs">
                                {formatRs(prod.oldPrice)}{' '}
                              </span>
                            )}
                            <span className="font-mono-num price-cash">
                              {formatRs(prod.cashPrice)}
                            </span>
                          </div>
                          <div className="text-end">
                            {lowPlan ? (
                              <>
                                <span className="price-label price-label--gold">
                                  {t.shop.fromMonth} ({lowPlan.months}m)
                                </span>
                                <span className="font-mono-num price-kist">
                                  {formatRs(lowPlan.kist)} / mo
                                </span>
                              </>
                            ) : (
                              <span className="text-xs text-muted fw-600">{t.shop.cashOnly}</span>
                            )}
                          </div>
                        </div>

                        <Link
                          href={`/product/${prod.slug}`}
                          className="btn btn-primary btn-full mt-sm"
                        >
                          <span>{t.shop.viewPlan}</span>
                          <ChevronRight size={16} />
                        </Link>
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>

            {filteredProducts.length > visibleProducts.length && (
              <div className="text-center mt-lg">
                <button
                  type="button"
                  onClick={() => setPageLimit((n) => n + 6)}
                  className="btn btn-outline-primary"
                >
                  Show More Products ({filteredProducts.length - visibleProducts.length} remaining)
                </button>
              </div>
            )}
          </>
        )}
      </section>

      {advisorOpen && (
        <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="Help Me Choose">
          <div className="modal-dialog">
            <div className="modal-header">
              <div>
                <p className="eyebrow">AI-generated (advisory)</p>
                <h3 className="card-title">Help Me Choose (Monthly Budget Mode)</h3>
              </div>
              <button
                type="button"
                onClick={() => setAdvisorOpen(false)}
                aria-label="Close advisor"
                className="icon-btn"
              >
                <X size={20} />
              </button>
            </div>

            <div className="modal-body stack-md">
              <form onSubmit={handleRunAdvisor} className="stack-sm">
                <div>
                  <label htmlFor="adv-cat" className="label">What are you looking for?</label>
                  <select
                    id="adv-cat"
                    name="categorySlug"
                    value={advisorForm.categorySlug}
                    onChange={(e) => setAdvisorForm({ ...advisorForm, categorySlug: e.target.value })}
                    className="select"
                  >
                    <option value="all">Any Category</option>
                    {categories.map((c) => (
                      <option key={c.slug} value={c.slug}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label htmlFor="adv-budget" className="label">
                    Maximum Monthly Kist Budget:{' '}
                    <strong className="font-mono-num badge-text-primary">
                      {formatRs(advisorForm.monthlyBudget)}/mo
                    </strong>
                  </label>
                  <input
                    id="adv-budget"
                    name="monthlyBudget"
                    type="range"
                    min={2000}
                    max={25000}
                    step={500}
                    value={advisorForm.monthlyBudget}
                    onChange={(e) =>
                      setAdvisorForm({ ...advisorForm, monthlyBudget: Number(e.target.value) })
                    }
                    className="range-slider"
                  />
                </div>
                <div>
                  <label htmlFor="adv-prio" className="label">Top Priority</label>
                  <select
                    id="adv-prio"
                    name="priority"
                    value={advisorForm.priority}
                    onChange={(e) =>
                      setAdvisorForm({
                        ...advisorForm,
                        priority: e.target.value as 'lowest_kist' | 'best_warranty' | 'energy_saving',
                      })
                    }
                    className="select"
                  >
                    <option value="lowest_kist">Lowest Monthly Kist</option>
                    <option value="energy_saving">Energy / Bill Saving</option>
                    <option value="best_warranty">Longest Brand Warranty</option>
                  </select>
                </div>
                {advisorError && <div className="alert alert-danger">{advisorError}</div>}
                <button type="submit" disabled={advisorBusy} className="btn btn-primary btn-full">
                  {advisorBusy ? 'Finding best matches...' : 'Find Top 3 Products'}
                </button>
              </form>

              {advisorResults && (
                <div className="stack-sm divider-top">
                  {advisorResults.length === 0 ? (
                    <p className="text-xs text-muted">
                      No matching products found within that monthly budget.
                    </p>
                  ) : (
                    advisorResults.map((rec) => (
                      <div key={rec.product.id} className="surface-muted stack-xs">
                        <div className="row-between">
                          <p className="fw-700 text-sm">{rec.product.name}</p>
                          {rec.lowestPlan && (
                            <span className="font-mono-num badge-text-primary text-sm">
                              {formatRs(rec.lowestPlan.kist)}/mo
                            </span>
                          )}
                        </div>
                        <p className="text-xs text-muted">{rec.reason}</p>
                        <div>
                          <Link
                            href={`/product/${rec.product.slug}`}
                            onClick={() => setAdvisorOpen(false)}
                            className="btn btn-outline-primary btn-sm"
                          >
                            Open Calculator &amp; Apply &rarr;
                          </Link>
                        </div>
                      </div>
                    ))
                  )}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      <CashOrderModal
        product={cashOrderProduct}
        onClose={() => setCashOrderProduct(null)}
      />
    </PublicShell>
  );
}
