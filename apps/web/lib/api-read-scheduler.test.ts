import { afterEach, expect, test, vi } from 'vitest';

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.resetModules();
});

test('honors Retry-After and retries a read automatically', async () => {
  vi.useFakeTimers();
  const fetcher = vi
    .fn<typeof fetch>()
    .mockResolvedValueOnce(
      new Response(null, { status: 429, headers: { 'Retry-After': '1' } }),
    )
    .mockResolvedValueOnce(new Response(null, { status: 200 }));
  vi.stubGlobal('fetch', fetcher);
  const { fetchApiRead } = await import('./api-read-scheduler');
  const result = fetchApiRead('/api/v1/regions', {});
  await vi.advanceTimersByTimeAsync(999);
  expect(fetcher).toHaveBeenCalledTimes(1);
  await vi.advanceTimersByTimeAsync(1);
  expect(fetcher).toHaveBeenCalledTimes(2);
  expect((await result).status).toBe(200);
});

test('uses increasing retry delays without a header and stops after two retries', async () => {
  vi.useFakeTimers();
  vi.spyOn(Math, 'random').mockReturnValue(0);
  const fetcher = vi.fn(async () => new Response(null, { status: 429 }));
  vi.stubGlobal('fetch', fetcher);
  const { fetchApiRead } = await import('./api-read-scheduler');
  const result = fetchApiRead('/api/v1/regions', {});
  await vi.advanceTimersByTimeAsync(399);
  expect(fetcher).toHaveBeenCalledTimes(1);
  await vi.advanceTimersByTimeAsync(1);
  expect(fetcher).toHaveBeenCalledTimes(2);
  await vi.advanceTimersByTimeAsync(799);
  expect(fetcher).toHaveBeenCalledTimes(2);
  await vi.advanceTimersByTimeAsync(1);
  expect(fetcher).toHaveBeenCalledTimes(3);
  expect((await result).status).toBe(429);
});

test('a long cooldown blocks new reads without more network traffic until it expires', async () => {
  vi.useFakeTimers();
  const fetcher = vi
    .fn<typeof fetch>()
    .mockResolvedValueOnce(
      new Response(null, { status: 429, headers: { 'Retry-After': '30' } }),
    )
    .mockResolvedValueOnce(new Response(null, { status: 200 }));
  vi.stubGlobal('fetch', fetcher);
  const { fetchApiRead } = await import('./api-read-scheduler');
  expect((await fetchApiRead('/api/v1/regions', {})).status).toBe(429);
  const queued = await Promise.all(
    Array.from({ length: 10 }, () => fetchApiRead('/api/v1/listings', {})),
  );
  expect(
    queued.every(
      (r) => r.status === 429 && r.headers.get('Retry-After') === '30',
    ),
  ).toBe(true);
  expect(fetcher).toHaveBeenCalledTimes(1);
  await vi.advanceTimersByTimeAsync(30_000);
  expect((await fetchApiRead('/api/v1/listings', {})).status).toBe(200);
  expect(fetcher).toHaveBeenCalledTimes(2);
});

test('limits concurrent network reads to four and lets the queue drain', async () => {
  const complete: (() => void)[] = [];
  let active = 0;
  let peak = 0;
  const fetcher = vi.fn(async () => {
    active++;
    peak = Math.max(peak, active);
    await new Promise<void>((resolve) => complete.push(resolve));
    active--;
    return new Response(null, { status: 200 });
  });
  vi.stubGlobal('fetch', fetcher);
  const { fetchApiRead } = await import('./api-read-scheduler');
  const results = Array.from({ length: 12 }, (_, index) =>
    fetchApiRead(`/api/v1/regions?i=${index}`, {}),
  );
  for (const emitted of [4, 8, 12]) {
    await vi.waitFor(() => expect(fetcher).toHaveBeenCalledTimes(emitted));
    for (const resolve of complete.splice(0)) resolve();
  }
  expect((await Promise.all(results)).every((result) => result.ok)).toBe(true);
  expect(peak).toBe(4);
});
