import { z } from 'zod';
import { isValidCnic13Digits, isValidPkMobile } from './customerLogic';

export type AppLang = 'en' | 'ur';

export interface ApplicationFieldMeta {
  key: string;
  step: number;
  labelEn: string;
  labelUr: string;
  messageEn: string;
  messageUr: string;
}

export interface ApplicationFieldError {
  field: string;
  step: number;
  labelEn: string;
  labelUr: string;
  message: string;
  messageEn: string;
  messageUr: string;
}

export interface MappedApplicationValidationError {
  firstStep: number;
  summary: string;
  summaryEn: string;
  summaryUr: string;
  fieldErrors: Record<string, ApplicationFieldError>;
  items: ApplicationFieldError[];
}

export const APPLICATION_STEP_LABELS = {
  en: ['Plan', 'Applicant', 'Guarantors', 'Documents', 'Submit'] as const,
  ur: ['پلان', 'درخواست گزار', 'ضامن', 'کاغذات', 'جمع کروائیں'] as const,
};

function emptyToUndefined(value: unknown): unknown {
  if (typeof value === 'string') {
    const trimmed = value.trim();
    return trimmed === '' ? undefined : trimmed;
  }
  if (value === null) return undefined;
  return value;
}

function normalizeRequiredString(value: unknown): unknown {
  if (typeof value === 'string') return value.trim();
  if (value === null || value === undefined) return '';
  return value;
}

function requiredTrimmedString(min: number, max: number, msg: string) {
  return z.preprocess(
    normalizeRequiredString,
    z.string().min(min, msg).max(max, msg)
  );
}

function optionalTrimmedString(min: number, max: number, msg: string) {
  return z.preprocess(
    emptyToUndefined,
    z.string().min(min, msg).max(max, msg).optional()
  );
}

function requiredCnic(msg: string) {
  return z.preprocess(
    normalizeRequiredString,
    z.string().refine(isValidCnic13Digits, msg)
  );
}

function requiredMobile(msg: string) {
  return z.preprocess(
    normalizeRequiredString,
    z.string().refine(isValidPkMobile, msg)
  );
}

function optionalMobile(msg: string) {
  return z.preprocess(
    emptyToUndefined,
    z.string().refine(isValidPkMobile, msg).optional()
  );
}

export const applicationDocSchema = z
  .object({
    label: requiredTrimmedString(1, 120, 'Please enter a document label.'),
    fileName: requiredTrimmedString(1, 180, 'Please upload a valid document file.'),
    publicId: z.preprocess(emptyToUndefined, z.string().max(240).optional()),
    resourceType: z.enum(['image', 'raw']).optional(),
    aiCheck: z
      .object({
        checked: z.boolean(),
        overallOk: z.boolean(),
        issues: z.array(z.string().max(240)).max(10),
        cnicMatch: z.boolean().optional(),
        checkedAt: z.string().max(60).optional(),
      })
      .optional(),
  })
  .strict();

export const requiredApplicationDocSchema = applicationDocSchema.extend({
  publicId: requiredTrimmedString(10, 240, 'Please upload this required document.'),
});

function createGuarantorSchema(num: 1 | 2) {
  return z
    .object({
      name: requiredTrimmedString(
        2,
        80,
        `Please enter Guarantor ${num}'s name (at least 2 letters).`
      ),
      fatherName: optionalTrimmedString(
        2,
        80,
        `Please enter Guarantor ${num}'s father name (at least 2 letters).`
      ),
      cnic: requiredCnic(`Please enter a valid 13-digit CNIC for Guarantor ${num}.`),
      mobile: requiredMobile(
        `Please enter a valid mobile number (03XXXXXXXXX) for Guarantor ${num}.`
      ),
      address: optionalTrimmedString(
        4,
        220,
        `Please enter Guarantor ${num}'s address (at least 4 characters).`
      ),
      relation: optionalTrimmedString(
        2,
        60,
        `Please enter Guarantor ${num}'s relation (at least 2 letters).`
      ),
      occupation: optionalTrimmedString(
        2,
        80,
        `Please enter Guarantor ${num}'s occupation (at least 2 letters).`
      ),
      income: z.preprocess(
        (v) => (v === '' || v === null || v === undefined ? undefined : Number(v)),
        z.number().finite().nonnegative().max(50_000_000).optional()
      ),
    })
    .strict();
}

