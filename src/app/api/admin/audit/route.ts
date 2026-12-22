import { parsePaginationParams } from '../../../../lib/adminNav';
import { getAuditLogsPage } from '../../../../lib/adminReports';
import { parseDateRange } from '../../../../lib/adminReportsPure';
import { apiOk, handleRouteError } from '../../../../lib/apiResponse';
import { requireAdmin } from '../../../../lib/auth';
import { requireDb } from '../../../../lib/db';

export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  try {
    const auth = await requireAdmin(req);
    if (!auth.ok) return auth.response;

    const url = new URL(req.url);
    const pagination = parsePaginationParams(
      url.searchParams.get('limit'),
      url.searchParams.get('page')
    );
    const range = parseDateRange(url.searchParams.get('from'), url.searchParams.get('to'));
    const action = url.searchParams.get('action') || undefined;
    const entity = url.searchParams.get('entity') || undefined;
    const q = url.searchParams.get('q') || undefined;

    const db = await requireDb();
    const data = await getAuditLogsPage(db, { action, entity, q, range }, pagination);

    return apiOk(data);
  } catch (err) {
    return handleRouteError(err);
  }
}
