import { apiOk, handleRouteError } from '../../../../lib/apiResponse';
import { requireAdmin } from '../../../../lib/auth';

export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  try {
    const auth = await requireAdmin(req);
    if (auth.response) return auth.response;

    return apiOk(
      {
        owner: {
          id: auth.user.id,
          name: auth.user.name,
          phone: auth.user.phone,
          role: auth.user.role,
        },
      },
      'Admin access verified.'
    );
  } catch (err) {
    return handleRouteError(err);
  }
}
