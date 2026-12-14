import type { MetadataRoute } from 'next';
import { site } from '../lib/server';
export default function robots(): MetadataRoute.Robots {
  return {
    rules: {
      userAgent: '*',
      allow: [
        '/',
        '/api/v1/media/*/thumb$',
        '/api/v1/media/*/small$',
        '/api/v1/media/*/large$',
        '/api/v1/media/*/avif$',
        '/api/v1/search/professionals/*/image/*',
      ],
      disallow: [
        '/account',
        '/admin',
        '/cart',
        '/basket',
        '/support/status',
        '/api/',
        '/v1/',
        '/api/v1/media/active-edit/',
        '/search?*',
        '/search/?*',
      ],
    },
    sitemap: site + '/sitemap.xml',
  };
}
