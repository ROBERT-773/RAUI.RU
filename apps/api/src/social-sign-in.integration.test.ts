import 'reflect-metadata';
import assert from 'node:assert/strict';
import {
  createHash,
  generateKeyPairSync,
  randomBytes,
  randomUUID,
  sign,
} from 'node:crypto';
import { test } from 'node:test';
import { Test } from '@nestjs/testing';
import { signIdentity } from '@raui/config/ingress';
import { Pool } from 'pg';
import { AppModule } from './app.module';
import { configure } from './bootstrap';
import {
  VerificationDelivery,
  type VerificationMessage,
} from './modules/auth/delivery';
import { migrate } from './modules/database/migrate';
import { acceptance } from './test-helpers/registration-acceptance';

const origin = 'https://raui.example';
const clients = {
  google: 'local-social-test.apps.googleusercontent.com',
  telegram: '501',
  vk: '502',
} as const;
const googleSecret = 'test-google-provider-secret';
const telegramSecret = 'test-telegram-provider-secret';
const email = 'new-social-agent@example.test';
type Provider = keyof typeof clients;

function cookie(response: Response, prefix: string) {
  return response.headers
    .getSetCookie()
    .find((part) => part.startsWith(`${prefix}=`))
    ?.split(';', 1)[0];
}

