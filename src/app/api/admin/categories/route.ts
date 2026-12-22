import { z } from 'zod';
import { apiError, apiOk, handleRouteError } from '../../../../lib/apiResponse';
import { normalizeSlug } from '../../../../lib/adminLogic';
import { pushAdminAudit } from '../../../../lib/adminStore';
import { requireAdmin } from '../../../../lib/auth';
import { collections, requireDb } from '../../../../lib/db';
import { getCategoriesPage } from '../../../../lib/adminCatalogueQueries';
import { parsePaginationParams } from '../../../../lib/adminNav';
import { invalidatePublicStoreCache } from '../../../../lib/publicStore';
import type { Category } from '../../../../types/store';

export async function GET(req: Request) {
  try {
    const auth = await requireAdmin(req);
    if (!auth.ok) return auth.response;

    const url = new URL(req.url);
    const pagination = parsePaginationParams(
      url.searchParams.get('limit'),
      url.searchParams.get('page')
    );

    const db = await requireDb();
    const data = await getCategoriesPage(
      db,
      {
        q: url.searchParams.get('q'),
        active: url.searchParams.get('active'),
      },
      pagination
    );

    return apiOk(data);
  } catch (err) {
    return handleRouteError(err);
  }
}

const createCategorySchema = z
  .object({
    name: z.string().trim().min(2).max(50),
    nameUrdu: z.string().trim().max(60).optional(),
    maxInstallmentMonths: z.number().int().min(3).max(36).optional(),
  })
  .strict();

export async function POST(req: Request) {
  try {
    const auth = await requireAdmin(req);
    if (!auth.ok) return auth.response;

    const rawBody = await req.json();
    const parsed = createCategorySchema.safeParse(rawBody);
    if (!parsed.success) {
      return apiError(
        parsed.error.issues[0]?.message || 'Category name is required.',
        400
      );
    }

    const db = await requireDb();
    const cols = collections(db);
    const slug = normalizeSlug(parsed.data.name);
    if (!slug) {
      return apiError('Category slug cannot be empty.', 400);
    }

    if (await cols.categories.findOne({ slug })) {
      return apiError('Category already exists.', 409);
    }

    const totalCats = await cols.categories.countDocuments({});
    const category: Category = {
      id: `cat-${Date.now()}`,
      name: parsed.data.name,
      nameUrdu: parsed.data.nameUrdu || parsed.data.name,
      slug,
      order: totalCats + 1,
      ...(parsed.data.maxInstallmentMonths
        ? { maxInstallmentMonths: parsed.data.maxInstallmentMonths }
        : {}),
      isActive: true,
    };

    await Promise.all([
      cols.categories.insertOne({ _id: category.id, ...category }),
      pushAdminAudit(
        db,
        auth.user.name,
        'CREATE_CATEGORY',
        'Category',
        category.slug,
        `Added category ${category.name}.`
      ),
    ]);

    invalidatePublicStoreCache();
    return apiOk(category, 'Category created.', 201);
  } catch (err) {
    return handleRouteError(err);
  }
}
