import type {
  CalculatedTerms,
  ExtractStatus,
  ExtractedPlanRow,
  ExtractedProductItem,
  InstallmentKist,
  InstallmentPlanOption,
  PlanAdvanceMode,
  PlanMode,
  Product,
  ProductImage,
  ProductMinAdvance,
  ShopSettings,
} from '../types/store';

export interface DerivedFixedPlan {
  months: number;
  advance: number;
  financed: number;
  totalPayable: number;
  kist: number;
  lastKist: number;
  markup: number;
  markupPercent: number;
  grandTotal: number;
}

export interface ResolvedProductPlan extends InstallmentPlanOption {
  mode: PlanMode;
  advanceMode: PlanAdvanceMode;
  advance: number;
  kist: number;
  lastKist: number;
  totalPayable: number;
  financed: number;
  markup: number;
  grandTotal: number;
}

export function formatRs(amount: number): string {
  const safe = Math.round(Number.isFinite(amount) ? amount : 0);
  return `Rs. ${safe.toLocaleString('en-PK')}`;
}

export function formatDatePK(isoOrDate: string | Date): string {
  const d = typeof isoOrDate === 'string' ? new Date(isoOrDate) : isoOrDate;
  if (Number.isNaN(d.getTime())) return '—';
  return new Intl.DateTimeFormat('en-PK', {
    timeZone: 'Asia/Karachi',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  }).format(d);
}

export function maskCNIC(cnic?: string): string {
  const digits = (cnic || '').replace(/\D/g, '');
  if (digits.length < 13) return '*****-*******-*';
  return `${digits.slice(0, 5)}-*******-${digits.slice(-1)}`;
}

export function maskPhone(phone?: string): string {
  const digits = (phone || '').replace(/\D/g, '');
  if (digits.length < 7) return '***-****';
  return `${digits.slice(0, 4)}-***-${digits.slice(-3)}`;
}

export function formatCnicDisplay(cnic?: string): string {
  const d = (cnic || '').replace(/\D/g, '').slice(0, 13);
  if (d.length <= 5) return d;
  if (d.length <= 12) return `${d.slice(0, 5)}-${d.slice(5)}`;
  return `${d.slice(0, 5)}-${d.slice(5, 12)}-${d.slice(12)}`;
}

export function roundUpToNearest10(value: number): number {
  return Math.ceil(value / 10) * 10;
}

export function getEffectiveMinAdvance(
  cashPrice: number,
  product?: Pick<Product, 'minAdvance' | 'minAdvancePercent'> | null,
  settings?: Pick<ShopSettings, 'minAdvancePercent'> | null
): number {
  const cleanCash = Math.max(1000, Math.round(cashPrice));
  const maxAllowed = Math.max(0, cleanCash - 1000);

  if (product?.minAdvance && Number.isFinite(product.minAdvance.value)) {
    if (product.minAdvance.type === 'fixed') {
      return Math.min(maxAllowed, Math.max(0, Math.round(product.minAdvance.value)));
    }
    const pct = Math.min(100, Math.max(0, product.minAdvance.value));
    return Math.min(maxAllowed, Math.max(0, Math.round((cleanCash * pct) / 100)));
  }

  const fallbackPct = product?.minAdvancePercent ?? settings?.minAdvancePercent ?? 20;
  return Math.min(maxAllowed, Math.max(0, Math.round((cleanCash * fallbackPct) / 100)));
}

function computeRoundedKistSplit(totalPayable: number, months: number): { kist: number; lastKist: number } {
  const cleanMonths = Math.max(1, Math.round(months));
  if (cleanMonths === 1) {
    return { kist: totalPayable, lastKist: totalPayable };
  }
  let kist = roundUpToNearest10(totalPayable / cleanMonths);
  if (kist * (cleanMonths - 1) >= totalPayable) {
    kist = Math.floor(totalPayable / cleanMonths / 10) * 10;
  }
  const lastKist = totalPayable - kist * (cleanMonths - 1);
  return { kist, lastKist };
}

/**
 * Derive all numbers for a fixed-price plan entered by the shop owner.
 * Never trusts client-computed markup or totals — always recalculates and rejects invalid plans
 * where totalPayable < financed (e.g. kist * months < financed).
 */
