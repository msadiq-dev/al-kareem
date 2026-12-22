import { apiError, apiOk, handleRouteError } from '../../../../lib/apiResponse';
import { getSessionUser } from '../../../../lib/auth';
import { collections, requireDb, stripMongoId } from '../../../../lib/db';
import { toPublicProduct } from '../../../../lib/publicStore';
import type { Product } from '../../../../types/store';

export const dynamic = 'force-dynamic';

export async function GET(
  req: Request,
  context: { params: Promise<{ slug: string }> }
) {
  try {
    const { slug } = await context.params;
    const key = decodeURIComponent(slug).trim();
    if (!key) {
      return apiError('Product not found.', 404);
    }

    const db = await requireDb();
    const user = await getSessionUser(req);
    const isAdmin = user?.role === 'admin';

    const doc = await collections(db).products.findOne({
      $or: [{ slug: key }, { _id: key }],
    });
    const found = stripMongoId<Product>(doc);
    if (!found || (!found.isActive && !isAdmin)) {
      return apiError('Product not found.', 404);
    }

    return apiOk(isAdmin ? found : toPublicProduct(found));
  } catch (err) {
    return handleRouteError(err);
  }
}