export const installmentApplicationSchema = z
  .object({
    customerId: z.preprocess(emptyToUndefined, z.string().optional()),
    idempotencyKey: z.preprocess(emptyToUndefined, z.string().min(8).max(80).optional()),
    productId: requiredTrimmedString(1, 120, 'Please select a valid product.'),
    advance: z.preprocess(
      (v) => (typeof v === 'string' && v.trim() !== '' ? Number(v) : v),
      z.number().finite().nonnegative()
    ),
    months: z.preprocess(
      (v) => (typeof v === 'string' && v.trim() !== '' ? Number(v) : v),
      z.number().int().min(1).max(36)
    ),
    declared: z.literal(true, {
      message: 'Please tick the declaration checkbox before submitting.',
    }),
    applicant: z
      .object({
        fullName: requiredTrimmedString(
          2,
          80,
          'Please enter your full name (at least 2 letters).'
        ),
        fatherName: requiredTrimmedString(
          2,
          80,
          "Please enter your father's or husband's name (at least 2 letters)."
        ),
        cnic: requiredCnic('Please enter a valid 13-digit CNIC (e.g. 17301-1234567-1).'),
        mobile: requiredMobile('Please enter a valid Pakistani mobile number (03XXXXXXXXX).'),
        whatsapp: optionalMobile('Please enter a valid WhatsApp number (03XXXXXXXXX).'),
        currentAddress: requiredTrimmedString(
          5,
          220,
          'Please enter your current home address (at least 5 characters).'
        ),
        permanentAddress: optionalTrimmedString(
          5,
          220,
          'Please enter a valid permanent address (at least 5 characters).'
        ),
        city: optionalTrimmedString(2, 60, 'Please enter a valid city name (at least 2 letters).'),
        yearsAtAddress: z.preprocess(
          (v) => (v === '' || v === null || v === undefined ? 0 : Number(v)),
          z.number().finite().min(0).max(100)
        ),
        houseStatus: z.enum(['Owned', 'Rented']).default('Owned'),
        occupation: z.enum(['Job', 'Business', 'Other']).default('Job'),
        employerOrShop: optionalTrimmedString(
          2,
          120,
          'Please enter a valid employer or shop name (at least 2 letters).'
        ),
        officePhone: z.preprocess(emptyToUndefined, z.string().max(25).optional()),
        monthlyIncome: z.preprocess(
          (v) => (v === '' || v === null || v === undefined ? 0 : Number(v)),
          z
            .number()
            .finite()
            .min(0)
            .max(50_000_000)
            .refine((n) => n === 0 || n >= 1000, 'Please enter a monthly income of at least Rs. 1,000.')
        ),
      })
      .strict(),
    guarantors: z.tuple([createGuarantorSchema(1), createGuarantorSchema(2)]),
    documents: z
      .object({
        cnicFront: requiredApplicationDocSchema,
        cnicBack: requiredApplicationDocSchema,
        photo: requiredApplicationDocSchema,
        // Legacy bill field is accepted and ignored so old clients never break the API.
        bill: z.unknown().optional(),
        incomeProof: applicationDocSchema.optional(),
        guarantor1Cnic: applicationDocSchema.optional(),
        guarantor2Cnic: applicationDocSchema.optional(),
      })
      .strict(),
  })
  .strict();

export type ParsedInstallmentApplicationInput = z.infer<typeof installmentApplicationSchema>;