export function deriveFixedPlanValues(input: {
  cashPrice: number;
  advance: number;
  months: number;
  kist?: number | null;
  totalPayable?: number | null;
  lastKist?: number | null;
}): DerivedFixedPlan {
  const cleanCash = Math.round(input.cashPrice);
  if (!Number.isFinite(cleanCash) || cleanCash <= 0) {
    throw new Error('Cash price must be greater than zero.');
  }
  const cleanMonths = Math.round(input.months);
  if (!Number.isInteger(cleanMonths) || cleanMonths < 1 || cleanMonths > 36) {
    throw new Error('Installment duration must be a whole number from 1 to 36 months.');
  }
  const advance = Math.round(input.advance);
  if (!Number.isFinite(advance) || advance < 0 || advance >= cleanCash) {
    throw new Error('Advance must be non-negative and less than the cash price.');
  }

  const financed = cleanCash - advance;
  const hasKist = typeof input.kist === 'number' && Number.isFinite(input.kist) && input.kist > 0;
  const hasTotal = typeof input.totalPayable === 'number' && Number.isFinite(input.totalPayable) && input.totalPayable > 0;
  const hasLastKist = typeof input.lastKist === 'number' && Number.isFinite(input.lastKist) && input.lastKist >= 0;

  if (!hasKist && !hasTotal) {
    throw new Error('Fixed installment plan requires a monthly kist or total payable amount.');
  }

  let kist = 0;
  let lastKist = 0;
  let totalPayable = 0;

  if (hasKist && hasLastKist) {
    kist = Math.round(input.kist as number);
    lastKist = Math.round(input.lastKist as number);
    totalPayable = cleanMonths === 1 ? lastKist : kist * (cleanMonths - 1) + lastKist;
  } else if (hasKist && hasTotal) {
    kist = Math.round(input.kist as number);
    totalPayable = Math.round(input.totalPayable as number);
    lastKist = cleanMonths === 1 ? totalPayable : totalPayable - kist * (cleanMonths - 1);
    if (lastKist < 0) {
      throw new Error('Total payable cannot be smaller than kist multiplied by (months - 1).');
    }
  } else if (hasKist) {
    kist = Math.round(input.kist as number);
    totalPayable = kist * cleanMonths;
    lastKist = kist;
  } else {
    totalPayable = Math.round(input.totalPayable as number);
    const split = computeRoundedKistSplit(totalPayable, cleanMonths);
    kist = split.kist;
    lastKist = split.lastKist;
  }

  if (totalPayable < financed) {
    throw new Error(
      `Invalid plan for ${cleanMonths}m: total payable (${totalPayable}) is less than financed amount (${financed}).`
    );
  }

  const markup = totalPayable - financed;
  const markupPercent = Number(((markup / financed) * 100).toFixed(2));
  const grandTotal = advance + totalPayable;

  return {
    months: cleanMonths,
    advance,
    financed,
    totalPayable,
    kist,
    lastKist,
    markup,
    markupPercent,
    grandTotal,
  };
}

export function validatePlanOption(
  cashPrice: number,
  plan: InstallmentPlanOption,
  defaultAdvance = 0
): { ok: true; normalized: InstallmentPlanOption; derived: DerivedFixedPlan } | { ok: false; error: string } {
  const cleanMonths = Math.round(plan.months);
  if (!Number.isInteger(cleanMonths) || cleanMonths < 1 || cleanMonths > 36) {
    return { ok: false, error: 'Months must be a whole number from 1 to 36.' };
  }
  const mode: PlanMode = plan.mode === 'fixed' ? 'fixed' : 'percent';
  const advanceMode: PlanAdvanceMode = plan.advanceMode === 'fixed' ? 'fixed' : 'flexible';
  const effectiveAdvance =
    typeof plan.advance === 'number' && Number.isFinite(plan.advance)
      ? Math.round(plan.advance)
      : Math.round(defaultAdvance);

  if (!Number.isFinite(effectiveAdvance) || effectiveAdvance < 0 || effectiveAdvance >= cashPrice) {
    return { ok: false, error: `${cleanMonths}m plan: advance must be less than cash price.` };
  }

  if (mode === 'fixed') {
    try {
      const derived = deriveFixedPlanValues({
        cashPrice,
        advance: effectiveAdvance,
        months: cleanMonths,
        kist: plan.kist,
        totalPayable: plan.totalPayable,
        lastKist: plan.lastKist,
      });
      return {
        ok: true,
        derived,
        normalized: {
          months: cleanMonths,
          mode: 'fixed',
          advanceMode,
          advance: derived.advance,
          kist: derived.kist,
          lastKist: derived.lastKist,
          totalPayable: derived.totalPayable,
          markupPercent: derived.markupPercent,
          isActive: plan.isActive,
          note: plan.note?.trim() || undefined,
        },
      };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : 'Invalid fixed plan values.' };
    }
  }

  if (!Number.isFinite(plan.markupPercent) || plan.markupPercent < 0 || plan.markupPercent > 100) {
    return { ok: false, error: `${cleanMonths}m plan: markup percent must be between 0 and 100.` };
  }

  const pct = Number(plan.markupPercent.toFixed(2));
  const financed = cashPrice - effectiveAdvance;
  const markup = Math.round((financed * pct) / 100);
  const totalPayable = financed + markup;
  const split = computeRoundedKistSplit(totalPayable, cleanMonths);
  return {
    ok: true,
    derived: {
      months: cleanMonths,
      advance: effectiveAdvance,
      financed,
      totalPayable,
      kist: split.kist,
      lastKist: split.lastKist,
      markup,
      markupPercent: pct,
      grandTotal: effectiveAdvance + totalPayable,
    },
    normalized: {
      months: cleanMonths,
      mode: 'percent',
      advanceMode,
      advance: advanceMode === 'fixed' || typeof plan.advance === 'number' ? effectiveAdvance : undefined,
      markupPercent: pct,
      isActive: plan.isActive,
      note: plan.note?.trim() || undefined,
    },
  };
}

