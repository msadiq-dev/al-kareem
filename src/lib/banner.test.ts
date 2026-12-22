import test from 'node:test';
import assert from 'node:assert/strict';
import type { Db } from 'mongodb';
import {
  BANNER_ALLOWED_FORMATS,
  BANNER_FOLDER,
  MAX_BANNER_BYTES,
  buildCloudinaryBannerUrl,
  isSafeBannerButtonLink,
  isValidBannerPublicId,
  toPublicBanners,
} from './bannerLogic';
import {
  CloudinaryVerificationError,
  validateCloudinaryPublicAssetMetadata,
} from './cloudinary';
import { env } from './env';
import { SESSION_COOKIE_NAME, signSessionJwt } from './jwt';
import { toPublicSettings } from './publicStore';
import { SEED_SETTINGS } from './seedData';
import type { HomepageBanner, ShopSettings, UserProfile } from '../types/store';
import {
  DELETE as deleteBanners,
  GET as getBanners,
  PUT as putBanners,
} from '../app/api/admin/banners/route';
import { PATCH as patchSettings } from '../app/api/admin/settings/route';

type DocRecord = Record<string, unknown>;

function createBannerMockDb(seed: {
  users?: Array<UserProfile & { _id: string; phoneNormalized: string }>;
  settings?: ShopSettings;
}) {
  const store: Record<string, DocRecord[]> = {
    users: (seed.users ?? []).map((u) => ({ ...u })),
    settings: [{ _id: 'shop', ...(seed.settings ?? SEED_SETTINGS) }],
    auditLogs: [],
  };

  function makeCollection(name: string) {
    if (!store[name]) store[name] = [];
    const col = () => store[name];
    return {
      async findOne(query: DocRecord) {
        return (
          col().find((doc) =>
            Object.entries(query).every(([k, v]) => doc[k] === v)
          ) ?? null
        );
      },
      async insertOne(doc: DocRecord) {
        col().push({ ...doc });
        return { acknowledged: true, insertedId: doc._id };
      },
      async replaceOne(query: DocRecord, doc: DocRecord, opts?: { upsert?: boolean }) {
        const idx = col().findIndex((row) =>
          Object.entries(query).every(([k, v]) => row[k] === v)
        );
        if (idx >= 0) {
          col()[idx] = { ...query, ...doc };
          return { matchedCount: 1, modifiedCount: 1 };
        }
        if (opts?.upsert) {
          col().push({ ...query, ...doc });
          return { matchedCount: 0, upsertedCount: 1 };
        }
        return { matchedCount: 0, modifiedCount: 0 };
      },
    };
  }

  return { db: { collection: makeCollection } as unknown as Db, store };
}

function withMockDb<T>(mockDb: Db, fn: () => Promise<T>): Promise<T> {
  const g = globalThis as typeof globalThis & {
    __alsadieMongoCache?: {
      client: unknown;
      db: Db | null;
      dbReady: boolean;
      lastDbError: string | null;
      indexesEnsured: boolean;
    };
  };
  if (!g.__alsadieMongoCache) {
    g.__alsadieMongoCache = {
      client: null,
      db: null,
      dbReady: false,
      lastDbError: null,
      indexesEnsured: false,
    };
  }
  const cache = g.__alsadieMongoCache;
  const prev = { ...cache };
  cache.db = mockDb;
  cache.dbReady = true;
  cache.lastDbError = null;
  cache.indexesEnsured = true;
  return fn().finally(() => {
    cache.db = prev.db;
    cache.dbReady = prev.dbReady;
    cache.lastDbError = prev.lastDbError;
    cache.indexesEnsured = prev.indexesEnsured;
  });
}