const FIELD_META: Record<string, ApplicationFieldMeta> = {
  productId: {
    key: 'productId',
    step: 1,
    labelEn: 'Selected product',
    labelUr: 'منتخب پروڈکٹ',
    messageEn: 'Please select a valid product plan.',
    messageUr: 'براہِ کرم درست پروڈکٹ منتخب کریں۔',
  },
  advance: {
    key: 'advance',
    step: 1,
    labelEn: 'Advance amount',
    labelUr: 'ایڈوانس رقم',
    messageEn: 'Please enter a valid advance amount.',
    messageUr: 'براہِ کرم درست ایڈوانس رقم درج کریں۔',
  },
  months: {
    key: 'months',
    step: 1,
    labelEn: 'Plan duration',
    labelUr: 'اقساط کی مدت',
    messageEn: 'Please select a valid installment duration.',
    messageUr: 'براہِ کرم اقساط کی درست مدت منتخب کریں۔',
  },
  'applicant.fullName': {
    key: 'applicant.fullName',
    step: 2,
    labelEn: 'Applicant full name',
    labelUr: 'درخواست گزار کا نام',
    messageEn: 'Please enter your full name (at least 2 letters).',
    messageUr: 'براہِ کرم اپنا پورا نام درج کریں (کم از کم 2 حروف)۔',
  },
  'applicant.fatherName': {
    key: 'applicant.fatherName',
    step: 2,
    labelEn: 'Father / husband name',
    labelUr: 'والد یا شوہر کا نام',
    messageEn: "Please enter your father's or husband's name (at least 2 letters).",
    messageUr: 'براہِ کرم والد یا شوہر کا نام درج کریں (کم از کم 2 حروف)۔',
  },
  'applicant.cnic': {
    key: 'applicant.cnic',
    step: 2,
    labelEn: 'Applicant CNIC',
    labelUr: 'درخواست گزار کا شناختی کارڈ',
    messageEn: 'Please enter a valid 13-digit CNIC (e.g. 17301-1234567-1).',
    messageUr: 'براہِ کرم 13 ہندسوں کا درست شناختی کارڈ نمبر درج کریں۔',
  },
  'applicant.mobile': {
    key: 'applicant.mobile',
    step: 2,
    labelEn: 'Mobile number',
    labelUr: 'موبائل نمبر',
    messageEn: 'Please enter a valid Pakistani mobile number (03XXXXXXXXX).',
    messageUr: 'براہِ کرم درست موبائل نمبر درج کریں (03XXXXXXXXX)۔',
  },
  'applicant.whatsapp': {
    key: 'applicant.whatsapp',
    step: 2,
    labelEn: 'WhatsApp number',
    labelUr: 'واٹس ایپ نمبر',
    messageEn: 'Please enter a valid WhatsApp number (03XXXXXXXXX).',
    messageUr: 'براہِ کرم درست واٹس ایپ نمبر درج کریں (03XXXXXXXXX)۔',
  },
  'applicant.currentAddress': {
    key: 'applicant.currentAddress',
    step: 2,
    labelEn: 'Current address',
    labelUr: 'موجودہ پتہ',
    messageEn: 'Please enter your current home address (at least 5 characters).',
    messageUr: 'براہِ کرم اپنا موجودہ پتہ درج کریں (کم از کم 5 حروف)۔',
  },
  'applicant.permanentAddress': {
    key: 'applicant.permanentAddress',
    step: 2,
    labelEn: 'Permanent address',
    labelUr: 'مستقل پتہ',
    messageEn: 'Please enter a valid permanent address (at least 5 characters).',
    messageUr: 'براہِ کرم درست مستقل پتہ درج کریں (کم از کم 5 حروف)۔',
  },
  'applicant.city': {
    key: 'applicant.city',
    step: 2,
    labelEn: 'City',
    labelUr: 'شہر',
    messageEn: 'Please enter a valid city name (at least 2 letters).',
    messageUr: 'براہِ کرم درست شہر کا نام درج کریں (کم از کم 2 حروف)۔',
  },
  'applicant.yearsAtAddress': {
    key: 'applicant.yearsAtAddress',
    step: 2,
    labelEn: 'Years at address',
    labelUr: 'رہائش کے سال',
    messageEn: 'Please enter a valid number of years at this address.',
    messageUr: 'براہِ کرم رہائش کے درست سال درج کریں۔',
  },
  'applicant.employerOrShop': {
    key: 'applicant.employerOrShop',
    step: 2,
    labelEn: 'Employer / shop name',
    labelUr: 'ادارہ یا دکان کا نام',
    messageEn: 'Please enter a valid employer or shop name (at least 2 letters).',
    messageUr: 'براہِ کرم ادارے یا دکان کا درست نام درج کریں (کم از کم 2 حروف)۔',
  },
  'applicant.officePhone': {
    key: 'applicant.officePhone',
    step: 2,
    labelEn: 'Office phone',
    labelUr: 'دفتر کا نمبر',
    messageEn: 'Please enter a valid office phone number.',
    messageUr: 'براہِ کرم دفتر کا درست فون نمبر درج کریں۔',
  },
  'applicant.monthlyIncome': {
    key: 'applicant.monthlyIncome',
    step: 2,
    labelEn: 'Monthly income',
    labelUr: 'ماہانہ آمدنی',
    messageEn: 'Please enter a valid monthly income (Rs. 1,000 or more, or leave empty).',
    messageUr: 'براہِ کرم درست ماہانہ آمدنی درج کریں (کم از کم 1,000 روپے یا خالی چھوڑ دیں)۔',
  },
  'guarantors.0.name': {
    key: 'guarantors.0.name',
    step: 3,
    labelEn: 'Guarantor 1 name',
    labelUr: 'ضامن 1 کا نام',
    messageEn: "Please enter the guarantor's name (at least 2 letters).",
    messageUr: 'براہِ کرم ضامن 1 کا نام درج کریں (کم از کم 2 حروف)۔',
  },
  'guarantors.0.fatherName': {
    key: 'guarantors.0.fatherName',
    step: 3,
    labelEn: 'Guarantor 1 father name',
    labelUr: 'ضامن 1 کے والد کا نام',
    messageEn: "Please enter Guarantor 1's father name (at least 2 letters).",
    messageUr: 'براہِ کرم ضامن 1 کے والد کا نام درج کریں (کم از کم 2 حروف)۔',
  },
  'guarantors.0.cnic': {
    key: 'guarantors.0.cnic',
    step: 3,
    labelEn: 'Guarantor 1 CNIC',
    labelUr: 'ضامن 1 کا شناختی کارڈ',
    messageEn: 'Please enter a valid 13-digit CNIC for Guarantor 1.',
    messageUr: 'براہِ کرم ضامن 1 کا 13 ہندسوں کا درست شناختی کارڈ نمبر درج کریں۔',
  },
  'guarantors.0.mobile': {
    key: 'guarantors.0.mobile',
    step: 3,
    labelEn: 'Guarantor 1 mobile',
    labelUr: 'ضامن 1 کا موبائل نمبر',
    messageEn: 'Please enter a valid mobile number (03XXXXXXXXX) for Guarantor 1.',
    messageUr: 'براہِ کرم ضامن 1 کا درست موبائل نمبر درج کریں (03XXXXXXXXX)۔',
  },
  'guarantors.0.relation': {
    key: 'guarantors.0.relation',
    step: 3,
    labelEn: 'Guarantor 1 relation',
    labelUr: 'ضامن 1 کا رشتہ',
    messageEn: "Please enter Guarantor 1's relation (at least 2 letters).",
    messageUr: 'براہِ کرم ضامن 1 کا رشتہ درج کریں (کم از کم 2 حروف)۔',
  },
  'guarantors.0.occupation': {
    key: 'guarantors.0.occupation',
    step: 3,
    labelEn: 'Guarantor 1 occupation',
    labelUr: 'ضامن 1 کا پیشہ',
    messageEn: "Please enter Guarantor 1's occupation (at least 2 letters).",
    messageUr: 'براہِ کرم ضامن 1 کا پیشہ درج کریں (کم از کم 2 حروف)۔',
  },
  'guarantors.0.address': {
    key: 'guarantors.0.address',
    step: 3,
    labelEn: 'Guarantor 1 address',
    labelUr: 'ضامن 1 کا پتہ',
    messageEn: "Please enter Guarantor 1's address (at least 4 characters).",
    messageUr: 'براہِ کرم ضامن 1 کا پتہ درج کریں (کم از کم 4 حروف)۔',
  },
  'guarantors.1.name': {
    key: 'guarantors.1.name',
    step: 3,
    labelEn: 'Guarantor 2 name',
    labelUr: 'ضامن 2 کا نام',
    messageEn: "Please enter the guarantor's name (at least 2 letters).",
    messageUr: 'براہِ کرم ضامن 2 کا نام درج کریں (کم از کم 2 حروف)۔',
  },
  'guarantors.1.fatherName': {
    key: 'guarantors.1.fatherName',
    step: 3,
    labelEn: 'Guarantor 2 father name',
    labelUr: 'ضامن 2 کے والد کا نام',
    messageEn: "Please enter Guarantor 2's father name (at least 2 letters).",
    messageUr: 'براہِ کرم ضامن 2 کے والد کا نام درج کریں (کم از کم 2 حروف)۔',
  },
  'guarantors.1.cnic': {
    key: 'guarantors.1.cnic',
    step: 3,
    labelEn: 'Guarantor 2 CNIC',
    labelUr: 'ضامن 2 کا شناختی کارڈ',
    messageEn: 'Please enter a valid 13-digit CNIC for Guarantor 2.',
    messageUr: 'براہِ کرم ضامن 2 کا 13 ہندسوں کا درست شناختی کارڈ نمبر درج کریں۔',
  },
  'guarantors.1.mobile': {
    key: 'guarantors.1.mobile',
    step: 3,
    labelEn: 'Guarantor 2 mobile',
    labelUr: 'ضامن 2 کا موبائل نمبر',
    messageEn: 'Please enter a valid mobile number (03XXXXXXXXX) for Guarantor 2.',
    messageUr: 'براہِ کرم ضامن 2 کا درست موبائل نمبر درج کریں (03XXXXXXXXX)۔',
  },
  'guarantors.1.relation': {
    key: 'guarantors.1.relation',
    step: 3,
    labelEn: 'Guarantor 2 relation',
    labelUr: 'ضامن 2 کا رشتہ',
    messageEn: "Please enter Guarantor 2's relation (at least 2 letters).",
    messageUr: 'براہِ کرم ضامن 2 کا رشتہ درج کریں (کم از کم 2 حروف)۔',
  },
  'guarantors.1.occupation': {
    key: 'guarantors.1.occupation',
    step: 3,
    labelEn: 'Guarantor 2 occupation',
    labelUr: 'ضامن 2 کا پیشہ',
    messageEn: "Please enter Guarantor 2's occupation (at least 2 letters).",
    messageUr: 'براہِ کرم ضامن 2 کا پیشہ درج کریں (کم از کم 2 حروف)۔',
  },
  'guarantors.1.address': {
    key: 'guarantors.1.address',
    step: 3,
    labelEn: 'Guarantor 2 address',
    labelUr: 'ضامن 2 کا پتہ',
    messageEn: "Please enter Guarantor 2's address (at least 4 characters).",
    messageUr: 'براہِ کرم ضامن 2 کا پتہ درج کریں (کم از کم 4 حروف)۔',
  },
  'documents.cnicFront': {
    key: 'documents.cnicFront',
    step: 4,
    labelEn: 'CNIC Front photo',
    labelUr: 'شناختی کارڈ فرنٹ تصویر',
    messageEn: 'Please upload Applicant CNIC Front.',
    messageUr: 'براہِ کرم شناختی کارڈ کی اگلی تصویر اپ لوڈ کریں۔',
  },
  'documents.cnicBack': {
    key: 'documents.cnicBack',
    step: 4,
    labelEn: 'CNIC Back photo',
    labelUr: 'شناختی کارڈ بیک تصویر',
    messageEn: 'Please upload Applicant CNIC Back.',
    messageUr: 'براہِ کرم شناختی کارڈ کی پچھلی تصویر اپ لوڈ کریں۔',
  },
  'documents.photo': {
    key: 'documents.photo',
    step: 4,
    labelEn: 'Applicant photo',
    labelUr: 'درخواست گزار کی تصویر',
    messageEn: 'Please upload Applicant Passport Photo.',
    messageUr: 'براہِ کرم اپنی پاسپورٹ سائز تصویر اپ لوڈ کریں۔',
  },
  'documents.incomeProof': {
    key: 'documents.incomeProof',
    step: 4,
    labelEn: 'Income proof',
    labelUr: 'آمدنی کا ثبوت',
    messageEn: 'Please re-upload the income proof file.',
    messageUr: 'براہِ کرم آمدنی کے ثبوت کی فائل دوبارہ اپ لوڈ کریں۔',
  },
  'documents.guarantor1Cnic': {
    key: 'documents.guarantor1Cnic',
    step: 4,
    labelEn: 'Guarantor 1 CNIC file',
    labelUr: 'ضامن 1 شناختی کارڈ فائل',
    messageEn: 'Please re-upload Guarantor 1 CNIC file.',
    messageUr: 'براہِ کرم ضامن 1 کے شناختی کارڈ کی فائل دوبارہ اپ لوڈ کریں۔',
  },
  'documents.guarantor2Cnic': {
    key: 'documents.guarantor2Cnic',
    step: 4,
    labelEn: 'Guarantor 2 CNIC file',
    labelUr: 'ضامن 2 شناختی کارڈ فائل',
    messageEn: 'Please re-upload Guarantor 2 CNIC file.',
    messageUr: 'براہِ کرم ضامن 2 کے شناختی کارڈ کی فائل دوبارہ اپ لوڈ کریں۔',
  },
  declared: {
    key: 'declared',
    step: 5,
    labelEn: 'Declaration checkbox',
    labelUr: 'اقرار نامہ باکس',
    messageEn: 'Please tick the declaration checkbox to submit your application.',
    messageUr: 'براہِ کرم درخواست جمع کرانے کے لیے اقرار نامہ پر نشان لگائیں۔',
  },
};

