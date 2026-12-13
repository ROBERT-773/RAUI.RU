import 'reflect-metadata';
import assert from 'node:assert/strict';
import {
  acceptance,
  acceptFixtureDocuments,
  documentAcceptance,
} from './test-helpers/registration-acceptance';
import { randomBytes, randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { Test } from '@nestjs/testing';
import { Pool } from 'pg';
import { AppModule } from './app.module';
import { configure } from './bootstrap';
import { hash, token } from './common/security';
import { migrate } from './modules/database/migrate';
import { EmailSignInDelivery } from './modules/auth/email-sign-in-delivery';
import { SmtpServiceUnavailable } from './modules/auth/reset-smtp';

test('email verification creates one ordinary session and guards account and credential changes', async (t) => {
  assert.match(
    new URL(process.env.TEST_DATABASE_URL!).pathname,
    /^\/raui_test_[a-f0-9]+$/,
  );
  assert.equal(process.env.TEST_DATABASE_URL, process.env.DATABASE_URL);
  const db = new Pool({ connectionString: process.env.TEST_DATABASE_URL });
  t.after(() => db.end());
  await migrate(db);
  Object.assign(process.env, {
    WEB_ORIGIN: 'https://example.test',
    RESET_SMTP_ENABLED: 'true',
    RESET_SMTP_PASSWORD: 'fixture',
    EMAIL_SIGN_IN_ENABLED: 'true',
    EMAIL_SIGN_IN_PEPPER: randomBytes(32).toString('base64url'),
  });
  const sent = new Map<string, string>();
  const purposes = new Map<string, string | undefined>();
  let deliveries = 0;
  let notifyDeliveryStarted!: () => void;
  let finishDelivery!: () => void;
  const deliveryStarted = new Promise<void>((resolve) => {
    notifyDeliveryStarted = resolve;
  });
  const deliveryCanFinish = new Promise<void>((resolve) => {
    finishDelivery = resolve;
  });
  const m = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(EmailSignInDelivery)
    .useValue({
      async send(to: string, code: string, purpose?: string) {
        assert.match(code, /^\d{6}$/);
        sent.set(to, code);
        purposes.set(to, purpose);
        deliveries++;
        if (to === 'verification-unavailable@example.test')
          throw new Error('private SMTP details');
        if (to === 'global-failure@example.test') {
          notifyDeliveryStarted();
          await deliveryCanFinish;
          throw new SmtpServiceUnavailable();
        }
        if (to === 'uncertain@example.test')
          throw new Error('synthetic lost response');
      },
    })
    .compile();
  const app = m.createNestApplication({ logger: false, bodyParser: false });
  t.after(() => app.close());
  configure(app);
  await app.listen(0, '127.0.0.1');
  const url = (await app.getUrl()) + '/v1/auth/email-sign-in';
  await t.test(
    'recovery options follow configured delivery independently of account identity',
    async () => {
      const previous = process.env;
      process.env = {
        ...previous,
        PHONE_SIGN_IN_ENABLED: 'false',
        PHONE_OTP_ENABLED: 'false',
      };
      const check = async (
        emailAvailable: boolean,
        resetLinkAvailable: boolean,
      ) => {
        const response = await fetch(
          new URL('password-reset/capabilities', url),
        );
        assert.equal(response.status, 200);
        assert.equal(response.headers.get('cache-control'), 'no-store');
        assert.deepEqual(await response.json(), {
          smsAvailable: false,
          emailAvailable,
          resetLinkAvailable,
          recoverySmsAvailable: false,
          recoveryEmailAvailable: process.env.RESET_SMTP_ENABLED === 'true',
        });
      };
      try {
        delete process.env.VERIFICATION_GATEWAY_URL;
        delete process.env.VERIFICATION_GATEWAY_TOKEN;
        await check(true, true);
        process.env.EMAIL_SIGN_IN_ENABLED = 'false';
        await check(false, true);
        process.env.RESET_SMTP_ENABLED = 'false';
        await check(false, false);
        process.env.VERIFICATION_GATEWAY_URL =
          'https://verification.example.test';
        process.env.VERIFICATION_GATEWAY_TOKEN = 'test-gateway-token';
        await check(false, true);
      } finally {
        process.env = previous;
      }
    },
  );
  const browserKey = randomBytes(32).toString('base64url');
  const post = (
    suffix: string,
    data: unknown,
    key = randomUUID(),
    origin = 'https://example.test',
  ) =>
    fetch(url + suffix, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Origin: origin,
        'Idempotency-Key': key,
      },
      body: JSON.stringify(data),
    });
  async function begin(
    email: string,
    key = randomUUID(),
    browser = browserKey,
  ) {
    const resp = await post('', { email, browserKey: browser }, key);
    assert.equal(resp.status, 201);
    const value = (await resp.json()) as {
      challengeId: string;
      expiresAt: string;
      resendAfter: string;
    };
    assert.deepEqual(Object.keys(value).sort(), [
      'challengeId',
      'expiresAt',
      'resendAfter',
    ]);
    return value;
  }
  const confirm = (
    email: string,
    id: string,
    extra: Record<string, unknown> = {},
  ) =>
    post('/confirm', {
      email,
      browserKey,
      challengeId: id,
      code: sent.get(email),
      ...extra,
    });
  const savedUser = async (email: string, role = 'buyer', verified = true) => {
    const {
      rows: [r],
    } = await db.query<{ id: string }>(
      `INSERT INTO users(email,display_name,role,password_hash,email_verified_at,registration_approval_state)
      VALUES($1,'Fixture',$2,'fixture',CASE WHEN $3::boolean THEN now() END,'approved') RETURNING id`,
      [email, role, verified],
    );
    return r!.id;
  };
  const noFlood = () =>
    db.query("DELETE FROM rate_limits WHERE key LIKE 'auth:%'");
  const email = 'first@example.test',
    key = randomUUID();
  process.env.EMAIL_SIGN_IN_ENABLED = 'false';
  const disabled = await fetch(url + '/capabilities');
  assert.equal(disabled.status, 200);
  assert.deepEqual(await disabled.json(), { available: false });
  assert.equal((await post('', { email, browserKey })).status, 503);
  process.env.EMAIL_SIGN_IN_ENABLED = 'true';
  assert.deepEqual(await (await fetch(url + '/capabilities')).json(), {
    available: true,
  });
  assert.equal(
    (await post('', { email, browserKey }, key, 'https://other.example'))
      .status,
    403,
  );
  assert.equal(
    (await post('', { email: 'not-an-address', browserKey })).status,
    400,
  );
  const challenge = await begin(email.toUpperCase(), key);
  assert.deepEqual(await begin(email, key), challenge);
  assert.equal(deliveries, 1);
  assert.equal(
    Date.parse(challenge.expiresAt) - Date.parse(challenge.resendAfter),
    59 * 60_000,
  );
  const cooldown = await post('', { email, browserKey });
  assert.equal(cooldown.status, 429);
  assert.ok(Number(cooldown.headers.get('Retry-After')) > 0);
  assert.equal(
    (
      await confirm(email, challenge.challengeId, {
        browserKey: randomBytes(32).toString('base64url'),
      })
    ).status,
    401,
  );
  assert.equal(
    (await confirm(email, challenge.challengeId, { registrationRole: 'admin' }))
      .status,
    400,
  );
  assert.equal(
    (
      await db.query('SELECT count(*)::int n FROM users WHERE email=$1', [
        email,
      ])
    ).rows[0].n,
    0,
  );
  assert.equal((await confirm(email, challenge.challengeId)).status, 428);
  assert.equal(
    (
      await confirm(email, challenge.challengeId, {
        acceptance: { ...acceptance, privacyVersion: 'old' },
      })
    ).status,
    400,
  );
  assert.equal(
    (await db.query('SELECT id FROM users WHERE email=$1', [email])).rowCount,
    0,
  );
  assert.equal(
    (await confirm(email, challenge.challengeId, { acceptance })).status,
    400,
  );
  const concurrent = await Promise.all(
    [1, 2].map(() =>
      confirm(email, challenge.challengeId, {
        registrationRole: 'agent',
        displayName: 'Анна',
        acceptance: {
          ...acceptance,
          newsletterConsentVersion: '2026-12-08',
          processingConsentVersion: '2026-12-08',
        },
      }),
    ),
  );
  assert.deepEqual(concurrent.map((r) => r.status).sort(), [201, 401]);
  const success = concurrent.find((r) => r.ok)!;
  assert.ok(success.headers.get('set-cookie')?.includes('HttpOnly'));
  const session = (await success.json()) as {
    csrfToken: string;
    user: {
      id: string;
      email: string;
      email_verified_at: string;
      role: string;
      display_name: string;
      registration_approval_state: string;
    };
  };
  assert.ok(session.csrfToken && session.user.email_verified_at);
  const recorded = await db.query(
    'SELECT terms_accepted_version,privacy_acknowledged_version FROM registration_document_acceptances WHERE user_id=$1',
    [session.user.id],
  );
  assert.deepEqual(recorded.rows, [
    {
      terms_accepted_version: acceptance.termsVersion,
      privacy_acknowledged_version: acceptance.privacyVersion,
    },
  ]);
  assert.deepEqual(
    (
      await db.query(
        'SELECT consent_version, granted FROM newsletter_consent_events WHERE user_id=$1',
        [session.user.id],
      )
    ).rows,
    [{ consent_version: '2026-12-08', granted: true }],
  );
  const processingProof = (userId: string) =>
    db.query(
      'SELECT consent_version,collected_at IS NOT NULL AS collected FROM registration_processing_consents WHERE user_id=$1',
      [userId],
    );
  assert.deepEqual((await processingProof(session.user.id)).rows, [
    { consent_version: '2026-12-08', collected: true },
  ]);
  assert.equal(session.user.role, 'agent');
  assert.equal(session.user.registration_approval_state, 'pending');
  assert.equal(session.user.display_name, 'Анна');
  assert.equal(
    (
      await db.query('SELECT count(*)::int n FROM sessions WHERE user_id=$1', [
        session.user.id,
      ])
    ).rows[0].n,
    1,
  );
  assert.equal(
    (
      await db.query(
        'SELECT count(*)::int n FROM registration_approval_requests WHERE user_id=$1',
        [session.user.id],
      )
    ).rows[0].n,
    1,
  );
  const existing = 'existing@example.test';
  const existingId = await savedUser(existing, 'owner');
  const ordinary = await begin(existing);
  const existingSession = await confirm(existing, ordinary.challengeId, {
    registrationRole: 'developer',
    acceptance: {
      ...acceptance,
      newsletterConsentVersion: '2026-12-08',
      processingConsentVersion: '2026-12-08',
    },
  });
  assert.equal(existingSession.status, 201);
  assert.deepEqual((await processingProof(existingId)).rows, []);
  assert.equal(
    (
      await db.query(
        'SELECT 1 FROM newsletter_consent_events WHERE user_id=$1',
        [existingId],
      )
    ).rowCount,
    0,
  );
  assert.equal(
    (
      await db.query(
        'SELECT 1 FROM registration_document_acceptances WHERE user_id=$1',
        [existingId],
      )
    ).rowCount,
    0,
  );
  const existingLogin = (await existingSession.json()) as {
    csrfToken: string;
    user: { role: string; documentsAccepted: boolean };
  };
  assert.equal(existingLogin.user.role, 'owner');
  assert.equal(existingLogin.user.documentsAccepted, false);
  const existingCookie = existingSession.headers
    .getSetCookie()[0]!
    .split(';')[0]!;
  const accountUrl = (await app.getUrl()) + '/v1';
  const authenticated = {
    Cookie: existingCookie,
    Origin: 'https://example.test',
    'Content-Type': 'application/json',
    'X-CSRF-Token': existingLogin.csrfToken,
  };
  assert.equal(
    (await fetch(accountUrl + '/listings', { headers: authenticated })).status,
    428,
  );
  const accepted = await fetch(accountUrl + '/auth/document-acceptance', {
    method: 'POST',
    headers: authenticated,
    body: JSON.stringify({ ...documentAcceptance, expectedUserId: existingId }),
  });
  assert.equal(accepted.status, 201);
  const nextProfile = await fetch(accountUrl + '/auth/me', {
    headers: authenticated,
  });
  assert.equal(
    ((await nextProfile.json()) as { documentsAccepted: boolean })
      .documentsAccepted,
    true,
  );
  assert.equal(
    (await fetch(accountUrl + '/listings', { headers: authenticated })).status,
    200,
  );
  const missing = 'mistyped@example.test',
    recovery = await begin(missing);
  assert.equal(
    (
      await confirm(missing, recovery.challengeId, {
        existingOnly: true,
        registrationRole: 'agent',
      })
    ).status,
    401,
  );
  assert.equal((await confirm(missing, recovery.challengeId)).status, 401);
  assert.equal(
    (
      await db.query('SELECT count(*)::int n FROM users WHERE email=$1', [
        missing,
      ])
    ).rows[0].n,
    0,
  );
  const admin = await savedUser('admin@example.test', 'admin');
  for (const type of [
    'admin',
    'moderator',
    'unverified',
    'inactive',
    'rejected',
    'password',
    'email',
    'guess',
    'expired',
    'conflict',
  ]) {
    await noFlood();
    const address = type + '@example.test';
    const id =
      type === 'admin'
        ? admin
        : type === 'conflict'
          ? null
          : await savedUser(address, 'buyer', type !== 'unverified');
    if (type === 'moderator')
      await db.query(
        "INSERT INTO staff_permission_grants(user_id,permission,granted_by) VALUES($1,'moderation.read',$2)",
        [id, admin],
      );
    if (type === 'inactive')
      await db.query('UPDATE users SET active=false WHERE id=$1', [id]);
    if (type === 'rejected')
      await db.query(
        "UPDATE users SET registration_approval_state='rejected' WHERE id=$1",
        [id],
      );
    const { challengeId } = await begin(address);
    if (type === 'password')
      await db.query("UPDATE users SET password_hash='changed' WHERE id=$1", [
        id,
      ]);
    if (type === 'email') {
      await db.query(
        "UPDATE users SET email='changed@example.test' WHERE id=$1",
        [id],
      );
      await db.query('UPDATE users SET email=$2 WHERE id=$1', [id, address]);
    }
    if (type === 'guess')
      for (let i = 0; i < 5; i++)
        assert.equal(
          (
            await confirm(address, challengeId, {
              code: sent.get(address) === '000000' ? '111111' : '000000',
            })
          ).status,
          401,
        );
    if (type === 'expired')
      await db.query(
        "UPDATE email_sign_in_challenges SET created_at=now()-interval '10 minutes', expires_at=now()-interval '1 minute' WHERE id=$1",
        [challengeId],
      );
    if (type === 'conflict') await savedUser(address);
    assert.equal((await confirm(address, challengeId)).status, 401, type);
  }
  await noFlood();
  const address = 'rotations@example.test',
    oldKey = randomUUID(),
    otherBrowser = randomBytes(32).toString('base64url');
  await savedUser(address);
  const cool = async (id: string) =>
    db.query(
      "UPDATE email_sign_in_challenges SET created_at=created_at-interval '61 seconds' WHERE id=$1",
      [id],
    );
  const first = await begin(address, oldKey),
    firstCode = sent.get(address);
  await cool(first.challengeId);
  const other = await begin(address, randomUUID(), otherBrowser),
    otherCode = sent.get(address);
  await cool(other.challengeId);
  const latest = await begin(address),
    latestCode = sent.get(address),
    count = deliveries;
  assert.equal((await begin(address, oldKey)).challengeId, first.challengeId);
  assert.equal(deliveries, count);
  assert.equal(
    (await confirm(address, first.challengeId, { code: firstCode })).status,
    401,
  );
  assert.equal(
    (
      await confirm(address, other.challengeId, {
        code: otherCode,
        browserKey: otherBrowser,
        existingOnly: true,
      })
    ).status,
    201,
  );
  assert.equal(
    (
      await confirm(address, latest.challengeId, {
        code: latestCode,
        existingOnly: true,
      })
    ).status,
    201,
  );
  await noFlood();
  const guesses = 'guesses@example.test',
    firstGuesses = await begin(guesses);
  let right = sent.get(guesses);
  for (let i = 0; i < 3; i++)
    assert.equal(
      (
        await confirm(guesses, firstGuesses.challengeId, {
          code: right === '000000' ? '111111' : '000000',
        })
      ).status,
      401,
    );
  await cool(firstGuesses.challengeId);
  const secondGuesses = await begin(guesses, randomUUID(), otherBrowser);
  right = sent.get(guesses);
  for (let i = 0; i < 2; i++)
    assert.equal(
      (
        await confirm(guesses, secondGuesses.challengeId, {
          browserKey: otherBrowser,
          code: right === '000000' ? '111111' : '000000',
        })
      ).status,
      401,
    );
  await cool(secondGuesses.challengeId);
  assert.equal(
    (
      await confirm(guesses, secondGuesses.challengeId, {
        browserKey: otherBrowser,
      })
    ).status,
    401,
  );
  const beforeDenied = deliveries;
  const denied = await post('', { email: guesses, browserKey });
  assert.equal(denied.status, 429);
  assert.ok(Number(denied.headers.get('Retry-After')) > 3500);
  assert.equal(beforeDenied, deliveries);
  const quota = 'quota@example.test';
  for (let i = 0; i < 5; i++)
    await cool(
      (await begin(quota, randomUUID(), randomBytes(32).toString('base64url')))
        .challengeId,
    );
  assert.equal((await post('', { email: quota, browserKey })).status, 429);
  await noFlood();
  const outage = 'global-failure@example.test',
    attempt = randomUUID(),
    countBefore = deliveries;
  const initialRequest = post('', { email: outage, browserKey }, attempt);
  await Promise.race([
    deliveryStarted,
    initialRequest.then((response) => {
      throw new Error(
        'Initial request returned before SMTP delivery started: ' +
          response.status,
      );
    }),
  ]);
  const overlap = post('', { email: outage, browserKey }, attempt);
  const release = setTimeout(finishDelivery, 300);
  try {
    const statuses = (await Promise.all([initialRequest, overlap])).map(
      (response) => response.status,
    );
    assert.deepEqual(statuses, [503, 503]);
  } finally {
    clearTimeout(release);
    finishDelivery();
  }
  assert.equal(
    (await post('', { email: outage, browserKey }, attempt)).status,
    503,
  );
  assert.equal(deliveries, countBefore + 1);
  const uncertain = 'uncertain@example.test',
    uncertainKey = randomUUID();
  const possiblyDelivered = await begin(uncertain, uncertainKey);
  assert.deepEqual(await begin(uncertain, uncertainKey), possiblyDelivered);
  assert.equal(deliveries, countBefore + 2);
  assert.equal(
    (
      await confirm(uncertain, possiblyDelivered.challengeId, {
        acceptance,
        displayName: 'Анна',
      })
    ).status,
    201,
  );

  // A new buyer chooses a password inside the cabinet after proving their email.
  await noFlood();
  const buyer = 'choose-password@example.test';
  const loginReceipt = await begin(buyer);
  const signedIn = await confirm(buyer, loginReceipt.challengeId, {
    acceptance,
    displayName: 'Анна',
  });
  assert.equal(signedIn.status, 201);
  const cookie = signedIn.headers.getSetCookie()[0]!.split(';')[0]!;
  type CabinetSession = {
    csrfToken: string;
    user: { id: string; public_id: string };
  };
  const initial = (await signedIn.json()) as CabinetSession;
  const authUrl = url.slice(0, -'/email-sign-in'.length);
  const me = (c: string) => fetch(authUrl + '/me', { headers: { cookie: c } });
  const change = (c: string, csrf: string, fields: Record<string, string>) =>
    fetch(authUrl + '/password', {
      method: 'POST',
      headers: {
        Cookie: c,
        Origin: 'https://example.test',
        'Content-Type': 'application/json',
        'X-CSRF-Token': csrf,
      },
      body: JSON.stringify(fields),
    });
  const mode = async (c: string) =>
    ((await (await me(c)).json()) as { passwordChangeMode: string })
      .passwordChangeMode;
  assert.equal(await mode(cookie), 'recent-code');
  const password = 'First-test-password-1!';
  assert.equal((await change(cookie, '', { password })).status, 403);
  const changed = await change(cookie, initial.csrfToken, { password });
  assert.equal(changed.status, 201);
  const rotated = changed.headers.getSetCookie()[0]!.split(';')[0]!;
  const result = (await changed.json()) as CabinetSession;
  assert.equal(result.user.id, initial.user.id);
  assert.equal((await me(cookie)).status, 401);
  assert.equal(await mode(rotated), 'current-password');
  assert.equal(
    (
      await change(rotated, result.csrfToken, {
        password: 'Another-password-42!',
      })
    ).status,
    403,
  );
  assert.equal(
    (
      await change(rotated, result.csrfToken, {
        currentPassword: 'wrong',
        password: 'Another-password-42!',
      })
    ).status,
    403,
  );
  const again = await change(rotated, result.csrfToken, {
    currentPassword: password,
    password: 'Another-password-42!',
  });
  assert.equal(again.status, 201);
  const credentials = (value: string) =>
    fetch(authUrl + '/login', {
      method: 'POST',
      headers: {
        Origin: 'https://example.test',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ email: buyer, password: value }),
    });
  assert.equal((await credentials(password)).status, 401);
  const last = await credentials('Another-password-42!');
  assert.equal(last.status, 201);
  assert.equal(
    ((await last.json()) as CabinetSession).user.public_id,
    initial.user.public_id,
  );
  for (const reason of ['expired', 'contact-changed'] as const) {
    await noFlood();
    const address = reason + '-password@example.test';
    const challenge = await begin(address);
    const login = await confirm(address, challenge.challengeId, {
      acceptance,
      displayName: 'Анна',
    });
    const verified = (await login.json()) as CabinetSession;
    const current = login.headers.getSetCookie()[0]!.split(';')[0]!;
    assert.equal(await mode(current), 'recent-code');
    if (reason === 'expired') {
      await db.query(
        "UPDATE sessions SET password_change_until=clock_timestamp()-interval '1 second' WHERE user_id=$1",
        [verified.user.id],
      );
    } else {
      await db.query('UPDATE users SET email=$2 WHERE id=$1', [
        verified.user.id,
        'renamed-' + address,
      ]);
    }
    assert.equal(await mode(current), 'current-password');
    assert.equal(
      (await change(current, verified.csrfToken, { password })).status,
      403,
    );
  }

  const verification = authUrl + '/verification/email';
  const ownerSession = async (id: string) => {
    const secret = token();
    await db.query(
      `INSERT INTO sessions(user_id,token_hash,csrf_hash,expires_at)
       VALUES($1,$2,$3,now()+interval '1 day')`,
      [id, hash(secret), hash(token())],
    );
    return { Authorization: 'Bearer ' + secret };
  };
  const unverifiedOwner = async (email: string) => {
    const id = await savedUser(email, 'owner', false);
    await acceptFixtureDocuments(db, id);
    const headers = await ownerSession(id);
    const request = (
      key = randomUUID(),
      body: unknown = { expectedUserId: id },
    ) =>
      fetch(verification + '/otp', {
        method: 'POST',
        headers: {
          ...headers,
          'Content-Type': 'application/json',
          'Idempotency-Key': key,
        },
        body: JSON.stringify(body),
      });
    const verify = (body: unknown, session = headers) =>
      fetch(verification + '/otp/confirm', {
        method: 'POST',
        headers: { ...session, 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
    async function issue() {
      const res = await request();
      assert.equal(res.status, 201);
      const { challengeId } = (await res.json()) as { challengeId: string };
      return { challengeId, code: sent.get(email)! };
    }
    return { id, headers, request, verify, issue };
  };

  await t.test(
    'current email uses a distinct session-bound proof and shared address budget',
    async () => {
      await noFlood();
      const email = 'verify-current@example.test';
      const owner = await unverifiedOwner(email);
      const other = await unverifiedOwner('verify-other@example.test');
      const anotherSession = await ownerSession(owner.id);
      const capabilities = verification + '/capabilities';
      assert.equal((await fetch(capabilities)).status, 401);
      const offered = await fetch(capabilities, { headers: owner.headers });
      assert.deepEqual(await offered.json(), { otpAvailable: true });
      assert.equal(offered.headers.get('cache-control'), 'no-store');
      assert.equal(
        (await owner.request(randomUUID(), { expectedUserId: other.id }))
          .status,
        409,
      );
      assert.equal(
        (await owner.request(randomUUID(), { expectedUserId: owner.id, email }))
          .status,
        400,
      );
      const key = randomUUID();
      const before = deliveries;
      const [first, retry] = await Promise.all([
        owner.request(key),
        owner.request(key),
      ]);
      assert.equal(first.status, 201);
      assert.equal(retry.status, 201);
      const receipt = (await first.json()) as {
        challengeId: string;
        expiresAt: string;
        resendAfter: string;
      };
      assert.deepEqual(await retry.json(), receipt);
      assert.deepEqual(Object.keys(receipt).sort(), [
        'challengeId',
        'expiresAt',
        'resendAfter',
      ]);
      assert.equal(
        Date.parse(receipt.expiresAt) - Date.parse(receipt.resendAfter),
        9 * 60_000,
      );
      assert.equal(deliveries, before + 1);
      assert.equal(purposes.get(email), 'verify-current-email');
      const proof = {
        challengeId: receipt.challengeId,
        code: sent.get(email)!,
      };
      const cooldown = await owner.request();
      assert.equal(cooldown.status, 429);
      assert.ok(Number(cooldown.headers.get('retry-after')) > 0);
      assert.equal((await post('', { email, browserKey })).status, 429);
      assert.equal((await confirm(email, proof.challengeId)).status, 401);
      assert.equal((await owner.verify(proof, anotherSession)).status, 400);
      assert.equal((await other.verify(proof)).status, 400);
      assert.equal(
        (await owner.verify({ ...proof, code: '12345' })).status,
        400,
      );
      const [a, b] = await Promise.all([
        owner.verify(proof),
        owner.verify(proof),
      ]);
      assert.deepEqual([a.status, b.status].sort(), [201, 409]);
      const success = a.status === 201 ? a : b;
      assert.deepEqual(await success.json(), { verified: true });
      assert.equal(success.headers.get('set-cookie'), null);
      assert.equal((await owner.verify(proof)).status, 409);
      const { rows } = await db.query(
        `SELECT email_verified_at IS NOT NULL AS verified,
        (SELECT count(*)::int FROM sessions WHERE user_id=u.id) AS sessions,
        (SELECT count(*)::int FROM audit_events WHERE actor_id=u.id AND action='auth.email.confirmed') AS confirmations
       FROM users u WHERE id=$1`,
        [owner.id],
      );
      assert.deepEqual(rows, [
        { verified: true, sessions: 2, confirmations: 1 },
      ]);
    },
  );

  await t.test(
    'current email invalidates superseded, exhausted, expired and stale-address codes',
    async () => {
      await noFlood();
      const email = 'verify-retry@example.test';
      const owner = await unverifiedOwner(email);
      const old = await owner.issue();
      await db.query(
        "UPDATE email_sign_in_challenges SET created_at=created_at-interval '61 seconds' WHERE id=$1",
        [old.challengeId],
      );
      const current = await owner.issue();
      assert.equal((await owner.verify(old)).status, 400);
      const wrong = current.code === '000000' ? '000001' : '000000';
      for (let i = 0; i < 5; i++)
        assert.equal(
          (await owner.verify({ ...current, code: wrong })).status,
          400,
        );
      assert.equal((await owner.verify(current)).status, 400);
      const limit = await owner.request();
      assert.equal(limit.status, 429);
      assert.ok(Number(limit.headers.get('retry-after')) > 60);
      const stale = await unverifiedOwner('verify-stale@example.test');
      const expired = await stale.issue();
      await db.query(
        `UPDATE email_sign_in_challenges SET created_at=created_at-interval '11 minutes',
       expires_at=clock_timestamp()-interval '1 second' WHERE id=$1`,
        [expired.challengeId],
      );
      assert.equal((await stale.verify(expired)).status, 400);
      const moved = await stale.issue();
      await db.query(
        "UPDATE users SET email='moved@example.test' WHERE id=$1",
        [stale.id],
      );
      assert.equal((await stale.verify(moved)).status, 400);
      await db.query(
        "UPDATE users SET email='verify-stale@example.test' WHERE id=$1",
        [stale.id],
      );
      assert.equal((await stale.verify(moved)).status, 400);
    },
  );

  await t.test(
    'verification does not enable public sign-in or disclose failed SMTP delivery',
    async () => {
      await noFlood();
      const email = 'verification-unavailable@example.test';
      const owner = await unverifiedOwner(email);
      const previous = process.env;
      process.env = { ...previous, EMAIL_SIGN_IN_ENABLED: 'false' };
      try {
        const key = randomUUID();
        const before = deliveries;
        for (let i = 0; i < 2; i++) {
          const res = await owner.request(key);
          assert.equal(res.status, 503);
          assert.doesNotMatch(await res.text(), /private SMTP details/);
        }
        assert.equal(deliveries, before + 1);
        assert.equal((await post('', { email, browserKey })).status, 503);
        process.env.RESET_SMTP_ENABLED = 'false';
        const offered = await fetch(verification + '/capabilities', {
          headers: owner.headers,
        });
        assert.deepEqual(await offered.json(), { otpAvailable: false });
        assert.equal((await owner.request()).status, 503);
        assert.equal(deliveries, before + 1);
      } finally {
        process.env = previous;
      }
    },
  );
});
