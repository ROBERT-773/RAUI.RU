import { afterEach, expect, test, vi } from 'vitest';
import robots from '../app/robots';
import { GET as index } from '../app/sitemap.xml/route';
import { GET as shard } from '../app/sitemaps/[cursor]/route';
import { dealGuidePath, dealGuides } from './deal-guides';
import { archiveArticles, regionGuides } from './editorial';
import { site } from './server';
import { sitemapIndex, sitemapPage, sitemapPageSize } from './sitemap';

vi.mock('next/headers', () => ({ headers: async () => new Headers() }));
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

test('retired hotel sitemap returns 404 without a backend lookup', async () => {
  const fetcher = vi.fn();
  vi.stubGlobal('fetch', fetcher);
  const response = await shard(new Request(site + '/sitemaps/hotels.xml'), {
    params: Promise.resolve({ cursor: 'hotels.xml' }),
  });
  expect(response.status).toBe(404);
  expect(fetcher).not.toHaveBeenCalled();
});

test('robots allows public pages and media, excluding private routes and search parameters', () => {
  const { rules, sitemap } = robots();
  expect(sitemap).toBe(site + '/sitemap.xml');
  expect(rules).toEqual({
    userAgent: '*',
    allow: [
      '/',
      '/api/v1/media/*/thumb$',
      '/api/v1/media/*/small$',
      '/api/v1/media/*/large$',
      '/api/v1/media/*/avif$',
      '/api/v1/search/professionals/*/image/*',
    ],
    disallow: expect.arrayContaining([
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
    ]),
  });
});

async function locations(response: Response) {
  expect(response.status).toBe(200);
  expect(response.headers.get('content-type')).toContain('application/xml');
  const xml = new DOMParser().parseFromString(
    await response.text(),
    'application/xml',
  );
  expect(xml.querySelector('parsererror')).toBeNull();
  return [...xml.querySelectorAll('loc')].map((loc) => {
    const url = new URL(loc.textContent!);
    expect(url.origin).toBe(site);
    expect(url.search + url.hash).toBe('');
    return url.pathname;
  });
}

const first = '00000001-1111-4111-8111-1111111111ab';
const second = '00000002-1111-4111-8111-1111111111cd';
const published_at = '2026-12-01T10:00:00Z';

test('the XML index reaches every public section and both cursor scopes exactly once', async () => {
  vi.stubEnv('API_INTERNAL_URL', 'http://127.0.0.1:3001');
  vi.stubEnv('DEPLOYMENT_ENV', 'development');
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      const { pathname, searchParams } = new URL(url);
      switch (pathname) {
        case '/v1/search/sitemap/partitions':
          return Response.json({
            pageSize: sitemapPageSize,
            cursors: [null, first],
            hasCountryside: true,
          });
        case '/v1/search/sitemap':
          return Response.json([
            {
              id:
                searchParams.get('after') === first
                  ? second
                  : first.toUpperCase(),
              published_at,
            },
          ]);
        case '/v1/search/region-counts':
          return Response.json({
            totals: { sale: 1, longRent: 1 },
            items: [
              {
                code: 'moscow',
                count: 2,
                apartmentsForSale: 1,
                apartmentsForRent: 1,
              },
            ],
          });
        case '/v1/search':
          return Response.json({ items: [] });
        case '/v1/search/countryside/inventory':
          return Response.json({ paths: ['/'] });
        default:
          throw new Error('Unexpected request: ' + pathname);
      }
    }),
  );
  const files = await locations(
    await index(new Request(site + '/sitemap.xml')),
  );
  const urls: string[] = [];
  for (const path of files) {
    const cursor = path.slice('/sitemaps/'.length);
    const response = await shard(new Request(site + path), {
      params: Promise.resolve({ cursor }),
    });
    urls.push(...(await locations(response)));
  }
  expect(files).not.toContain('/sitemaps/hotels.xml');
  expect(urls.some((url) => url.startsWith('/hotels'))).toBe(false);
  expect(new Set(urls).size).toBe(urls.length);
  expect(urls).toEqual(
    expect.arrayContaining([
      '/',
      '/sitemap',
      '/support',
      '/support/placement-rules',
      '/support/promotion',
      '/support/xml',
      '/terms',
      '/privacy',
      '/articles',
      '/articles/regions',
      '/articles/sdelka',
      '/news',
      '/services',
      '/services/apartment-prices',
      ...archiveArticles.map((a) => a.path),
      ...regionGuides.map((a) => a.path),
      ...dealGuides.map(dealGuidePath),
      '/kupit',
      '/snyat',
      '/region/moskva',
      '/moskva/kupit-kvartiru',
      '/moskva/snyat-kvartiru',
      '/kupit-dom-dacha-zemelnye_uchastki',
      '/listings/' + first,
      '/listings/' + second,
      '/professionals',
      '/professionals/' + first,
      '/professionals/' + second,
    ]),
  );
  expect(
    urls.filter((path) =>
      /^\/(?:account|admin|api|search|support\/status)(?:\/|$)/.test(path),
    ),
  ).toEqual([]);
});

test('case variants of an existing listing or cursor cannot duplicate a canonical URL', () => {
  expect(() =>
    sitemapPage(
      [
        { id: first, published_at },
        { id: first.toUpperCase(), published_at },
      ],
      true,
    ),
  ).toThrow();
  expect(() => sitemapIndex([null, first, first.toUpperCase()])).toThrow();
});
