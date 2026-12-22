import type { Category, InstallmentPlanOption, ShopSettings } from '../types/store';
import {
  SHOP_ADDRESS_FALLBACK,
  SHOP_BRAND_FALLBACK,
  SHOP_CITY_FALLBACK,
  SHOP_TIMINGS_FALLBACK,
} from './constants';

export const DEFAULT_SHOP_PLANS: InstallmentPlanOption[] = [
  { months: 3, markupPercent: 6, isActive: true },
  { months: 6, markupPercent: 10, isActive: true },
  { months: 9, markupPercent: 14, isActive: true },
  { months: 12, markupPercent: 18, isActive: true },
  { months: 18, markupPercent: 26, isActive: true },
  { months: 24, markupPercent: 34, isActive: true },
];

export interface InitialShopDefaultsInput {
  shopName?: string;
  shopPhone?: string;
  shopWhatsapp?: string;
  shopAddress?: string;
  mapsLink?: string;
  aiEnabled?: boolean;
}

export function createInitialShopSettings(input: InitialShopDefaultsInput = {}): ShopSettings {
  const shopName = input.shopName?.trim() || SHOP_BRAND_FALLBACK;
  const phones = input.shopPhone
    ? input.shopPhone
        .split(',')
        .map((p) => p.trim())
        .filter(Boolean)
    : [];
  const whatsapp = input.shopWhatsapp?.trim() || (phones[0] ? phones[0].replace(/\D/g, '') : '');
  const address = input.shopAddress?.trim() || SHOP_ADDRESS_FALLBACK;
  const mapLink = input.mapsLink?.trim() || '';

  return {
    shopName,
    tagline: 'Electronics, Bikes & Home Appliances — Cash & Easy Monthly Kist',
    phones,
    whatsapp,
    address,
    city: SHOP_CITY_FALLBACK,
    timings: SHOP_TIMINGS_FALLBACK,
    mapLink,
    minAdvancePercent: 20,
    graceDays: 5,
    lateFee: { type: 'fixed', amount: 500 },
    earlySettlementRebatePercent: 25,
    plans: DEFAULT_SHOP_PLANS.map((p) => ({ ...p })),
    // Shop payment accounts (JazzCash, Easypaisa, Bank IBAN) are managed in Admin Settings (MongoDB).
    paymentAccounts: [],
    banners: [],
    ai: {
      enabled: Boolean(input.aiEnabled),
      dailyLimitPerUser: 30,
      dailyGlobalCap: 500,
      productWriterDailyLimit: 50,
      monthlyCostAlertUsd: 15,
      chatbotGreeting: `Assalam-o-Alaikum! Welcome to ${shopName}. Ask me about cash prices, monthly kist quotes, required CNIC/guarantor documents, or your installment balance in English, Roman Urdu, or اردو.`,
      features: {
        chatbot: true,
        smartSearch: true,
        advisor: true,
        productWriter: true,
        priceImport: true,
        paymentCheck: true,
        docCheck: true,
        applicationSummary: true,
        reminderWriter: true,
        dailyBrief: true,
        businessAssistant: true,
        inboxTriage: true,
      },
    },
  };
}

export const SEED_SETTINGS: ShopSettings = createInitialShopSettings();

export const SEED_CATEGORIES: Category[] = [
  { id: 'cat-bikes', name: 'Bikes', nameUrdu: 'موٹر سائیکلز', slug: 'bikes', order: 1, maxInstallmentMonths: 24, isActive: true },
  { id: 'cat-freezers', name: 'Freezers & Fridges', nameUrdu: 'فریزر اور فریج', slug: 'freezers', order: 2, maxInstallmentMonths: 18, isActive: true },
  { id: 'cat-acs', name: 'Air Conditioners', nameUrdu: 'ایئر کنڈیشنر', slug: 'air-conditioners', order: 3, maxInstallmentMonths: 18, isActive: true },
  { id: 'cat-phones', name: 'Mobile Phones', nameUrdu: 'موبائل فونز', slug: 'mobile-phones', order: 4, maxInstallmentMonths: 12, isActive: true },
  { id: 'cat-coolers', name: 'Air Coolers & Fans', nameUrdu: 'ایئر کولر اور پنکھے', slug: 'coolers-fans', order: 5, maxInstallmentMonths: 12, isActive: true },
  { id: 'cat-appliances', name: 'Home Appliances', nameUrdu: 'گھریلو آلات', slug: 'home-appliances', order: 6, maxInstallmentMonths: 18, isActive: true },
];
