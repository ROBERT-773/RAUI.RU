import { randomBytes } from 'node:crypto';
import { afterEach, expect, test, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { GET, HEAD, POST } from '../app/api/[...path]/route';
import { guestSessionProbeHeader } from './session-probe';
import { verifyIdentity } from '@raui/config/ingress';
import { detail, publicListingManagement } from './server';
import { GET as sitemap } from '../app/sitemap.xml/route';
import { sitemapPage, sitemapIndex, professionalSitemap } from './sitemap';
import { GET as shard } from '../app/sitemaps/[cursor]/route';
vi.mock('server-only', () => ({}));
vi.mock('next/headers', () => ({
  headers: async () => new Headers({ 'x-real-ip': '8.8.8.8' }),
}));
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});
test('security routes keep the session, protect mutations and forward user agents only when creating sessions', async () => {
  const origin = 'https://raui.ru';
  vi.stubEnv('API_INTERNAL_URL', 'http://127.0.0.1:3001');
  vi.stubEnv('WEB_ORIGIN', origin);
  vi.stubEnv('DEPLOYMENT_ENV', 'local');
  const upstream: Headers[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (_url: string, init: RequestInit) => {
      upstream.push(new Headers(init.headers));
      return Response.json({});
    }),
  );
  const call = (
    path: string,
    method: 'GET' | 'POST',
    from = origin,
    query = '',
  ) => {
    const request = new NextRequest(origin + '/api/v1/auth/' + path + query, {
      method,
      headers: {
        origin: from,
        cookie: 'raui_session=sample',
        'user-agent': 'test browser',
        'x-csrf-token': 'token',
        'x-forwarded-for': '192.0.2.10',
      },
    });
    const handler = method === 'POST' ? POST : GET;
    return handler(request, {
      params: Promise.resolve({ path: ['v1', 'auth', ...path.split('/')] }),
    });
  };
  for (const [path, method] of [
    ['last-login', 'GET'],
    ['logout-all', 'POST'],
    ['verification/email/capabilities', 'GET'],
    ['verification/email/otp', 'POST'],
    ['verification/email/otp/confirm', 'POST'],
  ] as const) {
    const before = upstream.length;
    expect((await call(path, method === 'GET' ? 'POST' : 'GET')).status).toBe(
      404,
    );
    expect((await call(path + '/extra', method)).status).toBe(404);
    expect((await call(path, method, origin, '?user=someone')).status).toBe(
      404,
    );
    if (method === 'POST')
      expect(
        (await call(path, method, 'https://different.example')).status,
      ).toBe(403);
    expect(upstream.length).toBe(before);
    const response = await call(path, method);
    expect(response.status).toBe(200);
    expect(response.headers.get('Cache-Control')).toBe('private, no-store');
    const headers = upstream.at(-1)!;
    expect(headers.get('cookie')).toBe('raui_session=sample');
    expect(headers.get('x-csrf-token')).toBe('token');
    expect(headers.has('user-agent')).toBe(false);
    expect(headers.has('x-forwarded-for')).toBe(false);
  }
  for (const path of [
    'register',
    'login',
    'password',
    'phone-sign-in/register',
    'phone-sign-in/confirm',
    'staff-sign-in/confirm',
    'staff-sign-in/password',
    'staff-sign-in/sms/confirm',
    'email-sign-in/confirm',
    'social/register',
    'organization-email-invitations/register',
  ]) {
    expect((await call(path, 'POST')).status).toBe(200);
    expect(upstream.at(-1)!.get('user-agent')).toBe('test browser');
  }
});
test('the browser proxy forwards Retry-After from the API on a 429', async () => {
  vi.stubEnv('API_INTERNAL_URL', 'http://127.0.0.1:3001');
  vi.stubEnv('DEPLOYMENT_ENV', 'local');
  vi.stubGlobal(
    'fetch',
    vi.fn(async () =>
      Response.json(
        { message: 'Rate limit exceeded' },
        { status: 429, headers: { 'Retry-After': '37' } },
      ),
    ),
  );
  const response = await GET(
    new NextRequest('https://raui.ru/api/v1/regions'),
    { params: Promise.resolve({ path: ['v1', 'regions'] }) },
  );
  expect(response.status).toBe(429);
  expect(response.headers.get('Retry-After')).toBe('37');
  expect(response.headers.get('Cache-Control')).toBe('no-store');
});
test('only explicit browser probes without a session cookie get a private empty response', async () => {
  vi.stubEnv('API_INTERNAL_URL', 'http://127.0.0.1:3001');
  vi.stubEnv('DEPLOYMENT_ENV', 'local');
  const fetcher = vi.fn(async () => Response.json({}, { status: 401 }));
  vi.stubGlobal('fetch', fetcher);
  function probe(endpoint: string, search: string, headers: HeadersInit) {
    return GET(
      new NextRequest('https://raui.ru/api/' + endpoint + search, { headers }),
      {
        params: Promise.resolve({ path: endpoint.split('/') }),
      },
    );
  }
  const browser = { [guestSessionProbeHeader]: '1' };
  for (const [endpoint, search] of [
    ['v1/auth/me', ''],
    ['v1/auth/csrf', ''],
    ['v1/account/listing-marks', '?ids=listing-id'],
  ] as const) {
    const response = await probe(endpoint, search, browser);
    expect(response.status).toBe(204);
    expect(response.headers.get('Cache-Control')).toBe('private, no-store');
    expect(await response.text()).toBe('');
  }
  expect(fetcher).not.toHaveBeenCalled();
  expect((await probe('v1/auth/me', '', {})).status).toBe(401);
  expect(
    (
      await probe('v1/auth/me', '', {
        ...browser,
        cookie: 'raui_session=expired',
      })
    ).status,
  ).toBe(401);
  expect((await probe('v1/account/preferences', '', browser)).status).toBe(401);
  expect((await probe('v1/account/profile', '', browser)).status).toBe(404);
  expect(fetcher).toHaveBeenCalledTimes(3);
});
test('public listing management uses the private listing permission only for signed-in visitors', async () => {
  vi.stubEnv('API_INTERNAL_URL', 'http://127.0.0.1:3001');
  vi.stubEnv('DEPLOYMENT_ENV', 'development');
  const fetcher = vi
    .fn<typeof fetch>()
    .mockResolvedValueOnce(new Response(null, { status: 403 }))
    .mockResolvedValueOnce(new Response(null, { status: 204 }))
    .mockResolvedValueOnce(
      new Response(null, {
        status: 204,
        headers: { 'X-Raui-Listing-Owner': 'false' },
      }),
    )
    .mockResolvedValueOnce(
      new Response(null, {
        status: 204,
        headers: { 'X-Raui-Listing-Owner': 'true' },
      }),
    );
  vi.stubGlobal('fetch', fetcher);
  const id = '11111111-1111-4111-8111-111111111111';
  expect(await publicListingManagement(id, new Headers())).toBeNull();
  expect(fetcher).not.toHaveBeenCalled();
  const session = 'raui_session=' + 'x'.repeat(43);
  const headers = new Headers({ cookie: 'unrelated=private; ' + session });
  expect(await publicListingManagement(id, headers)).toBeNull();
  expect(await publicListingManagement(id, headers)).toBe('manager');
  expect(await publicListingManagement(id, headers)).toBe('manager');
  expect(await publicListingManagement(id, headers)).toBe('owner');
  expect(fetcher.mock.calls[0]?.[0]).toBe(
    'http://127.0.0.1:3001/v1/listings/' + id + '/manage',
  );
  expect(new Headers(fetcher.mock.calls[0]?.[1]?.headers).get('cookie')).toBe(
    session,
  );
});
test('personal drafts can be listed and saved through the authenticated web proxy', async () => {
  const origin = 'https://staging.raui.ru';
  const collection = ['v1', 'account', 'listing-drafts'];
  const item = [...collection, '11111111-1111-4111-8111-111111111111'];
  vi.stubEnv('DEPLOYMENT_ENV', 'development');
  vi.stubEnv('WEB_ORIGIN', origin);
  vi.stubEnv('API_INTERNAL_URL', 'http://127.0.0.1:3001');
  const fetcher = vi.fn(async () => Response.json({}));
  vi.stubGlobal('fetch', fetcher);
  const { GET, PUT, DELETE } = await import('../app/api/[...path]/route');
  async function request(
    path: string[],
    method: 'GET' | 'PUT' | 'DELETE',
    from = origin,
  ) {
    const req = new NextRequest(origin + '/api/' + path.join('/'), {
      method,
      headers: { origin: from, 'x-csrf-token': 'test-token' },
      ...(method !== 'GET' ? { body: '{}' } : {}),
    });
    return { GET, PUT, DELETE }[method](req, {
      params: Promise.resolve({ path }),
    });
  }
  expect((await request(collection, 'GET')).status).toBe(200);
  expect((await request(item, 'PUT')).status).toBe(200);
  expect((await request(item, 'PUT', 'https://other.example')).status).toBe(
    403,
  );
  expect((await request(item, 'GET')).status).toBe(200);
  expect((await request([...collection, 'page'], 'GET')).status).toBe(200);
  expect((await request(item, 'DELETE')).status).toBe(200);
  expect((await request(item, 'DELETE', 'https://other.example')).status).toBe(
    403,
  );
  expect((await request([...collection, 'page'], 'DELETE')).status).toBe(404);
  expect((await request(collection, 'PUT')).status).toBe(404);
  expect((await request(['v1', 'listings'], 'PUT')).status).toBe(404);
  expect(fetcher).toHaveBeenCalledTimes(5);
});
test('Production web proxy refuses absent ingress identity before contacting API', async () => {
  vi.stubEnv('DEPLOYMENT_ENV', 'production');
  vi.stubEnv('WEB_ORIGIN', 'https://raui.ru');
  vi.stubEnv('API_INTERNAL_URL', 'https://api.internal');
  vi.stubEnv('PROXY_IDENTITY_SECRET', 'synthetic-forwarding-key-'.repeat(2));
  vi.stubEnv('TRUSTED_INGRESS_IP_HEADER', 'x-real-ip');
  const fetch = vi.fn();
  vi.stubGlobal('fetch', fetch);
  const response = await POST(
    new NextRequest('https://raui.ru/api/v1/search', {
      method: 'POST',
      headers: { origin: 'https://raui.ru' },
      body: '{}',
    }),
    { params: Promise.resolve({ path: ['v1', 'search'] }) },
  );
  expect(response.status).toBe(503);
  expect(fetch).not.toHaveBeenCalled();
});
test('Web proxy signs only the configured ingress identity and overwrites caller signatures', async () => {
  const secret = randomBytes(32).toString('hex');
  vi.stubEnv('DEPLOYMENT_ENV', 'production');
  vi.stubEnv('WEB_ORIGIN', 'https://raui.ru');
  vi.stubEnv('API_INTERNAL_URL', 'https://api.internal');
  vi.stubEnv('PROXY_IDENTITY_SECRET', secret);
  vi.stubEnv('TRUSTED_INGRESS_IP_HEADER', 'x-real-ip');
  let ip: string | null = null;
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, options: RequestInit) => {
      expect(url).toBe('https://api.internal/v1/search?limit=1');
      ip = verifyIdentity(
        Object.fromEntries(new Headers(options.headers)),
        'POST',
        '/v1/search?limit=1',
        secret,
      );
      return new Response('{}', {
        headers: { 'content-type': 'application/json' },
      });
    }),
  );
  const response = await POST(
    new NextRequest('https://raui.ru/api/v1/search?limit=1', {
      method: 'POST',
      body: '{}',
      headers: {
        origin: 'https://raui.ru',
        'x-real-ip': '8.8.8.8',
        'x-forwarded-for': 'attacker',
        'x-raui-client-ip': '127.0.0.1',
        'x-raui-forwarded-signature': 'forged',
      },
    }),
    { params: Promise.resolve({ path: ['v1', 'search'] }) },
  );
  expect(response.status).toBe(200);
  expect(ip).toBe('8.8.8.8');
});
test('Production SSR detail and sitemap sign every internal API request', async () => {
  const secret = randomBytes(32).toString('hex');
  vi.stubEnv('DEPLOYMENT_ENV', 'production');
  vi.stubEnv('API_INTERNAL_URL', 'https://api.internal');
  vi.stubEnv('PROXY_IDENTITY_SECRET', secret);
  vi.stubEnv('TRUSTED_INGRESS_IP_HEADER', 'x-real-ip');
  let requests = 0;
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, options: RequestInit) => {
      const requested = new URL(url);
      const target = requested.pathname + requested.search;
      expect(
        verifyIdentity(
          Object.fromEntries(new Headers(options.headers)),
          'GET',
          target,
          secret,
        ),
      ).toBe('8.8.8.8');
      expect(options.redirect).toBe('error');
      requests++;
      return new Response(
        JSON.stringify(
          target.includes('/listings/')
            ? { id: 'a'.repeat(36) }
            : { pageSize: 49999, cursors: [null] },
        ),
      );
    }),
  );
  expect(await detail('a'.repeat(36))).toEqual({ id: 'a'.repeat(36) });
  const index = await sitemap(
    new Request('https://raui.ru/sitemap.xml', {
      headers: { 'x-real-ip': '8.8.8.8' },
    }),
  );
  expect(index.status).toBe(200);
  const body = await index.text();
  expect(body).toContain('/sitemaps/start.xml');
  expect(body).toContain('/sitemaps/professionals-start.xml');
  expect(requests).toBe(3);
});

