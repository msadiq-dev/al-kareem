'use client';

import React, { useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  FileText,
  Plus,
  RotateCcw,
  Sparkles,
  Trash2,
  Upload,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import {
  formatPriceChangePercent,
  isPriceChangeOverThreshold,
} from '../lib/adminCataloguePure';
import {
  computeNameSimilarity,
  crossCheckExtractedItem,
  formatRs,
  parsePlanCsvText,
} from '../lib/installment';
import type {
  Category,
  ExtractedPlanRow,
  ExtractedProductItem,
  InstallmentPlanOption,
  Product,
} from '../types/store';

interface UploadedPreviewFile {
  name: string;
  mimeType: 'image/jpeg' | 'image/png' | 'image/webp' | 'application/pdf';
  dataUrl: string;
  blob: Blob;
  sizeBytes: number;
}

export interface PlanExtractModalProps {
  mode: 'single' | 'bulk';
  authToken: string | null;
  categories: Category[];
  products: Product[];
  existingCashPrice?: number;
  existingProductName?: string;
  inline?: boolean;
  onClose?: () => void;
  onApplySingle?: (payload: {
    cashPrice?: number;
    advance?: number;
    plans: InstallmentPlanOption[];
  }) => void;
  onBulkApplied?: () => Promise<void>;
}

const MAX_FILES = 5;
const MAX_FILE_BYTES = 5 * 1024 * 1024;
const ZOOM_LEVELS = [75, 100, 125, 150, 200] as const;

const SAMPLE_CSV = [
  'name,cashPrice,advance,months,kist,totalPayable,note',
  'Honda CD 70 (2026),157900,30000,6,23000,138000,6m showroom plan',
  'Honda CD 70 (2026),157900,30000,12,12600,151200,12m standard plan',
  'Dawlance 9191WB Chrome Fridge,92500,20000,12,7250,87000,Fixed shop rate',
].join('\n');

async function resizeImageToDataUrl(
  file: File,
  maxDim = 1600
): Promise<{ dataUrl: string; blob: Blob; mimeType: 'image/jpeg' | 'image/png' | 'image/webp' }> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
        const w = Math.max(1, Math.round(img.width * scale));
        const h = Math.max(1, Math.round(img.height * scale));
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('Could not process image.'));
          return;
        }
        ctx.drawImage(img, 0, 0, w, h);
        const outMime =
          file.type === 'image/png'
            ? 'image/webp'
            : file.type === 'image/webp'
            ? 'image/webp'
            : 'image/jpeg';
        const dataUrl = canvas.toDataURL(outMime, 0.85);
        canvas.toBlob(
          (blob) => {
            if (!blob) {
              reject(new Error(`Could not compress "${file.name}".`));
              return;
            }
            resolve({ dataUrl, blob, mimeType: outMime });
          },
          outMime,
          0.85
        );
      };
      img.onerror = () => reject(new Error(`Could not read image "${file.name}".`));
      img.src = String(reader.result);
    };
    reader.onerror = () => reject(new Error(`Failed reading "${file.name}".`));
    reader.readAsDataURL(file);
  });
}

function readPdfAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error(`Failed reading PDF "${file.name}".`));
    reader.readAsDataURL(file);
  });
}

