import { z } from 'zod';
import { apiError, apiOk, handleRouteError } from '../../../../../lib/apiResponse';
import {
  executeAdminPaymentDecision,
  sanitizePaymentForAdmin,
} from '../../../../../lib/adminLogic';
import { createMongoAdminWorkflowStore } from '../../../../../lib/adminStore';
import { getPaymentDetailForOwner } from '../../../../../lib/adminPaymentsQueries';
import { requireAdmin } from '../../../../../lib/auth';
import { requireDb, withMongoTransaction } from '../../../../../lib/db';

export async function GET(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  try {
    const auth = await requireAdmin(req);
    if (!auth.ok) return auth.response;

    const { id } = await context.params;
    if (!id) return apiError('Payment ID is required.', 400);

    const db = await requireDb();
    const detail = await getPaymentDetailForOwner(db, id);
    if (!detail) {
      return apiError('Payment not found.', 404);
    }

    return apiOk(detail);
  } catch (err) {
    return handleRouteError(err);
  }
}

const decisionSchema = z
  .object({
    action: z.enum(['verify', 'reject', 'resume']),
    rejectReason: z.string().trim().max(400).optional(),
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
    if (!id) return apiError('Payment ID is required.', 400);

    const rawBody = await req.json();
    const parsed = decisionSchema.safeParse(rawBody);
    if (!parsed.success) {
      return apiError(
        parsed.error.issues[0]?.message || 'Invalid verification request.',
        400
      );
    }

    const db = await requireDb();
    const result = await withMongoTransaction(async (session) => {
      const store = createMongoAdminWorkflowStore(db, session);
      return executeAdminPaymentDecision(store, {
        paymentId: id,
        action: parsed.data.action,
        rejectReason: parsed.data.rejectReason,
        actorName: auth.user.name,
      });
    });

    return apiOk({
      payment: sanitizePaymentForAdmin(result.payment),
      account: result.account,
    });
  } catch (err) {
    return handleRouteError(err);
  }
}
