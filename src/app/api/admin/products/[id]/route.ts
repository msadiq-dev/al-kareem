import { z } from 'zod';
import { apiError, apiOk, handleRouteError } from '../../../../../lib/apiResponse';
import {
  normalizeSlug,
  snapshotPlanHistory,
  validateAndNormalizeProductPlans,
} from '../../../../../lib/adminLogic';
import {
  isAllowedProductImageUrl,
  productImageSchema,
  productMinAdvanceSchema,
  productPlanSchema,
} from '../../../../../lib/adminSchemas';
import { pushAdminAudit } from '../../../../../lib/adminStore';
import { requireAdmin } from '../../../../../lib/auth';
import { getShopSettingsForServer } from '../../../../../lib/customerStore';
import { collections, requireDb, stripMongoId } from '../../../../../lib/db';
import { getProductDetailForOwner } from '../../../../../lib/adminCatalogueQueries';
import { formatRs } from '../../../../../lib/installment';
import { invalidatePublicStoreCache } from '../../../../../lib/publicStore';
import type { Product } from '../../../../../types/store';

export async function GET(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const auth = await requireAdmin(req);
    if (!auth.ok) return auth.response;

    const { id } = await context.params;
    if (!id) return apiError('Product ID is required.', 400);

    const db = await requireDb();
    const detail = await getProductDetailForOwner(db, id);
    if (!detail) {
      return apiError('Product not found.', 404);
    }

    return apiOk(detail);
  } catch (err) {
    return handleRouteError(err);
  }
}

