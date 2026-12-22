import { apiOk, handleRouteError } from '../../../../lib/apiResponse';
import { parsePaginationParams } from '../../../../lib/adminNav';
import { getCustomersPage } from '../../../../lib/adminOpsQueries';
import { requireAdmin } from '../../../../lib/auth';
import { requireDb } from '../../../../lib/db';

export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  try {
    const auth = await requireAdmin(req);
    if (!auth.ok) return auth.response;

    const { searchParams } = new URL(req.url);
    const pagination = parsePaginationParams(
      searchParams.get('limit'),
      searchParams.get('page')
    );
    const q = searchParams.get('q') || '';
    const status = searchParams.get('status') || 'all';

    const db = await requireDb();
    const data = await getCustomersPage(db, { q, status }, pagination);
    return apiOk(data);
  } catch (err) {
    return handleRouteError(err);
  }
}
