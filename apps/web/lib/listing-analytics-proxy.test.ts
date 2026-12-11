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
