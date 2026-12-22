import type { MetadataRoute } from 'next';
import { env } from '../lib/env';

export default function robots(): MetadataRoute.Robots {
  const baseUrl = (env.siteUrl || '').replace(/\/$/, '');
  return {
    rules: [
      {
        userAgent: '*',
        allow: ['/', '/shop', '/product/', '/calculator', '/support', '/privacy', '/terms'],
        disallow: ['/admin', '/admin/', '/api/', '/account', '/forbidden'],
      },
    ],
    ...(baseUrl ? { sitemap: `${baseUrl}/sitemap.xml` } : {}),
  };
}
