import { z } from 'zod';
import { apiError, apiOk, handleRouteError } from '../../../../lib/apiResponse';
import { requireAuth, sanitizeUserProfile } from '../../../../lib/auth';
import { isValidCnic13Digits } from '../../../../lib/customerLogic';
import { collections, requireDb, stripMongoId } from '../../../../lib/db';
import type { UserProfile } from '../../../../types/store';

export async function PUT(req: Request) {
  try {
    const auth = await requireAuth(req);
    if (!auth.ok) return auth.response;

    const rawBody = await req.json();
    const schema = z
      .object({
        name: z.string().trim().min(2).max(80),
        fatherName: z.string().trim().max(80).optional(),
        cnic: z.string().trim().max(20).optional(),
        address: z.string().trim().max(200).optional(),
        city: z.string().trim().max(50).optional(),
        occupation: z.string().trim().max(80).optional(),
        monthlyIncome: z.number().min(0).max(50_000_000).optional(),
      })
      .strict();

    const parsed = schema.safeParse(rawBody);
    if (!parsed.success) {
      return apiError(parsed.error.issues[0]?.message || 'Invalid profile details.', 400);
    }

    if (parsed.data.cnic && parsed.data.cnic.trim() !== '' && !isValidCnic13Digits(parsed.data.cnic)) {
      return apiError('CNIC must contain exactly 13 digits.', 400);
    }

    const update: Partial<UserProfile> = { name: parsed.data.name };
    if (parsed.data.fatherName !== undefined) update.fatherName = parsed.data.fatherName;
    if (parsed.data.cnic !== undefined) update.cnic = parsed.data.cnic;
    if (parsed.data.address !== undefined) update.address = parsed.data.address;
    if (parsed.data.city !== undefined) update.city = parsed.data.city;
    if (parsed.data.occupation !== undefined) update.occupation = parsed.data.occupation;
    if (parsed.data.monthlyIncome !== undefined) update.monthlyIncome = Math.round(parsed.data.monthlyIncome);

    const db = await requireDb();
    const updatedDoc = await collections(db).users.findOneAndUpdate(
      { _id: auth.user.id },
      { $set: update },
      { returnDocument: 'after' }
    );
    const user = stripMongoId<UserProfile>(updatedDoc);
    if (!user) {
      return apiError('User not found.', 404);
    }

    return apiOk(sanitizeUserProfile(user), 'Profile saved.');
  } catch (err) {
    return handleRouteError(err);
  }
}
