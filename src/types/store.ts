export type Lang = 'en' | 'ur';
export type UserRole = 'customer' | 'admin' | 'staff';

export type PlanMode = 'percent' | 'fixed';
export type PlanAdvanceMode = 'fixed' | 'flexible';

export interface InstallmentPlanOption {
  months: number;
  mode?: PlanMode;
  markupPercent: number;
  advanceMode?: PlanAdvanceMode;
  advance?: number;
  kist?: number;
  lastKist?: number;
  totalPayable?: number;
  isActive: boolean;
  note?: string;
}

export interface PlanHistoryEntry {
  id: string;
  updatedAt: string;
  updatedBy: string;
  summary: string;
  plans: InstallmentPlanOption[];
}

export interface ProductSpec {
  key: string;
  value: string;
}

export interface ProductImage {
  url: string;
  publicId?: string;
  alt?: string;
}

export interface ProductMinAdvance {
  type: 'percent' | 'fixed';
  value: number;
}

export interface Category {
  id: string;
  name: string;
  nameUrdu: string;
  slug: string;
  order: number;
  maxInstallmentMonths?: number;
  isActive: boolean;
}

export interface Product {
  id: string;
  name: string;
  slug: string;
  brand: string;
  categorySlug: string;
  categoryName: string;
  shortDescription: string;
  description: string;
  descriptionUrdu: string;
  specs: ProductSpec[];
  imageUrl?: string;
  images?: ProductImage[];
  illustrationKey: 'freezer' | 'bike' | 'ac' | 'phone' | 'cooler' | 'fan' | 'washer' | 'tv';
  imageAlt: string;
  cashPrice: number;
  oldPrice?: number;
  stock: number;
  warranty: string;
  installmentAvailable: boolean;
  minAdvancePercent?: number;
  minAdvance?: ProductMinAdvance;
  customPlans?: InstallmentPlanOption[];
  planHistory?: PlanHistoryEntry[];
  isFeatured: boolean;
  isActive: boolean;
  seoTitle: string;
  seoDescription: string;
  tags: string[];
}

export interface PaymentAccountConfig {
  id: string;
  method: 'JazzCash' | 'Easypaisa' | 'Bank Transfer';
  accountTitle: string;
  accountNumber: string;
  iban?: string;
  instructions: string;
  isActive: boolean;
}

export interface AiFeatureToggles {
  chatbot: boolean;
  smartSearch: boolean;
  advisor: boolean;
  productWriter: boolean;
  priceImport: boolean;
  paymentCheck: boolean;
  docCheck: boolean;
  applicationSummary: boolean;
  reminderWriter: boolean;
  dailyBrief: boolean;
  businessAssistant: boolean;
  inboxTriage: boolean;
}

export type BannerFocalPoint = 'center' | 'top' | 'bottom' | 'left' | 'right';

export interface HomepageBanner {
  id: string;
  imageUrl: string;
  publicId?: string;
  imageLink?: string;
  headline: string;
  subtitle: string;
  buttonText?: string;
  buttonLink?: string;
  altText: string;
  order: number;
  isActive: boolean;
  focalPointDesktop?: BannerFocalPoint;
  focalPointMobile?: BannerFocalPoint;
}

export interface ShopSettings {
  shopName: string;
  tagline: string;
  phones: string[];
  whatsapp: string;
  address: string;
  city: string;
  timings: string;
  mapLink: string;
  minAdvancePercent: number;
  graceDays: number;
  lateFee: {
    type: 'none' | 'fixed' | 'perDay';
    amount: number;
  };
  earlySettlementRebatePercent: number;
  plans: InstallmentPlanOption[];
  paymentAccounts: PaymentAccountConfig[];
  banners?: HomepageBanner[];
  ai: {
    enabled: boolean;
    dailyLimitPerUser: number;
    dailyGlobalCap: number;
    productWriterDailyLimit: number;
    monthlyCostAlertUsd: number;
    chatbotGreeting: string;
    features: AiFeatureToggles;
  };
}

export interface UserProfile {
  id: string;
  name: string;
  phone: string;
  role: UserRole;
  cnic?: string;
  fatherName?: string;
  address?: string;
  city?: string;
  occupation?: string;
  monthlyIncome?: number;
  isBlocked: boolean;
  aiDocCheckConsent: boolean;
  aiDocCheckConsentAt?: string;
}