export function getProductPlans(
  product: Pick<Product, 'customPlans'>,
  settings: Pick<ShopSettings, 'plans'>,
  categoryMaxMonths?: number
): InstallmentPlanOption[] {
  if (product.customPlans && product.customPlans.length > 0) {
    return product.customPlans
      .filter((p) => p.isActive)
      .sort((a, b) => a.months - b.months);
  }
  return settings.plans
    .filter((p) => p.isActive)
    .filter((p) => (categoryMaxMonths ? p.months <= categoryMaxMonths : true))
    .sort((a, b) => a.months - b.months);
}

/**
 * Returns every active plan for a product normalized into a single common shape
 * (works identically for percentage-based plans and fixed-price shop plans).
 */
export function getPlansForProduct(
  product: Pick<Product, 'cashPrice' | 'customPlans' | 'minAdvance' | 'minAdvancePercent' | 'installmentAvailable'>,
  settings: Pick<ShopSettings, 'plans' | 'minAdvancePercent'>,
  categoryMaxMonths?: number
): ResolvedProductPlan[] {
  if (!product.installmentAvailable) return [];
  const rawPlans = getProductPlans(product, settings, categoryMaxMonths);
  const minPct = product.minAdvancePercent ?? settings.minAdvancePercent;
  const minAdv = getEffectiveMinAdvance(product.cashPrice, product, settings);

  const resolved: ResolvedProductPlan[] = [];
  for (const plan of rawPlans) {
    try {
      const advInput =
        plan.advanceMode === 'fixed' && typeof plan.advance === 'number'
          ? plan.advance
          : typeof plan.advance === 'number'
          ? plan.advance
          : minAdv;
      const calc = calculateInstallment(
        product.cashPrice,
        advInput,
        plan,
        minPct,
        product.minAdvance
      );
      resolved.push({
        ...plan,
        mode: calc.mode ?? (plan.mode === 'fixed' ? 'fixed' : 'percent'),
        advanceMode: calc.advanceMode ?? (plan.advanceMode === 'fixed' ? 'fixed' : 'flexible'),
        advance: calc.advance,
        kist: calc.kist,
        lastKist: calc.lastKist,
        totalPayable: calc.totalPayable,
        financed: calc.financed,
        markup: calc.markup,
        markupPercent: calc.markupPercent,
        grandTotal: calc.grandTotal,
        note: plan.note,
      });
    } catch {
      // Skip invalid plan rows safely
    }
  }
  return resolved;
}

/**
 * Exact RPD Section 6.3 + Flexible Fixed/Percent Calculation Rules.
 * Accepts either legacy positional args `(cashPrice, advance, months, markupPercent, ...)`
 * or a plan object `(cashPrice, advance, plan, minAdvancePercent?, minAdvanceOverride?)`.
 */
