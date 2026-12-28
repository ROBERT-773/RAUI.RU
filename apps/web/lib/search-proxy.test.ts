import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { GET, POST } from '../app/api/[...path]/route';

vi.mock('server-only', () => ({}));

const origin = 'http://127.0.0.1:3100';
const api = 'http://127.0.0.1:3101';
const searches = ['v1/search', 'v1/search/map', 'v1/search/selection'];
const review =
  'v1/search/professionals/502e551b-68c2-48ad-855e-cb9f1ea4ec1a/reviews';
const fetcher = vi.fn<typeof fetch>();

beforeEach(() => {
  vi.stubEnv('DEPLOYMENT_ENV', 'local');
  vi.stubEnv('WEB_ORIGIN', origin);
  vi.stubEnv('API_INTERNAL_URL', api);
  fetcher
    .mockReset()
    .mockImplementation(async () =>
      Response.json({ items: [] }, { status: 201 }),
    );
  vi.stubGlobal('fetch', fetcher);
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

function request(
  path: string,
  from: string | null = origin,
  method: 'GET' | 'POST' = 'POST',
  withProof = true,
) {
  const url = new URL('/api/' + path, origin);
  return { GET, POST }[method](
    new NextRequest(url, {
      method,
      headers: {
        ...(from && { origin: from }),
        'content-type': 'application/json',
        cookie: 'raui_session=synthetic',
        ...(withProof && { 'x-csrf-token': 'synthetic' }),
        'idempotency-key': 'synthetic',
        authorization: 'Bearer synthetic',
      },
      ...(method === 'POST' && { body: JSON.stringify({ limit: 1 }) }),
    }),
    { params: Promise.resolve({ path: url.pathname.split('/').slice(2) }) },
  );
}

test('a browser session without a CSRF token cannot turn public search into an authenticated POST', async () => {
  fetcher.mockImplementationOnce(async (_url, init) =>
    Response.json(
      {},
      { status: new Headers(init?.headers).has('cookie') ? 403 : 201 },
    ),
  );
  const result = await request('v1/search', origin, 'POST', false);
  expect(result.status).toBe(201);
  expect(fetcher).toHaveBeenCalledTimes(1);
});

test.each(searches)(
  '%s reads anonymously even when the browser sends a session',
  async (path) => {
    const response = await request(path + '?limit=1');
    expect(response.status).toBe(201);
    expect(await response.json()).toEqual({ items: [] });
    expect(fetcher).toHaveBeenCalledTimes(1);
    const [target, init] = fetcher.mock.calls[0]!;
    expect(target).toBe(api + '/' + path + '?limit=1');
    expect(init?.method).toBe('POST');
    expect(Object.fromEntries(new Headers(init?.headers))).toEqual({
      'content-type': 'application/json',
      origin,
    });
    expect(await new Response(init?.body).json()).toEqual({ limit: 1 });
  },
);

test.each(searches)(
  '%s rejects absent or foreign origins and invalid routes before forwarding',
  async (path) => {
    expect((await request(path, null)).status).toBe(403);
    expect((await request(path, 'https://other.example')).status).toBe(403);
    expect((await request(path, origin, 'GET')).status).toBe(404);
    expect((await request(path + '/extra')).status).toBe(404);
    expect(fetcher).not.toHaveBeenCalled();
  },
);

test('a professional review in the search namespace retains session and CSRF protection', async () => {
  expect((await request(review, 'https://other.example')).status).toBe(403);
  expect(fetcher).not.toHaveBeenCalled();
  fetcher.mockResolvedValueOnce(Response.json({}, { status: 403 }));
  expect((await request(review)).status).toBe(403);
  expect(fetcher).toHaveBeenCalledTimes(1);
  const [target, init] = fetcher.mock.calls[0]!;
  expect(target).toBe(api + '/' + review);
  expect(Object.fromEntries(new Headers(init?.headers))).toEqual({
    origin,
    'content-type': 'application/json',
    cookie: 'raui_session=synthetic',
    'x-csrf-token': 'synthetic',
    'idempotency-key': 'synthetic',
  });
});

test('public search forwards rate limiting without another attempt', async () => {
  fetcher.mockResolvedValueOnce(
    Response.json({}, { status: 429, headers: { 'Retry-After': '17' } }),
  );
  const response = await request('v1/search');
  expect(response.status).toBe(429);
  expect(response.headers.get('Retry-After')).toBe('17');
  expect(fetcher).toHaveBeenCalledTimes(1);
});
