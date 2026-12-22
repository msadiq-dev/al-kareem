import { cache } from 'react';
import { toPublicBanners } from './bannerLogic';
import { tryRequireDbPublic, collections, DbUnavailableError, stripMongoId, stripMongoIds } from './db';
import { env } from './env';
import { createInitialShopSettings, SEED_CATEGORIES } from './seedData';
import type { Category, Product, ShopSettings } from '../types/store';

if (typeof window !== 'undefined') {
  throw new Error('src/lib/publicStore.ts is server-only and must never be imported in browser code.');
}

interface PublicStoreCacheEntry {
  dbRef: unknown;
  expiresAt: number;
  data: PublicStorefrontData;
}

const PUBLIC_STORE_TTL_MS = 5000;

const globalForPublicStore = globalThis as typeof globalThis & {
  __alsadiePublicStoreCache?: PublicStoreCacheEntry | null;
};

export function invalidatePublicStoreCache(): void {
  globalForPublicStore.__alsadiePublicStoreCache = null;
}

export function buildFallbackPublicSettings(): ShopSettings {
  return createInitialShopSettings({
    shopName: env.shopName,
    shopPhone: env.shopPhone,
    shopWhatsapp: env.shopWhatsapp,
    shopAddress: env.shopAddress,
    mapsLink: env.mapsLink,
    aiEnabled: env.aiEnabled,
  });
}

export function toPublicSettings(raw: ShopSettings): ShopSettings {
  const safePlans = Array.isArray(raw.plans)
    ? raw.plans.map((p) => ({
        months: Number(p.months),
        mode: p.mode,
        markupPercent: Number(p.markupPercent),
        advanceMode: p.advanceMode,
        ...(typeof p.advance === 'number' ? { advance: p.advance } : {}),
        ...(typeof p.kist === 'number' ? { kist: p.kist } : {}),
        ...(typeof p.lastKist === 'number' ? { lastKist: p.lastKist } : {}),
        ...(typeof p.totalPayable === 'number' ? { totalPayable: p.totalPayable } : {}),
        isActive: Boolean(p.isActive),
        ...(p.note ? { note: String(p.note) } : {}),
      }))
    : [];

  const safeBanners = toPublicBanners(raw.banners);

  return {
    shopName: String(raw.shopName || env.shopName),
    tagline: String(raw.tagline || ''),
    phones: Array.isArray(raw.phones) ? raw.phones.map(String) : [],
    whatsapp: String(raw.whatsapp || ''),
    address: String(raw.address || ''),
    city: String(raw.city || ''),
    timings: String(raw.timings || ''),
    mapLink: String(raw.mapLink || ''),
    minAdvancePercent: Number(raw.minAdvancePercent ?? 20),
    graceDays: Number(raw.graceDays ?? 5),
    lateFee: {
      type: raw.lateFee?.type || 'fixed',
      amount: Number(raw.lateFee?.amount ?? 500),
    },
    earlySettlementRebatePercent: Number(raw.earlySettlementRebatePercent ?? 25),
    plans: safePlans,
    // Bank/wallet numbers are only exposed inside authenticated customer payment & admin screens.
    paymentAccounts: [],
    banners: safeBanners,
    ai: {
      enabled: Boolean(env.aiEnabled && raw.ai?.enabled),
      dailyLimitPerUser: Number(raw.ai?.dailyLimitPerUser ?? 30),
      dailyGlobalCap: Number(raw.ai?.dailyGlobalCap ?? 500),
      productWriterDailyLimit: Number(raw.ai?.productWriterDailyLimit ?? 50),
      monthlyCostAlertUsd: Number(raw.ai?.monthlyCostAlertUsd ?? 15),
      chatbotGreeting: String(raw.ai?.chatbotGreeting || ''),
      features: {
        chatbot: Boolean(raw.ai?.features?.chatbot),
        smartSearch: Boolean(raw.ai?.features?.smartSearch),
        advisor: Boolean(raw.ai?.features?.advisor),
        productWriter: Boolean(raw.ai?.features?.productWriter),
        priceImport: Boolean(raw.ai?.features?.priceImport),
        paymentCheck: Boolean(raw.ai?.features?.paymentCheck),
        docCheck: Boolean(raw.ai?.features?.docCheck),
        applicationSummary: Boolean(raw.ai?.features?.applicationSummary),
        reminderWriter: Boolean(raw.ai?.features?.reminderWriter),
        dailyBrief: Boolean(raw.ai?.features?.dailyBrief),
        businessAssistant: Boolean(raw.ai?.features?.businessAssistant),
        inboxTriage: Boolean(raw.ai?.features?.inboxTriage),
      },
    },
  };
}

export function toPublicCategory(raw: Category): Category {
  return {
    id: String(raw.id),
    name: String(raw.name),
    nameUrdu: String(raw.nameUrdu || ''),
    slug: String(raw.slug),
    order: Number(raw.order ?? 0),
    ...(typeof raw.maxInstallmentMonths === 'number'
      ? { maxInstallmentMonths: raw.maxInstallmentMonths }
      : {}),
    isActive: Boolean(raw.isActive),
  };
}

