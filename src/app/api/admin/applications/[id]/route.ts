import { z } from 'zod';
import { apiError, apiOk, handleRouteError } from '../../../../../lib/apiResponse';
import {
  executeAdminApplicationDecision,
  sanitizeApplicationForAdmin,
  sanitizePaymentForAdmin,
} from '../../../../../lib/adminLogic';
import { createMongoAdminWorkflowStore } from '../../../../../lib/adminStore';
import { getApplicationDetailForOwner } from '../../../../../lib/adminWorkflowQueries';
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
    if (!id) return apiError('Application ID is required.', 400);

    const db = await requireDb();
    const detail = await getApplicationDetailForOwner(db, id);
    if (!detail) {
      return apiError('Application not found.', 404);
    }

    return apiOk(detail);
  } catch (err) {
    return handleRouteError(err);
  }
}

const appDecisionSchema = z
  .object({
    action: z.enum(['approve', 'reject', 'deliver', 'under_review']),
    remarks: z.string().trim().max(500).optional(),
    finalAdvance: z.number().finite().min(0).optional(),
    finalMonths: z.number().int().min(1).max(36).optional(),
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
    if (!id) return apiError('Application ID is required.', 400);

    const rawBody = await req.json();
    const parsed = appDecisionSchema.safeParse(rawBody);
    if (!parsed.success) {
      return apiError(
        parsed.error.issues[0]?.message || 'Invalid application action payload.',
        400
      );
    }

    const db = await requireDb();
    const result = await withMongoTransaction(async (session) => {
      const store = createMongoAdminWorkflowStore(db, session);
      return executeAdminApplicationDecision(store, {
        applicationId: id,
        action: parsed.data.action,
        remarks: parsed.data.remarks,
        finalAdvance: parsed.data.finalAdvance,
        finalMonths: parsed.data.finalMonths,
        actorName: auth.user.name,
      });
    });

    return apiOk({
      application: sanitizeApplicationForAdmin(result.application),
      ...(result.account ? { account: result.account } : {}),
      ...(result.advancePayment
        ? { advancePayment: sanitizePaymentForAdmin(result.advancePayment) }
        : {}),
      ...(typeof result.stockDecremented === 'boolean'
        ? { stockDecremented: result.stockDecremented }
        : {}),
    });
  } catch (err) {
    return handleRouteError(err);
  }
}