test.each([
  { hasCountryside: false, includeCountryside: false },
  { hasCountryside: true, includeCountryside: true },
  { hasCountryside: undefined, includeCountryside: true },
  { hasCountryside: 'false', includeCountryside: true },
])(
  'sitemap index with countryside availability $hasCountryside',
  async ({ hasCountryside, includeCountryside }) => {
    vi.stubEnv('API_INTERNAL_URL', 'http://127.0.0.1:3001');
    vi.stubEnv('DEPLOYMENT_ENV', 'development');
    const listingCursor = '00000001-1111-4111-8111-111111111111';
    const professionalCursor = '00000002-1111-4111-8111-111111111111';
    const fetcher = vi.fn(async (url: string) => {
      const target = new URL(url);
      expect(target.pathname).toBe('/v1/search/sitemap/partitions');
      return Response.json(
        target.searchParams.get('scope') === 'professionals'
          ? { pageSize: 49999, cursors: [null, professionalCursor] }
          : { pageSize: 49999, cursors: [null, listingCursor], hasCountryside },
      );
    });
    vi.stubGlobal('fetch', fetcher);
    const response = await sitemap(new Request('https://raui.ru/sitemap.xml'));
    expect(response.status).toBe(200);
    const body = await response.text();
    expect(body.includes('/sitemaps/countryside.xml')).toBe(includeCountryside);
    expect(body).not.toContain('/sitemaps/hotels.xml');
    for (const shardName of [
      'articles',
      'regions',
      'services',
      'start',
      listingCursor,
      'professionals-start',
      `professionals-${professionalCursor}`,
    ]) {
      expect(body).toContain(`/sitemaps/${shardName}.xml`);
    }
    expect(fetcher).toHaveBeenCalledTimes(2);
  },
);