function withCloudinaryEnv<T>(fn: () => Promise<T>): Promise<T> {
  const prev = {
    cloud: process.env.CLOUDINARY_CLOUD_NAME,
    key: process.env.CLOUDINARY_API_KEY,
    secret: process.env.CLOUDINARY_API_SECRET,
  };
  process.env.CLOUDINARY_CLOUD_NAME = 'test-cloud';
  process.env.CLOUDINARY_API_KEY = 'test-key';
  process.env.CLOUDINARY_API_SECRET = 'test-secret';
  return fn().finally(() => {
    if (prev.cloud === undefined) delete process.env.CLOUDINARY_CLOUD_NAME;
    else process.env.CLOUDINARY_CLOUD_NAME = prev.cloud;
    if (prev.key === undefined) delete process.env.CLOUDINARY_API_KEY;
    else process.env.CLOUDINARY_API_KEY = prev.key;
    if (prev.secret === undefined) delete process.env.CLOUDINARY_API_SECRET;
    else process.env.CLOUDINARY_API_SECRET = prev.secret;
  });
}

test('Banner links allow only single-slash internal paths, https:// URLs, or empty', () => {
  assert.equal(isSafeBannerButtonLink(''), true);
  assert.equal(isSafeBannerButtonLink(undefined), true);
  assert.equal(isSafeBannerButtonLink('/'), true);
  assert.equal(isSafeBannerButtonLink('/shop'), true);
  assert.equal(isSafeBannerButtonLink('/#catalog-section'), true);
  assert.equal(isSafeBannerButtonLink('/product/cd-70?tab=kist'), true);
  assert.equal(isSafeBannerButtonLink('https://alsadie.com/promo'), true);

  assert.equal(isSafeBannerButtonLink('javascript:alert(1)'), false);
  assert.equal(isSafeBannerButtonLink('JAVASCRIPT:void(0)'), false);
  assert.equal(isSafeBannerButtonLink('data:text/html,<script>alert(1)</script>'), false);
  assert.equal(isSafeBannerButtonLink('//evil.com/phish'), false);
  assert.equal(isSafeBannerButtonLink('http://example.com'), false);
  assert.equal(isSafeBannerButtonLink('products/fridge'), false);
  assert.equal(isSafeBannerButtonLink('relative'), false);
  assert.equal(isSafeBannerButtonLink('/\\evil.com'), false);
});

test('Cloudinary banner publicId and metadata validator reject non-image, oversize, private, and wrong-folder assets', () => {
  assert.equal(isValidBannerPublicId(`${BANNER_FOLDER}/showroom_1`), true);
  assert.equal(isValidBannerPublicId('al-sadie/products/fridge_1'), false);
  assert.equal(isValidBannerPublicId(`${BANNER_FOLDER}/../products/hack`), false);
  assert.equal(isValidBannerPublicId(`${BANNER_FOLDER}/nested/img`), false);
  assert.equal(isValidBannerPublicId('https://evil.com/banner.jpg'), false);

  const valid = validateCloudinaryPublicAssetMetadata({
    meta: {
      public_id: `${BANNER_FOLDER}/hero1`,
      resource_type: 'image',
      type: 'upload',
      format: 'webp',
      bytes: 180_000,
    },
    expectedPublicId: `${BANNER_FOLDER}/hero1`,
    expectedFolder: BANNER_FOLDER,
    allowedFormats: BANNER_ALLOWED_FORMATS,
    maxBytes: MAX_BANNER_BYTES,
    cloudName: 'test-cloud',
  });
  assert.equal(
    valid.url,
    'https://res.cloudinary.com/test-cloud/image/upload/f_auto,q_auto/al-sadie/banners/hero1.webp'
  );

  // Reject non-image format (pdf)
  assert.throws(
    () =>
      validateCloudinaryPublicAssetMetadata({
        meta: {
          public_id: `${BANNER_FOLDER}/doc1`,
          resource_type: 'image',
          type: 'upload',
          format: 'pdf',
          bytes: 50_000,
        },
        expectedPublicId: `${BANNER_FOLDER}/doc1`,
        expectedFolder: BANNER_FOLDER,
        allowedFormats: BANNER_ALLOWED_FORMATS,
        maxBytes: MAX_BANNER_BYTES,
        cloudName: 'test-cloud',
      }),
    CloudinaryVerificationError
  );

  // Reject oversize (> 5 MB)
  assert.throws(
    () =>
      validateCloudinaryPublicAssetMetadata({
        meta: {
          public_id: `${BANNER_FOLDER}/huge1`,
          resource_type: 'image',
          type: 'upload',
          format: 'jpg',
          bytes: MAX_BANNER_BYTES + 1,
        },
        expectedPublicId: `${BANNER_FOLDER}/huge1`,
        expectedFolder: BANNER_FOLDER,
        allowedFormats: BANNER_ALLOWED_FORMATS,
        maxBytes: MAX_BANNER_BYTES,
        cloudName: 'test-cloud',
      }),
    CloudinaryVerificationError
  );

  // Reject wrong delivery type (authenticated instead of upload)
  assert.throws(
    () =>
      validateCloudinaryPublicAssetMetadata({
        meta: {
          public_id: `${BANNER_FOLDER}/priv1`,
          resource_type: 'image',
          type: 'authenticated',
          format: 'png',
          bytes: 120_000,
        },
        expectedPublicId: `${BANNER_FOLDER}/priv1`,
        expectedFolder: BANNER_FOLDER,
        allowedFormats: BANNER_ALLOWED_FORMATS,
        maxBytes: MAX_BANNER_BYTES,
        cloudName: 'test-cloud',
      }),
    CloudinaryVerificationError
  );

  // Reject wrong folder
  assert.throws(
    () =>
      validateCloudinaryPublicAssetMetadata({
        meta: {
          public_id: 'other-shop/banners/stolen',
          resource_type: 'image',
          type: 'upload',
          format: 'jpg',
          bytes: 120_000,
        },
        expectedPublicId: 'other-shop/banners/stolen',
        expectedFolder: BANNER_FOLDER,
        allowedFormats: BANNER_ALLOWED_FORMATS,
        maxBytes: MAX_BANNER_BYTES,
        cloudName: 'test-cloud',
      }),
    CloudinaryVerificationError
  );
});

