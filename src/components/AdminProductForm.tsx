'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Camera,
  CheckCircle2,
  ClipboardPaste,
  Copy,
  FileSpreadsheet,
  History,
  ImagePlus,
  Languages,
  Layers,
  Link2,
  Plus,
  RotateCcw,
  Save,
  Search,
  Sparkles,
  Star,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  calculateInstallment,
  deriveFixedPlanValues,
  formatDatePK,
  formatRs,
  getEffectiveMinAdvance,
  getProductImages,
  normalizeDigitsText,
  optimizeImageUrl,
  roundUpToNearest10,
  validatePlanOption,
} from '../lib/installment';
import { PlanExtractModal } from './PlanExtractModal';
import type {
  Category,
  InstallmentPlanOption,
  PlanAdvanceMode,
  PlanHistoryEntry,
  PlanMode,
  Product,
  ProductImage,
  ProductMinAdvance,
  ProductSpec,
  ShopSettings,
} from '../types/store';

interface AdminProductFormProps {
  mode: 'create' | 'edit';
  initialProduct?: Product;
  allProducts?: Product[];
  categories: Category[];
  settings: ShopSettings;
  authToken: string | null;
  onBack: () => void;
  onSaved: (saved: Product, stayOnEdit?: boolean) => Promise<void>;
  onCategoryPlansApplied?: () => Promise<void>;
  onDuplicate?: (source: Product, includeImages: boolean) => void;
}

type SheetTypedField = 'kist' | 'totalPayable' | 'markupPercent';

interface EditablePlanRow {
  uid: string;
  months: string;
  mode: PlanMode;
  advanceMode: PlanAdvanceMode;
  advanceText: string;
  kistText: string;
  totalPayableText: string;
  markupPercentText: string;
  lastKist: number | null;
  note: string;
  isActive: boolean;
  typedFields: SheetTypedField[];
}

const QUICK_MONTH_CHIPS = [3, 6, 9, 10, 12, 15, 18, 24] as const;

function computeRoundedSplit(total: number, months: number): { kist: number; lastKist: number } {
  const m = Math.max(1, Math.round(months));
  if (m === 1) return { kist: total, lastKist: total };
  let k = roundUpToNearest10(total / m);
  if (k * (m - 1) >= total) {
    k = Math.floor(total / m / 10) * 10;
  }
  return { kist: k, lastKist: total - k * (m - 1) };
}

function hydratePlanRow(
  pl: InstallmentPlanOption,
  cashPrice: number,
  defaultMinAdvance: number
): EditablePlanRow {
  const planMode: PlanMode = pl.mode === 'fixed' ? 'fixed' : 'percent';
  const advMode: PlanAdvanceMode = pl.advanceMode === 'fixed' ? 'fixed' : 'flexible';
  const advVal = typeof pl.advance === 'number' && Number.isFinite(pl.advance) ? Math.round(pl.advance) : null;
  const effAdv = advVal !== null ? advVal : defaultMinAdvance;

  let kistVal = typeof pl.kist === 'number' && pl.kist > 0 ? Math.round(pl.kist) : 0;
  let totalVal = typeof pl.totalPayable === 'number' && pl.totalPayable > 0 ? Math.round(pl.totalPayable) : 0;
  let pctVal = Number.isFinite(pl.markupPercent) ? Number(pl.markupPercent.toFixed(2)) : 0;
  let lastKistVal: number | null = typeof pl.lastKist === 'number' ? Math.round(pl.lastKist) : null;

  if (cashPrice > 0 && effAdv < cashPrice) {
    try {
      const calc = calculateInstallment(cashPrice, effAdv, pl, 20, { type: 'fixed', value: effAdv });
      kistVal = calc.kist;
      totalVal = calc.totalPayable;
      pctVal = calc.markupPercent;
      lastKistVal = calc.lastKist;
    } catch {
      // Keep raw inputs for admin correction
    }
  }

  const typed: SheetTypedField[] =
    planMode === 'fixed'
      ? lastKistVal !== null && kistVal > 0 && lastKistVal !== kistVal && totalVal > 0
        ? ['kist', 'totalPayable']
        : ['kist']
      : ['markupPercent'];

  return {
    uid: makeUid(),
    months: String(pl.months),
    mode: planMode,
    advanceMode: advMode,
    advanceText: advVal !== null ? advVal.toLocaleString('en-PK') : '',
    kistText: kistVal > 0 ? kistVal.toLocaleString('en-PK') : '',
    totalPayableText: totalVal > 0 ? totalVal.toLocaleString('en-PK') : '',
    markupPercentText: Number.isFinite(pctVal) ? String(pctVal) : '0',
    lastKist: lastKistVal,
    note: pl.note || '',
    isActive: pl.isActive,
    typedFields: typed,
  };
}

function recalculatePlanRow(
  row: EditablePlanRow,
  editedField: 'months' | 'advance' | 'kist' | 'totalPayable' | 'markupPercent',
  cashPrice: number,
  defaultMinAdvance: number
): EditablePlanRow {
  const m = Number.parseInt(row.months, 10);
  const adv = row.advanceText.trim() ? parseGroupedInt(row.advanceText) : defaultMinAdvance;
  const financed = cashPrice - adv;

  if (!Number.isInteger(m) || m < 1 || m > 36 || cashPrice <= 0 || financed <= 0) {
    if (editedField === 'kist') {
      return { ...row, mode: 'fixed', typedFields: ['kist'] };
    }
    if (editedField === 'totalPayable') {
      return { ...row, mode: 'fixed', typedFields: ['totalPayable'] };
    }
    if (editedField === 'markupPercent') {
      return { ...row, mode: 'percent', typedFields: ['markupPercent'] };
    }
    return row;
  }

  if (editedField === 'kist') {
    const kistVal = parseGroupedInt(row.kistText);
    const keepTotal =
      row.typedFields.length > 0 &&
      row.typedFields[row.typedFields.length - 1] === 'totalPayable' &&
      parseGroupedInt(row.totalPayableText) > 0;
    const totalVal = keepTotal ? parseGroupedInt(row.totalPayableText) : kistVal * m;
    const lastKist = keepTotal ? totalVal - kistVal * (m - 1) : kistVal;
    const pct = totalVal > 0 ? Number((((totalVal - financed) / financed) * 100).toFixed(2)) : 0;
    return {
      ...row,
      mode: 'fixed',
      totalPayableText: totalVal > 0 ? totalVal.toLocaleString('en-PK') : '',
      markupPercentText: String(pct),
      lastKist: kistVal > 0 ? lastKist : null,
      typedFields: keepTotal ? ['totalPayable', 'kist'] : ['kist'],
    };
  }

  if (editedField === 'totalPayable') {
    const totalVal = parseGroupedInt(row.totalPayableText);
    const hadKist = row.typedFields.includes('kist') && parseGroupedInt(row.kistText) > 0;
    const prevKist = parseGroupedInt(row.kistText);
    const canKeepKist = hadKist && (m === 1 || totalVal >= prevKist * (m - 1));
    const split = canKeepKist
      ? { kist: prevKist, lastKist: m === 1 ? totalVal : totalVal - prevKist * (m - 1) }
      : totalVal > 0
      ? computeRoundedSplit(totalVal, m)
      : { kist: 0, lastKist: 0 };
    const pct = totalVal > 0 ? Number((((totalVal - financed) / financed) * 100).toFixed(2)) : 0;
    return {
      ...row,
      mode: 'fixed',
      kistText: split.kist > 0 ? split.kist.toLocaleString('en-PK') : '',
      markupPercentText: String(pct),
      lastKist: totalVal > 0 ? split.lastKist : null,
      typedFields: canKeepKist ? ['kist', 'totalPayable'] : ['totalPayable'],
    };
  }

  if (editedField === 'markupPercent') {
    const pct = Number(row.markupPercentText);
    if (!Number.isFinite(pct) || pct < 0) {
      return { ...row, mode: 'percent', typedFields: ['markupPercent'] };
    }
    const markupAmt = Math.round((financed * pct) / 100);
    const totalVal = financed + markupAmt;
    const split = computeRoundedSplit(totalVal, m);
    return {
      ...row,
      mode: 'percent',
      kistText: split.kist.toLocaleString('en-PK'),
      totalPayableText: totalVal.toLocaleString('en-PK'),
      lastKist: split.lastKist,
      typedFields: ['markupPercent'],
    };
  }

  // months or advance or global cashPrice changed -> preserve row's typed anchor(s)
  if (row.mode === 'percent' || row.typedFields.includes('markupPercent')) {
    const pct = Number(row.markupPercentText);
    if (!Number.isFinite(pct) || pct < 0) return row;
    const totalVal = financed + Math.round((financed * pct) / 100);
    const split = computeRoundedSplit(totalVal, m);
    return {
      ...row,
      kistText: split.kist.toLocaleString('en-PK'),
      totalPayableText: totalVal.toLocaleString('en-PK'),
      lastKist: split.lastKist,
    };
  }

  // fixed mode recalculation
  const hasKistTyped = row.typedFields.includes('kist') && parseGroupedInt(row.kistText) > 0;
  const hasTotalTyped = row.typedFields.includes('totalPayable') && parseGroupedInt(row.totalPayableText) > 0;
  if (hasKistTyped && hasTotalTyped) {
    const kVal = parseGroupedInt(row.kistText);
    const tVal = parseGroupedInt(row.totalPayableText);
    const pct = Number((((tVal - financed) / financed) * 100).toFixed(2));
    return {
      ...row,
      markupPercentText: String(pct),
      lastKist: m === 1 ? tVal : tVal - kVal * (m - 1),
    };
  }
  if (hasTotalTyped) {
    const tVal = parseGroupedInt(row.totalPayableText);
    const split = computeRoundedSplit(tVal, m);
    const pct = Number((((tVal - financed) / financed) * 100).toFixed(2));
    return {
      ...row,
      kistText: split.kist.toLocaleString('en-PK'),
      markupPercentText: String(pct),
      lastKist: split.lastKist,
    };
  }
  const kVal = parseGroupedInt(row.kistText);
  if (kVal > 0) {
    const tVal = kVal * m;
    const pct = Number((((tVal - financed) / financed) * 100).toFixed(2));
    return {
      ...row,
      totalPayableText: tVal.toLocaleString('en-PK'),
      markupPercentText: String(pct),
      lastKist: kVal,
    };
  }
  return row;
}

function makeUid() {
  return `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}

function slugifyName(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
}

function formatGroupedDigits(raw: string): string {
  const digits = raw.replace(/\D/g, '');
  if (!digits) return '';
  return Number(digits).toLocaleString('en-PK');
}

function parseGroupedInt(raw: string): number {
  const digits = raw.replace(/\D/g, '');
  return digits ? Number(digits) : 0;
}

const MAX_IMAGES = 6;
const MAX_DEVICE_FILE_BYTES = 5 * 1024 * 1024;
const ALLOWED_MIME_TYPES = new Set(['image/jpeg', 'image/jpg', 'image/png', 'image/webp']);

async function compressImageFile(file: File, maxWidth = 1600, quality = 0.8): Promise<{
  blob: Blob;
  dataUrl: string;
  mimeType: string;
}> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const scale = img.width > maxWidth ? maxWidth / img.width : 1;
        const targetW = Math.max(1, Math.round(img.width * scale));
        const targetH = Math.max(1, Math.round(img.height * scale));
        const canvas = document.createElement('canvas');
        canvas.width = targetW;
        canvas.height = targetH;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('Could not initialize image compressor.'));
          return;
        }
        ctx.drawImage(img, 0, 0, targetW, targetH);
        const outMime = file.type === 'image/png' ? 'image/webp' : file.type === 'image/webp' ? 'image/webp' : 'image/jpeg';
        const dataUrl = canvas.toDataURL(outMime, quality);
        canvas.toBlob(
          (blob) => {
            if (!blob) {
              reject(new Error('Could not compress image.'));
              return;
            }
            resolve({ blob, dataUrl, mimeType: outMime });
          },
          outMime,
          quality
        );
      };
      img.onerror = () => reject(new Error('Selected file is not a valid image.'));
      img.src = String(reader.result);
    };
    reader.onerror = () => reject(new Error('Could not read selected file.'));
    reader.readAsDataURL(file);
  });
}

function uploadWithProgress(
  cloudName: string,
  formData: FormData,
  onProgress: (pct: number) => void
): Promise<{ secure_url: string; public_id: string }> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', `https://api.cloudinary.com/v1_1/${cloudName}/image/upload`);
    xhr.upload.onprogress = (ev) => {
      if (ev.lengthComputable) {
        onProgress(Math.round((ev.loaded / ev.total) * 100));
      }
    };
    xhr.onload = () => {
      try {
        const json = JSON.parse(xhr.responseText);
        if (xhr.status >= 200 && xhr.status < 300 && json.secure_url) {
          resolve({ secure_url: json.secure_url, public_id: json.public_id || '' });
        } else {
          reject(new Error(json.error?.message || 'Cloudinary upload failed.'));
        }
      } catch {
        reject(new Error('Invalid response from image server.'));
      }
    };
    xhr.onerror = () => reject(new Error('Network error uploading image to Cloudinary.'));
    xhr.send(formData);
  });
}

