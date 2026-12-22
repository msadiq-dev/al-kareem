import { z } from 'zod';
import { apiError, apiOk, handleRouteError } from '../../../../../lib/apiResponse';
import { pushAdminAudit } from '../../../../../lib/adminStore';
import { requireAdmin } from '../../../../../lib/auth';
import { collections, requireDb, stripMongoId } from '../../../../../lib/db';
import { invalidatePublicStoreCache } from '../../../../../lib/publicStore';
import type { Category } from '../../../../../types/store';

const updateCatSchema = z
  .object({
    name: z.string().trim().min(2).max(50).optional(),
    nameUrdu: z.string().trim().max(60).optional(),
    maxInstallmentMonths: z.number().int().min(3).max(36).nullable().optional(),
    isActive: z.boolean().optional(),
  })
  .strict();

export async function PATCH(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const auth = await requireAdmin(req);
    if (!auth.ok) return auth.response;

    const { id } = await context.params;
    if (!id) return apiError('Category ID is required.', 400);

    const rawBody = await req.json();
    const parsed = updateCatSchema.safeParse(rawBody);
    if (!parsed.success) {
      return apiError(
        parsed.error.issues[0]?.message || 'Invalid category update.',
        400
      );
    }

    const db = await requireDb();
    const cols = collections(db);
    const existing = await cols.categories.findOne({ _id: id });
    const cat = stripMongoId<Category>(existing);
    if (!cat) {
      return apiError('Category not found.', 404);
    }

    if (parsed.data.name !== undefined) cat.name = parsed.data.name;
    if (parsed.data.nameUrdu !== undefined) cat.nameUrdu = parsed.data.nameUrdu;
    if (parsed.data.maxInstallmentMonths !== undefined) {
      cat.maxInstallmentMonths = parsed.data.maxInstallmentMonths ?? undefined;
    }
    if (typeof parsed.data.isActive === 'boolean') {
      cat.isActive = parsed.data.isActive;
    }

    await Promise.all([
      cols.categories.updateOne({ _id: cat.id }, { $set: cat }),
      pushAdminAudit(
        db,
        auth.user.name,
        'UPDATE_CATEGORY',
        'Category',
        cat.slug,
        `Updated category ${cat.name} (active: ${cat.isActive}).`
      ),
    ]);

    invalidatePublicStoreCache();
    return apiOk(cat);
  } catch (err) {
    return handleRouteError(err);
  }
}
