import { z } from 'zod';

export const productPlanSchema = z
  .object({
    months: z.number().int().min(1).max(36),
    mode: z.enum(['percent', 'fixed']).optional(),
    markupPercent: z.number().finite().min(0).max(500).default(0),
    advanceMode: z.enum(['fixed', 'flexible']).optional(),
    advance: z.number().int().min(0).optional(),
    kist: z.number().int().positive().optional(),
    lastKist: z.number().int().min(0).optional(),
    totalPayable: z.number().int().positive().optional(),
    isActive: z.boolean(),
    note: z.string().trim().max(120).optional(),
  })
  .strict();

export const productMinAdvanceSchema = z
  .object({
    type: z.enum(['percent', 'fixed']),
    value: z.number().finite().min(0),
  })
  .strict();

export function isAllowedProductImageUrl(url: string): boolean {
  const v = url.trim();
  return (
    v.startsWith('https://') ||
    v.startsWith('/src/assets/') ||
    v.startsWith('/images/')
  );
}

export const productImageSchema = z
  .object({
    url: z
      .string()
      .trim()
      .min(1)
      .max(600)
      .refine(
        isAllowedProductImageUrl,
        'Product image must be hosted on HTTPS (Cloudinary) or bundled assets.'
      ),
    publicId: z.string().trim().max(240).optional(),
    alt: z.string().trim().max(180).optional(),
  })
  .strict();