export function calculateInstallment(
  cashPrice: number,
  advanceInput: number,
  months: number,
  markupPercent: number,
  minAdvancePercent?: number,
  minAdvanceOverride?: ProductMinAdvance
): CalculatedTerms;
export function calculateInstallment(
  cashPrice: number,
  advanceInput: number,
  plan: InstallmentPlanOption,
  minAdvancePercent?: number,
  minAdvanceOverride?: ProductMinAdvance
): CalculatedTerms;
export function calculateInstallment(
  cashPrice: number,
  advanceInput: number,
  planOrMonths: number | InstallmentPlanOption,
  markupOrMinPct = 20,
  minAdvanceOrOverride: number | ProductMinAdvance = 20,
  maybeMinAdvanceOverride?: ProductMinAdvance
): CalculatedTerms {
  const isPlanObject = typeof planOrMonths === 'object' && planOrMonths !== null;
  const plan: InstallmentPlanOption =
    typeof planOrMonths === 'number'
      ? {
          months: planOrMonths,
          mode: 'percent',
          advanceMode: 'flexible',
          markupPercent: markupOrMinPct,
          isActive: true,
        }
      : planOrMonths;
  const minAdvancePercent = isPlanObject
    ? markupOrMinPct
    : typeof minAdvanceOrOverride === 'number'
    ? minAdvanceOrOverride
    : 20;
  const minAdvanceOverride = isPlanObject
    ? typeof minAdvanceOrOverride === 'object'
      ? minAdvanceOrOverride
      : maybeMinAdvanceOverride
    : maybeMinAdvanceOverride;

  const cleanCash = Math.max(1000, Math.round(cashPrice));
  const maxAdvanceCap = Math.max(0, cleanCash - 1000);
  const minAdvance = minAdvanceOverride
    ? minAdvanceOverride.type === 'fixed'
      ? Math.min(maxAdvanceCap, Math.max(0, Math.round(minAdvanceOverride.value)))
      : Math.min(maxAdvanceCap, Math.max(0, Math.round((cleanCash * minAdvanceOverride.value) / 100)))
    : Math.min(maxAdvanceCap, Math.max(0, Math.round((cleanCash * minAdvancePercent) / 100)));
  const maxAdvance = Math.max(minAdvance, maxAdvanceCap);

  const cleanMonths = Math.max(1, Math.round(plan.months));
  const mode: PlanMode = plan.mode === 'fixed' ? 'fixed' : 'percent';
  const advanceMode: PlanAdvanceMode = plan.advanceMode === 'fixed' ? 'fixed' : 'flexible';

  if (mode === 'fixed') {
    const baseAdvance =
      typeof plan.advance === 'number' && Number.isFinite(plan.advance)
        ? Math.min(maxAdvanceCap, Math.max(0, Math.round(plan.advance)))
        : minAdvance;

    const derived = deriveFixedPlanValues({
      cashPrice: cleanCash,
      advance: baseAdvance,
      months: cleanMonths,
      kist: plan.kist,
      totalPayable: plan.totalPayable,
      lastKist: plan.lastKist,
    });

    if (advanceMode === 'fixed') {
      return {
        cashPrice: cleanCash,
        advance: derived.advance,
        advancePercent: Math.round((derived.advance / cleanCash) * 100),
        months: cleanMonths,
        markupPercent: derived.markupPercent,
        financed: derived.financed,
        markup: derived.markup,
        totalPayable: derived.totalPayable,
        kist: derived.kist,
        lastKist: derived.lastKist,
        grandTotal: derived.grandTotal,
        mode: 'fixed',
        advanceMode: 'fixed',
        note: plan.note,
      };
    }

    // Flexible advance on fixed plan: clamp customer choice; if matching baseAdvance keep exact fixed kist/lastKist,
    // otherwise apply derived markupPercent to the new financed amount.
    const effectiveMin = Math.min(minAdvance, baseAdvance);
    const flexMax = Math.max(effectiveMin, maxAdvanceCap);
    const chosenAdvance = Math.min(flexMax, Math.max(effectiveMin, Math.round(advanceInput)));

    if (chosenAdvance === baseAdvance) {
      return {
        cashPrice: cleanCash,
        advance: derived.advance,
        advancePercent: Math.round((derived.advance / cleanCash) * 100),
        months: cleanMonths,
        markupPercent: derived.markupPercent,
        financed: derived.financed,
        markup: derived.markup,
        totalPayable: derived.totalPayable,
        kist: derived.kist,
        lastKist: derived.lastKist,
        grandTotal: derived.grandTotal,
        mode: 'fixed',
        advanceMode: 'flexible',
        note: plan.note,
      };
    }

    const financed = Math.max(0, cleanCash - chosenAdvance);
    const markup = Math.round((financed * derived.markupPercent) / 100);
    const totalPayable = financed + markup;
    const split = computeRoundedKistSplit(totalPayable, cleanMonths);
    return {
      cashPrice: cleanCash,
      advance: chosenAdvance,
      advancePercent: Math.round((chosenAdvance / cleanCash) * 100),
      months: cleanMonths,
      markupPercent: derived.markupPercent,
      financed,
      markup,
      totalPayable,
      kist: split.kist,
      lastKist: split.lastKist,
      grandTotal: chosenAdvance + totalPayable,
      mode: 'fixed',
      advanceMode: 'flexible',
      note: plan.note,
    };
  }

  // Percentage mode
  const fixedAdv =
    advanceMode === 'fixed' && typeof plan.advance === 'number' && Number.isFinite(plan.advance)
      ? Math.min(maxAdvanceCap, Math.max(0, Math.round(plan.advance)))
      : null;

  const advance =
    fixedAdv !== null ? fixedAdv : Math.min(maxAdvance, Math.max(minAdvance, Math.round(advanceInput)));
  const financed = Math.max(0, cleanCash - advance);
  const markup = Math.round((financed * plan.markupPercent) / 100);
  const totalPayable = financed + markup;
  const split = computeRoundedKistSplit(totalPayable, cleanMonths);

  return {
    cashPrice: cleanCash,
    advance,
    advancePercent: Math.round((advance / cleanCash) * 100),
    months: cleanMonths,
    markupPercent: plan.markupPercent,
    financed,
    markup,
    totalPayable,
    kist: split.kist,
    lastKist: split.lastKist,
    grandTotal: advance + totalPayable,
    mode: 'percent',
    advanceMode,
    note: plan.note,
  };
}

