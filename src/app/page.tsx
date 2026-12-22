import type { Metadata } from 'next';
import { PublicStorefrontClient } from '../components/PublicStorefrontClient';
import { getServerAuthState } from '../lib/auth';
import { getPublicStorefrontData } from '../lib/publicStore';

export const dynamic = 'force-dynamic';

export async function generateMetadata(): Promise<Metadata> {
  const { settings } = await getPublicStorefrontData();
  const title = `${settings.shopName} — Electronics, Bikes & Easy Installment Store`;
  const description = `Shop refrigerators, bikes, split ACs, smartphones, and home appliances on cash or monthly kist plans at ${settings.shopName}, ${settings.address}.`;
  return {
    title,
    description,
    openGraph: {
      title,
      description,
      type: 'website',
    },
  };
}

export default async function HomePage() {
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
