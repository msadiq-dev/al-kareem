import type {
  ApplicationStatus,
  AccountStatus,
  KistStatus,
  PaymentMethod,
  PaymentStatus,
} from '../types/store';

export const SHOP_BRAND_FALLBACK = 'AL-Kareem';
export const SHOP_ADDRESS_FALLBACK =
  'Warsak Road, Near Peshawar Public School, Near Prime Hospital, New Ring Road';
export const SHOP_CITY_FALLBACK = 'Peshawar';
export const SHOP_TIMINGS_FALLBACK = 'Mon–Sat: 10:00 AM – 9:30 PM | Sun: Closed';

export const MIN_PLAN_MONTHS = 1;
export const MAX_PLAN_MONTHS = 36;
export const MAX_PRODUCT_IMAGES = 6;
export const MAX_PRODUCT_IMAGE_BYTES = 5 * 1024 * 1024;
export const MAX_DOCUMENT_BYTES = 3 * 1024 * 1024;
export const MAX_PRICE_LIST_FILES = 5;

export const ALLOWED_IMAGE_MIME_TYPES = ['image/jpeg', 'image/png', 'image/webp'] as const;
export const ALLOWED_DOCUMENT_MIME_TYPES = [
  'image/jpeg',
  'image/png',
  'image/webp',
  'application/pdf',
] as const;

export const APPLICATION_STATUSES: readonly ApplicationStatus[] = [
  'Pending',
  'Under Review',
  'Approved',
  'Rejected',
  'Delivered',
  'Cancelled',
];

export const ACCOUNT_STATUSES: readonly AccountStatus[] = [
  'Active',
  'Completed',
  'Defaulted',
  'Cancelled',
];

export const KIST_STATUSES: readonly KistStatus[] = [
  'Upcoming',
  'Due',
  'Pending Verification',
  'Partially Paid',
  'Paid',
  'Overdue',
];

export const PAYMENT_STATUSES: readonly PaymentStatus[] = [
  'Pending Verification',
  'Verified',
  'Rejected',
];

export const PAYMENT_METHODS: readonly PaymentMethod[] = [
  'JazzCash',
  'Easypaisa',
  'Bank Transfer',
  'Cash',
  'Other',
];

export const WEAK_ADMIN_PASSWORDS = new Set([
  'password',
  'password123',
  '123456',
  '1234567',
  '12345678',
  '123456789',
  'admin',
  'admin123',
  'admin1234',
  'alkareem',
  'alkareem123',
  'alsadie',
  'alsadie123',
  'qwerty',
  'qwerty123',
  'passcode',
  'changeme',
  'letmein',
]);

export const MAX_PENDING_PROOFS_PER_ACCOUNT = 3;
export const PAYMENT_OVERPAYMENT_TOLERANCE_PKR = 50;

export const RATE_LIMITS = {
  LOGIN: { max: 15, windowMs: 10 * 60 * 1000 },
  LOGIN_PHONE: { max: 10, windowMs: 10 * 60 * 1000 },
  REGISTER: { max: 8, windowMs: 15 * 60 * 1000 },
  APPLICATION: { max: 10, windowMs: 15 * 60 * 1000 },
  PAYMENT: { max: 20, windowMs: 10 * 60 * 1000 },
  CONTACT: { max: 15, windowMs: 15 * 60 * 1000 },
  AI_PUBLIC: { max: 30, windowMs: 10 * 60 * 1000 },
} as const;
