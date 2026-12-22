import { apiError, apiOk, handleRouteError } from '../../../../lib/apiResponse';
import { pushAdminAudit } from '../../../../lib/adminStore';
import { requireAdmin } from '../../../../lib/auth';
import {
  BANNER_FOLDER,
  MAX_BANNERS,
  bannersPayloadSchema,
  findDisallowedBannerPayloadReason,
} from '../../../../lib/bannerLogic';
import { cleanupRemovedBannerAssets, resolveAndVerifyBanners } from '../../../../lib/bannerServer';
import { CloudinaryVerificationError, getCloudinaryCredentials } from '../../../../lib/cloudinary';
import { getShopSettingsForServer } from '../../../../lib/customerStore';
import { collections, requireDb } from '../../../../lib/db';
import { invalidatePublicStoreCache } from '../../../../lib/publicStore';

export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  try {
    const auth = await requireAdmin(req);
    if (!auth.ok) return auth.response;

    const db = await requireDb();
    const settings = await getShopSettingsForServer(db);
    const banners = [...(settings.banners || [])]
      .sort((a, b) => Number(a.order || 0) - Number(b.order || 0))
      .slice(0, MAX_BANNERS);

    return apiOk({
      banners,
      cloudinaryConfigured: getCloudinaryCredentials().configured,
      maxBanners: MAX_BANNERS,
    });
  } catch (err) {
    return handleRouteError(err);
  }
}

export async function PUT(req: Request) {
  try {
    const auth = await requireAdmin(req);
    if (!auth.ok) return auth.response;

    const rawBody = await req.json().catch(() => null);
    if (!rawBody || typeof rawBody !== 'object') {
      return apiError('Invalid request body.', 400);
    }

    const base64Reason = findDisallowedBannerPayloadReason(rawBody);
    if (base64Reason) {
      return apiError(base64Reason, 400);
    }

    const parsed = bannersPayloadSchema.safeParse(rawBody);
    if (!parsed.success) {
      return apiError(parsed.error.issues[0]?.message || 'Invalid banner data.', 400);
    }

    const db = await requireDb();
    const settings = await getShopSettingsForServer(db);

    const { banners: verifiedBanners, removedPublicIds } = await resolveAndVerifyBanners(
      settings.banners,
      parsed.data.banners,
      db
    );

    settings.banners = verifiedBanners;

    const activeCount = verifiedBanners.filter((b) => b.isActive).length;
    await Promise.all([
      collections(db).settings.replaceOne({ _id: 'shop' }, settings, { upsert: true }),
      pushAdminAudit(
        db,
        auth.user.name,
        'UPDATE_BANNERS',
        'Banner',
        'shop',
        `Saved ${verifiedBanners.length} homepage banner(s) (${activeCount} active); removed ${removedPublicIds.length} old image(s).`
      ),
    ]);

    invalidatePublicStoreCache();
    await cleanupRemovedBannerAssets(removedPublicIds);

    return apiOk({
      banners: verifiedBanners,
      removedCount: removedPublicIds.length,
    });
  } catch (err) {
    if (err instanceof CloudinaryVerificationError) {
      return apiError(err.message, err.statusCode);
    }
    return handleRouteError(err);
  }
}

export async function DELETE(req: Request) {
  try {
    const auth = await requireAdmin(req);
    if (!auth.ok) return auth.response;

    const url = new URL(req.url);
    let bannerId = (url.searchParams.get('id') || '').trim();
    if (!bannerId) {
      const body = (await req.json().catch(() => null)) as { id?: unknown } | null;
      if (body && typeof body.id === 'string') {
        bannerId = body.id.trim();
      }
    }
    if (!bannerId) {
      return apiError('Banner ID is required.', 400);
    }

    const db = await requireDb();
    const settings = await getShopSettingsForServer(db);
    const existing = Array.isArray(settings.banners) ? settings.banners : [];
    const target = existing.find((b) => b.id === bannerId);
    if (!target) {
      return apiError('Banner not found.', 404);
    }

    const remaining = existing
      .filter((b) => b.id !== bannerId)
      .sort((a, b) => Number(a.order || 0) - Number(b.order || 0))
      .map((b, idx) => ({ ...b, order: idx + 1 }));

    const stillReferenced = new Set(remaining.map((b) => b.publicId).filter(Boolean));
    const toDelete =
      target.publicId &&
      target.publicId.startsWith(`${BANNER_FOLDER}/`) &&
      !stillReferenced.has(target.publicId)
        ? [target.publicId]
        : [];

    settings.banners = remaining;

    await Promise.all([
      collections(db).settings.replaceOne({ _id: 'shop' }, settings, { upsert: true }),
      pushAdminAudit(
        db,
        auth.user.name,
        'DELETE_BANNER',
        'Banner',
        bannerId,
        `Deleted homepage banner "${target.headline || target.altText || bannerId}".`
      ),
    ]);

    invalidatePublicStoreCache();
    await cleanupRemovedBannerAssets(toDelete);

    return apiOk({ banners: remaining, deletedId: bannerId });
  } catch (err) {
    return handleRouteError(err);
  }
}
