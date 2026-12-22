import { z } from 'zod';
import { apiError, apiOk, handleRouteError } from '../../../../lib/apiResponse';
import { createSessionTokenForUser, sanitizeUserProfile, setSessionCookie } from '../../../../lib/auth';
import { RATE_LIMITS } from '../../../../lib/constants';
import { collections, normalizePhoneDigits, phoneDigitVariants, requireDb, stripMongoId } from '../../../../lib/db';
import { env } from '../../../../lib/env';
import { pushNotification } from '../../../../lib/notifications';
import { hashPassword } from '../../../../lib/password';
import { checkRateLimit, getClientIp } from '../../../../lib/rateLimit';
import { createInitialShopSettings } from '../../../../lib/seedData';
import type { ShopSettings, UserProfile } from '../../../../types/store';

export const dynamic = 'force-dynamic';

const registerSchema = z
  .object({
    name: z.string().trim().min(2, 'Full name must be at least 2 characters.').max(80),
    phone: z.string().trim().min(10, 'Enter a valid mobile number.').max(20),
    password: z.string().min(6, 'Password must be at least 6 characters.').max(100),
    city: z.string().trim().min(2).max(50).optional(),
  })
  .strict();

export async function POST(req: Request) {
  try {
    const db = await requireDb();
    const ip = getClientIp(req);
    const allowed = await checkRateLimit(
      db,
      `register:${ip}`,
      RATE_LIMITS.REGISTER.max,
      RATE_LIMITS.REGISTER.windowMs
    );
    if (!allowed) {
      return apiError('Too many registration attempts. Please try again later.', 429);
    }

    const body = await req.json();
    const parsed = registerSchema.safeParse(body);
    if (!parsed.success) {
      return apiError(parsed.error.issues[0]?.message || 'Invalid registration data.', 400);
    }

    const norm = normalizePhoneDigits(parsed.data.phone);
    if (norm.length < 10 || norm.length > 15) {
      return apiError('Enter a valid Pakistani mobile number (03xx-xxxxxxx).', 400);
    }

    const variants = phoneDigitVariants(parsed.data.phone);
    const adminVariants = env.adminPhone ? phoneDigitVariants(env.adminPhone) : [];
    if (adminVariants.length > 0 && variants.some((v) => adminVariants.includes(v))) {
      return apiError('An account with this mobile number already exists. Please sign in.', 409);
    }

    const cols = collections(db);
    const existing = await cols.users.findOne({
      phoneNormalized: { $in: variants.length > 0 ? variants : [norm] },
    });
    if (existing) {
      return apiError('An account with this mobile number already exists. Please sign in.', 409);
    }

    const settingsDoc = await cols.settings.findOne({ _id: 'shop' });
    const settings =
      stripMongoId<ShopSettings>(settingsDoc) ||
      createInitialShopSettings({
        shopName: env.shopName,
        shopPhone: env.shopPhone,
        shopWhatsapp: env.shopWhatsapp,
        shopAddress: env.shopAddress,
        mapsLink: env.mapsLink,
        aiEnabled: env.aiEnabled,
      });

    const user: UserProfile = {
      id: `cust-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      name: parsed.data.name,
      phone: parsed.data.phone,
      role: 'customer',
      city: parsed.data.city || settings.city,
      isBlocked: false,
      aiDocCheckConsent: false,
    };

    await Promise.all([
      cols.users.insertOne({ _id: user.id, ...user, phoneNormalized: norm }),
      cols.authSecrets.insertOne({
        _id: user.id,
        hash: hashPassword(parsed.data.password),
        updatedAt: new Date().toISOString(),
      }),
      pushNotification(
        db,
        user.id,
        `Welcome to ${settings.shopName}`,
        'Your account is ready. Use the live calculator on any product to apply for an installment plan.'
      ),
    ]);

    const token = await createSessionTokenForUser(user);
    const res = apiOk({ user: sanitizeUserProfile(user) }, 'Registration successful.', 201);
    setSessionCookie(res, token);
    res.headers.set('Cache-Control', 'no-store, no-cache, must-revalidate');
    return res;
  } catch (err) {
    return handleRouteError(err);
  }
}
