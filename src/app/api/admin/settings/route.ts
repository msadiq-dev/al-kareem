import { z } from 'zod';
import { apiError, apiOk, handleRouteError } from '../../../../lib/apiResponse';
import { getAdminSettingsPageData } from '../../../../lib/adminOpsQueries';
import { pushAdminAudit } from '../../../../lib/adminStore';
import { requireAdmin } from '../../../../lib/auth';
import {
  MAX_BANNERS,
  bannerInputSchema,
  findDisallowedBannerPayloadReason,
} from '../../../../lib/bannerLogic';
import { cleanupRemovedBannerAssets, resolveAndVerifyBanners } from '../../../../lib/bannerServer';
import { CloudinaryVerificationError } from '../../../../lib/cloudinary';
import { getShopSettingsForServer } from '../../../../lib/customerStore';
import { collections, requireDb } from '../../../../lib/db';
import { invalidatePublicStoreCache } from '../../../../lib/publicStore';
import type { AiFeatureToggles } from '../../../../types/store';

const settingsPatchSchema = z
  .object({
    aiEnabled: z.boolean().optional(),
    dailyLimitPerUser: z.number().int().min(1).max(200).optional(),
    dailyGlobalCap: z.number().int().min(10).max(5000).optional(),
    monthlyCostAlertUsd: z.number().min(1).max(1000).optional(),
    features: z.record(z.string(), z.boolean()).optional(),
    shopName: z.string().trim().min(2).max(100).optional(),
    tagline: z.string().trim().max(240).optional(),
    phones: z.array(z.string().trim().max(30)).max(6).optional(),
    whatsapp: z.string().trim().max(30).optional(),
    address: z.string().trim().max(260).optional(),
    city: z.string().trim().max(60).optional(),
    timings: z.string().trim().max(120).optional(),
    mapLink: z.string().trim().max(500).optional(),
    minAdvancePercent: z.number().min(5).max(80).optional(),
    graceDays: z.number().int().min(0).max(30).optional(),
    lateFee: z
      .object({
        type: z.enum(['none', 'fixed', 'perDay']),
        amount: z.number().min(0),
      })
      .optional(),
    earlySettlementRebatePercent: z.number().min(0).max(100).optional(),
    plans: z
      .array(
        z.object({
          months: z.number().int().min(1).max(48),
          mode: z.enum(['percent', 'fixed']).optional(),
          markupPercent: z.number().min(0).max(200),
          advanceMode: z.enum(['fixed', 'flexible']).optional(),
          advance: z.number().int().min(0).optional(),
          kist: z.number().int().positive().optional(),
          lastKist: z.number().int().min(0).optional(),
          totalPayable: z.number().int().positive().optional(),
          isActive: z.boolean(),
          note: z.string().trim().max(120).optional(),
        })
      )
      .optional(),
    paymentAccounts: z
      .array(
        z.object({
          id: z.string(),
          method: z.enum(['JazzCash', 'Easypaisa', 'Bank Transfer']),
          accountTitle: z.string(),
          accountNumber: z.string(),
          iban: z.string().optional(),
          instructions: z.string(),
          isActive: z.boolean(),
        })
      )
      .optional(),
    banners: z.array(bannerInputSchema).max(MAX_BANNERS).optional(),
  })
  .strict();

export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  try {
    const auth = await requireAdmin(req);
    if (!auth.ok) return auth.response;

    const db = await requireDb();
    const data = await getAdminSettingsPageData(db);
    return apiOk(data);
  } catch (err) {
    return handleRouteError(err);
  }
}