export function calculateMarkupPercentFromKist(
  cashPrice: number,
  advance: number,
  months: number,
  desiredKist: number
): number {
  const financed = Math.max(0, Math.round(cashPrice) - Math.round(advance));
  if (financed <= 0 || months <= 0 || desiredKist <= 0) return 0;
  const targetTotal = Math.round(desiredKist) * Math.round(months);
  const markupNeeded = Math.max(0, targetTotal - financed);
  const pct = Number(((markupNeeded / financed) * 100).toFixed(2));
  return Math.min(100, Math.max(0, pct));
}

export function getLowestMonthlyPlan(
  product: Product,
  settings: ShopSettings,
  categoryMaxMonths?: number
): CalculatedTerms | null {
  if (!product.installmentAvailable) return null;
  const resolved = getPlansForProduct(product, settings, categoryMaxMonths);
  if (resolved.length === 0) return null;
  const minPct = product.minAdvancePercent ?? settings.minAdvancePercent;
  const minAdvance = getEffectiveMinAdvance(product.cashPrice, product, settings);
  let best: CalculatedTerms | null = null;
  for (const plan of resolved) {
    try {
      const adv =
        plan.advanceMode === 'fixed'
          ? plan.advance
          : typeof plan.advance === 'number' && plan.mode === 'fixed'
          ? plan.advance
          : minAdvance;
      const calc = calculateInstallment(
        product.cashPrice,
        adv,
        plan,
        minPct,
        product.minAdvance
      );
      if (!best || calc.kist < best.kist) {
        best = calc;
      }
    } catch {
      // Skip invalid plan
    }
  }
  return best;
}

// ===== Shared Extraction Cross-Check & CSV Helpers (Part 3) =====

export function normalizeDigitsText(raw: string): string {
  const map: Record<string, string> = {
    '۰': '0',
    '۱': '1',
    '۲': '2',
    '۳': '3',
    '۴': '4',
    '۵': '5',
    '۶': '6',
    '۷': '7',
    '۸': '8',
    '۹': '9',
    '٠': '0',
    '١': '1',
    '٢': '2',
    '٣': '3',
    '٤': '4',
    '٥': '5',
    '٦': '6',
    '٧': '7',
    '٨': '8',
    '٩': '9',
  };
  return raw.replace(/[۰-۹٠-٩]/g, (ch) => map[ch] || ch);
}

export function computeNameSimilarity(a: string, b: string): number {
  const tok = (s: string) =>
    new Set(
      s
        .toLowerCase()
        .replace(/[^a-z0-9\s]/g, ' ')
        .split(/\s+/)
        .filter((w) => w.length >= 2)
    );
  const ta = tok(a);
  const tb = tok(b);
  if (ta.size === 0 || tb.size === 0) return 0;
  let overlap = 0;
  for (const w of ta) {
    if (tb.has(w)) overlap++;
  }
  return overlap / Math.max(ta.size, tb.size);
}

export interface RawExtractedPlanInput {
  months?: number | null;
  advance?: number | null;
  kist?: number | null;
  totalPayable?: number | null;
  markupPercent?: number | null;
  note?: string | null;
}

export interface RawExtractedProductInput {
  productName?: string | null;
  brand?: string | null;
  model?: string | null;
  categoryGuess?: string | null;
  cashPrice?: number | null;
  advance?: number | null;
  plans?: RawExtractedPlanInput[];
  confidence?: number;
  unreadableFields?: string[];
}

