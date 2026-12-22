import type { Db } from 'mongodb';
import { collections, DbUnavailableError, requireDb, stripMongoId, stripMongoIds } from './db';
import {
  isPrivatePublicIdOwnedByUser,
  recalculateValidatedApplicationTerms,
  sanitizeApplicationForCustomer,
  sanitizePaymentForCustomer,
} from './customerLogic';
import { getEffectiveMinAdvance, getLowestMonthlyPlan } from './installment';
import { buildFallbackPublicSettings, toPublicCategory, toPublicProduct, toPublicSettings } from './publicStore';
import type {
  CalculatedTerms,
  Category,
  InAppNotification,
  InstallmentAccount,
  InstallmentApplication,
  KistPayment,
  PaymentAccountConfig,
  Product,
  ShopSettings,
} from '../types/store';

if (typeof window !== 'undefined') {
  throw new Error('src/lib/customerStore.ts is server-only and must never be imported in browser code.');
}

export async function pushCustomerNotification(
  db: Db,
  userId: string,
  title: string,
  message: string
): Promise<InAppNotification> {
  const notif: InAppNotification = {
    id: `notif-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    userId,
    title,
    message,
    isRead: false,
    createdAt: new Date().toISOString(),
  };
  await collections(db).notifications.insertOne({ _id: notif.id, ...notif });
  return notif;
}

export function sanitizeAccountForCustomer(account: InstallmentAccount): InstallmentAccount {
  return {
    id: String(account.id),
    accountNo: String(account.accountNo),
    applicationId: String(account.applicationId),
    customerId: String(account.customerId),
    customerName: String(account.customerName),
    customerPhone: String(account.customerPhone),
    productName: String(account.productName),
    productSlug: String(account.productSlug),
    terms: account.terms,
    deliveryDate: String(account.deliveryDate),
    firstDueDate: String(account.firstDueDate),
    totalPayable: Number(account.totalPayable),
    totalPaid: Number(account.totalPaid),
    balance: Number(account.balance),
    ...(typeof account.earlyRebateGranted === 'number'
      ? { earlyRebateGranted: account.earlyRebateGranted }
      : {}),
    status: account.status,
    kists: Array.isArray(account.kists)
      ? account.kists.map((k) => ({
          id: String(k.id),
          accountId: String(k.accountId),
          number: Number(k.number),
          dueDate: String(k.dueDate),
          amount: Number(k.amount),
          lateFee: Number(k.lateFee || 0),
          paidAmount: Number(k.paidAmount || 0),
          status: k.status,
          ...(k.paidAt ? { paidAt: String(k.paidAt) } : {}),
        }))
      : [],
  };
}

export function sanitizeNotificationForCustomer(n: InAppNotification): InAppNotification {
  return {
    id: String(n.id),
    userId: String(n.userId),
    title: String(n.title),
    message: String(n.message),
    isRead: Boolean(n.isRead),
    createdAt: String(n.createdAt),
  };
}

export function toCustomerSettings(raw: ShopSettings): ShopSettings {
  const base = toPublicSettings(raw);
  const activePaymentAccounts: PaymentAccountConfig[] = Array.isArray(raw.paymentAccounts)
    ? raw.paymentAccounts
        .filter((pa) => Boolean(pa && pa.isActive))
        .map((pa) => ({
          id: String(pa.id),
          method: pa.method,
          accountTitle: String(pa.accountTitle || ''),
          accountNumber: String(pa.accountNumber || ''),
          ...(pa.iban ? { iban: String(pa.iban) } : {}),
          instructions: String(pa.instructions || ''),
          isActive: true,
        }))
    : [];

  return {
    ...base,
    paymentAccounts: activePaymentAccounts,
  };
}

export async function getShopSettingsForServer(db: Db): Promise<ShopSettings> {
  const doc = await collections(db).settings.findOne({ _id: 'shop' });
  return stripMongoId<ShopSettings>(doc) || buildFallbackPublicSettings();
}

export interface CustomerPortalBundle {
  settings: ShopSettings;
  categories: Category[];
  products: Product[];
  accounts: InstallmentAccount[];
  applications: InstallmentApplication[];
  payments: KistPayment[];
  notifications: InAppNotification[];
  dbUnavailable: boolean;
}

export async function getCustomerPortalData(userId: string): Promise<CustomerPortalBundle> {
  try {
    const db = await requireDb();
    const cols = collections(db);
    const [settingsRaw, catDocs, prodDocs, accDocs, appDocs, payDocs, notifDocs] = await Promise.all([
      getShopSettingsForServer(db),
      cols.categories.find({ isActive: true }).sort({ order: 1 }).toArray(),
      cols.products.find({ isActive: true }).toArray(),
      cols.accounts.find({ customerId: userId }).sort({ deliveryDate: -1 }).toArray(),
      cols.applications.find({ customerId: userId }).sort({ createdAt: -1 }).toArray(),
      cols.payments.find({ customerId: userId }).sort({ createdAt: -1 }).toArray(),
      cols.notifications.find({ userId }).sort({ createdAt: -1 }).limit(100).toArray(),
    ]);

    return {
      settings: toCustomerSettings(settingsRaw),
      categories: stripMongoIds<Category>(catDocs).map(toPublicCategory),
      products: stripMongoIds<Product>(prodDocs).map(toPublicProduct),
      accounts: stripMongoIds<InstallmentAccount>(accDocs).map(sanitizeAccountForCustomer),
      applications: stripMongoIds<InstallmentApplication>(appDocs).map(sanitizeApplicationForCustomer),
      payments: stripMongoIds<KistPayment>(payDocs).map(sanitizePaymentForCustomer),
      notifications: stripMongoIds<InAppNotification>(notifDocs).map(sanitizeNotificationForCustomer),
      dbUnavailable: false,
    };
  } catch (err) {
    if (err instanceof DbUnavailableError) {
      return {
        settings: toCustomerSettings(buildFallbackPublicSettings()),
        categories: [],
        products: [],
        accounts: [],
        applications: [],
        payments: [],
        notifications: [],
        dbUnavailable: true,
      };
    }
    throw err;
  }
}

export function resolveApplyIntent(input: {
  applySlug?: string;
  monthsParam?: string;
  advanceParam?: string;
  products: Product[];
  categories: Category[];
  settings: ShopSettings;
}): { product: Product; terms: CalculatedTerms } | null {
  const { applySlug, monthsParam, advanceParam, products, categories, settings } = input;
  if (!applySlug) return null;

  const product = products.find((p) => p.slug === applySlug || p.id === applySlug);
  if (!product || !product.isActive || !product.installmentAvailable) return null;

  const cat = categories.find((c) => c.slug === product.categorySlug);
  const parsedMonths = Number(monthsParam);
  const parsedAdvance = Number(advanceParam);

  if (Number.isInteger(parsedMonths) && Number.isFinite(parsedAdvance)) {
    try {
      const terms = recalculateValidatedApplicationTerms({
        product,
        categoryMaxMonths: cat?.maxInstallmentMonths,
        settings,
        months: parsedMonths,
        advance: parsedAdvance,
      });
      return { product, terms };
    } catch {
      // Fall back to default lowest active plan if query parameters were stale or invalid
    }
  }

  const lowest = getLowestMonthlyPlan(product, settings, cat?.maxInstallmentMonths);
  if (!lowest) return null;

  const fallbackMin = getEffectiveMinAdvance(product.cashPrice, product, settings);
  if (lowest.advance < fallbackMin && lowest.advanceMode !== 'fixed') {
    try {
      const recalculated = recalculateValidatedApplicationTerms({
        product,
        categoryMaxMonths: cat?.maxInstallmentMonths,
        settings,
        months: lowest.months,
        advance: fallbackMin,
      });
      return { product, terms: recalculated };
    } catch {
      return { product, terms: lowest };
    }
  }

  return { product, terms: lowest };
}

/**
 * Verifies BOTH strict path format/prefix ownership AND that the publicId actually appears
 * in a persisted application or payment belonging to `userId` (`customerId === userId`).
 * Used strictly by `/api/me/media` (exact match, no prefix tricks, no path traversal).
 */
export async function verifyMediaOwnership(
  db: Db,
  userId: string,
  publicId: string
): Promise<boolean> {
  if (!isPrivatePublicIdOwnedByUser(publicId, userId, 'any')) {
    return false;
  }

  const cols = collections(db);
  const [appHit, payHit] = await Promise.all([
    cols.applications.findOne({
      customerId: userId,
      $or: [
        { 'documents.cnicFront.publicId': publicId },
        { 'documents.cnicBack.publicId': publicId },
        { 'documents.photo.publicId': publicId },
        { 'documents.bill.publicId': publicId },
        { 'documents.incomeProof.publicId': publicId },
        { 'documents.guarantor1Cnic.publicId': publicId },
        { 'documents.guarantor2Cnic.publicId': publicId },
      ],
    }),
    cols.payments.findOne({
      customerId: userId,
      proofPublicId: publicId,
    }),
  ]);

  return Boolean(appHit || payHit);
}
