import 'reflect-metadata';
import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { Test } from '@nestjs/testing';
import { Pool } from 'pg';
import { AppModule } from './app.module';
import { configure } from './bootstrap';
import { hash, passwordMatches, token } from './common/security';
import { PasswordRecoveryMail } from './modules/auth/password-recovery';
import {
  PhoneOtpDelivery,
  type PhoneOtpMessage,
} from './modules/auth/phone-otp-delivery';
import { migrate } from './modules/database/migrate';

test('password recovery uses a browser-bound code and a single-use reset grant without signing in', async (t) => {
  const url = new URL(process.env.TEST_DATABASE_URL!);
  assert.ok(['127.0.0.1', 'localhost'].includes(url.hostname));
  assert.match(url.pathname, /^\/raui_test_[a-f0-9]+$/);
  assert.equal(process.env.DATABASE_URL, url.href);
  const db = new Pool({ connectionString: url.href });
  t.after(() => db.end());
  await migrate(db);
  Object.assign(process.env, {
    WEB_ORIGIN: 'https://example.test',
    RESET_SMTP_ENABLED: 'true',
    RESET_SMTP_PASSWORD: 'test-fixture',
    EMAIL_SIGN_IN_ENABLED: 'false',
    PHONE_OTP_ENABLED: 'true',
    PHONE_SIGN_IN_ENABLED: 'false',
    PHONE_OTP_PEPPER: randomBytes(32).toString('base64url'),
    PHONE_OTP_GATEWAY_URL: 'https://otp.example.test/dispatch',
    PHONE_OTP_GATEWAY_TOKEN: 'test-fixture-token',
  });
  const emails = new Map<string, string>();
  const messages = new Map<string, PhoneOtpMessage>();
  let deliveries = 0;
  const module = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(PasswordRecoveryMail)
    .useValue({
      async send(address: string, code: string) {
        deliveries++;
        emails.set(address, code);
      },
    })
    .overrideProvider(PhoneOtpDelivery)
    .useValue({
      async send(message: PhoneOtpMessage) {
        deliveries++;
        messages.set(message.destination, message);
        return 'accepted';
      },
    })
    .compile();
  const app = module.createNestApplication({
    logger: false,
    bodyParser: false,
  });
  t.after(() => app.close());
  configure(app);
  await app.listen(0, '127.0.0.1');
  const origin = await app.getUrl();
  const path = origin + '/v1/auth/password-reset/code';
  const browserKey = token();
  const post = (suffix: string, body: unknown, key = randomUUID()) =>
    fetch(path + suffix, {
      method: 'POST',
      headers: {
        Origin: 'https://example.test',
        'Content-Type': 'application/json',
        'Idempotency-Key': key,
      },
      body: JSON.stringify(body),
    });
  const email = 'reset-proof@example.test';
  const phone = '+79990001170';
  const noAccount = 'no-account@example.test';
  const expiringEmail = 'expires-reset@example.test';
  const user = randomUUID();
  await db.query(
    `INSERT INTO users (id,email,phone,display_name,role,password_hash,email_verified_at,phone_verified_at,registration_approval_state)
     VALUES($1,$2,$3,'Тестовый пользователь','owner','fixture',now(),now(),'approved')`,
    [user, email, phone],
  );
  await db.query(
    `INSERT INTO users (email,display_name,role,password_hash,email_verified_at,registration_approval_state)
     VALUES($1,'Тест срока действия','owner','fixture',now(),'approved')`,
    [expiringEmail],
  );
  const sessionId = randomUUID();
  await db.query(
    `INSERT INTO sessions(id,user_id,token_hash,csrf_hash,expires_at)
     VALUES($1,$2,$3,$4,now()+interval '1 day')`,
    [sessionId, user, hash(token()), hash(token())],
  );
  assert.equal(
    (
      await post('', {
        channel: 'phone',
        destination: '+19990001170',
        browserKey,
      })
    ).status,
    400,
  );
  const key = randomUUID();
  const emailRequest = { channel: 'email', destination: email, browserKey };
  const receipt = async (result: Response) => {
    assert.equal(result.status, 201);
    assert.equal(result.headers.get('set-cookie'), null);
    const body = (await result.json()) as {
      challengeId: string;
      expiresAt: string;
      resendAfter: string;
    };
    assert.deepEqual(Object.keys(body).sort(), [
      'challengeId',
      'expiresAt',
      'resendAfter',
    ]);
    assert.equal(
      Date.parse(body.expiresAt) - Date.parse(body.resendAfter),
      14 * 60_000,
    );
    return body;
  };
  const [byEmail, duplicate, byPhone, expiring] = await Promise.all([
    post('', emailRequest, key).then(receipt),
    post('', emailRequest, key).then(receipt),
    post('', { channel: 'phone', destination: phone, browserKey }).then(
      receipt,
    ),
    post('', { channel: 'email', destination: expiringEmail, browserKey }).then(
      receipt,
    ),
    post('', { channel: 'email', destination: noAccount, browserKey }).then(
      receipt,
    ),
  ]);
  assert.deepEqual(duplicate, byEmail);
  assert.equal(deliveries, 3);
  assert.ok(!emails.has(noAccount));
  const phoneMessage = messages.get(phone)!;
  assert.equal(phoneMessage.challengeId, byPhone.challengeId);
  assert.match(phoneMessage.code, /^\d{6}$/);
  const stored = await db.query<{ code_digest: string }>(
    'SELECT code_digest FROM password_recovery_codes WHERE id=$1',
    [byPhone.challengeId],
  );
  assert.match(stored.rows[0]!.code_digest, /^[a-f0-9]{64}$/);
  assert.notEqual(stored.rows[0]!.code_digest, hash(phoneMessage.code));
  const verify = (id: string, code: string, proof = browserKey) =>
    post('/verify', { challengeId: id, code, browserKey: proof });
  const expiryCode = emails.get(expiringEmail)!;
  await db.query(
    "UPDATE password_recovery_codes SET expires_at=now()-interval '1 second' WHERE id=$1",
    [expiring.challengeId],
  );
  assert.equal((await verify(expiring.challengeId, expiryCode)).status, 400);
  await db.query(
    "UPDATE password_recovery_codes SET expires_at=now()+interval '1 second' WHERE id=$1",
    [expiring.challengeId],
  );
  const expiringGrant = await verify(expiring.challengeId, expiryCode);
  assert.equal(expiringGrant.status, 201);
  await db.query(
    "UPDATE password_recovery_codes SET grant_expires_at=now()-interval '1 second' WHERE id=$1",
    [expiring.challengeId],
  );
  const expiringToken = ((await expiringGrant.json()) as { resetToken: string })
    .resetToken;
  assert.equal(
    (
      await post('/confirm', {
        resetToken: expiringToken,
        browserKey,
        password: 'Never-saved-1!',
      })
    ).status,
    400,
  );
  const unchanged = await db.query<{ password_hash: string }>(
    'SELECT password_hash FROM users WHERE email=$1',
    [expiringEmail],
  );
  assert.equal(unchanged.rows[0]!.password_hash, 'fixture');
  assert.equal(
    (await verify(byPhone.challengeId, phoneMessage.code, token())).status,
    400,
  );
  const correctEmail = emails.get(email)!;
  const wrong = correctEmail === '000000' ? '000001' : '000000';
  for (const attempt of [1, 2, 3]) {
    const wrongResult = await verify(byEmail.challengeId, wrong);
    assert.equal(wrongResult.status, attempt === 3 ? 429 : 400);
    if (attempt === 3)
      assert.equal(wrongResult.headers.get('retry-after'), '900');
  }
  assert.equal((await verify(byEmail.challengeId, correctEmail)).status, 429);
  assert.equal((await post('', emailRequest)).status, 429);
  const failed = await db.query<{ failed_attempts: number }>(
    'SELECT failed_attempts FROM password_recovery_codes WHERE id=$1 AND locked_until>now()',
    [byEmail.challengeId],
  );
  assert.deepEqual(failed.rows, [{ failed_attempts: 3 }]);

  const tokenResult = await verify(byPhone.challengeId, phoneMessage.code);
  assert.equal(tokenResult.status, 201);
  assert.equal(tokenResult.headers.get('set-cookie'), null);
  const { resetToken } = (await tokenResult.json()) as { resetToken: string };
  assert.match(resetToken, /^[\w-]{43}$/);
  const persisted = await db.query<{ grant_digest: string; minutes: number }>(
    `SELECT grant_digest, ceil(extract(epoch from grant_expires_at-now())/60)::int minutes
     FROM password_recovery_codes WHERE id=$1`,
    [byPhone.challengeId],
  );
  assert.deepEqual(persisted.rows, [
    { grant_digest: hash(resetToken), minutes: 15 },
  ]);
  const replay = await verify(byPhone.challengeId, phoneMessage.code);
  assert.deepEqual(await replay.json(), { resetToken });
  const password = 'Recovery-verified-42!';
  const finish = (key = browserKey) =>
    post('/confirm', { resetToken, browserKey: key, password });
  assert.equal((await finish(token())).status, 400);
  const results = await Promise.all([finish(), finish()]);
  assert.deepEqual(results.map((result) => result.status).sort(), [201, 400]);
  assert.ok(
    results.every((result) => result.headers.get('set-cookie') === null),
  );
  const [storedPassword] = (
    await db.query<{ password_hash: string }>(
      'SELECT password_hash FROM users WHERE id=$1',
      [user],
    )
  ).rows;
  assert.ok(await passwordMatches(password, storedPassword!.password_hash));
  const [session] = (
    await db.query<{ revoked_at: Date | null }>(
      'SELECT revoked_at FROM sessions WHERE id=$1',
      [sessionId],
    )
  ).rows;
  assert.ok(session?.revoked_at);
  assert.equal(
    (await verify(byPhone.challengeId, phoneMessage.code)).status,
    400,
  );
});
