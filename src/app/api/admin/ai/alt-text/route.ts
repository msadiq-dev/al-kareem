import { z } from 'zod';
import { generateText, getAiConfig } from '../../../../../lib/ai/ai';
import { sanitizePromptText } from '../../../../../lib/ai/aiGuards';
import { checkAdminAiGate, recordAiUsage, sanitizeAiErrorMessage } from '../../../../../lib/ai/aiStore';
import { apiError, apiOk, handleRouteError } from '../../../../../lib/apiResponse';
import { requireAdmin } from '../../../../../lib/auth';
import { deleteCloudinaryAsset, fetchCloudinaryAssetBytes } from '../../../../../lib/cloudinary';
import { MAX_PRODUCT_IMAGE_BYTES } from '../../../../../lib/constants';
import { getShopSettingsForServer } from '../../../../../lib/customerStore';
import { requireDb } from '../../../../../lib/db';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

const requestSchema = z
  .object({
    productName: z.string().trim().min(2).max(160),
    brand: z.string().trim().max(80).optional(),
    publicId: z.string().trim().min(3).max(260),
    resourceType: z.enum(['image', 'raw']).default('image'),
    isTemporary: z.boolean().default(false),
  })
  .strict();

function isValidCloudinaryPathSegment(publicId: string, expectedPrefix: string): boolean {
  if (
    !publicId ||
    publicId.includes('..') ||
    publicId.includes('%') ||
    publicId.includes('\\') ||
    publicId.includes('//') ||
    /\s/.test(publicId)
  ) {
    return false;
  }
  if (!publicId.startsWith(expectedPrefix)) return false;
  const tail = publicId.slice(expectedPrefix.length);
  return /^[a-zA-Z0-9][a-zA-Z0-9_.-]*$/.test(tail);
}

export async function POST(req: Request) {
  try {
    const auth = await requireAdmin(req);
    if (!auth.ok) return auth.response;

    const rawBody = (await req.json()) as Record<string, unknown>;
    if (rawBody && typeof rawBody === 'object' && 'imageDataUrl' in rawBody) {
      return apiError(
        'Raw image bytes are not accepted in API requests. Upload to Cloudinary first and send publicId.',
        400
      );
    }

    const parsed = requestSchema.safeParse(rawBody);
    if (!parsed.success) {
      return apiError(parsed.error.issues[0]?.message || 'Product name and publicId required.', 400);
    }

    const { productName, brand, publicId, resourceType, isTemporary } = parsed.data;
    const expectedFolder = isTemporary
      ? `al-sadie/private/ai-temp/${auth.user.id}`
      : 'al-sadie/products';

    if (!isValidCloudinaryPathSegment(publicId, `${expectedFolder}/`)) {
      return apiError('Forbidden: Invalid Cloudinary publicId folder.', 403);
    }

    const db = await requireDb();
    const settings = await getShopSettingsForServer(db);
    const gate = await checkAdminAiGate({
      db,
      settings,
      feature: 'productWriter',
      actorId: auth.user.id,
    });
    if (gate.ok === false) {
      return apiError(gate.error, gate.statusCode);
    }

    const uploadType = isTemporary ? 'authenticated' : 'upload';
    const start = Date.now();
    const modelVision = getAiConfig().modelVision;

    try {
      const fetched = await fetchCloudinaryAssetBytes({
        publicId,
        resourceType,
        expectedFolder,
        uploadType,
        allowedFormats: ['jpg', 'jpeg', 'png', 'webp'],
        maxBytes: MAX_PRODUCT_IMAGE_BYTES,
      });

      const result = await generateText({
        vision: true,
        thinkingLevel: 'MEDIUM',
        maxOutputTokens: 120,
        systemInstruction:
          'Return ONLY plain accessible alt text (under 110 characters) suitable for an HTML img alt attribute, no quotes.',
        prompt: `Write concise accessible alt text (under 110 characters) for an electronics retail product photo of "${
          brand ? `${sanitizePromptText(brand)} ` : ''
        }${sanitizePromptText(productName)}".`,
        inlineParts: [{ mimeType: fetched.mimeType, data: fetched.base64 }],
        timeoutMs: 20_000,
      });

      const altText = result.data.trim().replace(/^["']|["']$/g, '').slice(0, 140);
      await recordAiUsage(
        db,
        'alt_text',
        auth.user.id,
        result.model,
        result.durationMs,
        'ok',
        result.inputTokens,
        result.outputTokens
      );

      return apiOk({ altText });
    } catch (err) {
      await recordAiUsage(
        db,
        'alt_text',
        auth.user.id,
        modelVision,
        Date.now() - start,
        'error',
        0,
        0,
        sanitizeAiErrorMessage(err)
      ).catch(() => {});
      return apiError('Could not generate alt text right now.', 502);
    } finally {
      if (isTemporary) {
        await deleteCloudinaryAsset(publicId, resourceType, 'authenticated').catch(() => {});
      }
    }
  } catch (err) {
    return handleRouteError(err);
  }
}
