import { redirect } from 'next/navigation';
import { AdminLoginClient } from '../../../components/AdminLoginClient';
import { getServerAuthState } from '../../../lib/auth';
import { resolveOwnerPostLoginPath } from '../../../lib/publicNav';
import { getPublicStorefrontData } from '../../../lib/publicStore';

export const dynamic = 'force-dynamic';

export default async function AdminLoginPage({
  searchParams,
}: {
  searchParams: Promise<{ next?: string }>;
}) {
  const [auth, resolvedParams, publicStore] = await Promise.all([
    getServerAuthState(),
    searchParams,
    getPublicStorefrontData(),
  ]);

  const rawNext = typeof resolvedParams.next === 'string' ? resolvedParams.next : undefined;

  if (auth.status === 'authenticated' && auth.user.role === 'admin') {
    redirect(resolveOwnerPostLoginPath(rawNext));
  }

  return (
    <AdminLoginClient
      settings={publicStore.settings}
      nextPath={rawNext}
      dbUnavailable={auth.status === 'db_unavailable' || publicStore.dbUnavailable}
      isBlocked={auth.status === 'blocked'}
      isCustomerSession={auth.status === 'authenticated' && auth.user.role !== 'admin'}
    />
  );
}
