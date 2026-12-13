import assert from 'node:assert/strict';
import test from 'node:test';
import {
  checkNotificoreSms,
  notificoreReference,
  sendNotificoreSms,
  type NotificoreSmsOutcome,
} from './notificore-sms';
import type { PhoneOtpMessage } from './phone-otp-delivery';

const config = { apiKey: 'fixture-key', sender: 'RAUI' };
const message: PhoneOtpMessage = {
  version: 1,
  challengeId: '4aaa2857-997b-468a-b360-d4bf42fb3701',
  destination: '+79990000001',
  code: '028591',
  expiresAt: '2026-12-13T21:15:00Z',
};
const reference = '4aaa2857997b468ab360d4bf42fb3701';

function providerReply(payload: unknown, status = 200): typeof fetch {
  return async () => Response.json(payload, { status });
}

test('sends one digit-only number using the stable reference and HTTPS', async () => {
  assert.equal(notificoreReference(message.challengeId), reference);
  const fetcher: typeof fetch = async (input, init) => {
    assert.equal(String(input), 'https://api.notificore.ru/rest/sms/create');
    assert.equal(init?.method, 'POST');
    assert.equal(init?.redirect, 'error');
    assert.ok(init?.signal && !init.signal.aborted);
    const headers = new Headers(init.headers);
    assert.equal(headers.get('X-API-KEY'), config.apiKey);
    assert.equal(headers.get('Authorization'), null);
    assert.deepEqual(JSON.parse(String(init.body)), {
      destination: 'phone',
      msisdn: '79990000001',
      originator: 'RAUI',
      reference,
      body: 'Код РАУИ: 028591. Никому не сообщайте код.',
      validity: 1,
    });
    return Response.json({ error: '0', id: '258', reference });
  };
  assert.deepEqual(await sendNotificoreSms(message, config, fetcher), {
    kind: 'accepted',
  });
});

test('rejects invalid local inputs without making an HTTP request', async () => {
  let requests = 0;
  const fetcher: typeof fetch = async () => {
    requests++;
    return Response.json({ error: 0, id: 518, reference });
  };
  assert.deepEqual(
    await sendNotificoreSms(
      { ...message, destination: '+15555550123' },
      config,
      fetcher,
    ),
    { kind: 'rejected', reason: 'invalid_number' },
  );
  assert.deepEqual(
    await sendNotificoreSms(
      { ...message, challengeId: 'invalid/reference' },
      config,
      fetcher,
    ),
    { kind: 'rejected', reason: 'temporarily_unavailable' },
  );
  assert.deepEqual(await checkNotificoreSms('../create', config, fetcher), {
    kind: 'uncertain',
    cause: 'unexpected_reply',
  });
  assert.equal(requests, 0);
});

test('distinguishes confirmed rejections from ambiguous or retryable replies', async () => {
  const cases: {
    status: number;
    payload: unknown;
    expected: NotificoreSmsOutcome;
  }[] = [
    {
      status: 400,
      payload: { error: '21' },
      expected: { kind: 'rejected', reason: 'invalid_number' },
    },
    {
      status: 200,
      payload: { error: 8 },
      expected: { kind: 'rejected', reason: 'insufficient_balance' },
    },
    {
      status: 403,
      payload: null,
      expected: { kind: 'rejected', reason: 'temporarily_unavailable' },
    },
    {
      status: 200,
      payload: { error: '32' },
      expected: { kind: 'rejected', reason: 'temporarily_unavailable' },
    },
    {
      status: 200,
      payload: { error: 0 },
      expected: { kind: 'retry', cause: 'unexpected_reply' },
    },
    {
      status: 200,
      payload: { error: 0, id: '412', reference: 'wrong' },
      expected: { kind: 'retry', cause: 'unexpected_reply' },
    },
    {
      status: 409,
      payload: { error: '23' },
      expected: { kind: 'retry', cause: 'provider_error' },
    },
    {
      status: 429,
      payload: { error: 11 },
      expected: { kind: 'retry', cause: 'provider_error' },
    },
    {
      status: 503,
      payload: { error: 8 },
      expected: { kind: 'retry', cause: 'provider_error' },
    },
  ];
  for (const { status, payload, expected } of cases) {
    assert.deepEqual(
      await sendNotificoreSms(message, config, providerReply(payload, status)),
      expected,
    );
  }
});

test('checks the exact reference to distinguish provider records from ambiguous 404s', async () => {
  const fetcher: typeof fetch = async (input, init) => {
    assert.equal(
      String(input),
      'https://api.notificore.ru/rest/sms/reference/' + reference,
    );
    assert.equal(init?.method, 'GET');
    assert.equal(init?.body, undefined);
    assert.equal(init?.redirect, 'error');
    assert.equal(new Headers(init?.headers).get('X-API-KEY'), config.apiKey);
    return Response.json({
      error: 0,
      id: '528',
      reference,
      status: 'scheduled',
    });
  };
  assert.deepEqual(await checkNotificoreSms(reference, config, fetcher), {
    kind: 'found',
  });
  assert.deepEqual(
    await checkNotificoreSms(
      reference,
      config,
      providerReply({ error: 20 }, 404),
    ),
    { kind: 'not_found' },
  );
  assert.deepEqual(
    await checkNotificoreSms(reference, config, providerReply({ error: '20' })),
    { kind: 'not_found' },
  );
  assert.deepEqual(
    await checkNotificoreSms(reference, config, providerReply({}, 404)),
    { kind: 'uncertain', cause: 'unexpected_reply' },
  );
  assert.deepEqual(
    await checkNotificoreSms(
      reference,
      config,
      providerReply({ error: 20 }, 403),
    ),
    { kind: 'uncertain', cause: 'provider_error' },
  );
  assert.deepEqual(
    await checkNotificoreSms(
      reference,
      config,
      providerReply({ error: 0, id: '528' }),
    ),
    { kind: 'uncertain', cause: 'unexpected_reply' },
  );
});

test('bounds provider response size and treats malformed and network errors as ambiguous', async () => {
  const oversized: typeof fetch = async () =>
    Response.json({
      error: 0,
      id: '528',
      reference,
      extra: 'x'.repeat(4_096),
    });
  assert.deepEqual(await sendNotificoreSms(message, config, oversized), {
    kind: 'retry',
    cause: 'unexpected_reply',
  });
  const malformed: typeof fetch = async () => new Response('<html></html>');
  assert.deepEqual(await checkNotificoreSms(reference, config, malformed), {
    kind: 'uncertain',
    cause: 'unexpected_reply',
  });
  const networkFault: typeof fetch = async () => {
    throw new Error('test network failure');
  };
  assert.deepEqual(await sendNotificoreSms(message, config, networkFault), {
    kind: 'retry',
    cause: 'network',
  });
});

test('uses a five second deadline including stalled response bodies', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let signal: AbortSignal | undefined;
  let cancelled = false;
  const stalled: typeof fetch = async (_input, init) => {
    signal = init?.signal ?? undefined;
    return new Response(
      new ReadableStream({
        cancel: () => {
          cancelled = true;
        },
      }),
    );
  };
  const sending = sendNotificoreSms(message, config, stalled);
  await Promise.resolve();
  t.mock.timers.tick(4_999);
  assert.equal(signal?.aborted, false);
  t.mock.timers.tick(1);
  assert.deepEqual(await sending, { kind: 'retry', cause: 'timeout' });
  assert.equal(signal?.aborted, true);
  assert.equal(cancelled, true);
});