export function crossCheckExtractedItem(
  raw: RawExtractedProductInput,
  idx: number,
  products: Product[],
  existingCashPrice?: number,
  existingProductName?: string
): ExtractedProductItem {
  const productName = (raw.productName || '').trim() || `Extracted Item ${idx + 1}`;
  const brand = (raw.brand || '').trim();
  const model = (raw.model || '').trim();
  const cashPrice =
    typeof raw.cashPrice === 'number' && Number.isFinite(raw.cashPrice) && raw.cashPrice > 0
      ? Math.round(raw.cashPrice)
      : null;
  const itemAdvance =
    typeof raw.advance === 'number' && Number.isFinite(raw.advance) && raw.advance >= 0
      ? Math.round(raw.advance)
      : null;
  const confidence =
    typeof raw.confidence === 'number' && Number.isFinite(raw.confidence)
      ? Math.min(1, Math.max(0, raw.confidence))
      : 0.75;
  const unreadableFields = Array.isArray(raw.unreadableFields)
    ? raw.unreadableFields.map((s) => String(s)).filter(Boolean)
    : [];

  // Match against existing catalogue
  let bestMatch: { product: Product; score: number } | null = null;
  const searchName = `${brand} ${productName} ${model}`.trim();
  for (const p of products) {
    const score = computeNameSimilarity(searchName, `${p.brand} ${p.name}`);
    if (!bestMatch || score > bestMatch.score) {
      bestMatch = { product: p, score };
    }
  }
  const matched = bestMatch && bestMatch.score >= 0.35 ? bestMatch : null;

  const itemReasons: string[] = [];
  let itemStatus: ExtractStatus = 'OK';

  if (cashPrice === null) {
    itemStatus = 'Problem';
    itemReasons.push('Cash price is missing or unreadable.');
  } else if (existingCashPrice && existingCashPrice > 0) {
    if (cashPrice < existingCashPrice * 0.3 || cashPrice > existingCashPrice * 3) {
      itemStatus = 'Check';
      itemReasons.push(
        `Extracted cash price (${formatRs(cashPrice)}) differs sharply (>3x / <0.3x) from current price (${formatRs(existingCashPrice)}).`
      );
    }
  } else if (matched && matched.product.cashPrice > 0) {
    if (cashPrice < matched.product.cashPrice * 0.3 || cashPrice > matched.product.cashPrice * 3) {
      itemStatus = 'Check';
      itemReasons.push(
        `Price differs >3x from ${matched.product.name} (${formatRs(matched.product.cashPrice)}).`
      );
    }
  }

  if (unreadableFields.length > 0) {
    if (itemStatus === 'OK') itemStatus = 'Check';
    itemReasons.push(`Unreadable fields: ${unreadableFields.join(', ')}.`);
  }
  if (confidence < 0.65) {
    if (itemStatus === 'OK') itemStatus = 'Check';
    itemReasons.push(`Low OCR confidence (${Math.round(confidence * 100)}%).`);
  }

  const refCash = cashPrice ?? existingCashPrice ?? 0;
  const checkedPlans: ExtractedPlanRow[] = (raw.plans || []).map((pl) => {
    const months =
      typeof pl.months === 'number' && Number.isFinite(pl.months) ? Math.round(pl.months) : null;
    const adv =
      typeof pl.advance === 'number' && Number.isFinite(pl.advance) && pl.advance >= 0
        ? Math.round(pl.advance)
        : itemAdvance;
    const kist =
      typeof pl.kist === 'number' && Number.isFinite(pl.kist) && pl.kist > 0
        ? Math.round(pl.kist)
        : null;
    const totalPayable =
      typeof pl.totalPayable === 'number' && Number.isFinite(pl.totalPayable) && pl.totalPayable > 0
        ? Math.round(pl.totalPayable)
        : null;
    const markupPercent =
      typeof pl.markupPercent === 'number' && Number.isFinite(pl.markupPercent) && pl.markupPercent >= 0
        ? Number(pl.markupPercent.toFixed(2))
        : null;

    const reasons: string[] = [];
    let status: ExtractStatus = 'OK';
    let derivedMarkupPercent: number | null = markupPercent;
    let lastKist: number | null = kist;
    let resolvedTotal = totalPayable;

    if (months === null || !Number.isInteger(months) || months < 1 || months > 36) {
      status = 'Problem';
      reasons.push('Months must be between 1 and 36.');
    }

    if (kist === null && totalPayable === null && markupPercent === null) {
      status = 'Problem';
      reasons.push('Missing kist, total payable, and markup %.');
    }

    if (months !== null && months >= 1 && months <= 36) {
      if (kist !== null && totalPayable !== null) {
        const productKist = kist * months;
        const diff = Math.abs(productKist - totalPayable);
        if (diff > 10 * months) {
          status = 'Problem';
          reasons.push(
            `kist × months (${productKist.toLocaleString('en-PK')}) does not match total payable (${totalPayable.toLocaleString('en-PK')}).`
          );
        }
        lastKist = months === 1 ? totalPayable : totalPayable - kist * (months - 1);
      } else if (kist !== null) {
        resolvedTotal = kist * months;
        lastKist = kist;
      }

      if (refCash > 0 && adv !== null && adv >= refCash) {
        status = 'Problem';
        reasons.push('Advance is greater than or equal to cash price.');
      } else if (refCash > 0 && resolvedTotal !== null) {
        const effAdv = adv ?? 0;
        const financed = refCash - effAdv;
        if (resolvedTotal < financed) {
          status = 'Problem';
          reasons.push(
            `Total payable (${formatRs(resolvedTotal)}) is less than financed amount (${formatRs(financed)}).`
          );
        } else if (financed > 0) {
          derivedMarkupPercent = Number((((resolvedTotal - financed) / financed) * 100).toFixed(2));
          if (derivedMarkupPercent > 60 && status === 'OK') {
            status = 'Check';
            reasons.push(`High derived markup (${derivedMarkupPercent}%).`);
          }
        }
      }
    }

    if (status === 'Problem') itemStatus = 'Problem';
    else if (status === 'Check' && itemStatus === 'OK') itemStatus = 'Check';

    return {
      months,
      advance: adv,
      kist,
      totalPayable: resolvedTotal,
      markupPercent,
      derivedMarkupPercent,
      lastKist,
      note: (pl.note || '').trim(),
      status,
      reasons,
    };
  });

  if (existingProductName && existingCashPrice) {
    // Also score against editing product
    const editSim = computeNameSimilarity(searchName, existingProductName);
    if (editSim > (matched?.score || 0)) {
      return {
        id: `ext-${idx}-${Date.now().toString(36)}`,
        selected: itemStatus !== 'Problem',
        productName,
        brand,
        model,
        categoryGuess: (raw.categoryGuess || '').trim() || 'home-appliances',
        cashPrice,
        advance: itemAdvance,
        plans: checkedPlans,
        confidence,
        unreadableFields,
        status: itemStatus,
        reasons: itemReasons,
        similarityScore: editSim,
        applyAction: 'update_existing',
      };
    }
  }

  return {
    id: `ext-${idx}-${Date.now().toString(36)}`,
    selected: itemStatus !== 'Problem',
    productName,
    brand,
    model,
    categoryGuess: (raw.categoryGuess || '').trim() || matched?.product.categorySlug || 'home-appliances',
    cashPrice,
    advance: itemAdvance,
    plans: checkedPlans,
    confidence,
    unreadableFields,
    status: itemStatus,
    reasons: itemReasons,
    matchedProductId: matched?.product.id,
    matchedProductName: matched?.product.name,
    similarityScore: matched?.score ?? 0,
    oldCashPrice: matched?.product.cashPrice,
    oldPlans: matched?.product.customPlans,
    applyAction: matched ? 'update_existing' : 'create_draft',
  };
}

