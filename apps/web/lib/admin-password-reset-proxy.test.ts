import { afterEach, expect, test, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { GET, POST } from '../app/api/[...path]/route';

const origin = 'http://127.0.0.1:3000';
const api = 'http://127.0.0.1:3001';
const id = '11111111-1111-4111-8111-111111111111';
const target = 'v1/admin/users/' + id + '/password-reset';
const body = JSON.stringify({
  expectedActorId: '22222222-2222-4222-8222-222222222222',
  expectedEmail: 'demo@example.test',
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

function request(path: string, method = 'POST', from = origin) {
  const post = method === 'POST';
  const handler = post ? POST : GET;
  return handler(
    new NextRequest(origin + '/api/' + path, {
      method,
      headers: {
        origin: from,
        cookie: 'raui_session=synthetic',
        'x-csrf-token': 'synthetic',
        'content-type': 'application/json',
      },
      ...(post && { body }),
    }),
    { params: Promise.resolve({ path: path.split('?')[0]!.split('/') }) },
  );
}

test('forwards only a same-origin reset request with the session and CSRF header', async () => {
  vi.stubEnv('API_INTERNAL_URL', api);
  vi.stubEnv('WEB_ORIGIN', origin);
  const fetcher = vi
    .fn<typeof fetch>()
    .mockResolvedValue(Response.json({ accepted: true }));
  vi.stubGlobal('fetch', fetcher);
  const result = await request(target);
  expect(result.status).toBe(200);
  expect(await result.json()).toEqual({ accepted: true });
  expect(fetcher).toHaveBeenCalledTimes(1);
  const [url, init] = fetcher.mock.calls[0]!;
  expect(url).toBe(api + '/' + target);
  expect(init?.method).toBe('POST');
  const headers = new Headers(init?.headers);
  expect(headers.get('cookie')).toBe('raui_session=synthetic');
  expect(headers.get('x-csrf-token')).toBe('synthetic');
  expect(await new Response(init?.body).text()).toBe(body);
});

test('rejects other operations, invalid identifiers and cross-origin sends locally', async () => {
  vi.stubEnv('WEB_ORIGIN', origin);
  const fetcher = vi.fn();
  vi.stubGlobal('fetch', fetcher);
  for (const path of [
    target.replace(id, 'unknown'),
    target + '/extra',
    target + '?email=other',
    target.replace('users', 'listings'),
    target.replace('password-reset', 'password'),
    target.replace('v1', 'v2'),
  ])
    expect((await request(path)).status).toBe(404);
  expect((await request(target, 'GET')).status).toBe(404);
  expect(
    (await request(target, 'POST', 'https://other.example.test')).status,
  ).toBe(403);
  expect(fetcher).not.toHaveBeenCalled();
});