test('social OAuth completes real portal registration with isolated provider responses', async (t) => {
  assert.equal(process.env.NODE_ENV, 'test');
  const target = new URL(process.env.TEST_DATABASE_URL!);
  assert(['localhost', '127.0.0.1'].includes(target.hostname));
  assert.match(target.pathname, /^\/raui_test_[a-f0-9]+$/);
  assert.equal(process.env.DATABASE_URL, target.href);
  const db = new Pool({ connectionString: target.href });
  t.after(() => db.end());
  await migrate(db);

  const ingressSecret = randomBytes(32).toString('hex');
  Object.assign(process.env, {
    WEB_ORIGIN: origin,
    TRUSTED_PROXY_PEERS: '127.0.0.1',
    PROXY_IDENTITY_SECRET: ingressSecret,
    SOCIAL_SIGN_IN_ENABLED: 'true',
    GOOGLE_OAUTH_CLIENT_ID: clients.google,
    GOOGLE_OAUTH_CLIENT_SECRET: googleSecret,
    TELEGRAM_OIDC_CLIENT_ID: clients.telegram,
    TELEGRAM_OIDC_CLIENT_SECRET: telegramSecret,
    VK_ID_APP_ID: clients.vk,
  });
  const delivery: VerificationMessage[] = [];
  const m = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(VerificationDelivery)
    .useValue({
      async send(message: VerificationMessage) {
        delivery.push(message);
      },
    })
    .compile();
  const app = m.createNestApplication({ logger: false, bodyParser: false });
  t.after(() => app.close());
  configure(app);
  await app.listen(0, '127.0.0.1');
  const server = await app.getUrl();
  const base = `${server}/v1/auth/social`;
  const keys = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const exchanges = new Map<
    string,
    { provider: Provider; token: string; challenge: URLSearchParams }
  >();
  const vkAccess = new Map<string, string>();
  const outbound: string[] = [];
  // Independent browsers share one loopback connection in this test process.
  let browserIp = '198.51.100.10';
  const fetchLocal = globalThis.fetch;
  const providerFetch: typeof fetch = async (target, options) => {
    const url = new URL(target instanceof Request ? target.url : target);
    if (url.origin === server) {
      const headers = new Headers(options?.headers);
      const identity = signIdentity(
        options?.method ?? 'GET',
        url.pathname + url.search,
        browserIp,
        ingressSecret,
      );
      for (const [name, value] of Object.entries(identity))
        headers.set(name, value);
      return fetchLocal(target, { ...options, headers });
    }
    outbound.push(url.origin + url.pathname);
    if (
      url.href === 'https://www.googleapis.com/oauth2/v3/certs' ||
      url.href === 'https://oauth.telegram.org/.well-known/jwks.json'
    ) {
      return Response.json({
        keys: [
          {
            ...keys.publicKey.export({ format: 'jwk' }),
            alg: 'RS256',
            kid: 'fixture-key',
          },
        ],
      });
    }
    const body = options?.body as URLSearchParams;
    if (url.origin + url.pathname === 'https://id.vk.ru/oauth2/user_info') {
      const access = body.get('access_token')!;
      const subject = vkAccess.get(access);
      vkAccess.delete(access);
      assert.equal(url.searchParams.get('client_id'), clients.vk);
      return Response.json({
        user: {
          user_id: subject,
          first_name: 'Мария',
          last_name: 'Тестовая',
          avatar: 'https://sun12-4.userapi.com/mock-avatar.jpg',
        },
      });
    }
    const endpoint = url.origin + url.pathname;
    const provider =
      endpoint === 'https://oauth2.googleapis.com/token'
        ? 'google'
        : endpoint === 'https://oauth.telegram.org/token'
          ? 'telegram'
          : endpoint === 'https://id.vk.ru/oauth2/auth'
            ? 'vk'
            : null;
    assert(provider, `Unexpected outbound endpoint: ${endpoint}`);
    const code = body.get('code')!;
    const exchange = exchanges.get(code);
    if (!exchange) return Response.json({}, { status: 503 });
    exchanges.delete(code);
    assert.equal(provider, exchange.provider);
    const params = provider === 'vk' ? url.searchParams : body;
    assert.equal(params.get('client_id'), clients[provider]);
    assert.equal(
      params.get('redirect_uri'),
      `${origin}/account/social/${provider}/callback`,
    );
    assert.equal(
      createHash('sha256')
        .update(params.get('code_verifier')!)
        .digest('base64url'),
      exchange.challenge.get('code_challenge'),
    );
    if (provider === 'vk') {
      assert.equal(params.get('device_id'), 'mock-vk-device');
      assert.equal(params.get('state'), exchange.challenge.get('state'));
      const access = randomUUID();
      vkAccess.set(access, exchange.token);
      return Response.json({
        access_token: access,
        user_id: exchange.token,
        state: exchange.challenge.get('state'),
      });
    }
    if (provider === 'telegram')
      assert.equal(
        new Headers(options?.headers).get('Authorization'),
        `Basic ${Buffer.from(`${clients.telegram}:${telegramSecret}`).toString('base64')}`,
      );
    else assert.equal(body.get('client_secret'), googleSecret);
    return Response.json({
      id_token: exchange.token,
      access_token: 'discarded-fixture-token',
    });
  };
  t.mock.method(globalThis, 'fetch', providerFetch);

  const capabilities = await fetch(`${base}/capabilities`);
  assert.deepEqual(await capabilities.json(), {
    providers: ['vk', 'telegram', 'google'],
  });

  const openapi = await fetch(`${server}/v1/openapi.json`);
  assert.equal(openapi.status, 200);
  const contract = (await openapi.json()) as {
    paths: Record<
      string,
      {
        post: {
          security: unknown[];
          requestBody: {
            content: { 'application/json': { schema: { required: string[] } } };
          };
          responses: Record<string, { headers?: Record<string, unknown> }>;
        };
      }
    >;
  };
  const signupContract = contract.paths['/v1/auth/social/register']!.post;
  assert.deepEqual(signupContract.security, []);
  const signupRequired =
    signupContract.requestBody.content['application/json'].schema.required;
  assert(
    signupRequired.includes('acceptance') &&
      !signupRequired.includes('password'),
  );
  for (const suffix of ['', '/verify', '/confirm']) {
    const reset = contract.paths[`/v1/auth/password-reset/code${suffix}`]!.post;
    assert.deepEqual(reset.security, []);
    assert(reset.responses['201']);
    assert(reset.responses['429']?.headers?.['Retry-After']);
  }

  async function begin(provider: Provider) {
    const begun = await fetch(`${base}/${provider}/start`, {
      method: 'POST',
      headers: { Origin: origin },
    });
    assert.equal(begun.status, 201);
    const browser = cookie(begun, 'raui_social_flow');
    assert(browser);
    const { authorizationUrl } = (await begun.json()) as {
      authorizationUrl: string;
    };
    const challenge = new URL(authorizationUrl).searchParams;
    const callback = (params: Record<string, string>) =>
      `${base}/${provider}/callback?${new URLSearchParams({
        state: challenge.get('state')!,
        ...params,
      })}`;
    return { browser, challenge, callback };
  }

  async function providerProof(
    subject: string,
    claimedEmail: string | null = email,
    provider: Provider = 'google',
  ) {
    const { browser, challenge, callback } = await begin(provider);
    const encode = (value: object) =>
      Buffer.from(JSON.stringify(value)).toString('base64url');
    const now = Math.floor(Date.now() / 1000);
    const input = `${encode({ alg: 'RS256', kid: 'fixture-key' })}.${encode({
      iss:
        provider === 'telegram'
          ? 'https://oauth.telegram.org'
          : 'https://accounts.google.com',
      aud: clients[provider],
      sub: subject,
      nonce: challenge.get('nonce'),
      iat: now,
      exp: now + 60,
      given_name: 'Мария',
      family_name: 'Тестовая',
      ...(provider === 'telegram' && {
        picture: 'https://cdn4.telesco.pe/mock-avatar.jpg',
      }),
      email: claimedEmail,
      email_verified: claimedEmail !== null,
    })}`;
    const code = randomUUID();
    exchanges.set(code, {
      provider,
      token:
        provider === 'vk'
          ? subject
          : `${input}.${sign('RSA-SHA256', Buffer.from(input), keys.privateKey).toString('base64url')}`,
      challenge,
    });
    const url = callback({
      code,
      ...(provider === 'vk' && { device_id: 'mock-vk-device' }),
    });
    const wrongBrowser = await fetch(url);
    assert.deepEqual(await wrongBrowser.json(), { status: 'failed' });
    const result = await fetch(url, { headers: { Cookie: browser } });
    assert.equal(result.status, 200);
    const profileCookie = cookie(result, 'raui_social_profile');
    assert(profileCookie);
    const resultBody = (await result.json()) as { status: string };
    return {
      ...resultBody,
      profileCookie,
      session: cookie(result, 'raui_session'),
    };
  }

  const first = await providerProof('new-subject');
  assert.equal(first.status, 'profile-ready');
  assert.equal(first.session, undefined);
  const profile = await fetch(`${base}/profile`, {
    headers: { Cookie: first.profileCookie },
  });
  assert.deepEqual(((await profile.json()) as { profile: object }).profile, {
    provider: 'google',
    givenName: 'Мария',
    familyName: 'Тестовая',
    displayName: 'Мария Тестовая',
    avatarPath: null,
    suggestedEmail: email,
    linked: false,
  });
  const details = {
    email,
    role: 'agent',
    displayName: 'Мария',
    familyName: 'Тестовая',
    acceptance,
  };
  const register = (profileCookie: string, details: object, source = origin) =>
    fetch(`${base}/register`, {
      method: 'POST',
      headers: {
        Origin: source,
        Cookie: profileCookie,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(details),
    });
  assert.equal(
    (await register(first.profileCookie, { ...details, acceptance: {} }))
      .status,
    400,
  );
  assert.equal(
    (await register(first.profileCookie, details, 'https://unrelated.example'))
      .status,
    403,
  );
  assert.equal(
    (await db.query('SELECT 1 FROM users WHERE email=$1', [email])).rowCount,
    0,
  );

  const created = await register(first.profileCookie, details);
  assert.equal(created.status, 201, 'first social registration');
  const initialSession = cookie(created, 'raui_session');
  assert(initialSession);
  const { user, verificationDelivery } = (await created.json()) as {
    user: {
      id: string;
      email_verified_at: string | null;
      registration_approval_state: string;
      documentsAccepted: boolean;
    };
    verificationDelivery: string;
  };
  assert.equal(user.registration_approval_state, 'pending');
  assert.equal(user.email_verified_at, null);
  assert.equal(user.documentsAccepted, true);
  assert.equal(verificationDelivery, 'accepted');
  assert.deepEqual(
    delivery.map(({ purpose, destination }) => ({ purpose, destination })),
    [{ purpose: 'email', destination: email }],
  );
  assert.equal((await register(first.profileCookie, details)).status, 404);

  const repeated = await providerProof('new-subject');
  assert.equal(repeated.status, 'signed-in');
  assert(repeated.session);
  const me = await fetch(`${server}/v1/auth/me`, {
    headers: { Cookie: repeated.session },
  });
  assert.equal(me.status, 200);
  assert.equal(((await me.json()) as { id: string }).id, user.id);
  assert.equal(delivery.length, 1);

  const withoutEmail = await providerProof('profile-without-email', null);
  assert.equal(withoutEmail.status, 'profile-ready');
  assert.equal(
    (await register(withoutEmail.profileCookie, { ...details, email: '' }))
      .status,
    400,
  );
  const providedEmail = 'site-email@example.test';
  const contacted = await register(withoutEmail.profileCookie, {
    ...details,
    email: providedEmail,
  });
  assert.equal(contacted.status, 201);
  assert.deepEqual(
    delivery.map(({ destination }) => destination),
    [email, providedEmail],
  );

  const unrelated = await providerProof('other-subject');
  assert.equal(unrelated.status, 'profile-ready');
  const unrelatedProfile = await fetch(`${base}/profile`, {
    headers: { Cookie: unrelated.profileCookie },
  });
  assert.equal(
    (
      (await unrelatedProfile.json()) as {
        profile: { suggestedEmail: string | null };
      }
    ).profile.suggestedEmail,
    null,
  );
  assert.equal((await register(unrelated.profileCookie, details)).status, 409);
  assert.equal(
    (
      await db.query('SELECT 1 FROM auth_social_identities WHERE user_id=$1', [
        user.id,
      ])
    ).rowCount,
    1,
  );
  assert.equal(delivery.length, 2);

  for (const [provider, subject] of [
    ['vk', '519002'],
    ['telegram', '619003'],
  ] as const) {
    await t.test(
      `${provider} imports the profile and signs back into the same selected role`,
      async () => {
        browserIp = provider === 'vk' ? '198.51.100.11' : '198.51.100.12';
        const first = await providerProof(subject, null, provider);
        assert.equal(first.status, 'profile-ready');
        assert.equal(first.session, undefined);
        const profile = await fetch(`${base}/profile`, {
          headers: { Cookie: first.profileCookie },
        });
        assert.deepEqual(await profile.json(), {
          profile: {
            provider,
            givenName: 'Мария',
            familyName: 'Тестовая',
            displayName: 'Мария Тестовая',
            avatarPath: '/api/v1/auth/social/profile-avatar',
            suggestedEmail: null,
            linked: false,
          },
        });
        const created = await register(first.profileCookie, {
          ...details,
          email: `${provider}-mock-user@example.test`,
        });
        assert.equal(created.status, 201);
        const { user } = (await created.json()) as {
          user: { id: string; role: string };
        };
        assert.equal(user.role, 'agent');
        const repeated = await providerProof(subject, null, provider);
        assert.equal(repeated.status, 'signed-in');
        assert(repeated.session);
        const me = await fetch(`${server}/v1/auth/me`, {
          headers: { Cookie: repeated.session },
        });
        assert.equal(me.status, 200);
        assert.equal(((await me.json()) as { id: string }).id, user.id);
      },
    );
  }

  await t.test(
    'cancellation and provider downtime issue no session and consume the callback once',
    async () => {
      browserIp = '198.51.100.13';
      for (const provider of ['vk', 'telegram', 'google'] as const) {
        const cancelled = await begin(provider);
        const before = outbound.length;
        const headers = { Cookie: cancelled.browser };
        const response = await fetch(
          cancelled.callback({ error: 'access_denied' }),
          {
            headers,
          },
        );
        assert.deepEqual(await response.json(), { status: 'failed' });
        assert.equal(cookie(response, 'raui_session'), undefined);
        assert.equal(cookie(response, 'raui_social_profile'), undefined);
        assert.equal(outbound.length, before);

        const failing = await begin(provider);
        const callback = failing.callback({
          code: randomUUID(),
          ...(provider === 'vk' && { device_id: 'mock-vk-device' }),
        });
        for (let attempt = 0; attempt < 2; attempt++) {
          const response = await fetch(callback, {
            headers: { Cookie: failing.browser },
          });
          assert.deepEqual(await response.json(), { status: 'failed' });
          assert.equal(cookie(response, 'raui_session'), undefined);
        }
        assert.equal(outbound.length, before + 1);
      }
    },
  );
});