export interface DocumentCheckResult {
  checked: boolean;
  overallOk: boolean;
  issues: string[];
  cnicMatch?: boolean;
  checkedAt?: string;
}

export interface ApplicationDocumentItem {
  label: string;
  fileName: string;
  url?: string;
  publicId?: string;
  resourceType?: string;
  signedUrl?: string;
  previewDataUrl?: string;
  aiCheck?: DocumentCheckResult;
}

export interface GuarantorInfo {
  name: string;
  fatherName: string;
  cnic: string;
  mobile: string;
  address: string;
  relation: string;
  occupation: string;
  income?: number;
}

export interface CalculatedTerms {
  cashPrice: number;
  advance: number;
  advancePercent: number;
  months: number;
  markupPercent: number;
  financed: number;
  markup: number;
  totalPayable: number;
  kist: number;
  lastKist: number;
  grandTotal: number;
  mode?: PlanMode;
  advanceMode?: PlanAdvanceMode;
  note?: string;
}

export interface RiskFlag {
  code: string;
  severity: 'info' | 'warning' | 'high';
  message: string;
}

export interface ApplicationAiSummary {
  summary: string;
  strengths: string[];
  concerns: string[];
  missingInfo: string[];
  callQuestionsRomanUrdu: string[];
  generatedAt: string;
  dataHash?: string;
}

export type ApplicationStatus =
  | 'Pending'
  | 'Under Review'
  | 'Approved'
  | 'Rejected'
  | 'Delivered'
  | 'Cancelled';

export interface InstallmentApplication {
  id: string;
  applicationNo: string;
  customerId: string;
  productId: string;
  productSlug: string;
  productName: string;
  cashPrice: number;
  terms: CalculatedTerms;
  applicant: {
    fullName: string;
    fatherName: string;
    cnic: string;
    mobile: string;
    whatsapp: string;
    currentAddress: string;
    permanentAddress: string;
    city: string;
    yearsAtAddress: number;
    houseStatus: 'Owned' | 'Rented';
    occupation: 'Job' | 'Business' | 'Other';
    employerOrShop: string;
    officePhone: string;
    monthlyIncome: number;
    otherIncome?: number;
  };
  guarantors: [GuarantorInfo, GuarantorInfo];
  documents: {
    cnicFront: ApplicationDocumentItem;
    cnicBack: ApplicationDocumentItem;
    photo: ApplicationDocumentItem;
    bill?: ApplicationDocumentItem;
    incomeProof?: ApplicationDocumentItem;
    guarantor1Cnic?: ApplicationDocumentItem;
    guarantor2Cnic?: ApplicationDocumentItem;
  };
  status: ApplicationStatus;
  adminRemarks?: string;
  reviewedAt?: string;
  riskFlags: RiskFlag[];
  aiSummary?: ApplicationAiSummary;
  createdAt: string;
}

export type KistStatus =
  | 'Upcoming'
  | 'Due'
  | 'Pending Verification'
  | 'Partially Paid'
  | 'Paid'
  | 'Overdue';

export interface InstallmentKist {
  id: string;
  accountId: string;
  number: number;
  dueDate: string;
  amount: number;
  lateFee: number;
  paidAmount: number;
  status: KistStatus;
  paidAt?: string;
}

export type AccountStatus = 'Active' | 'Completed' | 'Defaulted' | 'Cancelled';

export interface InstallmentAccount {
  id: string;
  accountNo: string;
  applicationId: string;
  customerId: string;
  customerName: string;
  customerPhone: string;
  productName: string;
  productSlug: string;
  terms: CalculatedTerms;
  deliveryDate: string;
  firstDueDate: string;
  totalPayable: number;
  totalPaid: number;
  balance: number;
  earlyRebateGranted?: number;
  notes?: string;
  appliedPaymentIds?: string[];
  status: AccountStatus;
  kists: InstallmentKist[];
}

export type PaymentMethod = 'JazzCash' | 'Easypaisa' | 'Bank Transfer' | 'Cash' | 'Other';
export type PaymentStatus = 'Pending Verification' | 'Verified' | 'Rejected';
export type PaymentProcessingStep = 'claimed' | 'account_updated' | 'completed';

