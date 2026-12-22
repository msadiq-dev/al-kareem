import { apiOk, handleRouteError } from '../../../../lib/apiResponse';
import { parsePaginationParams } from '../../../../lib/adminNav';
import {
  getPaymentsPage,
  searchActiveAccountsForCash,
} from '../../../../lib/adminPaymentsQueries';
import { requireAdmin } from '../../../../lib/auth';
import { requireDb } from '../../../../lib/db';

export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  try {
    const auth = await requireAdmin(req);
    if (!auth.ok) return auth.response;

    const url = new URL(req.url);
    const db = await requireDb();

    if (url.searchParams.get('mode') === 'cash_accounts') {
      const accounts = await searchActiveAccountsForCash(db, url.searchParams.get('q') || '');
      return apiOk({ accounts });
    }

    const pagination = parsePaginationParams(
      url.searchParams.get('limit'),
      url.searchParams.get('page')
    );

    const data = await getPaymentsPage(
      db,
      {
        status: url.searchParams.get('status'),
        method: url.searchParams.get('method'),
        flag: url.searchParams.get('flag'),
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
