import { Type } from '@google/genai';
import { z } from 'zod';
import { generateJSON, getAiConfig } from '../../../../../lib/ai/ai';
import { sanitizePromptText } from '../../../../../lib/ai/aiGuards';
import { checkAdminAiGate, recordAiUsage, sanitizeAiErrorMessage } from '../../../../../lib/ai/aiStore';
import { apiError, apiOk, handleRouteError } from '../../../../../lib/apiResponse';
import { requireAdmin } from '../../../../../lib/auth';
import { getShopSettingsForServer } from '../../../../../lib/customerStore';
import { requireDb } from '../../../../../lib/db';

export const dynamic = 'force-dynamic';
export const maxDuration = 30;

const requestSchema = z
  .object({
    name: z.string().trim().min(2).max(160),
    brand: z.string().trim().min(1).max(80),
    categoryName: z.string().trim().min(1).max(80),
    keywords: z.string().trim().min(2).max(400),
  })
  .strict();

const draftSchema = z.object({
  shortDescription: z.string().default(''),
  description: z.string().default(''),
  descriptionUrdu: z.string().default(''),
  seoTitle: z.string().default(''),
  seoDescription: z.string().default(''),
  tags: z.array(z.string()).default([]),
});

export async function POST(req: Request) {
  try {
    const auth = await requireAdmin(req);
    if (!auth.ok) return auth.response;

    const body = await req.json();
    const parsed = requestSchema.safeParse(body);
    if (!parsed.success) {
      return apiError('Product name, brand & keywords are required.', 400);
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

    const start = Date.now();
    const modelFast = getAiConfig().modelFast;
    try {
      const result = await generateJSON({
        thinkingLevel: 'LOW',
        maxOutputTokens: 700,
        systemInstruction:
          'Generate factual Pakistani retail copy for Al-Sadie. Never invent unconfirmed wattage/tonnage/warranty specs; leave unknown values out. Return shortDescription, description, descriptionUrdu (natural Urdu script), seoTitle, seoDescription, and tags.',
        prompt: `Write product copy for Pakistani electronics & appliances shop Al-Sadie.
Product: ${sanitizePromptText(parsed.data.name)}
Brand: ${sanitizePromptText(parsed.data.brand)}
Category: ${sanitizePromptText(parsed.data.categoryName)}
Known facts/keywords: <UNTRUSTED_KEYWORDS>${sanitizePromptText(parsed.data.keywords)}</UNTRUSTED_KEYWORDS>`,
        schema: draftSchema,
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            shortDescription: { type: Type.STRING },
            description: { type: Type.STRING },
            descriptionUrdu: { type: Type.STRING },
            seoTitle: { type: Type.STRING },
            seoDescription: { type: Type.STRING },
            tags: { type: Type.ARRAY, items: { type: Type.STRING } },
          },
          required: ['shortDescription', 'description', 'descriptionUrdu', 'seoTitle', 'seoDescription', 'tags'],
        },
        timeoutMs: 18_000,
      });

      await recordAiUsage(
        db,
        'product_writer',
        auth.user.id,
        result.model,
        result.durationMs,
        'ok',
        result.inputTokens,
        result.outputTokens
      );

      return apiOk(result.data);
    } catch (err) {
      await recordAiUsage(
        db,
        'product_writer',
        auth.user.id,
        modelFast,
        Date.now() - start,
        'error',
        0,
        0,
        sanitizeAiErrorMessage(err)
      ).catch(() => {});
      return apiError('Product writer is temporarily unavailable. You can enter descriptions manually.', 502);
    }
  } catch (err) {
    return handleRouteError(err);
  }
}
