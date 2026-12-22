import type { Db, Filter } from 'mongodb';
import type {
  CategoriesPageData,
  CategoryListRow,
  ProductCategoryFilterOption,
  ProductDetailPageData,
  ProductsPageData,
} from './adminCataloguePure';
import { toProductListRow } from './adminCataloguePure';
import type { PaginationResult } from './adminNav';
import { getShopSettingsForServer } from './customerStore';
import { collections, stripMongoId, stripMongoIds } from './db';
import type { Category, Product } from '../types/store';

if (typeof window !== 'undefined') {
  throw new Error(
    'src/lib/adminCatalogueQueries.ts is server-only and must never be imported in browser code.'
  );
}

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Server-paginated product list for `/admin/products` (default 20, max 100).
 * Projects only lightweight list fields (never full description or planHistory) so
 * responses stay compact well under 1 MB.
 */
export async function getProductsPage(
  db: Db,
  filters: {
    category?: string | null;
    status?: string | null;
    stock?: string | null;
    q?: string | null;
  } = {},
  pagination: PaginationResult = { limit: 20, page: 1, skip: 0 }
): Promise<ProductsPageData> {
  const cols = collections(db);
  const query: Filter<Product & { _id: string }> = {};

  const cat = (filters.category || '').trim();
  if (cat && cat !== 'all') {
    query.categorySlug = cat;
  }

  const status = (filters.status || 'all').trim().toLowerCase();
  if (status === 'active') {
    query.isActive = true;
  } else if (status === 'inactive') {
    query.isActive = false;
  }

  const stock = (filters.stock || 'all').trim().toLowerCase();
  if (stock === 'out') {
    query.stock = { $lte: 0 } as never;
  } else if (stock === 'low') {
    query.stock = { $gt: 0, $lte: 3 } as never;
  } else if (stock === 'in_stock') {
    query.stock = { $gt: 3 } as never;
  }

  const q = (filters.q || '').trim().slice(0, 80);
  if (q) {
    const re = new RegExp(escapeRegex(q), 'i');
    query.$or = [{ name: re }, { brand: re }, { slug: re }] as never;
  }

  const [
    docs,
    total,
    allCount,
    activeCount,
    inactiveCount,
    lowStockCount,
    outOfStockCount,
    catDocs,
  ] = await Promise.all([
    cols.products
      .find(query, {
        projection: {
          _id: 1,
          id: 1,
          name: 1,
          slug: 1,
          brand: 1,
          categorySlug: 1,
          categoryName: 1,
          cashPrice: 1,
          oldPrice: 1,
          stock: 1,
          isActive: 1,
          isFeatured: 1,
          installmentAvailable: 1,
          customPlans: 1,
          images: 1,
          imageUrl: 1,
          imageAlt: 1,
        },
      })
      .sort({ isActive: -1, name: 1 })
      .skip(pagination.skip)
      .limit(pagination.limit)
      .toArray(),
    cols.products.countDocuments(query),
    cols.products.countDocuments({}),
    cols.products.countDocuments({ isActive: true }),
    cols.products.countDocuments({ isActive: false }),
    cols.products.countDocuments({ stock: { $gt: 0, $lte: 3 } as never }),
    cols.products.countDocuments({ stock: { $lte: 0 } as never }),
    cols.categories
      .find({}, { projection: { _id: 1, id: 1, name: 1, slug: 1, isActive: 1, maxInstallmentMonths: 1, order: 1 } })
      .sort({ order: 1 })
      .toArray(),
  ]);

  const products = stripMongoIds<Product>(docs);
  const categories: ProductCategoryFilterOption[] = catDocs.map((c) => ({
    id: String(c.id || c._id),
    name: String(c.name || ''),
    slug: String(c.slug || ''),
    isActive: Boolean(c.isActive),
    ...(typeof c.maxInstallmentMonths === 'number'
      ? { maxInstallmentMonths: c.maxInstallmentMonths }
      : {}),
  }));

  return {
    items: products.map(toProductListRow),
    total,
    page: pagination.page,
    limit: pagination.limit,
    totalPages: Math.max(1, Math.ceil(total / pagination.limit)),
    counts: {
      all: allCount,
      active: activeCount,
      inactive: inactiveCount,
      lowStock: lowStockCount,
      outOfStock: outOfStockCount,
    },
    categories,
  };
}

/**
 * Loads a single product for `/admin/products/[id]` together with categories,
 * shop settings, and a compact list of products for "Copy plans from product".
 */
