import type { NextConfig } from 'next';

const isDev = process.env.NODE_ENV === 'development';
const isVercelProduction = process.env.VERCEL_ENV === 'production';

function getPreviewDevOrigins(): string[] {
  const hosts = new Set<string>([
    'ais-dev-r6gqklq3oqa4deuoexogbg-1059575642276.asia-southeast1.run.app',
    'ais-pre-r6gqklq3oqa4deuoexogbg-1059575642276.asia-southeast1.run.app',
    '*.asia-southeast1.run.app',
    '**.run.app',
    '127.0.0.1',
    'localhost',
  ]);

  for (const candidate of [process.env.APP_URL, process.env.NEXT_PUBLIC_APP_URL]) {
    if (!candidate) continue;
    try {
      const url = new URL(candidate);
      if (url.hostname) hosts.add(url.hostname);
    } catch {
      // Ignore malformed env URL
    }
  }

  return Array.from(hosts);
}

const contentSecurityPolicy = [
  "default-src 'self'",
  "base-uri 'self'",
  "object-src 'none'",
  ...(isVercelProduction ? ["frame-ancestors 'self'"] : []),
  "form-action 'self'",
  `script-src 'self' 'unsafe-inline'${isDev ? " 'unsafe-eval'" : ''}${
    !isVercelProduction ? ' https://cdn.jsdelivr.net' : ''
  }`,
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
  "font-src 'self' https://fonts.gstatic.com data:",
  "img-src 'self' https://res.cloudinary.com data: blob:",
  `connect-src 'self' https://api.cloudinary.com https://res.cloudinary.com${
    isDev ? ' ws: wss:' : ''
  }`,
].join('; ');

const securityHeaders = [
  {
    key: 'X-Content-Type-Options',
    value: 'nosniff',
  },
  ...(isVercelProduction
    ? [
        {
          key: 'X-Frame-Options',
          value: 'SAMEORIGIN',
        },
      ]
    : []),
  {
    key: 'Referrer-Policy',
    value: 'strict-origin-when-cross-origin',
  },
  {
    key: 'Permissions-Policy',
    value: 'camera=(), microphone=(self), geolocation=(), payment=(), usb=()',
  },
  {
    key: 'Content-Security-Policy',
    value: contentSecurityPolicy,
  },
];

const nextConfig: NextConfig = {
  ...(isDev ? { allowedDevOrigins: getPreviewDevOrigins() } : {}),
  experimental: {
    turbopackFileSystemCacheForDev: false,
  },
  devIndicators: false,
  images: {
    unoptimized: true,
    remotePatterns: [
      {
        protocol: 'https',
        hostname: 'res.cloudinary.com',
        pathname: '/**',
      },
    ],
  },
  async headers() {
    return [
      {
        source: '/(.*)',
        headers: securityHeaders,
      },
    ];
  },
  async rewrites() {
    return [
      {
        source: '/src/assets/:path*',
        destination: '/assets/:path*',
      },
      {
        source: '/favicon.ico',
        destination: '/favicon.svg',
      },
    ];
  },
};

export default nextConfig;
