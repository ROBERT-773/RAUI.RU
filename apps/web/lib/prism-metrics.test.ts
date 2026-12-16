import { afterEach, expect, test, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { GET, POST, PUT } from '../app/api/[...path]/route';
import {
  trackPrism,
  sendPrismFeedback,
  resetPrismSession,
} from './prism-metrics';
import { choose } from './statistics-choice';
import { goalEvent, statisticsGoals } from './metrika';

test('only five constant assistant goals, no user payload or double count on comment and reload', async () => {
  const values: unknown[] = [];
  const onGoal = (e: Event) => values.push((e as CustomEvent).detail);
  window.addEventListener(goalEvent, onGoal);
  const post = vi
    .fn<typeof fetch>()
    .mockImplementation(async () =>
      Response.json({ accepted: true }, { status: 202 }),
    );
  vi.stubGlobal('fetch', post);
  try {
    const id = crypto.randomUUID();
    choose('no');
    trackPrism('open');
    await sendPrismFeedback(id, 'unknown', true);
    expect(values).toEqual([]);
    choose('yes');
    trackPrism('open');
    trackPrism('quick', 'publish');
    trackPrism('question', 'unknown');
    trackPrism('close');
    trackPrism('open');
    trackPrism('support');
    await sendPrismFeedback(id, 'unknown', true);
    await sendPrismFeedback(
      id,
      'unknown',
      true,
      'Комментарий для администратора',
    );
    await sendPrismFeedback(crypto.randomUUID(), 'publish', false);
    post.mockResolvedValueOnce(Response.json({ accepted: false }));
    expect(await sendPrismFeedback(id, 'unknown', false)).toBe('disabled');
    const pending = sendPrismFeedback(id, 'unknown', true);
    choose('no');
    await pending;
    trackPrism('question', 'register');
    expect(values).toEqual([
      'assistant_open',
      'assistant_question',
      'assistant_open',
      'assistant_to_support',
      'assistant_helpful',
      'assistant_not_helpful',
    ]);
    expect([...new Set(values)].sort()).toEqual(
      statisticsGoals.filter((k) => k.startsWith('assistant_')).sort(),
    );
  } finally {
    window.removeEventListener(goalEvent, onGoal);
  }
});

afterEach(() => {
  vi.useRealTimers();
  resetPrismSession();
  localStorage.clear();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

test('consent, activity in one tab, expiry and revocation', () => {
  vi.useFakeTimers();
  const post = vi.fn<typeof fetch>().mockResolvedValue(new Response());
  vi.stubGlobal('fetch', post);
  trackPrism('open');
  choose('no');
  trackPrism('question', 'unknown');
  expect(post).not.toHaveBeenCalled();
  choose('yes');
  trackPrism('open');
  trackPrism('quick', 'search');
  trackPrism('question', 'unknown');
  trackPrism('support');
  trackPrism('close');
  trackPrism('open');
  vi.advanceTimersByTime(1800000);
  trackPrism('open');
  choose('no');
  trackPrism('open');
  choose('yes');
  trackPrism('open');
  const data = post.mock.calls.map(([url, options]) => {
    expect(url).toBe('/api/v1/prism/events');
    expect(options).toMatchObject({
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
    });
    return JSON.parse(String(options?.body));
  });
  expect(data.map((x) => x.kind)).toEqual([
    'open',
    'quick',
    'question',
    'support',
    'close',
    'reopen',
    'open',
    'open',
  ]);
  expect(new Set(data.map((x) => x.sessionId)).size).toBe(3);
  expect(new Set(data.map((x) => x.eventId)).size).toBe(8);
  expect(Object.keys(data[2]).sort()).toEqual([
    'eventId',
    'kind',
    'sessionId',
    'topic',
  ]);
});
test('explicit feedback remains separate from the statistics id', async () => {
  const send = vi
    .fn<typeof fetch>()
    .mockResolvedValueOnce(Response.json({ accepted: true }, { status: 202 }))
    .mockResolvedValueOnce(Response.json({ accepted: false }))
    .mockResolvedValueOnce(new Response(null, { status: 400 }));
  vi.stubGlobal('fetch', send);
  const id = crypto.randomUUID();
  expect(await sendPrismFeedback(id, 'register', false)).toBe('saved');
  expect(
    await sendPrismFeedback(id, 'register', false, 'Здесь нужна ссылка'),
  ).toBe('disabled');
  expect(await sendPrismFeedback(id, 'register', false, '...')).toBe('invalid');
  expect(JSON.parse(String(send.mock.calls[0]?.[1]?.body))).toEqual({
    answerId: id,
    topic: 'register',
    helpful: false,
  });
});
test('only exact Prism requests reach the API, public messages carry no account cookie', async () => {
  const origin = 'http://localhost:3100';
  vi.stubEnv('API_INTERNAL_URL', 'http://127.0.0.1:3101');
  vi.stubEnv('DEPLOYMENT_ENV', 'local');
  vi.stubEnv('WEB_ORIGIN', origin);
  const send = vi
    .fn<typeof fetch>()
    .mockImplementation(async () =>
      Response.json(
        { accepted: true },
        { headers: { 'Set-Cookie': 'token=test' } },
      ),
    );
  vi.stubGlobal('fetch', send);
  const call = (path: string, method: 'GET' | 'POST' | 'PUT') => {
    const url = new URL('/api/v1/' + path, origin);
    return { GET, POST, PUT }[method](
      new NextRequest(url, {
        method,
        headers: {
          cookie: 'raui_session=synthetic',
          origin,
          'x-csrf-token': 'token',
        },
      }),
      { params: Promise.resolve({ path: url.pathname.split('/').slice(2) }) },
    );
  };
  expect((await call('prism/config?x=1', 'GET')).status).toBe(404);
  expect((await call('prism/feedback', 'GET')).status).toBe(404);
  expect((await call('admin/prism', 'POST')).status).toBe(404);
  expect(send).not.toHaveBeenCalled();
  for (const path of ['prism/events', 'prism/feedback', 'prism/config']) {
    const res = await call(path, path.endsWith('config') ? 'GET' : 'POST');
    expect(res.status).toBe(200);
    expect(res.headers.has('set-cookie')).toBe(false);
    const headers = new Headers(send.mock.calls.at(-1)?.[1]?.headers);
    expect(headers.has('cookie')).toBe(false);
    expect(headers.has('x-csrf-token')).toBe(false);
  }
  expect((await call('admin/prism', 'PUT')).status).toBe(200);
  expect(new Headers(send.mock.calls.at(-1)?.[1]?.headers).get('cookie')).toBe(
    'raui_session=synthetic',
  );
});
