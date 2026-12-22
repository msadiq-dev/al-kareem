import { apiOk, handleRouteError } from '../../../../../lib/apiResponse';
import { requireAdmin } from '../../../../../lib/auth';
import { runDailyOverdueJob } from '../../../../../lib/dailyJob';
import { requireDb } from '../../../../../lib/db';

export async function POST(req: Request) {
  try {
    const auth = await requireAdmin(req);
    if (!auth.ok) return auth.response;

    const db = await requireDb();
    const data = await runDailyOverdueJob(db, auth.user.name);
    return apiOk(data);
  } catch (err) {
    return handleRouteError(err);
  }
}
