import crypto from 'node:crypto';
import { apiError, apiOk, handleRouteError } from '../../../../lib/apiResponse';
import { runDailyOverdueJob } from '../../../../lib/dailyJob';
import { requireDb } from '../../../../lib/db';
import { env } from '../../../../lib/env';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

function verifyBearerSecret(authHeader: string | null, expectedSecret: string): boolean {
  if (!authHeader || !expectedSecret) return false;
  const expectedHeader = `Bearer ${expectedSecret}`;
  const a = Buffer.from(authHeader);
  const b = Buffer.from(expectedHeader);
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export async function GET(req: Request) {
  try {
    const cronSecret = env.cronSecret || process.env.CRON_SECRET || '';
    if (!cronSecret) {
      return apiError('CRON_SECRET is not configured on the server.', 503);
    }
    const authHeader = req.headers.get('authorization');
    if (!verifyBearerSecret(authHeader, cronSecret)) {
      return apiError('Unauthorized cron request.', 401);
    }

    const db = await requireDb();
    const data = await runDailyOverdueJob(db, 'Vercel Cron');
    return apiOk(data);
  } catch (err) {
    return handleRouteError(err);
  }
}