export async function getProductDetailForOwner(
  db: Db,
  id: string
): Promise<ProductDetailPageData | null> {
  const cols = collections(db);
  const [prodDoc, catDocs, settings, candidateDocs] = await Promise.all([
    cols.products.findOne({ _id: id }),
    cols.categories.find({}).sort({ order: 1 }).toArray(),
    getShopSettingsForServer(db),
    cols.products
      .find(
        { _id: { $ne: id } },
        {
          projection: {
            _id: 1,
            id: 1,
            name: 1,
            brand: 1,
            slug: 1,
            categorySlug: 1,
            categoryName: 1,
            cashPrice: 1,
            customPlans: 1,
            installmentAvailable: 1,
            minAdvance: 1,
            minAdvancePercent: 1,
          },
        }
      )
      .sort({ name: 1 })
      .limit(100)
      .toArray(),
  ]);

  const product = stripMongoId<Product>(prodDoc);
  if (!product) return null;

  return {
    product,
    categories: stripMongoIds<Category>(catDocs),
    settings,
    copyCandidates: stripMongoIds<Product>(candidateDocs),
  };
}

/**
 * Loads categories, shop settings, and lightweight product list for `/admin/products/new`
 * and `/admin/ai/import` without calling `/api/admin/bootstrap`.
 */
export async function getCatalogueEditorContext(db: Db): Promise<{
  categories: Category[];
  settings: Awaited<ReturnType<typeof getShopSettingsForServer>>;
  products: Product[];
}> {
  const cols = collections(db);
  const [catDocs, settings, prodDocs] = await Promise.all([
    cols.categories.find({}).sort({ order: 1 }).toArray(),
    getShopSettingsForServer(db),
    cols.products
      .find(
        {},
        {
          projection: {
            _id: 1,
            id: 1,
            name: 1,
            brand: 1,
            slug: 1,
            categorySlug: 1,
            categoryName: 1,
            cashPrice: 1,
            customPlans: 1,
            installmentAvailable: 1,
            minAdvance: 1,
            minAdvancePercent: 1,
            isActive: 1,
          },
        }
      )
      .sort({ name: 1 })
      .limit(100)
      .toArray(),
  ]);

  return {
    categories: stripMongoIds<Category>(catDocs),
    settings,
    products: stripMongoIds<Product>(prodDocs),
  };
}

/**
 * Server-paginated categories table with aggregated product counts (default 20, max 100).
 */
export async function getCategoriesPage(
  db: Db,
  filters: {
    q?: string | null;
    active?: string | null;
  } = {},
  pagination: PaginationResult = { limit: 20, page: 1, skip: 0 }
): Promise<CategoriesPageData> {
  const cols = collections(db);
  const query: Filter<Category & { _id: string }> = {};

  const activeFilter = (filters.active || 'all').trim().toLowerCase();
  if (activeFilter === 'active') query.isActive = true;
  else if (activeFilter === 'inactive') query.isActive = false;

  const q = (filters.q || '').trim().slice(0, 80);
  if (q) {
    const re = new RegExp(escapeRegex(q), 'i');
    query.$or = [{ name: re }, { nameUrdu: re }, { slug: re }] as never;
  }

  const [catDocs, total, allCount, activeCount, inactiveCount, settings, countAgg] =
    await Promise.all([
      cols.categories
        .find(query)
        .sort({ order: 1, name: 1 })
        .skip(pagination.skip)
        .limit(pagination.limit)
        .toArray(),
      cols.categories.countDocuments(query),
      cols.categories.countDocuments({}),
      cols.categories.countDocuments({ isActive: true }),
      cols.categories.countDocuments({ isActive: false }),
      getShopSettingsForServer(db),
      cols.products
        .aggregate<{ _id: string; total: number; active: number }>([
          {
            $group: {
              _id: '$categorySlug',
              total: { $sum: 1 },
              active: { $sum: { $cond: ['$isActive', 1, 0] } },
            },
          },
        ])
        .toArray(),
    ]);

  const countMap = new Map<string, { total: number; active: number }>();
  for (const row of countAgg) {
    countMap.set(String(row._id || ''), {
      total: Number(row.total || 0),
      active: Number(row.active || 0),
    });
  }

  const items: CategoryListRow[] = stripMongoIds<Category>(catDocs).map((c) => {
    const counts = countMap.get(c.slug) || { total: 0, active: 0 };
    return {
      id: c.id,
      name: c.name,
      nameUrdu: c.nameUrdu,
      slug: c.slug,
      order: c.order,
      ...(typeof c.maxInstallmentMonths === 'number'
        ? { maxInstallmentMonths: c.maxInstallmentMonths }
        : {}),
      isActive: Boolean(c.isActive),
      productCount: counts.total,
      activeProductCount: counts.active,
    };
  });

  return {
    items,
    total,
    page: pagination.page,
    limit: pagination.limit,
    totalPages: Math.max(1, Math.ceil(total / pagination.limit)),
    counts: {
      all: allCount,
      active: activeCount,
      inactive: inactiveCount,
    },
    defaultPlans: settings.plans,
  };
}