function resolveFieldKey(pathParts: readonly PropertyKey[]): string {
  const joined = pathParts.map((part) => String(part)).join('.');
  if (FIELD_META[joined]) return joined;

  // Map nested document errors (e.g. documents.cnicFront.publicId) to the document slot
  const docMatch = /^documents\.([a-zA-Z0-9]+)\./.exec(joined);
  if (docMatch && FIELD_META[`documents.${docMatch[1]}`]) {
    return `documents.${docMatch[1]}`;
  }

  if (joined.startsWith('guarantors.0')) return 'guarantors.0.name';
  if (joined.startsWith('guarantors.1')) return 'guarantors.1.name';
  if (joined === 'guarantors') return 'guarantors.0.name';
  if (joined === 'documents') return 'documents.cnicFront';
  if (joined === 'applicant') return 'applicant.fullName';
  return 'form';
}

export function buildApplicationSummary(
  items: ApplicationFieldError[],
  lang: AppLang = 'en'
): { summary: string; summaryEn: string; summaryUr: string } {
  if (items.length === 0) {
    return {
      summary: lang === 'ur' ? 'براہِ کرم اپنی درخواست کی تفصیلات چیک کریں۔' : 'Please check your application details.',
      summaryEn: 'Please check your application details.',
      summaryUr: 'براہِ کرم اپنی درخواست کی تفصیلات چیک کریں۔',
    };
  }
  const enList = items.slice(0, 4).map((i) => `${i.labelEn} (Step ${i.step})`);
  const urList = items.slice(0, 4).map((i) => `${i.labelUr} (مرحلہ ${i.step})`);
  const extraCount = items.length > 4 ? items.length - 4 : 0;
  const summaryEn = `Please fix: ${enList.join(', ')}${extraCount > 0 ? ` and ${extraCount} more` : ''}`;
  const summaryUr = `براہِ کرم درست کریں: ${urList.join('، ')}${extraCount > 0 ? ` اور ${extraCount} مزید` : ''}`;
  return {
    summary: lang === 'ur' ? summaryUr : summaryEn,
    summaryEn,
    summaryUr,
  };
}

