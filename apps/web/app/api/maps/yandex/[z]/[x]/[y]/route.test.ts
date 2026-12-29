import { afterEach, beforeEach, expect, test, vi } from 'vitest';

const origin = 'http://127.0.0.1:3100';
const configuredKey = 'test-secret&lang=never';
const coords = { z: '16', x: '39615', y: '20551' };
const png = Uint8Array.from(
  Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIHWP4z8DwHwAFgAI/ScL/9QAAAABJRU5ErkJggg==',
    'base64',
  ),
);

function request(headers: HeadersInit = { 'Sec-Fetch-Site': 'same-origin' }) {
  return new Request(origin + '/api/maps/yandex/16/39615/20551?lang=other', {
    headers,
  });
}

function pngResponse() {
  return new Response(png, { headers: { 'Content-Type': 'image/png' } });
}

beforeEach(() => {
  vi.resetModules();
  vi.stubEnv('SITE_URL', origin);
  vi.stubEnv('YANDEX_MAPS_TILE_KEY', configuredKey);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

test('forwards only fixed HTTPS tile parameters and never returns upstream details', async () => {
  const fetch = vi.fn<(url: URL, options: RequestInit) => Promise<Response>>(
    async () => pngResponse(),
  );
  vi.stubGlobal('fetch', fetch);
  const { GET } = await import('./route');
  const result = await GET(request(), { params: Promise.resolve(coords) });

  const [url, options] = fetch.mock.calls[0]!;
  expect(url.origin + url.pathname).toBe(
    'https://tiles.api-maps.yandex.ru/v1/tiles/',
  );
  expect(Object.fromEntries(url.searchParams)).toEqual({
    ...coords,
    l: 'map',
    lang: 'ru_RU',
    projection: 'web_mercator',
    apikey: configuredKey,
  });
  expect(options).toMatchObject({ redirect: 'error', cache: 'no-store' });
  expect(result.headers.get('cache-control')).toBe('no-store');
  expect(result.headers.get('cross-origin-resource-policy')).toBe(
    'same-origin',
  );
  expect(result.headers.get('content-type')).toBe('image/png');
  expect(new Uint8Array(await result.arrayBuffer())).toEqual(png);
});

test('cross-origin requests, bad coordinates and missing configuration cannot consume upstream quota', async () => {
  const fetch = vi.fn(async () => pngResponse());
  vi.stubGlobal('fetch', fetch);
  const { GET } = await import('./route');
  const params = Promise.resolve(coords);
  expect((await GET(request({}), { params })).status).toBe(403);
  expect(
    (
      await GET(
        request({
          'Sec-Fetch-Site': 'cross-site',
          Referer: origin + '/search',
        }),
        { params },
      )
    ).status,
  ).toBe(403);
  expect(
    (
      await GET(request({ Referer: 'https://other.invalid/search' }), {
        params,
      })
    ).status,
  ).toBe(403);
  for (const invalid of [
    { z: '21', x: '0', y: '0' },
    { z: '1', x: '2', y: '0' },
    { z: '2', x: '1', y: '8' },
    { z: '2', x: '-1', y: '0' },
    { z: '2', x: '1a', y: '0' },
  ]) {
    expect(
      (await GET(request(), { params: Promise.resolve(invalid) })).status,
    ).toBe(400);
  }
  vi.stubEnv('YANDEX_MAPS_TILE_KEY', '');
  expect(
    (await GET(request({ Referer: origin + '/search' }), { params })).status,
  ).toBe(404);
  expect(fetch).not.toHaveBeenCalled();
});

test('a same-origin referer can load tiles, while upstream HTML and non-PNG bytes never surface', async () => {
  const fetch = vi
    .fn()
    .mockResolvedValueOnce(pngResponse())
    .mockResolvedValueOnce(
      new Response(configuredKey, { headers: { 'Content-Type': 'text/html' } }),
    )
    .mockResolvedValueOnce(
      new Response(configuredKey, { headers: { 'Content-Type': 'image/png' } }),
    );
  vi.stubGlobal('fetch', fetch);
  const { GET } = await import('./route');
  const context = { params: Promise.resolve(coords) };
  expect(
    (await GET(request({ Referer: origin + '/search' }), context)).status,
  ).toBe(200);
  for (let i = 0; i < 2; i++) {
    const result = await GET(request(), context);
    expect(result.status).toBe(502);
    expect(await result.text()).toBe('');
  }
});

test('concurrency and the rolling provider limit hold under a burst', async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] });
  const fetch = vi.fn(
    () =>
      new Promise<Response>((resolve) =>
        setTimeout(() => resolve(pngResponse()), 10),
      ),
  );
  vi.stubGlobal('fetch', fetch);
  const { GET } = await import('./route');
  const pending = Array.from({ length: 34 }, () =>
    GET(request(), { params: Promise.resolve(coords) }),
  );
  await vi.advanceTimersByTimeAsync(0);
  expect(fetch).toHaveBeenCalledTimes(12);
  await vi.advanceTimersByTimeAsync(999);
  expect(fetch).toHaveBeenCalledTimes(30);
  await vi.advanceTimersByTimeAsync(51);
  expect(fetch).toHaveBeenCalledTimes(34);
  expect((await Promise.all(pending)).every((result) => result.ok)).toBe(true);
});

