import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { api, ApiError } from './client';
import { listingRequestTimeout } from './listing-request';
import { listingUploadAttempt } from './listing-upload-attempt';

const csrf = '/api/v1/auth/csrf';
const image = {
  listingId: 'draft',
  filename: '1.jpg',
  mime: 'image/jpeg',
  base64: 'AA==',
};
const reply = (data: unknown, status = 200) => ({
  ok: status < 400,
  status,
  headers: new Headers(),
  json: async () => data,
});
const token = { csrfToken: 'current' };
type TestFetch = (
  url: string,
  init: RequestInit,
) => Promise<ReturnType<typeof reply>>;
const stalled = () => new Promise<never>(() => {});

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  sessionStorage.clear();
});

test('a lost photo receipt keeps the same key on explicit retry, even after a slow upload', async () => {
  const file = new File(['test'], image.filename, { type: image.mime });
  const attempt = (fallback: string) =>
    listingUploadAttempt('draft', 'photo', file, image.base64, fallback);
  const first = await attempt('initial-key');
  let submissions = 0;
  const request = vi.fn<TestFetch>(async (url) => {
    if (url === csrf) return reply(token);
    if (++submissions === 1) return reply(stalled());
    return reply({ id: 'existing' });
  });
  vi.stubGlobal('fetch', request);
  const send = (idempotencyKey: string) =>
    api('v1/media', 'POST', image, { idempotencyKey });
  const failure = expect(send(first.key)).rejects.toBeInstanceOf(TypeError);
  await vi.advanceTimersByTimeAsync(120_000);
  const sent = request.mock.calls[1]![1];
  expect(sent.signal?.aborted).toBe(false);
  await vi.advanceTimersByTimeAsync(180_000);
  await failure;
  expect(sent.signal?.aborted).toBe(true);
  expect(submissions).toBe(1);
  const second = await attempt('replacement');
  await expect(send(second.key)).resolves.toEqual({ id: 'existing' });
  expect(request.mock.calls[3]![1]).toMatchObject({
    headers: { 'Idempotency-Key': 'initial-key' },
    body: sent.body,
  });
  second.clear();
  expect(vi.getTimerCount()).toBe(0);
});

test.each([
  ['v1/listings/draft', 'PATCH', { version: 1 }],
  ['v1/listings/draft/transitions', 'POST', { status: 'moderation' }],
  ['v1/media/listing/draft', 'GET', undefined],
] as const)(
  'a stalled request for %s stops without replay',
  async (path, method, body) => {
    let signal: AbortSignal | undefined;
    const request = vi.fn(async (url: string, init: RequestInit) => {
      if (url === csrf) return reply(token);
      signal = init.signal ?? undefined;
      return stalled();
    });
    vi.stubGlobal('fetch', request);
    const failure = expect(api(path, method, body)).rejects.toBeInstanceOf(
      TypeError,
    );
    await vi.advanceTimersByTimeAsync(45_000);
    await failure;
    expect(signal?.aborted).toBe(true);
    expect(request.mock.calls.filter(([url]) => url !== csrf)).toHaveLength(1);
  },
);

test('a stalled CSRF body expires for all waiters and does not poison the next save', async () => {
  let release!: () => void;
  const delayed = new Promise((resolve) => {
    release = () => resolve(token);
  });
  const request = vi
    .fn<TestFetch>(async (url) => reply(url === csrf ? token : { version: 2 }))
    .mockResolvedValueOnce(reply(delayed));
  vi.stubGlobal('fetch', request);
  const save = () => api('v1/listings/draft', 'PATCH', { version: 1 });
  const failure = Promise.allSettled([save(), api('v1/media', 'POST', image)]);
  await vi.advanceTimersByTimeAsync(20_000);
  for (const result of await failure)
    expect(result).toMatchObject({
      status: 'rejected',
      reason: expect.any(TypeError),
    });
  expect(request).toHaveBeenCalledTimes(1);
  expect(request.mock.calls[0]![1].signal?.aborted).toBe(true);
  await expect(save()).resolves.toEqual({ version: 2 });
  release();
  await vi.advanceTimersByTimeAsync(0);
  expect(request).toHaveBeenCalledTimes(3);
});

test('cancelling one caller during CSRF prevents a late write and leaves the other caller alive', async () => {
  const controller = new AbortController();
  let release!: () => void;
  const delayed = new Promise((resolve) => {
    release = () => resolve(token);
  });
  const request = vi.fn(async (url: string) =>
    reply(url === csrf ? delayed : { ok: true }),
  );
  vi.stubGlobal('fetch', request);
  const cancelled = api('v1/media', 'POST', image, {
    signal: controller.signal,
  });
  const other = api('v1/listings/draft', 'PATCH', {});
  controller.abort();
  await expect(cancelled).rejects.toMatchObject({ name: 'AbortError' });
  release();
  await expect(other).resolves.toEqual({ ok: true });
  expect(request.mock.calls.map(([url]) => url)).toEqual([
    csrf,
    '/api/v1/listings/draft',
  ]);
  await expect(
    api('v1/media', 'POST', image, { signal: controller.signal }),
  ).rejects.toMatchObject({ name: 'AbortError' });
  expect(request).toHaveBeenCalledTimes(2);
  expect(vi.getTimerCount()).toBe(0);
});

test('an explicit server rejection remains an ApiError', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string) =>
      url === csrf ? reply(token) : reply({}, 400),
    ),
  );
  await expect(api('v1/media', 'POST', image)).rejects.toBeInstanceOf(ApiError);
  expect(vi.getTimerCount()).toBe(0);
});

test('unrelated requests stay outside the listing policy', () => {
  expect(
    listingRequestTimeout('v1/media', 'POST', { ...image, mime: 'video/mp4' }),
  ).toBeUndefined();
  expect(
    listingRequestTimeout('v1/media', 'POST', { ...image, kind: 'video' }),
  ).toBeUndefined();
  expect(
    listingRequestTimeout('v1/listings/summary', 'GET', undefined),
  ).toBeUndefined();
  expect(
    listingRequestTimeout('v1/listings/personal-stats', 'GET', undefined),
  ).toBeUndefined();
  expect(
    listingRequestTimeout('v1/listings/draft/transitions', 'POST', {
      status: 'archived',
    }),
  ).toBeUndefined();
  expect(
    listingRequestTimeout('v1/account/preferences', 'PATCH', {}),
  ).toBeUndefined();
  expect(
    listingRequestTimeout('v1/media/active-edit/edit', 'POST', {
      ...image,
      mime: '',
      kind: 'photo',
    }),
  ).toBe(300_000);
});