export function mapApplicationZodIssues(
  issues: readonly z.ZodIssue[],
  lang: AppLang = 'en'
): MappedApplicationValidationError {
  const fieldErrors: Record<string, ApplicationFieldError> = {};
  const items: ApplicationFieldError[] = [];

  for (const issue of issues) {
    const key = resolveFieldKey(issue.path);
    if (fieldErrors[key]) continue;

    const meta = FIELD_META[key] || {
      key: 'form',
      step: 5,
      labelEn: 'Application details',
      labelUr: 'درخواست کی تفصیلات',
      messageEn: 'Please review your application details and try again.',
      messageUr: 'براہِ کرم اپنی درخواست کی تفصیلات دوبارہ چیک کریں۔',
    };

    const entry: ApplicationFieldError = {
      field: meta.key,
      step: meta.step,
      labelEn: meta.labelEn,
      labelUr: meta.labelUr,
      message: lang === 'ur' ? meta.messageUr : meta.messageEn,
      messageEn: meta.messageEn,
      messageUr: meta.messageUr,
    };
    fieldErrors[meta.key] = entry;
    items.push(entry);
  }

  items.sort((a, b) => a.step - b.step);
  const firstStep = items[0]?.step ?? 5;
  const { summary, summaryEn, summaryUr } = buildApplicationSummary(items, lang);

  return { firstStep, summary, summaryEn, summaryUr, fieldErrors, items };
}

export function buildFieldError(key: string, lang: AppLang = 'en'): ApplicationFieldError {
  const meta = FIELD_META[key] || {
    key,
    step: 5,
    labelEn: 'Application details',
    labelUr: 'درخواست کی تفصیلات',
    messageEn: 'Please review your application details and try again.',
    messageUr: 'براہِ کرم اپنی درخواست کی تفصیلات دوبارہ چیک کریں۔',
  };
  return {
    field: meta.key,
    step: meta.step,
    labelEn: meta.labelEn,
    labelUr: meta.labelUr,
    message: lang === 'ur' ? meta.messageUr : meta.messageEn,
    messageEn: meta.messageEn,
    messageUr: meta.messageUr,
  };
}
