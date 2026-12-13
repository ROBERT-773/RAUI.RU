import assert from 'node:assert/strict';
import { createHash, generateKeyPairSync, sign } from 'node:crypto';
import test from 'node:test';
import {
  authorizationUrl,
  exchangeSocialCode,
  socialPicture,
  socialProviderConfig,
  verifySocialIdToken,
} from './social-sign-in-providers';

const config = {
  SOCIAL_SIGN_IN_ENABLED: 'true',
  GOOGLE_OAUTH_CLIENT_ID: 'fixture.apps.googleusercontent.com',
  GOOGLE_OAUTH_CLIENT_SECRET: 'google-fixture-secret',
  TELEGRAM_OIDC_CLIENT_ID: '501',
  TELEGRAM_OIDC_CLIENT_SECRET: 'telegram-fixture-secret',
  VK_ID_APP_ID: '502',
};
const attempt = {
  state: 'browser-bound-state',
  verifier: 'fixture-verifier',
  nonce: 'one-use-nonce',
  callback: 'https://raui.example/account/social/google/callback',
};
const google = socialProviderConfig('google', config);
const telegram = socialProviderConfig('telegram', config);
const vk = socialProviderConfig('vk', config);
assert(
  google?.id === 'google' && telegram?.id === 'telegram' && vk?.id === 'vk',
);

const { privateKey, publicKey } = generateKeyPairSync('rsa', {
  modulusLength: 2048,
});
const jwks = {
  keys: [
    {
      ...publicKey.export({ format: 'jwk' }),
      kid: 'fixture-key',
      use: 'sig',
      alg: 'RS256',
    },
  ],
};
const now = Math.floor(Date.now() / 1000);
function identity(
  overrides: Record<string, unknown> = {},
  header = { alg: 'RS256', kid: 'fixture-key' },
) {
  const encode = (value: object) =>
    Buffer.from(JSON.stringify(value)).toString('base64url');
  const payload = encode({
    iss: 'https://accounts.google.com',
    aud: google?.clientId,
    sub: 'provider-account',
    nonce: attempt.nonce,
    exp: now + 60,
    iat: now,
    given_name: ' Мария ',
    family_name: 'Тестовая',
    picture: 'https://lh3.googleusercontent.com/test.jpg',
    ...overrides,
  });
  const input = `${encode(header)}.${payload}`;
  return `${input}.${sign('RSA-SHA256', Buffer.from(input), privateKey).toString('base64url')}`;
}

test('social sign-in is opt-in and accepts only correctly configured clients', () => {
  assert.equal(
    socialProviderConfig('google', {
      ...config,
      SOCIAL_SIGN_IN_ENABLED: 'false',
    }),
    null,
  );
  assert.equal(
    socialProviderConfig('google', {
      ...config,
      GOOGLE_OAUTH_CLIENT_SECRET: '',
    }),
    null,
  );
  assert.equal(
    socialProviderConfig('telegram', {
      ...config,
      TELEGRAM_OIDC_CLIENT_ID: '-1',
    }),
    null,
  );
  assert.equal(
    socialProviderConfig('vk', { ...config, VK_ID_APP_ID: 'test' }),
    null,
  );
  const url = new URL(authorizationUrl(google, attempt));
  assert.equal(url.origin, 'https://accounts.google.com');
  assert.equal(url.searchParams.get('scope'), 'openid profile email');
  assert.equal(url.searchParams.get('state'), attempt.state);
  assert.equal(url.searchParams.get('nonce'), attempt.nonce);
  assert.equal(url.searchParams.get('redirect_uri'), attempt.callback);
  assert.equal(
    url.searchParams.get('code_challenge'),
    createHash('sha256').update(attempt.verifier).digest('base64url'),
  );
  assert.equal(url.searchParams.has('code_verifier'), false);
});

