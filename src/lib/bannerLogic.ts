import { z } from 'zod';
import { MAX_PRODUCT_IMAGE_BYTES } from './constants';
import type { BannerFocalPoint, HomepageBanner } from '../types/store';

export const MAX_BANNERS = 5;
export const BANNER_FOLDER = 'al-sadie/banners';
export const BANNER_ALLOWED_FORMATS = ['jpg', 'jpeg', 'png', 'webp'] as const;
export const MAX_BANNER_BYTES = MAX_PRODUCT_IMAGE_BYTES;

const FOCAL_POINTS: readonly BannerFocalPoint[] = ['center', 'top', 'bottom', 'left', 'right'];

/**
 * Allows ONLY:
 * - empty / omitted
 * - internal paths starting with a single "/" (e.g. "/", "/shop", "/#catalog-section")
 * - absolute "https://" URLs
 * Rejects javascript:, data:, vbscript:, http://, protocol-relative //evil.com, backslashes, and bare relative paths.
 */
export function isSafeBannerButtonLink(href?: string): boolean {
  if (href === undefined || href === null) return true;
  const trimmed = href.trim();
  if (!trimmed) return true;
  if (/[\u0000-\u001F\u007F]/.test(trimmed) || trimmed.includes('\\') || /\s/.test(trimmed)) {
    return false;
  }
  if (trimmed.startsWith('/')) {
    return !trimmed.startsWith('//');
  }
  if (/^https:\/\//i.test(trimmed)) {
    try {
      const parsed = new URL(trimmed);
      return parsed.protocol === 'https:' && parsed.hostname.length > 0;
    } catch {
      return false;
    }
  }
  return false;
}

/**
 * Validates that a banner publicId sits directly inside `al-sadie/banners/`.
 */
export function isValidBannerPublicId(publicId?: string): boolean {
  if (!publicId || typeof publicId !== 'string') return false;
  const trimmed = publicId.trim();
  const prefix = `${BANNER_FOLDER}/`;
  if (!trimmed.startsWith(prefix)) return false;
  const tail = trimmed.slice(prefix.length);
  if (
    !tail ||
    tail.includes('/') ||
    tail.includes('..') ||
    tail.includes('%') ||
    tail.includes('\\') ||
    /\s/.test(tail)
  ) {
    return false;
  }
  return /^[a-zA-Z0-9._-]+$/.test(tail);
}

const DISALLOWED_BODY_KEYS = new Set([
  'imagedataurl',
  'base64',
  'dataurl',
  'filedata',
  'imagedata',
  'filebase64',
]);

/**
 * Rejects base64 / data URI image fields or values anywhere in a banner JSON payload.
 */
export function findDisallowedBannerPayloadReason(raw: unknown): string | null {
  if (raw === null || raw === undefined) return null;
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (/^data:/i.test(trimmed)) {
      return 'Base64 or data URL images are not accepted. Upload the image directly to Cloudinary and send its publicId.';
    }
    if (trimmed.length > 1000 && /^[A-Za-z0-9+/=\r\n]+$/.test(trimmed)) {
      return 'Raw base64 image payloads are not accepted.';
    }
    return null;
  }
  if (Array.isArray(raw)) {
    for (const item of raw) {
      const found = findDisallowedBannerPayloadReason(item);
      if (found) return found;
    }
    return null;
  }
  if (typeof raw === 'object') {
    for (const [key, val] of Object.entries(raw as Record<string, unknown>)) {
      if (DISALLOWED_BODY_KEYS.has(key.toLowerCase())) {
        return 'Base64 image fields are not accepted. Send only the Cloudinary publicId.';
      }
      const found = findDisallowedBannerPayloadReason(val);
      if (found) return found;
    }
  }
  return null;
}

/**
 * Ensures Cloudinary delivery URLs include `f_auto,q_auto` for optimal format and quality.
 */
export function buildCloudinaryBannerUrl(url: string): string {
  const trimmed = (url || '').trim();
  if (!trimmed) return '';
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:' || parsed.hostname !== 'res.cloudinary.com') {
      return trimmed;
    }
    const marker = '/image/upload/';
    const idx = parsed.pathname.indexOf(marker);
    if (idx === -1) return trimmed;
    const after = parsed.pathname.slice(idx + marker.length);
    if (/(^|[,/])f_auto([,/]|$)/.test(after) && /(^|[,/])q_auto([,/]|$)/.test(after)) {
      return trimmed;
    }
    parsed.pathname = `${parsed.pathname.slice(0, idx + marker.length)}f_auto,q_auto/${after}`;
    return parsed.toString();
  } catch {
    return trimmed;
  }
}

