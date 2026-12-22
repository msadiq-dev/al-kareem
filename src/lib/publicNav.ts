import type { UserRole } from '../types/store';

export type ActivePublicRoute = 'shop' | 'calculator' | 'my_kist' | 'admin' | 'support';

/**
 * Validates that a `next` redirect parameter is a safe internal relative path
 * (e.g. `/admin`, `/admin/payments`, `/account`). Rejects protocol-relative URLs
 * (`//evil.com`), backslash tricks (`/\evil.com`), full URLs (`https://...`),
 * control characters, and non-string/empty values.
 */
export function sanitizeInternalNextPath(raw?: unknown): string {
  if (typeof raw !== 'string') return '';
  const trimmed = raw.trim();
  if (!trimmed) return '';
  if (!trimmed.startsWith('/')) return '';
  if (trimmed.startsWith('//') || trimmed.startsWith('/\\') || trimmed.includes('\\')) return '';
  if (/[\r\n\t\0]/.test(trimmed)) return '';

  try {
    const decoded = decodeURIComponent(trimmed);
    if (decoded.startsWith('//') || decoded.startsWith('/\\') || decoded.includes('\\')) {
      return '';
    }
  } catch {
    return '';
  }

  try {
    const parsed = new URL(trimmed, 'http://localhost');
    if (parsed.origin !== 'http://localhost') return '';
  } catch {
    return '';
  }

  return trimmed;
}

/**
 * Validates that a redirect target is a safe internal path strictly under `/admin`.
 * Allows `/admin` and `/admin/*` (e.g. `/admin/payments`); blocks `//evil.com`,
 * `https://evil.com`, `/\evil.com`, non-admin paths, empty strings, and non-strings.
 */
export function sanitizeAdminNextPath(raw?: unknown): string {
  const safe = sanitizeInternalNextPath(raw);
  if (!safe) return '';
  try {
    const parsed = new URL(safe, 'http://localhost');
    const pathOnly = parsed.pathname;
    if (pathOnly === '/admin' || pathOnly.startsWith('/admin/')) {
      return safe;
    }
    return '';
  } catch {
    return '';
  }
}

export function isAdminNextPath(raw?: unknown): boolean {
  return Boolean(sanitizeAdminNextPath(raw));
}

export function resolveOwnerPostLoginPath(raw?: unknown): string {
  const safe = sanitizeAdminNextPath(raw);
  if (!safe) return '/admin';
  const pathOnly = safe.split(/[?#]/)[0] || '';
  if (pathOnly === '/admin/login' || pathOnly.startsWith('/admin/login/')) {
    return '/admin';
  }
  return safe;
}

/**
 * Resolves a safe post-login redirect target for customer accounts.
 * Defaults to `/account`, allows safe internal non-admin paths (e.g. `/shop`, `/calculator`),
 * and blocks protocol-relative URLs, full URLs, backslashes, and `/admin*` routes.
 */
export function resolveCustomerPostLoginPath(raw?: unknown): string {
  const safe = sanitizeInternalNextPath(raw);
  if (!safe) return '/account';
  try {
    const parsed = new URL(safe, 'http://localhost');
    const pathOnly = parsed.pathname;
    if (pathOnly === '/admin' || pathOnly.startsWith('/admin/')) {
      return '/account';
    }
    return safe;
  } catch {
    return '/account';
  }
}

/**
 * Ensures a post-login redirect fires at most once even if the user clicks
 * submit multiple times or duplicate callbacks execute before unload.
 */
export function createOnceNavigator(navigate: (target: string) => void): {
  go: (target: string) => boolean;
  reset: () => void;
  hasNavigated: () => boolean;
} {
  let triggered = false;
  return {
    go(target: string): boolean {
      if (triggered) return false;
      triggered = true;
      navigate(target);
      return true;
    },
    reset(): void {
      triggered = false;
    },
    hasNavigated(): boolean {
      return triggered;
    },
  };
}

function normalizePathname(rawPath: string): string {
  let cleanPath = (rawPath || '/').trim() || '/';

  const qIdx = cleanPath.indexOf('?');
  if (qIdx !== -1) {
    cleanPath = cleanPath.slice(0, qIdx) || '/';
  }

  const hashIdx = cleanPath.indexOf('#');
  if (hashIdx !== -1) {
    cleanPath = cleanPath.slice(0, hashIdx) || '/';
  }

  if (cleanPath.length > 1 && cleanPath.endsWith('/')) {
    cleanPath = cleanPath.replace(/\/+$/, '') || '/';
  }

  return cleanPath;
}

/**
 * Single source of truth for which public navigation link is active across
 * desktop nav, mobile drawer, and footer quick links.
 */
export function getActiveNavKey(pathname: string): ActivePublicRoute {
  const cleanPath = normalizePathname(pathname);

  if (cleanPath === '/admin' || cleanPath.startsWith('/admin/')) {
    return 'admin';
  }

  if (cleanPath === '/account' || cleanPath.startsWith('/account/')) {
    return 'my_kist';
  }

  if (
    cleanPath === '/shop' ||
    cleanPath.startsWith('/shop/') ||
    cleanPath === '/product' ||
    cleanPath.startsWith('/product/')
  ) {
    return 'shop';
  }

  if (cleanPath === '/calculator' || cleanPath.startsWith('/calculator/')) {
    return 'calculator';
  }

  if (
    cleanPath === '/support' ||
    cleanPath.startsWith('/support/') ||
    cleanPath === '/privacy' ||
    cleanPath.startsWith('/privacy/') ||
    cleanPath === '/terms' ||
    cleanPath.startsWith('/terms/')
  ) {
    return 'support';
  }

  return 'shop';
}

/**
 * Header "Apply Now" target:
 * - Signed-in customers go straight to /shop to pick a product and apply.
 * - Visitors already on /account go to /shop to browse products.
 * - All other guests are directed to /account (customer sign-in / registration).
 */
export function getHeaderApplyHref(
  userRole?: UserRole | null,
  pathname?: string
): string {
  if (userRole === 'customer') {
    return '/shop';
  }
  const cleanPath = normalizePathname(pathname || '/');
  if (cleanPath === '/account' || cleanPath.startsWith('/account/')) {
    return '/shop';
  }
  return '/account';
}
