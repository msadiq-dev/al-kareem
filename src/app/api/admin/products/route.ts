import { z } from 'zod';
import { apiError, apiOk, handleRouteError } from '../../../../lib/apiResponse';
import {
  normalizeSlug,
  validateAndNormalizeProductPlans,
} from '../../../../lib/adminLogic';
import {
  isAllowedProductImageUrl,
  productImageSchema,
  productMinAdvanceSchema,
  productPlanSchema,
} from '../../../../lib/adminSchemas';
import { pushAdminAudit } from '../../../../lib/adminStore';
import { requireAdmin } from '../../../../lib/auth';
import { getShopSettingsForServer } from '../../../../lib/customerStore';
import { collections, requireDb, stripMongoIds } from '../../../../lib/db';
import { getProductsPage } from '../../../../lib/adminCatalogueQueries';
import { parsePaginationParams } from '../../../../lib/adminNav';
import { formatRs } from '../../../../lib/installment';
import { invalidatePublicStoreCache } from '../../../../lib/publicStore';
import type { Category, Product } from '../../../../types/store';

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
    const data = await getProductsPage(
      db,
      {
        category: url.searchParams.get('category'),
        status: url.searchParams.get('status'),
        stock: url.searchParams.get('stock'),
        q: url.searchParams.get('q'),
      },
      pagination
    );

    return apiOk(data);
  } catch (err) {
    return handleRouteError(err);
  }
}

const createProductSchema = z
  .object({
    name: z.string().trim().min(2).max(160),
    slug: z.string().trim().max(180).optional(),
    brand: z.string().trim().min(2).max(80),
    categorySlug: z.string().trim().min(1),
    cashPrice: z.number().int().positive(),
    oldPrice: z.number().int().positive().nullable().optional(),
    minAdvance: productMinAdvanceSchema.nullable().optional(),
    customPlans: z.array(productPlanSchema).max(24).optional(),
    stock: z.number().int().min(0),
    warranty: z.string().trim().min(2).max(140),
    shortDescription: z.string().trim().min(5).max(400),
    description: z.string().trim().min(5).max(4000),
    descriptionUrdu: z.string().max(4000).default(''),
    seoTitle: z.string().max(180).default(''),
    seoDescription: z.string().max(320).default(''),
    imageUrl: z.string().optional(),
    imageAlt: z.string().optional(),
    images: z.array(productImageSchema).max(6).optional(),
    installmentAvailable: z.boolean().default(true),
    isFeatured: z.boolean().default(true),
    isActive: z.boolean().default(true),
    specs: z
      .array(z.object({ key: z.string().trim(), value: z.string().trim() }))
      .default([]),
    tags: z.array(z.string().trim()).default([]),
  })
  .strict();

export async function POST(req: Request) {
  try {
    const auth = await requireAdmin(req);
    if (!auth.ok) return auth.response;

    const rawBody = await req.json();
    const parsed = createProductSchema.safeParse(rawBody);
    if (!parsed.success) {
      return apiError(
        parsed.error.issues[0]?.message || 'Invalid product fields.',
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
    if (categories.length === 0) {
      return apiError('No product categories found. Create a category first.', 400);
    }

    const planCheck = validateAndNormalizeProductPlans(settings, {
      cashPrice: parsed.data.cashPrice,
      oldPrice: parsed.data.oldPrice,
      minAdvance: parsed.data.minAdvance,
      customPlans: parsed.data.customPlans,
      installmentAvailable: parsed.data.installmentAvailable,
    });
    if (planCheck.ok === false) {
      return apiError(planCheck.error, 400);
    }

    const cat =
      categories.find((c) => c.slug === parsed.data.categorySlug) || categories[0];

    let slug = parsed.data.slug ? normalizeSlug(parsed.data.slug) : '';
    if (slug) {
      if (await cols.products.findOne({ slug })) {
        return apiError(`Slug "${slug}" is already used by another product.`, 409);
      }
    } else {
      const baseSlug = normalizeSlug(parsed.data.name) || `product-${Date.now()}`;
      const clash = await cols.products.findOne({ slug: baseSlug });
      slug = clash ? `${baseSlug}-${Date.now().toString().slice(-4)}` : baseSlug;
    }

    const cleanSpecs = parsed.data.specs.filter((s) => s.key && s.value);
    const validDirectUrl =
      parsed.data.imageUrl && isAllowedProductImageUrl(parsed.data.imageUrl)
        ? parsed.data.imageUrl.trim()
        : undefined;

    const imagesList =
      parsed.data.images && parsed.data.images.length > 0
        ? parsed.data.images.map((img) => ({
            url: img.url,
            ...(img.publicId ? { publicId: img.publicId } : {}),
            alt: img.alt || `${parsed.data.brand} ${parsed.data.name}`,
          }))
        : validDirectUrl
        ? [
            {
              url: validDirectUrl,
              alt: parsed.data.imageAlt || `${parsed.data.brand} ${parsed.data.name}`,
            },
          ]
        : [];

    const minAdvanceVal = parsed.data.minAdvance || undefined;
    const minAdvancePercent =
      minAdvanceVal?.type === 'percent' ? minAdvanceVal.value : undefined;

    const product: Product = {
      id: `prod-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      slug,
      name: parsed.data.name,
      brand: parsed.data.brand,
      categorySlug: cat.slug,
      categoryName: cat.name,
      shortDescription: parsed.data.shortDescription,
      description: parsed.data.description,
      descriptionUrdu: parsed.data.descriptionUrdu,
      specs: cleanSpecs,
      images: imagesList,
      imageUrl: imagesList[0]?.url,
      illustrationKey:
        cat.slug === 'bikes'
          ? 'bike'
          : cat.slug === 'freezers'
          ? 'freezer'
          : cat.slug === 'air-conditioners'
          ? 'ac'
          : cat.slug === 'mobile-phones'
          ? 'phone'
          : cat.slug === 'coolers-fans'
          ? 'cooler'
          : 'washer',
      imageAlt:
        imagesList[0]?.alt ||
        parsed.data.imageAlt ||
        `${parsed.data.brand} ${parsed.data.name}`,
      cashPrice: parsed.data.cashPrice,
      oldPrice: parsed.data.oldPrice ?? undefined,
      stock: parsed.data.stock,
      warranty: parsed.data.warranty,
      installmentAvailable: parsed.data.installmentAvailable,
      minAdvancePercent,
      minAdvance: minAdvanceVal,
      customPlans: planCheck.normalizedPlans,
      planHistory: planCheck.normalizedPlans
        ? [
            {
              id: `ph-${Date.now()}`,
              updatedAt: new Date().toISOString(),
              updatedBy: auth.user.name,
              summary: `Initial ${planCheck.normalizedPlans.length} plan(s)`,
              plans: structuredClone(planCheck.normalizedPlans),
            },
          ]
        : [],
      isFeatured: parsed.data.isFeatured,
      isActive: parsed.data.isActive,
      seoTitle: parsed.data.seoTitle || `${parsed.data.name} — Al-Sadie`,
      seoDescription: parsed.data.seoDescription || parsed.data.shortDescription,
      tags: parsed.data.tags.filter(Boolean),
    };

    await Promise.all([
      cols.products.insertOne({ _id: product.id, ...product }),
      pushAdminAudit(
        db,
        auth.user.name,
        'CREATE_PRODUCT',
        'Product',
        product.id,
        `Created ${product.name} (${formatRs(product.cashPrice)}).`
      ),
    ]);

    invalidatePublicStoreCache();
    return apiOk(product, 'Product created.', 201);
  } catch (err) {
    return handleRouteError(err);
  }
}