test('services sitemap links only the two canonical service pages', async () => {
  const fetcher = vi.fn();
  vi.stubGlobal('fetch', fetcher);
  const response = await shard(
    new Request('https://raui.ru/sitemaps/services.xml?regionCode=moscow'),
    { params: Promise.resolve({ cursor: 'services.xml' }) },
  );
  expect(response.status).toBe(200);
  const body = await response.text();
  expect(
    [...body.matchAll(/<loc>https?:\/\/[^/]+([^<]+)<\/loc>/g)].map(
      ([, path]) => path,
    ),
  ).toEqual(['/services', '/services/apartment-prices']);
  expect(fetcher).not.toHaveBeenCalled();
});

test('sitemap drops empty professional shards and keeps eligible listing and region shards', async () => {
  vi.stubEnv('API_INTERNAL_URL', 'http://127.0.0.1:3001');
  vi.stubEnv('DEPLOYMENT_ENV', 'development');
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      const target = new URL(url);
      if (target.pathname === '/v1/search/sitemap') {
        expect(target.searchParams.get('scope')).toBe('professionals');
        return Response.json([]);
      }
      expect(target.pathname).toBe('/v1/search/sitemap/partitions');
      return Response.json({
        pageSize: 49999,
        cursors: [null],
        ...(target.searchParams.get('scope') === 'professionals' && {
          hasProfiles: false,
        }),
      });
    }),
  );
  const index = await sitemap(new Request('https://raui.ru/sitemap.xml'));
  expect(index.status).toBe(200);
  const body = await index.text();
  expect(body).toContain('/sitemaps/start.xml');
  expect(body).toContain('/sitemaps/regions.xml');
  expect(body).toContain('/sitemaps/services.xml');
  expect(body).not.toContain('/sitemaps/professionals');
  const oldShard = await shard(
    new Request('https://raui.ru/sitemaps/professionals-start.xml'),
    { params: Promise.resolve({ cursor: 'professionals-start.xml' }) },
  );
  expect(oldShard.status).toBe(404);
});

test.each([
  ['available', 'available'],
  ['empty', 'available'],
  ['available', 'empty'],
  ['available', 'unavailable'],
  ['unavailable', 'available'],
  ['empty', 'wrong-region'],
  ['empty', 'empty'],
])(
  'curated guides remain in the sitemap with live priority for Dolgoprudny sales (%s) and rentals (%s)',
  async (availability, rentalAvailability) => {
    vi.stubEnv('API_INTERNAL_URL', 'http://127.0.0.1:3001');
    vi.stubEnv('DEPLOYMENT_ENV', 'development');
    const definitions: unknown[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string, options: RequestInit) => {
        const target = new URL(url);
        if (target.pathname === '/v1/search/region-counts')
          return Response.json({
            totals: { sale: 1, longRent: 1 },
            items: [
              {
                code: 'moscow_oblast',
                count: 2,
                apartmentsForSale: 1,
                apartmentsForRent: 1,
              },
            ],
          });
        expect(target.pathname).toBe('/v1/search');
        expect(options.method).toBe('POST');
        const definition = JSON.parse(String(options.body));
        definitions.push(definition);
        if (definition.dealType === 'long_rent') {
          if (rentalAvailability === 'unavailable')
            return new Response(null, { status: 503 });
          return Response.json({
            items:
              rentalAvailability === 'empty'
                ? []
                : [
                    {
                      region_code:
                        rentalAvailability === 'wrong-region'
                          ? 'moscow'
                          : 'moscow_oblast',
                      locality: 'Долгопрудный',
                      deal_type: 'long_rent',
                      category: 'apartment',
                    },
                  ],
          });
        }
        return availability === 'unavailable'
          ? new Response(null, { status: 503 })
          : Response.json({
              items: availability === 'available' ? [{ id: 'listing' }] : [],
            });
      }),
    );
    const response = await shard(
      new Request('https://raui.ru/sitemaps/regions.xml'),
      { params: Promise.resolve({ cursor: 'regions.xml' }) },
    );
    expect(response.status).toBe(200);
    const body = await response.text();
    expect(body).toContain('/region/moskovskaya-oblast');
    expect(body.match(/\/kupit-kvartiru\/dolgoprudny</g)).toHaveLength(1);
    expect(body.match(/\/snyat-kvartiru\/dolgoprudny</g)).toHaveLength(1);
    expect(
      body.includes('/kupit-kvartiru/dolgoprudny</loc><priority>0.8'),
    ).toBe(availability === 'available');
    expect(
      body.includes('/snyat-kvartiru/dolgoprudny</loc><priority>0.8'),
    ).toBe(rentalAvailability === 'available');
    const city = {
      regionCode: 'moscow_oblast',
      locality: 'Долгопрудный',
      limit: 1,
    };
    expect(definitions).toHaveLength(2);
    expect(definitions).toEqual(
      expect.arrayContaining([
        { ...city, dealType: 'sale', categoryGroup: 'apartments_for_sale' },
        { ...city, dealType: 'long_rent', category: 'apartment' },
      ]),
    );
  },
);

test('Sitemap never exceeds the fifty-thousand URL protocol limit', async () => {
  const rows = Array.from({ length: 50001 }, (_, n) => ({
    id: `${n.toString(16).padStart(8, '0')}-1111-4111-8111-111111111111`,
    published_at: '2026-10-05T00:00:00.000Z',
  }));
  expect(() => sitemapPage(rows, true)).toThrow('Sitemap page invalid');
  const first = sitemapPage(rows.slice(0, 49999), true);
  expect(first.match(/<url>/g)).toHaveLength(50000);
  const second = sitemapPage(rows.slice(49999), false);
  expect(second.match(/<url>/g)).toHaveLength(2);
  const ids = [
    ...first.matchAll(/\/listings\/([^<]+)/g),
    ...second.matchAll(/\/listings\/([^<]+)/g),
  ].map((match) => match[1]);
  expect(ids).toEqual(rows.map((row) => row.id));
  expect(sitemapPage(rows.slice(0, 49999), false).match(/<url>/g)).toHaveLength(
    49999,
  );
  expect(sitemapIndex([null, rows[49998]!.id])).toContain(
    rows[49998]!.id + '.xml',
  );
  expect(sitemapPage([], true, 'https://example.test?a=1&b=2')).toContain(
    '&amp;',
  );
});