export interface PaymentAiAnalysis {
  appName: 'JazzCash' | 'Easypaisa' | 'BankApp' | 'Other' | 'Unknown';
  isSuccessScreen: boolean;
  transactionId: string;
  amount: number | null;
  currency: string;
  dateTime: string;
  senderName: string;
  senderLast4: string;
  receiverName: string;
  receiverLast4: string;
  confidence: number;
  visualConcerns: string[];
  comparisons: {
    tidMatches: boolean;
    amountMatches: boolean;
    dateWithin3Days: boolean;
    receiverMatchesShop: boolean;
    duplicateTid: boolean;
    duplicateImage: boolean;
  };
  flagLevel: 'ok' | 'review' | 'suspicious';
  reasons: string[];
  suggestedRejectReason: string;
  analysedAt: string;
}

export interface KistPayment {
  id: string;
  receiptNo?: string;
  accountId: string;
  accountNo: string;
  customerId: string;
  customerName: string;
  productName: string;
  amount: number;
  method: PaymentMethod;
  transactionId: string;
  paidOn: string;
  senderInfo: string;
  note?: string;
  proofFileName?: string;
  proofUrl?: string;
  proofPublicId?: string;
  proofResourceType?: string;
  proofSignedUrl?: string;
  proofDataUrl?: string;
  imageHash?: string;
  status: PaymentStatus;
  processingStep?: PaymentProcessingStep;
  processingStartedAt?: string;
  rejectReason?: string;
  allocations: { kistNumber: number; amount: number }[];
  source: 'online' | 'cash';
  aiAnalysis?: PaymentAiAnalysis;
  verifiedAt?: string;
  createdAt: string;
}

export interface InboxMessage {
  id: string;
  type: 'message' | 'cash_order';
  name: string;
  phone: string;
  city?: string;
  address?: string;
  productName?: string;
  amount?: number;
  message: string;
  isRead: boolean;
  isSpam: boolean;
  aiTriage?: {
    category:
      | 'product_inquiry'
      | 'installment_inquiry'
      | 'complaint'
      | 'payment_issue'
      | 'spam'
      | 'other';
    urgency: 'low' | 'medium' | 'high';
    language: string;
    sentiment: 'positive' | 'neutral' | 'negative';
    summary: string;
    suggestedReply: string;
  };
  createdAt: string;
}

export interface InAppNotification {
  id: string;
  userId: string;
  title: string;
  message: string;
  isRead: boolean;
  createdAt: string;
}

export interface AuditLogEntry {
  id: string;
  actorName: string;
  action: string;
  entity: string;
  entityId: string;
  detail: string;
  createdAt: string;
}

export interface AiLogEntry {
  id: string;
  feature: string;
  model: string;
  inputTokens: number;
  outputTokens: number;
  durationMs: number;
  estimatedCostUsd: number;
  status: 'ok' | 'error' | 'blocked';
  errorMessage?: string;
  createdAt: string;
}

export interface AdminAiDetails {
  provider: 'gemini' | 'anthropic' | 'openai';
  modelFast: string;
  modelVision: string;
  apiKeyConfigured: boolean;
}

export interface DailyBriefInsight {
  date: string;
  summary: string;
  metrics: {
    dueTodayCount: number;
    dueTodayAmount: number;
    overdueCount: number;
    overdueAmount: number;
    pendingProofs: number;
    pendingApplications: number;
  };
  priorityAccounts: {
    accountNo: string;
    customerName: string;
    productName: string;
    overdueAmount: number;
    daysLate: number;
    riskScore: number;
  }[];
  generatedAt: string;
}

export type ExtractStatus = 'OK' | 'Check' | 'Problem';

export interface ExtractedPlanRow {
  months: number | null;
  advance: number | null;
  kist: number | null;
  totalPayable: number | null;
  markupPercent: number | null;
  derivedMarkupPercent: number | null;
  lastKist: number | null;
  note: string;
  status: ExtractStatus;
  reasons: string[];
}

export interface ExtractedProductItem {
  id: string;
  selected: boolean;
  productName: string;
  brand: string;
  model: string;
  categoryGuess: string;
  cashPrice: number | null;
  advance: number | null;
  plans: ExtractedPlanRow[];
  confidence: number;
  unreadableFields: string[];
  status: ExtractStatus;
  reasons: string[];
  matchedProductId?: string;
  matchedProductName?: string;
  similarityScore?: number;
  oldCashPrice?: number;
  oldPlans?: InstallmentPlanOption[];
  applyAction?: 'update_existing' | 'create_draft';
}

export interface PlanExtractResponse {
  items: ExtractedProductItem[];
  warnings: string[];
  source: 'ai' | 'csv';
  keptReferenceCount?: number;
}

