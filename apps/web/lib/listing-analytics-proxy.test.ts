import { afterEach, expect, test, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { GET, POST } from '../app/api/[...path]/route';

vi.mock('server-only', () => ({}));

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

const id = '11111111-1111-4111-8111-111111111111';
const origin = 'http://localhost:3100';
const upstream = 'http://127.0.0.1:3101';

function request(target: string, method: 'GET' | 'POST' = 'GET') {
  const url = new URL('/api/v1/analytics/' + target, origin);
  return (method === 'GET' ? GET : POST)(
    new NextRequest(url, {
      method,
      headers: { cookie: 'raui_session=synthetic' },
    }),
    { params: Promise.resolve({ path: url.pathname.split('/').slice(2) }) },
  );
}

test('proxies the exact authenticated listing report and preserves private cache policy and errors', async () => {
  vi.stubEnv('API_INTERNAL_URL', upstream);
  vi.stubEnv('DEPLOYMENT_ENV', 'local');
  const result = {
    period: { startDate: '2026-11-28', endDate: '2026-12-11' },
    daily: [],
  };
  const fetcher = vi
    .fn<typeof fetch>()
    .mockResolvedValueOnce(Response.json(result))
    .mockResolvedValueOnce(
      Response.json({ message: 'Forbidden' }, { status: 403 }),
    );
  vi.stubGlobal('fetch', fetcher);

  const response = await request('listings/' + id);
  expect(response.status).toBe(200);
  expect(response.headers.get('cache-control')).toBe('private, no-store');
  expect(await response.json()).toEqual(result);
  const [url, options] = fetcher.mock.calls[0]!;
  expect(url).toBe(upstream + '/v1/analytics/listings/' + id);
  expect(new Headers(options?.headers).get('cookie')).toBe(
    'raui_session=synthetic',
  );
  expect(options?.cache).toBe('no-store');

  const forbidden = await request('listings/' + id);
  expect(forbidden.status).toBe(403);
  expect(forbidden.headers.get('cache-control')).toBe('private, no-store');
});

test('rejects unknown listing-report selectors without forwarding them', async () => {
  const fetcher = vi.fn();
  vi.stubGlobal('fetch', fetcher);
  expect((await request('listings/not-an-id')).status).toBe(404);
  expect((await request('listings/' + id + '?period=7')).status).toBe(404);
  expect((await request('listings/' + id + '/private')).status).toBe(404);
  expect((await request('listings/' + id, 'POST')).status).toBe(404);
  expect(fetcher).not.toHaveBeenCalled();
});

test('forwards a same-origin listing event with the session and leaves CSRF validation to the API', async () => {
  vi.stubEnv('API_INTERNAL_URL', upstream);
  vi.stubEnv('DEPLOYMENT_ENV', 'local');
  vi.stubEnv('WEB_ORIGIN', origin);
  const fetcher = vi
    .fn<typeof fetch>()
    .mockResolvedValue(new Response(null, { status: 201 }));
  vi.stubGlobal('fetch', fetcher);
  const target = origin + '/api/v1/analytics/events';
  const context = {
    params: Promise.resolve({ path: ['v1', 'analytics', 'events'] }),
  };
  const options = {
    method: 'POST',
    body: JSON.stringify({ listingId: id }),
    headers: {
      origin,
      cookie: 'raui_session=synthetic',
      'x-csrf-token': 'test-token',
      'content-type': 'application/json',
    },
  };
  expect((await POST(new NextRequest(target, options), context)).status).toBe(
    201,
  );
  const [url, forwarded] = fetcher.mock.calls[0]!;
  expect(url).toBe(upstream + '/v1/analytics/events');
  expect(new Headers(forwarded?.headers).get('cookie')).toBe(
    'raui_session=synthetic',
  );
  expect(new Headers(forwarded?.headers).get('x-csrf-token')).toBe(
    'test-token',
  );
  expect(
    (
      await POST(
        new NextRequest(target, {
          ...options,
          headers: { ...options.headers, origin: 'https://other.example' },
        }),
        context,
      )
    ).status,
  ).toBe(403);
  expect(
    (await POST(new NextRequest(target + '?extra=1', options), context)).status,
  ).toBe(404);
  expect(fetcher).toHaveBeenCalledTimes(1);
});
