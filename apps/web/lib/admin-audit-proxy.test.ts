import { afterEach, expect, test, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { GET, POST } from '../app/api/[...path]/route';
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});
const id = '11111111-1111-4111-8111-111111111111';
const path = ['v1', 'admin', 'audit'];
const ctx = { params: Promise.resolve({ path }) };
const url = 'http://127.0.0.1:3000/api/v1/admin/audit';
test('forwards session scope and returns only safe audit metadata', async () => {
  vi.stubEnv('API_INTERNAL_URL', 'http://127.0.0.1:3001');
  const raw = {
    id: '7',
    action: 'moderation.decided',
    entity_type: 'listing',
    entity_id: id,
    created_at: '2026-11-15T12:00:00.000Z',
    actor_id: id,
    data: { reason: 'Private moderation reason' },
  };
  const fetcher = vi.fn<typeof fetch>().mockResolvedValue(
    Response.json([
      raw,
      {
        ...raw,
        id: '8',
        entity_type: 'user',
        entity_id: 'private@example.test',
      },
    ]),
  );
  vi.stubGlobal('fetch', fetcher);
  const result = await GET(
    new NextRequest(url + '?entityId=' + id + '&after=2', {
      headers: { cookie: 'synthetic=1' },
    }),
    ctx,
  );
  expect(result.status).toBe(200);
  expect(result.headers.get('cache-control')).toContain('no-store');
  expect(fetcher.mock.calls[0]![0]).toBe(
    'http://127.0.0.1:3001/v1/admin/audit?entityId=' + id + '&after=2',
  );
  expect(new Headers(fetcher.mock.calls[0]![1]?.headers).get('cookie')).toBe(
    'synthetic=1',
  );
  const event = {
    id: '7',
    action: 'moderation.decided',
    entityType: 'listing',
    entityId: id,
    createdAt: raw.created_at,
    system: false,
  };
  expect(await result.json()).toEqual([
    event,
    { ...event, id: '8', entityType: 'user', entityId: null },
  ]);
});
test('rejects writes, extra path segments and unsupported query parameters locally', async () => {
  const fetcher = vi.fn();
  vi.stubGlobal('fetch', fetcher);
  expect(
    (await POST(new NextRequest(url, { method: 'POST' }), ctx)).status,
  ).toBe(404);
  expect(
    (
      await GET(new NextRequest(url + '/all'), {
        params: Promise.resolve({ path: [...path, 'all'] }),
      })
    ).status,
  ).toBe(404);
  for (const params of [
    'body=1',
    'entityId=private%40example.test',
    'after=2&after=3',
    'after=-1',
  ]) {
    expect((await GET(new NextRequest(url + '?' + params), ctx)).status).toBe(
      404,
    );
  }
  expect(fetcher).not.toHaveBeenCalled();
});