test('Public banners filter inactive, sort by order, cap at 5, apply f_auto,q_auto, and omit private fields', () => {
  const rawBanners: HomepageBanner[] = [
    {
      id: 'b-3',
      imageUrl: 'https://res.cloudinary.com/demo/image/upload/v123/al-sadie/banners/b3.jpg',
      publicId: 'al-sadie/banners/b3',
      headline: 'Third',
      subtitle: 'Sub 3',
      buttonText: 'Shop',
      buttonLink: 'javascript:alert(1)',
      altText: 'Third banner',
      order: 3,
      isActive: true,
    },
    {
      id: 'b-inactive',
      imageUrl: 'https://res.cloudinary.com/demo/image/upload/al-sadie/banners/off.jpg',
      publicId: 'al-sadie/banners/off',
      headline: 'Hidden Draft',
      subtitle: 'Should not appear',
      altText: 'Hidden banner',
      order: 1,
      isActive: false,
    },
    {
      id: 'b-1',
      imageUrl: 'https://res.cloudinary.com/demo/image/upload/al-sadie/banners/b1.png',
      publicId: 'al-sadie/banners/b1',
      headline: 'First',
      subtitle: 'Sub 1',
      buttonText: 'Explore',
      buttonLink: '/#catalog-section',
      altText: 'First banner',
      order: 1,
      isActive: true,
    },
    {
      id: 'b-2',
      imageUrl: 'https://res.cloudinary.com/demo/image/upload/al-sadie/banners/b2.webp',
      publicId: 'al-sadie/banners/b2',
      headline: 'Second',
      subtitle: 'Sub 2',
      altText: 'Second banner',
      order: 2,
      isActive: true,
    },
    {
      id: 'b-4',
      imageUrl: 'https://res.cloudinary.com/demo/image/upload/al-sadie/banners/b4.jpg',
      publicId: 'al-sadie/banners/b4',
      headline: 'Fourth',
      subtitle: '',
      altText: 'Fourth',
      order: 4,
      isActive: true,
    },
    {
      id: 'b-5',
      imageUrl: 'https://res.cloudinary.com/demo/image/upload/al-sadie/banners/b5.jpg',
      publicId: 'al-sadie/banners/b5',
      headline: 'Fifth',
      subtitle: '',
      altText: 'Fifth',
      order: 5,
      isActive: true,
    },
    {
      id: 'b-6',
      imageUrl: 'https://res.cloudinary.com/demo/image/upload/al-sadie/banners/b6.jpg',
      publicId: 'al-sadie/banners/b6',
      headline: 'Sixth',
      subtitle: '',
      altText: 'Sixth',
      order: 6,
      isActive: true,
    },
  ];

  const pubBanners = toPublicBanners(rawBanners);
  assert.equal(pubBanners.length, 5);
  assert.deepEqual(
    pubBanners.map((b) => b.id),
    ['b-1', 'b-2', 'b-3', 'b-4', 'b-5']
  );
  assert.equal(pubBanners[0].order, 1);
  assert.equal(pubBanners[0].buttonLink, '/#catalog-section');
  assert.equal(pubBanners[2].buttonLink, undefined, 'Unsafe buttonLink must be stripped');
  assert.equal('publicId' in pubBanners[0], false, 'publicId must never leak publicly');
  assert.match(pubBanners[0].imageUrl, /\/image\/upload\/f_auto,q_auto\//);
  assert.equal(buildCloudinaryBannerUrl(pubBanners[0].imageUrl), pubBanners[0].imageUrl, 'Should not duplicate f_auto,q_auto');

  const pubSettings = toPublicSettings({
    ...SEED_SETTINGS,
    paymentAccounts: [
      {
        id: 'secret-acct',
        method: 'JazzCash',
        accountTitle: 'Private Title',
        accountNumber: '03009998887',
        instructions: 'Secret',
        isActive: true,
      },
    ],
    banners: rawBanners,
  });
  assert.deepEqual(pubSettings.paymentAccounts, []);
  const serialized = JSON.stringify(pubSettings);
  assert.equal(serialized.includes('publicId'), false);
  assert.equal(serialized.includes('b-inactive'), false);
  assert.equal(serialized.includes('03009998887'), false);
});

test('Banner API enforces owner-only access (401/403), blocks base64/unsafe links/non-Cloudinary files, audits writes, and deletes old assets', async () => {
  const owner: UserProfile & { _id: string; phoneNormalized: string } = {
    _id: 'owner-b1',
    id: 'owner-b1',
    name: 'Store Owner',
    phone: '03000000101',
    phoneNormalized: '03000000101',
    role: 'admin',
    isBlocked: false,
    aiDocCheckConsent: false,
  };
  const customer: UserProfile & { _id: string; phoneNormalized: string } = {
    _id: 'cust-b1',
    id: 'cust-b1',
    name: 'Ali Customer',
    phone: '03001112200',
    phoneNormalized: '03001112200',
    role: 'customer',
    isBlocked: false,
    aiDocCheckConsent: false,
  };

  const activeCloud = env.cloudinaryCloudName || 'test-cloud';
  const initialBanner: HomepageBanner = {
    id: 'old-banner',
    publicId: `${BANNER_FOLDER}/old_showroom`,
    imageUrl: `https://res.cloudinary.com/${activeCloud}/image/upload/f_auto,q_auto/al-sadie/banners/old_showroom.jpg`,
    headline: 'Old Showroom',
    subtitle: 'Sub',
    altText: 'Old showroom photo',
    order: 1,
    isActive: true,
  };

  const { db, store } = createBannerMockDb({
    users: [owner, customer],
    settings: { ...SEED_SETTINGS, banners: [initialBanner] },
  });

  const ownerToken = await signSessionJwt({ userId: owner.id, role: 'admin' });
  const custToken = await signSessionJwt({ userId: customer.id, role: 'customer' });

  const destroyedIds: string[] = [];
  const origFetch = globalThis.fetch;

  await withCloudinaryEnv(async () => {
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.includes('/resources/image/upload/al-sadie/banners/new_showroom')) {
        return new Response(
          JSON.stringify({
            public_id: `${BANNER_FOLDER}/new_showroom`,
            resource_type: 'image',
            type: 'upload',
            format: 'webp',
            bytes: 210_000,
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (url.includes('/resources/image/upload/al-sadie/banners/too_big')) {
        return new Response(
          JSON.stringify({
            public_id: `${BANNER_FOLDER}/too_big`,
            resource_type: 'image',
            type: 'upload',
            format: 'jpg',
            bytes: MAX_BANNER_BYTES + 100,
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } }
        );
      }
      if (url.includes('/image/destroy')) {
        const body = init?.body as FormData | undefined;
        const pid = body?.get('public_id');
        if (typeof pid === 'string') destroyedIds.push(pid);
        return new Response(JSON.stringify({ result: 'ok' }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return new Response(JSON.stringify({ error: { message: 'Not found' } }), { status: 404 });
    }) as typeof fetch;

    try {
      await withMockDb(db, async () => {
        // 1. 401 without session
        assert.equal((await getBanners(new Request('http://localhost:3000/api/admin/banners'))).status, 401);
        assert.equal(
          (await putBanners(new Request('http://localhost:3000/api/admin/banners', { method: 'PUT', body: JSON.stringify({ banners: [] }) }))).status,
          401
        );
        assert.equal(
          (await deleteBanners(new Request('http://localhost:3000/api/admin/banners?id=old-banner', { method: 'DELETE' }))).status,
          401
        );

        // 2. 403 for customer
        assert.equal(
          (
            await getBanners(
              new Request('http://localhost:3000/api/admin/banners', {
                headers: { cookie: `${SESSION_COOKIE_NAME}=${custToken}` },
              })
            )
          ).status,
          403
        );
        assert.equal(
          (
            await putBanners(
              new Request('http://localhost:3000/api/admin/banners', {
                method: 'PUT',
                headers: {
                  'Content-Type': 'application/json',
                  cookie: `${SESSION_COOKIE_NAME}=${custToken}`,
                },
                body: JSON.stringify({ banners: [] }),
              })
            )
          ).status,
          403
        );
        assert.equal(
          (
            await deleteBanners(
              new Request('http://localhost:3000/api/admin/banners?id=old-banner', {
                method: 'DELETE',
                headers: { cookie: `${SESSION_COOKIE_NAME}=${custToken}` },
              })
            )
          ).status,
          403
        );

        // 3. Reject base64 body
        const b64Res = await putBanners(
          new Request('http://localhost:3000/api/admin/banners', {
            method: 'PUT',
            headers: {
              'Content-Type': 'application/json',
              cookie: `${SESSION_COOKIE_NAME}=${ownerToken}`,
            },
            body: JSON.stringify({
              banners: [
                {
                  id: 'b-b64',
                  publicId: `${BANNER_FOLDER}/new_showroom`,
                  imageDataUrl: 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUg==',
                  altText: 'Bad base64 banner',
                  isActive: true,
                },
              ],
            }),
          })
        );
        assert.equal(b64Res.status, 400);

        // 4. Reject unsafe buttonLink values
        for (const badLink of ['javascript:alert(1)', '//evil.com', 'products/ac']) {
          const res = await putBanners(
            new Request('http://localhost:3000/api/admin/banners', {
              method: 'PUT',
              headers: {
                'Content-Type': 'application/json',
                cookie: `${SESSION_COOKIE_NAME}=${ownerToken}`,
              },
              body: JSON.stringify({
                banners: [
                  {
                    id: 'b-link',
                    publicId: `${BANNER_FOLDER}/new_showroom`,
                    altText: 'Link test',
                    buttonText: 'Go',
                    buttonLink: badLink,
                    isActive: true,
                  },
                ],
              }),
            })
          );
          assert.equal(res.status, 400, `Expected 400 for unsafe link ${badLink}`);
        }

        // 5. Reject missing altText
        const noAltRes = await putBanners(
          new Request('http://localhost:3000/api/admin/banners', {
            method: 'PUT',
            headers: {
              'Content-Type': 'application/json',
              cookie: `${SESSION_COOKIE_NAME}=${ownerToken}`,
            },
            body: JSON.stringify({
              banners: [
                {
                  id: 'b-noalt',
                  publicId: `${BANNER_FOLDER}/new_showroom`,
                  altText: '',
                  isActive: true,
                },
              ],
            }),
          })
        );
        assert.equal(noAltRes.status, 400);

        // 6. Reject non-Cloudinary file publicId
        const nonCldRes = await putBanners(
          new Request('http://localhost:3000/api/admin/banners', {
            method: 'PUT',
            headers: {
              'Content-Type': 'application/json',
              cookie: `${SESSION_COOKIE_NAME}=${ownerToken}`,
            },
            body: JSON.stringify({
              banners: [
                {
                  id: 'b-ext',
                  publicId: 'https://evil.com/image.jpg',
                  altText: 'External image',
                  isActive: true,
                },
              ],
            }),
          })
        );
        assert.equal(nonCldRes.status, 400);

        // 7. Reject oversize Cloudinary file (> 5 MB)
        const bigRes = await putBanners(
          new Request('http://localhost:3000/api/admin/banners', {
            method: 'PUT',
            headers: {
              'Content-Type': 'application/json',
              cookie: `${SESSION_COOKIE_NAME}=${ownerToken}`,
            },
            body: JSON.stringify({
              banners: [
                {
                  id: 'b-big',
                  publicId: `${BANNER_FOLDER}/too_big`,
                  altText: 'Oversize image',
                  isActive: true,
                },
              ],
            }),
          })
        );
        assert.equal(bigRes.status, 400);

        // 8. Also ensure PATCH /api/admin/settings rejects unsafe link & base64
        const settingsBadRes = await patchSettings(
          new Request('http://localhost:3000/api/admin/settings', {
            method: 'PATCH',
            headers: {
              'Content-Type': 'application/json',
              cookie: `${SESSION_COOKIE_NAME}=${ownerToken}`,
            },
            body: JSON.stringify({
              banners: [
                {
                  id: 'b-s',
                  publicId: `${BANNER_FOLDER}/new_showroom`,
                  altText: 'Bypass attempt',
                  buttonLink: '//evil.com',
                  isActive: true,
                },
              ],
            }),
          })
        );
        assert.equal(settingsBadRes.status, 400);

        // 9. Valid save replaces old banner, derives Cloudinary URL server-side, logs audit, destroys old asset
        const okRes = await putBanners(
          new Request('http://localhost:3000/api/admin/banners', {
            method: 'PUT',
            headers: {
              'Content-Type': 'application/json',
              cookie: `${SESSION_COOKIE_NAME}=${ownerToken}`,
            },
            body: JSON.stringify({
              banners: [
                {
                  id: 'b-new',
                  publicId: `${BANNER_FOLDER}/new_showroom`,
                  imageUrl: 'https://evil.com/spoofed.jpg',
                  headline: 'Warsak Road Showroom',
                  subtitle: 'Genuine appliances & bikes',
                  buttonText: 'Browse Catalogue',
                  buttonLink: '/#catalog-section',
                  altText: 'AL-Sadie showroom interior',
                  order: 1,
                  isActive: true,
                },
              ],
            }),
          })
        );
        assert.equal(okRes.status, 200);
        const okJson = (await okRes.json()) as {
          success: boolean;
          data: { banners: HomepageBanner[]; removedCount: number };
        };
        assert.equal(okJson.success, true);
        assert.equal(okJson.data.removedCount, 1);
        assert.equal(
          okJson.data.banners[0].imageUrl,
          `https://res.cloudinary.com/${activeCloud}/image/upload/f_auto,q_auto/al-sadie/banners/new_showroom.webp`
        );
        assert.ok(destroyedIds.includes(`${BANNER_FOLDER}/old_showroom`));
        assert.ok(store.auditLogs.some((a) => a.action === 'UPDATE_BANNERS'));

        // 10. DELETE removes banner, audits DELETE_BANNER, and destroys Cloudinary asset
        const delRes = await deleteBanners(
          new Request('http://localhost:3000/api/admin/banners?id=b-new', {
            method: 'DELETE',
            headers: { cookie: `${SESSION_COOKIE_NAME}=${ownerToken}` },
          })
        );
        assert.equal(delRes.status, 200);
        assert.ok(destroyedIds.includes(`${BANNER_FOLDER}/new_showroom`));
        assert.ok(store.auditLogs.some((a) => a.action === 'DELETE_BANNER'));
      });
    } finally {
      globalThis.fetch = origFetch;
    }
  });
});
