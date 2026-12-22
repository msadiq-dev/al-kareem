import { apiOk, handleRouteError } from '../../../../../lib/apiResponse';
import { getSessionUser } from '../../../../../lib/auth';
import { collections, requireDb } from '../../../../../lib/db';

export const dynamic = 'force-dynamic';

export async function DELETE(req: Request) {
  try {
    const db = await requireDb();
    const url = new URL(req.url);
    const sessionId = String(url.searchParams.get('sessionId') || 'default').slice(0, 100);
    const sessionUser = await getSessionUser(req);
    const filter = sessionUser
      ? { _id: sessionId, $or: [{ userId: sessionUser.id }, { userId: { $exists: false } }] }
      : { _id: sessionId, userId: { $exists: false } };

    await collections(db).chatSessions.deleteOne(filter);
    return apiOk({ deleted: true });
  } catch (err) {
    return handleRouteError(err);
  }
}
