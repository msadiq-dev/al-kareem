import { z } from 'zod';
import { apiError, apiOk, handleRouteError } from '../../../../lib/apiResponse';
import { requireAuth } from '../../../../lib/auth';
import { getCloudinaryCredentials, signCloudinaryParams } from '../../../../lib/cloudinary';
import {
  ALLOWED_DOCUMENT_MIME_TYPES,
  ALLOWED_IMAGE_MIME_TYPES,
  MAX_DOCUMENT_BYTES,
  MAX_PRODUCT_IMAGE_BYTES,
} from '../../../../lib/constants';

export async function POST(req: Request) {
  try {
    const auth = await requireAuth(req);
    if (!auth.ok) return auth.response;

    const rawBody = await req.json();
    const schema = z
      .object({
        purpose: z
          .enum(['product', 'document', 'payment', 'banner', 'ai_temp', 'price_list'])
          .default('document'),
        mimeType: z.string().trim().min(3).max(80),
        fileSize: z.number().int().positive(),
      })
      .strict();

    const parsed = schema.safeParse(rawBody);
    if (!parsed.success) {
      return apiError(
        parsed.error.issues[0]?.message || 'Invalid upload sign parameters.',
        400
      );
    }

    const { purpose, fileSize } = parsed.data;
    const normalizedMime =
      parsed.data.mimeType.toLowerCase() === 'image/jpg'
        ? 'image/jpeg'
        : parsed.data.mimeType.toLowerCase();

    const isAdminOnlyPurpose =
      purpose === 'product' || purpose === 'banner' || purpose === 'price_list' || purpose === 'ai_temp';
    if (isAdminOnlyPurpose && auth.user.role !== 'admin') {
      return apiError('Owner access required for catalogue uploads.', 403);
    }

    const isPublicImagePurpose = purpose === 'product' || purpose === 'banner';
    const allowsPdf = purpose === 'document' || purpose === 'ai_temp' || purpose === 'price_list';
    const allowedMimeTypes: readonly string[] = allowsPdf
      ? ALLOWED_DOCUMENT_MIME_TYPES
      : ALLOWED_IMAGE_MIME_TYPES;

    if (!allowedMimeTypes.includes(normalizedMime)) {
      return apiError(
        allowsPdf
          ? 'Only JPG, PNG, WEBP, or PDF files are allowed.'
          : 'Only JPG, PNG, and WEBP image files are allowed.',
        400
      );
    }

    const maxBytes =
      isAdminOnlyPurpose ? MAX_PRODUCT_IMAGE_BYTES : MAX_DOCUMENT_BYTES;
    if (fileSize > maxBytes) {
      return apiError(
        `File is too large (max ${Math.round(maxBytes / (1024 * 1024))} MB).`,
        400
      );
    }

    const cld = getCloudinaryCredentials();
    if (!cld.configured) {
      return apiError(
        'Cloudinary is not configured. Set CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY, and CLOUDINARY_API_SECRET.',
        503
      );
    }

    const folder =
      purpose === 'product'
        ? 'al-sadie/products'
        : purpose === 'banner'
        ? 'al-sadie/banners'
        : purpose === 'price_list'
        ? 'al-sadie/supplier-lists'
        : purpose === 'ai_temp'
        ? `al-sadie/private/ai-temp/${auth.user.id}`
        : purpose === 'document'
        ? `al-sadie/private/docs/${auth.user.id}`
        : `al-sadie/private/payments/${auth.user.id}`;

    const uploadType = isPublicImagePurpose ? 'upload' : 'authenticated';
    const resourceType =
      allowsPdf && normalizedMime === 'application/pdf' ? 'auto' : 'image';
    const allowedFormats =
      allowsPdf ? 'jpg,jpeg,png,webp,pdf' : 'jpg,jpeg,png,webp';

    const timestamp = Math.floor(Date.now() / 1000);
    const paramsToSign: Record<string, string | number> = {
      allowed_formats: allowedFormats,
      folder,
      timestamp,
      type: uploadType,
    };
    const signature = signCloudinaryParams(paramsToSign, cld.apiSecret);

    return apiOk({
      configured: true,
      signature,
      timestamp,
      apiKey: cld.apiKey,
      cloudName: cld.cloudName,
      folder,
      uploadType,
      resourceType,
      allowedFormats,
    });
  } catch (err) {
    return handleRouteError(err);
  }
}