export function toPublicProduct(raw: Product): Product {
  return {
    id: String(raw.id),
    name: String(raw.name),
    slug: String(raw.slug),
    brand: String(raw.brand || ''),
    categorySlug: String(raw.categorySlug || ''),
    categoryName: String(raw.categoryName || ''),
    shortDescription: String(raw.shortDescription || ''),
    description: String(raw.description || ''),
    descriptionUrdu: String(raw.descriptionUrdu || ''),
    specs: Array.isArray(raw.specs)
      ? raw.specs.map((s) => ({ key: String(s.key), value: String(s.value) }))
      : [],
    ...(raw.imageUrl ? { imageUrl: String(raw.imageUrl) } : {}),
    ...(Array.isArray(raw.images)
      ? {
          images: raw.images
            .filter((img) => Boolean(img?.url))
            .map((img) => ({
              url: String(img.url),
              ...(img.alt ? { alt: String(img.alt) } : {}),
            })),
        }
      : {}),
    illustrationKey: raw.illustrationKey || 'freezer',
    imageAlt: String(raw.imageAlt || raw.name || ''),
    cashPrice: Number(raw.cashPrice || 0),
    ...(typeof raw.oldPrice === 'number' ? { oldPrice: raw.oldPrice } : {}),
    stock: Number(raw.stock ?? 0),
    warranty: String(raw.warranty || ''),
    installmentAvailable: Boolean(raw.installmentAvailable),
    ...(typeof raw.minAdvancePercent === 'number'
      ? { minAdvancePercent: raw.minAdvancePercent }
      : {}),
    ...(raw.minAdvance
      ? {
          minAdvance: {
            type: raw.minAdvance.type === 'fixed' ? 'fixed' : 'percent',
            value: Number(raw.minAdvance.value),
          },
        }
      : {}),
    ...(Array.isArray(raw.customPlans)
      ? {
          customPlans: raw.customPlans.map((p) => ({
            months: Number(p.months),
            mode: p.mode,
            markupPercent: Number(p.markupPercent),
            advanceMode: p.advanceMode,
            ...(typeof p.advance === 'number' ? { advance: p.advance } : {}),
            ...(typeof p.kist === 'number' ? { kist: p.kist } : {}),
            ...(typeof p.lastKist === 'number' ? { lastKist: p.lastKist } : {}),
            ...(typeof p.totalPayable === 'number' ? { totalPayable: p.totalPayable } : {}),
            isActive: Boolean(p.isActive),
            ...(p.note ? { note: String(p.note) } : {}),
          })),
        }
      : {}),
    isFeatured: Boolean(raw.isFeatured),
    isActive: Boolean(raw.isActive),
    seoTitle: String(raw.seoTitle || ''),
    seoDescription: String(raw.seoDescription || ''),
    tags: Array.isArray(raw.tags) ? raw.tags.map(String) : [],
  };
}

export interface PublicStorefrontData {
  settings: ShopSettings;
  categories: Category[];
  products: Product[];
  dbUnavailable: boolean;
}

const loadPublicStorefrontData = cache(async (): Promise<PublicStorefrontData> => {
  try {
    const db = await tryRequireDbPublic(15000);
    const useCache = process.env.NODE_ENV !== 'test';
    const cached = globalForPublicStore.__alsadiePublicStoreCache;
    if (useCache && cached && cached.dbRef === db && Date.now() < cached.expiresAt) {
      return cached.data;
    }

    const cols = collections(db);
    const [settingsDoc, catDocs, prodDocs] = await Promise.all([
      cols.settings.findOne({ _id: 'shop' }),
      cols.categories.find({ isActive: true }).sort({ order: 1 }).toArray(),
      cols.products.find({ isActive: true }).toArray(),
    ]);

    const settingsRaw = stripMongoId<ShopSettings>(settingsDoc) || buildFallbackPublicSettings();
    const categories = stripMongoIds<Category>(catDocs).map(toPublicCategory);
    const products = stripMongoIds<Product>(prodDocs).map(toPublicProduct);

    const result: PublicStorefrontData = {
      settings: toPublicSettings(settingsRaw),
      categories,
      products,
      dbUnavailable: false,
    };

    if (useCache) {
      globalForPublicStore.__alsadiePublicStoreCache = {
        dbRef: db,
        expiresAt: Date.now() + PUBLIC_STORE_TTL_MS,
        data: result,
      };
    }

    return result;
  } catch (err) {
    if (err instanceof DbUnavailableError) {
      return {
        settings: toPublicSettings(buildFallbackPublicSettings()),
        categories: SEED_CATEGORIES.map(toPublicCategory),
        products: [],
        dbUnavailable: true,
      };
    }
    throw err;
  }
});

export async function getPublicStorefrontData(): Promise<PublicStorefrontData> {
  return loadPublicStorefrontData();
}

export async function getPublicProductBySlug(slug: string): Promise<{
  product: Product | null;
  categories: Category[];
  settings: ShopSettings;
  allProducts: Product[];
  dbUnavailable: boolean;
}> {
  const data = await getPublicStorefrontData();
  const match = data.products.find((p) => p.slug === slug || p.id === slug) || null;
  return {
    product: match,
    categories: data.categories,
    settings: data.settings,
    allProducts: data.products,
    dbUnavailable: data.dbUnavailable,
  };
}

export function runCheapSpamRules(message: string): { isSpam: boolean; reason?: string } {
  const linkCount = (message.match(/https?:\/\//gi) || []).length;
  if (linkCount >= 2) {
    return { isSpam: true, reason: 'Multiple external links detected.' };
  }
  if (/crypto|casino|lottery|bitcoin|whatsapp hack|win free gift/i.test(message)) {
    return { isSpam: true, reason: 'Promotional spam keywords detected.' };
  }
  return { isSpam: false };
}
