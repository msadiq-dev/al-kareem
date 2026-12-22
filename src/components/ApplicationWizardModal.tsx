'use client';

import React, { useMemo, useState } from 'react';
import { AlertCircle, CheckCircle2, FileCheck2, ShieldCheck, X } from 'lucide-react';
import {
  APPLICATION_STEP_LABELS,
  buildApplicationSummary,
  installmentApplicationSchema,
  mapApplicationZodIssues,
  type ApplicationFieldError,
} from '../lib/applicationValidation';
import { formatRs } from '../lib/installment';
import { useLang } from './AppProviders';
import type {
  ApplicationDocumentItem,
  CalculatedTerms,
  Product,
  UserProfile,
} from '../types/store';

interface ApplicationWizardModalProps {
  product: Product;
  terms: CalculatedTerms;
  customer: UserProfile;
  authToken?: string | null;
  onClose: () => void;
  onConsentChange: (consent: boolean) => Promise<void>;
  onSubmitted: () => Promise<void>;
}

const MAX_DOC_BYTES = 3 * 1024 * 1024;
const ALLOWED_DOC_MIMES = new Set([
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
  'application/pdf',
]);

function generateClientKey(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `app-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

async function readImageScaledDataUrl(file: File): Promise<string | undefined> {
  if (!file.type.startsWith('image/')) return undefined;
  return new Promise((resolve) => {
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const max = 1000;
        const scale = Math.min(1, max / Math.max(img.width, img.height));
        const canvas = document.createElement('canvas');
        canvas.width = Math.round(img.width * scale);
        canvas.height = Math.round(img.height * scale);
        const ctx = canvas.getContext('2d');
        if (!ctx) return resolve(undefined);
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        resolve(canvas.toDataURL('image/jpeg', 0.82));
      };
      img.onerror = () => resolve(undefined);
      img.src = String(reader.result);
    };
    reader.onerror = () => resolve(undefined);
    reader.readAsDataURL(file);
  });
}

export const ApplicationWizardModal: React.FC<ApplicationWizardModalProps> = ({
  product,
  terms,
  customer,
  onClose,
  onConsentChange,
  onSubmitted,
}) => {
  const { lang } = useLang();
  const stepLabels = APPLICATION_STEP_LABELS[lang];
  const isUr = lang === 'ur';

  const [step, setStep] = useState(1);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [fieldErrors, setFieldErrors] = useState<Record<string, ApplicationFieldError>>({});
  const idempotencyKey = useMemo(() => generateClientKey(), []);

  // Applicant & Employment state
  const [fullName, setFullName] = useState(customer.name || '');
  const [fatherName, setFatherName] = useState(customer.fatherName || '');
  const [cnic, setCnic] = useState(customer.cnic || '');
  const [mobile, setMobile] = useState(customer.phone || '');
  const [whatsapp, setWhatsapp] = useState(customer.phone || '');
  const [currentAddress, setCurrentAddress] = useState(customer.address || '');
  const [permanentAddress, setPermanentAddress] = useState(customer.address || '');
  const [city, setCity] = useState(customer.city || 'Peshawar');
  const [yearsAtAddress, setYearsAtAddress] = useState(1);
  const [houseStatus, setHouseStatus] = useState<'Owned' | 'Rented'>('Owned');
  const [occupation, setOccupation] = useState<'Job' | 'Business' | 'Other'>('Job');
  const [employerOrShop, setEmployerOrShop] = useState(customer.occupation || '');
  const [officePhone] = useState('');
  const [monthlyIncome, setMonthlyIncome] = useState<number | string>(
    customer.monthlyIncome || 30000
  );

  // Guarantors
  const [g1, setG1] = useState({
    name: '',
    fatherName: '',
    cnic: '',
    mobile: '',
    address: '',
    relation: '',
    occupation: '',
  });
  const [g2, setG2] = useState({
    name: '',
    fatherName: '',
    cnic: '',
    mobile: '',
    address: '',
    relation: '',
    occupation: '',
  });

  // Documents (stored privately in Cloudinary with type: authenticated — never expose public URL)
  const [docs, setDocs] = useState<{
    cnicFront: ApplicationDocumentItem;
    cnicBack: ApplicationDocumentItem;
    photo: ApplicationDocumentItem;
    incomeProof: ApplicationDocumentItem;
    guarantor1Cnic: ApplicationDocumentItem;
    guarantor2Cnic: ApplicationDocumentItem;
  }>({
    cnicFront: { label: 'Applicant CNIC Front', fileName: 'not_attached' },
    cnicBack: { label: 'Applicant CNIC Back', fileName: 'not_attached' },
    photo: { label: 'Applicant Photo', fileName: 'not_attached' },
    incomeProof: { label: 'Salary Slip / Business Proof (Optional)', fileName: 'not_attached' },
    guarantor1Cnic: { label: 'Guarantor 1 CNIC (Front/Back)', fileName: 'not_attached' },
    guarantor2Cnic: { label: 'Guarantor 2 CNIC (Front/Back)', fileName: 'not_attached' },
  });
  const [checkingDocKey, setCheckingDocKey] = useState<string | null>(null);
  const [declared, setDeclared] = useState(false);

  const jsonHeaders: Record<string, string> = {
    'Content-Type': 'application/json',
    'X-Requested-With': 'AL-Sadie-Web',
  };

  function clearFieldError(fieldKey: string) {
    setFieldErrors((prev) => {
      if (!prev[fieldKey]) return prev;
      const next = { ...prev };
      delete next[fieldKey];
      const remaining = Object.values(next);
      if (remaining.length === 0) {
        setError('');
      } else {
        setError(buildApplicationSummary(remaining, lang).summary);
      }
      return next;
    });
  }

  function getFieldMessage(fieldKey: string): string | null {
    const item = fieldErrors[fieldKey];
    if (!item) return null;
    return isUr ? item.messageUr : item.messageEn;
  }

  function stepHasError(stepNum: number): boolean {
    return Object.values(fieldErrors).some((item) => item.step === stepNum);
  }

  async function handleFileSelect(
    docKey:
      | 'cnicFront'
      | 'cnicBack'
      | 'photo'
      | 'incomeProof'
      | 'guarantor1Cnic'
      | 'guarantor2Cnic',
    expectedType: 'cnic_front' | 'cnic_back' | 'photo' | null,
    file?: File
  ) {
    if (!file) return;
    const rawMime = file.type.toLowerCase();
    const normalizedMime = rawMime === 'image/jpg' ? 'image/jpeg' : rawMime;

    if (!ALLOWED_DOC_MIMES.has(normalizedMime)) {
      setError(
        isUr
          ? 'صرف JPG، PNG، WEBP یا PDF فائلیں قابل قبول ہیں۔'
          : 'Only JPG, PNG, WEBP, or PDF files are allowed for documents.'
      );
      return;
    }
    if (file.size <= 0 || file.size > MAX_DOC_BYTES) {
      setError(
        isUr
          ? 'فائل کا سائز 3 MB یا اس سے کم ہونا چاہیے۔'
          : 'Document file must be 3 MB or smaller.'
      );
      return;
    }

    setError('');
    setCheckingDocKey(docKey);
    const previewDataUrl = await readImageScaledDataUrl(file);

    try {
      const signRes = await fetch('/api/upload/sign', {
        method: 'POST',
        headers: jsonHeaders,
        credentials: 'same-origin',
        body: JSON.stringify({
          purpose: 'document',
          mimeType: normalizedMime,
          fileSize: file.size,
        }),
      });
      const signJson = await signRes.json();
      if (!signRes.ok || !signJson.success || !signJson.data?.configured) {
        throw new Error(
          signJson.message || signJson.error || 'Cloudinary upload could not be authorized.'
        );
      }

      const s = signJson.data;
      const form = new FormData();
      form.append('file', file);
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
        {
          method: 'POST',
          body: form,
        }
      );
      const cldJson = await cldRes.json();
      if (!cldRes.ok || !cldJson.public_id) {
        throw new Error(cldJson.error?.message || 'Cloudinary upload failed.');
      }

      const rt = cldJson.resource_type === 'raw' ? 'raw' : 'image';
      const signedPreviewUrl = `/api/me/media?publicId=${encodeURIComponent(
        cldJson.public_id
      )}&resourceType=${rt}&preview=1`;

      setDocs((prev) => ({
        ...prev,
        [docKey]: {
          ...prev[docKey],
          fileName: file.name,
          publicId: cldJson.public_id,
          resourceType: rt,
          signedUrl: signedPreviewUrl,
          previewDataUrl,
          aiCheck: undefined,
        },
      }));
      clearFieldError(`documents.${docKey}`);

      if (customer.aiDocCheckConsent && rt === 'image' && expectedType) {
        try {
          const res = await fetch('/api/ai/doc-check', {
            method: 'POST',
            headers: jsonHeaders,
            credentials: 'same-origin',
            body: JSON.stringify({
              expectedType,
              typedCnic: cnic,
              fileName: file.name,
              publicId: cldJson.public_id,
              resourceType: rt,
            }),
          });
          if (res.ok) {
            const json = await res.json();
            if (json.success && json.data && !json.data.skipped) {
              setDocs((prev) => ({
                ...prev,
                [docKey]: { ...prev[docKey], aiCheck: json.data },
              }));
            }
          }
        } catch {
          // Non-blocking advisory check
        }
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Document upload failed.');
    } finally {
      setCheckingDocKey(null);
    }
  }

  function buildPayload() {
    const formatPayloadDoc = (d?: ApplicationDocumentItem, required = false) => {
      if (!d) return undefined;
      if (!d.publicId && !required) return undefined;
      return {
        label: d.label,
        fileName: d.fileName,
        publicId: d.publicId || '',
        resourceType: d.resourceType === 'raw' ? 'raw' : 'image',
        ...(d.aiCheck ? { aiCheck: d.aiCheck } : {}),
      };
    };

    const payloadDocs = {
      cnicFront: formatPayloadDoc(docs.cnicFront, true),
      cnicBack: formatPayloadDoc(docs.cnicBack, true),
      photo: formatPayloadDoc(docs.photo, true),
      ...(docs.incomeProof.publicId
        ? { incomeProof: formatPayloadDoc(docs.incomeProof) }
        : {}),
      ...(docs.guarantor1Cnic.publicId
        ? { guarantor1Cnic: formatPayloadDoc(docs.guarantor1Cnic) }
        : {}),
      ...(docs.guarantor2Cnic.publicId
        ? { guarantor2Cnic: formatPayloadDoc(docs.guarantor2Cnic) }
        : {}),
    };

    return {
      idempotencyKey,
      productId: product.id,
      advance: terms.advance,
      months: terms.months,
      declared,
      applicant: {
        fullName,
        fatherName,
        cnic,
        mobile,
        whatsapp,
        currentAddress,
        permanentAddress,
        city,
        yearsAtAddress: Number(yearsAtAddress) || 0,
        houseStatus,
        occupation,
        employerOrShop,
        officePhone,
        monthlyIncome:
          monthlyIncome === '' || monthlyIncome === null || monthlyIncome === undefined
            ? 0
            : Number(monthlyIncome),
      },
      guarantors: [g1, g2],
      documents: payloadDocs,
    };
  }

  async function handleSubmit() {
    if (submitting) return;
    if (checkingDocKey) {
      setError(
        isUr
          ? 'براہِ کرم دستاویز اپ لوڈ مکمل ہونے کا انتظار کریں۔'
          : 'Please wait for your document upload to finish.'
      );
      return;
    }

    const payload = buildPayload();
    const clientCheck = installmentApplicationSchema.safeParse(payload);
    if (!clientCheck.success) {
      const mapped = mapApplicationZodIssues(clientCheck.error.issues, lang);
      setFieldErrors(mapped.fieldErrors);
      setError(mapped.summary);
      setStep(mapped.firstStep);
      return;
    }

    setSubmitting(true);
    setError('');
    setFieldErrors({});
    try {
      const res = await fetch('/api/applications', {
        method: 'POST',
        headers: {
          ...jsonHeaders,
          'Idempotency-Key': idempotencyKey,
        },
        credentials: 'same-origin',
        body: JSON.stringify(payload),
      });
      const json = await res.json();
      if (!res.ok || !json.success) {
        const serverFieldErrors = json?.data?.fieldErrors as
          | Record<string, ApplicationFieldError>
          | undefined;
        if (serverFieldErrors && Object.keys(serverFieldErrors).length > 0) {
          setFieldErrors(serverFieldErrors);
          const list = Object.values(serverFieldErrors).sort((a, b) => a.step - b.step);
          const firstStep =
            typeof json?.data?.firstStep === 'number'
              ? json.data.firstStep
              : list[0]?.step ?? 5;
          setError(
            isUr
              ? json.data.summaryUr || buildApplicationSummary(list, 'ur').summary
              : json.data.summaryEn || buildApplicationSummary(list, 'en').summary
          );
          setStep(firstStep);
        } else {
          setError(
            json.message ||
              (isUr
                ? 'درخواست جمع نہیں ہو سکی، براہِ کرم دوبارہ کوشش کریں۔'
                : 'Could not submit application. Please try again.')
          );
        }
        setSubmitting(false);
        return;
      }
      await onSubmitted();
      onClose();
    } catch {
      setError(
        isUr
          ? 'انٹرنیٹ رابطے میں مسئلہ ہے، براہِ کرم دوبارہ کوشش کریں۔'
          : 'Network error submitting application. Please try again.'
      );
    } finally {
      setSubmitting(false);
    }
  }

  const uploadedPreviews = (
    [
      ['cnicFront', docs.cnicFront],
      ['cnicBack', docs.cnicBack],
      ['photo', docs.photo],
      ['incomeProof', docs.incomeProof],
      ['guarantor1Cnic', docs.guarantor1Cnic],
      ['guarantor2Cnic', docs.guarantor2Cnic],
    ] as const
  ).filter(([, item]) => Boolean(item.previewDataUrl));

  const fieldErrorSummaryItems = useMemo(
    () => Object.values(fieldErrors).sort((a, b) => a.step - b.step),
    [fieldErrors]
  );

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Installment Application Form"
    >
      <div className="modal-dialog modal-dialog--wide">
        <div className="modal-header modal-header--primary">
          <div>
            <p className="text-xs fw-600 text-accent">
              {isUr
                ? `مرحلہ ${step} از 5 · اقساط کی درخواست`
                : `Step ${step} of 5 · Installment Application`}
            </p>
            <h2 className="card-title text-white">{product.name}</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close application modal"
            className="icon-btn icon-btn--ghost"
          >
            <X size={20} />
          </button>
        </div>

        {/* Compact Mobile Stepper (<640px) */}
        <div className="wizard-stepper-mobile">
          <span>
            {isUr
              ? `مرحلہ ${step} از 5: ${stepLabels[step - 1]}`
              : `Step ${step} of 5: ${stepLabels[step - 1]}`}
          </span>
          <span className="text-xs text-muted font-mono-num">{step}/5</span>
        </div>

        {/* Full 5-Step Bar (640px+) */}
        <div className="wizard-stepper-desktop">
          {stepLabels.map((label, idx) => {
            const stepNum = idx + 1;
            const hasErr = stepHasError(stepNum);
            return (
              <button
                key={label}
                type="button"
                onClick={() => setStep(stepNum)}
                className={`wizard-step-btn ${
                  step === stepNum
                    ? 'wizard-step-btn--active'
                    : step > stepNum
                    ? 'wizard-step-btn--done'
                    : ''
                } ${hasErr ? 'wizard-step-btn--error' : ''}`}
              >
                {stepNum}. {label}
              </button>
            );
          })}
        </div>

        <div className="modal-body stack-md">
          {error && (
            <div className="alert alert-danger" role="alert" dir={isUr ? 'rtl' : 'ltr'}>
              <AlertCircle size={18} className="shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {step === 1 && (
            <div className="stack-md">
              <h3 className="card-title">
                {isUr ? 'منتخب پلان کی تصدیق کریں' : 'Confirm Selected Plan'}
              </h3>
              <div className="surface-muted stack-sm">
                <div className="form-grid">
                  <div>
                    <span className="text-xs text-muted">{isUr ? 'نقد قیمت' : 'Cash Price'}</span>
                    <p className="font-mono-num fw-600">{formatRs(terms.cashPrice)}</p>
                  </div>
                  <div>
                    <span className="text-xs text-muted">
                      {isUr ? `ایڈوانس (${terms.advancePercent}%)` : `Advance (${terms.advancePercent}%)`} ·{' '}
                      {terms.advanceMode === 'fixed'
                        ? isUr
                          ? 'مقررہ ایڈوانس'
                          : 'Fixed advance (locked for this plan)'
                        : isUr
                        ? 'لچکدار ایڈوانس'
                        : 'Flexible advance'}
                    </span>
                    <p className="font-mono-num fw-600 badge-text-primary">
                      {formatRs(terms.advance)}
                    </p>
                  </div>
                  <div>
                    <span className="text-xs text-muted">{isUr ? 'مدت' : 'Duration'}</span>
                    <p className="fw-600">
                      {terms.months} {isUr ? 'ماہ' : 'Months'}
                    </p>
                  </div>
                  <div>
                    <span className="text-xs text-muted">{isUr ? 'ماہانہ قسط' : 'Monthly Kist'}</span>
                    <p className="font-mono-num fw-700">{formatRs(terms.kist)} / mo</p>
                  </div>
                  <div>
                    <span className="text-xs text-muted">
                      {isUr ? 'کل قابلِ ادائیگی (ایڈوانس کے بعد)' : 'Total Payable (after Advance)'}
                    </span>
                    <p className="font-mono-num fw-600">{formatRs(terms.totalPayable)}</p>
                  </div>
                  {terms.lastKist !== terms.kist && (
                    <div>
                      <span className="text-xs text-muted">
                        {isUr ? 'آخری قسط' : 'Last Kist Adjustment'}
                      </span>
                      <p className="font-mono-num fw-600">{formatRs(terms.lastKist)}</p>
                    </div>
                  )}
                </div>
                {terms.note && (
                  <p className="text-xs fw-600 badge-text-primary">Plan Note: {terms.note}</p>
                )}
              </div>
              <p className="text-xs text-muted prose-copy">
                {isUr
                  ? 'تمام اقساط سرور پر دوبارہ تصدیق کر کے محفوظ کی جاتی ہیں۔ حتمی منظوری شناختی کارڈ اور ضامنوں کی تصدیق کے بعد دی جاتی ہے۔'
                  : 'All terms are recalculated and locked on the server upon submission. Final approval is given after verifying CNIC & guarantors.'}
              </p>
            </div>
          )}

          {step === 2 && (
            <div className="form-grid">
              <div>
                <label htmlFor="wiz-name" className="label">
                  {isUr ? 'پورا نام *' : 'Full Name *'}
                </label>
                <input
                  id="wiz-name"
                  value={fullName}
                  onChange={(e) => {
                    setFullName(e.target.value);
                    clearFieldError('applicant.fullName');
                  }}
                  aria-invalid={Boolean(fieldErrors['applicant.fullName'])}
                  className={`input ${fieldErrors['applicant.fullName'] ? 'input--error' : ''}`}
                />
                {getFieldMessage('applicant.fullName') && (
                  <p className="field-error" dir={isUr ? 'rtl' : 'ltr'}>
                    {getFieldMessage('applicant.fullName')}
                  </p>
                )}
              </div>
              <div>
                <label htmlFor="wiz-father" className="label">
                  {isUr ? 'والد / شوہر کا نام *' : 'Father / Husband Name *'}
                </label>
                <input
                  id="wiz-father"
                  value={fatherName}
                  onChange={(e) => {
                    setFatherName(e.target.value);
                    clearFieldError('applicant.fatherName');
                  }}
                  aria-invalid={Boolean(fieldErrors['applicant.fatherName'])}
                  className={`input ${fieldErrors['applicant.fatherName'] ? 'input--error' : ''}`}
                />
                {getFieldMessage('applicant.fatherName') && (
                  <p className="field-error" dir={isUr ? 'rtl' : 'ltr'}>
                    {getFieldMessage('applicant.fatherName')}
                  </p>
                )}
              </div>
              <div>
                <label htmlFor="wiz-cnic" className="label">
                  {isUr ? 'شناختی کارڈ نمبر (13 ہندسے) *' : 'CNIC (13 digits) *'}
                </label>
                <input
                  id="wiz-cnic"
                  value={cnic}
                  onChange={(e) => {
                    setCnic(e.target.value);
                    clearFieldError('applicant.cnic');
                  }}
                  placeholder="17301-1234567-1"
                  aria-invalid={Boolean(fieldErrors['applicant.cnic'])}
                  className={`input font-mono-num ${
                    fieldErrors['applicant.cnic'] ? 'input--error' : ''
                  }`}
                />
                {getFieldMessage('applicant.cnic') && (
                  <p className="field-error" dir={isUr ? 'rtl' : 'ltr'}>
                    {getFieldMessage('applicant.cnic')}
                  </p>
                )}
              </div>
              <div>
                <label htmlFor="wiz-mobile" className="label">
                  {isUr ? 'موبائل اور واٹس ایپ *' : 'Mobile & WhatsApp *'}
                </label>
                <input
                  id="wiz-mobile"
                  value={mobile}
                  onChange={(e) => {
                    setMobile(e.target.value);
                    setWhatsapp(e.target.value);
                    clearFieldError('applicant.mobile');
                    clearFieldError('applicant.whatsapp');
                  }}
                  placeholder="0300-1234567"
                  aria-invalid={Boolean(fieldErrors['applicant.mobile'])}
                  className={`input font-mono-num ${
                    fieldErrors['applicant.mobile'] ? 'input--error' : ''
                  }`}
                />
                {getFieldMessage('applicant.mobile') && (
                  <p className="field-error" dir={isUr ? 'rtl' : 'ltr'}>
                    {getFieldMessage('applicant.mobile')}
                  </p>
                )}
              </div>
              <div className="form-span-full">
                <label htmlFor="wiz-addr" className="label">
                  {isUr ? 'موجودہ گھر کا پتہ *' : 'Current Home Address *'}
                </label>
                <input
                  id="wiz-addr"
                  value={currentAddress}
                  onChange={(e) => {
                    setCurrentAddress(e.target.value);
                    setPermanentAddress(e.target.value);
                    clearFieldError('applicant.currentAddress');
                    clearFieldError('applicant.permanentAddress');
                  }}
                  aria-invalid={Boolean(fieldErrors['applicant.currentAddress'])}
                  className={`input ${
                    fieldErrors['applicant.currentAddress'] ? 'input--error' : ''
                  }`}
                />
                {getFieldMessage('applicant.currentAddress') && (
                  <p className="field-error" dir={isUr ? 'rtl' : 'ltr'}>
                    {getFieldMessage('applicant.currentAddress')}
                  </p>
                )}
              </div>
              <div>
                <label htmlFor="wiz-city" className="label">
                  {isUr ? 'شہر (اختیاری)' : 'City (Optional)'}
                </label>
                <input
                  id="wiz-city"
                  value={city}
                  onChange={(e) => {
                    setCity(e.target.value);
                    clearFieldError('applicant.city');
                  }}
                  aria-invalid={Boolean(fieldErrors['applicant.city'])}
                  className={`input ${fieldErrors['applicant.city'] ? 'input--error' : ''}`}
                />
                {getFieldMessage('applicant.city') && (
                  <p className="field-error" dir={isUr ? 'rtl' : 'ltr'}>
                    {getFieldMessage('applicant.city')}
                  </p>
                )}
              </div>
              <div>
                <label htmlFor="wiz-house" className="label">
                  {isUr ? 'گھر کی حیثیت / سال' : 'House Status / Years'}
                </label>
                <div className="row-wrap">
                  <select
                    id="wiz-house"
                    name="houseStatus"
                    value={houseStatus}
                    onChange={(e) => setHouseStatus(e.target.value as 'Owned' | 'Rented')}
                    className="select flex-1"
                  >
                    <option value="Owned">{isUr ? 'ذاتی' : 'Owned'}</option>
                    <option value="Rented">{isUr ? 'کرایہ' : 'Rented'}</option>
                  </select>
                  <input
                    id="wiz-years"
                    name="yearsAtAddress"
                    type="number"
                    aria-label="Years at address"
                    min={0}
                    value={yearsAtAddress}
                    onChange={(e) => setYearsAtAddress(Number(e.target.value))}
                    className="input w-compact-num"
                  />
                </div>
              </div>
              <div>
                <label htmlFor="wiz-occ" className="label">
                  {isUr ? 'پیشہ اور ادارہ/دکان (اختیاری)' : 'Occupation & Employer/Shop (Optional)'}
                </label>
                <div className="row-wrap">
                  <select
                    id="wiz-occ"
                    name="occupation"
                    value={occupation}
                    onChange={(e) =>
                      setOccupation(e.target.value as 'Job' | 'Business' | 'Other')
                    }
                    className="select w-auto"
                  >
                    <option value="Job">{isUr ? 'ملازمت' : 'Job'}</option>
                    <option value="Business">{isUr ? 'کاروبار' : 'Business'}</option>
                    <option value="Other">{isUr ? 'دیگر' : 'Other'}</option>
                  </select>
                  <input
                    id="wiz-employer"
                    name="employerOrShop"
                    aria-label="Employer or shop name"
                    value={employerOrShop}
                    onChange={(e) => {
                      setEmployerOrShop(e.target.value);
                      clearFieldError('applicant.employerOrShop');
                    }}
                    aria-invalid={Boolean(fieldErrors['applicant.employerOrShop'])}
                    className={`input flex-1 ${
                      fieldErrors['applicant.employerOrShop'] ? 'input--error' : ''
                    }`}
                  />
                </div>
                {getFieldMessage('applicant.employerOrShop') && (
                  <p className="field-error" dir={isUr ? 'rtl' : 'ltr'}>
                    {getFieldMessage('applicant.employerOrShop')}
                  </p>
                )}
              </div>
              <div>
                <label htmlFor="wiz-income" className="label">
                  {isUr ? 'ماہانہ آمدنی (روپے، اختیاری)' : 'Monthly Income (PKR, Optional)'}
                </label>
                <input
                  id="wiz-income"
                  name="monthlyIncome"
                  type="number"
                  min={0}
                  value={monthlyIncome}
                  onChange={(e) => {
                    setMonthlyIncome(e.target.value === '' ? '' : Number(e.target.value));
                    clearFieldError('applicant.monthlyIncome');
                  }}
                  aria-invalid={Boolean(fieldErrors['applicant.monthlyIncome'])}
                  className={`input font-mono-num ${
                    fieldErrors['applicant.monthlyIncome'] ? 'input--error' : ''
                  }`}
                />
                {getFieldMessage('applicant.monthlyIncome') && (
                  <p className="field-error" dir={isUr ? 'rtl' : 'ltr'}>
                    {getFieldMessage('applicant.monthlyIncome')}
                  </p>
                )}
              </div>
            </div>
          )}

          {step === 3 && (
            <div className="stack-md">
              {[
                {
                  idx: 0,
                  key: 'g1',
                  label: isUr ? 'ضامن 1 (خاندان / رشتہ دار)' : 'Guarantor 1 (Family / Relative)',
                  state: g1,
                  setter: setG1,
                },
                {
                  idx: 1,
                  key: 'g2',
                  label: isUr ? 'ضامن 2 (پڑوسی / ساتھی)' : 'Guarantor 2 (Neighbour / Colleague)',
                  state: g2,
                  setter: setG2,
                },
              ].map((g) => {
                const prefix = `guarantors.${g.idx}`;
                return (
                  <div key={g.key} className="card stack-sm">
                    <h4 className="card-title text-sm">{g.label}</h4>
                    <div className="form-grid">
                      <div>
                        <input
                          id={`wiz-${g.key}-name`}
                          name={`${g.key}_name`}
                          aria-label={`${g.label} Full Name`}
                          placeholder={isUr ? 'پورا نام *' : 'Full Name *'}
                          value={g.state.name}
                          onChange={(e) => {
                            g.setter({ ...g.state, name: e.target.value });
                            clearFieldError(`${prefix}.name`);
                          }}
                          aria-invalid={Boolean(fieldErrors[`${prefix}.name`])}
                          className={`input ${fieldErrors[`${prefix}.name`] ? 'input--error' : ''}`}
                        />
                        {getFieldMessage(`${prefix}.name`) && (
                          <p className="field-error" dir={isUr ? 'rtl' : 'ltr'}>
                            {getFieldMessage(`${prefix}.name`)}
                          </p>
                        )}
                      </div>
                      <div>
                        <input
                          id={`wiz-${g.key}-father`}
                          name={`${g.key}_father`}
                          aria-label={`${g.label} Father Name`}
                          placeholder={isUr ? 'والد کا نام (اختیاری)' : 'Father Name (Optional)'}
                          value={g.state.fatherName}
                          onChange={(e) => {
                            g.setter({ ...g.state, fatherName: e.target.value });
                            clearFieldError(`${prefix}.fatherName`);
                          }}
                          aria-invalid={Boolean(fieldErrors[`${prefix}.fatherName`])}
                          className={`input ${
                            fieldErrors[`${prefix}.fatherName`] ? 'input--error' : ''
                          }`}
                        />
                        {getFieldMessage(`${prefix}.fatherName`) && (
                          <p className="field-error" dir={isUr ? 'rtl' : 'ltr'}>
                            {getFieldMessage(`${prefix}.fatherName`)}
                          </p>
                        )}
                      </div>
                      <div>
                        <input
                          id={`wiz-${g.key}-cnic`}
                          name={`${g.key}_cnic`}
                          aria-label={`${g.label} CNIC`}
                          placeholder={isUr ? 'شناختی کارڈ (13 ہندسے) *' : 'CNIC (17301-xxxxxxx-x) *'}
                          value={g.state.cnic}
                          onChange={(e) => {
                            g.setter({ ...g.state, cnic: e.target.value });
                            clearFieldError(`${prefix}.cnic`);
                          }}
                          aria-invalid={Boolean(fieldErrors[`${prefix}.cnic`])}
                          className={`input font-mono-num ${
                            fieldErrors[`${prefix}.cnic`] ? 'input--error' : ''
                          }`}
                        />
                        {getFieldMessage(`${prefix}.cnic`) && (
                          <p className="field-error" dir={isUr ? 'rtl' : 'ltr'}>
                            {getFieldMessage(`${prefix}.cnic`)}
                          </p>
                        )}
                      </div>
                      <div>
                        <input
                          id={`wiz-${g.key}-mobile`}
                          name={`${g.key}_mobile`}
                          type="tel"
                          aria-label={`${g.label} Mobile Number`}
                          placeholder={isUr ? 'موبائل نمبر (03xx-xxxxxxx) *' : 'Mobile Number (03xx-xxxxxxx) *'}
                          value={g.state.mobile}
                          onChange={(e) => {
                            g.setter({ ...g.state, mobile: e.target.value });
                            clearFieldError(`${prefix}.mobile`);
                          }}
                          aria-invalid={Boolean(fieldErrors[`${prefix}.mobile`])}
                          className={`input font-mono-num ${
                            fieldErrors[`${prefix}.mobile`] ? 'input--error' : ''
                          }`}
                        />
                        {getFieldMessage(`${prefix}.mobile`) && (
                          <p className="field-error" dir={isUr ? 'rtl' : 'ltr'}>
                            {getFieldMessage(`${prefix}.mobile`)}
                          </p>
                        )}
                      </div>
                      <div>
                        <input
                          id={`wiz-${g.key}-relation`}
                          name={`${g.key}_relation`}
                          aria-label={`${g.label} Relation`}
                          placeholder={isUr ? 'رشتہ (اختیاری)' : 'Relation (Optional)'}
                          value={g.state.relation}
                          onChange={(e) => {
                            g.setter({ ...g.state, relation: e.target.value });
                            clearFieldError(`${prefix}.relation`);
                          }}
                          aria-invalid={Boolean(fieldErrors[`${prefix}.relation`])}
                          className={`input ${
                            fieldErrors[`${prefix}.relation`] ? 'input--error' : ''
                          }`}
                        />
                        {getFieldMessage(`${prefix}.relation`) && (
                          <p className="field-error" dir={isUr ? 'rtl' : 'ltr'}>
                            {getFieldMessage(`${prefix}.relation`)}
                          </p>
                        )}
                      </div>
                      <div>
                        <input
                          id={`wiz-${g.key}-occupation`}
                          name={`${g.key}_occupation`}
                          aria-label={`${g.label} Occupation`}
                          placeholder={isUr ? 'پیشہ (اختیاری)' : 'Occupation (Optional)'}
                          value={g.state.occupation}
                          onChange={(e) => {
                            g.setter({ ...g.state, occupation: e.target.value });
                            clearFieldError(`${prefix}.occupation`);
                          }}
                          aria-invalid={Boolean(fieldErrors[`${prefix}.occupation`])}
                          className={`input ${
                            fieldErrors[`${prefix}.occupation`] ? 'input--error' : ''
                          }`}
                        />
                        {getFieldMessage(`${prefix}.occupation`) && (
                          <p className="field-error" dir={isUr ? 'rtl' : 'ltr'}>
                            {getFieldMessage(`${prefix}.occupation`)}
                          </p>
                        )}
                      </div>
                      <div className="form-span-full">
                        <input
                          id={`wiz-${g.key}-address`}
                          name={`${g.key}_address`}
                          aria-label={`${g.label} Address`}
                          placeholder={isUr ? 'پتہ (اختیاری)' : 'Address (Optional)'}
                          value={g.state.address}
                          onChange={(e) => {
                            g.setter({ ...g.state, address: e.target.value });
                            clearFieldError(`${prefix}.address`);
                          }}
                          aria-invalid={Boolean(fieldErrors[`${prefix}.address`])}
                          className={`input ${
                            fieldErrors[`${prefix}.address`] ? 'input--error' : ''
                          }`}
                        />
                        {getFieldMessage(`${prefix}.address`) && (
                          <p className="field-error" dir={isUr ? 'rtl' : 'ltr'}>
                            {getFieldMessage(`${prefix}.address`)}
                          </p>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {step === 4 && (
            <div className="stack-md">
              <label htmlFor="wiz-ai-consent" className="checkbox-row checkbox-row--accent">
                <input
                  id="wiz-ai-consent"
                  name="aiDocCheckConsent"
                  type="checkbox"
                  checked={customer.aiDocCheckConsent}
                  onChange={(e) => void onConsentChange(e.target.checked)}
                  className="checkbox-input"
                />
                <span className="text-xs">
                  {isUr ? (
                    <>
                      <strong>اختیاری اے آئی کوالٹی چیک:</strong> میری اپ لوڈ کردہ تصویر صرف دھندلاپن یا کٹے کنارے دیکھنے کے لیے چیک کی جا سکتی ہے۔ شناختی کارڈ نمبر محفوظ نہیں کیا جاتا۔
                    </>
                  ) : (
                    <>
                      <strong>Optional AI Document Quality Check:</strong> My document image may be checked by an AI service only to detect blur, cropped edges, or missing parts. Extracted CNIC numbers are never saved.
                    </>
                  )}
                </span>
              </label>

              {uploadedPreviews.length > 0 && (
                <div>
                  <p className="label">
                    {isUr ? 'اپ لوڈ شدہ دستاویزات' : 'Uploaded Document Previews'}
                  </p>
                  <div className="wizard-docs-previews">
                    {uploadedPreviews.map(([key, item]) => (
                      <div key={key} className="doc-preview-tile">
                        <img
                          src={item.previewDataUrl}
                          alt={item.label}
                          width={180}
                          height={120}
                          loading="lazy"
                          className="doc-preview-img"
                        />
                        <p className="doc-preview-caption">{item.label}</p>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <div className="stack-sm">
                {(
                  [
                    [
                      'cnicFront',
                      'cnic_front',
                      isUr ? 'درخواست گزار شناختی کارڈ فرنٹ *' : 'Applicant CNIC Front *',
                    ],
                    [
                      'cnicBack',
                      'cnic_back',
                      isUr ? 'درخواست گزار شناختی کارڈ بیک *' : 'Applicant CNIC Back *',
                    ],
                    [
                      'photo',
                      'photo',
                      isUr ? 'درخواست گزار پاسپورٹ تصویر *' : 'Applicant Passport Photo *',
                    ],
                    [
                      'incomeProof',
                      null,
                      isUr
                        ? 'تنخواہ سلپ / کاروباری ثبوت (اختیاری)'
                        : 'Salary Slip / Business Proof (Optional)',
                    ],
                    [
                      'guarantor1Cnic',
                      null,
                      isUr ? 'ضامن 1 شناختی کارڈ (اختیاری)' : 'Guarantor 1 CNIC (Optional)',
                    ],
                    [
                      'guarantor2Cnic',
                      null,
                      isUr ? 'ضامن 2 شناختی کارڈ (اختیاری)' : 'Guarantor 2 CNIC (Optional)',
                    ],
                  ] as const
                ).map(([key, expectedType, title]) => {
                  const doc = docs[key];
                  const docErr = getFieldMessage(`documents.${key}`);
                  return (
                    <div
                      key={key}
                      className={`surface-muted stack-xs ${docErr ? 'doc-card--error' : ''}`}
                    >
                      <div className="row-between">
                        <div>
                          <p className="text-sm fw-600">{title}</p>
                          <p className="text-xs text-muted">
                            {doc.publicId
                              ? isUr
                                ? `محفوظ طور پر منسلک: ${doc.fileName}`
                                : `Attached securely: ${doc.fileName}`
                              : isUr
                              ? 'ابھی اپ لوڈ نہیں ہوا'
                              : 'Not uploaded yet'}
                          </p>
                        </div>
                        <label htmlFor={`wiz-file-${key}`} className="btn btn-outline-primary btn-sm">
                          <span>
                            {checkingDocKey === key
                              ? isUr
                                ? 'اپ لوڈ ہو رہا ہے...'
                                : 'Uploading...'
                              : doc.publicId
                              ? isUr
                                ? 'فائل تبدیل کریں'
                                : 'Replace File'
                              : isUr
                              ? 'فائل اپ لوڈ (زیادہ سے زیادہ 3MB)'
                              : 'Upload File (max 3MB)'}
                          </span>
                          <input
                            id={`wiz-file-${key}`}
                            name={`doc_${key}`}
                            type="file"
                            accept="image/jpeg,image/png,image/webp,application/pdf"
                            className="sr-only-input"
                            disabled={checkingDocKey !== null}
                            onChange={(e) =>
                              void handleFileSelect(key, expectedType, e.target.files?.[0])
                            }
                          />
                        </label>
                      </div>
                      {docErr && (
                        <p className="field-error" dir={isUr ? 'rtl' : 'ltr'}>
                          {docErr}
                        </p>
                      )}

                      {doc.aiCheck && (
                        <div
                          className={`alert ${
                            doc.aiCheck.overallOk ? 'alert-success' : 'alert-warning'
                          }`}
                        >
                          <div className="stack-xs">
                            <div className="row-wrap fw-600 text-xs">
                              {doc.aiCheck.overallOk ? (
                                <CheckCircle2 size={16} />
                              ) : (
                                <AlertCircle size={16} />
                              )}
                              <span>
                                AI Check (advisory):{' '}
                                {doc.aiCheck.overallOk
                                  ? 'Photo looks clear and readable'
                                  : 'Please review photo clarity'}
                              </span>
                            </div>
                            {doc.aiCheck.issues.length > 0 && (
                              <ul className="list-disc-compact text-xs">
                                {doc.aiCheck.issues.map((issue, idx) => (
                                  <li key={idx}>{issue}</li>
                                ))}
                              </ul>
                            )}
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {step === 5 && (
            <div className="stack-md">
              {fieldErrorSummaryItems.length > 0 && (
                <div className="alert alert-danger" role="alert" dir={isUr ? 'rtl' : 'ltr'}>
                  <AlertCircle size={18} className="shrink-0" />
                  <span>{buildApplicationSummary(fieldErrorSummaryItems, lang).summary}</span>
                </div>
              )}

              <div className="surface-muted stack-xs">
                <div className="row-wrap fw-700 text-sm">
                  <FileCheck2 size={18} className="icon-primary" />
                  <span>{isUr ? 'درخواست کا خلاصہ' : 'Application Summary'}</span>
                </div>
                <p className="text-xs text-muted">
                  {isUr ? 'درخواست گزار' : 'Applicant'}: <strong>{fullName}</strong> ({cnic}) ·{' '}
                  {mobile}
                </p>
                <p className="text-xs text-muted">
                  {isUr ? 'آئٹم' : 'Item'}: <strong>{product.name}</strong> ·{' '}
                  {isUr ? 'ایڈوانس' : 'Advance'}: <strong>{formatRs(terms.advance)}</strong> ·{' '}
                  <strong>{formatRs(terms.kist)}/month</strong> for {terms.months}{' '}
                  {isUr ? 'ماہ' : 'months'}
                </p>
                <p className="text-xs text-muted">
                  {isUr ? 'ضامن' : 'Guarantors'}: {g1.name} &amp; {g2.name}
                </p>
              </div>

              <div>
                <label
                  htmlFor="wiz-declared"
                  className={`checkbox-row ${fieldErrors.declared ? 'checkbox-row--error' : ''}`}
                >
                  <input
                    id="wiz-declared"
                    name="declared"
                    type="checkbox"
                    checked={declared}
                    onChange={(e) => {
                      setDeclared(e.target.checked);
                      clearFieldError('declared');
                    }}
                    className="checkbox-input"
                  />
                  <span>
                    {isUr
                      ? 'میں تصدیق کرتا/کرتی ہوں کہ فراہم کردہ تمام ذاتی، ملازمت اور ضامنوں کی معلومات درست ہیں، اور میں Al-Sadie کی اقساط کی شرائط قبول کرتا/کرتی ہوں۔'
                      : "I confirm that all personal, employment, and guarantor information provided is accurate, and I accept Al-Sadie's Installment Terms."}
                  </span>
                </label>
                {getFieldMessage('declared') && (
                  <p className="field-error" dir={isUr ? 'rtl' : 'ltr'}>
                    {getFieldMessage('declared')}
                  </p>
                )}
              </div>

              <div className="row-wrap text-xs text-muted">
                <ShieldCheck size={16} className="icon-primary" />
                <span>
                  {isUr
                    ? 'درخواست کا اسٹیٹس شروع میں زیرِ التواء (Pending) ہوگا۔ ذاتی دستاویزات محفوظ رکھی جاتی ہیں۔'
                    : 'Status starts as Pending. Private documents are stored securely and never exposed publicly.'}
                </span>
              </div>
            </div>
          )}
        </div>

        <div className="modal-footer">
          <button
            type="button"
            disabled={step === 1}
            onClick={() => setStep((s) => Math.max(1, s - 1))}
            className="btn btn-outline"
          >
            {isUr ? 'پیچھے' : 'Back'}
          </button>
          {step < 5 ? (
            <button
              type="button"
              onClick={() => setStep((s) => Math.min(5, s + 1))}
              className="btn btn-primary"
            >
              {isUr ? 'اگلا مرحلہ' : 'Next Step'}
            </button>
          ) : (
            <button
              type="button"
              disabled={submitting || checkingDocKey !== null}
              onClick={() => void handleSubmit()}
              className="btn btn-primary"
            >
              {submitting
                ? isUr
                  ? 'جمع ہو رہا ہے...'
                  : 'Submitting...'
                : isUr
                ? 'درخواست جمع کروائیں'
                : 'Submit Application'}
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
