import type { Metadata } from 'next';
import { SupportClient } from '../../components/SupportClient';
import { getServerAuthState } from '../../lib/auth';
import { getPublicStorefrontData } from '../../lib/publicStore';

export const dynamic = 'force-dynamic';

export async function generateMetadata(): Promise<Metadata> {
  const { settings } = await getPublicStorefrontData();
  return {
    title: `Contact, FAQ & Privacy Policy | ${settings.shopName}`,
    description: `Showroom address, installment terms, frequently asked questions, and contact support for ${settings.shopName}.`,
  };
}

export default async function SupportPage() {
  const [{ settings }, auth] = await Promise.all([
    getPublicStorefrontData(),
    getServerAuthState(),
  ]);

  return (
    <SupportClient
      settings={settings}
      userRole={auth.status === 'authenticated' ? auth.user.role : null}
    />
  );
}
