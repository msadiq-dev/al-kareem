import { z } from 'zod';
import { apiError, apiOk, handleRouteError } from '../../../../../lib/apiResponse';
import {
  snapshotPlanHistory,
  validateAndNormalizeProductPlans,
} from '../../../../../lib/adminLogic';
import { productPlanSchema } from '../../../../../lib/adminSchemas';
import { pushAdminAudit } from '../../../../../lib/adminStore';
import { requireAdmin } from '../../../../../lib/auth';
import { getShopSettingsForServer } from '../../../../../lib/customerStore';
import { collections, requireDb, stripMongoId, stripMongoIds } from '../../../../../lib/db';
import { formatRs } from '../../../../../lib/installment';
import { invalidatePublicStoreCache } from '../../../../../lib/publicStore';
import type { Category, InstallmentPlanOption, Product } from '../../../../../types/store';

const applyCategorySchema = z
  .object({
    categorySlug: z.string().trim().min(1),
    customPlans: z.array(productPlanSchema).min(1).max(24).nullable(),
    installmentAvailable: z.boolean().optional(),
    preview: z.boolean().optional(),
  })
  .strict();

export async function POST(req: Request) {
  try {
    const auth = await requireAdmin(req);
    if (!auth.ok) return auth.response;

    const rawBody = await req.json();
    const parsed = applyCategorySchema.safeParse(rawBody);
    if (!parsed.success) {
      return apiError(
        parsed.error.issues[0]?.message || 'Invalid category plans payload.',
        400
      );
    }

    const db = await requireDb();
    const cols = collections(db);
    const [catDoc, settings] = await Promise.all([
      cols.categories.findOne({ slug: parsed.data.categorySlug }),
      getShopSettingsForServer(db),
    ]);
    const cat = stripMongoId<Category>(catDoc);
    if (!cat) {
      return apiError('Category not found.', 404);
    }

    const targetDocs = await cols.products.find({ categorySlug: cat.slug }).toArray();
    const targets = stripMongoIds<Product>(targetDocs);
    if (targets.length === 0) {
      return apiError(`No products found in "${cat.name}".`, 400);
    }

    const normalizedByProduct = new Map<string, InstallmentPlanOption[] | undefined>();
    for (const prod of targets) {
      const check = validateAndNormalizeProductPlans(settings, {
        cashPrice: prod.cashPrice,
        minAdvance: prod.minAdvance,
        customPlans: parsed.data.customPlans ?? undefined,
        installmentAvailable: parsed.data.installmentAvailable ?? true,
      });
      if (check.ok === false) {
        return apiError(
          `Cannot apply to "${prod.name}" (${formatRs(prod.cashPrice)}): ${check.error}`,
          400
        );
      }
      normalizedByProduct.set(prod.id, check.normalizedPlans);
    }

    if (parsed.data.preview) {
      return apiOk({
        preview: true,
        categoryName: cat.name,
        categorySlug: cat.slug,
        productCount: targets.length,
        sampleProducts: targets.slice(0, 6).map((p) => p.name),
      });
    }

    const applyingCustom = Boolean(parsed.data.customPlans && parsed.data.customPlans.length > 0);
    for (const prod of targets) {
      snapshotPlanHistory(
        prod,
        prod.customPlans,
        auth.user.name,
        `Before category-wide apply (${cat.name})`
      );
      prod.customPlans = normalizedByProduct.get(prod.id);
      if (typeof parsed.data.installmentAvailable === 'boolean') {
        prod.installmentAvailable = parsed.data.installmentAvailable;
      }
      await cols.products.updateOne(
        { _id: prod.id },
        {
          $set: {
            customPlans: prod.customPlans,
            planHistory: prod.planHistory,
            installmentAvailable: prod.installmentAvailable,
          },
        }
      );
    }

    await pushAdminAudit(
      db,
      auth.user.name,
      'APPLY_CATEGORY_PLANS',
      'Category',
      cat.slug,
      applyingCustom
        ? `Applied ${parsed.data.customPlans!.length} plan(s) to all ${targets.length} products in ${cat.name}.`
        : `Reset all ${targets.length} products in ${cat.name} to Shop Default Plans.`
    );

    invalidatePublicStoreCache();
    return apiOk({ updatedCount: targets.length, categoryName: cat.name });
  } catch (err) {
    return handleRouteError(err);
  }
}