test('professional sitemap shards link only canonical public profiles within protocol limits', async () => {
  const id = '00000001-1111-4111-8111-111111111111';
  const rows = [{ id }];
  const origin = 'https://example.test';
  expect(sitemapIndex([null], origin, [null, id])).toContain(
    '/sitemaps/professionals-' + id + '.xml',
  );
  expect(professionalSitemap(rows, true, origin)).toContain(
    '<loc>' + origin + '/professionals</loc>',
  );
  expect(professionalSitemap(rows, false, origin)).not.toContain(
    '<loc>' + origin + '/professionals</loc>',
  );
  expect(() => professionalSitemap([...rows, ...rows], true)).toThrow();
  expect(() => professionalSitemap(Array(50000).fill(rows[0]), true)).toThrow();
  expect(() => sitemapIndex([null], origin, [null, 'bad'])).toThrow();
  const request = new Request(
    origin + '/sitemaps/professionals-' + id + '.xml',
  );
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      const parsed = new URL(url);
      expect(Object.fromEntries(parsed.searchParams)).toEqual({
        scope: 'professionals',
        after: id,
      });
      return Response.json(rows);
    }),
  );
  const response = await shard(request, {
    params: Promise.resolve({ cursor: 'professionals-' + id + '.xml' }),
  });
  expect(response.status).toBe(200);
  expect(await response.text()).toContain('/professionals/' + id + '</loc>');
  expect(
    (
      await shard(request, {
        params: Promise.resolve({ cursor: 'professionals-bad.xml' }),
      })
    ).status,
  ).toBe(404);
});

test('Regional catalogue is reachable through the public web proxy', async () => {
  vi.stubEnv('DEPLOYMENT_ENV', 'development');
  vi.stubEnv('API_INTERNAL_URL', 'http://127.0.0.1:3001');
  const { GET } = await import('../app/api/[...path]/route');
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) => {
      expect(url).toBe('http://127.0.0.1:3001/v1/regions');
      return new Response(
        JSON.stringify({ items: [{ code: 'moscow', name: 'Москва' }] }),
        {
          headers: { 'content-type': 'application/json' },
        },
      );
    }),
  );
  const response = await GET(
    new NextRequest('https://staging.raui.ru/api/v1/regions'),
    {
      params: Promise.resolve({ path: ['v1', 'regions'] }),
    },
  );
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({
    items: [{ code: 'moscow', name: 'Москва' }],
  });
});

test('CSRF recovery proxy rejects cross-origin browser reads before contacting API', async () => {
  vi.stubEnv('WEB_ORIGIN', 'https://staging.raui.ru');
  const { GET } = await import('../app/api/[...path]/route');
  const fetch = vi.fn();
  vi.stubGlobal('fetch', fetch);
  for (const headers of [
    { origin: 'https://attacker.test' },
    { 'sec-fetch-site': 'cross-site' },
  ]) {
    const response = await GET(
      new NextRequest('https://staging.raui.ru/api/v1/auth/csrf', { headers }),
      {
        params: Promise.resolve({ path: ['v1', 'auth', 'csrf'] }),
      },
    );
    expect(response.status).toBe(403);
  }
  expect(fetch).not.toHaveBeenCalled();
});

test('administrator directory searches forward only same-origin POST bodies without query parameters or caching', async () => {
  const origin = 'https://staging.raui.ru';
  vi.stubEnv('DEPLOYMENT_ENV', 'local');
  vi.stubEnv('WEB_ORIGIN', origin);
  vi.stubEnv('API_INTERNAL_URL', 'http://127.0.0.1:3001');
  const upstream = vi.fn(async (url: string, init: RequestInit) => {
    expect(new URL(url).search).toBe('');
    expect(init.method).toBe('POST');
    expect(init.cache).toBe('no-store');
    expect(new Headers(init.headers).get('x-csrf-token')).toBe(
      'directory-token',
    );
    expect(new Headers(init.headers).get('cookie')).toBe(
      'session=directory-fixture',
    );
    expect(await new Response(init.body).json()).toEqual({
      query: 'directory fixture',
    });
    return Response.json(
      { items: [], nextCursor: null },
      {
        headers: { 'cache-control': 'public, max-age=60' },
      },
    );
  });
  vi.stubGlobal('fetch', upstream);
  const handlers = await import('../app/api/[...path]/route');
  for (const [method, path, requestOrigin, status] of [
    ['POST', 'users', origin, 200],
    ['POST', 'listings', origin, 200],
    ['POST', 'users?query=private', origin, 404],
    ['GET', 'users', origin, 404],
    ['POST', 'users/extra', origin, 404],
    ['POST', 'other', origin, 404],
    ['POST', 'listings', 'https://wrong.test', 403],
  ] as const) {
    const url = new URL('/api/v1/admin/search/' + path, origin);
    const request = new NextRequest(url, {
      method,
      headers: {
        origin: requestOrigin,
        cookie: 'session=directory-fixture',
        'content-type': 'application/json',
        'x-csrf-token': 'directory-token',
      },
      ...(method === 'POST'
        ? { body: JSON.stringify({ query: 'directory fixture' }) }
        : {}),
    });
    const response = await handlers[method](request, {
      params: Promise.resolve({ path: url.pathname.slice(5).split('/') }),
    });
    expect(response.status, method + ' ' + path).toBe(status);
    if (status === 200)
      expect(response.headers.get('cache-control')).toBe('no-store');
  }
  expect(upstream).toHaveBeenCalledTimes(2);
});

test('launch interest forwards only a same-origin JSON submission without account credentials', async () => {
  const origin = 'https://staging.raui.ru';
  vi.stubEnv('DEPLOYMENT_ENV', 'development');
  vi.stubEnv('WEB_ORIGIN', origin);
  vi.stubEnv('API_INTERNAL_URL', 'http://127.0.0.1:3001');
  const upstream =
    vi.fn<(url: string, init?: RequestInit) => Promise<Response>>();
  upstream.mockResolvedValue(
    Response.json({ accepted: true }, { status: 201 }),
  );
  vi.stubGlobal('fetch', upstream);
  const { GET, POST } = await import('../app/api/[...path]/route');
  for (const [method, path, from, expected] of [
    ['POST', 'launch-interest', origin, 201],
    ['GET', 'launch-interest', origin, 404],
    ['POST', 'launch-interest/extra', origin, 404],
    ['POST', 'launch-interest?email=private', origin, 404],
    ['POST', 'launch-interest', 'https://elsewhere.example', 403],
  ] as const) {
    const request = new NextRequest(origin + '/api/v1/' + path, {
      method,
      headers: {
        origin: from,
        'content-type': 'application/json',
        cookie: 'raui_session=fixture',
      },
      ...(method === 'POST' ? { body: '{}' } : {}),
    });
    const handler = method === 'GET' ? GET : POST;
    const response = await handler(request, {
      params: Promise.resolve({
        path: ['v1', ...path.split('?')[0]!.split('/')],
      }),
    });
    expect(response.status).toBe(expected);
  }
  expect(upstream).toHaveBeenCalledTimes(1);
  const [url, init] = upstream.mock.calls[0]!;
  expect(url).toBe('http://127.0.0.1:3001/v1/launch-interest');
  expect(new Headers(init?.headers).has('cookie')).toBe(false);
});

