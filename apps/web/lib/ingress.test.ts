import { afterEach, expect, test, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { HEAD, POST } from '../app/api/[...path]/route';
import { verifyIdentity } from '@raui/config/ingress';
import { detail, publicProfessional } from './server';
import { GET as avatar } from '../app/professionals/[id]/avatar/route';
import { GET as sitemap } from '../app/sitemap.xml/route';
import { sitemapPage, sitemapIndex } from './sitemap';
vi.mock('server-only', () => ({}));
vi.mock('next/headers', () => ({
  headers: async () => new Headers({ 'x-real-ip': '8.8.8.8' }),
}));
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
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
  const secret = 'synthetic-forwarding-key-'.repeat(2);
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
  const secret = 'synthetic-forwarding-key-'.repeat(2);
  vi.stubEnv('DEPLOYMENT_ENV', 'production');
  vi.stubEnv('API_INTERNAL_URL', 'https://api.internal');
  vi.stubEnv('PROXY_IDENTITY_SECRET', secret);
  vi.stubEnv('TRUSTED_INGRESS_IP_HEADER', 'x-real-ip');
  let requests = 0;
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, options: RequestInit) => {
      const target = new URL(url).pathname;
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
  expect(await index.text()).toContain('/sitemaps/start.xml');
  expect(requests).toBe(2);
});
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

test.each([
  ['v1/regions', 200],
  ['v1/search/region-counts', 200],
  ['v1/search/recent', 200],
  ['v1/account/publication-quota', 401],
  ['v1/account/preferences', 401],
] as const)(
  'HEAD /%s preserves the upstream method and status',
  async (route, status) => {
    vi.stubEnv('DEPLOYMENT_ENV', 'development');
    vi.stubEnv('API_INTERNAL_URL', 'http://127.0.0.1:3001');
    const fetcher = vi.fn(async () => new Response(null, { status }));
    vi.stubGlobal('fetch', fetcher);
    const response = await HEAD(
      new NextRequest('https://staging.raui.ru/api/' + route, {
        method: 'HEAD',
      }),
      { params: Promise.resolve({ path: route.split('/') }) },
    );
    expect(fetcher).toHaveBeenCalledWith(
      'http://127.0.0.1:3001/' + route,
      expect.objectContaining({ method: 'HEAD' }),
    );
    expect(response.status).toBe(status);
    expect(response.body).toBeNull();
  },
);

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
    new NextRequest('https://staging.raui.ru/api/v1/admin/audit'),
    { params: Promise.resolve({ path: ['v1', 'admin', 'audit'] }) },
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
  const { GET, PATCH, POST, DELETE } =
    await import('../app/api/[...path]/route');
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

  const profile = 'v1/search/professional-profile';
  const quota = 'v1/account/publication-quota';
  const agency = profile + '/agency/' + id;
  const handlers = { GET, HEAD, POST, PATCH, DELETE };
  const cases: [string, string[]][] = [
    ['v1/regions', ['GET']],
    [quota, ['GET']],
    [profile, ['GET', 'PATCH']],
    [agency, ['GET', 'PATCH']],
    ['v1/properties', ['POST']],
    ['v1/properties/' + id, ['GET', 'PATCH']],
    ['v1/organizations', ['GET', 'POST']],
    ['v1/organizations/' + id + '/members', ['GET', 'PATCH']],
    ['v1/admin/users', ['GET']],
    ['v1/admin/users/' + id + '/permissions', ['GET', 'PATCH']],
    ['v1/admin/moderation', ['GET']],
    ['v1/admin/moderation/' + id + '/materials', ['GET']],
    ['v1/admin/moderation/' + id + '/media/' + id + '/small', ['GET']],
    ['v1/admin/moderation/' + id + '/decision', ['POST']],
    ['v1/admin/registration-approvals', ['GET']],
    ['v1/admin/registration-approvals/' + id, ['GET']],
    ['v1/admin/registration-approvals/' + id + '/decision', ['POST']],
    ['v1/admin/audit', []],
    ['v1/auth/verification/phone/capabilities', ['GET']],
    ['v1/auth/verification/phone/otp', ['POST']],
    ['v1/search', ['POST']],
    ['v1/search/map', ['POST']],
    ['v1/search/selection', ['POST']],
    ['v1/search/sitemap', ['GET']],
    ['v1/search/sitemap/partitions', ['GET']],
    ['v1/auth/staff-totp/status', ['GET']],
    ['v1/auth/staff-totp/enroll', ['POST']],
    ['v1/auth/staff-totp/activate', ['POST']],
    ['v1/auth/staff-totp/confirm', ['POST']],
    ['v1/auth/staff-totp/confirm/extra', []],
    ['v1/auth/staff-totp/unknown', []],
    ['v1/regions/moscow_oblast/filters', ['GET']],
    ['v1/search/professionals', ['GET']],
    ['v1/search/professionals/' + id, ['GET']],
    ['v1/search/region-counts', ['GET']],
    ['v1/search/recent', ['GET']],
    ['v1/search/locations', ['GET']],
    ['v1/account/preferences', ['GET', 'PATCH']],
    ['v1/account/collections/favorite', ['GET', 'POST']],
    ['v1/account/collections/compare', ['GET', 'POST']],
    ['v1/account/collections/compare/' + id, ['DELETE']],
    ['v1/account/collections/recent', ['GET', 'POST']],
    ['v1/account/notifications', ['GET']],
    ['v1/account/notifications/9007199254740993/read', ['POST']],
    ['v1/account/threads', ['GET']],
    ['v1/account/threads/' + id + '/messages', ['GET', 'POST']],
    ['v1/account/inquiries/' + id, ['POST']],
    ['v1/account/listing-subscriptions', ['GET']],
    ['v1/account/listing-subscriptions/' + id, ['POST']],
    ['v1/account/listing-subscriptions/' + id + '/disable', ['POST']],
    ['v1/account/saved-searches', ['GET', 'POST']],
    ['v1/account/saved-searches/' + id, ['PATCH', 'DELETE']],
    ['v1/account/collections/other', []],
    ['v1/account/listing-subscriptions/' + id + '/other', []],
    ['v1/account/notifications/' + id + '/read', []],
    ['v1/search/professionals/invalid', []],
    ['v1/search/professionals/' + id + '/extra', []],
    ['v1/search/locations/extra', []],
    ['v1/regions/extra', []],
    ['v1/regions/moscow/filters/extra', []],
    [quota + '/extra', []],
    [profile + '/agency', []],
    [profile + '/agency/invalid', []],
    [profile + '/other/' + id, []],
    [agency + '/extra', []],
    ['v1/properties/' + id + '/extra', []],
  ];
  for (const [route, methods] of cases) {
    for (const [method, handler] of Object.entries(handlers)) {
      fetcher.mockClear();
      const response = await handler(
        new NextRequest('https://staging.raui.ru/api/' + route, {
          method,
          headers: {
            origin: 'https://staging.raui.ru',
            cookie: 'session=fixture',
            'x-csrf-token': 'fixture-csrf',
            'idempotency-key': 'stable-key',
          },
          ...(['GET', 'HEAD'].includes(method) ? {} : { body: '{}' }),
        }),
        { params: Promise.resolve({ path: route.split('/') }) },
      );
      if (!methods.includes(method === 'HEAD' ? 'GET' : method)) {
        expect(response.status, method + ' ' + route).toBe(404);
        expect(fetcher).not.toHaveBeenCalled();
        continue;
      }
      expect(response.status, method + ' ' + route).toBe(200);
      expect(response.headers.get('cache-control')).toContain('no-store');
      expect(fetcher).toHaveBeenCalledOnce();
      const [url, init] = fetcher.mock.calls[0]!;
      expect(url).toBe('http://127.0.0.1:3001/' + route);
      expect((init as RequestInit).method).toBe(method);
      if (method === 'HEAD') expect(init).not.toHaveProperty('body');
      const headers = new Headers((init as RequestInit).headers);
      expect(headers.get('cookie')).toBe('session=fixture');
      expect(headers.get('x-csrf-token')).toBe('fixture-csrf');
      expect(headers.get('idempotency-key')).toBe('stable-key');
    }
  }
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

