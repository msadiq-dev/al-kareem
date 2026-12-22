import { redirect } from 'next/navigation';
import { AccountAuthShell } from '../../components/AccountAuthShell';
import { getServerAuthState } from '../../lib/auth';
import { getCustomerPortalData, resolveApplyIntent } from '../../lib/customerStore';
import { resolveOwnerPostLoginPath, sanitizeAdminNextPath } from '../../lib/publicNav';
import { getPublicStorefrontData } from '../../lib/publicStore';

export const dynamic = 'force-dynamic';

export default async function AccountPage({
  searchParams,
}: {
  searchParams: Promise<{
    next?: string;
    apply?: string;
    months?: string;
    advance?: string;
  }>;
}) {
  const resolvedParams = await searchParams;
  const legacyAdminNext = sanitizeAdminNextPath(resolvedParams.next);
  if (legacyAdminNext) {
    const safeTarget = resolveOwnerPostLoginPath(legacyAdminNext);
    redirect(
      safeTarget === '/admin'
        ? '/admin/login'
        : `/admin/login?next=${encodeURIComponent(safeTarget)}`
    );
  }

  const auth = await getServerAuthState();

  if (auth.status === 'authenticated' && auth.user.role === 'customer') {
    const portal = await getCustomerPortalData(auth.user.id);
    const applyIntent = resolveApplyIntent({
      applySlug: typeof resolvedParams.apply === 'string' ? resolvedParams.apply : undefined,
      monthsParam: typeof resolvedParams.months === 'string' ? resolvedParams.months : undefined,
      advanceParam:
        typeof resolvedParams.advance === 'string' ? resolvedParams.advance : undefined,
      products: portal.products,
      categories: portal.categories,
      settings: portal.settings,
    });

    return (
      <AccountAuthShell
        initialUser={auth.user}
        isBlocked={false}
        dbUnavailable={portal.dbUnavailable}
        nextPath={typeof resolvedParams.next === 'string' ? resolvedParams.next : undefined}
        settings={portal.settings}
        initialAccounts={portal.accounts}
        initialApplications={portal.applications}
        initialPayments={portal.payments}
        initialNotifications={portal.notifications}
        initialApplyIntent={applyIntent}
      />
    );
  }

  const publicStore = await getPublicStorefrontData();

  return (
    <AccountAuthShell
      initialUser={auth.status === 'authenticated' ? auth.user : null}
      isBlocked={auth.status === 'blocked'}
      dbUnavailable={auth.status === 'db_unavailable' || publicStore.dbUnavailable}
      nextPath={typeof resolvedParams.next === 'string' ? resolvedParams.next : undefined}
      settings={publicStore.settings}
    />
  );
}
