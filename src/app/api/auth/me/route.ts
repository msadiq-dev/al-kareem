import { apiError, apiOk, handleRouteError } from '../../../../lib/apiResponse';
import { clearSessionCookie, resolveSessionState } from '../../../../lib/auth';

export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  try {
    const state = await resolveSessionState(req);
    if (state.status === 'blocked') {
      const res = apiError('Your account is blocked. Please contact the shop owner.', 403, { user: null });
      clearSessionCookie(res);
      res.headers.set('Cache-Control', 'no-store, no-cache, must-revalidate');
      return res;
    }
    const res = apiOk({ user: state.user });
    res.headers.set('Cache-Control', 'no-store, no-cache, must-revalidate');
    return res;
  } catch (err) {
    return handleRouteError(err);
  }
}
