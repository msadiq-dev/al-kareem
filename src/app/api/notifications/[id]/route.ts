import { apiError, apiOk, handleRouteError } from '../../../../lib/apiResponse';
import { requireAuth } from '../../../../lib/auth';
import { sanitizeNotificationForCustomer } from '../../../../lib/customerStore';
import { collections, requireDb, stripMongoId } from '../../../../lib/db';
import type { InAppNotification } from '../../../../types/store';

export async function PATCH(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const auth = await requireAuth(req);
    if (!auth.ok) return auth.response;

    const { id } = await context.params;
    const notifId = (id || '').trim();
    if (!notifId) {
      return apiError('Notification identifier is required.', 400);
    }

    const db = await requireDb();
    const cols = collections(db);

    if (notifId === 'mark-all-read') {
      await cols.notifications.updateMany(
        { userId: auth.user.id, isRead: false },
        { $set: { isRead: true } }
      );
      return apiOk({ markedAll: true });
    }

    // Strict ownership filter: a user can only mark their own notification as read
    const updatedDoc = await cols.notifications.findOneAndUpdate(
      { _id: notifId, userId: auth.user.id },
      { $set: { isRead: true } },
      { returnDocument: 'after' }
    );
    const updated = stripMongoId<InAppNotification>(updatedDoc);
    if (!updated) {
      return apiError('Notification not found.', 404);
    }

    return apiOk(sanitizeNotificationForCustomer(updated));
  } catch (err) {
    return handleRouteError(err);
  }
}
