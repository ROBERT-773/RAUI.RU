import { NextRequest } from 'next/server';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { backendFetch } from '../../../../../lib/backend';
import { GET } from './route';

vi.mock('../../../../../lib/backend', () => ({ backendFetch: vi.fn() }));

const origin = 'https://raui.example';
const request = (
  step: string,
  search = '',
  headers?: HeadersInit,
  provider = 'google',
) =>
  new NextRequest(
    `${origin}/account/social/${provider}/${step}${search}`,
    headers ? { headers } : {},
  );
const params = (step: string, provider = 'google') => ({
  params: Promise.resolve({ provider, step }),
});

beforeEach(() => {
  vi.stubEnv('WEB_ORIGIN', origin);
  vi.mocked(backendFetch).mockReset();
});
afterEach(() => vi.unstubAllEnvs());

it.each([
  ['google', 'https://accounts.google.com/o/oauth2/v2/auth'],
  ['telegram', 'https://oauth.telegram.org/auth'],
  ['vk', 'https://id.vk.ru/authorize'],
])(
  'allows a same-origin %s launch and only forwards expected cookies',
  async (provider, endpoint) => {
    const destination = `${endpoint}?state=safe`;
    const headers = new Headers();
    headers.append('Set-Cookie', 'raui_social_flow=safe; HttpOnly');
    headers.append('Set-Cookie', 'unrelated=session-value; HttpOnly');
    vi.mocked(backendFetch).mockResolvedValue(
      Response.json({ authorizationUrl: destination }, { headers }),
    );

    const response = await GET(
      request(
        'start',
        '',
        {
          'sec-fetch-site': 'same-origin',
          'sec-fetch-mode': 'navigate',
          Cookie: 'unrelated=secret; raui_session=session',
        },
        provider,
      ),
      params('start', provider),
    );
    expect(response.status).toBe(303);
    expect(response.headers.get('Location')).toBe(destination);
    expect(response.headers.getSetCookie()).toEqual([
      'raui_social_flow=safe; HttpOnly',
    ]);
    expect(response.headers.get('Referrer-Policy')).toBe('no-referrer');
    const [target, , forwarded] = vi.mocked(backendFetch).mock.calls[0]!;
    expect(target).toBe(`/v1/auth/social/${provider}/start`);
    expect(forwarded?.method).toBe('POST');
    expect(new Headers(forwarded?.headers).get('Cookie')).toBe(
      'raui_session=session',
    );
    expect(new Headers(forwarded?.headers).get('Origin')).toBe(origin);
  },
);

it('keeps an existing provider session and redirects cancellation to the recoverable sign-in state', async () => {
  const headers = { 'Set-Cookie': 'raui_session=mock-session; HttpOnly' };
  vi.mocked(backendFetch)
    .mockResolvedValueOnce(Response.json({ status: 'signed-in' }, { headers }))
    .mockResolvedValueOnce(Response.json({ status: 'failed' }));
  const signIn = await GET(
    request('callback', '?state=state&code=mock-code', undefined, 'telegram'),
    params('callback', 'telegram'),
  );
  expect(signIn.headers.get('Location')).toBe(
    `${origin}/account?social=profile-ready`,
  );
  expect(signIn.headers.getSetCookie()).toEqual([headers['Set-Cookie']]);

  const cancelled = await GET(
    request('callback', '?state=state&error=access_denied', undefined, 'vk'),
    params('callback', 'vk'),
  );
  expect(backendFetch).toHaveBeenLastCalledWith(
    '/v1/auth/social/vk/callback?state=state&error=access_denied',
    expect.any(Headers),
    expect.objectContaining({ signal: expect.any(AbortSignal) }),
  );
  expect(cancelled.headers.get('Location')).toBe(
    `${origin}/account?social=failed`,
  );
  expect(cancelled.headers.getSetCookie()).toEqual([]);
});

it('does not forward MAX to an invented OAuth endpoint', async () => {
  const response = await GET(
    request('start', '', undefined, 'max'),
    params('start', 'max'),
  );
  expect(response.headers.get('Location')).toBe(
    `${origin}/account?social=failed`,
  );
  expect(backendFetch).not.toHaveBeenCalled();
});

it('rejects unsolicited starts and provider redirects outside the fixed endpoint', async () => {
  const unsolicited = await GET(
    request('start', '', {
      'sec-fetch-site': 'cross-site',
      'sec-fetch-mode': 'navigate',
    }),
    params('start'),
  );
  expect(unsolicited.headers.get('Location')).toBe(
    `${origin}/account?social=failed`,
  );
  expect(backendFetch).not.toHaveBeenCalled();

  vi.mocked(backendFetch).mockResolvedValue(
    Response.json({ authorizationUrl: 'https://example.net/' }),
  );
  const response = await GET(request('start'), params('start'));
  expect(response.headers.get('Location')).toBe(
    `${origin}/account?social=failed`,
  );
});

it('keeps upstream codes out of the landing address and rejects repeated authentication query fields', async () => {
  const duplicate = await GET(
    request('callback', '?state=state&code=existing&code=duplicate'),
    params('callback'),
  );
  expect(duplicate.headers.get('Location')).toBe(
    `${origin}/account?social=failed`,
  );
  expect(backendFetch).not.toHaveBeenCalled();

  vi.mocked(backendFetch).mockResolvedValue(
    Response.json({ status: 'profile-ready' }),
  );
  const response = await GET(
    request(
      'callback',
      '?state=state&code=one-time&next=https%3A%2F%2Fexample.net',
      { 'user-agent': 'test browser' },
    ),
    params('callback'),
  );
  expect(vi.mocked(backendFetch).mock.calls[0]?.[0]).toBe(
    '/v1/auth/social/google/callback?state=state&code=one-time',
  );
  expect(
    new Headers(vi.mocked(backendFetch).mock.calls[0]?.[2]?.headers).get(
      'user-agent',
    ),
  ).toBe('test browser');
  expect(response.headers.get('Location')).toBe(
    `${origin}/account?action=register&social=profile-ready`,
  );
});
