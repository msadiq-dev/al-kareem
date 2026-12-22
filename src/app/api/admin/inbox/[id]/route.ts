import { z } from 'zod';
import { apiError, apiOk, handleRouteError } from '../../../../../lib/apiResponse';
import { requireAdmin } from '../../../../../lib/auth';
import { collections, requireDb, stripMongoId } from '../../../../../lib/db';
import type { InboxMessage } from '../../../../../types/store';

const inboxSchema = z
  .object({
    isRead: z.boolean().optional(),
    isSpam: z.boolean().optional(),
  })
  .strict();

export async function PATCH(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const auth = await requireAdmin(req);
    if (!auth.ok) return auth.response;

    const { id } = await context.params;
    if (!id) return apiError('Inbox item ID is required.', 400);

    const rawBody = await req.json();
    const parsed = inboxSchema.safeParse(rawBody);
    if (!parsed.success) {
      return apiError('Invalid inbox update.', 400);
    }

    const db = await requireDb();
    const update: Partial<InboxMessage> = {};
    if (typeof parsed.data.isRead === 'boolean') update.isRead = parsed.data.isRead;
    if (typeof parsed.data.isSpam === 'boolean') update.isSpam = parsed.data.isSpam;

    const updated = await collections(db).inbox.findOneAndUpdate(
      { _id: id },
      { $set: update },
      { returnDocument: 'after' }
    );
    const msg = stripMongoId<InboxMessage>(updated);
    if (!msg) {
      return apiError('Inbox item not found.', 404);
    }
    return apiOk(msg);
  } catch (err) {
    return handleRouteError(err);
  }
}
