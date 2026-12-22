import { z } from 'zod';
import { apiError, apiOk, handleRouteError } from '../../../../../lib/apiResponse';
import {
  executeAdminCashPayment,
  sanitizePaymentForAdmin,
} from '../../../../../lib/adminLogic';
import { createMongoAdminWorkflowStore } from '../../../../../lib/adminStore';
import { requireAdmin } from '../../../../../lib/auth';
import { requireDb, withMongoTransaction } from '../../../../../lib/db';

const cashSchema = z
  .object({
    accountId: z.string().trim().min(1),
    amount: z.number().int().positive(),
    paidOn: z.string().trim().max(40).optional(),
    note: z.string().trim().max(240).optional(),
  })
  .strict();

export async function POST(req: Request) {
  try {
    const auth = await requireAdmin(req);
    if (!auth.ok) return auth.response;

    const rawBody = await req.json();
    const parsed = cashSchema.safeParse(rawBody);
    if (!parsed.success) {
      return apiError(
        parsed.error.issues[0]?.message || 'Invalid cash payment fields.',
        400
      );
    }

    const db = await requireDb();
    const result = await withMongoTransaction(async (session) => {
      const store = createMongoAdminWorkflowStore(db, session);
      return executeAdminCashPayment(store, {
        accountId: parsed.data.accountId,
        amount: parsed.data.amount,
        paidOn: parsed.data.paidOn,
        note: parsed.data.note,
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