function downloadSampleCsv() {
  const blob = new Blob(['\uFEFF' + SAMPLE_CSV], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'AlSadie_PriceList_Template.csv';
  a.click();
  URL.revokeObjectURL(url);
}

function statusBadgeClass(status: 'OK' | 'Check' | 'Problem'): string {
  if (status === 'OK') return 'extract-status extract-status--ok';
  if (status === 'Check') return 'extract-status extract-status--check';
  return 'extract-status extract-status--problem';
}

export const PlanExtractModal: React.FC<PlanExtractModalProps> = ({
  mode,
  authToken,
  categories,
  products,
  existingCashPrice,
  existingProductName,
  inline = false,
  onClose,
  onApplySingle,
  onBulkApplied,
}) => {
  const [sourceTab, setSourceTab] = useState<'upload' | 'paste' | 'csv'>('upload');
  const [files, setFiles] = useState<UploadedPreviewFile[]>([]);
  const [activeFileIdx, setActiveFileIdx] = useState(0);
  const [zoomIdx, setZoomIdx] = useState(1); // 100%
  const [rawText, setRawText] = useState(
    'Honda CD 70 Cash: 157,900\nAdvance 30,000 | 10m = 14,800 | 12m = 12,600 | 18m = 9,200'
  );
  const [csvText, setCsvText] = useState(SAMPLE_CSV);
  const [keepPriceList, setKeepPriceList] = useState(false);

  const [busy, setBusy] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [fallbackNotice, setFallbackNotice] = useState('');
  const [extractedItems, setExtractedItems] = useState<ExtractedProductItem[] | null>(null);
  const [extractWarnings, setExtractWarnings] = useState<string[]>([]);
  const [selectedSingleId, setSelectedSingleId] = useState<string>('');
  const [okBanner, setOkBanner] = useState('');

  const filePickerRef = useRef<HTMLInputElement | null>(null);
  const csvPickerRef = useRef<HTMLInputElement | null>(null);

  const zoomPercent = ZOOM_LEVELS[zoomIdx];
  const activePreviewFile = files[activeFileIdx] || files[0] || null;

  function pickDefaultSingleItem(items: ExtractedProductItem[]): string {
    if (items.length === 0) return '';
    if (!existingProductName) return items[0].id;
    let best = items[0];
    let bestScore = computeNameSimilarity(best.productName, existingProductName);
    for (const item of items.slice(1)) {
      const s = computeNameSimilarity(item.productName, existingProductName);
      if (s > bestScore) {
        best = item;
        bestScore = s;
      }
    }
    return best.id;
  }

  async function handleFilesChosen(fileList: FileList | File[]) {
    setErrorMsg('');
    const list = Array.from(fileList);
    if (list.length === 0) return;

    const slots = MAX_FILES - files.length;
    if (slots <= 0) {
      setErrorMsg('Maximum 5 price-list pages allowed per extraction.');
      return;
    }

    const nextFiles: UploadedPreviewFile[] = [];
    for (const f of list.slice(0, slots)) {
      if (f.size > MAX_FILE_BYTES) {
        setErrorMsg(`"${f.name}" exceeds the 5 MB file limit.`);
        continue;
      }
      const mime = f.type.toLowerCase();
      if (mime === 'application/pdf') {
        const dataUrl = await readPdfAsDataUrl(f);
        nextFiles.push({
          name: f.name,
          mimeType: 'application/pdf',
          dataUrl,
          blob: f,
          sizeBytes: f.size,
        });
      } else if (mime === 'image/jpeg' || mime === 'image/jpg' || mime === 'image/png' || mime === 'image/webp') {
        const resized = await resizeImageToDataUrl(f, 1600);
        nextFiles.push({
          name: f.name,
          mimeType: resized.mimeType,
          dataUrl: resized.dataUrl,
          blob: resized.blob,
          sizeBytes: resized.blob.size,
        });
      } else {
        setErrorMsg(`"${f.name}": Only JPG, PNG, WEBP, or PDF files are supported.`);
      }
    }
    if (nextFiles.length > 0) {
      setFiles((prev) => [...prev, ...nextFiles]);
    }
  }

  async function uploadFileDirectToCloudinary(
    fileItem: UploadedPreviewFile,
    headers: Record<string, string>
  ): Promise<{
    name: string;
    mimeType: UploadedPreviewFile['mimeType'];
    publicId: string;
    resourceType: 'image' | 'raw';
  }> {
    const signRes = await fetch('/api/upload/sign', {
      method: 'POST',
      credentials: 'same-origin',
      headers,
      body: JSON.stringify({
        purpose: keepPriceList ? 'price_list' : 'ai_temp',
        mimeType: fileItem.mimeType,
        fileSize: fileItem.blob.size,
      }),
    });
    const signJson = await signRes.json();
    if (!signRes.ok || !signJson.success || !signJson.data?.configured) {
      throw new Error(signJson.message || signJson.error || 'Could not authorize Cloudinary upload.');
    }
    const s = signJson.data;
    const form = new FormData();
    form.append('file', fileItem.blob, fileItem.name);
    form.append('api_key', s.apiKey);
    form.append('timestamp', String(s.timestamp));
    form.append('folder', s.folder);
    form.append('type', s.uploadType);
    if (s.allowedFormats) {
      form.append('allowed_formats', s.allowedFormats);
    }
    form.append('signature', s.signature);

    const cldRes = await fetch(
      `https://api.cloudinary.com/v1_1/${s.cloudName}/${s.resourceType || 'auto'}/upload`,
      { method: 'POST', body: form }
    );
    const cldJson = await cldRes.json();
    if (!cldRes.ok || !cldJson.public_id) {
      throw new Error(cldJson.error?.message || `Cloudinary upload failed for "${fileItem.name}".`);
    }
    return {
      name: fileItem.name,
      mimeType: fileItem.mimeType,
      publicId: cldJson.public_id,
      resourceType: cldJson.resource_type === 'raw' ? 'raw' : 'image',
    };
  }

  async function handleRunAiExtract() {
    setErrorMsg('');
    setFallbackNotice('');
    setOkBanner('');

    if (sourceTab === 'upload' && files.length === 0) {
      setErrorMsg('Upload at least one image or PDF price-list page first.');
      return;
    }
    if (sourceTab === 'paste' && !rawText.trim()) {
      setErrorMsg('Paste supplier WhatsApp or sheet text first.');
      return;
    }

    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      'X-Requested-With': 'AL-Sadie-Web',
    };
    if (authToken) headers.Authorization = `Bearer ${authToken}`;

    setBusy(
      sourceTab === 'upload'
        ? 'Uploading pages securely to Cloudinary & reading plans...'
        : 'Reading price list & checking calculations...'
    );
    try {
      let uploadedRefs:
        | Array<{
            name: string;
            mimeType: UploadedPreviewFile['mimeType'];
            publicId: string;
            resourceType: 'image' | 'raw';
          }>
        | undefined;

      if (sourceTab === 'upload') {
        uploadedRefs = [];
        for (const f of files) {
          uploadedRefs.push(await uploadFileDirectToCloudinary(f, headers));
        }
        setBusy('Extracting installment plans with AI...');
      }

      const res = await fetch('/api/admin/ai/plan-extract', {
        method: 'POST',
        credentials: 'same-origin',
        headers,
        body: JSON.stringify({
          files: uploadedRefs,
          rawText: sourceTab === 'paste' ? rawText : undefined,
          existingCashPrice,
          existingProductName,
          keepPriceList,
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        if (json.fallbackAvailable) {
          setFallbackNotice(
            json.message || json.error || 'AI extraction is unavailable right now. You can use CSV Import below.'
          );
        } else {
          setErrorMsg(json.message || json.error || 'Extraction failed.');
        }
        return;
      }

      const items = (json.data?.items || []) as ExtractedProductItem[];
      setExtractedItems(items);
      setExtractWarnings(json.data?.warnings || []);
      setSelectedSingleId(pickDefaultSingleItem(items));
      if (json.data?.keptReferenceCount) {
        setOkBanner(`Saved ${json.data.keptReferenceCount} supplier page reference(s) privately.`);
      }
    } catch (err) {
      setFallbackNotice(
        err instanceof Error
          ? `${err.message} Switch to CSV Import or Spreadsheet Paste.`
          : 'Network error contacting extractor. Switch to CSV Import or Spreadsheet Paste.'
      );
    } finally {
      setBusy('');
    }
  }

  function handleRunCsvExtract() {
    setErrorMsg('');
    setFallbackNotice('');
    setOkBanner('');
    const parsed = parsePlanCsvText(csvText, products, existingCashPrice, existingProductName);
    if (parsed.items.length === 0) {
      setErrorMsg(parsed.warnings[0] || 'No valid rows found in CSV.');
      return;
    }
    setExtractedItems(parsed.items);
    setExtractWarnings(parsed.warnings);
    setSelectedSingleId(pickDefaultSingleItem(parsed.items));
  }

  function recheckItem(item: ExtractedProductItem): ExtractedProductItem {
    const updated = crossCheckExtractedItem(
      {
        productName: item.productName,
        brand: item.brand,
        model: item.model,
        categoryGuess: item.categoryGuess,
        cashPrice: item.cashPrice,
        advance: item.advance,
        plans: item.plans.map((p) => ({
          months: p.months,
          advance: p.advance,
          kist: p.kist,
          totalPayable: p.totalPayable,
          markupPercent: p.markupPercent,
          note: p.note,
        })),
        confidence: item.confidence,
        unreadableFields: [],
      },
      0,
      products,
      existingCashPrice,
      existingProductName
    );
    return {
      ...updated,
      id: item.id,
      selected: item.selected,
      matchedProductId: item.matchedProductId,
      matchedProductName: item.matchedProductName,
      oldCashPrice: item.oldCashPrice,
      oldPlans: item.oldPlans,
      applyAction: item.applyAction,
    };
  }

  function updateExtractedItem(itemId: string, updater: (prev: ExtractedProductItem) => ExtractedProductItem) {
    setExtractedItems((prev) =>
      prev ? prev.map((it) => (it.id === itemId ? recheckItem(updater(it)) : it)) : null
    );
  }

  function updateExtractedPlan(
    itemId: string,
    planIdx: number,
    patch: Partial<ExtractedPlanRow>
  ) {
    updateExtractedItem(itemId, (it) => ({
      ...it,
      plans: it.plans.map((pl, idx) => (idx === planIdx ? { ...pl, ...patch } : pl)),
    }));
  }

  function handleApplyToSingleForm() {
    if (!extractedItems || !onApplySingle) return;
    const chosen = extractedItems.find((i) => i.id === selectedSingleId) || extractedItems[0];
    if (!chosen) return;

    const validPlans: InstallmentPlanOption[] = [];
    const seenMonths = new Set<number>();
    for (const pl of chosen.plans) {
      if (!pl.months || pl.months < 1 || pl.months > 36 || seenMonths.has(pl.months)) continue;
      if (pl.status === 'Problem') {
        setErrorMsg(`Fix or delete the Problem row (${pl.months || '?'}m) before applying to the form.`);
        return;
      }
      seenMonths.add(pl.months);
      const adv = pl.advance ?? chosen.advance ?? undefined;
      if (pl.kist || pl.totalPayable) {
        validPlans.push({
          months: pl.months,
          mode: 'fixed',
          advanceMode: adv != null ? 'fixed' : 'flexible',
          advance: adv,
          kist: pl.kist || undefined,
          lastKist: pl.lastKist || undefined,
          totalPayable: pl.totalPayable || undefined,
          markupPercent: pl.derivedMarkupPercent ?? pl.markupPercent ?? 0,
          isActive: true,
          note: pl.note || undefined,
        });
      } else if (pl.markupPercent != null) {
        validPlans.push({
          months: pl.months,
          mode: 'percent',
          advanceMode: 'flexible',
          advance: adv,
          markupPercent: pl.markupPercent,
          isActive: true,
          note: pl.note || undefined,
        });
      }
    }

    if (validPlans.length === 0 && !chosen.cashPrice) {
      setErrorMsg('Nothing valid to apply. Add at least a cash price or one valid plan.');
      return;
    }

    onApplySingle({
      cashPrice: chosen.cashPrice ?? undefined,
      advance: chosen.advance ?? undefined,
      plans: validPlans,
    });
    onClose?.();
  }

  async function handleApplyBulk() {
    if (!extractedItems) return;
    const chosen = extractedItems.filter((i) => i.selected);
    if (chosen.length === 0) {
      setErrorMsg('Select at least one item to apply.');
      return;
    }
    for (const item of chosen) {
      if (!item.cashPrice || item.cashPrice <= 0) {
        setErrorMsg(`"${item.productName}": Cash price is required before saving.`);
        return;
      }
      if (item.plans.some((p) => p.status === 'Problem')) {
        setErrorMsg(`"${item.productName}": Fix or remove Problem plan rows before applying.`);
        return;
      }
      if (item.applyAction === 'update_existing' && !item.matchedProductId) {
        setErrorMsg(`"${item.productName}": Pick an existing product to update or switch action to Create Draft.`);
        return;
      }
    }

    setBusy('Saving selected price-list changes...');
    setErrorMsg('');
    try {
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        'X-Requested-With': 'AL-Sadie-Web',
      };
      if (authToken) headers.Authorization = `Bearer ${authToken}`;

      const rowsPayload = chosen.map((item) => {
        const customPlans: InstallmentPlanOption[] = [];
        const seenM = new Set<number>();
        for (const pl of item.plans) {
          if (!pl.months || seenM.has(pl.months)) continue;
          seenM.add(pl.months);
          const adv = pl.advance ?? item.advance ?? undefined;
          if (pl.kist || pl.totalPayable) {
            customPlans.push({
              months: pl.months,
              mode: 'fixed',
              advanceMode: adv != null ? 'fixed' : 'flexible',
              advance: adv,
              kist: pl.kist || undefined,
              lastKist: pl.lastKist || undefined,
              totalPayable: pl.totalPayable || undefined,
              markupPercent: pl.derivedMarkupPercent ?? pl.markupPercent ?? 0,
              isActive: true,
              note: pl.note || undefined,
            });
          } else if (pl.markupPercent != null) {
            customPlans.push({
              months: pl.months,
              mode: 'percent',
              advanceMode: 'flexible',
              advance: adv,
              markupPercent: pl.markupPercent,
              isActive: true,
              note: pl.note || undefined,
            });
          }
        }
        return {
          name: item.productName,
          brand: item.brand || 'Generic',
          cashPrice: item.cashPrice as number,
          categorySlug: categories.some((c) => c.slug === item.categoryGuess)
            ? item.categoryGuess
            : categories[0]?.slug || 'home-appliances',
          matchedProductId: item.applyAction === 'update_existing' ? item.matchedProductId : undefined,
          action: item.applyAction === 'update_existing' ? 'update_existing' : 'create_draft',
          customPlans: customPlans.length > 0 ? customPlans : undefined,
        };
      });

      const res = await fetch('/api/admin/products/bulk-import', {
        method: 'POST',
        credentials: 'same-origin',
        headers,
        body: JSON.stringify({
          mode: 'update_prices',
          rows: rowsPayload,
        }),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        setErrorMsg(json.message || json.error || 'Could not apply bulk changes.');
        return;
      }

      setOkBanner(`Applied ${json.data.affected} product update(s) & logged to audit history.`);
      setExtractedItems(null);
      if (onBulkApplied) await onBulkApplied();
    } catch {
      setErrorMsg('Network error applying price list changes.');
    } finally {
      setBusy('');
    }
  }

  const activeItems = extractedItems || [];
  const selectedBulkCount = useMemo(() => activeItems.filter((i) => i.selected).length, [activeItems]);

  const innerContent = (
    <div className="stack-md">
      {/* Header if inline */}
      {inline && (
        <div className="row-between divider-bottom">
          <div>
            <h2 className="card-title">Supplier Price List &amp; Installment Sheet Importer (/admin/ai/import)</h2>
            <p className="text-xs text-muted">
              Upload photos/PDFs of price-list pages, paste WhatsApp lists, or import a CSV spreadsheet — review &amp; edit every number before applying.
            </p>
          </div>
          <button type="button" onClick={downloadSampleCsv} className="btn btn-outline btn-sm">
            <Download size={14} />
            <span>CSV Template</span>
          </button>
        </div>
      )}

      {busy && <div className="alert alert-info">{busy}</div>}
      {errorMsg && <div className="alert alert-danger">{errorMsg}</div>}
      {okBanner && (
        <div className="alert alert-success">
          <CheckCircle2 size={16} />
          <span>{okBanner}</span>
        </div>
      )}
      {fallbackNotice && (
        <div className="alert alert-warning row-between">
          <span>{fallbackNotice}</span>
          <button
            type="button"
            onClick={() => {
              setSourceTab('csv');
              setFallbackNotice('');
            }}
            className="btn btn-outline btn-sm"
          >
            Open CSV Fallback
          </button>
        </div>
      )}

      {/* Source Tabs */}
      {!extractedItems && (
        <div className="stack-md">
          <div className="row-between">
            <div className="row-wrap">
              <button
                type="button"
                onClick={() => setSourceTab('upload')}
                className={`tab-chip ${sourceTab === 'upload' ? 'tab-chip--active' : ''}`}
              >
                Upload Page Photo / PDF (1–5)
              </button>
              <button
                type="button"
                onClick={() => setSourceTab('paste')}
                className={`tab-chip ${sourceTab === 'paste' ? 'tab-chip--active' : ''}`}
              >
                Paste WhatsApp / List Text
              </button>
              <button
                type="button"
                onClick={() => setSourceTab('csv')}
                className={`tab-chip ${sourceTab === 'csv' ? 'tab-chip--active' : ''}`}
              >
                CSV Spreadsheet (No AI Needed)
              </button>
            </div>
            <button type="button" onClick={downloadSampleCsv} className="btn btn-outline btn-sm">
              <Download size={14} />
              <span>Download CSV Template</span>
            </button>
          </div>

          {sourceTab === 'upload' && (
            <div className="stack-sm">
              <div
                className="dropzone-box"
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => {
                  e.preventDefault();
                  if (e.dataTransfer.files?.length) void handleFilesChosen(e.dataTransfer.files);
                }}
              >
                <Upload size={26} className="icon-primary" />
                <p className="text-sm fw-700">Drop up to 5 Price List Pages (JPG, PNG, WEBP, PDF)</p>
                <p className="text-xs text-muted">
                  Images are compressed to max 1600px. Max 5 MB per file. Urdu, Roman Urdu &amp; tabular sheets supported.
                </p>
                <button
                  type="button"
                  disabled={files.length >= MAX_FILES}
                  onClick={() => filePickerRef.current?.click()}
                  className="btn btn-primary btn-sm"
                >
                  Choose Files ({files.length}/{MAX_FILES})
                </button>
                <input
                  ref={filePickerRef}
                  type="file"
                  multiple
                  accept="image/jpeg,image/png,image/webp,application/pdf"
                  className="sr-only-input"
                  onChange={(e) => {
                    if (e.target.files) void handleFilesChosen(e.target.files);
                    e.target.value = '';
                  }}
                />
              </div>

              {files.length > 0 && (
                <div className="row-wrap">
                  {files.map((f, idx) => (
                    <div key={`${f.name}-${idx}`} className="surface-muted row-wrap text-xs">
                      <FileText size={14} className="icon-primary" />
                      <span className="fw-600">{f.name}</span>
                      <span className="text-muted">({Math.round(f.sizeBytes / 1024)} KB)</span>
                      <button
                        type="button"
                        aria-label={`Remove ${f.name}`}
                        onClick={() => setFiles((prev) => prev.filter((_, i) => i !== idx))}
                        className="icon-btn icon-btn--danger"
                      >
                        <Trash2 size={14} />
                      </button>
                    </div>
                  ))}
                </div>
              )}

              <label className="checkbox-row text-xs">
                <input
                  type="checkbox"
                  checked={keepPriceList}
                  onChange={(e) => setKeepPriceList(e.target.checked)}
                  className="checkbox-input"
                />
                <span>Keep this page as private supplier price list reference (unchecked = discarded after review)</span>
              </label>

              <div className="row-end">
                <button
                  type="button"
                  disabled={Boolean(busy) || files.length === 0}
                  onClick={() => void handleRunAiExtract()}
                  className="btn btn-primary"
                >
                  <Sparkles size={16} />
                  <span>Extract From {files.length || 0} Page(s)</span>
                </button>
              </div>
            </div>
          )}

          {sourceTab === 'paste' && (
            <div className="stack-sm">
              <label htmlFor="extract-paste-text" className="label">
                Paste supplier rate list (English, Roman Urdu, Urdu, or WhatsApp lines)
              </label>
              <textarea
                id="extract-paste-text"
                rows={6}
                value={rawText}
                onChange={(e) => setRawText(e.target.value)}
                placeholder={'Example:\nHonda CD 70 Nakad 157,900/- | Advance 30,000 | 12m kist 12,600\nDawlance 9191WB Fridge Cash 92,500 | Adv 20k | 10m 8,400'}
                className="textarea font-mono-num"
              />
              <div className="row-end">
                <button
                  type="button"
                  disabled={Boolean(busy) || !rawText.trim()}
                  onClick={() => void handleRunAiExtract()}
                  className="btn btn-primary"
                >
                  <Sparkles size={16} />
                  <span>Extract Plans with AI</span>
                </button>
              </div>
            </div>
          )}

          {sourceTab === 'csv' && (
            <div className="stack-sm">
              <div className="row-between">
                <label htmlFor="extract-csv-text" className="label mb-0">
                  CSV Columns: <code>name,cashPrice,advance,months,kist,totalPayable,note</code>
                </label>
                <button
                  type="button"
                  onClick={() => csvPickerRef.current?.click()}
                  className="btn btn-outline btn-sm"
                >
                  <Upload size={14} />
                  <span>Load .csv File</span>
                </button>
                <input
                  ref={csvPickerRef}
                  type="file"
                  accept=".csv,text/csv"
                  className="sr-only-input"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (!f) return;
                    const reader = new FileReader();
                    reader.onload = () => setCsvText(String(reader.result || ''));
                    reader.readAsText(f);
                    e.target.value = '';
                  }}
                />
              </div>
              <textarea
                id="extract-csv-text"
                rows={6}
                value={csvText}
                onChange={(e) => setCsvText(e.target.value)}
                className="textarea font-mono-num"
              />
              <div className="row-end">
                <button
                  type="button"
                  disabled={!csvText.trim()}
                  onClick={handleRunCsvExtract}
                  className="btn btn-primary"
                >
                  <span>Parse &amp; Verify CSV (Offline)</span>
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {/* REVIEW SCREEN: "Extracted from your page" */}
      {extractedItems && (
        <div className="stack-md">
          <div className="row-between divider-bottom">
            <div>
              <h3 className="card-title">Extracted from your page ({extractedItems.length} item(s))</h3>
              <p className="text-xs text-muted">
                Advisory extraction — every number is recalculated by code. Highlighted cells need your check before applying.
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                setExtractedItems(null);
                setErrorMsg('');
              }}
              className="btn btn-outline btn-sm"
            >
              <RotateCcw size={14} />
              <span>Start Over</span>
            </button>
          </div>

          {extractWarnings.length > 0 && (
            <div className="alert alert-warning">
              <AlertTriangle size={16} />
              <span>{extractWarnings.join(' · ')}</span>
            </div>
          )}

          <div className={files.length > 0 ? 'extract-review-split' : 'stack-md'}>
            {/* Left Side: Uploaded Image/PDF Preview with Zoom */}
            {files.length > 0 && activePreviewFile && (
              <div className="card stack-sm extract-preview-pane">
                <div className="row-between">
                  <span className="text-xs fw-700">
                    Page {activeFileIdx + 1} / {files.length}: {activePreviewFile.name}
                  </span>
                  <div className="row-wrap">
                    <button
                      type="button"
                      aria-label="Zoom out"
                      disabled={zoomIdx <= 0}
                      onClick={() => setZoomIdx((z) => Math.max(0, z - 1))}
                      className="icon-btn"
                    >
                      <ZoomOut size={15} />
                    </button>
                    <span className="text-xs font-mono-num">{zoomPercent}%</span>
                    <button
                      type="button"
                      aria-label="Zoom in"
                      disabled={zoomIdx >= ZOOM_LEVELS.length - 1}
                      onClick={() => setZoomIdx((z) => Math.min(ZOOM_LEVELS.length - 1, z + 1))}
                      className="icon-btn"
                    >
                      <ZoomIn size={15} />
                    </button>
                    <button
                      type="button"
                      onClick={() => setZoomIdx(1)}
                      className="btn btn-outline btn-sm"
                    >
                      Reset
                    </button>
                  </div>
                </div>

                {files.length > 1 && (
                  <div className="row-wrap">
                    {files.map((f, idx) => (
                      <button
                        key={f.name + idx}
                        type="button"
                        onClick={() => setActiveFileIdx(idx)}
                        className={`tab-chip ${activeFileIdx === idx ? 'tab-chip--active' : ''}`}
                      >
                        Page {idx + 1}
                      </button>
                    ))}
                  </div>
                )}

                <div className="extract-zoom-viewport">
                  {activePreviewFile.mimeType === 'application/pdf' ? (
                    <embed
                      src={activePreviewFile.dataUrl}
                      type="application/pdf"
                      className="extract-pdf-embed"
                    />
                  ) : (
                    <img
                      src={activePreviewFile.dataUrl}
                      alt={activePreviewFile.name}
                      loading="lazy"
                      className={`extract-preview-img zoom-${zoomPercent}`}
                    />
                  )}
                </div>
              </div>
            )}

            {/* Right Side: Editable Extracted Items & Plan Tables */}
            <div className="stack-md">
              {extractedItems.map((item) => {
                const isSingleSelected = mode === 'single' && selectedSingleId === item.id;
                const matchedProd = products.find((p) => p.id === item.matchedProductId);
                return (
                  <div
                    key={item.id}
                    className={`card stack-sm ${isSingleSelected ? 'extract-item-selected' : ''}`}
                  >
                    <div className="row-between">
                      <div className="row-wrap">
                        {mode === 'single' ? (
                          <label className="checkbox-row fw-700 text-sm">
                            <input
                              type="radio"
                              name="single-extract-pick"
                              checked={isSingleSelected}
                              onChange={() => setSelectedSingleId(item.id)}
                              className="checkbox-input"
                            />
                            <span>Use this item</span>
                          </label>
                        ) : (
                          <label className="checkbox-row fw-700 text-sm">
                            <input
                              type="checkbox"
                              checked={item.selected}
                              onChange={(e) =>
                                updateExtractedItem(item.id, (prev) => ({
                                  ...prev,
                                  selected: e.target.checked,
                                }))
                              }
                              className="checkbox-input"
                            />
                            <span>Include in import</span>
                          </label>
                        )}
                        <span className={statusBadgeClass(item.status)}>{item.status}</span>
                        <span className="text-xs text-muted font-mono-num">
                          Confidence {Math.round(item.confidence * 100)}%
                        </span>
                      </div>
                    </div>

                    {item.reasons.length > 0 && (
                      <p className="text-xs badge-text-warn">
                        {item.reasons.join(' · ')}
                      </p>
                    )}

                    <div className="form-grid">
                      <div>
                        <label className="label">Product Name</label>
                        <input
                          value={item.productName}
                          onChange={(e) =>
                            updateExtractedItem(item.id, (prev) => ({ ...prev, productName: e.target.value }))
                          }
                          className="input"
                        />
                      </div>
                      <div>
                        <label className="label">Cash Price (Rs.)</label>
                        <input
                          type="number"
                          value={item.cashPrice ?? ''}
                          placeholder="Unreadable"
                          onChange={(e) =>
                            updateExtractedItem(item.id, (prev) => ({
                              ...prev,
                              cashPrice: e.target.value ? Number(e.target.value) : null,
                            }))
                          }
                          className={`input font-mono-num ${
                            item.cashPrice == null ? 'extract-cell--error' : item.reasons.length ? 'extract-cell--warn' : ''
                          }`}
                        />
                      </div>
                      <div>
                        <label className="label">Default Advance (Rs.)</label>
                        <input
                          type="number"
                          value={item.advance ?? ''}
                          placeholder="Optional / per-plan"
                          onChange={(e) =>
                            updateExtractedItem(item.id, (prev) => ({
                              ...prev,
                              advance: e.target.value ? Number(e.target.value) : null,
                            }))
                          }
                          className="input font-mono-num"
                        />
                      </div>

                      {mode === 'bulk' && (
                        <div>
                          <label className="label">Import Action</label>
                          <select
                            value={item.applyAction === 'update_existing' ? item.matchedProductId || 'create_draft' : 'create_draft'}
                            onChange={(e) => {
                              const val = e.target.value;
                              if (val === 'create_draft') {
                                updateExtractedItem(item.id, (prev) => ({
                                  ...prev,
                                  applyAction: 'create_draft',
                                  matchedProductId: undefined,
                                  matchedProductName: undefined,
                                }));
                              } else {
                                const prod = products.find((p) => p.id === val);
                                updateExtractedItem(item.id, (prev) => ({
                                  ...prev,
                                  applyAction: 'update_existing',
                                  matchedProductId: prod?.id,
                                  matchedProductName: prod?.name,
                                  oldCashPrice: prod?.cashPrice,
                                  oldPlans: prod?.customPlans,
                                }));
                              }
                            }}
                            className="select"
                          >
                            <option value="create_draft">Create as New Inactive Draft</option>
                            {products.map((p) => (
                              <option key={p.id} value={p.id}>
                                Update: {p.name} ({formatRs(p.cashPrice)})
                              </option>
                            ))}
                          </select>
                        </div>
                      )}
                    </div>

                    {mode === 'bulk' && item.applyAction === 'update_existing' && matchedProd && (
                      <div className="surface-warm text-xs row-between">
                        <span>
                          <strong>Old:</strong> {formatRs(matchedProd.cashPrice)} (
                          {matchedProd.customPlans?.length || 0} custom plan(s))
                        </span>
                        <span className="row-wrap">
                          <span>
                            <strong>New:</strong> {item.cashPrice ? formatRs(item.cashPrice) : '—'} (
                            {item.plans.length} extracted plan(s))
                          </span>
                          {isPriceChangeOverThreshold(matchedProd.cashPrice, item.cashPrice) && (
                            <span className="status-pill status-pill--danger">
                              Price change {formatPriceChangePercent(matchedProd.cashPrice, item.cashPrice)} (&gt;30%)
                            </span>
                          )}
                        </span>
                      </div>
                    )}

                    {/* Extracted Plan Rows Table */}
                    <div className="table-scroll">
                      <table className="data-table">
                        <thead>
                          <tr>
                            <th>Months</th>
                            <th>Advance</th>
                            <th>Kist</th>
                            <th>Total Payable</th>
                            <th>Derived %</th>
                            <th>Note</th>
                            <th>Status</th>
                            <th></th>
                          </tr>
                        </thead>
                        <tbody>
                          {item.plans.map((pl, pIdx) => (
                            <tr key={pIdx}>
                              <td>
                                <input
                                  type="number"
                                  min={1}
                                  max={36}
                                  value={pl.months ?? ''}
                                  aria-label="Months"
                                  onChange={(e) =>
                                    updateExtractedPlan(item.id, pIdx, {
                                      months: e.target.value ? Number(e.target.value) : null,
                                    })
                                  }
                                  className={`input w-compact-num font-mono-num ${
                                    pl.months == null ? 'extract-cell--error' : ''
                                  }`}
                                />
                              </td>
                              <td>
                                <input
                                  type="number"
                                  min={0}
                                  value={pl.advance ?? ''}
                                  aria-label="Advance"
                                  onChange={(e) =>
                                    updateExtractedPlan(item.id, pIdx, {
                                      advance: e.target.value ? Number(e.target.value) : null,
                                    })
                                  }
                                  className="input w-compact-price font-mono-num"
                                />
                              </td>
                              <td>
                                <input
                                  type="number"
                                  min={0}
                                  value={pl.kist ?? ''}
                                  aria-label="Monthly Kist"
                                  onChange={(e) =>
                                    updateExtractedPlan(item.id, pIdx, {
                                      kist: e.target.value ? Number(e.target.value) : null,
                                    })
                                  }
                                  className={`input w-compact-price font-mono-num ${
                                    pl.kist == null && pl.totalPayable == null ? 'extract-cell--error' : ''
                                  }`}
                                />
                              </td>
                              <td>
                                <input
                                  type="number"
                                  min={0}
                                  value={pl.totalPayable ?? ''}
                                  aria-label="Total Payable"
                                  onChange={(e) =>
                                    updateExtractedPlan(item.id, pIdx, {
                                      totalPayable: e.target.value ? Number(e.target.value) : null,
                                    })
                                  }
                                  className={`input w-compact-price font-mono-num ${
                                    pl.status === 'Problem' ? 'extract-cell--error' : ''
                                  }`}
                                />
                              </td>
                              <td className="font-mono-num text-xs">
                                {pl.derivedMarkupPercent != null ? `${pl.derivedMarkupPercent}%` : '—'}
                              </td>
                              <td>
                                <input
                                  value={pl.note}
                                  aria-label="Note"
                                  onChange={(e) => updateExtractedPlan(item.id, pIdx, { note: e.target.value })}
                                  className="input"
                                />
                              </td>
                              <td>
                                <span className={statusBadgeClass(pl.status)} title={pl.reasons.join(' | ')}>
                                  {pl.status}
                                </span>
                                {pl.reasons.length > 0 && (
                                  <p className="text-xs badge-text-danger">{pl.reasons[0]}</p>
                                )}
                              </td>
                              <td>
                                <button
                                  type="button"
                                  aria-label="Delete extracted plan row"
                                  onClick={() =>
                                    updateExtractedItem(item.id, (prev) => ({
                                      ...prev,
                                      plans: prev.plans.filter((_, idx) => idx !== pIdx),
                                    }))
                                  }
                                  className="icon-btn icon-btn--danger"
                                >
                                  <Trash2 size={14} />
                                </button>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>

                    <div className="row-wrap">
                      <button
                        type="button"
                        onClick={() =>
                          updateExtractedItem(item.id, (prev) => ({
                            ...prev,
                            plans: [
                              ...prev.plans,
                              {
                                months: 12,
                                advance: prev.advance,
                                kist: null,
                                totalPayable: null,
                                markupPercent: null,
                                derivedMarkupPercent: null,
                                lastKist: null,
                                note: '',
                                status: 'Check',
                                reasons: ['Enter kist or total payable'],
                              },
                            ],
                          }))
                        }
                        className="btn btn-outline btn-sm"
                      >
                        <Plus size={14} />
                        <span>Add Extracted Plan Row</span>
                      </button>
                    </div>
                  </div>
                );
              })}

              <div className="row-end">
                {mode === 'single' ? (
                  <button
                    type="button"
                    onClick={handleApplyToSingleForm}
                    className="btn btn-primary"
                  >
                    <CheckCircle2 size={16} />
                    <span>Apply to Form (Does Not Auto-Save)</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={Boolean(busy) || selectedBulkCount === 0}
                    onClick={() => void handleApplyBulk()}
                    className="btn btn-primary"
                  >
                    <CheckCircle2 size={16} />
                    <span>Apply Selected ({selectedBulkCount})</span>
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );

  if (inline) {
    return <div className="card">{innerContent}</div>;
  }

  return (
    <div className="modal-backdrop" role="dialog" aria-modal="true" aria-label="Extract Installment Plans From Price List">
      <div className="modal-dialog modal-dialog--xl">
        <div className="modal-header">
          <div>
            <h2 className="card-title">Fill Plans From Price List</h2>
            <p className="text-xs text-muted">
              Upload photos/PDFs, paste WhatsApp text, or import CSV — all calculations checked by code before applying.
            </p>
          </div>
          {onClose && (
            <button type="button" aria-label="Close modal" onClick={onClose} className="icon-btn">
              <X size={18} />
            </button>
          )}
        </div>
        <div className="modal-body">{innerContent}</div>
      </div>
    </div>
  );
};
