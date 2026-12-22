import { z } from 'zod';
import { apiError, apiOk, handleRouteError } from '../../../../../lib/apiResponse';
import {
  normalizeSlug,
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
import type { Category, Product } from '../../../../../types/store';

const bulkImportSchema = z
  .object({
    mode: z.enum(['create_drafts', 'update_prices']),
    rows: z
      .array(
        z.object({
          name: z.string().trim().min(1),
          brand: z.string().trim().default('Generic'),
          cashPrice: z.number().int().positive(),
          categorySlug: z.string().trim().default('home-appliances'),
          notes: z.string().optional(),
          matchedProductId: z.string().optional(),
          action: z.enum(['create_draft', 'update_existing']).optional(),
          customPlans: z.array(productPlanSchema).max(24).optional(),
        })
      )
      .min(1)
      .max(250),
  })
  .strict();

export async function POST(req: Request) {
  try {
    const auth = await requireAdmin(req);
    if (!auth.ok) return auth.response;

    const rawBody = await req.json();
    const parsed = bulkImportSchema.safeParse(rawBody);
    if (!parsed.success) {
      return apiError(
        parsed.error.issues[0]?.message || 'Invalid import rows.',
        400
      );
    }

    const db = await requireDb();
    const cols = collections(db);
    const [settings, catDocs] = await Promise.all([
      getShopSettingsForServer(db),
      cols.categories.find({}).sort({ order: 1 }).toArray(),
    ]);
    const categories = stripMongoIds<Category>(catDocs);

    let affected = 0;
    for (const row of parsed.data.rows) {
      const rowAction =
        row.action ||
        (parsed.data.mode === 'update_prices' && row.matchedProductId
          ? 'update_existing'
          : 'create_draft');

      const planCheck = validateAndNormalizeProductPlans(settings, {
        cashPrice: row.cashPrice,
        customPlans: row.customPlans,
        installmentAvailable: true,
      });
      if (planCheck.ok === false) {
        return apiError(`${row.name}: ${planCheck.error}`, 400);
      }

      if (rowAction === 'update_existing' && row.matchedProductId) {
        const prodDoc = await cols.products.findOne({ _id: row.matchedProductId });
        const prod = stripMongoId<Product>(prodDoc);
        if (prod) {
          const prevPrice = prod.cashPrice;
          prod.cashPrice = row.cashPrice;
          if (planCheck.normalizedPlans) {
            snapshotPlanHistory(
              prod,
              prod.customPlans,
              auth.user.name,
              `Before bulk price-list update (${formatRs(prevPrice)} -> ${formatRs(row.cashPrice)})`
            );
            prod.customPlans = planCheck.normalizedPlans;
            prod.installmentAvailable = true;
          }
          await Promise.all([
            cols.products.replaceOne({ _id: prod.id }, prod),
            pushAdminAudit(
              db,
              auth.user.name,
              'BULK_UPDATE_PRODUCT',
              'Product',
              prod.id,
              `Updated ${prod.name}: cash ${formatRs(prevPrice)} -> ${formatRs(row.cashPrice)}${
                planCheck.normalizedPlans ? `, ${planCheck.normalizedPlans.length} plans` : ''
              }.`
            ),
          ]);
          affected++;
        }
      } else {
        const cat =
          categories.find((c) => c.slug === row.categorySlug) ||
          categories[5] ||
          categories[0];
        const baseSlug = normalizeSlug(row.name) || `draft-${Date.now()}`;
        const created: Product = {
          id: `prod-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
          name: row.name,
          slug: `${baseSlug}-${Math.random().toString(36).slice(2, 5)}`,
          brand: row.brand || 'Generic',
          categorySlug: cat.slug,
          categoryName: cat.name,
          shortDescription:
            row.notes || `${row.brand || 'Al-Sadie'} ${row.name} draft imported from price list.`,
          description:
            row.notes || `${row.brand || 'Al-Sadie'} ${row.name} draft product awaiting admin review.`,
          descriptionUrdu: '',
          specs: [],
          illustrationKey: 'washer',
          imageAlt: row.name,
          cashPrice: row.cashPrice,
          stock: 0,
          warranty: 'Official Brand Warranty',
          installmentAvailable: true,
          customPlans: planCheck.normalizedPlans,
          planHistory: planCheck.normalizedPlans
            ? [
                {
                  id: `ph-${Date.now()}`,
                  updatedAt: new Date().toISOString(),
                  updatedBy: auth.user.name,
                  summary: 'Imported draft plans',
                  plans: structuredClone(planCheck.normalizedPlans),
                },
              ]
            : [],
          isFeatured: false,
          isActive: false,
          seoTitle: `${row.name} — Al-Sadie`,
          seoDescription: row.notes || row.name,
          tags: [row.brand.toLowerCase()].filter(Boolean),
        };
        await Promise.all([
          cols.products.insertOne({ _id: created.id, ...created }),
          pushAdminAudit(
            db,
            auth.user.name,
            'BULK_CREATE_DRAFT',
            'Product',
            created.id,
            `Created inactive draft ${created.name} (${formatRs(created.cashPrice)}).`
          ),
        ]);
        affected++;
      }
    }

    invalidatePublicStoreCache();
    return apiOk({ affected, mode: parsed.data.mode });
  } catch (err) {
    return handleRouteError(err);
  }
}
