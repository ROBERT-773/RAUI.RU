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
const endpoint = '/v1/admin/professional-review-appeals';
const body = { decision: 'dismiss', explanation: 'Проверены материалы.' };

function request(
  suffix = '',
  method: 'GET' | 'POST' = 'GET',
  requestOrigin = origin,
) {
  const url = new URL('/api' + endpoint + suffix, origin);
  return (method === 'GET' ? GET : POST)(
    new NextRequest(url, {
      method,
      headers: {
        origin: requestOrigin,
        cookie: 'raui_session=synthetic',
        'content-type': 'application/json',
        'x-csrf-token': 'synthetic',
      },
      ...(method === 'POST' && { body: JSON.stringify(body) }),
    }),
    { params: Promise.resolve({ path: url.pathname.split('/').slice(2) }) },
  );
}

test('proxies the approved staff endpoints with session, CSRF, private cache and upstream status', async () => {
  vi.stubEnv('API_INTERNAL_URL', upstream);
  vi.stubEnv('DEPLOYMENT_ENV', 'local');
  vi.stubEnv('WEB_ORIGIN', origin);
  const fetcher = vi
    .fn<typeof fetch>()
    .mockImplementation(async (url, init) => {
      if (url === upstream + endpoint + '?page=2')
        return Response.json({ items: [], page: 2, hasMore: false });
      expect(await new Response(init?.body).json()).toEqual(body);
      return Response.json({ message: 'Conflict' }, { status: 409 });
    });
  vi.stubGlobal('fetch', fetcher);

  const queue = await request('?page=2');
  expect(queue.status).toBe(200);
  expect(queue.headers.get('cache-control')).toBe('private, no-store');
  const decision = await request('/' + id + '/decision', 'POST');
  expect(decision.status).toBe(409);
  expect(decision.headers.get('cache-control')).toBe('private, no-store');
  const [url, options] = fetcher.mock.calls[1]!;
  expect(url).toBe(upstream + endpoint + '/' + id + '/decision');
  expect(options?.cache).toBe('no-store');
  expect(new Headers(options?.headers).get('cookie')).toBe(
    'raui_session=synthetic',
  );
  expect(new Headers(options?.headers).get('x-csrf-token')).toBe('synthetic');
});

test('rejects invalid staff paths, queries, methods and origins before calling upstream', async () => {
  vi.stubEnv('WEB_ORIGIN', origin);
  const fetcher = vi.fn();
  vi.stubGlobal('fetch', fetcher);
  expect((await request('?page=0')).status).toBe(404);
  expect((await request('?page=1&page=2')).status).toBe(404);
  expect((await request('?status=all')).status).toBe(404);
  expect((await request('/' + id + '/decision')).status).toBe(404);
  expect((await request('/invalid-id/decision', 'POST')).status).toBe(404);
  expect((await request('/' + id + '/decision?page=1', 'POST')).status).toBe(
    404,
  );
  expect((await request('', 'POST')).status).toBe(404);
  expect(
    (await request('/' + id + '/decision', 'POST', 'https://other.invalid'))
      .status,
  ).toBe(403);
  expect(fetcher).not.toHaveBeenCalled();
});
