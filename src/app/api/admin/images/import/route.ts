import { z } from 'zod';
import { apiError, apiOk, handleRouteError } from '../../../../../lib/apiResponse';
import { detectImageMagicMime } from '../../../../../lib/adminLogic';
import { assertSafeExternalUrl, pushAdminAudit } from '../../../../../lib/adminStore';
import { requireAdmin } from '../../../../../lib/auth';
import { getCloudinaryCredentials, signCloudinaryParams } from '../../../../../lib/cloudinary';
import { requireDb } from '../../../../../lib/db';
import { env } from '../../../../../lib/env';

const importSchema = z
  .object({
    url: z.string().trim().min(8).max(2048),
  })
  .strict();

export async function POST(req: Request) {
  try {
    const auth = await requireAdmin(req);
    if (!auth.ok) return auth.response;

    const rawBody = await req.json();
    const parsed = importSchema.safeParse(rawBody);
    if (!parsed.success) {
      return apiError('Please paste a valid image URL.', 400);
    }

    const cld = getCloudinaryCredentials();
    if (!cld.configured) {
      return apiError(
        'Cloudinary must be configured (CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY, CLOUDINARY_API_SECRET) before importing images.',
        503
      );
    }

    const MAX_REDIRECTS = 3;
    const MAX_BYTES = 4 * 1024 * 1024; // 4 MB limit
    const TIMEOUT_MS = 10000;
    const BLOCKED_MSG =
      'This website does not allow downloading. Please save the image and upload it from your device.';

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);

    try {
      let currentUrl = parsed.data.url;
      let response: Response | null = null;

      for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
        const safeUrl = await assertSafeExternalUrl(currentUrl);
        const resp = await fetch(safeUrl.toString(), {
          method: 'GET',
          redirect: 'manual',
          signal: controller.signal,
          headers: {
            'User-Agent': 'Mozilla/5.0 (compatible; AlSadieCatalogueBot/1.0)',
            Accept: 'image/webp,image/png,image/jpeg,image/*;q=0.8',
          },
        });

        if ([301, 302, 303, 307, 308].includes(resp.status)) {
          const loc = resp.headers.get('location');
          if (!loc) {
            return apiError('Invalid redirect while fetching image.', 422);
          }
          if (hop === MAX_REDIRECTS) {
            return apiError('Too many redirects while downloading image (max 3).', 422);
          }
          currentUrl = new URL(loc, safeUrl).toString();
          await assertSafeExternalUrl(currentUrl); // Re-check SSRF on every redirect hop
          continue;
        }

        response = resp;
        break;
      }

      if (!response) {
        return apiError('Could not reach image URL.', 422);
      }
      if ([401, 403, 406, 429].includes(response.status)) {
        return apiError(BLOCKED_MSG, 422);
      }
      if (!response.ok) {
        return apiError(
          `Could not download image (HTTP ${response.status}). Please verify the link or upload from your device.`,
          422
        );
      }

      const rawCt = (response.headers.get('content-type') || '')
        .split(';')[0]
        .trim()
        .toLowerCase();
      const allowedCt = ['image/jpeg', 'image/jpg', 'image/png', 'image/webp'];
      if (!rawCt || !allowedCt.includes(rawCt)) {
        return apiError('Link does not point to a valid JPG, PNG, or WEBP image.', 422);
      }

      const contentLen = Number(response.headers.get('content-length') || 0);
      const maxMbLabel = Math.round(MAX_BYTES / (1024 * 1024));
      if (Number.isFinite(contentLen) && contentLen > MAX_BYTES) {
        return apiError(`Remote image exceeds the ${maxMbLabel} MB size limit.`, 413);
      }

      const reader = response.body?.getReader();
      if (!reader) {
        return apiError('Empty image response from server.', 422);
      }

      const chunks: Buffer[] = [];
      let totalBytes = 0;
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (value) {
          totalBytes += value.byteLength;
          if (totalBytes > MAX_BYTES) {
            await reader.cancel().catch(() => {});
            return apiError(`Remote image exceeds the ${maxMbLabel} MB size limit.`, 413);
          }
          chunks.push(Buffer.from(value));
        }
      }

      const buffer = Buffer.concat(chunks, totalBytes);
      const magicMime = detectImageMagicMime(buffer);
      if (!magicMime) {
        return apiError('Downloaded file is not a valid JPG, PNG, or WEBP image.', 422);
      }

      const timestamp = Math.floor(Date.now() / 1000);
      const folder = 'al-sadie/products';
      const signature = signCloudinaryParams(
        { folder, timestamp, type: 'upload' },
        cld.apiSecret
      );
      const form = new FormData();
      const ext =
        magicMime === 'image/png' ? 'png' : magicMime === 'image/webp' ? 'webp' : 'jpg';
      form.append('file', new Blob([buffer], { type: magicMime }), `imported.${ext}`);
      form.append('api_key', cld.apiKey);
      form.append('timestamp', String(timestamp));
      form.append('folder', folder);
      form.append('type', 'upload');
      form.append('signature', signature);

      const cldResp = await fetch(
        `https://api.cloudinary.com/v1_1/${cld.cloudName}/image/upload`,
        {
          method: 'POST',
          body: form,
          signal: controller.signal,
        }
      );
      const cldJson = (await cldResp.json()) as {
        secure_url?: string;
        public_id?: string;
        error?: { message?: string };
      };
      if (!cldResp.ok || !cldJson.secure_url) {
        return apiError(
          cldJson.error?.message || 'Cloudinary upload failed for imported image.',
          502
        );
      }

      const db = await requireDb();
      await pushAdminAudit(
        db,
        auth.user.name,
        'IMPORT_PRODUCT_IMAGE',
        'ProductImage',
        cldJson.public_id || 'imported',
        `Imported remote product image (${magicMime}, ${Math.round(buffer.length / 1024)} KB).`
      );

      return apiOk({
        url: cldJson.secure_url,
        publicId: cldJson.public_id,
        mimeType: magicMime,
        bytes: buffer.length,
        cloudinaryHosted: true,
      });
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') {
        return apiError('Image download timed out after 10 seconds.', 408);
      }
      throw err;
    } finally {
      clearTimeout(timer);
    }
  } catch (err) {
    return handleRouteError(err);
  }
}
