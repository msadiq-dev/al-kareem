import { apiOk, handleRouteError } from '../../../../lib/apiResponse';
import { parsePaginationParams } from '../../../../lib/adminNav';
import { getInboxPage } from '../../../../lib/adminOpsQueries';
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
    const rawType = searchParams.get('type');
    const type: 'message' | 'cash_order' =
      rawType === 'cash_order' ? 'cash_order' : 'message';
    const filter = searchParams.get('filter') || 'all';
    const q = searchParams.get('q') || '';

    const db = await requireDb();
    const data = await getInboxPage(db, { type, filter, q }, pagination);
    return apiOk(data);
  } catch (err) {
    return handleRouteError(err);
  }
}