export async function PATCH(req: Request) {
  try {
    const auth = await requireAdmin(req);
    if (!auth.ok) return auth.response;

    const rawBody = await req.json().catch(() => null);
    if (!rawBody || typeof rawBody !== 'object') {
      return apiError('Invalid settings update.', 400);
    }

    if ('banners' in (rawBody as Record<string, unknown>)) {
      const base64Reason = findDisallowedBannerPayloadReason(
        (rawBody as Record<string, unknown>).banners
      );
      if (base64Reason) {
        return apiError(base64Reason, 400);
      }
    }

    const parsed = settingsPatchSchema.safeParse(rawBody);
    if (!parsed.success) {
      return apiError(
        parsed.error.issues[0]?.message || 'Invalid settings update.',
        400
      );
    }

    const db = await requireDb();
    const settings = await getShopSettingsForServer(db);

    if (typeof parsed.data.aiEnabled === 'boolean') {
      settings.ai.enabled = parsed.data.aiEnabled;
    }
    if (typeof parsed.data.dailyLimitPerUser === 'number') {
      settings.ai.dailyLimitPerUser = parsed.data.dailyLimitPerUser;
    }
    if (typeof parsed.data.dailyGlobalCap === 'number') {
      settings.ai.dailyGlobalCap = parsed.data.dailyGlobalCap;
    }
    if (typeof parsed.data.monthlyCostAlertUsd === 'number') {
      settings.ai.monthlyCostAlertUsd = parsed.data.monthlyCostAlertUsd;
    }
    if (parsed.data.features) {
      settings.ai.features = {
        ...settings.ai.features,
        ...(parsed.data.features as Partial<AiFeatureToggles>),
      };
    }
    if (parsed.data.shopName !== undefined) settings.shopName = parsed.data.shopName;
    if (parsed.data.tagline !== undefined) settings.tagline = parsed.data.tagline;
    if (parsed.data.phones !== undefined) settings.phones = parsed.data.phones;
    if (parsed.data.whatsapp !== undefined) settings.whatsapp = parsed.data.whatsapp;
    if (parsed.data.address !== undefined) settings.address = parsed.data.address;
    if (parsed.data.city !== undefined) settings.city = parsed.data.city;
    if (parsed.data.timings !== undefined) settings.timings = parsed.data.timings;
    if (parsed.data.mapLink !== undefined) settings.mapLink = parsed.data.mapLink;
    if (parsed.data.minAdvancePercent !== undefined) {
      settings.minAdvancePercent = parsed.data.minAdvancePercent;
    }
    if (parsed.data.graceDays !== undefined) settings.graceDays = parsed.data.graceDays;
    if (parsed.data.lateFee !== undefined) settings.lateFee = parsed.data.lateFee;
    if (parsed.data.earlySettlementRebatePercent !== undefined) {
      settings.earlySettlementRebatePercent = parsed.data.earlySettlementRebatePercent;
    }
    if (parsed.data.plans !== undefined) settings.plans = parsed.data.plans;
    if (parsed.data.paymentAccounts !== undefined) {
      settings.paymentAccounts = parsed.data.paymentAccounts;
    }

    let removedBannerPublicIds: string[] = [];
    if (parsed.data.banners !== undefined) {
      const resolved = await resolveAndVerifyBanners(
        settings.banners,
        parsed.data.banners,
        db
      );
      settings.banners = resolved.banners;
      removedBannerPublicIds = resolved.removedPublicIds;
    }

    await Promise.all([
      collections(db).settings.replaceOne(
        { _id: 'shop' },
        settings,
        { upsert: true }
      ),
      pushAdminAudit(
        db,
        auth.user.name,
        parsed.data.banners !== undefined ? 'UPDATE_BANNERS' : 'UPDATE_SETTINGS',
        parsed.data.banners !== undefined ? 'Banner' : 'Settings',
        'shop',
        parsed.data.banners !== undefined
          ? `Updated shop settings and ${settings.banners?.length ?? 0} homepage banner(s); removed ${removedBannerPublicIds.length} old image(s).`
          : 'Updated shop settings, plans, or AI switches.'
      ),
    ]);

    invalidatePublicStoreCache();
    if (removedBannerPublicIds.length > 0) {
      await cleanupRemovedBannerAssets(removedBannerPublicIds);
    }
    return apiOk(settings);
  } catch (err) {
    if (err instanceof CloudinaryVerificationError) {
      return apiError(err.message, err.statusCode);
    }
    return handleRouteError(err);
  }
}
