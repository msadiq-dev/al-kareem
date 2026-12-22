import { z } from 'zod';
import { apiError, apiOk, handleRouteError } from '../../../../lib/apiResponse';
import { requireAuth, sanitizeUserProfile } from '../../../../lib/auth';
import { collections, requireDb, stripMongoId } from '../../../../lib/db';
import type { UserProfile } from '../../../../types/store';

export async function PATCH(req: Request) {
  try {
    const auth = await requireAuth(req);
    if (!auth.ok) return auth.response;

    const rawBody = await req.json();
    const schema = z.object({ consent: z.boolean() }).strict();
    const parsed = schema.safeParse(rawBody);
    if (!parsed.success) {
      return apiError('Invalid consent payload.', 400);
    }

    const db = await requireDb();
    const updateOp = parsed.data.consent
      ? { $set: { aiDocCheckConsent: true, aiDocCheckConsentAt: new Date().toISOString() } }
      : { $set: { aiDocCheckConsent: false }, $unset: { aiDocCheckConsentAt: '' as const } };

    const updatedDoc = await collections(db).users.findOneAndUpdate(
      { _id: auth.user.id },
      updateOp,
      { returnDocument: 'after' }
    );
    const user = stripMongoId<UserProfile>(updatedDoc);
    if (!user) {
      return apiError('User not found.', 404);
    }

    return apiOk(sanitizeUserProfile(user));
  } catch (err) {
    return handleRouteError(err);
  }
}
