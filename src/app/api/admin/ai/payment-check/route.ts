import { z } from 'zod';
import { runAdvisoryPaymentCheck } from '../../../../../lib/ai/aiStore';
import { apiError, apiOk, handleRouteError } from '../../../../../lib/apiResponse';
import { requireAdmin } from '../../../../../lib/auth';
import { requireDb } from '../../../../../lib/db';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

const requestSchema = z
  .object({
    paymentId: z.string().trim().min(1),
  })
  .strict();

export async function POST(req: Request) {
  try {
    const auth = await requireAdmin(req);
    if (!auth.ok) return auth.response;

    const body = await req.json();
    const parsed = requestSchema.safeParse(body);
    if (!parsed.success) {
      return apiError('paymentId required.', 400);
    }

    const db = await requireDb();
    const result = await runAdvisoryPaymentCheck(db, parsed.data.paymentId);
    if (result.ok === false) {
      return apiError(result.error, result.statusCode);
    }
    return apiOk(result.data);
  } catch (err) {
    return handleRouteError(err);
  }
}
