import type { BannerFocalPoint, HomepageBanner, InstallmentPlanOption, PaymentAccountConfig } from '../types/store';

export type SettingsTabId = 'shop' | 'plans' | 'payments' | 'banners';

export interface SettingsTabMeta {
  id: SettingsTabId;
  label: string;
  hash: `#${SettingsTabId}`;
}

export const SETTINGS_TABS: readonly SettingsTabMeta[] = [
  { id: 'shop', label: 'Shop Info', hash: '#shop' },
  { id: 'plans', label: 'Installment Defaults & Plans', hash: '#plans' },
  { id: 'payments', label: 'Payment Accounts', hash: '#payments' },
  { id: 'banners', label: 'Homepage Banners', hash: '#banners' },
] as const;

/**
 * Resolves a URL hash (e.g. "#plans", "banners") to a valid Settings tab ID.
 * Unknown or empty hashes always default to the first tab ("shop").
 */
export function resolveSettingsTabFromHash(hash: string | null | undefined): SettingsTabId {
  const cleaned = (hash || '').trim().replace(/^#/, '').toLowerCase();
  if (cleaned === 'plans' || cleaned === 'payments' || cleaned === 'banners' || cleaned === 'shop') {
    return cleaned;
  }
  return 'shop';
}

/**
 * Computes the next tab index for roving-tabindex keyboard navigation.
 * Supports ArrowRight, ArrowLeft, Home, and End.
 */
export function getNextSettingsTabIndex(
  currentIndex: number,
  key: string,
  total: number
): number | null {
  if (total <= 0) return null;
  if (key === 'ArrowRight') return (currentIndex + 1) % total;
  if (key === 'ArrowLeft') return (currentIndex - 1 + total) % total;
  if (key === 'Home') return 0;
  if (key === 'End') return total - 1;
  return null;
}

function stableNormalize(value: unknown): unknown {
  if (value === undefined || value === null) return '';
  if (typeof value === 'number') return Number.isFinite(value) ? value : 0;
  if (typeof value === 'string') return value.trim();
  if (typeof value === 'boolean') return value;
  if (Array.isArray(value)) return value.map(stableNormalize);
  if (typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const key of Object.keys(value as Record<string, unknown>).sort()) {
      out[key] = stableNormalize((value as Record<string, unknown>)[key]);
    }
    return out;
  }
  return value;
}

/**
 * Deterministic deep equality check for unsaved-changes detection on Settings tabs.
 */
export function hasUnsavedChanges<T>(current: T, saved: T): boolean {
  return JSON.stringify(stableNormalize(current)) !== JSON.stringify(stableNormalize(saved));
}

/**
 * Masks an account number or IBAN so only the last 4 characters remain visible.
 * Example: "03001235678" -> "****5678", "PK36MEZN00012345678" -> "****5678".
 */
export function maskAccountNumber(value: string | null | undefined): string {
  const cleaned = (value || '').replace(/\s+/g, '');
  if (!cleaned) return 'Not set';
  if (cleaned.length <= 4) return '****';
  return `****${cleaned.slice(-4)}`;
}

/**
 * Returns a Set of row indices (in the sorted plans array) where a longer duration plan
 * has a strictly lower markup percentage than the preceding shorter duration plan.
 */
export function findInvertedMarkupPlanIndices(plans: readonly InstallmentPlanOption[]): Set<number> {
  const indexed = plans
    .map((p, origIdx) => ({ plan: p, origIdx }))
    .sort((a, b) => a.plan.months - b.plan.months);

  const warned = new Set<number>();
  let maxMarkupSoFar = -Infinity;
  let prevMonths = -Infinity;

  for (const item of indexed) {
    if (!item.plan.isActive) continue;
    if (item.plan.months > prevMonths && item.plan.markupPercent < maxMarkupSoFar) {
      warned.add(item.origIdx);
    }
    if (item.plan.markupPercent > maxMarkupSoFar) {
      maxMarkupSoFar = item.plan.markupPercent;
    }
    prevMonths = item.plan.months;
  }
  return warned;
}

export type FocalGridKey =
  | 'top-left'
  | 'top'
  | 'top-right'
  | 'left'
  | 'center'
  | 'right'
  | 'bottom-left'
  | 'bottom'
  | 'bottom-right';

export interface FocalGridOption {
  key: FocalGridKey;
  label: string;
  stored: BannerFocalPoint;
}

/**
 * 3x3 visual focal-point picker mapped strictly to existing stored BannerFocalPoint values
 * so no database schema or API contract changes are required.
 */
export const FOCAL_GRID_OPTIONS: readonly FocalGridOption[] = [
  { key: 'top-left', label: 'Top left', stored: 'top' },
  { key: 'top', label: 'Top center', stored: 'top' },
  { key: 'top-right', label: 'Top right', stored: 'top' },
  { key: 'left', label: 'Middle left', stored: 'left' },
  { key: 'center', label: 'Center', stored: 'center' },
  { key: 'right', label: 'Middle right', stored: 'right' },
  { key: 'bottom-left', label: 'Bottom left', stored: 'bottom' },
  { key: 'bottom', label: 'Bottom center', stored: 'bottom' },
  { key: 'bottom-right', label: 'Bottom right', stored: 'bottom' },
] as const;

export function getPaymentMethodBadgeLabel(method: PaymentAccountConfig['method']): string {
  if (method === 'Bank Transfer') return 'Bank';
  return method;
}

export function normalizeBannerSnapshot(banners: readonly HomepageBanner[]): Array<Record<string, unknown>> {
  return banners.map((b, idx) => ({
    id: b.id,
    publicId: b.publicId || '',
    headline: b.headline || '',
    subtitle: b.subtitle || '',
    buttonText: b.buttonText || '',
    buttonLink: b.buttonLink || '',
    altText: b.altText || '',
    order: idx + 1,
    isActive: Boolean(b.isActive),
    focalPointDesktop: b.focalPointDesktop || 'center',
    focalPointMobile: b.focalPointMobile || 'center',
  }));
}
