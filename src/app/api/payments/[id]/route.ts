import { apiError, apiOk, handleRouteError } from '../../../../lib/apiResponse';
import { requireAuth } from '../../../../lib/auth';
import { sanitizePaymentForCustomer } from '../../../../lib/customerLogic';
import { collections, requireDb, stripMongoId } from '../../../../lib/db';
import type { KistPayment } from '../../../../types/store';

export async function GET(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const auth = await requireAuth(req);
    if (!auth.ok) return auth.response;

    const { id } = await context.params;
    const paymentId = (id || '').trim();
    if (!paymentId) {
      return apiError('Payment identifier is required.', 400);
    }

    const db = await requireDb();
    const doc = await collections(db).payments.findOne({
      _id: paymentId,
      customerId: auth.user.id,
    });
    const found = stripMongoId<KistPayment>(doc);
    if (!found) {
      return apiError('Payment not found.', 404);
    }

    return apiOk(sanitizePaymentForCustomer(found));
  } catch (err) {
    return handleRouteError(err);
  }
}