/**
 * Parses CSV with columns: name,cashPrice,advance,months,kist,totalPayable,note
 * Works 100% offline/without AI and applies full cross-checking rules.
 */
export function parsePlanCsvText(
  csvText: string,
  products: Product[],
  existingCashPrice?: number,
  existingProductName?: string
): { items: ExtractedProductItem[]; warnings: string[] } {
  const lines = normalizeDigitsText(csvText)
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  if (lines.length === 0) {
    return { items: [], warnings: ['CSV is empty.'] };
  }

  const splitCsvLine = (line: string): string[] => {
    const result: string[] = [];
    let current = '';
    let inQuotes = false;
    for (let i = 0; i < line.length; i++) {
      const ch = line[i];
      if (ch === '"') {
        if (inQuotes && line[i + 1] === '"') {
          current += '"';
          i++;
        } else {
          inQuotes = !inQuotes;
        }
      } else if ((ch === ',' || ch === '\t') && !inQuotes) {
        result.push(current.trim());
        current = '';
      } else {
        current += ch;
      }
    }
    result.push(current.trim());
    return result;
  };

  const firstCells = splitCsvLine(lines[0]).map((c) => c.toLowerCase().replace(/\s+/g, ''));
  const hasHeader = firstCells.some((c) => c.includes('months') || c.includes('kist') || c.includes('cashprice'));
  const dataLines = hasHeader ? lines.slice(1) : lines;

  const grouped = new Map<string, RawExtractedProductInput>();
  const warnings: string[] = [];

  const parseNum = (s?: string): number | null => {
    if (!s) return null;
    const cleaned = s.replace(/rs\.?|\/-|pkr|,/gi, '').trim();
    if (!cleaned) return null;
    const n = Number(cleaned);
    return Number.isFinite(n) ? n : null;
  };

  dataLines.forEach((line, rowIdx) => {
    const cells = splitCsvLine(line);
    if (cells.length < 4) {
      warnings.push(`Row ${rowIdx + 1}: expected at least 4 columns (name, cashPrice, advance, months, kist).`);
      return;
    }
    const name = (cells[0] || existingProductName || 'Imported Product').trim();
    const cashPrice = parseNum(cells[1]);
    const advance = parseNum(cells[2]);
    const months = parseNum(cells[3]);
    const kist = parseNum(cells[4]);
    const totalPayable = parseNum(cells[5]);
    const note = (cells[6] || '').trim();

    const key = name.toLowerCase();
    const existing = grouped.get(key) || {
      productName: name,
      brand: '',
      model: '',
      cashPrice,
      advance,
      plans: [],
      confidence: 1,
      unreadableFields: [],
    };
    if (existing.cashPrice == null && cashPrice != null) existing.cashPrice = cashPrice;
    if (existing.advance == null && advance != null) existing.advance = advance;
    existing.plans = existing.plans || [];
    existing.plans.push({ months, advance, kist, totalPayable, note });
    grouped.set(key, existing);
  });

  const items = Array.from(grouped.values()).map((raw, idx) =>
    crossCheckExtractedItem(raw, idx, products, existingCashPrice, existingProductName)
  );
  return { items, warnings };
}

