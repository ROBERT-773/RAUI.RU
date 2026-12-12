import { afterEach, expect, test, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { GET, POST } from '../app/api/[...path]/route';
vi.mock('server-only', () => ({}));
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});
const id = '11111111-1111-4111-8111-111111111111';
test.each([
  ['account', 'feeds'],
  ['organizations', id, 'feeds'],
])(
  'browser proxy passes private comparison queries by GET only for %s',
  async (...prefix) => {
    vi.stubEnv('API_INTERNAL_URL', 'http://127.0.0.1:3001');
    vi.stubEnv('DEPLOYMENT_ENV', 'development');
    const fetcher = vi.fn<typeof fetch>(async () =>
      Response.json({ items: [] }),
    );
    vi.stubGlobal('fetch', fetcher);
    const path = ['v1', ...prefix, id, 'runs', id, 'comparison'];
    const route = '/' + path.join('/') + '?after=a%2Bb&limit=20';
    const url = 'https://example.test/api' + route;
    const context = { params: Promise.resolve({ path }) };
    const response = await GET(new NextRequest(url), context);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ items: [] });
    expect(fetcher.mock.calls[0]?.[0]).toBe('http://127.0.0.1:3001' + route);
    expect(
      (
        await POST(
          new NextRequest(url, {
            method: 'POST',
            headers: { origin: 'https://example.test' },
          }),
          context,
        )
      ).status,
    ).toBe(404);
    expect(fetcher).toHaveBeenCalledOnce();
  },
);
