import React from 'react';
import Link from 'next/link';
import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { AlertTriangle, ShieldAlert } from 'lucide-react';
import { AdminLayoutShell } from '../../components/AdminLayoutShell';
import { getServerAuthState } from '../../lib/auth';
import { collections, requireDb } from '../../lib/db';
import { resolveOwnerPostLoginPath } from '../../lib/publicNav';
import type { ShopSettings } from '../../types/store';

export const dynamic = 'force-dynamic';

export default async function AdminLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const reqHeaders = await headers();
  const currentAdminPath = reqHeaders.get('x-alsadie-admin-path') || '';
  if (
    currentAdminPath === '/admin/login' ||
    currentAdminPath.startsWith('/admin/login?') ||
    currentAdminPath.startsWith('/admin/login/')
  ) {
    return <>{children}</>;
  }

  const auth = await getServerAuthState();

  if (auth.status === 'db_unavailable') {
    return (
      <main className="main-content">
        <section className="container page-section stack-md">
          <div className="card stack-sm" role="alert">
            <div className="row-wrap">
              <AlertTriangle size={22} className="text-danger" />
              <h1 className="page-title">Service Temporarily Busy</h1>
            </div>
            <p className="text-sm text-muted">
              Service is busy, please try again in a minute.
            </p>
            <div className="row-wrap">
              <Link href="/" className="btn btn-outline btn-sm">
                Back to Storefront
              </Link>
            </div>
          </div>
        </section>
      </main>
    );
  }

  if (auth.status === 'blocked') {
    return (
      <main className="main-content">
        <section className="container page-section stack-md">
          <div className="card stack-sm" role="alert">
            <div className="row-wrap">
              <ShieldAlert size={20} className="text-danger" />
              <h1 className="page-title">Account Blocked</h1>
            </div>
            <p className="text-sm text-muted">
              Your account is blocked. Please contact the shop owner.
            </p>
            <Link href="/" className="btn btn-outline btn-sm">
              Back to Storefront
            </Link>
          </div>
        </section>
      </main>
    );
  }

  if (auth.status !== 'authenticated') {
    const safeTarget = resolveOwnerPostLoginPath(currentAdminPath || '/admin');
    redirect(`/admin/login?next=${encodeURIComponent(safeTarget)}`);
  }

  if (auth.user.role !== 'admin') {
    redirect('/forbidden');
  }

  // Indexed countDocuments queries only — zero collection documents loaded into memory.
  let applicationsCount = 0;
  let paymentsCount = 0;
  let overdueCount = 0;
  let messagesCount = 0;
  let shopName = 'AL-Kareem';
  let dbSettings: Partial<ShopSettings> = { shopName: 'AL-Kareem' };

  try {
    const db = await requireDb();
    const cols = collections(db);

    const [appCount, payCount, overdueAccCount, unreadMsgCount, settingsDoc] = await Promise.all([
      cols.applications.countDocuments({ status: { $in: ['Pending', 'Under Review'] } }),
      cols.payments.countDocuments({ status: 'Pending Verification' }),
      cols.accounts.countDocuments({ status: 'Active', 'kists.status': 'Overdue' }),
      cols.inbox.countDocuments({ isSpam: false, isRead: false }),
      cols.settings.findOne({ _id: 'shop' }, { projection: { shopName: 1 } }),
    ]);

    applicationsCount = appCount;
    paymentsCount = payCount;
    overdueCount = overdueAccCount;
    messagesCount = unreadMsgCount;
    if (settingsDoc) {
      shopName = String(settingsDoc.shopName || 'AL-Kareem');
      dbSettings = { ...dbSettings, shopName };
    }
  } catch {
    // Keep safe zero badge fallback if a transient count query fails
  }

  return (
    <AdminLayoutShell
      owner={auth.user}
      settings={dbSettings as ShopSettings}
      counts={{
        applications: applicationsCount,
        payments: paymentsCount,
        overdue: overdueCount,
        messages: messagesCount,
      }}
    >
      {children}
    </AdminLayoutShell>
  );
}
