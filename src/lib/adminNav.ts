export interface PaginationResult {
  limit: number;
  page: number;
  skip: number;
}

/**
 * Normalizes pagination query params for admin list endpoints.
 * Default limit is 20, max limit is 100, and invalid/non-positive values are clamped safely.
 */
export function parsePaginationParams(
  rawLimit?: string | number | null,
  rawPage?: string | number | null
): PaginationResult {
  const parsedLimit = Number(rawLimit);
  const limit =
    !Number.isFinite(parsedLimit) || parsedLimit <= 0
      ? 20
      : Math.min(Math.floor(parsedLimit), 100);

  const parsedPage = Number(rawPage);
  const page =
    !Number.isFinite(parsedPage) || parsedPage <= 0
      ? 1
      : Math.floor(parsedPage);

  return {
    limit,
    page,
    skip: (page - 1) * limit,
  };
}

const LEGACY_TAB_REDIRECTS: Record<string, string> = {
  overview: '/admin',
  applications: '/admin/applications',
  payments: '/admin/payments',
  accounts: '/admin/accounts',
  overdue: '/admin/overdue',
  products: '/admin/products',
  catalogue: '/admin/products',
  categories: '/admin/categories',
  customers: '/admin/customers',
  orders: '/admin/orders',
  messages: '/admin/messages',
  inbox: '/admin/messages',
  reports: '/admin/reports',
  reports_ai: '/admin/reports',
  settings: '/admin/settings',
  customers_settings: '/admin/settings',
  ai: '/admin/ai',
  import: '/admin/ai/import',
  ai_import: '/admin/ai/import',
};

/**
 * Resolves legacy single-page `/admin?tab=...` and `/admin?product=...` links
 * to their dedicated RPD Section 10 App Router paths.
 */
export function resolveLegacyAdminRedirect(
  tab?: string | null,
  product?: string | null
): string | null {
  const cleanProduct = typeof product === 'string' ? product.trim() : '';
  if (cleanProduct === 'new') return '/admin/products/new';
  if (cleanProduct) return `/admin/products/${encodeURIComponent(cleanProduct)}`;

  const cleanTab = typeof tab === 'string' ? tab.trim().toLowerCase() : '';
  if (!cleanTab) return null;
  if (cleanTab === 'overview') return null;

  return LEGACY_TAB_REDIRECTS[cleanTab] ?? null;
}