test('verifies signed OIDC identity, state-bound nonce and structured profile claims', async () => {
  assert.deepEqual(
    verifySocialIdToken(google, identity(), attempt.nonce, jwks, now),
    {
      subject: 'provider-account',
      givenName: 'Мария',
      familyName: 'Тестовая',
      displayName: 'Мария Тестовая',
      picture: 'https://lh3.googleusercontent.com/test.jpg',
      suggestedEmail: null,
    },
  );
  assert.equal(
    verifySocialIdToken(
      google,
      identity({ email: 'Agent@Example.test', email_verified: true }),
      attempt.nonce,
      jwks,
      now,
    ).suggestedEmail,
    'agent@example.test',
  );
  assert.equal(
    verifySocialIdToken(
      google,
      identity({ email: 'Agent@Example.test', email_verified: false }),
      attempt.nonce,
      jwks,
      now,
    ).suggestedEmail,
    null,
  );
  for (const claims of [
    { iss: 'https://untrusted.example' },
    { aud: 'different-client' },
    { nonce: undefined },
    { nonce: 'different-attempt' },
    { exp: now - 1 },
    { iat: now + 31 },
    { sub: '' },
  ])
    assert.throws(() =>
      verifySocialIdToken(google, identity(claims), attempt.nonce, jwks, now),
    );
  assert.throws(() =>
    verifySocialIdToken(
      google,
      identity({}, { alg: 'HS256', kid: 'fixture-key' }),
      attempt.nonce,
      jwks,
      now,
    ),
  );
  assert.throws(() =>
    verifySocialIdToken(
      google,
      identity().replace(/\.[^.]+$/, '.AAAA'),
      attempt.nonce,
      jwks,
      now,
    ),
  );

  const calls: string[] = [];
  const token = identity({
    iss: 'https://oauth.telegram.org',
    aud: telegram.clientId,
    name: 'Мария',
    picture: 'https://cdn4.telesco.pe/test.jpg',
  });
  const fetcher: typeof fetch = async (input, init) => {
    calls.push(String(input));
    if (input === telegram.tokenUrl) {
      assert.equal(init?.method, 'POST');
      const authorization = new Headers(init.headers).get('authorization');
      assert.equal(
        authorization,
        `Basic ${Buffer.from(`${telegram.clientId}:${telegram.clientSecret}`).toString('base64')}`,
      );
      assert.equal(
        (init.body as URLSearchParams).get('code_verifier'),
        attempt.verifier,
      );
      return Response.json({ id_token: token });
    }
    assert.equal(input, telegram.jwks);
    return Response.json(jwks);
  };
  assert.equal(
    (
      await exchangeSocialCode(
        telegram,
        attempt,
        { code: 'fixture-code' },
        fetcher,
      )
    ).picture,
    'https://cdn4.telesco.pe/test.jpg',
  );
  assert.deepEqual(calls, [telegram.tokenUrl, telegram.jwks]);
});

test('VK exchanges a browser device-bound code and matches the profile subject', async () => {
  const input = { code: 'fixture-code', deviceId: 'fixture-device' };
  function fetcher(userId: number): typeof fetch {
    return async (input, init) => {
      const url = new URL(String(input));
      assert.equal(url.origin, 'https://id.vk.ru');
      assert.equal(init?.method, 'POST');
      assert.equal(init?.redirect, 'error');
      assert.equal(url.searchParams.get('client_id'), vk?.clientId);
      if (url.pathname === '/oauth2/auth') {
        assert.equal(url.searchParams.get('device_id'), 'fixture-device');
        assert.equal(url.searchParams.get('state'), attempt.state);
        assert.equal(
          (init?.body as URLSearchParams).get('code'),
          'fixture-code',
        );
        return Response.json({
          access_token: 'fixture-token',
          state: attempt.state,
          user_id: 555,
        });
      }
      assert.equal(url.pathname, '/oauth2/user_info');
      assert.equal(
        (init?.body as URLSearchParams).get('access_token'),
        'fixture-token',
      );
      return Response.json({
        user: { user_id: userId, first_name: 'Мария', last_name: 'Тестовая' },
      });
    };
  }
  await assert.rejects(
    () => exchangeSocialCode(vk, attempt, { code: input.code }, fetcher(555)),
    /vk_device_required/,
  );
  await assert.rejects(
    () => exchangeSocialCode(vk, attempt, input, fetcher(556)),
    /invalid_vk_profile/,
  );
  assert.equal(
    (await exchangeSocialCode(vk, attempt, input, fetcher(555))).subject,
    '555',
  );
});

test('only approved provider CDN URLs qualify for private avatar processing', () => {
  assert.equal(
    socialPicture('vk', 'https://sun12-4.userapi.com/test.jpg'),
    'https://sun12-4.userapi.com/test.jpg',
  );
  assert.equal(
    socialPicture('google', 'https://lh3.googleusercontent.com.example/avatar'),
    null,
  );
  assert.equal(
    socialPicture('google', 'https://lh3.googleusercontent.com:444/avatar'),
    null,
  );
  assert.equal(
    socialPicture('telegram', 'http://cdn4.telesco.pe/avatar'),
    null,
  );
  assert.equal(
    socialPicture('telegram', 'https://name@cdn4.telesco.pe/avatar'),
    null,
  );
});
