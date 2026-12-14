import type { NextConfig } from 'next';
const config: NextConfig = {
  ...(process.env.DEPLOYMENT_ENV === 'local' &&
  process.env.RAUI_ADMIN_DEMO_ORIGIN
    ? { devIndicators: false as const }
    : {}),
  poweredByHeader: false,
  async redirects() {
    return [
      {
        source: '/kupit-kvartiru/moskva',
        destination: '/moskva/kupit-kvartiru',
        permanent: true,
      },
      {
        source: '/snyat-kvartiru/moskva',
        destination: '/moskva/snyat-kvartiru',
        permanent: true,
      },
      {
        source: '/snyat-kvartiru/moskva/moskva-gorodskoy-okrug/moskva',
        destination: '/moskva/snyat-kvartiru',
        permanent: true,
      },
      {
        source: '/region/moskva/moskva-gorodskoy-okrug/moskva',
        destination: '/region/moskva',
        permanent: true,
      },
    ];
  },
  async headers() {
    return [
      {
        source: '/:path*',
        headers: [
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'X-Frame-Options', value: 'DENY' },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
          {
            key: 'Permissions-Policy',
            value: 'camera=(), microphone=(), geolocation=(self)',
          },
          ...(process.env.DEPLOYMENT_ENV === 'production'
            ? [
                {
                  key: 'Strict-Transport-Security',
                  value: 'max-age=31536000; includeSubDomains',
                },
              ]
            : []),
        ],
      },
    ];
  },
  htmlLimitedBots: /.*/, // Resolve listing eligibility/metadata before streaming headers.
  transpilePackages: ['@raui/ui', '@raui/types'],
  experimental: { cpus: 2 },
};
export default config;