export const AdminProductForm: React.FC<AdminProductFormProps> = ({
  mode,
  initialProduct,
  allProducts = [],
  categories,
  settings,
  authToken,
  onBack,
  onSaved,
  onCategoryPlansApplied,
  onDuplicate,
}) => {
  const initialImages = useMemo(
    () => (initialProduct ? getProductImages(initialProduct).slice(0, MAX_IMAGES) : []),
    [initialProduct]
  );

  const initialAdvMode: 'default' | 'percent' | 'fixed' = initialProduct?.minAdvance
    ? initialProduct.minAdvance.type
    : typeof initialProduct?.minAdvancePercent === 'number'
    ? 'percent'
    : 'default';

  const initialAdvVal = initialProduct?.minAdvance
    ? String(initialProduct.minAdvance.value)
    : typeof initialProduct?.minAdvancePercent === 'number'
    ? String(initialProduct.minAdvancePercent)
    : String(settings.minAdvancePercent);

  const [name, setName] = useState(initialProduct?.name || '');
  const [slug, setSlug] = useState(initialProduct?.slug || '');
  const [slugTouched, setSlugTouched] = useState(Boolean(initialProduct?.slug));
  const [brand, setBrand] = useState(initialProduct?.brand || '');
  const [categorySlug, setCategorySlug] = useState(
    initialProduct?.categorySlug || categories[0]?.slug || 'mobile-phones'
  );
  const [cashPriceText, setCashPriceText] = useState(
    initialProduct?.cashPrice ? initialProduct.cashPrice.toLocaleString('en-PK') : '50,000'
  );
  const [oldPriceText, setOldPriceText] = useState(
    initialProduct?.oldPrice ? initialProduct.oldPrice.toLocaleString('en-PK') : ''
  );
  const [minAdvanceMode, setMinAdvanceMode] = useState<'default' | 'percent' | 'fixed'>(initialAdvMode);
  const [minAdvanceValueText, setMinAdvanceValueText] = useState(
    initialAdvMode === 'fixed' ? formatGroupedDigits(initialAdvVal) : initialAdvVal
  );
  const [stock, setStock] = useState(String(initialProduct?.stock ?? 5));
  const [warranty, setWarranty] = useState(initialProduct?.warranty || '1 Year Official Warranty');
  const [keywords, setKeywords] = useState('');
  const [shortDescription, setShortDescription] = useState(initialProduct?.shortDescription || '');
  const [description, setDescription] = useState(initialProduct?.description || '');
  const [descriptionUrdu, setDescriptionUrdu] = useState(initialProduct?.descriptionUrdu || '');
  const [seoTitle, setSeoTitle] = useState(initialProduct?.seoTitle || '');
  const [seoDescription, setSeoDescription] = useState(initialProduct?.seoDescription || '');
  const [tagsText, setTagsText] = useState((initialProduct?.tags || []).join(', '));
  const [isFeatured, setIsFeatured] = useState(initialProduct?.isFeatured ?? true);
  const [isActive, setIsActive] = useState(initialProduct?.isActive ?? true);

  const [specs, setSpecs] = useState<ProductSpec[]>(
    initialProduct?.specs && initialProduct.specs.length > 0
      ? initialProduct.specs
      : [{ key: '', value: '' }]
  );

  const initialCashNum = initialProduct?.cashPrice || 50000;
  const initialMinAdvNum = getEffectiveMinAdvance(
    initialCashNum,
    {
      minAdvance: initialProduct?.minAdvance,
      minAdvancePercent: initialProduct?.minAdvancePercent,
    },
    settings
  );

  // Installment Plans per product (Spreadsheet Table)
  const [installmentAvailable, setInstallmentAvailable] = useState(
    initialProduct?.installmentAvailable ?? true
  );
  const [planRows, setPlanRows] = useState<EditablePlanRow[]>(() =>
    (initialProduct?.customPlans || []).map((pl) => hydratePlanRow(pl, initialCashNum, initialMinAdvNum))
  );
  const [exampleAdvanceText, setExampleAdvanceText] = useState('');
  const [exampleAdvanceTouched, setExampleAdvanceTouched] = useState(false);
  const [bulkAdvanceText, setBulkAdvanceText] = useState('');

  // Extra Plan Tools (Paste from Sheets, Price List Extract, Copy Product, Apply Category, History)
  const [pasteBoxOpen, setPasteBoxOpen] = useState(false);
  const [pasteSheetText, setPasteSheetText] = useState(
    '6\t20000\t15200\t91200\t6m quick\n12\t20000\t7500\t90000\tPopular 1 year'
  );
  const [extractModalOpen, setExtractModalOpen] = useState(false);
  const [copyProductModalOpen, setCopyProductModalOpen] = useState(false);
  const [copyProductSearch, setCopyProductSearch] = useState('');
  const [applyCategoryConfirmOpen, setApplyCategoryConfirmOpen] = useState(false);
  const [applyCategoryPreview, setApplyCategoryPreview] = useState<{
    categoryName: string;
    productCount: number;
    sampleProducts: string[];
  } | null>(null);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [planHistoryState, setPlanHistoryState] = useState<PlanHistoryEntry[]>(
    initialProduct?.planHistory || []
  );

  // Multi-Image Gallery (max 6)
  const [images, setImages] = useState<ProductImage[]>(initialImages);
  const [urlInput, setUrlInput] = useState('');
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const [isDraggingOverDropzone, setIsDraggingOverDropzone] = useState(false);
  const [uploadProgress, setUploadProgress] = useState<number | null>(null);
  const [uploadStatusText, setUploadStatusText] = useState('');

  // Duplicate options, unsaved warning, status feedback
  const [duplicateKeepImages, setDuplicateKeepImages] = useState(true);
  const [leaveConfirmOpen, setLeaveConfirmOpen] = useState(false);
  const [busyMsg, setBusyMsg] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [imageErrorMsg, setImageErrorMsg] = useState('');
  const [okMsg, setOkMsg] = useState('');

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const cameraInputRef = useRef<HTMLInputElement | null>(null);

  const cashPrice = parseGroupedInt(cashPriceText);
  const oldPrice = parseGroupedInt(oldPriceText);

  const minAdvanceConfig: ProductMinAdvance | undefined = useMemo(() => {
    if (minAdvanceMode === 'default') return undefined;
    if (minAdvanceMode === 'fixed') {
      return { type: 'fixed', value: parseGroupedInt(minAdvanceValueText) };
    }
    const pct = Number(minAdvanceValueText);
    return { type: 'percent', value: Number.isFinite(pct) ? pct : settings.minAdvancePercent };
  }, [minAdvanceMode, minAdvanceValueText, settings.minAdvancePercent]);

  const effectiveMinAdvance = useMemo(() => {
    if (cashPrice <= 0) return 0;
    return getEffectiveMinAdvance(
      cashPrice,
      {
        minAdvance: minAdvanceConfig,
        minAdvancePercent: minAdvanceConfig?.type === 'percent' ? minAdvanceConfig.value : undefined,
      },
      settings
    );
  }, [cashPrice, minAdvanceConfig, settings]);

  useEffect(() => {
    if (!exampleAdvanceTouched && cashPrice > 0) {
      setExampleAdvanceText(effectiveMinAdvance.toLocaleString('en-PK'));
    }
  }, [effectiveMinAdvance, cashPrice, exampleAdvanceTouched]);

  useEffect(() => {
    setPlanHistoryState(initialProduct?.planHistory || []);
  }, [initialProduct?.planHistory]);

  const previewAdvance = useMemo(() => {
    const typed = parseGroupedInt(exampleAdvanceText);
    return exampleAdvanceTouched ? typed : effectiveMinAdvance;
  }, [exampleAdvanceText, exampleAdvanceTouched, effectiveMinAdvance]);

  function serializePlanSnapshot(rows: EditablePlanRow[]) {
    return rows.map((r) => ({
      m: r.months,
      md: r.mode,
      am: r.advanceMode,
      adv: r.advanceText,
      k: r.kistText,
      tp: r.totalPayableText,
      p: r.markupPercentText,
      n: r.note,
      a: r.isActive,
    }));
  }

  // Snapshot for dirty check
  const snapshotJson = JSON.stringify({
    name,
    slug,
    brand,
    categorySlug,
    cashPriceText,
    oldPriceText,
    minAdvanceMode,
    minAdvanceValueText,
    stock,
    warranty,
    shortDescription,
    description,
    descriptionUrdu,
    seoTitle,
    seoDescription,
    tagsText,
    isFeatured,
    isActive,
    specs,
    installmentAvailable,
    planRows: serializePlanSnapshot(planRows),
    images,
  });
  const initialSnapshotRef = useRef<string>(snapshotJson);
  const isDirty = snapshotJson !== initialSnapshotRef.current;

  useEffect(() => {
    if (!isDirty) return;
    const handler = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', handler);
    return () => window.removeEventListener('beforeunload', handler);
  }, [isDirty]);

  async function apiFetch(url: string, init?: RequestInit) {
    const headers = new Headers(init?.headers || {});
    headers.set('X-Requested-With', 'AL-Sadie-Web');
    if (authToken) headers.set('Authorization', `Bearer ${authToken}`);
    const res = await fetch(url, { credentials: 'same-origin', ...init, headers });
    const data = await res.json().catch(() => ({ success: false, message: 'Server error.' }));
    if (data && typeof data === 'object' && !data.error && data.message) {
      data.error = data.message;
    }
    return { ok: res.ok, data };
  }

  // ===== Plan Validation, Live Row Errors & Smart Warnings =====
  const parsedPlansResult = useMemo(() => {
    const errors: string[] = [];
    const warnings: string[] = [];
    const rowErrors: Record<string, string> = {};
    const seenMonths = new Set<number>();
    const validRows: InstallmentPlanOption[] = [];
    const derivedByMonth = new Map<number, ReturnType<typeof deriveFixedPlanValues> | { totalPayable: number; markupPercent: number }>();

    for (let i = 0; i < planRows.length; i++) {
      const row = planRows[i];
      const m = Number(row.months);
      if (!Number.isInteger(m) || m < 1 || m > 36) {
        const msg = `Row ${i + 1}: Months must be a whole number from 1 to 36.`;
        errors.push(msg);
        rowErrors[row.uid] = msg;
        continue;
      }
      if (seenMonths.has(m)) {
        const msg = `Duplicate duration: ${m} months appears more than once.`;
        errors.push(msg);
        rowErrors[row.uid] = msg;
        continue;
      }
      seenMonths.add(m);

      const hasAdvTyped = row.advanceText.trim().length > 0;
      const advNum = hasAdvTyped ? parseGroupedInt(row.advanceText) : effectiveMinAdvance;
      const kistNum = parseGroupedInt(row.kistText);
      const totalNum = parseGroupedInt(row.totalPayableText);
      const pctNum = Number(row.markupPercentText);

      const candidate: InstallmentPlanOption =
        row.mode === 'fixed'
          ? {
              months: m,
              mode: 'fixed',
              advanceMode: row.advanceMode,
              advance: hasAdvTyped || row.advanceMode === 'fixed' ? advNum : undefined,
              kist: kistNum > 0 ? kistNum : undefined,
              lastKist:
                row.lastKist !== null && row.lastKist >= 0 && row.typedFields.includes('totalPayable')
                  ? row.lastKist
                  : undefined,
              totalPayable: totalNum > 0 ? totalNum : undefined,
              markupPercent: Number.isFinite(pctNum) ? pctNum : 0,
              isActive: row.isActive,
              note: row.note.trim() || undefined,
            }
          : {
              months: m,
              mode: 'percent',
              advanceMode: row.advanceMode,
              advance: hasAdvTyped ? advNum : undefined,
              markupPercent: Number.isFinite(pctNum) ? pctNum : -1,
              isActive: row.isActive,
              note: row.note.trim() || undefined,
            };

      const checked = validatePlanOption(Math.max(1, cashPrice), candidate, effectiveMinAdvance);
      if (checked.ok === false) {
        errors.push(checked.error);
        rowErrors[row.uid] = checked.error;
        continue;
      }

      validRows.push(checked.normalized);
      derivedByMonth.set(m, checked.derived);

      if (checked.derived.markupPercent > 60 && row.isActive) {
        warnings.push(`${m}m plan markup is ${checked.derived.markupPercent}% (> 60%) — please check.`);
      }
    }

    if (installmentAvailable && planRows.length > 0 && !validRows.some((r) => r.isActive)) {
      errors.push('At least one custom plan must be active when installment is enabled.');
    }

    const activeSorted = [...validRows].filter((r) => r.isActive).sort((a, b) => a.months - b.months);
    for (let i = 1; i < activeSorted.length; i++) {
      const prev = activeSorted[i - 1];
      const cur = activeSorted[i];
      const prevTotal = derivedByMonth.get(prev.months)?.totalPayable ?? 0;
      const curTotal = derivedByMonth.get(cur.months)?.totalPayable ?? 0;
      if (cur.markupPercent <= prev.markupPercent || (prevTotal > 0 && curTotal <= prevTotal)) {
        warnings.push(
          `Longer plan (${cur.months}m) has lower or equal total/percentage than ${prev.months}m — please check.`
        );
        break;
      }
    }

    return { errors, warnings, rowErrors, validRows };
  }, [planRows, installmentAvailable, cashPrice, effectiveMinAdvance]);

  const previewRows = useMemo(() => {
    if (!installmentAvailable || cashPrice < 1000) return [];
    const sourcePlans =
      planRows.length > 0
        ? parsedPlansResult.validRows.filter((r) => r.isActive).sort((a, b) => a.months - b.months)
        : settings.plans.filter((p) => p.isActive).sort((a, b) => a.months - b.months);

    const minPct = minAdvanceConfig?.type === 'percent' ? minAdvanceConfig.value : settings.minAdvancePercent;
    const rows: { plan: InstallmentPlanOption; terms: ReturnType<typeof calculateInstallment> }[] = [];
    for (const pl of sourcePlans) {
      try {
        const advInput =
          pl.advanceMode === 'fixed' && typeof pl.advance === 'number'
            ? pl.advance
            : exampleAdvanceTouched
            ? previewAdvance
            : typeof pl.advance === 'number'
            ? pl.advance
            : effectiveMinAdvance;
        rows.push({
          plan: pl,
          terms: calculateInstallment(cashPrice, advInput, pl, minPct, minAdvanceConfig),
        });
      } catch {
        // Skip invalid preview row while admin finishes typing
      }
    }
    return rows;
  }, [
    installmentAvailable,
    cashPrice,
    planRows.length,
    parsedPlansResult.validRows,
    settings.plans,
    settings.minAdvancePercent,
    minAdvanceConfig,
    previewAdvance,
    exampleAdvanceTouched,
    effectiveMinAdvance,
  ]);

  // ===== Plan Spreadsheet Actions =====
  function handleCashPriceChange(formatted: string) {
    setCashPriceText(formatted);
    const nextCash = parseGroupedInt(formatted);
    if (nextCash > 0) {
      const nextMinAdv = getEffectiveMinAdvance(
        nextCash,
        {
          minAdvance: minAdvanceConfig,
          minAdvancePercent: minAdvanceConfig?.type === 'percent' ? minAdvanceConfig.value : undefined,
        },
        settings
      );
      setPlanRows((prev) => prev.map((r) => recalculatePlanRow(r, 'months', nextCash, nextMinAdv)));
    }
  }

  function handleUpdatePlanCell(
    idx: number,
    patch: Partial<EditablePlanRow>,
    recalcField?: 'months' | 'advance' | 'kist' | 'totalPayable' | 'markupPercent'
  ) {
    setPlanRows((prev) =>
      prev.map((row, i) => {
        if (i !== idx) return row;
        const nextRow = { ...row, ...patch };
        return recalcField
          ? recalculatePlanRow(nextRow, recalcField, cashPrice, effectiveMinAdvance)
          : nextRow;
      })
    );
  }

  function handleAddPlanRow(specificMonths?: number) {
    const existingMonths = new Set(planRows.map((r) => Number(r.months)));
    if (specificMonths && existingMonths.has(specificMonths)) {
      return;
    }
    const suggestions = [3, 6, 9, 10, 12, 15, 18, 24, 36];
    const nextMonth = specificMonths || suggestions.find((m) => !existingMonths.has(m)) || Math.min(36, planRows.length + 1);
    const defaultPct = Math.min(100, Math.round(nextMonth * 1.2));
    const newRow = hydratePlanRow(
      {
        months: nextMonth,
        mode: 'percent',
        advanceMode: 'flexible',
        markupPercent: defaultPct,
        isActive: true,
      },
      cashPrice || 50000,
      effectiveMinAdvance || 10000
    );
    setPlanRows((prev) => [...prev, newRow]);
  }

  function handleDuplicatePlanRow(idx: number) {
    const src = planRows[idx];
    if (!src) return;
    const used = new Set(planRows.map((r) => Number(r.months)));
    const nextM = [3, 6, 9, 10, 12, 15, 18, 24, 36].find((m) => !used.has(m)) || Math.min(36, (Number(src.months) || 1) + 1);
    const cloned: EditablePlanRow = {
      ...src,
      uid: makeUid(),
      months: String(nextM),
    };
    setPlanRows((prev) => {
      const next = [...prev];
      next.splice(idx + 1, 0, recalculatePlanRow(cloned, 'months', cashPrice, effectiveMinAdvance));
      return next;
    });
  }

  function handleCopyShopDefaults() {
    setPlanRows(
      settings.plans.map((p) => hydratePlanRow(p, cashPrice || 50000, effectiveMinAdvance))
    );
  }

  function handleSortPlans() {
    setPlanRows((prev) =>
      [...prev].sort((a, b) => (Number(a.months) || 999) - (Number(b.months) || 999))
    );
  }

  function handleRemoveAllPlans() {
    setPlanRows([]);
  }

  function handleApplyAdvanceToAllRows() {
    const advVal = parseGroupedInt(bulkAdvanceText);
    const formatted = advVal > 0 ? advVal.toLocaleString('en-PK') : '';
    setPlanRows((prev) =>
      prev.map((row) =>
        recalculatePlanRow({ ...row, advanceText: formatted }, 'advance', cashPrice, effectiveMinAdvance)
      )
    );
  }

  function handleParseSpreadsheetPaste() {
    setErrorMsg('');
    const lines = normalizeDigitsText(pasteSheetText)
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    if (lines.length === 0) {
      setErrorMsg('Paste at least one spreadsheet row first.');
      return;
    }

    const parsedRows: EditablePlanRow[] = [];
    for (const line of lines) {
      const delimiter = line.includes('\t') ? '\t' : ',';
      const cells = line.split(delimiter).map((c) => c.trim());
      const cleanNum = (s?: string) => {
        if (!s) return null;
        const d = s.replace(/rs\.?|\/-|pkr|,/gi, '').trim();
        if (!d) return null;
        const n = Number(d);
        return Number.isFinite(n) ? n : null;
      };
      const m = cleanNum(cells[0]);
      if (!m || m < 1 || m > 36) continue;
      // Support either: Months | Advance | Kist | [TotalPayable] | [Note]  OR  Months | Kist | TotalPayable
      const c1 = cleanNum(cells[1]);
      const c2 = cleanNum(cells[2]);
      const c3 = cleanNum(cells[3]);
      let adv: number | undefined;
      let kist: number | undefined;
      let totalPayable: number | undefined;
      let note = '';

      if (c1 !== null && c2 !== null && c3 !== null) {
        adv = c1;
        kist = c2;
        totalPayable = c3;
        note = cells.slice(4).join(' ').trim();
      } else if (c1 !== null && c2 !== null) {
        adv = c1;
        kist = c2;
        note = cells.slice(3).join(' ').trim();
      } else if (c1 !== null) {
        kist = c1;
        note = cells.slice(2).join(' ').trim();
      }

      parsedRows.push(
        hydratePlanRow(
          {
            months: Math.round(m),
            mode: 'fixed',
            advanceMode: adv !== undefined ? 'fixed' : 'flexible',
            advance: adv !== undefined ? Math.round(adv) : undefined,
            kist: kist !== undefined ? Math.round(kist) : undefined,
            totalPayable: totalPayable !== undefined ? Math.round(totalPayable) : undefined,
            markupPercent: 0,
            isActive: true,
            note: note || undefined,
          },
          cashPrice || 50000,
          effectiveMinAdvance
        )
      );
    }

    if (parsedRows.length === 0) {
      setErrorMsg('Could not parse months/kist rows from pasted text. Use: Months [Tab] Advance [Tab] Kist');
      return;
    }

    setPlanRows(parsedRows);
    setPasteBoxOpen(false);
    setOkMsg(`Loaded ${parsedRows.length} plan row(s) from pasted sheet — check numbers and click Save.`);
  }

  function handleApplyFromExtractModal(payload: {
    cashPrice?: number;
    advance?: number;
    plans: InstallmentPlanOption[];
  }) {
    const nextCash = payload.cashPrice && payload.cashPrice > 0 ? payload.cashPrice : cashPrice;
    if (payload.cashPrice && payload.cashPrice > 0) {
      setCashPriceText(payload.cashPrice.toLocaleString('en-PK'));
    }
    const nextAdv =
      typeof payload.advance === 'number' && payload.advance >= 0 ? payload.advance : effectiveMinAdvance;
    if (typeof payload.advance === 'number' && payload.advance >= 0) {
      setMinAdvanceMode('fixed');
      setMinAdvanceValueText(payload.advance.toLocaleString('en-PK'));
    }
    if (payload.plans.length > 0) {
      setInstallmentAvailable(true);
      setPlanRows(payload.plans.map((pl) => hydratePlanRow(pl, nextCash, nextAdv)));
    }
    setOkMsg('Plans applied from price list — review the table and click Save Changes when ready.');
  }

  function handleCopyPlansFromProduct(source: Product) {
    const srcCash = cashPrice > 0 ? cashPrice : source.cashPrice;
    if (source.customPlans && source.customPlans.length > 0) {
      setPlanRows(
        source.customPlans.map((pl) => hydratePlanRow(pl, srcCash, effectiveMinAdvance))
      );
      setOkMsg(`Copied ${source.customPlans.length} plan(s) from ${source.name}.`);
    } else {
      handleCopyShopDefaults();
      setOkMsg(`${source.name} uses shop default plans — loaded shop defaults.`);
    }
    setCopyProductModalOpen(false);
  }

  async function handleOpenApplyCategoryPreview() {
    setErrorMsg('');
    if (parsedPlansResult.errors.length > 0) {
      setErrorMsg(parsedPlansResult.errors[0]);
      return;
    }
    setApplyCategoryPreview(null);
    setApplyCategoryConfirmOpen(true);
    const res = await apiFetch('/api/admin/products/apply-category-plans', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        categorySlug,
        customPlans: planRows.length > 0 ? parsedPlansResult.validRows : null,
        preview: true,
      }),
    });
    if (!res.ok || !res.data.success) {
      setApplyCategoryConfirmOpen(false);
      setErrorMsg(res.data.error || 'Could not preview plans across category.');
      return;
    }
    if (res.data.data) {
      setApplyCategoryPreview({
        categoryName: res.data.data.categoryName,
        productCount: res.data.data.productCount,
        sampleProducts: res.data.data.sampleProducts || [],
      });
    }
  }

  async function handleApplyPlansToCategory() {
    setErrorMsg('');
    setOkMsg('');
    if (parsedPlansResult.errors.length > 0) {
      setErrorMsg(parsedPlansResult.errors[0]);
      setApplyCategoryConfirmOpen(false);
      return;
    }
    setBusyMsg('Applying plans across category...');
    const res = await apiFetch('/api/admin/products/apply-category-plans', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        categorySlug,
        customPlans: planRows.length > 0 ? parsedPlansResult.validRows : null,
      }),
    });
    setBusyMsg('');
    setApplyCategoryConfirmOpen(false);
    if (!res.ok || !res.data.success) {
      setErrorMsg(res.data.error || 'Could not apply plans across category.');
      return;
    }
    setOkMsg(res.data.message || `Updated ${res.data.data?.updatedCount || 0} product(s) in category.`);
    if (onCategoryPlansApplied) await onCategoryPlansApplied();
  }

  async function handleRestorePlanHistory(historyId: string) {
    if (!initialProduct) return;
    setErrorMsg('');
    setBusyMsg('Restoring saved plan version...');
    const res = await apiFetch(`/api/admin/products/${initialProduct.id}/restore-plans`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ historyId }),
    });
    setBusyMsg('');
    if (!res.ok || !res.data.success || !res.data.data) {
      setErrorMsg(res.data.error || 'Could not restore plan history version.');
      return;
    }
    const restored: Product = res.data.data;
    setPlanHistoryState(restored.planHistory || []);
    setPlanRows(
      (restored.customPlans || []).map((pl) =>
        hydratePlanRow(pl, restored.cashPrice, effectiveMinAdvance)
      )
    );
    setHistoryOpen(false);
    setOkMsg('Restored historical installment plans & saved to catalogue.');
    await onSaved(restored, true);
  }

  // ===== Image Upload (Device + Camera + URL + Ctrl+V) =====
  async function processDeviceFiles(fileList: FileList | File[]) {
    setImageErrorMsg('');
    const files = Array.from(fileList);
    if (files.length === 0) return;

    const remainingSlots = MAX_IMAGES - images.length;
    if (remainingSlots <= 0) {
      setImageErrorMsg('Maximum 6 images reached. Remove one before adding more.');
      return;
    }

    const toProcess = files.slice(0, remainingSlots);
    if (files.length > remainingSlots) {
      setImageErrorMsg(`Only ${remainingSlots} image slot(s) remaining (maximum 6 per product).`);
    }

    for (const file of toProcess) {
      const mime = file.type.toLowerCase();
      if (!ALLOWED_MIME_TYPES.has(mime)) {
        setImageErrorMsg(`${file.name}: Only JPG, PNG, and WEBP images are allowed.`);
        continue;
      }
      if (file.size > MAX_DEVICE_FILE_BYTES) {
        setImageErrorMsg(
          `${file.name} is ${(file.size / (1024 * 1024)).toFixed(1)} MB. Maximum allowed before compression is 5 MB.`
        );
        continue;
      }

      try {
        setUploadProgress(15);
        setUploadStatusText(`Compressing ${file.name}...`);
        const compressed = await compressImageFile(file, 1600, 0.8);

        setUploadProgress(35);
        setUploadStatusText(`Signing upload for ${file.name}...`);
        const signRes = await apiFetch('/api/upload/sign', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            purpose: 'product',
            mimeType: mime,
            fileSize: file.size,
          }),
        });

        if (!signRes.ok || !signRes.data.success) {
          throw new Error(signRes.data.error || 'Could not authorize image upload.');
        }

        const signData = signRes.data.data;
        if (!signData?.configured || !signData?.cloudName) {
          throw new Error(
            'Cloudinary image storage is not configured on the server yet. Add your Cloudinary credentials in the server environment panel.'
          );
        }

        setUploadStatusText(`Uploading ${file.name} to Cloudinary...`);
        const form = new FormData();
        form.append('file', compressed.blob, file.name);
        form.append('api_key', signData.apiKey);
        form.append('timestamp', String(signData.timestamp));
        form.append('folder', signData.folder);
        form.append('type', signData.uploadType);
        if (signData.allowedFormats) {
          form.append('allowed_formats', signData.allowedFormats);
        }
        form.append('signature', signData.signature);

        const uploaded = await uploadWithProgress(signData.cloudName, form, (pct) => {
          setUploadProgress(Math.max(40, pct));
        });
        const finalUrl = uploaded.secure_url;
        const finalPublicId = uploaded.public_id;

        setImages((prev) => {
          if (prev.length >= MAX_IMAGES) return prev;
          return [
            ...prev,
            {
              url: finalUrl,
              publicId: finalPublicId,
              alt: name ? `${brand ? `${brand} ` : ''}${name}`.trim() : '',
            },
          ];
        });
      } catch (err) {
        setImageErrorMsg(err instanceof Error ? err.message : `Failed to process ${file.name}.`);
      } finally {
        setUploadProgress(null);
        setUploadStatusText('');
      }
    }
  }

  async function handleImportUrls() {
    setImageErrorMsg('');
    const lines = urlInput
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter(Boolean);
    if (lines.length === 0) {
      setImageErrorMsg('Paste at least one image link (https://...).');
      return;
    }
    const remainingSlots = MAX_IMAGES - images.length;
    if (remainingSlots <= 0) {
      setImageErrorMsg('Maximum 6 images reached. Remove one before importing.');
      return;
    }

    const batch = lines.slice(0, remainingSlots);
    const failedLines: string[] = [];

    for (let i = 0; i < batch.length; i++) {
      const targetUrl = batch[i];
      setUploadProgress(Math.round(((i + 0.5) / batch.length) * 100));
      setUploadStatusText(`Importing link ${i + 1} of ${batch.length}...`);

      const res = await apiFetch('/api/admin/images/import', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: targetUrl }),
      });

      if (!res.ok || !res.data.success || !res.data.data?.url) {
        setImageErrorMsg(res.data.error || 'Could not import image from URL.');
        failedLines.push(targetUrl);
      } else {
        setImages((prev) => {
          if (prev.length >= MAX_IMAGES) return prev;
          return [
            ...prev,
            {
              url: res.data.data.url,
              publicId: res.data.data.publicId,
              alt: name ? `${brand ? `${brand} ` : ''}${name}`.trim() : '',
            },
          ];
        });
      }
    }

    setUploadProgress(null);
    setUploadStatusText('');
    setUrlInput(failedLines.join('\n'));
  }

  function handleClipboardPaste(e: React.ClipboardEvent) {
    const items = e.clipboardData?.items;
    if (!items) return;
    const pastedImages: File[] = [];
    for (let i = 0; i < items.length; i++) {
      const it = items[i];
      if (it.kind === 'file' && it.type.startsWith('image/')) {
        const f = it.getAsFile();
        if (f) pastedImages.push(f);
      }
    }
    if (pastedImages.length > 0) {
      e.preventDefault();
      void processDeviceFiles(pastedImages);
    }
  }

  function moveImage(fromIdx: number, toIdx: number) {
    if (toIdx < 0 || toIdx >= images.length || fromIdx === toIdx) return;
    setImages((prev) => {
      const copy = [...prev];
      const [item] = copy.splice(fromIdx, 1);
      copy.splice(toIdx, 0, item);
      return copy;
    });
  }

  function setMainImage(idx: number) {
    if (idx <= 0 || idx >= images.length) return;
    moveImage(idx, 0);
  }

  function removeImage(idx: number) {
    setImages((prev) => prev.filter((_, i) => i !== idx));
  }

  // ===== AI Helpers =====
  async function handleAiWrite() {
    if (!name.trim() || !brand.trim()) {
      setErrorMsg('Enter product name and brand first for AI Writer.');
      return;
    }
    setBusyMsg('Drafting bilingual copy & specs...');
    setErrorMsg('');
    const catName = categories.find((c) => c.slug === categorySlug)?.name || 'Electronics';
    const res = await apiFetch('/api/admin/ai/product-draft', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: name.trim(),
        brand: brand.trim(),
        categoryName: catName,
        keywords: keywords.trim() || name.trim(),
      }),
    });
    setBusyMsg('');
    if (!res.ok || !res.data.success) {
      setErrorMsg(res.data.error || 'AI Writer could not generate draft.');
      return;
    }
    const d = res.data.data;
    if (d.shortDescription) setShortDescription(d.shortDescription);
    if (d.description) setDescription(d.description);
    if (d.descriptionUrdu) setDescriptionUrdu(d.descriptionUrdu);
    if (d.seoTitle) setSeoTitle(d.seoTitle);
    if (d.seoDescription) setSeoDescription(d.seoDescription);
    if (Array.isArray(d.specs) && d.specs.length > 0) setSpecs(d.specs);
    if (Array.isArray(d.tags) && d.tags.length > 0) setTagsText(d.tags.join(', '));
    setOkMsg('AI draft populated — review fields before saving.');
  }

  async function handleTranslateToUrdu() {
    const src = shortDescription.trim() || description.trim();
    if (!src) {
      setErrorMsg('Enter English short or long description first before translating.');
      return;
    }
    setBusyMsg('Translating to Urdu...');
    setErrorMsg('');
    const res = await apiFetch('/api/admin/ai/translate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text: src, targetLang: 'ur' }),
    });
    setBusyMsg('');
    if (!res.ok || !res.data.success) {
      setErrorMsg(res.data.error || 'Translation failed.');
      return;
    }
    setDescriptionUrdu(res.data.data.translatedText);
  }

  async function handleGenerateAltForImage(idx: number) {
    const img = images[idx];
    if (!img) return;
    if (!img.publicId) {
      setErrorMsg('Upload or import the product image to Cloudinary before generating AI alt text.');
      return;
    }
    setBusyMsg('Generating alt text...');
    const res = await apiFetch('/api/admin/ai/alt-text', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        productName: name || 'Electronics Product',
        brand,
        publicId: img.publicId,
        resourceType: 'image',
        isTemporary: false,
      }),
    });
    setBusyMsg('');
    if (res.ok && res.data.success && res.data.data?.altText) {
      setImages((prev) =>
        prev.map((item, i) => (i === idx ? { ...item, alt: res.data.data.altText } : item))
      );
    } else {
      setErrorMsg(res.data.error || 'Could not generate alt text.');
    }
  }

  // ===== Submit / Save =====
  async function handleSubmit(saveAsDraft: boolean) {
    setErrorMsg('');
    setOkMsg('');

    if (name.trim().length < 2) {
      setErrorMsg('Product name must be at least 2 characters.');
      return;
    }
    if (brand.trim().length < 1) {
      setErrorMsg('Brand is required.');
      return;
    }
    if (!Number.isInteger(cashPrice) || cashPrice <= 0) {
      setErrorMsg('Cash Price (Rs.) must be a positive whole number.');
      return;
    }
    if (minAdvanceConfig?.type === 'fixed' && minAdvanceConfig.value >= cashPrice) {
      setErrorMsg('Fixed minimum advance must be less than the Cash Price.');
      return;
    }
    if (minAdvanceConfig?.type === 'percent' && (minAdvanceConfig.value < 0 || minAdvanceConfig.value > 90)) {
      setErrorMsg('Minimum advance percentage must be between 0% and 90%.');
      return;
    }
    if (parsedPlansResult.errors.length > 0) {
      setErrorMsg(parsedPlansResult.errors[0]);
      return;
    }

    const activeFlag = saveAsDraft ? false : isActive;
    const cleanShort = shortDescription.trim() || `${brand.trim()} ${name.trim()}`;
    const cleanDesc = description.trim() || cleanShort;
    const cleanSpecs = specs
      .map((s) => ({ key: s.key.trim(), value: s.value.trim() }))
      .filter((s) => s.key && s.value);
    const cleanTags = tagsText
      .split(',')
      .map((t) => t.trim())
      .filter(Boolean);

    const payload = {
      name: name.trim(),
      slug: slug.trim() ? slugifyName(slug.trim()) : undefined,
      brand: brand.trim(),
      categorySlug,
      cashPrice,
      oldPrice: oldPrice > 0 ? oldPrice : null,
      minAdvance: minAdvanceConfig || null,
      customPlans: planRows.length > 0 ? parsedPlansResult.validRows : mode === 'edit' ? null : undefined,
      stock: Math.max(0, Number.parseInt(stock, 10) || 0),
      warranty: warranty.trim() || 'Official Brand Warranty',
      shortDescription: cleanShort,
      description: cleanDesc,
      descriptionUrdu: descriptionUrdu.trim(),
      seoTitle: seoTitle.trim() || `${name.trim()} — Al-Sadie`,
      seoDescription: seoDescription.trim() || cleanShort,
      images: images.map((im) => ({
        url: im.url,
        publicId: im.publicId,
        alt: (im.alt || `${brand.trim()} ${name.trim()}`).trim(),
      })),
      imageUrl: images[0]?.url,
      imageAlt: images[0]?.alt || `${brand.trim()} ${name.trim()}`,
      installmentAvailable,
      isFeatured,
      isActive: activeFlag,
      specs: cleanSpecs,
      tags: cleanTags,
    };

    setBusyMsg(saveAsDraft ? 'Saving draft...' : 'Saving product...');
    const endpoint =
      mode === 'edit' && initialProduct
        ? `/api/admin/products/${initialProduct.id}`
        : '/api/admin/products';
    const method = mode === 'edit' ? 'PATCH' : 'POST';

    const res = await apiFetch(endpoint, {
      method,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    setBusyMsg('');

    if (!res.ok || !res.data.success || !res.data.data) {
      setErrorMsg(res.data.error || 'Could not save product.');
      return;
    }

    setIsActive(activeFlag);
    initialSnapshotRef.current = JSON.stringify({
      name: payload.name,
      slug: res.data.data.slug,
      brand: payload.brand,
      categorySlug: payload.categorySlug,
      cashPriceText,
      oldPriceText,
      minAdvanceMode,
      minAdvanceValueText,
      stock: String(payload.stock),
      warranty: payload.warranty,
      shortDescription: payload.shortDescription,
      description: payload.description,
      descriptionUrdu: payload.descriptionUrdu,
      seoTitle: payload.seoTitle,
      seoDescription: payload.seoDescription,
      tagsText,
      isFeatured,
      isActive: activeFlag,
      specs: cleanSpecs.length > 0 ? cleanSpecs : [{ key: '', value: '' }],
      installmentAvailable,
      planRows: serializePlanSnapshot(planRows),
      images: payload.images,
    });

    if (res.data.data.planHistory) {
      setPlanHistoryState(res.data.data.planHistory);
    }
    setOkMsg(saveAsDraft ? 'Saved as inactive draft.' : 'Product saved and published.');
    await onSaved(res.data.data, mode === 'create');
  }

  function handleBackAttempt() {
    if (isDirty) {
      setLeaveConfirmOpen(true);
      return;
    }
    onBack();
  }

  return (
    <div className="stack-md product-editor-page" onPaste={handleClipboardPaste}>
      {/* Top Action Header */}
      <div className="card product-form-header">
        <div className="row-wrap">
          <button type="button" onClick={handleBackAttempt} className="btn btn-outline btn-sm">
            <ArrowLeft size={16} />
            <span>Back to Catalogue</span>
          </button>
          <div>
            <p className="text-xs text-muted fw-600">
              {mode === 'edit' ? `Editing /admin/products/${initialProduct?.id}` : 'Creating /admin/products/new'}
              {isDirty && <span className="badge-text-warn"> · Unsaved changes</span>}
            </p>
            <h2 className="page-title">
              {mode === 'edit' ? `Edit Product: ${initialProduct?.name}` : 'Add New Product'}
            </h2>
          </div>
        </div>

        <div className="row-wrap product-form-desktop-actions">
          {mode === 'edit' && initialProduct && onDuplicate && (
            <div className="row-wrap">
              <label className="checkbox-row text-xs">
                <input
                  type="checkbox"
                  checked={duplicateKeepImages}
                  onChange={(e) => setDuplicateKeepImages(e.target.checked)}
                  className="checkbox-input"
                />
                <span>Keep images</span>
              </label>
              <button
                type="button"
                onClick={() => onDuplicate(initialProduct, duplicateKeepImages)}
                className="btn btn-outline btn-sm"
              >
                <Copy size={15} />
                <span>Duplicate Product</span>
              </button>
            </div>
          )}
          <button
            type="button"
            disabled={Boolean(busyMsg)}
            onClick={() => void handleSubmit(true)}
            className="btn btn-outline-dark btn-sm"
          >
            Save as Draft (Inactive)
          </button>
          <button
            type="button"
            disabled={Boolean(busyMsg)}
            onClick={() => void handleSubmit(false)}
            className="btn btn-primary"
          >
            <Save size={16} />
            <span>{mode === 'edit' ? 'Save Changes' : 'Save & Publish'}</span>
          </button>
        </div>
      </div>

      {leaveConfirmOpen && (
        <div className="alert alert-warning row-between">
          <span>You have unsaved changes. Leave without saving?</span>
          <div className="row-wrap">
            <button type="button" onClick={() => setLeaveConfirmOpen(false)} className="btn btn-outline btn-sm">
              Stay &amp; Keep Editing
            </button>
            <button type="button" onClick={onBack} className="btn btn-danger btn-sm">
              Discard Changes
            </button>
          </div>
        </div>
      )}

      {busyMsg && <div className="alert alert-info">{busyMsg}</div>}
      {errorMsg && <div className="alert alert-danger">{errorMsg}</div>}
      {okMsg && (
        <div className="alert alert-success">
          <CheckCircle2 size={16} />
          <span>{okMsg}</span>
        </div>
      )}

      {/* SECTION 1: BASIC DETAILS & AI WRITER */}
      <div className="card stack-md">
        <div className="row-between divider-bottom">
          <h3 className="card-title">1. Product Information &amp; Descriptions</h3>
          <div className="row-wrap">
            <button type="button" onClick={() => void handleAiWrite()} className="btn btn-outline-primary btn-sm">
              <Sparkles size={14} />
              <span>Write with AI</span>
            </button>
            <button type="button" onClick={() => void handleTranslateToUrdu()} className="btn btn-outline btn-sm">
              <Languages size={14} className="badge-text-primary" />
              <span>EN &rarr; UR</span>
            </button>
          </div>
        </div>

        <div className="form-grid">
          <div>
            <label htmlFor="prod-name" className="label">Product Name *</label>
            <input
              id="prod-name"
              required
              placeholder="e.g. Zaxmco X9 Pro 5G (128GB)"
              value={name}
              onChange={(e) => {
                const val = e.target.value;
                setName(val);
                if (!slugTouched) setSlug(slugifyName(val));
              }}
              className="input"
            />
          </div>

          <div>
            <div className="row-between">
              <label htmlFor="prod-slug" className="label">URL Slug (unique)</label>
              <button
                type="button"
                onClick={() => {
                  setSlugTouched(false);
                  setSlug(slugifyName(name));
                }}
                className="btn-link-inline"
              >
                Auto from name
              </button>
            </div>
            <input
              id="prod-slug"
              placeholder="zaxmco-x9-pro-5g"
              value={slug}
              onChange={(e) => {
                setSlugTouched(true);
                setSlug(e.target.value);
              }}
              className="input font-mono-num"
            />
          </div>

          <div>
            <label htmlFor="prod-brand" className="label">Brand *</label>
            <input
              id="prod-brand"
              required
              placeholder="e.g. Zaxmco, Honda, Dawlance"
              value={brand}
              onChange={(e) => setBrand(e.target.value)}
              className="input"
            />
          </div>

          <div>
            <label htmlFor="prod-cat" className="label">Category *</label>
            <select
              id="prod-cat"
              value={categorySlug}
              onChange={(e) => setCategorySlug(e.target.value)}
              className="select"
            >
              {categories.map((c) => (
                <option key={c.slug} value={c.slug}>
                  {c.name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="prod-stock" className="label">Stock Quantity</label>
            <input
              id="prod-stock"
              type="number"
              min={0}
              value={stock}
              onChange={(e) => setStock(e.target.value)}
              className="input font-mono-num"
            />
          </div>

          <div>
            <label htmlFor="prod-warranty" className="label">Warranty</label>
            <input
              id="prod-warranty"
              placeholder="1 Year Official Warranty"
              value={warranty}
              onChange={(e) => setWarranty(e.target.value)}
              className="input"
            />
          </div>

          <div className="form-span-full">
            <label htmlFor="prod-keywords" className="label">Keywords for AI Writer (optional)</label>
            <input
              id="prod-keywords"
              placeholder="e.g. 5000mAh battery, PTA approved, dual SIM, 128GB"
              value={keywords}
              onChange={(e) => setKeywords(e.target.value)}
              className="input"
            />
          </div>

          <div className="form-span-full">
            <label htmlFor="prod-short" className="label">Short Description</label>
            <textarea
              id="prod-short"
              rows={2}
              placeholder="Concise summary shown on product cards"
              value={shortDescription}
              onChange={(e) => setShortDescription(e.target.value)}
              className="textarea"
            />
          </div>

          <div className="form-span-full">
            <label htmlFor="prod-desc" className="label">Full Description (English)</label>
            <textarea
              id="prod-desc"
              rows={3}
              placeholder="Detailed features, box contents, and warranty notes"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className="textarea"
            />
          </div>

          <div className="form-span-full">
            <label htmlFor="prod-urdu" className="label">Urdu Description (اردو تفصیل)</label>
            <textarea
              id="prod-urdu"
              rows={2}
              dir="rtl"
              placeholder="پروڈکٹ کی تفصیل اردو میں"
              value={descriptionUrdu}
              onChange={(e) => setDescriptionUrdu(e.target.value)}
              className="textarea"
            />
          </div>

          <div>
            <label htmlFor="prod-seo-title" className="label">SEO Title</label>
            <input
              id="prod-seo-title"
              placeholder="Auto-filled on save if empty"
              value={seoTitle}
              onChange={(e) => setSeoTitle(e.target.value)}
              className="input"
            />
          </div>

          <div>
            <label htmlFor="prod-tags" className="label">Tags (comma separated)</label>
            <input
              id="prod-tags"
              placeholder="phone, 5g, pta approved"
              value={tagsText}
              onChange={(e) => setTagsText(e.target.value)}
              className="input"
            />
          </div>

          <div className="form-span-full">
            <label htmlFor="prod-seo-desc" className="label">SEO Meta Description</label>
            <input
              id="prod-seo-desc"
              placeholder="Short search engine description"
              value={seoDescription}
              onChange={(e) => setSeoDescription(e.target.value)}
              className="input"
            />
          </div>

          <div className="row-wrap form-span-full">
            <label className="checkbox-row">
              <input
                type="checkbox"
                checked={isActive}
                onChange={(e) => setIsActive(e.target.checked)}
                className="checkbox-input"
              />
              <span className="fw-600">Active (Visible in Public Store)</span>
            </label>
            <label className="checkbox-row">
              <input
                type="checkbox"
                checked={isFeatured}
                onChange={(e) => setIsFeatured(e.target.checked)}
                className="checkbox-input"
              />
              <span className="fw-600">Featured on Home Page</span>
            </label>
          </div>
        </div>

        {/* Dynamic Specs Key/Value Rows */}
        <div className="divider-top stack-sm">
          <div className="row-between">
            <h4 className="text-sm fw-700">Specifications (Key / Value)</h4>
            <button
              type="button"
              onClick={() => setSpecs((prev) => [...prev, { key: '', value: '' }])}
              className="btn btn-outline btn-sm"
            >
              <Plus size={14} />
              <span>Add Spec Row</span>
            </button>
          </div>
          <div className="stack-xs">
            {specs.map((sp, idx) => (
              <div key={idx} className="spec-edit-row">
                <input
                  placeholder="Spec name (e.g. RAM / Storage)"
                  value={sp.key}
                  onChange={(e) =>
                    setSpecs((prev) => prev.map((x, i) => (i === idx ? { ...x, key: e.target.value } : x)))
                  }
                  className="input"
                />
                <input
                  placeholder="Value (e.g. 8GB / 128GB)"
                  value={sp.value}
                  onChange={(e) =>
                    setSpecs((prev) => prev.map((x, i) => (i === idx ? { ...x, value: e.target.value } : x)))
                  }
                  className="input"
                />
                <button
                  type="button"
                  aria-label="Remove spec row"
                  onClick={() => setSpecs((prev) => prev.filter((_, i) => i !== idx))}
                  className="icon-btn icon-btn--danger"
                >
                  <Trash2 size={16} />
                </button>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* SECTION 2: CASH PRICE & MINIMUM ADVANCE */}
      <div className="card stack-md">
        <div className="divider-bottom">
          <h3 className="card-title">2. Cash Price &amp; Minimum Advance</h3>
          <p className="text-xs text-muted">
            Cash price is required as a whole rupee amount. Minimum advance can be shop default, a percentage, or a fixed rupee amount.
          </p>
        </div>

        <div className="form-grid">
          <div>
            <label htmlFor="prod-cash-price" className="label">Cash Price (Rs.) *</label>
            <input
              id="prod-cash-price"
              inputMode="numeric"
              required
              placeholder="e.g. 50,000"
              value={cashPriceText}
              onChange={(e) => handleCashPriceChange(formatGroupedDigits(e.target.value))}
              className="input font-mono-num"
            />
            <p className="text-xs text-muted mt-xs">
              Parsed: <strong className="font-mono-num">{formatRs(cashPrice)}</strong>
            </p>
          </div>

          <div>
            <label htmlFor="prod-old-price" className="label">Old Price (Rs., optional strike-through)</label>
            <input
              id="prod-old-price"
              inputMode="numeric"
              placeholder="e.g. 55,000"
              value={oldPriceText}
              onChange={(e) => setOldPriceText(formatGroupedDigits(e.target.value))}
              className="input font-mono-num"
            />
            {oldPrice > cashPrice && cashPrice > 0 && (
              <p className="text-xs mt-xs">
                Preview:{' '}
                <span className="price-old-strike font-mono-num">{formatRs(oldPrice)}</span>{' '}
                <strong className="font-mono-num badge-text-primary">{formatRs(cashPrice)}</strong>
              </p>
            )}
          </div>

          <div className="form-span-full stack-xs">
            <label className="label">Minimum Advance</label>
            <div className="row-wrap">
              <button
                type="button"
                onClick={() => setMinAdvanceMode('default')}
                className={`tab-chip ${minAdvanceMode === 'default' ? 'tab-chip--active' : ''}`}
              >
                Shop Default ({settings.minAdvancePercent}%)
              </button>
              <button
                type="button"
                onClick={() => {
                  setMinAdvanceMode('percent');
                  if (minAdvanceMode === 'fixed') setMinAdvanceValueText(String(settings.minAdvancePercent));
                }}
                className={`tab-chip ${minAdvanceMode === 'percent' ? 'tab-chip--active' : ''}`}
              >
                Custom Percent (%)
              </button>
              <button
                type="button"
                onClick={() => {
                  setMinAdvanceMode('fixed');
                  if (minAdvanceMode !== 'fixed') {
                    setMinAdvanceValueText(effectiveMinAdvance ? effectiveMinAdvance.toLocaleString('en-PK') : '10,000');
                  }
                }}
                className={`tab-chip ${minAdvanceMode === 'fixed' ? 'tab-chip--active' : ''}`}
              >
                Fixed Amount (Rs.)
              </button>
            </div>

            {minAdvanceMode === 'percent' && (
              <div className="advance-mode-input">
                <input
                  aria-label="Minimum advance percentage"
                  type="number"
                  min={0}
                  max={90}
                  step="0.5"
                  value={minAdvanceValueText}
                  onChange={(e) => setMinAdvanceValueText(e.target.value)}
                  className="input font-mono-num"
                />
                <span className="text-xs text-muted">
                  % (= <strong className="font-mono-num">{formatRs(effectiveMinAdvance)}</strong> on this cash price)
                </span>
              </div>
            )}

            {minAdvanceMode === 'fixed' && (
              <div className="advance-mode-input">
                <input
                  aria-label="Minimum advance fixed amount in Rs"
                  inputMode="numeric"
                  placeholder="e.g. 10,000"
                  value={minAdvanceValueText}
                  onChange={(e) => setMinAdvanceValueText(formatGroupedDigits(e.target.value))}
                  className="input font-mono-num"
                />
                <span className="text-xs text-muted">
                  Effective minimum advance: <strong className="font-mono-num">{formatRs(effectiveMinAdvance)}</strong>
                </span>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* SECTION 3: SPREADSHEET INSTALLMENT PLAN TABLE EDITOR (FIXED PRICE OR PERCENTAGE) */}
      <div className="card stack-md">
        <div className="row-between divider-bottom">
          <div>
            <h3 className="card-title">3. Installment Plans (Fixed Shop Rates or Markup %)</h3>
            <p className="text-xs text-muted">
              Type fixed monthly kist / total payable OR markup %. Type any two of Kist, Total Payable, and Markup % — the rest auto-calculates.
            </p>
          </div>
          <label className="checkbox-row">
            <input
              type="checkbox"
              checked={installmentAvailable}
              onChange={(e) => setInstallmentAvailable(e.target.checked)}
              className="checkbox-input"
            />
            <span className="fw-700 text-sm">Installment available</span>
          </label>
        </div>

        {!installmentAvailable ? (
          <div className="alert alert-info">
            Installment is turned off for this product. The store will display it as <strong>Cash Purchase Only</strong>.
          </div>
        ) : (
          <>
            {/* Quick Month Chips */}
            <div className="stack-xs">
              <div className="row-between">
                <span className="text-xs fw-700 text-muted">Quick Add Months:</span>
                <span className="text-xs text-muted fw-600">
                  {planRows.length > 0 ? `${planRows.length} custom plan(s)` : 'Using shop default plans from Settings'}
                </span>
              </div>
              <div className="row-wrap">
                {QUICK_MONTH_CHIPS.map((m) => {
                  const exists = planRows.some((r) => Number(r.months) === m);
                  return (
                    <button
                      key={m}
                      type="button"
                      disabled={exists}
                      onClick={() => handleAddPlanRow(m)}
                      className={`tab-chip ${exists ? 'tab-chip--active' : ''}`}
                    >
                      {exists ? `✓ ${m}m` : `+ ${m}m`}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Spreadsheet Action Toolbar */}
            <div className="row-between">
              <div className="row-wrap">
                <button type="button" onClick={() => handleAddPlanRow()} className="btn btn-primary btn-sm">
                  <Plus size={14} />
                  <span>Add row</span>
                </button>
                <button type="button" onClick={() => setExtractModalOpen(true)} className="btn btn-accent btn-sm">
                  <FileSpreadsheet size={14} />
                  <span>Fill from price list</span>
                </button>
                <button type="button" onClick={() => setPasteBoxOpen((v) => !v)} className="btn btn-outline-primary btn-sm">
                  <ClipboardPaste size={14} />
                  <span>Paste from Excel / Sheets</span>
                </button>
                {allProducts.length > 0 && (
                  <button type="button" onClick={() => setCopyProductModalOpen(true)} className="btn btn-outline btn-sm">
                    <Copy size={14} />
                    <span>Copy from product</span>
                  </button>
                )}
                <button type="button" onClick={handleCopyShopDefaults} className="btn btn-outline btn-sm">
                  Copy shop defaults
                </button>
                <button type="button" onClick={handleSortPlans} className="btn btn-outline btn-sm">
                  Sort
                </button>
                {planRows.length > 0 && (
                  <button type="button" onClick={handleRemoveAllPlans} className="btn btn-outline-danger btn-sm">
                    Remove all
                  </button>
                )}
              </div>

              <div className="row-wrap">
                {mode === 'edit' && initialProduct && planHistoryState.length > 0 && (
                  <button type="button" onClick={() => setHistoryOpen((v) => !v)} className="btn btn-outline btn-sm">
                    <History size={14} />
                    <span>Plan History ({planHistoryState.length})</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => void handleOpenApplyCategoryPreview()}
                  className="btn btn-outline-dark btn-sm"
                >
                  <Layers size={14} />
                  <span>Apply to category</span>
                </button>
              </div>
            </div>

            {/* Apply Same Advance Inline Bar */}
            {planRows.length > 0 && (
              <div className="surface-muted apply-advance-inline">
                <label htmlFor="bulk-adv-all" className="text-xs fw-600">
                  Apply same advance to all rows (Rs.):
                </label>
                <input
                  id="bulk-adv-all"
                  inputMode="numeric"
                  placeholder={effectiveMinAdvance.toLocaleString('en-PK')}
                  value={bulkAdvanceText}
                  onChange={(e) => setBulkAdvanceText(formatGroupedDigits(e.target.value))}
                  className="input w-compact-price font-mono-num"
                />
                <button type="button" onClick={handleApplyAdvanceToAllRows} className="btn btn-outline-primary btn-sm">
                  Apply to all rows
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setBulkAdvanceText('');
                    setPlanRows((prev) =>
                      prev.map((row) =>
                        recalculatePlanRow({ ...row, advanceText: '' }, 'advance', cashPrice, effectiveMinAdvance)
                      )
                    );
                  }}
                  className="btn btn-outline btn-sm"
                >
                  Clear per-row advance
                </button>
              </div>
            )}

            {/* Paste From Excel / Google Sheets Box */}
            {pasteBoxOpen && (
              <div className="surface-soft-primary stack-sm">
                <div className="row-between">
                  <label htmlFor="paste-sheet-box" className="label mb-0">
                    Paste rows from Excel or Google Sheets (<code>Months [Tab] Advance [Tab] Monthly Kist [Tab] Total Payable [Tab] Note</code>)
                  </label>
                  <button type="button" onClick={() => setPasteBoxOpen(false)} className="btn-link-inline">
                    Close
                  </button>
                </div>
                <textarea
                  id="paste-sheet-box"
                  rows={4}
                  value={pasteSheetText}
                  onChange={(e) => setPasteSheetText(e.target.value)}
                  className="textarea font-mono-num"
                />
                <div className="row-end">
                  <button type="button" onClick={handleParseSpreadsheetPaste} className="btn btn-primary btn-sm">
                    Parse Rows Into Table
                  </button>
                </div>
              </div>
            )}

            {/* Plan History Viewer (Last 10 Versions) */}
            {historyOpen && planHistoryState.length > 0 && (
              <div className="surface-muted stack-sm">
                <div className="row-between">
                  <h4 className="text-sm fw-700">Saved Plan History (Last {planHistoryState.length})</h4>
                  <button type="button" onClick={() => setHistoryOpen(false)} className="btn-link-inline">
                    Hide
                  </button>
                </div>
                <div className="stack-xs">
                  {planHistoryState.map((entry) => (
                    <div key={entry.id} className="card row-between text-xs">
                      <div className="stack-xs">
                        <p className="fw-700">
                          {formatDatePK(entry.updatedAt)} · <span className="badge-text-primary">{entry.summary}</span> ·{' '}
                          <span className="text-muted">by {entry.updatedBy}</span>
                        </p>
                        <p className="text-muted font-mono-num">
                          {entry.plans && entry.plans.length > 0
                            ? entry.plans
                                .map((p) =>
                                  p.mode === 'fixed' && p.kist
                                    ? `${p.months}m: Rs.${p.kist.toLocaleString('en-PK')}`
                                    : `${p.months}m: ${p.markupPercent}%`
                                )
                                .join(' | ')
                            : 'Shop default plans'}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => void handleRestorePlanHistory(entry.id)}
                        className="btn btn-outline-primary btn-sm"
                      >
                        <RotateCcw size={14} />
                        <span>Restore</span>
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {parsedPlansResult.errors.length > 0 && (
              <div className="alert alert-danger">
                <span>{parsedPlansResult.errors[0]}</span>
              </div>
            )}

            {parsedPlansResult.warnings.length > 0 && (
              <div className="alert alert-warning">
                <AlertTriangle size={16} />
                <span>{parsedPlansResult.warnings[0]}</span>
              </div>
            )}

            {/* SPREADSHEET PLAN TABLE (Desktop scroll table, Mobile stacked card rows) */}
            {planRows.length > 0 && (
              <div className="table-scroll">
                <table className="data-table plan-sheet-table">
                  <thead>
                    <tr>
                      <th>Active</th>
                      <th>Months</th>
                      <th>Advance (Rs.)</th>
                      <th>Monthly Kist</th>
                      <th>Total Payable</th>
                      <th>Markup %</th>
                      <th>Mode / Advance</th>
                      <th>Note</th>
                      <th>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {planRows.map((row, idx) => {
                      const rowErr = parsedPlansResult.rowErrors[row.uid];
                      const kistIsTyped = row.typedFields.includes('kist');
                      const totalIsTyped = row.typedFields.includes('totalPayable');
                      const pctIsTyped = row.typedFields.includes('markupPercent');
                      return (
                        <tr key={row.uid} className={rowErr ? 'plan-sheet-row--error' : ''}>
                          <td data-label="Active">
                            <input
                              type="checkbox"
                              aria-label={`Toggle ${row.months} months plan`}
                              checked={row.isActive}
                              onChange={(e) => handleUpdatePlanCell(idx, { isActive: e.target.checked })}
                              className="checkbox-input"
                            />
                          </td>
                          <td data-label="Months">
                            <input
                              type="number"
                              min={1}
                              max={36}
                              step={1}
                              aria-label="Months"
                              value={row.months}
                              onChange={(e) => handleUpdatePlanCell(idx, { months: e.target.value }, 'months')}
                              className="input w-compact-num font-mono-num"
                            />
                          </td>
                          <td data-label="Advance (Rs.)">
                            <input
                              inputMode="numeric"
                              aria-label="Plan advance Rs"
                              placeholder={effectiveMinAdvance.toLocaleString('en-PK')}
                              value={row.advanceText}
                              onChange={(e) =>
                                handleUpdatePlanCell(idx, { advanceText: formatGroupedDigits(e.target.value) }, 'advance')
                              }
                              className="input w-compact-price font-mono-num"
                            />
                          </td>
                          <td data-label="Monthly Kist">
                            <div className="sheet-cell-stack">
                              <input
                                inputMode="numeric"
                                aria-label="Monthly kist Rs"
                                placeholder="e.g. 7,500"
                                value={row.kistText}
                                onChange={(e) =>
                                  handleUpdatePlanCell(idx, { kistText: formatGroupedDigits(e.target.value) }, 'kist')
                                }
                                className={`input w-compact-price font-mono-num ${rowErr ? 'extract-cell--error' : ''}`}
                              />
                              <span className={kistIsTyped ? 'typed-pill' : 'auto-pill'}>
                                {kistIsTyped ? 'Typed' : 'Auto'}
                              </span>
                            </div>
                          </td>
                          <td data-label="Total Payable">
                            <div className="sheet-cell-stack">
                              <input
                                inputMode="numeric"
                                aria-label="Total payable Rs"
                                placeholder="e.g. 90,000"
                                value={row.totalPayableText}
                                onChange={(e) =>
                                  handleUpdatePlanCell(
                                    idx,
                                    { totalPayableText: formatGroupedDigits(e.target.value) },
                                    'totalPayable'
                                  )
                                }
                                className={`input w-compact-price font-mono-num ${rowErr ? 'extract-cell--error' : ''}`}
                              />
                              <span className={totalIsTyped ? 'typed-pill' : 'auto-pill'}>
                                {totalIsTyped ? 'Typed' : 'Auto'}
                              </span>
                            </div>
                          </td>
                          <td data-label="Markup %">
                            <div className="sheet-cell-stack">
                              <input
                                type="number"
                                min={0}
                                max={100}
                                step="0.1"
                                aria-label="Markup percent"
                                value={row.markupPercentText}
                                onChange={(e) =>
                                  handleUpdatePlanCell(idx, { markupPercentText: e.target.value }, 'markupPercent')
                                }
                                className="input w-compact-num font-mono-num"
                              />
                              <span className={pctIsTyped ? 'typed-pill' : 'auto-pill'}>
                                {pctIsTyped ? 'Typed' : 'Auto'}
                              </span>
                            </div>
                          </td>
                          <td data-label="Mode / Advance">
                            <div className="sheet-cell-stack">
                              <select
                                aria-label="Plan calculation mode"
                                value={row.mode}
                                onChange={(e) => {
                                  const nextMode = e.target.value as PlanMode;
                                  handleUpdatePlanCell(
                                    idx,
                                    {
                                      mode: nextMode,
                                      typedFields: nextMode === 'fixed' ? ['kist'] : ['markupPercent'],
                                    },
                                    nextMode === 'fixed' ? 'kist' : 'markupPercent'
                                  );
                                }}
                                className="select w-compact-price"
                              >
                                <option value="fixed">Fixed Price</option>
                                <option value="percent">Percent %</option>
                              </select>
                              <select
                                aria-label="Customer advance rule"
                                value={row.advanceMode}
                                onChange={(e) =>
                                  handleUpdatePlanCell(idx, {
                                    advanceMode: e.target.value as PlanAdvanceMode,
                                  })
                                }
                                className="select w-compact-price"
                              >
                                <option value="fixed">Fixed Adv</option>
                                <option value="flexible">Flex Adv</option>
                              </select>
                            </div>
                          </td>
                          <td data-label="Note">
                            <input
                              aria-label="Plan note"
                              placeholder="e.g. Popular"
                              value={row.note}
                              onChange={(e) => handleUpdatePlanCell(idx, { note: e.target.value })}
                              className="input w-compact-price"
                            />
                          </td>
                          <td data-label="Actions">
                            <div className="row-wrap">
                              <button
                                type="button"
                                title="Duplicate row"
                                aria-label={`Duplicate ${row.months} month row`}
                                onClick={() => handleDuplicatePlanRow(idx)}
                                className="icon-btn"
                              >
                                <Copy size={14} />
                              </button>
                              <button
                                type="button"
                                aria-label={`Remove ${row.months} month plan`}
                                onClick={() => setPlanRows((prev) => prev.filter((_, i) => i !== idx))}
                                className="icon-btn icon-btn--danger"
                              >
                                <Trash2 size={15} />
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}

            {/* LIVE CUSTOMER PREVIEW CARDS + DETAILED TABLE */}
            <div className="divider-top stack-md">
              <div className="row-between">
                <div>
                  <h4 className="text-sm fw-700">Live Installment Preview (Matches Public Page)</h4>
                  <p className="text-xs text-muted">
                    Calculated with shared <code>calculateInstallment</code> rules. Fixed-advance rows stay locked at their set advance.
                  </p>
                </div>
                <div className="row-wrap">
                  <label htmlFor="example-adv-input" className="text-xs fw-600">
                    Example advance (Rs.):
                  </label>
                  <input
                    id="example-adv-input"
                    inputMode="numeric"
                    value={exampleAdvanceText}
                    onChange={(e) => {
                      setExampleAdvanceTouched(true);
                      setExampleAdvanceText(formatGroupedDigits(e.target.value));
                    }}
                    className="input w-compact-price font-mono-num"
                  />
                  {exampleAdvanceTouched && (
                    <button
                      type="button"
                      onClick={() => {
                        setExampleAdvanceTouched(false);
                        setExampleAdvanceText(effectiveMinAdvance.toLocaleString('en-PK'));
                      }}
                      className="btn btn-outline btn-sm"
                    >
                      Reset Min ({formatRs(effectiveMinAdvance)})
                    </button>
                  )}
                </div>
              </div>

              {previewRows.length === 0 ? (
                <p className="text-xs text-muted">Add at least one active plan to preview monthly kist amounts.</p>
              ) : (
                <>
                  {/* Customer Card Format Preview */}
                  <div className="customer-preview-cards">
                    {previewRows.map(({ plan, terms }) => (
                      <div key={plan.months} className="surface-warm stack-xs text-xs">
                        <div className="row-between">
                          <span className="fw-700 badge-text-primary">
                            {formatRs(terms.kist)} × {terms.months} months
                          </span>
                          <span className="text-muted">
                            {terms.advanceMode === 'fixed' ? 'Fixed adv' : 'Flex adv'}
                          </span>
                        </div>
                        <p className="font-mono-num">
                          Advance {formatRs(terms.advance)} · Total {formatRs(terms.totalPayable)}
                          {terms.lastKist !== terms.kist ? ` · Last ${formatRs(terms.lastKist)}` : ''}
                        </p>
                        {terms.note && <p className="text-accent-ink fw-600">{terms.note}</p>}
                      </div>
                    ))}
                  </div>

                  <div className="table-scroll preview-table-wrap">
                    <table className="data-table">
                      <thead>
                        <tr>
                          <th>Months</th>
                          <th>Type</th>
                          <th className="text-end">Percent</th>
                          <th className="text-end">Advance</th>
                          <th className="text-end">Financed</th>
                          <th className="text-end">Markup</th>
                          <th className="text-end">Total Payable</th>
                          <th className="text-end">Monthly Kist</th>
                          <th className="text-end">Last Kist</th>
                          <th className="text-end">Grand Total</th>
                        </tr>
                      </thead>
                      <tbody>
                        {previewRows.map(({ plan, terms }) => (
                          <tr key={plan.months}>
                            <td className="fw-700">{terms.months}m</td>
                            <td className="text-xs">
                              {terms.mode === 'fixed' ? 'Fixed' : 'Percent'} ·{' '}
                              {terms.advanceMode === 'fixed' ? 'Locked Adv' : 'Flex Adv'}
                            </td>
                            <td className="text-end font-mono-num">{terms.markupPercent}%</td>
                            <td className="text-end font-mono-num">{formatRs(terms.advance)}</td>
                            <td className="text-end font-mono-num">{formatRs(terms.financed)}</td>
                            <td className="text-end font-mono-num">{formatRs(terms.markup)}</td>
                            <td className="text-end font-mono-num">{formatRs(terms.totalPayable)}</td>
                            <td className="text-end font-mono-num badge-text-primary fw-700">
                              {formatRs(terms.kist)}
                            </td>
                            <td className="text-end font-mono-num">{formatRs(terms.lastKist)}</td>
                            <td className="text-end font-mono-num fw-700">{formatRs(terms.grandTotal)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </>
              )}
            </div>
          </>
        )}
      </div>

      {/* Modals for Price List Extraction, Copy Product Plans & Category Bulk Apply */}
      {extractModalOpen && (
        <PlanExtractModal
          mode="single"
          authToken={authToken}
          categories={categories}
          products={allProducts}
          existingCashPrice={cashPrice}
          existingProductName={name}
          onClose={() => setExtractModalOpen(false)}
          onApplySingle={handleApplyFromExtractModal}
        />
      )}

      {copyProductModalOpen && (
        <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="Copy plans from another product">
          <div className="modal-dialog">
            <div className="modal-header">
              <h3 className="card-title">Copy Installment Plans From Another Product</h3>
              <button
                type="button"
                aria-label="Close copy plans dialog"
                onClick={() => setCopyProductModalOpen(false)}
                className="icon-btn"
              >
                <X size={18} />
              </button>
            </div>
            <div className="modal-body stack-sm">
              <div className="search-input-wrap">
                <Search className="search-icon" />
                <input
                  placeholder="Search product by name or brand..."
                  value={copyProductSearch}
                  onChange={(e) => setCopyProductSearch(e.target.value)}
                  className="input search-input"
                />
              </div>
              <div className="stack-xs">
                {allProducts
                  .filter((p) => p.id !== initialProduct?.id)
                  .filter((p) => {
                    const q = copyProductSearch.trim().toLowerCase();
                    if (!q) return true;
                    return `${p.name} ${p.brand}`.toLowerCase().includes(q);
                  })
                  .slice(0, 15)
                  .map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => handleCopyPlansFromProduct(p)}
                      className="card text-start row-between"
                    >
                      <div>
                        <p className="text-sm fw-700">{p.name}</p>
                        <p className="text-xs text-muted">
                          {p.brand} · Cash {formatRs(p.cashPrice)}
                        </p>
                      </div>
                      <span className="text-xs badge-text-primary fw-600">
                        {p.customPlans?.length ? `${p.customPlans.length} custom plan(s)` : 'Shop defaults'}
                      </span>
                    </button>
                  ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {applyCategoryConfirmOpen && (
        <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="Apply plans to category">
          <div className="modal-dialog">
            <div className="modal-header">
              <h3 className="card-title">Apply Plans to Entire Category</h3>
              <button
                type="button"
                aria-label="Close category confirmation"
                onClick={() => setApplyCategoryConfirmOpen(false)}
                className="icon-btn"
              >
                <X size={18} />
              </button>
            </div>
            <div className="modal-body stack-sm">
              <p className="text-sm prose-copy">
                This will {planRows.length > 0 ? 'overwrite custom installment plans' : 'reset to Shop Default Plans'} for all{' '}
                <strong>
                  {applyCategoryPreview?.productCount ??
                    allProducts.filter((p) => p.categorySlug === categorySlug).length}
                </strong>{' '}
                product(s) in{' '}
                <strong>
                  {applyCategoryPreview?.categoryName ||
                    categories.find((c) => c.slug === categorySlug)?.name ||
                    categorySlug}
                </strong>{' '}
                and snapshot their previous plans into Plan History.
              </p>
              {applyCategoryPreview && applyCategoryPreview.sampleProducts.length > 0 && (
                <p className="text-xs text-muted">
                  Includes: {applyCategoryPreview.sampleProducts.join(', ')}
                  {applyCategoryPreview.productCount > applyCategoryPreview.sampleProducts.length
                    ? `, +${applyCategoryPreview.productCount - applyCategoryPreview.sampleProducts.length} more`
                    : ''}
                </p>
              )}
              {parsedPlansResult.validRows.some((r) => r.mode === 'fixed') && (
                <div className="alert alert-warning text-xs">
                  Note: You have fixed-rupee plans. Any product in this category whose financed amount exceeds a fixed total payable will cancel the category-wide apply safely with an error.
                </div>
              )}
              <div className="row-end">
                <button
                  type="button"
                  onClick={() => setApplyCategoryConfirmOpen(false)}
                  className="btn btn-outline btn-sm"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={Boolean(busyMsg)}
                  onClick={() => void handleApplyPlansToCategory()}
                  className="btn btn-primary btn-sm"
                >
                  Confirm &amp; Apply to Category
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* SECTION 4: IMAGES (DEVICE + CAMERA + URL + CLIPBOARD) */}
      <div className="card stack-md">
        <div className="row-between divider-bottom">
          <div>
            <h3 className="card-title">4. Product Images ({images.length} / {MAX_IMAGES})</h3>
            <p className="text-xs text-muted">
              First image is the main product photo. Use only images you own or have permission to use.
            </p>
          </div>
          <span className="text-xs text-muted">Tip: Press Ctrl+V to paste an image directly</span>
        </div>

        {imageErrorMsg && <div className="alert alert-danger">{imageErrorMsg}</div>}

        {uploadProgress !== null && (
          <div className="surface-muted stack-xs">
            <div className="row-between text-xs">
              <span className="fw-600">{uploadStatusText || 'Uploading...'}</span>
              <span className="font-mono-num">{uploadProgress}%</span>
            </div>
            <progress value={uploadProgress} max={100} className="progress-native" />
          </div>
        )}

        <div className="split-2col">
          {/* Device Upload + Camera */}
          <div
            className={`dropzone-box ${isDraggingOverDropzone ? 'dropzone-box--active' : ''}`}
            onDragOver={(e) => {
              e.preventDefault();
              setIsDraggingOverDropzone(true);
            }}
            onDragLeave={() => setIsDraggingOverDropzone(false)}
            onDrop={(e) => {
              e.preventDefault();
              setIsDraggingOverDropzone(false);
              if (e.dataTransfer.files?.length) {
                void processDeviceFiles(e.dataTransfer.files);
              }
            }}
          >
            <ImagePlus size={28} className="icon-primary" />
            <p className="text-sm fw-700">Upload from Device (Drag &amp; Drop)</p>
            <p className="text-xs text-muted">
              JPG, PNG, WEBP only · Max 5 MB before compression (auto-resized to max 1600px)
            </p>
            <div className="row-wrap">
              <button
                type="button"
                disabled={images.length >= MAX_IMAGES}
                onClick={() => fileInputRef.current?.click()}
                className="btn btn-primary btn-sm"
              >
                <Upload size={14} />
                <span>Choose Images</span>
              </button>
              <button
                type="button"
                disabled={images.length >= MAX_IMAGES}
                onClick={() => cameraInputRef.current?.click()}
                className="btn btn-outline-primary btn-sm"
              >
                <Camera size={14} />
                <span>Take Photo</span>
              </button>
            </div>
            <input
              ref={fileInputRef}
              type="file"
              accept="image/jpeg,image/png,image/webp"
              multiple
              className="sr-only-input"
              onChange={(e) => {
                if (e.target.files) void processDeviceFiles(e.target.files);
                e.target.value = '';
              }}
            />
            <input
              ref={cameraInputRef}
              type="file"
              accept="image/*"
              capture="environment"
              className="sr-only-input"
              onChange={(e) => {
                if (e.target.files) void processDeviceFiles(e.target.files);
                e.target.value = '';
              }}
            />
          </div>

          {/* Add from URL (single or multi-line) */}
          <div className="surface-muted stack-sm">
            <label htmlFor="paste-img-urls" className="label mb-0 row-wrap">
              <Link2 size={14} className="icon-primary" />
              <span>Paste image URL (or several URLs, one per line)</span>
            </label>
            <textarea
              id="paste-img-urls"
              rows={3}
              placeholder={'https://example.com/phone-front.jpg\nhttps://example.com/phone-back.jpg'}
              value={urlInput}
              onChange={(e) => setUrlInput(e.target.value)}
              className="textarea font-mono-num"
            />
            <div className="row-between">
              <span className="text-xs text-muted">Downloaded safely on server &amp; stored securely.</span>
              <button
                type="button"
                disabled={images.length >= MAX_IMAGES || uploadProgress !== null}
                onClick={() => void handleImportUrls()}
                className="btn btn-outline-primary btn-sm"
              >
                Add
              </button>
            </div>
          </div>
        </div>

        {/* Thumbnails Grid (drag to reorder + Star Set Main + Delete + Alt Input) */}
        {images.length > 0 && (
          <div className="image-grid-6">
            {images.map((img, idx) => (
              <div
                key={`${idx}-${img.url.slice(0, 32)}`}
                draggable
                onDragStart={() => setDragIndex(idx)}
                onDragOver={(e) => e.preventDefault()}
                onDrop={() => {
                  if (dragIndex !== null) moveImage(dragIndex, idx);
                  setDragIndex(null);
                }}
                className={`image-thumb-card ${idx === 0 ? 'image-thumb-card--main' : ''}`}
              >
                <div className="image-thumb-media">
                  <img
                    src={optimizeImageUrl(img.url, 400)}
                    alt={img.alt || name || `Product image ${idx + 1}`}
                    width={240}
                    height={180}
                    loading="lazy"
                    referrerPolicy="no-referrer"
                  />
                  {idx === 0 && <span className="image-main-pill">Main</span>}
                </div>

                <div className="image-thumb-controls">
                  <div className="row-wrap">
                    <button
                      type="button"
                      title={idx === 0 ? 'Main image' : 'Set as main'}
                      aria-label="Set as main image"
                      onClick={() => setMainImage(idx)}
                      className={`icon-btn ${idx === 0 ? 'badge-text-warn' : ''}`}
                    >
                      <Star size={15} fill={idx === 0 ? 'currentColor' : 'none'} />
                    </button>
                    <button
                      type="button"
                      aria-label="Move image left"
                      disabled={idx === 0}
                      onClick={() => moveImage(idx, idx - 1)}
                      className="icon-btn"
                    >
                      <ArrowLeft size={14} />
                    </button>
                    <button
                      type="button"
                      aria-label="Move image right"
                      disabled={idx === images.length - 1}
                      onClick={() => moveImage(idx, idx + 1)}
                      className="icon-btn"
                    >
                      <ArrowRight size={14} />
                    </button>
                    <button
                      type="button"
                      aria-label="Delete image"
                      onClick={() => removeImage(idx)}
                      className="icon-btn icon-btn--danger"
                    >
                      <Trash2 size={15} />
                    </button>
                  </div>

                  <div className="row-wrap">
                    <input
                      aria-label={`Alt text for image ${idx + 1}`}
                      placeholder="Alt text (optional)"
                      value={img.alt || ''}
                      onChange={(e) =>
                        setImages((prev) =>
                          prev.map((x, i) => (i === idx ? { ...x, alt: e.target.value } : x))
                        )
                      }
                      className="input"
                    />
                    <button
                      type="button"
                      onClick={() => void handleGenerateAltForImage(idx)}
                      className="btn btn-outline btn-sm"
                    >
                      AI Alt
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Mobile Sticky Save Bar */}
      <div className="form-sticky-save-bar">
        <button
          type="button"
          disabled={Boolean(busyMsg)}
          onClick={() => void handleSubmit(true)}
          className="btn btn-outline-dark btn-sm flex-1"
        >
          Save Draft
        </button>
        <button
          type="button"
          disabled={Boolean(busyMsg)}
          onClick={() => void handleSubmit(false)}
          className="btn btn-primary flex-1"
        >
          <Save size={16} />
          <span>{mode === 'edit' ? 'Save Changes' : 'Publish'}</span>
        </button>
      </div>
    </div>
  );
};
