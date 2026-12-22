import type { Db } from 'mongodb';
import {
  BANNER_ALLOWED_FORMATS,
  BANNER_FOLDER,
  MAX_BANNER_BYTES,
  MAX_BANNERS,
  buildCloudinaryBannerUrl,
  isTrustedCloudinaryBannerUrl,
  type BannerInput,
} from './bannerLogic';
import {
  CloudinaryVerificationError,
  deleteCloudinaryAsset,
  getCloudinaryCredentials,
  verifyCloudinaryPublicAsset,
} from './cloudinary';
import type { HomepageBanner } from '../types/store';

if (typeof window !== 'undefined') {
  throw new Error('src/lib/bannerServer.ts is server-only and must never be imported in browser code.');
}

export interface BannerSyncResult {
  banners: HomepageBanner[];
  removedPublicIds: string[];
}

/**
 * Verifies every new or changed banner publicId directly against Cloudinary,
 * derives trusted Cloudinary delivery URLs (ignoring client-supplied URLs),
 * preserves ordering 1..N (max 5), and computes removed/replaced publicIds
 * to destroy AFTER the database write succeeds.
 */
export async function resolveAndVerifyBanners(
  existingBanners: HomepageBanner[] | undefined,
  incomingBanners: BannerInput[],
  _db?: Db
): Promise<BannerSyncResult> {
  if (incomingBanners.length > MAX_BANNERS) {
    throw new CloudinaryVerificationError(`You can add at most ${MAX_BANNERS} banners.`, 400);
  }

  const cld = getCloudinaryCredentials();
  const existingList = Array.isArray(existingBanners) ? existingBanners : [];
  const existingByPublicId = new Map<string, HomepageBanner>();
  for (const b of existingList) {
    if (b.publicId && isTrustedCloudinaryBannerUrl(b.imageUrl, cld.cloudName || undefined)) {
      existingByPublicId.set(b.publicId, b);
    }
  }

  const orderedIncoming = [...incomingBanners]
    .sort((a, b) => (a.order ?? 999) - (b.order ?? 999))
    .slice(0, MAX_BANNERS);

  const sanitizedBanners: HomepageBanner[] = await Promise.all(
    orderedIncoming.map(async (b, idx) => {
      const publicId = b.publicId.trim();
      const existingSame = existingByPublicId.get(publicId);

      let verifiedUrl: string;
      if (existingSame && existingSame.imageUrl) {
        verifiedUrl = buildCloudinaryBannerUrl(existingSame.imageUrl);
      } else {
        const verified = await verifyCloudinaryPublicAsset({
          publicId,
          expectedFolder: BANNER_FOLDER,
          allowedFormats: BANNER_ALLOWED_FORMATS,
          maxBytes: MAX_BANNER_BYTES,
        });
        verifiedUrl = verified.url;
      }

      const trimmedImageLink = (b.imageLink || '').trim();
      const trimmedButtonText = (b.buttonText || '').trim();
      const trimmedButtonLink = (b.buttonLink || '').trim();

      return {
        id: b.id.trim(),
        imageUrl: verifiedUrl,
        publicId,
        ...(trimmedImageLink ? { imageLink: trimmedImageLink } : {}),
        headline: (b.headline || '').trim(),
        subtitle: (b.subtitle || '').trim(),
        ...(trimmedButtonText ? { buttonText: trimmedButtonText } : {}),
        ...(trimmedButtonLink ? { buttonLink: trimmedButtonLink } : {}),
        altText: b.altText.trim(),
        order: idx + 1,
        isActive: Boolean(b.isActive),
        focalPointDesktop: b.focalPointDesktop || 'center',
        focalPointMobile: b.focalPointMobile || 'center',
      };
    })
  );

  const retainedPublicIds = new Set(sanitizedBanners.map((b) => b.publicId).filter(Boolean) as string[]);
  const removedPublicIds = Array.from(
    new Set(
      existingList
        .map((b) => b.publicId)
        .filter((pid): pid is string => Boolean(pid && pid.startsWith(`${BANNER_FOLDER}/`) && !retainedPublicIds.has(pid)))
    )
  );

  return { banners: sanitizedBanners, removedPublicIds };
}

/**
 * Best-effort cleanup of replaced/deleted Cloudinary banner assets AFTER the DB write commits.
 */
export async function cleanupRemovedBannerAssets(publicIds: string[]): Promise<void> {
  if (!publicIds.length) return;
  await Promise.allSettled(
    publicIds.map((pid) => deleteCloudinaryAsset(pid, 'image', 'upload'))
  );
}
