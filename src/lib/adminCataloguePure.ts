import type { Category, Product, ShopSettings } from '../types/store';
import { computeNameSimilarity, getPrimaryProductImage } from './installment';

export const PRICE_CHANGE_WARN_THRESHOLD = 0.3;

export interface ProductListRow {
  id: string;
  name: string;
  slug: string;
  brand: string;
  categorySlug: string;
  categoryName: string;
  cashPrice: number;
  oldPrice?: number;
  stock: number;
  isActive: boolean;
  isFeatured: boolean;
  installmentAvailable: boolean;
  customPlanCount: number;
  planSummary: string;
  thumbnailUrl?: string;
  thumbnailAlt: string;
}

export interface ProductCategoryFilterOption {
  id: string;
  name: string;
  slug: string;
  isActive: boolean;
  maxInstallmentMonths?: number;
}

export interface ProductsPageData {
  items: ProductListRow[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
  counts: {
    all: number;
    active: number;
    inactive: number;
    lowStock: number;
    outOfStock: number;
  };
  categories: ProductCategoryFilterOption[];
}

export interface CategoryListRow {
  id: string;
  name: string;
  nameUrdu: string;
  slug: string;
  order: number;
  maxInstallmentMonths?: number;
  isActive: boolean;
  productCount: number;
  activeProductCount: number;
}

export interface CategoriesPageData {
  items: CategoryListRow[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
  counts: {
    all: number;
    active: number;
    inactive: number;
  };
  defaultPlans: ShopSettings['plans'];
}

export interface ProductDetailPageData {
  product: Product;
  categories: Category[];
  settings: ShopSettings;
  copyCandidates: Product[];
}

export interface PriceImportRowEvaluation {
  matchedProductId?: string;
  matchedProductName?: string;
  oldPrice?: number;
  priceDiffRatio: number | null;
  priceChangedOver30: boolean;
  warnings: string[];
}

export function isPriceChangeOverThreshold(
  oldPrice: number | null | undefined,
  newPrice: number | null | undefined,
  threshold = PRICE_CHANGE_WARN_THRESHOLD
): boolean {
  if (
    typeof oldPrice !== 'number' ||
    typeof newPrice !== 'number' ||
    !Number.isFinite(oldPrice) ||
    !Number.isFinite(newPrice) ||
    oldPrice <= 0 ||
    newPrice <= 0
  ) {
    return false;
  }
  return Math.abs(newPrice - oldPrice) / oldPrice > threshold;
}

export function formatPriceChangePercent(
  oldPrice: number | null | undefined,
  newPrice: number | null | undefined
): string | null {
  if (
    typeof oldPrice !== 'number' ||
    typeof newPrice !== 'number' ||
    !Number.isFinite(oldPrice) ||
    !Number.isFinite(newPrice) ||
    oldPrice <= 0 ||
    newPrice <= 0
  ) {
    return null;
  }
  const pct = Math.round(((newPrice - oldPrice) / oldPrice) * 100);
  if (pct === 0) return '0%';
  return `${pct > 0 ? '+' : ''}${pct}%`;
}

/**
 * Pure duplicate-detection and >30% price-change check matching the rule
 * enforced by `/api/admin/ai/price-import`.
 */
export function evaluatePriceImportRow(
  row: { name: string; brand?: string; cashPrice: number | null | undefined },
  products: Pick<Product, 'id' | 'name' | 'brand' | 'cashPrice'>[]
): PriceImportRowEvaluation {
  const warnings: string[] = [];
  const rawName = String(row.name || '').trim();
  const lowerName = rawName.toLowerCase();

  if (row.cashPrice == null || !Number.isFinite(Number(row.cashPrice)) || Number(row.cashPrice) <= 0) {
    warnings.push('price missing');
  }

  let match: Pick<Product, 'id' | 'name' | 'brand' | 'cashPrice'> | undefined;
  if (lowerName) {
    match = products.find((p) => {
      const pNameLower = p.name.toLowerCase();
      const brandPrefix = `${p.brand.toLowerCase()} ${(p.name.split(' ')[1] || '').toLowerCase()}`.trim();
      const prefixSlice = lowerName.slice(0, 12);
      if (prefixSlice.length >= 4 && pNameLower.includes(prefixSlice)) return true;
      if (brandPrefix.length >= 4 && lowerName.includes(brandPrefix)) return true;
      return computeNameSimilarity(`${row.brand || ''} ${rawName}`.trim(), `${p.brand} ${p.name}`) >= 0.5;
    });
  }

  let priceDiffRatio: number | null = null;
  let priceChangedOver30 = false;

  if (match) {
    warnings.push('possible duplicate');
    if (
      typeof row.cashPrice === 'number' &&
      Number.isFinite(row.cashPrice) &&
      row.cashPrice > 0 &&
      match.cashPrice > 0
    ) {
      priceDiffRatio = Math.abs(row.cashPrice - match.cashPrice) / match.cashPrice;
      if (priceDiffRatio > PRICE_CHANGE_WARN_THRESHOLD) {
        priceChangedOver30 = true;
        warnings.push('price differs >30%');
      }
    }
  }

  return {
    ...(match ? { matchedProductId: match.id, matchedProductName: match.name, oldPrice: match.cashPrice } : {}),
    priceDiffRatio,
    priceChangedOver30,
    warnings,
  };
}

export function summarizeProductPlans(
  product: Pick<Product, 'installmentAvailable' | 'customPlans' | 'name' | 'images' | 'imageUrl' | 'imageAlt'>
): string {
  if (!product.installmentAvailable) return 'Cash only';
  const active = (product.customPlans || []).filter((p) => p.isActive);
  if (active.length === 0) return 'Shop defaults';
  const months = active.map((p) => p.months).sort((a, b) => a - b);
  const fixedCount = active.filter((p) => p.mode === 'fixed').length;
  const modeLabel =
    fixedCount === active.length ? 'fixed' : fixedCount === 0 ? 'percent' : 'mixed';
  const range = months.length === 1 ? `${months[0]}m` : `${months[0]}–${months[months.length - 1]}m`;
  return `${active.length} custom (${range}, ${modeLabel})`;
}

export function toProductListRow(product: Product): ProductListRow {
  const primary = getPrimaryProductImage(product);
  return {
    id: product.id,
    name: product.name,
    slug: product.slug,
    brand: product.brand,
    categorySlug: product.categorySlug,
    categoryName: product.categoryName,
    cashPrice: product.cashPrice,
    ...(typeof product.oldPrice === 'number' ? { oldPrice: product.oldPrice } : {}),
    stock: product.stock,
    isActive: Boolean(product.isActive),
    isFeatured: Boolean(product.isFeatured),
    installmentAvailable: Boolean(product.installmentAvailable),
    customPlanCount: (product.customPlans || []).filter((p) => p.isActive).length,
    planSummary: summarizeProductPlans(product),
    ...(primary?.url ? { thumbnailUrl: primary.url } : {}),
    thumbnailAlt: primary?.alt || product.imageAlt || product.name,
  };
}
