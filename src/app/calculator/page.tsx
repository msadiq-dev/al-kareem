import type { Metadata } from 'next';
import { ProductDetailClient } from '../../components/ProductDetailClient';
import { getServerAuthState } from '../../lib/auth';
import { getPublicStorefrontData } from '../../lib/publicStore';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Live Kist Calculator | AL-Kareem',
  description:
    'Calculate exact advance, markup, monthly kist, and total payable across all AL-Kareem products.',
};

export default async function CalculatorPage() {
  const [{ settings, categories, products }, auth] = await Promise.all([
    getPublicStorefrontData(),
    getServerAuthState(),
  ]);

  return (
    <ProductDetailClient
      initialProduct={products[0] || null}
      allProducts={products}
      categories={categories}
      settings={settings}
      activeRoute="calculator"
      userRole={auth.status === 'authenticated' ? auth.user.role : null}
    />
  );
}