test('retired assistant endpoints stop at the proxy while support remains reachable', async () => {
  const origin = 'https://raui.ru';
  vi.stubEnv('API_INTERNAL_URL', 'http://127.0.0.1:3001');
  vi.stubEnv('WEB_ORIGIN', origin);
  vi.stubEnv('DEPLOYMENT_ENV', 'local');
  const routes = await import('../app/api/[...path]/route');
  const upstream = vi.fn<typeof fetch>(async () => Response.json({}));
  vi.stubGlobal('fetch', upstream);
  function call(method: 'GET' | 'POST' | 'PUT', endpoint: string) {
    const url = new URL('/api/v1/' + endpoint, origin);
    return routes[method](
      new NextRequest(url, {
        method,
        headers: { origin, cookie: 'raui_session=synthetic' },
      }),
      { params: Promise.resolve({ path: url.pathname.split('/').slice(2) }) },
    );
  }
  for (const [method, endpoint] of [
    ['GET', 'prism/config'],
    ['GET', 'prism/config?x=1'],
    ['POST', 'prism/events'],
    ['POST', 'prism/feedback'],
    ['GET', 'admin/prism'],
    ['PUT', 'admin/prism'],
  ] as const) {
    expect((await call(method, endpoint)).status, endpoint).toBe(404);
  }
  expect(upstream).not.toHaveBeenCalled();

  expect((await call('POST', 'support/tickets')).status).toBe(200);
  expect((await call('GET', 'admin/support')).status).toBe(200);
  expect(upstream).toHaveBeenCalledTimes(2);
  expect(new Headers(upstream.mock.calls[0]?.[1]?.headers).has('cookie')).toBe(
    false,
  );
  expect(new Headers(upstream.mock.calls[1]?.[1]?.headers).get('cookie')).toBe(
    'raui_session=synthetic',
  );
});

test('feedback forwards authenticated submissions and admin reads only', async () => {
  vi.stubEnv('DEPLOYMENT_ENV', 'development');
  vi.stubEnv('API_INTERNAL_URL', 'http://127.0.0.1:3001');
  vi.stubEnv('WEB_ORIGIN', 'https://staging.raui.ru');
  const { GET, POST } = await import('../app/api/[...path]/route');
  const upstream = vi.fn(
    async () =>
      new Response('{}', { headers: { 'content-type': 'application/json' } }),
  );
  vi.stubGlobal('fetch', upstream);
  const origin = 'https://staging.raui.ru';
  for (const [method, path, status] of [
    ['GET', 'admin/feedback?cursor=next-page', 200],
    ['POST', 'account/feedback', 200],
    ['GET', 'account/feedback', 404],
    ['POST', 'admin/feedback', 404],
    ['GET', 'admin/feedback/extra', 404],
    ['POST', 'account/feedback/extra', 404],
  ] as const) {
    const request = new NextRequest(origin + '/api/v1/' + path, {
      method,
      headers: { origin, 'x-csrf-token': 'fixture-token' },
    });
    const handler = method === 'GET' ? GET : POST;
    expect(
      (
        await handler(request, {
          params: Promise.resolve({
            path: ['v1', ...path.split('?')[0]!.split('/')],
          }),
        })
      ).status,
    ).toBe(status);
  }
  expect(upstream).toHaveBeenCalledTimes(2);
  expect(upstream).toHaveBeenCalledWith(
    'http://127.0.0.1:3001/v1/admin/feedback?cursor=next-page',
    expect.anything(),
  );
});

test('staff permissions proxy forwards only the bounded admin routes', async () => {
  vi.stubEnv('DEPLOYMENT_ENV', 'development');
  vi.stubEnv('API_INTERNAL_URL', 'http://127.0.0.1:3001');
  vi.stubEnv('WEB_ORIGIN', 'https://staging.raui.ru');
  const { GET, PATCH } = await import('../app/api/[...path]/route');
  const fetcher = vi.fn(async (...args: unknown[]) => {
    void args;
    return new Response('{}', {
      headers: { 'content-type': 'application/json' },
    });
  });
  vi.stubGlobal('fetch', fetcher);
  const id = '11111111-1111-4111-8111-111111111111';
  const path = ['v1', 'admin', 'users', id, 'permissions'];
  const granted = await PATCH(
    new NextRequest('https://staging.raui.ru/api/' + path.join('/'), {
      method: 'PATCH',
      headers: {
        origin: 'https://staging.raui.ru',
        'x-csrf-token': 'fixture-csrf',
      },
      body: '{}',
    }),
    { params: Promise.resolve({ path }) },
  );
  expect(granted.status).toBe(200);
  expect(fetcher).toHaveBeenCalledOnce();
  expect(fetcher.mock.calls[0]?.[0]).toBe(
    'http://127.0.0.1:3001/v1/admin/users/' + id + '/permissions',
  );
  const denied = await GET(
    new NextRequest('https://staging.raui.ru/api/v1/admin/audit/export'),
    { params: Promise.resolve({ path: ['v1', 'admin', 'audit', 'export'] }) },
  );
  expect(denied.status).toBe(404);
  const wrongMethod = await PATCH(
    new NextRequest('https://staging.raui.ru/api/v1/admin/users', {
      method: 'PATCH',
      headers: { origin: 'https://staging.raui.ru' },
      body: '{}',
    }),
    { params: Promise.resolve({ path: ['v1', 'admin', 'users'] }) },
  );
  expect(wrongMethod.status).toBe(404);
  expect(fetcher).toHaveBeenCalledOnce();
});

test('owner and moderation proxy exposes only selected methods and preserves idempotency', async () => {
  vi.stubEnv('DEPLOYMENT_ENV', 'development');
  vi.stubEnv('API_INTERNAL_URL', 'http://127.0.0.1:3001');
  vi.stubEnv('WEB_ORIGIN', 'https://staging.raui.ru');
  const fetcher = vi.fn(async (...args: unknown[]) => {
    void args;
    return new Response('{}', {
      headers: { 'content-type': 'application/json' },
    });
  });
  vi.stubGlobal('fetch', fetcher);
  const { GET, PATCH, POST } = await import('../app/api/[...path]/route');
  const id = '11111111-1111-4111-8111-111111111111';
  for (const path of [
    ['v1', 'properties'],
    ['v1', 'organizations'],
    ['v1', 'admin', 'moderation', id, 'decision'],
  ]) {
    const response = await POST(
      new NextRequest('https://staging.raui.ru/api/' + path.join('/'), {
        method: 'POST',
        headers: {
          origin: 'https://staging.raui.ru',
          'idempotency-key': 'stable-key',
        },
        body: '{}',
      }),
      { params: Promise.resolve({ path }) },
    );
    expect(response.status).toBe(200);
  }
  expect(
    new Headers((fetcher.mock.calls[0]?.[1] as RequestInit)?.headers).get(
      'idempotency-key',
    ),
  ).toBe('stable-key');
  for (const path of [
    ['v1', 'admin', 'moderation'],
    ['v1', 'organizations', id, 'members'],
    ['v1', 'admin', 'moderation', id, 'materials'],
    ['v1', 'admin', 'moderation', id, 'media', id, 'small'],
  ]) {
    expect(
      (
        await GET(
          new NextRequest('https://staging.raui.ru/api/' + path.join('/')),
          { params: Promise.resolve({ path }) },
        )
      ).status,
    ).toBe(200);
  }
  for (const path of [
    ['v1', 'properties', 'arbitrary'],
    ['v1', 'organizations', 'arbitrary', 'members'],
    ['v1', 'organizations', id, 'permissions'],
    ['v1', 'admin', 'moderation', id, 'permissions'],
    ['v1', 'admin', 'moderation', id, 'media', id, 'original'],
  ]) {
    expect(
      (
        await GET(
          new NextRequest('https://staging.raui.ru/api/' + path.join('/')),
          { params: Promise.resolve({ path }) },
        )
      ).status,
    ).toBe(404);
  }
  const membersPath = ['v1', 'organizations', id, 'members'];
  expect(
    (
      await PATCH(
        new NextRequest(
          'https://staging.raui.ru/api/' + membersPath.join('/'),
          {
            method: 'PATCH',
            headers: { origin: 'https://staging.raui.ru' },
            body: '{}',
          },
        ),
        { params: Promise.resolve({ path: membersPath }) },
      )
    ).status,
  ).toBe(200);
  expect(
    (
      await PATCH(
        new NextRequest('https://staging.raui.ru/api/v1/admin/moderation', {
          method: 'PATCH',
          headers: { origin: 'https://staging.raui.ru' },
          body: '{}',
        }),
        { params: Promise.resolve({ path: ['v1', 'admin', 'moderation'] }) },
      )
    ).status,
  ).toBe(404);
});

