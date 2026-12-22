import { apiError, apiOk, handleRouteError } from '../../../../lib/apiResponse';
import { requireAuth } from '../../../../lib/auth';
import { sanitizeApplicationForCustomer } from '../../../../lib/customerLogic';
import { collections, requireDb, stripMongoId } from '../../../../lib/db';
import type { InstallmentApplication } from '../../../../types/store';

export async function GET(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const auth = await requireAuth(req);
    if (!auth.ok) return auth.response;

    const { id } = await context.params;
    const appId = (id || '').trim();
    if (!appId) {
      return apiError('Application identifier is required.', 400);
    }

    const db = await requireDb();
    const doc = await collections(db).applications.findOne({
      _id: appId,
      customerId: auth.user.id,
    });
    const found = stripMongoId<InstallmentApplication>(doc);
    if (!found) {
      return apiError('Application not found.', 404);
    }

    return apiOk(sanitizeApplicationForCustomer(found));
  } catch (err) {
    return handleRouteError(err);
  }
}
