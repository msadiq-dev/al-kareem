import type { Metadata } from 'next';
import { PublicStorefrontClient } from '../../components/PublicStorefrontClient';
import { getServerAuthState } from '../../lib/auth';
import { getPublicStorefrontData } from '../../lib/publicStore';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Shop Catalogue — Electronics, Bikes & Appliances | AL-Kareem',
  description:
    'Browse freezers, bikes, air conditioners, mobile phones, and appliances available on cash and easy monthly installments.',
};

export default async function ShopPage() {
  const [{ settings, categories, products, dbUnavailable }, auth] = await Promise.all([
    getPublicStorefrontData(),
    getServerAuthState(),
  ]);

  return (
    <PublicStorefrontClient
      settings={settings}
      categories={categories}
      products={products}
      userRole={auth.status === 'authenticated' ? auth.user.role : null}
      dbUnavailable={dbUnavailable}
    />
  );
}
