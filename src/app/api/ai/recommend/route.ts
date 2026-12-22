import { Type } from '@google/genai';
import { z } from 'zod';
import { generateJSON, getAiConfig } from '../../../../lib/ai/ai';
import { checkPublicAiGate, recordAiUsage, sanitizeAiErrorMessage } from '../../../../lib/ai/aiStore';
import { apiError, apiOk, handleRouteError } from '../../../../lib/apiResponse';
import { getSessionUser } from '../../../../lib/auth';
import { getShopSettingsForServer } from '../../../../lib/customerStore';
import { collections, requireDb, stripMongoIds } from '../../../../lib/db';
import { formatRs, getLowestMonthlyPlan } from '../../../../lib/installment';
import { toPublicProduct } from '../../../../lib/publicStore';
import { getClientIp } from '../../../../lib/rateLimit';
import type { Category, Product } from '../../../../types/store';

export const dynamic = 'force-dynamic';
export const maxDuration = 30;

const recommendSchema = z
  .object({
    categorySlug: z.string().optional(),
    monthlyBudget: z.number().int().min(1000).max(100_000),
    priority: z.enum(['lowest_kist', 'best_warranty', 'energy_saving']),
  })
  .strict();

const reasonsSchema = z.array(
  z.object({
    productId: z.string(),
    reason: z.string(),
  })
);

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const parsed = recommendSchema.safeParse(body);
    if (!parsed.success) {
      return apiError('Invalid advisor criteria.', 400);
    }

    const db = await requireDb();
    const cols = collections(db);
    const [settings, prodDocs, catDocs, sessionUser] = await Promise.all([
      getShopSettingsForServer(db),
      cols.products.find({ isActive: true, installmentAvailable: true }).toArray(),
      cols.categories.find({}).toArray(),
      getSessionUser(req),
    ]);

    const activeProducts = stripMongoIds<Product>(prodDocs).map(toPublicProduct);
    const categories = stripMongoIds<Category>(catDocs);

    const candidates = activeProducts
      .filter((p) =>
        !parsed.data.categorySlug || parsed.data.categorySlug === 'all'
          ? true
          : p.categorySlug === parsed.data.categorySlug
      )
      .map((p) => {
        const cat = categories.find((c) => c.slug === p.categorySlug);
        const low = getLowestMonthlyPlan(p, settings, cat?.maxInstallmentMonths);
        return { product: p, lowestPlan: low };
      })
      .filter((item) => item.lowestPlan && item.lowestPlan.kist <= parsed.data.monthlyBudget);

    const pool =
      candidates.length > 0
        ? candidates
        : activeProducts
            .map((p) => {
              const cat = categories.find((c) => c.slug === p.categorySlug);
              return {
                product: p,
                lowestPlan: getLowestMonthlyPlan(p, settings, cat?.maxInstallmentMonths),
              };
            })
            .filter((item) => item.lowestPlan)
            .slice(0, 4);

    const top3 = [...pool]
      .sort((a, b) => (a.lowestPlan?.kist || 0) - (b.lowestPlan?.kist || 0))
      .slice(0, 3);

    const ip = getClientIp(req);
    const sessionKey = sessionUser?.id || `advisor:${ip}`;
    const gate = await checkPublicAiGate({
      db,
      settings,
      feature: 'advisor',
      ip,
      sessionKey,
    });

    const reasonsById: Record<string, string> = {};
    if (gate.ok && top3.length > 0) {
      const start = Date.now();
      const modelFast = getAiConfig().modelFast;
      try {
        const result = await generateJSON({
          thinkingLevel: 'LOW',
          maxOutputTokens: 300,
          systemInstruction:
            'Write a 1-sentence reason for each product ID explaining why it fits the customer priority. Do not change any numbers.',
          prompt: `Customer monthly budget: Rs. ${parsed.data.monthlyBudget}/mo. Priority: ${parsed.data.priority}.
Products (already verified from database):
${top3
  .map(
    (t) =>
      `ID: ${t.product.id} | ${t.product.name} | Cash: ${formatRs(t.product.cashPrice)} | Lowest Kist: ${formatRs(
        t.lowestPlan!.kist
      )}/mo for ${t.lowestPlan!.months}m | Warranty: ${t.product.warranty}`
  )
  .join('\n')}`,
          schema: reasonsSchema,
          responseSchema: {
            type: Type.ARRAY,
            items: {
              type: Type.OBJECT,
              properties: {
                productId: { type: Type.STRING },
                reason: { type: Type.STRING },
              },
              required: ['productId', 'reason'],
            },
          },
          timeoutMs: 12_000,
        });
        for (const item of result.data) {
          if (item.productId && item.reason) reasonsById[item.productId] = item.reason;
        }
        await recordAiUsage(
          db,
          'advisor',
          sessionKey,
          result.model,
          result.durationMs,
          'ok',
          result.inputTokens,
          result.outputTokens
        );
      } catch (err) {
        await recordAiUsage(
          db,
          'advisor',
          sessionKey,
          modelFast,
          Date.now() - start,
          'error',
          0,
          0,
          sanitizeAiErrorMessage(err)
        ).catch(() => {});
      }
    }

    const recommendations = top3.map((item) => ({
      product: item.product,
      lowestPlan: item.lowestPlan,
      reason:
        reasonsById[item.product.id] ||
        `Fits your monthly plan at ${formatRs(item.lowestPlan!.kist)}/month with ${item.product.warranty}.`,
    }));

    return apiOk({
      recommendations,
      exactBudgetMatch: candidates.length > 0,
    });
  } catch (err) {
    return handleRouteError(err);
  }
}
