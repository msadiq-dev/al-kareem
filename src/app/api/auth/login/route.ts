import { z } from 'zod';
import { apiError, apiOk, handleRouteError } from '../../../../lib/apiResponse';
import { createSessionTokenForUser, sanitizeUserProfile, setSessionCookie } from '../../../../lib/auth';
import { RATE_LIMITS } from '../../../../lib/constants';
import { collections, normalizePhoneDigits, phoneDigitVariants, requireDb, stripMongoId } from '../../../../lib/db';
import { env } from '../../../../lib/env';
import { hashPassword, timingSafeTextEqual, verifyPasswordHash } from '../../../../lib/password';
import { checkRateLimit, getClientIp } from '../../../../lib/rateLimit';
import type { UserProfile } from '../../../../types/store';

export const dynamic = 'force-dynamic';

const GENERIC_LOGIN_ERROR = 'Invalid mobile number or password.';

const loginSchema = z
  .object({
    phone: z.string().trim().min(4).max(30),
    password: z.string().min(1).max(200),
  })
  .strict();

export async function POST(req: Request) {
  try {
    const db = await requireDb();
    const ip = getClientIp(req);
    const allowed = await checkRateLimit(
      db,
      `login:${ip}`,
      RATE_LIMITS.LOGIN.max,
      RATE_LIMITS.LOGIN.windowMs
    );
    if (!allowed) {
      return apiError('Too many login attempts. Please wait a few minutes.', 429);
    }

    const body = await req.json();
    const parsed = loginSchema.safeParse(body);
    if (!parsed.success) {
      return apiError('Mobile number and password are required.', 400);
    }

    const cols = collections(db);
    const norm = normalizePhoneDigits(parsed.data.phone);
    const variants = phoneDigitVariants(parsed.data.phone);
    const phoneLimitKey = `login:phone:${variants[0] || norm || parsed.data.phone.toLowerCase().slice(0, 30)}`;
    const phoneAllowed = await checkRateLimit(
      db,
      phoneLimitKey,
      RATE_LIMITS.LOGIN_PHONE.max,
      RATE_LIMITS.LOGIN_PHONE.windowMs
    );
    if (!phoneAllowed) {
      return apiError('Too many login attempts. Please wait a few minutes.', 429);
    }

    const userDoc = await cols.users.findOne({
      $or: [
        ...(variants.length > 0 ? [{ phoneNormalized: { $in: variants } }] : []),
        { phone: parsed.data.phone },
      ],
    });
    const user = stripMongoId<UserProfile>(userDoc);

    if (!user) {
      return apiError(GENERIC_LOGIN_ERROR, 401);
    }

    if (user.role === 'admin') {
      if (!env.adminPhone || !env.adminPassword) {
        return apiError(GENERIC_LOGIN_ERROR, 401);
      }

      const envPhoneVariants = phoneDigitVariants(env.adminPhone);
      const matchesAdminPhone =
        variants.some((v) => envPhoneVariants.includes(v)) ||
        norm === normalizePhoneDigits(env.adminPhone);
      if (!matchesAdminPhone) {
        return apiError(GENERIC_LOGIN_ERROR, 401);
      }

      const adminSecret = await cols.authSecrets.findOne({ _id: '__admin_passcode__' });
      const matchesStoredHash = Boolean(
        adminSecret?.hash && verifyPasswordHash(parsed.data.password, adminSecret.hash)
      );
      const matchesEnvPass = timingSafeTextEqual(parsed.data.password, env.adminPassword);

      if (!matchesEnvPass) {
        return apiError(GENERIC_LOGIN_ERROR, 401);
      }

      // Keep the stored scrypt hash synced if ADMIN_PASSWORD changed cleanly while warm.
      if (!matchesStoredHash && matchesEnvPass) {
        await cols.authSecrets.updateOne(
          { _id: '__admin_passcode__' },
          { $set: { hash: hashPassword(env.adminPassword), updatedAt: new Date().toISOString() } },
          { upsert: true }
        );
      }
    } else {
      const secretDoc = await cols.authSecrets.findOne({ _id: user.id });
      if (!secretDoc?.hash || !verifyPasswordHash(parsed.data.password, secretDoc.hash)) {
        return apiError(GENERIC_LOGIN_ERROR, 401);
      }
    }

    if (user.isBlocked) {
      return apiError('Your account is blocked. Please contact the shop owner.', 403);
    }

    const token = await createSessionTokenForUser(user);
    const res = apiOk({ user: sanitizeUserProfile(user) }, 'Signed in.');
    setSessionCookie(res, token);
    res.headers.set('Cache-Control', 'no-store, no-cache, must-revalidate');
    return res;
  } catch (err) {
    return handleRouteError(err);
  }
}
