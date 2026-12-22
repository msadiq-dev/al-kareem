import { z } from 'zod';
import { apiError, apiOk, handleRouteError } from '../../../../../../lib/apiResponse';
import {
  snapshotPlanHistory,
  validateAndNormalizeProductPlans,
} from '../../../../../../lib/adminLogic';
import { pushAdminAudit } from '../../../../../../lib/adminStore';
import { requireAdmin } from '../../../../../../lib/auth';
import { getShopSettingsForServer } from '../../../../../../lib/customerStore';
import { collections, requireDb, stripMongoId } from '../../../../../../lib/db';
import { invalidatePublicStoreCache } from '../../../../../../lib/publicStore';
import type { Product } from '../../../../../../types/store';

const restoreSchema = z
  .object({
    historyId: z.string().trim().min(1).optional(),
    versionId: z.string().trim().min(1).optional(),
  })
  .strict();

export async function POST(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const auth = await requireAdmin(req);
    if (!auth.ok) return auth.response;

    const { id } = await context.params;
    if (!id) return apiError('Product ID is required.', 400);

    const rawBody = await req.json();
    const parsed = restoreSchema.safeParse(rawBody);
    const targetVersionId = parsed.success
      ? parsed.data.historyId || parsed.data.versionId
      : '';
    if (!parsed.success || !targetVersionId) {
      return apiError('historyId is required to restore plans.', 400);
    }

    const db = await requireDb();
    const cols = collections(db);
    const [prodDoc, settings] = await Promise.all([
      cols.products.findOne({ _id: id }),
      getShopSettingsForServer(db),
    ]);
    const prod = stripMongoId<Product>(prodDoc);
    if (!prod) {
      return apiError('Product not found.', 404);
    }

    const entry = (prod.planHistory || []).find((h) => h.id === targetVersionId);
    if (!entry) {
      return apiError('Plan history version not found.', 404);
    }

    const check = validateAndNormalizeProductPlans(settings, {
      cashPrice: prod.cashPrice,
      oldPrice: prod.oldPrice,
      minAdvance: prod.minAdvance,
      customPlans: entry.plans,
      installmentAvailable: prod.installmentAvailable,
    });
    if (check.ok === false) {
      return apiError(`Cannot restore version: ${check.error}`, 400);
    }

    snapshotPlanHistory(
      prod,
      prod.customPlans,
      auth.user.name,
      `Before restoring version (${entry.summary})`
    );
    prod.customPlans = check.normalizedPlans;

    await Promise.all([
      cols.products.updateOne(
        { _id: prod.id },
        { $set: { customPlans: prod.customPlans, planHistory: prod.planHistory } }
      ),
      pushAdminAudit(
        db,
        auth.user.name,
        'RESTORE_PLANS',
        'Product',
        prod.id,
        `Restored plan version "${entry.summary}" on ${prod.name}.`
      ),
    ]);

    invalidatePublicStoreCache();
    return apiOk(prod);
  } catch (err) {
    return handleRouteError(err);
  }
}