test('organization feed proxy admits the one-link import entry point only', async () => {
  vi.stubEnv('DEPLOYMENT_ENV', 'development');
  vi.stubEnv('API_INTERNAL_URL', 'http://127.0.0.1:3001');
  vi.stubEnv('WEB_ORIGIN', 'https://staging.raui.ru');
  const fetcher = vi.fn(async (...args: unknown[]) => {
    void args;
    return new Response('{}', {
      headers: { 'content-type': 'application/json' },
    });
  });
  vi.stubGlobal('fetch', fetcher);
  const { GET, POST } = await import('../app/api/[...path]/route');
  const id = '11111111-1111-4111-8111-111111111111';
  const link = ['v1', 'organizations', id, 'feeds', 'link'];
  expect(
    (
      await POST(
        new NextRequest('https://staging.raui.ru/api/' + link.join('/'), {
          method: 'POST',
          headers: { origin: 'https://staging.raui.ru' },
          body: '{}',
        }),
        { params: Promise.resolve({ path: link }) },
      )
    ).status,
  ).toBe(200);
  for (const base of [
    ['v1', 'organizations', id, 'feeds'],
    ['v1', 'account', 'feeds'],
  ]) {
    for (const tail of [
      ['links'],
      [id, 'runs', id],
      [id, 'runs', id, 'items'],
    ]) {
      const path = [...base, ...tail];
      expect(
        (
          await GET(
            new NextRequest('https://staging.raui.ru/api/' + path.join('/')),
            { params: Promise.resolve({ path }) },
          )
        ).status,
      ).toBe(200);
    }
    for (const tail of [
      [],
      ['link'],
      ['links', 'unknown'],
      [id, 'runs', 'bad'],
      [id, 'runs', id, 'retry'],
    ]) {
      const path = [...base, ...tail];
      expect(
        (
          await GET(
            new NextRequest('https://staging.raui.ru/api/' + path.join('/')),
            { params: Promise.resolve({ path }) },
          )
        ).status,
      ).toBe(404);
    }
  }
  expect(
    (
      await POST(
        new NextRequest(
          'https://staging.raui.ru/api/' +
            ['v1', 'organizations', id, 'feeds', 'unexpected'].join('/'),
          {
            method: 'POST',
            headers: { origin: 'https://staging.raui.ru' },
            body: '{}',
          },
        ),
        {
          params: Promise.resolve({
            path: ['v1', 'organizations', id, 'feeds', 'unexpected'],
          }),
        },
      )
    ).status,
  ).toBe(404);
});

test('feed trust proxy exposes source pagination and versioned decisions with the existing origin protection', async () => {
  vi.stubEnv('DEPLOYMENT_ENV', 'development');
  vi.stubEnv('API_INTERNAL_URL', 'http://127.0.0.1:3001');
  vi.stubEnv('WEB_ORIGIN', 'https://staging.raui.ru');
  const fetcher = vi.fn<(url: string, init: RequestInit) => Promise<Response>>(
    async () => new Response('{}'),
  );
  vi.stubGlobal('fetch', fetcher);
  const { GET, PATCH } = await import('../app/api/[...path]/route');
  const id = '11111111-1111-4111-8111-111111111111';
  const base = ['v1', 'admin', 'integrations', 'feeds'];
  const path = [...base, id, 'trust'];
  const origin = 'https://staging.raui.ru';
  const url = origin + '/api/' + path.join('/');
  expect(
    (
      await GET(
        new NextRequest(origin + '/api/' + base.join('/') + '?after=' + id),
        { params: Promise.resolve({ path: base }) },
      )
    ).status,
  ).toBe(200);
  expect(String(fetcher.mock.calls[0]![0])).toContain('?after=' + id);
  expect(
    (
      await PATCH(
        new NextRequest(url, {
          method: 'PATCH',
          headers: { origin },
          body: '{}',
        }),
        { params: Promise.resolve({ path }) },
      )
    ).status,
  ).toBe(200);
  expect(
    (
      await PATCH(
        new NextRequest(url, {
          method: 'PATCH',
          headers: { origin: 'https://other.example' },
          body: '{}',
        }),
        { params: Promise.resolve({ path }) },
      )
    ).status,
  ).toBe(403);
  expect(
    (await GET(new NextRequest(url), { params: Promise.resolve({ path }) }))
      .status,
  ).toBe(404);
  expect(fetcher).toHaveBeenCalledTimes(2);
});

test('registration approval proxy admits only queue, detail and idempotent decision', async () => {
  vi.stubEnv('DEPLOYMENT_ENV', 'development');
  vi.stubEnv('API_INTERNAL_URL', 'http://127.0.0.1:3001');
  vi.stubEnv('WEB_ORIGIN', 'https://staging.raui.ru');
  const fetcher = vi.fn(async (...args: unknown[]) => {
    void args;
    return new Response('{}', {
      headers: { 'content-type': 'application/json' },
    });
  });
  vi.stubGlobal('fetch', fetcher);
  const { GET, POST, PATCH } = await import('../app/api/[...path]/route');
  const id = '11111111-1111-4111-8111-111111111111';
  const base = ['v1', 'admin', 'registration-approvals'];
  for (const path of [base, [...base, id]]) {
    expect(
      (
        await GET(
          new NextRequest('https://staging.raui.ru/api/' + path.join('/')),
          { params: Promise.resolve({ path }) },
        )
      ).status,
    ).toBe(200);
  }
  const path = [...base, id, 'decision'];
  expect(
    (
      await POST(
        new NextRequest('https://staging.raui.ru/api/' + path.join('/'), {
          method: 'POST',
          headers: {
            origin: 'https://staging.raui.ru',
            'idempotency-key': 'approval-retry-key',
          },
          body: '{}',
        }),
        { params: Promise.resolve({ path }) },
      )
    ).status,
  ).toBe(200);
  expect(
    new Headers((fetcher.mock.calls[2]?.[1] as RequestInit).headers).get(
      'idempotency-key',
    ),
  ).toBe('approval-retry-key');
  for (const denied of [
    [...base, 'bad-id'],
    [...base, id, 'permissions'],
    [...base, id, 'decision'],
  ]) {
    expect(
      (
        await GET(
          new NextRequest('https://staging.raui.ru/api/' + denied.join('/')),
          { params: Promise.resolve({ path: denied }) },
        )
      ).status,
    ).toBe(404);
  }
  expect(
    (
      await PATCH(
        new NextRequest('https://staging.raui.ru/api/' + path.join('/'), {
          method: 'PATCH',
          headers: { origin: 'https://staging.raui.ru' },
          body: '{}',
        }),
        { params: Promise.resolve({ path }) },
      )
    ).status,
  ).toBe(404);
  expect(fetcher).toHaveBeenCalledTimes(3);
});

