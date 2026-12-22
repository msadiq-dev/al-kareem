import { apiOk, handleRouteError } from '../../../../lib/apiResponse';
import { parsePaginationParams } from '../../../../lib/adminNav';
import { getApplicationsPage } from '../../../../lib/adminWorkflowQueries';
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

    const db = await requireDb();
    const data = await getApplicationsPage(
      db,
      {
        status: url.searchParams.get('status'),
        q: url.searchParams.get('q'),
        from: url.searchParams.get('from'),
        to: url.searchParams.get('to'),
      },
      pagination
    );

    return apiOk(data);
  } catch (err) {
    return handleRouteError(err);
  }
}