export function optimizeImageUrl(url?: string, width = 900): string {
  if (!url) return '';
  if (url.includes('res.cloudinary.com') && url.includes('/image/upload/') && !url.includes('/image/upload/f_auto')) {
    return url.replace('/image/upload/', `/image/upload/f_auto,q_auto,w_${width},c_limit/`);
  }
  return url;
}

export function getProductImages(
  product: Pick<Product, 'images' | 'imageUrl' | 'imageAlt' | 'name'>
): ProductImage[] {
  if (Array.isArray(product.images) && product.images.length > 0) {
    const filtered = product.images.filter((img) => Boolean(img?.url));
    if (filtered.length > 0) return filtered;
  }
  if (product.imageUrl) {
    return [{ url: product.imageUrl, alt: product.imageAlt || product.name }];
  }
  return [];
}

export function getPrimaryProductImage(
  product: Pick<Product, 'images' | 'imageUrl' | 'imageAlt' | 'name'>
): ProductImage | null {
  return getProductImages(product)[0] || null;
}

export function generateKistSchedule(
  accountId: string,
  terms: CalculatedTerms,
  firstDueDateIso: string
): InstallmentKist[] {
  const first = new Date(firstDueDateIso);
  const kists: InstallmentKist[] = [];
  for (let i = 1; i <= terms.months; i++) {
    const due = new Date(first);
    due.setMonth(due.getMonth() + (i - 1));
    const amount = i === terms.months ? terms.lastKist : terms.kist;
    kists.push({
      id: `${accountId}-kist-${i}`,
      accountId,
      number: i,
      dueDate: due.toISOString(),
      amount,
      lateFee: 0,
      paidAmount: 0,
      status: i === 1 ? 'Due' : 'Upcoming',
    });
  }
  return kists;
}

/**
 * Pure FIFO kist allocation (RPD Section 6.5):
 * Applies verified payment amount to oldest unpaid kist first.
 */
export function allocatePaymentFIFO(
  kists: InstallmentKist[],
  paymentAmount: number,
  paidAtIso: string
): {
  updatedKists: InstallmentKist[];
  allocations: { kistNumber: number; amount: number }[];
  remainingUnallocated: number;
} {
  let remaining = Math.max(0, Math.round(paymentAmount));
  const allocations: { kistNumber: number; amount: number }[] = [];

  const updatedKists = [...kists]
    .sort((a, b) => a.number - b.number)
    .map((kist) => {
      if (remaining <= 0 || kist.status === 'Paid') return kist;
      const totalOwed = kist.amount + kist.lateFee;
      const owedLeft = Math.max(0, totalOwed - kist.paidAmount);
      if (owedLeft <= 0) return { ...kist, status: 'Paid' as const };

      const applied = Math.min(remaining, owedLeft);
      remaining -= applied;
      const newPaidAmount = kist.paidAmount + applied;
      const fullyPaid = newPaidAmount >= totalOwed;

      allocations.push({ kistNumber: kist.number, amount: applied });

      return {
        ...kist,
        paidAmount: newPaidAmount,
        status: fullyPaid ? ('Paid' as const) : ('Partially Paid' as const),
        paidAt: fullyPaid ? paidAtIso : kist.paidAt,
      };
    });

  return { updatedKists, allocations, remainingUnallocated: remaining };
}

export function computeDaysLate(dueDateIso: string, referenceDate = new Date()): number {
  const due = new Date(dueDateIso);
  const diffMs = referenceDate.getTime() - due.getTime();
  return Math.max(0, Math.floor(diffMs / (1000 * 60 * 60 * 24)));
}

export function buildWhatsAppLink(phone: string, text: string): string {
  const digits = phone.replace(/\D/g, '');
  const normalized = digits.startsWith('0')
    ? `92${digits.slice(1)}`
    : digits.startsWith('92')
    ? digits
    : `92${digits}`;
  return `https://wa.me/${normalized}?text=${encodeURIComponent(text)}`;
}