test('seller contact proxy forwards precisely the supported routes and keeps CSRF and no-store for selections', async () => {
  const origin = 'https://staging.raui.ru';
  vi.stubEnv('DEPLOYMENT_ENV', 'development');
  vi.stubEnv('WEB_ORIGIN', origin);
  vi.stubEnv('API_INTERNAL_URL', 'http://127.0.0.1:3001');
  const fetcher = vi.fn(async (url: string, init: RequestInit) => {
    expect(init.cache).toBe('no-store');
    if (init.method === 'PUT') {
      expect(new Headers(init.headers).get('x-csrf-token')).toBe(
        'synthetic-csrf',
      );
      expect(
        JSON.parse(new TextDecoder().decode(init.body as ArrayBuffer)),
      ).toEqual({ phoneIds: [], expectedPhoneIds: [] });
      expect(url).toMatch(/\/contact-settings$/);
    }
    return Response.json({ ok: true });
  });
  vi.stubGlobal('fetch', fetcher);
  const handlers = await import('../app/api/[...path]/route');
  const id = '11111111-1111-4111-8111-111111111111';
  const selected = 'listings/' + id + '/contact-settings';
  const account = 'account/contact-settings';
  const phones = 'account/contact-phones/';
  const cases = [
    ['PUT', selected, 200],
    ['GET', selected, 200],
    ['GET', account, 200],
    ['PATCH', account, 200],
    ['POST', 'account/contact-phones', 200],
    ['POST', 'account/contact-phones', 403, 'https://other.example'],
    ['GET', 'account/contact-phones', 404],
    ['PUT', 'account/contact-phones', 404],
    ['POST', phones + 'request', 200],
    ['POST', phones + 'verify', 200],
    ['DELETE', phones + id, 200],
    ['PUT', selected, 403, 'https://other.example'],
    ['PUT', 'listings/not-a-uuid/contact-settings', 404],
    ['PUT', selected + '/more', 404],
    ['PUT', 'listings/' + id, 404],
    ['PATCH', selected, 404],
    ['PUT', account, 404],
    ['POST', account, 404],
    ['PATCH', account + '/other', 404],
    ['GET', phones + 'request', 404],
    ['POST', phones + 'verify/more', 404],
    ['DELETE', phones + 'not-a-uuid', 404],
  ] as const;
  for (const [method, route, expected, sender = origin] of cases) {
    const path = ['v1', ...route.split('/')];
    const response = await handlers[method](
      new NextRequest(origin + '/api/' + path.join('/'), {
        method,
        headers: { origin: sender, 'x-csrf-token': 'synthetic-csrf' },
        ...(method === 'GET'
          ? {}
          : { body: JSON.stringify({ phoneIds: [], expectedPhoneIds: [] }) }),
      }),
      { params: Promise.resolve({ path }) },
    );
    expect(response.status, method + ' ' + route).toBe(expected);
    if (expected === 200)
      expect(response.headers.get('cache-control')).toContain('no-store');
  }
  expect(fetcher).toHaveBeenCalledTimes(
    cases.filter(([, , status]) => status === 200).length,
  );
});

test('profile pictures are written through the owner routes and read without caching at their versioned URLs', async () => {
  const origin = 'https://staging.raui.ru';
  vi.stubEnv('DEPLOYMENT_ENV', 'local');
  vi.stubEnv('WEB_ORIGIN', origin);
  vi.stubEnv('API_INTERNAL_URL', 'http://127.0.0.1:3001');
  const uploads: string[] = [];
  const fetcher = vi.fn(async (_url: string, options: RequestInit) => {
    if (options.method === 'PUT') {
      expect(options.body).toBeInstanceOf(ReadableStream);
      uploads.push(await new Response(options.body).text());
    }
    return new Response(null, { headers: { 'content-type': 'image/webp' } });
  });
  vi.stubGlobal('fetch', fetcher);
  const handlers = await import('../app/api/[...path]/route');
  const profileId = '948ea4f3-be85-4418-8c80-0ea363fdbfe4';
  const imageId = '84b4f885-87b6-42c1-9e5e-4ec4105b04ad';
  const agent = 'v1/search/professional-profile/image';
  const agency =
    'v1/search/professional-profile/agency/' + profileId + '/image';
  const publicImage =
    'v1/search/professionals/' + profileId + '/image/' + imageId;
  const cases = [
    ['PUT', agent, 200],
    ['PUT', agency, 200],
    ['GET', agent + '/' + imageId, 200],
    ['DELETE', agency + '/' + imageId, 200],
    ['GET', publicImage, 200],
    ['DELETE', publicImage, 404],
    ['GET', agent, 404],
    ['GET', agency + '/invalid', 404],
    ['PUT', agent + '/' + imageId, 404],
    ['GET', publicImage + '/extra', 404],
  ] as const;
  for (const [method, route, status] of cases) {
    const response = await handlers[method](
      new NextRequest(origin + '/api/' + route, {
        method,
        headers: { origin, 'x-csrf-token': 'test-token' },
        ...(method === 'PUT' ? { body: '{}' } : {}),
      }),
      { params: Promise.resolve({ path: route.split('/') }) },
    );
    expect(response.status, method + ' ' + route).toBe(status);
    if (method === 'GET' && status === 200) {
      expect(response.headers.get('content-type')).toBe('image/webp');
      expect(response.headers.get('cache-control')).toBe('no-store');
    }
  }
  expect(fetcher).toHaveBeenCalledTimes(5);
  expect(uploads).toEqual(['{}', '{}']);
});

test('phone OTP proxy accepts only exact methods and forwards idempotency without caching', async () => {
  vi.stubEnv('DEPLOYMENT_ENV', 'local');
  vi.stubEnv('API_INTERNAL_URL', 'http://127.0.0.1:3001');
  vi.stubEnv('WEB_ORIGIN', 'https://staging.raui.ru');
  const fetcher = vi.fn(async (...args: unknown[]) => {
    void args;
    return new Response('{}', {
      headers: {
        'content-type': 'application/json',
        'cache-control': 'public, max-age=3600',
      },
    });
  });
  vi.stubGlobal('fetch', fetcher);
  const { GET, POST, PATCH } = await import('../app/api/[...path]/route');
  const base = ['v1', 'auth', 'verification', 'phone'];
  for (const [method, suffix, allowed] of [
    ['GET', ['capabilities'], true],
    ['POST', ['otp'], true],
    ['POST', ['otp', 'confirm'], true],
    ['POST', ['capabilities'], false],
    ['GET', ['otp'], false],
    ['GET', ['otp', 'confirm'], false],
    ['POST', ['otp', 'confirm', 'extra'], false],
    ['PATCH', ['otp'], false],
  ] as const) {
    const path = [...base, ...suffix];
    const handler = method === 'GET' ? GET : method === 'POST' ? POST : PATCH;
    const response = await handler(
      new NextRequest('https://staging.raui.ru/api/' + path.join('/'), {
        method,
        headers: {
          origin: 'https://staging.raui.ru',
          'idempotency-key': 'phone-otp-request-key',
        },
        ...(method === 'GET' ? {} : { body: '{}' }),
      }),
      { params: Promise.resolve({ path }) },
    );
    expect(response.status).toBe(allowed ? 200 : 404);
    if (allowed)
      expect(response.headers.get('cache-control')).toContain('no-store');
  }
  expect(fetcher).toHaveBeenCalledTimes(3);
  expect(
    new Headers((fetcher.mock.calls[1]?.[1] as RequestInit).headers).get(
      'idempotency-key',
    ),
  ).toBe('phone-otp-request-key');
});

