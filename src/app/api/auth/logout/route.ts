import { apiOk } from '../../../../lib/apiResponse';
import { clearSessionCookie } from '../../../../lib/auth';

export const dynamic = 'force-dynamic';

export async function POST() {
  const res = apiOk(null, 'Signed out.');
  clearSessionCookie(res);
  return res;
}
