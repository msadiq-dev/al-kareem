import { apiOk, handleRouteError } from '../../../../lib/apiResponse';
import { requireAuth } from '../../../../lib/auth';
import { getCustomerPortalData } from '../../../../lib/customerStore';

export async function GET(req: Request) {
  try {
    const auth = await requireAuth(req);
    if (!auth.ok) return auth.response;

    const bundle = await getCustomerPortalData(auth.user.id);
    return apiOk({
      user: auth.user,
      accounts: bundle.accounts,
      applications: bundle.applications,
      payments: bundle.payments,
      notifications: bundle.notifications,
      settings: bundle.settings,
    });
  } catch (err) {
    return handleRouteError(err);
  }
}