test('organization invitations proxy accepts only the declared methods, actors and list cursors', async () => {
  vi.stubEnv('API_INTERNAL_URL', 'http://127.0.0.1:3001');
  const origin = 'https://staging.raui.ru';
  vi.stubEnv('WEB_ORIGIN', origin);
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response('{}')),
  );
  const routes = await import('../app/api/[...path]/route');
  const id = '11111111-1111-4111-8111-111111111111';
  const org = 'v1/organizations/' + id + '/invitations';
  const me = 'v1/me/organization-invitations';
  for (const [method, target, status] of [
    ['GET', org, 200],
    ['GET', me + '?before=' + id, 200],
    ['GET', org + '?before=' + id, 200],
    ['POST', org, 200],
    ['POST', org + '/' + id + '/revoke', 200],
    ['POST', me + '/' + id + '/accept', 200],
    ['POST', me + '/' + id + '/decline', 200],
    ['POST', me + '/' + id + '/revoke', 404],
    ['POST', org + '/' + id + '/accept', 404],
    ['POST', org + '?before=' + id, 404],
    ['GET', me + '?before=' + id + '&before=' + id, 404],
    ['GET', me + '?before=invalid', 404],
    ['GET', me + '/' + id + '/accept', 404],
    ['PATCH', org, 404],
    ['GET', 'v1/me/unrelated', 404],
  ] as const) {
    const path = target.split('?')[0]!.split('/');
    const request = new NextRequest(origin + '/api/' + target, {
      method,
      headers: { origin },
    });
    expect(
      (await routes[method](request, { params: Promise.resolve({ path }) }))
        .status,
    ).toBe(status);
  }
});

test('the browser forwards only personal feed-draft metadata, save and revision-specific delete routes', async () => {
  vi.stubEnv('DEPLOYMENT_ENV', 'development');
  vi.stubEnv('API_INTERNAL_URL', 'http://127.0.0.1:3001');
  vi.stubEnv('WEB_ORIGIN', 'https://staging.raui.ru');
  const upstream = vi.fn(async () => new Response('{}'));
  vi.stubGlobal('fetch', upstream);
  const handlers = await import('../app/api/[...path]/route');
  const id = '11111111-1111-4111-8111-111111111111';
  const own = 'v1/account/feeds/drafts';
  async function route(
    method: 'GET' | 'PUT' | 'DELETE' | 'POST',
    resource: string,
    origin = 'https://staging.raui.ru',
  ) {
    const req = new NextRequest('https://staging.raui.ru/api/' + resource, {
      method,
      headers: { origin },
      ...(method === 'PUT' && { body: '{}' }),
    });
    const response = await handlers[method](req, {
      params: Promise.resolve({
        path: req.nextUrl.pathname.slice(5).split('/'),
      }),
    });
    return response.status;
  }
  expect(await route('GET', own)).toBe(200);
  expect(await route('PUT', own)).toBe(200);
  expect(await route('DELETE', own + '/cian/' + id)).toBe(200);
  expect(await route('PUT', own, 'https://other.example')).toBe(403);
  expect(await route('GET', own + '?owner=' + id)).toBe(404);
  expect(await route('POST', own)).toBe(404);
  expect(await route('DELETE', own + '/unknown/' + id)).toBe(404);
  expect(await route('GET', 'v1/organizations/' + id + '/feeds/drafts')).toBe(
    404,
  );
  expect(upstream).toHaveBeenCalledTimes(3);
});

test('HEAD enforces the read allowlist and never forwards a response body', async () => {
  const origin = 'http://127.0.0.1:3100';
  vi.stubEnv('API_INTERNAL_URL', 'http://127.0.0.1:3101');
  vi.stubEnv('WEB_ORIGIN', origin);
  vi.stubEnv('DEPLOYMENT_ENV', 'local');
  const fetcher = vi.fn(async (_url: string, init: RequestInit) => {
    expect(init.method).toBe('HEAD');
    return new Response('ignored upstream body', { status: 200 });
  });
  vi.stubGlobal('fetch', fetcher);
  const invoke = (action: string) =>
    HEAD(
      new NextRequest(origin + '/api/v1/auth/' + action, {
        method: 'HEAD',
        headers: { origin },
      }),
      { params: Promise.resolve({ path: ['v1', 'auth', action] }) },
    );
  const response = await invoke('last-login');
  expect(response.status).toBe(200);
  expect(response.body).toBeNull();
  expect(response.headers.get('Cache-Control')).toBe('private, no-store');
  const denied = await invoke('logout-all');
  expect(denied.status).toBe(404);
  expect(denied.body).toBeNull();
  expect(fetcher).toHaveBeenCalledTimes(1);
});

test('search, region and quota paths reject mismatched methods or extra segments before forwarding', async () => {
  const origin = 'http://127.0.0.1:3100';
  vi.stubEnv('API_INTERNAL_URL', 'http://127.0.0.1:3101');
  vi.stubEnv('WEB_ORIGIN', origin);
  vi.stubEnv('DEPLOYMENT_ENV', 'local');
  const upstream = vi.fn(async () => new Response(null, { status: 200 }));
  vi.stubGlobal('fetch', upstream);
  for (const path of [
    'search/map',
    'search/selection',
    'search/locations/extra',
    'search/professionals/invalid',
    'regions/extra',
    'regions/moscow/filters/extra',
    'account/collections/other',
    'account/publication-quota/other',
    'account/unknown',
  ]) {
    for (const [method, handler] of [
      ['GET', GET],
      ['HEAD', HEAD],
    ] as const) {
      const result = await handler(
        new NextRequest(origin + '/api/v1/' + path, { method }),
        { params: Promise.resolve({ path: ['v1', ...path.split('/')] }) },
      );
      expect(result.status, path).toBe(404);
    }
  }
  expect(upstream).not.toHaveBeenCalled();
  for (const path of [
    'search/locations',
    'search/countryside/inventory',
    'search/projects',
    'regions/moscow/filters',
    'account/publication-quota',
    'account/listing-drafts/page',
  ]) {
    const result = await HEAD(
      new NextRequest(origin + '/api/v1/' + path, { method: 'HEAD' }),
      { params: Promise.resolve({ path: ['v1', ...path.split('/')] }) },
    );
    expect(result.status, path).toBe(200);
    expect(result.body).toBeNull();
  }
  expect(upstream).toHaveBeenCalledTimes(6);
});

test('reporting a thread message preserves decimal bigint ids', async () => {
  const origin = 'http://127.0.0.1:3100';
  vi.stubEnv('API_INTERNAL_URL', 'http://127.0.0.1:3101');
  vi.stubEnv('WEB_ORIGIN', origin);
  vi.stubEnv('DEPLOYMENT_ENV', 'local');
  const upstream = vi.fn(async () => new Response(null, { status: 201 }));
  vi.stubGlobal('fetch', upstream);
  const thread = '00000000-0000-4000-8000-000000000001';
  const send = (id: string) => {
    const path = ['v1', 'account', 'threads', thread, 'messages', id, 'report'];
    return POST(
      new NextRequest(origin + '/api/' + path.join('/'), {
        method: 'POST',
        headers: { origin, 'Content-Type': 'application/json' },
        body: JSON.stringify({ reason: 'spam' }),
      }),
      { params: Promise.resolve({ path }) },
    );
  };
  for (const id of [thread, '0', '9223372036854775808'])
    expect((await send(id)).status).toBe(404);
  expect((await send('9007199254740993')).status).toBe(201);
  expect(upstream).toHaveBeenCalledTimes(1);
});
