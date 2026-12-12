import { afterEach, expect, test, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { GET, PATCH, POST } from '../app/api/[...path]/route';

vi.mock('server-only', () => ({}));
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

const org = '11111111-1111-4111-8111-111111111111';
const building = '22222222-2222-4222-8222-222222222222';
const origin = 'http://localhost:3100';
const upstream = 'http://127.0.0.1:3001';
const project = {
  organizationId: org,
  name: 'Тестовый ЖК',
  address: {
    locality: 'Город',
    formatted: 'Тестовый проезд, 1',
    latitude: 55.7,
    longitude: 37.6,
  },
};
const completion = { version: 1, completionStatus: 'completed' };

function request(
  method: 'GET' | 'POST' | 'PATCH',
  target: string,
  sender = origin,
) {
  const url = new URL('/api/v1/structures/' + target, origin);
  return { GET, POST, PATCH }[method](
    new NextRequest(url, {
      method,
      headers: {
        cookie: 'raui_session=test-session',
        origin: sender,
        'content-type': 'application/json',
        'x-csrf-token': 'test-csrf',
        'idempotency-key': 'test-attempt',
      },
      ...(method !== 'GET'
        ? { body: JSON.stringify(method === 'PATCH' ? completion : project) }
        : {}),
    }),
    { params: Promise.resolve({ path: url.pathname.split('/').slice(2) }) },
  );
}
function withUpstream(response: Response) {
  vi.stubEnv('API_INTERNAL_URL', upstream);
  vi.stubEnv('WEB_ORIGIN', origin);
  vi.stubEnv('DEPLOYMENT_ENV', 'local');
  const fetcher = vi.fn<typeof fetch>(async () => response.clone());
  vi.stubGlobal('fetch', fetcher);
  return fetcher;
}
test.each([
  ['GET', org, 200],
  ['POST', 'complexes', 201],
  ['POST', 'buildings', 201],
  ['POST', 'sections', 201],
  ['POST', 'floors', 201],
  ['PATCH', 'buildings/' + building, 200],
] as const)(
  'developer projects forward authenticated %s requests to %s',
  async (method, target, status) => {
    const fetcher = withUpstream(
      Response.json({ result: 'accepted' }, { status }),
    );
    const response = await request(method, target);
    expect(response.status).toBe(status);
    expect(await response.json()).toEqual({ result: 'accepted' });
    expect(response.headers.get('cache-control')).toContain('no-store');
    expect(fetcher).toHaveBeenCalledOnce();
    const [url, init] = fetcher.mock.calls[0]!;
    expect(url).toBe(upstream + '/v1/structures/' + target);
    expect(init?.method).toBe(method);
    const headers = new Headers(init?.headers);
    expect(headers.get('cookie')).toBe('raui_session=test-session');
    if (method !== 'GET') {
      expect(headers.get('origin')).toBe(origin);
      expect(headers.get('x-csrf-token')).toBe('test-csrf');
      expect(headers.get('idempotency-key')).toBe('test-attempt');
      expect(
        JSON.parse(new TextDecoder().decode(init?.body as ArrayBuffer)),
      ).toEqual(method === 'PATCH' ? completion : project);
    }
  },
);
test('developer project routes preserve private API failures and reject other paths and methods', async () => {
  const fetcher = withUpstream(
    Response.json({ message: 'Forbidden' }, { status: 403 }),
  );
  expect((await request('GET', org)).status).toBe(403);
  expect(
    (await request('POST', 'complexes', 'http://localhost:3200')).status,
  ).toBe(403);
  expect(
    (await request('PATCH', 'buildings/' + building, 'http://localhost:3200'))
      .status,
  ).toBe(403);
  for (const [method, target] of [
    ['GET', 'complexes'],
    ['POST', org],
    ['GET', 'not-an-id'],
    ['GET', org + '/floors'],
    ['GET', org + '?page=2'],
    ['POST', 'complexes?draft=1'],
    ['GET', 'buildings'],
    ['GET', 'sections'],
    ['GET', 'floors'],
    ['PATCH', 'buildings/not-an-id'],
    ['PATCH', 'buildings/' + building + '?draft=1'],
    ['PATCH', 'sections/' + building],
    ['PATCH', 'buildings/' + building + '/extra'],
  ] as const) {
    expect((await request(method, target)).status).toBe(404);
  }
  expect(fetcher).toHaveBeenCalledOnce();
});