test('tile failures distinguish HTTP, invalid data and DNS without logging private fields', async () => {
  const log = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  try {
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValueOnce(new Response('private', { status: 429 }))
        .mockResolvedValueOnce(
          new Response('private', { headers: { 'Content-Type': 'image/png' } }),
        )
        .mockRejectedValueOnce(
          new TypeError(configuredKey, { cause: { code: 'ENOTFOUND' } }),
        ),
    );
    const { GET } = await import('./route');
    for (const reason of ['http', 'signature', 'dns']) {
      const response = await GET(request(), {
        params: Promise.resolve(coords),
      });
      expect(response.status).toBe(502);
      expect(await response.text()).toBe('');
      const event = JSON.parse(String(log.mock.calls.at(-1)?.[0]));
      expect(event).toEqual({
        event: 'map-tile-failure',
        reason,
        status: 502,
        phase: 'fetch',
        queueMs: expect.any(Number),
        fetchMs: expect.any(Number),
        ...(reason === 'dns'
          ? {}
          : { upstreamStatus: reason === 'http' ? 429 : 200 }),
      });
    }
    expect(log).toHaveBeenCalledTimes(3);
    expect(JSON.stringify(log.mock.calls)).not.toContain(configuredKey);
  } finally {
    log.mockRestore();
  }
});

test('a broken response stream records only the known upstream status and category', async () => {
  const log = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  try {
    const upstream = pngResponse();
    vi.spyOn(upstream, 'arrayBuffer').mockRejectedValueOnce(
      new Error(configuredKey),
    );
    vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(upstream));
    const { GET } = await import('./route');
    const response = await GET(request(), { params: Promise.resolve(coords) });
    expect(response.status).toBe(502);
    expect(await response.text()).toBe('');
    expect(JSON.parse(String(log.mock.calls[0]?.[0]))).toMatchObject({
      reason: 'body',
      upstreamStatus: 200,
      status: 502,
    });
    expect(JSON.stringify(log.mock.calls)).not.toContain(configuredKey);
  } finally {
    log.mockRestore();
  }
});

test('an aborted request never consumes a provider slot or exposes its reason', async () => {
  const log = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  try {
    const fetch = vi.fn();
    vi.stubGlobal('fetch', fetch);
    const { GET } = await import('./route');
    const signal = AbortSignal.abort(new Error(configuredKey));
    const response = await GET(new Request(request(), { signal }), {
      params: Promise.resolve(coords),
    });
    expect(response.status).toBe(504);
    expect(fetch).not.toHaveBeenCalled();
    expect(JSON.parse(String(log.mock.calls[0]?.[0]))).toMatchObject({
      reason: 'cancelled',
      phase: 'queue',
      status: 504,
    });
    expect(JSON.stringify(log.mock.calls)).not.toContain(configuredKey);
  } finally {
    log.mockRestore();
  }
});
