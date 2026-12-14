import { NextRequest } from 'next/server';
import { afterEach, expect, test, vi } from 'vitest';
import { proxy } from '../proxy';

const origin = 'https://raui.ru';
const cookie = 'raui_session=' + 'a'.repeat(43);
function visit(path: string, session = false) {
  vi.stubEnv('SITE_URL', origin);
  vi.stubEnv('DEPLOYMENT_ENV', 'local');
  return proxy(
    new NextRequest(origin + path, {
      headers: session ? { cookie: cookie + '; other=private' } : {},
    }),
  );
}
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});
test('only an explicit staff login URL serves the form to a guest', async () => {
  const fetcher = vi.fn();
  vi.stubGlobal('fetch', fetcher);
  const guest = await visit('/admin/login');
  expect(guest.status).toBe(200);
  expect(guest.headers.get('x-robots-tag')).toContain('noindex');
  for (const path of ['/admin', '/admin/staff?next=evil', '/admin/search']) {
    const r = await visit(path);
    expect(r.status).toBe(303);
    expect(r.headers.get('Location')).toBe(origin + '/account');
    expect(r.headers.get('cache-control')).toContain('no-store');
  }
  expect(fetcher).not.toHaveBeenCalled();
});
test('expired sessions lead to the public account, ordinary users get a generic 403, staff reach the desk', async () => {
  const fetcher = vi.fn(async (_url: string, options: RequestInit) => {
    expect(new Headers(options.headers).get('cookie')).toBe(cookie);
    return Response.json({}, { status: 401 });
  });
  vi.stubGlobal('fetch', fetcher);
  expect((await visit('/admin/login', true)).status).toBe(200);
  expect((await visit('/admin', true)).headers.get('location')).toBe(
    origin + '/account',
  );
  fetcher.mockImplementation(async () => Response.json({}, { status: 403 }));
  for (const path of ['/admin/login', '/admin/staff']) {
    const result = await visit(path, true);
    expect(result.status).toBe(403);
    expect(await result.text()).toBe('Доступ запрещён');
  }
  fetcher.mockImplementation(async () =>
    Response.json({ required: false, assuredUntil: null }),
  );
  expect((await visit('/admin/login', true)).headers.get('location')).toBe(
    origin + '/admin',
  );
  expect((await visit('/admin', true)).headers.get('location')).toBeNull();
  expect((await visit('/account', true)).headers.get('location')).toBeNull();
});
test.each([429, 503])(
  'unavailable staff checks preserve %i without redirect loops',
  async (status) => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => new Response(null, { status })),
    );
    const r = await visit('/admin', true);
    expect(r.status).toBe(status);
    expect(r.headers.get('location')).toBeNull();
    expect(r.headers.get('retry-after')).toBe('60');
  },
);
