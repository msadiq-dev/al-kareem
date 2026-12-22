import { apiOk, handleRouteError } from '../../../lib/apiResponse';
import { requireAuth } from '../../../lib/auth';
import { sanitizeNotificationForCustomer } from '../../../lib/customerStore';
import { collections, requireDb, stripMongoIds } from '../../../lib/db';
import type { InAppNotification } from '../../../types/store';

export async function GET(req: Request) {
  try {
    const auth = await requireAuth(req);
    if (!auth.ok) return auth.response;

    const db = await requireDb();
    const docs = await collections(db)
      .notifications.find({ userId: auth.user.id })
      .sort({ createdAt: -1 })
      .limit(100)
      .toArray();

    const list = stripMongoIds<InAppNotification>(docs).map(sanitizeNotificationForCustomer);
    return apiOk(list);
  } catch (err) {
    return handleRouteError(err);
  }
}
