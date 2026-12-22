import { apiOk, handleRouteError } from '../../../lib/apiResponse';
import { getSessionUser } from '../../../lib/auth';
import { collections, requireDb, stripMongoIds } from '../../../lib/db';
import { toPublicProduct } from '../../../lib/publicStore';
import type { Product } from '../../../types/store';

export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  try {
    const db = await requireDb();
    const user = await getSessionUser(req);
    const isAdmin = user?.role === 'admin';

    const { searchParams } = new URL(req.url);
    const category = (searchParams.get('category') || '').trim();
    const featured = searchParams.get('featured') === 'true';

    const filter: Record<string, unknown> = isAdmin ? {} : { isActive: true };
    if (category && category !== 'all') filter.categorySlug = category;
    if (featured) filter.isFeatured = true;

    const docs = await collections(db).products.find(filter).toArray();
    const list = stripMongoIds<Product>(docs).map((p) =>
      isAdmin ? p : toPublicProduct(p)
    );

    return apiOk(list);
  } catch (err) {
    return handleRouteError(err);
  }
}