export function isTrustedCloudinaryBannerUrl(url: string, cloudName?: string): boolean {
  const trimmed = (url || '').trim();
  if (!trimmed) return false;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:' || parsed.hostname !== 'res.cloudinary.com') {
      return false;
    }
    if (cloudName && !parsed.pathname.startsWith(`/${cloudName}/`)) {
      return false;
    }
    return parsed.pathname.includes('/image/upload/') && parsed.pathname.includes(`/${BANNER_FOLDER}/`);
  } catch {
    return false;
  }
}

export const bannerInputSchema = z
  .object({
    id: z.string().trim().min(1, 'Banner ID is required.').max(80),
    publicId: z
      .string()
      .trim()
      .min(1, 'Please upload a banner image before saving.')
      .max(300)
      .refine((v) => isValidBannerPublicId(v), {
        message: 'Banner image must be uploaded to the authorized Cloudinary banners folder.',
      }),
    imageUrl: z.string().trim().max(600).optional(),
    imageLink: z
      .string()
      .trim()
      .max(400)
      .optional()
      .refine((v) => isSafeBannerButtonLink(v), {
        message: 'Image link must start with / or https://.',
      }),
    headline: z.string().trim().max(120).optional().default(''),
    subtitle: z.string().trim().max(240).optional().default(''),
    buttonText: z.string().trim().max(50).optional().default(''),
    buttonLink: z
      .string()
      .trim()
      .max(400)
      .optional()
      .default('')
      .refine((v) => isSafeBannerButtonLink(v), {
        message: 'Button link must start with / or https://.',
      }),
    altText: z
      .string()
      .trim()
      .min(2, 'Alt text is required (at least 2 characters).')
      .max(200),
    order: z.number().int().min(1).max(MAX_BANNERS).optional(),
    isActive: z.boolean(),
    focalPointDesktop: z.enum(FOCAL_POINTS as [BannerFocalPoint, ...BannerFocalPoint[]]).optional().default('center'),
    focalPointMobile: z.enum(FOCAL_POINTS as [BannerFocalPoint, ...BannerFocalPoint[]]).optional().default('center'),
  })
  .strict();

export const bannersPayloadSchema = z
  .object({
    banners: z.array(bannerInputSchema).max(MAX_BANNERS, `You can add at most ${MAX_BANNERS} banners.`),
  })
  .strict();

export type BannerInput = z.infer<typeof bannerInputSchema>;

/**
 * Projects stored banners into the safe public shape for the storefront:
 * - active banners only
 * - sorted ascending by order
 * - capped at MAX_BANNERS
 * - omits publicId and any private/unknown fields
 * - applies Cloudinary f_auto,q_auto delivery transform
 */
export function toPublicBanners(banners: HomepageBanner[] | undefined): HomepageBanner[] {
  if (!Array.isArray(banners)) return [];
  return [...banners]
    .filter((b) => Boolean(b && b.isActive && typeof b.imageUrl === 'string' && /^https:\/\//i.test(b.imageUrl.trim())))
    .sort((a, b) => Number(a.order || 0) - Number(b.order || 0))
    .slice(0, MAX_BANNERS)
    .map((b, idx) => {
      const safeButtonLink = b.buttonLink && isSafeBannerButtonLink(b.buttonLink) ? b.buttonLink.trim() : '';
      const safeImageLink = b.imageLink && isSafeBannerButtonLink(b.imageLink) ? b.imageLink.trim() : '';
      return {
        id: String(b.id),
        imageUrl: buildCloudinaryBannerUrl(String(b.imageUrl)),
        ...(safeImageLink ? { imageLink: safeImageLink } : {}),
        headline: String(b.headline || ''),
        subtitle: String(b.subtitle || ''),
        ...(b.buttonText ? { buttonText: String(b.buttonText) } : {}),
        ...(safeButtonLink ? { buttonLink: safeButtonLink } : {}),
        altText: String(b.altText || ''),
        order: idx + 1,
        isActive: true,
        ...(b.focalPointDesktop ? { focalPointDesktop: b.focalPointDesktop } : {}),
        ...(b.focalPointMobile ? { focalPointMobile: b.focalPointMobile } : {}),
      };
    });
}
