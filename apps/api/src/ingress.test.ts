import { test, type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import type { ExecutionContext } from '@nestjs/common';
import * as config from './config';
import { RateGuard } from './common/security';
import { sessionLoginDetails } from './modules/auth/session-login';
import type { Request } from 'express';
import { normalizeIp } from '@raui/config/ingress';

test('optional login details never use an unverified address or raw client label', () => {
  const missing = { ip: null, device: null };
  assert.deepEqual(sessionLoginDetails(undefined), missing);
  const request = {
    headers: {
      'x-forwarded-for': '192.0.2.9',
      'x-raui-client-ip': '192.0.2.10',
      'user-agent': 'unknown private device name',
    },
  } as unknown as Request;
  assert.deepEqual(sessionLoginDetails(request), missing);
});

test('Forwarded IP canonicalization rejects scoped IPv6 without throwing', () => {
  assert.equal(normalizeIp('fe80::1%eth0'), null);
  assert.equal(normalizeIp('::ffff:127.0.0.1'), '127.0.0.1');
  assert.equal(
    normalizeIp('2001:4860:4860:0:0:0:0:8888'),
    '2001:4860:4860::8888',
  );
});

const secret = 'synthetic-forwarding-key-'.repeat(2);
function signed(
  ip: string,
  method = 'POST',
  target = '/v1/search',
  at = Date.now(),
) {
  return {
    'x-raui-client-ip': ip,
    'x-raui-forwarded-at': String(at),
    'x-raui-forwarded-signature': createHmac('sha256', secret)
      .update(JSON.stringify([1, method, target, ip, String(at)]))
      .digest('hex'),
  };
}
function context(
  headers: Record<string, string> = {},
  peer = '127.0.0.1',
  method = 'POST',
  target = '/v1/search',
  responseHeaders = new Headers(),
) {
  return {
    switchToHttp: () => ({
      getRequest: () => ({
        url: target,
        originalUrl: target,
        method,
        headers,
        ip: peer,
        socket: { remoteAddress: peer },
      }),
      getResponse: () => ({
        setHeader: (name: string, value: string) =>
          responseHeaders.set(name, value),
      }),
    }),
  } as ExecutionContext;
}
function guard(t: TestContext) {
  t.mock.method(config, 'loadConfig', () => ({
    ...config.envSchema.parse({
      WEB_ORIGIN: 'http://localhost:3000',
      DATABASE_URL: 'postgresql://localhost/test',
      REDIS_URL: 'redis://localhost',
    }),
    PROXY_IDENTITY_SECRET: secret,
    TRUSTED_PROXY_PEERS: '127.0.0.1',
  }));
  const counts = new Map<string, number>();
  return new RateGuard({
    rows: async (_sql: string, values: string[]) => {
      const key = values[0]!;
      const count = (counts.get(key) ?? 0) + 1;
      counts.set(key, count);
      return [{ count, retry_after_seconds: 24 }];
    },
  } as never);
}
test('Trusted proxy clients retain independent rate quotas and aggregate abuse bounds', async (t) => {
  const rate = guard(t);
  for (let n = 0; n < 160; n++) {
    assert.equal(await rate.canActivate(context(signed('8.8.8.8'))), true);
    assert.equal(await rate.canActivate(context(signed('8.8.4.4'))), true);
  }
  for (let n = 160; n < 300; n++)
    await rate.canActivate(context(signed('8.8.8.8')));
  const headers = new Headers();
  await assert.rejects(
    rate.canActivate(
      context(signed('8.8.8.8'), '127.0.0.1', 'POST', '/v1/search', headers),
    ),
    /Rate limit exceeded/,
  );
  assert.equal(headers.get('Retry-After'), '24');
  assert.equal(await rate.canActivate(context(signed('8.8.4.4'))), true);
  const aggregate = guard(t);
  for (let n = 0; n < 3000; n++)
    await aggregate.canActivate(context(signed(`8.8.0.${1 + (n % 200)}`)));
  await assert.rejects(
    aggregate.canActivate(context(signed('8.8.4.4'))),
    /Rate limit exceeded/,
  );
});
test('Forged, expired, path-replayed or untrusted forwarded identities fail closed', async (t) => {
  const rate = guard(t);
  for (const request of [
    context({ 'x-raui-client-ip': '8.8.8.8' }),
    context({
      ...signed('8.8.8.8'),
      'x-raui-forwarded-signature': '0'.repeat(64),
    }),
    context(signed('8.8.8.8', 'POST', '/v1/search', Date.now() - 60000)),
    context(signed('8.8.8.8'), '127.0.0.1', 'GET'),
    context(signed('8.8.8.8'), '127.0.0.1', 'POST', '/v1/search?changed=1'),
    context(signed('8.8.8.8'), '8.8.4.4'),
  ])
    await assert.rejects(
      rate.canActivate(request),
      /Forwarded identity rejected/,
    );
});

test('Session and static sign-in reads share the API quota and leave login attempts available', async (t) => {
  const rate = guard(t);
  const call = (method: string, path: string) =>
    rate.canActivate(
      context(signed('8.8.8.8', method, path), '127.0.0.1', method, path),
    );
  const reads = [
    '/v1/auth/me?fresh=1',
    '/v1/auth/csrf',
    '/v1/auth/email-sign-in/capabilities',
    '/v1/auth/phone-sign-in/capabilities',
    '/v1/auth/password-reset/capabilities',
  ];
  for (let n = 0; n < 300; n++) await call('GET', reads[n % reads.length]!);
  await assert.rejects(call('GET', '/v1/auth/me'), /Rate limit exceeded/);
  for (let n = 0; n < 30; n++) await call('POST', '/v1/auth/login');
  await assert.rejects(call('POST', '/v1/auth/login'), /Rate limit exceeded/);
});

test('Credential and account-contact checks remain in the authentication quota', async (t) => {
  const rate = guard(t);
  const call = (method: string, path: string) =>
    rate.canActivate(
      context(signed('8.8.8.8', method, path), '127.0.0.1', method, path),
    );
  for (let n = 0; n < 30; n++) await call('POST', '/v1/auth/login');
  assert.equal(await call('GET', '/v1/auth/me'), true);
  for (const [method, path] of [
    ['POST', '/v1/auth/login'],
    ['POST', '/v1/auth/phone-sign-in'],
    ['GET', '/v1/auth/verification/phone/capabilities'],
    ['GET', '/v1/auth/verification/email/capabilities'],
    ['POST', '/v1/auth/verification/email/otp'],
    ['POST', '/v1/auth/verification/email/otp/confirm'],
    ['POST', '/v1/auth/me'],
    ['GET', '/v1/auth/me/extra'],
  ] as const) {
    await assert.rejects(call(method, path), /Rate limit exceeded/);
  }
});
