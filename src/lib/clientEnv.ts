import { z } from 'zod';
import { SHOP_ADDRESS_FALLBACK, SHOP_BRAND_FALLBACK } from './constants';

const clientEnvSchema = z.object({
  siteUrl: z.string(),
  cloudinaryCloudName: z.string(),
  shopName: z.string(),
  shopPhone: z.string(),
  shopWhatsapp: z.string(),
  shopAddress: z.string(),
  mapsLink: z.string(),
});

function cleanEnvValue(value: string | undefined): string {
  const trimmed = (value || '').trim();
  return trimmed.startsWith('MY_') ? '' : trimmed;
}

// Next.js only inlines explicit NEXT_PUBLIC_* static property lookups in client bundles.
const parsed = clientEnvSchema.parse({
  siteUrl: cleanEnvValue(process.env.NEXT_PUBLIC_SITE_URL),
  cloudinaryCloudName: cleanEnvValue(process.env.NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME),
  shopName: cleanEnvValue(process.env.NEXT_PUBLIC_SHOP_NAME) || SHOP_BRAND_FALLBACK,
  shopPhone: cleanEnvValue(process.env.NEXT_PUBLIC_SHOP_PHONE),
  shopWhatsapp: cleanEnvValue(process.env.NEXT_PUBLIC_SHOP_WHATSAPP),
  shopAddress: cleanEnvValue(process.env.NEXT_PUBLIC_SHOP_ADDRESS) || SHOP_ADDRESS_FALLBACK,
  mapsLink: cleanEnvValue(process.env.NEXT_PUBLIC_MAPS_LINK),
});

export const clientEnv = Object.freeze(parsed);
