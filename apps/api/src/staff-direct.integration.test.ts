import 'reflect-metadata';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { randomBytes, randomUUID } from 'node:crypto';
import { Pool } from 'pg';
import { Test } from '@nestjs/testing';
import { AppModule } from './app.module';
import { configure } from './bootstrap';
import { hash, passwordHash, token } from './common/security';
import { migrate } from './modules/database/migrate';
import {
  PhoneOtpDelivery,
  type PhoneOtpMessage,
} from './modules/auth/phone-otp-delivery';
import { acceptFixtureDocuments } from './test-helpers/registration-acceptance';

test('direct staff sessions require an eligible account, bind to the staff entry point and respect revocation', async (t) => {
  const database = new URL(process.env.TEST_DATABASE_URL!);
  assert.ok(['127.0.0.1', 'localhost'].includes(database.hostname));
  assert.ok(database.pathname.startsWith('/raui_test_'));
  assert.equal(process.env.DATABASE_URL, process.env.TEST_DATABASE_URL);
  const local: Record<string, string | undefined> = {
    STAFF_TOTP_REQUIRED: 'false',
    STAFF_TOTP_ENCRYPTION_KEY: undefined,
    PHONE_SIGN_IN_ENABLED: 'true',
    PHONE_OTP_ENABLED: 'true',
    PHONE_OTP_PEPPER: randomBytes(32).toString('base64url'),
    PHONE_OTP_GATEWAY_URL: 'https://otp.example.test/dispatch',
    PHONE_OTP_GATEWAY_TOKEN: 'integration-test-only-token',
    NOTIFICORE_API_KEY: undefined,
    NOTIFICORE_SENDER: undefined,
  };
  for (const [key, value] of Object.entries(local)) {
    const previous = process.env[key];
    t.after(() => {
      if (previous === undefined) delete process.env[key];
      else process.env[key] = previous;
    });
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  const pool = new Pool({ connectionString: database.toString() });
  t.after(() => pool.end());
  await migrate(pool);
  const sms: PhoneOtpMessage[] = [];
  const module = await Test.createTestingModule({ imports: [AppModule] })
    .overrideProvider(PhoneOtpDelivery)
    .useValue({
      async send(message: PhoneOtpMessage) {
        sms.push(message);
        return 'accepted';
      },
    })
    .compile();
  const app = module.createNestApplication({
    bodyParser: false,
    logger: false,
  });
  configure(app);
  await app.listen(0, '127.0.0.1');
  t.after(() => app.close());
  const base = (await app.getUrl()) + '/v1/';
  const password = randomBytes(28).toString('base64url'),
    encoded = await passwordHash(password);
  const signIn = 'auth/staff-sign-in/';
  async function account(role: 'admin' | 'buyer', phone: string) {
    const id = randomUUID(),
      email = id + '@example.test';
    await pool.query(
      "INSERT INTO users (id,email,password_hash,display_name,role,phone,email_verified_at,phone_verified_at) VALUES ($1,$2,$3,'Staff test',$4,$5,now(),now())",
      [id, email, encoded, role, phone],
    );
    await acceptFixtureDocuments(pool, id);
    return { id, email, phone };
  }
  const admin = await account('admin', '+79990001401'),
    staff = await account('buyer', '+79990001402'),
    user = await account('buyer', '+79990001403');
  await pool.query(
    "INSERT INTO staff_permission_grants(user_id,permission,granted_by) VALUES($1,'moderation.photo',$2)",
    [staff.id, admin.id],
  );
  function call(
    path: string,
    body?: unknown,
    headers: Record<string, string> = {},
  ) {
    return fetch(base + path, {
      method: body === undefined ? 'GET' : 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Idempotency-Key': randomUUID(),
        ...headers,
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      signal: AbortSignal.timeout(10000),
    });
  }
  async function checkSession(
    response: Response,
    expectedId: string,
    staffSession: boolean,
  ) {
    assert.equal(response.status, 201);
    assert.match(response.headers.get('cache-control') ?? '', /no-store/);
    const cookie = response.headers.get('set-cookie') ?? '';
    const match = /^raui_session=([A-Za-z0-9_-]{43});/.exec(cookie);
    assert.ok(match);
    assert.match(cookie, /HttpOnly/i);
    const data = (await response.json()) as {
      user: { id: string };
      csrfToken: string;
    };
    assert.equal(data.user.id, expectedId);
    assert.match(data.csrfToken, /^[A-Za-z0-9_-]{43}$/);
    assert.ok(!('ticket' in data || 'sessionToken' in data));
    const result = await pool.query(
      'SELECT 1 FROM sessions WHERE user_id=$1 AND token_hash=$2 AND csrf_hash=$3 AND staff_assured_until IS NULL AND staff_totp_factor_id IS NULL AND revoked_at IS NULL',
      [
        expectedId,
        (staffSession ? 'staff:v1:' : '') + hash(match[1]!),
        hash(data.csrfToken),
      ],
    );
    assert.equal(result.rowCount, 1);
    return { cookie: match[0].slice(0, -1) };
  }
  await t.test(
    'ordinary and unverified users receive no staff session',
    async () => {
      for (const body of [
        { email: user.email, password },
        { email: admin.email, password: password + '-invalid' },
      ]) {
        const denied = await call(signIn + 'password', body);
        assert.equal(denied.status, 401);
        assert.equal(denied.headers.get('set-cookie'), null);
      }
      const blocked = await call(signIn + 'password', {
        email: admin.email,
        password,
        transport: 'bearer',
      });
      assert.equal(blocked.status, 400);
      assert.equal(blocked.headers.get('set-cookie'), null);
      await pool.query('UPDATE users SET phone_verified_at=NULL WHERE id=$1', [
        staff.id,
      ]);
      assert.equal(
        (await call(signIn + 'password', { email: staff.email, password }))
          .status,
        401,
      );
      await pool.query('UPDATE users SET phone_verified_at=now() WHERE id=$1', [
        staff.id,
      ]);
      assert.equal(
        (
          await pool.query(
            'SELECT 1 FROM sessions WHERE user_id=ANY($1::uuid[])',
            [[user.id, staff.id, admin.id]],
          )
        ).rowCount,
        0,
      );
    },
  );
  await t.test(
    'normal cookie and old bearer never acquire staff privileges',
    async () => {
      const regular = await checkSession(
        await call('auth/login', { email: admin.email, password }),
        admin.id,
        false,
      );
      assert.equal((await call('admin/users', undefined, regular)).status, 403);
      assert.equal(
        (await call('auth/staff-totp/status', undefined, regular)).status,
        403,
      );
      const prior = await call('auth/login', {
        email: user.email,
        password,
        transport: 'bearer',
      });
      assert.equal(prior.status, 201);
      const { sessionToken } = (await prior.json()) as { sessionToken: string };
      const ordinary = { authorization: 'Bearer ' + sessionToken };
      assert.equal((await call('auth/me', undefined, ordinary)).status, 200);
      await pool.query(
        "INSERT INTO staff_permission_grants(user_id,permission,granted_by) VALUES($1,'moderation.text',$2)",
        [user.id, admin.id],
      );
      assert.equal(
        (await call('admin/moderation', undefined, ordinary)).status,
        403,
      );
      await pool.query('DELETE FROM staff_permission_grants WHERE user_id=$1', [
        user.id,
      ]);
    },
  );
  await t.test(
    'password issues staff cookie only, REST password issues separate bearer only',
    async () => {
      const direct = await checkSession(
        await call(signIn + 'password', { email: admin.email, password }),
        admin.id,
        true,
      );
      assert.equal((await call('admin/users', undefined, direct)).status, 200);
      const status = await call('auth/staff-totp/status', undefined, direct);
      assert.equal(status.status, 200);
      assert.deepEqual(await status.json(), {
        enrolled: false,
        assuredUntil: null,
        available: false,
        required: false,
      });
      const fromCookie = {
        authorization: 'Bearer ' + direct.cookie.split('=')[1],
      };
      assert.equal(
        (await call('admin/users', undefined, fromCookie)).status,
        401,
      );

      const rest = await call('auth/login', {
        email: admin.email,
        password,
        transport: 'bearer',
      });
      assert.equal(rest.status, 201);
      assert.equal(rest.headers.get('set-cookie'), null);
      const { sessionToken } = (await rest.json()) as { sessionToken: string };
      assert.equal(
        (
          await pool.query(
            'SELECT 1 FROM sessions WHERE user_id=$1 AND token_hash=$2',
            [admin.id, 'staff-api:v1:' + hash(sessionToken)],
          )
        ).rowCount,
        1,
      );
      assert.equal(
        (
          await call('admin/users', undefined, {
            authorization: 'Bearer ' + sessionToken,
          })
        ).status,
        200,
      );
      assert.equal(
        (
          await call('admin/users', undefined, {
            cookie: 'raui_session=' + sessionToken,
          })
        ).status,
        401,
      );
    },
  );
  async function challenge(phone: string) {
    const browserKey = token();
    const response = await call(signIn + 'sms', { phone, browserKey });
    assert.equal(response.status, 201);
    const result = (await response.json()) as {
      challengeId: string;
      delivery: string;
    };
    assert.equal(result.delivery, 'unknown');
    return { challengeId: result.challengeId, phone, browserKey };
  }
  await t.test(
    'SMS is delivered only to staff, a successful code is single-use and role revocation takes effect',
    async () => {
      const unprivileged = await challenge(user.phone);
      assert.equal(sms.length, 0);
      const denied = await call(signIn + 'sms/confirm', {
        ...unprivileged,
        code: '000000',
      });
      assert.equal(denied.status, 401);
      assert.equal(denied.headers.get('set-cookie'), null);
      const receipt = await challenge(staff.phone);
      assert.equal(sms.length, 1);
      assert.equal(sms[0]!.challengeId, receipt.challengeId);
      assert.equal(sms[0]!.destination, staff.phone);
      const proof = { ...receipt, code: sms[0]!.code };
      const response = await call(signIn + 'sms/confirm', proof);
      const limited = await checkSession(response, staff.id, true);
      assert.equal(
        (await call('admin/moderation', undefined, limited)).status,
        200,
      );
      assert.equal((await call('admin/users', undefined, limited)).status, 403);
      assert.equal((await call(signIn + 'sms/confirm', proof)).status, 401);
      await pool.query('DELETE FROM staff_permission_grants WHERE user_id=$1', [
        staff.id,
      ]);
      assert.equal(
        (await call('admin/moderation', undefined, limited)).status,
        403,
      );
      assert.equal(
        (await call('auth/staff-totp/status', undefined, limited)).status,
        403,
      );
    },
  );
  await t.test(
    'SMS verification rechecks live eligibility before a session is issued',
    async () => {
      const receipt = await challenge(admin.phone);
      const message = sms.find((m) => m.challengeId === receipt.challengeId);
      assert.ok(message);
      await pool.query('UPDATE users SET active=false WHERE id=$1', [admin.id]);
      const response = await call(signIn + 'sms/confirm', {
        ...receipt,
        code: message.code,
      });
      assert.equal(response.status, 401);
      assert.equal(response.headers.get('set-cookie'), null);
    },
  );
});