const updateProductSchema = z
  .object({
    name: z.string().trim().min(2).max(160).optional(),
    slug: z.string().trim().min(2).max(180).optional(),
    brand: z.string().trim().min(1).max(80).optional(),
    categorySlug: z.string().trim().optional(),
    cashPrice: z.number().int().positive().optional(),
    oldPrice: z.number().int().positive().nullable().optional(),
    minAdvance: productMinAdvanceSchema.nullable().optional(),
    customPlans: z.array(productPlanSchema).max(24).nullable().optional(),
    stock: z.number().int().min(0).optional(),
    warranty: z.string().trim().max(140).optional(),
    shortDescription: z.string().trim().max(400).optional(),
    description: z.string().trim().max(4000).optional(),
    descriptionUrdu: z.string().max(4000).optional(),
    seoTitle: z.string().max(180).optional(),
    seoDescription: z.string().max(320).optional(),
    imageUrl: z.string().optional(),
    imageAlt: z.string().optional(),
    images: z.array(productImageSchema).max(6).optional(),
    installmentAvailable: z.boolean().optional(),
    isFeatured: z.boolean().optional(),
    isActive: z.boolean().optional(),
    specs: z
      .array(z.object({ key: z.string().trim(), value: z.string().trim() }))
      .optional(),
    tags: z.array(z.string().trim()).optional(),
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
    if (!id) return apiError('Product ID is required.', 400);

    const rawBody = await req.json();
    const parsed = updateProductSchema.safeParse(rawBody);
    if (!parsed.success) {
      return apiError(
        parsed.error.issues[0]?.message || 'Invalid product update fields.',
        400
      );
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

    const nextCashPrice = parsed.data.cashPrice ?? prod.cashPrice;
    const nextInstallmentAvailable =
      typeof parsed.data.installmentAvailable === 'boolean'
        ? parsed.data.installmentAvailable
        : prod.installmentAvailable;
    const nextMinAdvance =
      parsed.data.minAdvance === undefined
        ? prod.minAdvance
        : parsed.data.minAdvance || undefined;
    const nextCustomPlans =
      parsed.data.customPlans === undefined
        ? prod.customPlans
        : parsed.data.customPlans || undefined;

    const planCheck = validateAndNormalizeProductPlans(settings, {
      cashPrice: nextCashPrice,
      oldPrice: parsed.data.oldPrice === undefined ? prod.oldPrice : parsed.data.oldPrice,
      minAdvance: nextMinAdvance,
      customPlans: nextCustomPlans,
      installmentAvailable: nextInstallmentAvailable,
    });
    if (planCheck.ok === false) {
      return apiError(planCheck.error, 400);
    }

    if (parsed.data.slug !== undefined) {
      const nextSlug = normalizeSlug(parsed.data.slug);
      if (!nextSlug) {
        return apiError('Product slug cannot be empty.', 400);
      }
      const clash = await cols.products.findOne({ _id: { $ne: prod.id }, slug: nextSlug });
      if (clash) {
        return apiError(`Slug "${nextSlug}" is already used by another product.`, 409);
      }
      prod.slug = nextSlug;
    }

    if (parsed.data.name !== undefined) prod.name = parsed.data.name;
    if (parsed.data.brand !== undefined) prod.brand = parsed.data.brand;
    if (parsed.data.categorySlug !== undefined) {
      const cat = await cols.categories.findOne({ slug: parsed.data.categorySlug });
      if (cat) {
        prod.categorySlug = cat.slug;
        prod.categoryName = cat.name;
      }
    }
    if (parsed.data.cashPrice !== undefined) prod.cashPrice = parsed.data.cashPrice;
    if (parsed.data.oldPrice !== undefined) {
      prod.oldPrice = parsed.data.oldPrice ?? undefined;
    }
    if (parsed.data.minAdvance !== undefined) {
      prod.minAdvance = parsed.data.minAdvance || undefined;
      prod.minAdvancePercent =
        parsed.data.minAdvance?.type === 'percent'
          ? parsed.data.minAdvance.value
          : undefined;
    }
    if (parsed.data.customPlans !== undefined || parsed.data.cashPrice !== undefined) {
      const prevPlansJson = JSON.stringify(prod.customPlans || []);
      const nextPlansJson = JSON.stringify(planCheck.normalizedPlans || []);
      if (prevPlansJson !== nextPlansJson && parsed.data.customPlans !== undefined) {
        snapshotPlanHistory(
          prod,
          prod.customPlans,
          auth.user.name,
          prod.customPlans?.length
            ? `Previous ${prod.customPlans.length} plan(s) before edit`
            : 'Shop Default Plans'
        );
      }
      prod.customPlans = planCheck.normalizedPlans;
    }

    if (parsed.data.stock !== undefined) prod.stock = parsed.data.stock;
    if (parsed.data.warranty !== undefined) prod.warranty = parsed.data.warranty;
    if (parsed.data.shortDescription !== undefined)
      prod.shortDescription = parsed.data.shortDescription;
    if (parsed.data.description !== undefined) prod.description = parsed.data.description;
    if (parsed.data.descriptionUrdu !== undefined)
      prod.descriptionUrdu = parsed.data.descriptionUrdu;
    if (parsed.data.seoTitle !== undefined) prod.seoTitle = parsed.data.seoTitle;
    if (parsed.data.seoDescription !== undefined)
      prod.seoDescription = parsed.data.seoDescription;

    if (parsed.data.images !== undefined) {
      prod.images = parsed.data.images.map((img) => ({
        url: img.url,
        ...(img.publicId ? { publicId: img.publicId } : {}),
        alt: img.alt || prod.imageAlt || prod.name,
      }));
      prod.imageUrl = prod.images[0]?.url;
      if (prod.images[0]?.alt) prod.imageAlt = prod.images[0].alt;
    } else if (parsed.data.imageUrl !== undefined) {
      const img = parsed.data.imageUrl.trim();
      if (!img || isAllowedProductImageUrl(img)) {
        prod.imageUrl = img || undefined;
      }
    }
    if (parsed.data.imageAlt !== undefined) prod.imageAlt = parsed.data.imageAlt;
    if (typeof parsed.data.installmentAvailable === 'boolean') {
      prod.installmentAvailable = parsed.data.installmentAvailable;
    }
    if (typeof parsed.data.isFeatured === 'boolean')
      prod.isFeatured = parsed.data.isFeatured;
    if (typeof parsed.data.isActive === 'boolean') prod.isActive = parsed.data.isActive;
    if (parsed.data.specs !== undefined) {
      prod.specs = parsed.data.specs.filter((s) => s.key && s.value);
    }
    if (parsed.data.tags !== undefined) {
      prod.tags = parsed.data.tags.filter(Boolean);
    }

    await Promise.all([
      cols.products.replaceOne({ _id: prod.id }, prod),
      pushAdminAudit(
        db,
        auth.user.name,
        'UPDATE_PRODUCT',
        'Product',
        prod.id,
        `Updated ${prod.name} (active: ${prod.isActive}, price: ${formatRs(prod.cashPrice)}).`
      ),
    ]);

    invalidatePublicStoreCache();
    return apiOk(prod);
  } catch (err) {
    return handleRouteError(err);
  }
}