test('profile SSR and avatar use the same visibility check and preserve pagination', async () => {
  vi.stubEnv('DEPLOYMENT_ENV', 'development');
  vi.stubEnv('API_INTERNAL_URL', 'http://127.0.0.1:3001');
  const id = '11111111-1111-4111-8111-111111111111';
  const base = 'http://127.0.0.1:3001/v1/search/professionals/' + id;
  const record = {
    id,
    kind: 'agency',
    name: 'Город <script>',
    avatarUrl: '/professionals/' + id + '/avatar',
    listingCount: 3,
    listingPageCount: 2,
    listings: [],
  };
  let published = true;
  const fetcher = vi.fn(async () =>
    published ? Response.json(record) : new Response(null, { status: 404 }),
  );
  vi.stubGlobal('fetch', fetcher);
  expect(await publicProfessional('a'.repeat(36))).toBeNull();
  expect(fetcher).not.toHaveBeenCalled();
  expect(await publicProfessional(id, 'moscow', 2)).toEqual(record);
  expect(fetcher).toHaveBeenCalledWith(
    base + '?page=2&regionCode=moscow',
    expect.objectContaining({ cache: 'no-store' }),
  );
  const request = new Request('https://example.test' + record.avatarUrl);
  const context = { params: Promise.resolve({ id }) };
  const response = await avatar(request, context);
  expect(response.status).toBe(200);
  expect(response.headers.get('Content-Type')).toContain('image/svg+xml');
  expect(response.headers.get('Cache-Control')).toBe('no-store');
  expect(response.headers.get('Content-Security-Policy')).toContain('sandbox');
  expect(await response.text()).not.toContain('<script>');
  published = false;
  expect(await publicProfessional(id)).toBeNull();
  expect((await avatar(request, context)).status).toBe(404);
});
