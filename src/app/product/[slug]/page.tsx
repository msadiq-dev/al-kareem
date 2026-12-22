import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { ProductDetailClient } from '../../../components/ProductDetailClient';
import { getServerAuthState } from '../../../lib/auth';
import { formatRs } from '../../../lib/installment';
import { getPublicProductBySlug } from '../../../lib/publicStore';

export const dynamic = 'force-dynamic';

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const { product, settings } = await getPublicProductBySlug(decodeURIComponent(slug));
  if (!product) {
    return {
      title: `Product Not Found | ${settings.shopName}`,
      description: `Browse products and monthly installment plans at ${settings.shopName}.`,
    };
  }
  const title =
    product.seoTitle ||
    `${product.name} (${formatRs(product.cashPrice)}) — Kist Plan | ${settings.shopName}`;
  const description =
    product.seoDescription ||
    `${product.shortDescription} Calculate monthly installments and apply online at ${settings.shopName}.`;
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

export default async function ProductDetailPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const [{ product, allProducts, categories, settings }, auth] = await Promise.all([
    getPublicProductBySlug(decodeURIComponent(slug)),
    getServerAuthState(),
  ]);

  if (!product) {
    notFound();
  }

  return (
    <ProductDetailClient
      initialProduct={product}
      allProducts={allProducts}
      categories={categories}
      settings={settings}
      activeRoute="shop"
      userRole={auth.status === 'authenticated' ? auth.user.role : null}
    />
  );
}
