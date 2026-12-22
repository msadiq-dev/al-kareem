import { apiOk, handleRouteError } from '../../../../../lib/apiResponse';
import { parsePaginationParams } from '../../../../../lib/adminNav';
import { getAdminAiPageData } from '../../../../../lib/adminOpsQueries';
import { requireAdmin } from '../../../../../lib/auth';
import { requireDb } from '../../../../../lib/db';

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

    const db = await requireDb();
    const data = await getAdminAiPageData(db, pagination);
    return apiOk(data);
  } catch (err) {
    return handleRouteError(err);
  }
}
