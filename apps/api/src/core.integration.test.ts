import { hash } from './common/security';
import { randomUUID } from 'node:crypto';
import 'reflect-metadata';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  acceptance,
  documentAcceptance,
} from './test-helpers/registration-acceptance';
import { Test } from '@nestjs/testing';
import { Pool } from 'pg';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import sharp from 'sharp';
import { AppModule } from './app.module';
import { configure } from './bootstrap';
import { Database } from './modules/database/database';
import { migrate } from './modules/database/migrate';
import { assertAppliedMigrations } from './test-helpers/migration-ledger';
import {
  VerificationDelivery,
  VerificationMessage,
} from './modules/auth/delivery';
import { MediaWorker, WorkerModule } from './modules/media/worker';
import { ObjectStorage } from './modules/media/storage';
import { variantKeys } from './modules/media/image-variants';
import { FeedPhotos } from './modules/professional/feed-photos';
import { InvitationMailer } from './modules/organizations/email-invitations';
import { signIdentity } from '@raui/config/ingress';

class CaptureDelivery extends VerificationDelivery {
  readonly messages: VerificationMessage[] = [];
  resetUnavailable = false;
  async send(message: VerificationMessage) {
    this.messages.push(message);
    if (this.resetUnavailable && message.purpose === 'reset') {
      // Exercise the real gateway's timeout duration without external services.
      await new Promise<void>((resolve) => setTimeout(resolve, 5000));
      throw new Error('fixture delivery outage');
    }
  }
  latest(destination: string, purpose: VerificationMessage['purpose']) {
    return [...this.messages]
      .reverse()
      .find((m) => m.destination === destination && m.purpose === purpose)!
      .token;
  }
}
interface Session {
  sessionToken: string;
  csrfToken: string;
  user: { id: string; public_id: string };
}
interface Entity {
  id: string;
  version: number;
  status: string;
  source_id: string;
  property_id: string;
}
const address = {
  formatted: 'Москва, Тверская, 1',
  locality: 'Москва',
  longitude: 37.6173,
  latitude: 55.7558,
};

test('Phase 2 PostgreSQL/PostGIS and HTTP acceptance', async (t) => {
  assert.ok(
    process.env.TEST_DATABASE_URL?.includes('/raui_test_'),
    'Isolated test database required',
  );
  const pool = new Pool({ connectionString: process.env.TEST_DATABASE_URL });
  await migrate(pool);
  await migrate(pool);
  const delivery = new CaptureDelivery();
  const invitations: { destination: string; token: string }[] = [];
  const module = await Test.createTestingModule({
    imports: [AppModule, WorkerModule],
  })
    .overrideProvider(VerificationDelivery)
    .useValue(delivery)
    .overrideProvider(InvitationMailer)
    .useValue({
      available: () => true,
      send: async (message: (typeof invitations)[number]) => {
        invitations.push(message);
      },
    })
    .compile();
  const app = module.createNestApplication({
    bodyParser: false,
    logger: false,
  });
  configure(app);
  await app.listen(0, '127.0.0.1');
  const base = await app.getUrl(),
    db = app.get(Database),
    worker = app.get(MediaWorker),
    storage = app.get(ObjectStorage);
  async function call(
    path: string,
    method = 'GET',
    body?: unknown,
    session?: Session,
    key?: string,
    extra: Record<string, string> = {},
  ) {
    const response = await fetch(`${base}/v1${path}`, {
      method,
      headers: {
        ...(body ? { 'Content-Type': 'application/json' } : {}),
        ...(session ? { Authorization: `Bearer ${session.sessionToken}` } : {}),
        ...(key ? { 'Idempotency-Key': key } : {}),
        ...extra,
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    const text = await response.text();
    let data: unknown;
    try {
      data = JSON.parse(text);
    } catch {
      data = text;
    }
    return { status: response.status, data, headers: response.headers };
  }
  async function ok<T>(
    path: string,
    method = 'GET',
    body?: unknown,
    session?: Session,
    key?: string,
  ): Promise<T> {
    const response = await call(path, method, body, session, key);
    assert.ok(
      response.status >= 200 && response.status < 300,
      `${method} ${path}: ${response.status} ${JSON.stringify(response.data)}`,
    );
    return response.data as T;
  }
  async function joinOrganization(
    id: string,
    manager: Session,
    member: Session,
  ) {
    const invitation = await ok<{ id: string }>(
      `/organizations/${id}/invitations`,
      'POST',
      { userId: member.user.id, role: 'member' },
      manager,
    );
    await ok(
      `/me/organization-invitations/${invitation.id}/accept`,
      'POST',
      {},
      member,
    );
  }
  let phoneCounter = 0;
  async function account(name: string, role = 'owner'): Promise<Session> {
    const email = `${name}@example.test`;
    await ok('/auth/register', 'POST', {
      email,
      password: 'correct-long-password',
      displayName: name,
      role,
      acceptance,
    });
    await ok('/auth/verification/email/confirm', 'POST', {
      token: delivery.latest(email, 'email'),
    });
    const session = await ok<Session>('/auth/login', 'POST', {
      email,
      password: 'correct-long-password',
      transport: 'bearer',
    });
    const phone = `+7999${String(++phoneCounter).padStart(7, '0')}`;
    await ok('/auth/verification/phone', 'POST', { phone }, session);
    await ok(
      '/auth/verification/phone/confirm',
      'POST',
      { token: delivery.latest(phone, 'phone') },
      session,
    );
    // These fixtures exercise business behavior, independently of onboarding.
    await pool.query(
      "UPDATE users SET registration_approval_state='approved' WHERE email=$1",
      [email],
    );
    return session;
  }
  async function property(
    session: Session,
    key: string,
    organizationId?: string,
    extra: Record<string, unknown> = {},
  ) {
    return ok<Entity>(
      '/properties',
      'POST',
      {
        category: 'apartment',
        address,
        attributes: { area: 55, kitchen_area: 10 },
        ...(organizationId ? { organizationId } : {}),
        ...extra,
      },
      session,
      key,
    );
  }
  const summary = (session: Session) =>
    ok<{ total: number; sale: number; rent: number }>(
      '/listings/summary',
      'GET',
      undefined,
      session,
    );
  const incompleteForm = {
    step: 1,
    category: 'apartment',
    deal: 'sale',
    region: 'moscow',
    organizationId: '',
    locality: '',
    address: 'Москва, ул.',
    longitude: '-',
    latitude: '',
    coordinatesFromSuggestion: false,
    attributes: { area: '1,' },
    title: '',
    price: '',
    terms: {},
  };
  let owner: Session, other: Session, admin: Session, buyer: Session;
  let listing: Entity, physical: Entity;
  try {
    t.beforeEach(async () => {
      await db.pool.query('DELETE FROM rate_limits');
    });
    await t.test(
      'migrations are clean, repeatable, checksum-protected and atomic',
      async () => {
        await assertAppliedMigrations(pool);
        const directory = resolve(
          process.env.LOCAL_PRIVATE_DIR!,
          'migration-fixtures',
        );
        await mkdir(directory, { recursive: true });
        await writeFile(
          resolve(directory, '001_core.sql'),
          (await readFile('migrations/001_core.sql', 'utf8')) +
            '\n-- tampered\n',
        );
        await assert.rejects(migrate(pool, directory), /checksum changed/);
        await writeFile(
          resolve(directory, '002_broken.sql'),
          'CREATE TABLE must_rollback(id int); SELECT missing_column;',
        );
        // Use a directory with only the failing new migration.
        const failed = resolve(directory, 'failed');
        await mkdir(failed);
        await writeFile(
          resolve(failed, '002_broken.sql'),
          'CREATE TABLE must_rollback(id int); SELECT missing_column;',
        );
        await assert.rejects(migrate(pool, failed));
        assert.equal(
          (await pool.query("SELECT to_regclass('must_rollback') AS relation"))
            .rows[0].relation,
          null,
        );
      },
    );
    await t.test(
      'Migration lock acquisition is bounded and preserves pooled connection settings',
      async () => {
        const runner = new Pool({
          connectionString: process.env.TEST_DATABASE_URL,
          max: 1,
        });
        const blocker = await pool.connect();
        let unlocking: Promise<unknown> | undefined;
        const unlock = () =>
          (unlocking ??= blocker.query(
            "SELECT pg_advisory_unlock(hashtextextended('raui:migrations',0))",
          ));
        await runner.query(
          "SET lock_timeout='1700ms'; SET statement_timeout='23s'",
        );
        await blocker.query(
          "SELECT pg_advisory_lock(hashtextextended('raui:migrations',0))",
        );
        const watchdog = setTimeout(() => {
          void unlock().catch(() => {});
        }, 8000);
        const started = Date.now();
        try {
          await assert.rejects(
            migrate(runner),
            (error: unknown) => (error as { code?: string }).code === '55P03',
          );
          assert.ok(
            Date.now() - started >= 4500 && Date.now() - started < 7000,
            'Must reject before watchdog releases lock',
          );
          const settings = async () =>
            (
              await runner.query(
                "SELECT current_setting('lock_timeout') AS lock, current_setting('statement_timeout') AS statement",
              )
            ).rows[0];
          assert.deepEqual(await settings(), {
            lock: '1700ms',
            statement: '23s',
          });
          await unlock();
          await migrate(runner);
          assert.deepEqual(await settings(), {
            lock: '1700ms',
            statement: '23s',
          });
        } finally {
          clearTimeout(watchdog);
          try {
            await unlock();
          } finally {
            blocker.release();
            await runner.end();
          }
        }
      },
    );
    await t.test(
      'newsletter consent requires an explicit choice and a current verified address',
      async () => {
        const path = '/auth/newsletter-consent';
        const processingPath = '/auth/profile/registration-processing-consent';
        const version = '2026-12-08';
        const email = 'newsletter-opt-in@example.test';
        const secondAddress = 'newsletter-changed@example.test';
        const password = 'correct-long-password';
        assert.equal(
          (
            await call('/auth/register', 'POST', {
              email,
              password,
              displayName: 'Rules fixture',
              role: 'buyer',
              acceptance: documentAcceptance,
            })
          ).status,
          400,
        );
        assert.equal((await call(path)).status, 401);
        assert.equal((await call(processingPath)).status, 401);
        assert.equal((await call(processingPath, 'DELETE')).status, 401);
        const plain = await account('newsletter-no-choice', 'buyer');
        assert.deepEqual(
          (
            await pool.query(
              'SELECT rules_version,accepted_at IS NOT NULL AS collected FROM registration_listing_rule_acceptances WHERE user_id=$1',
              [plain.user.id],
            )
          ).rows,
          [{ rules_version: acceptance.listingRulesVersion, collected: true }],
        );
        const processingProof = (userId: string) =>
          pool.query(
            `SELECT consent_version,collected_at IS NOT NULL AS collected
             FROM registration_processing_consents WHERE user_id=$1`,
            [userId],
          );
        assert.deepEqual((await processingProof(plain.user.id)).rows, []);
        assert.deepEqual(await ok(processingPath, 'GET', undefined, plain), {
          active: false,
        });
        assert.deepEqual(await ok(path, 'GET', undefined, plain), {
          subscribed: false,
          eligible: false,
        });
        assert.equal(
          (await call(path, 'PATCH', { subscribed: true }, plain)).status,
          400,
        );
        await ok('/auth/register', 'POST', {
          email,
          password,
          displayName: 'Newsletter fixture',
          role: 'buyer',
          acceptance: {
            ...acceptance,
            newsletterConsentVersion: version,
            processingConsentVersion: version,
          },
        });
        const chosen = await ok<Session>('/auth/login', 'POST', {
          email,
          password,
          transport: 'bearer',
        });
        assert.deepEqual((await processingProof(chosen.user.id)).rows, [
          { consent_version: version, collected: true },
        ]);
        assert.deepEqual(await ok(processingPath, 'GET', undefined, chosen), {
          active: true,
        });
        assert.deepEqual(await ok(processingPath, 'DELETE', undefined, plain), {
          active: false,
        });
        assert.deepEqual(await ok(processingPath, 'GET', undefined, chosen), {
          active: true,
        });
        assert.deepEqual(
          await ok(processingPath, 'DELETE', undefined, chosen),
          {
            active: false,
          },
        );
        assert.deepEqual(
          await ok(processingPath, 'DELETE', undefined, chosen),
          {
            active: false,
          },
        );
        assert.deepEqual(
          (
            await pool.query(
              `SELECT consent_version,collected_at IS NOT NULL AS collected,
                      withdrawn_at IS NOT NULL AS withdrawn
               FROM registration_processing_consents WHERE user_id=$1`,
              [chosen.user.id],
            )
          ).rows,
          [{ consent_version: version, collected: true, withdrawn: true }],
        );
        assert.deepEqual(await ok(path, 'GET', undefined, chosen), {
          subscribed: true,
          eligible: false,
        });
        await ok('/auth/verification/email/confirm', 'POST', {
          token: delivery.latest(email, 'email'),
        });
        assert.deepEqual(await ok(path, 'GET', undefined, chosen), {
          subscribed: true,
          eligible: true,
        });
        assert.deepEqual(
          await ok(path, 'PATCH', { subscribed: false }, chosen),
          { subscribed: false, eligible: false },
        );
        assert.deepEqual(
          await ok(
            path,
            'PATCH',
            { subscribed: true, consentVersion: version },
            chosen,
          ),
          { subscribed: true, eligible: true },
        );
        await pool.query('UPDATE users SET email=$2 WHERE id=$1', [
          chosen.user.id,
          secondAddress,
        ]);
        assert.deepEqual(await ok(path, 'GET', undefined, chosen), {
          subscribed: false,
          eligible: false,
        });
        await pool.query('UPDATE users SET email=$2 WHERE id=$1', [
          chosen.user.id,
          email,
        ]);
        assert.deepEqual(await ok(path, 'GET', undefined, chosen), {
          subscribed: false,
          eligible: false,
        });
      },
    );
    await t.test(
      'auth denies escalation, unverified publishing and unauthorized admin',
      async () => {
        assert.equal(
          (
            await call('/auth/register', 'POST', {
              email: 'root@example.test',
              password: 'correct-long-password',
              displayName: 'root',
              acceptance,
              role: 'admin',
            })
          ).status,
          400,
        );
        assert.equal((await call('/admin/users')).status, 401);
        await ok('/auth/register', 'POST', {
          email: 'unverified@example.test',
          password: 'correct-long-password',
          displayName: 'unverified',
          acceptance,
          role: 'owner',
        });
        // Keep this assertion about missing contact verification specifically.
        await pool.query(
          "UPDATE users SET registration_approval_state='approved' WHERE email=$1",
          ['unverified@example.test'],
        );
        const unverified = await ok<Session>('/auth/login', 'POST', {
          email: 'unverified@example.test',
          password: 'correct-long-password',
          transport: 'bearer',
        });
        assert.equal(
          (
            await call(
              '/properties',
              'POST',
              { category: 'apartment', address },
              unverified,
              'unverified-key',
            )
          ).status,
          403,
        );
        assert.equal(
          (
            await call('/auth/login', 'POST', {
              email: 'missing@example.test',
              password: 'correct-long-password',
            })
          ).status,
          401,
        );
        owner = await account('owner');
        other = await account('other');
        admin = await account('admin');
        // Exercise the actual audited operator command, including session revocation.
        const { execFileSync } = await import('node:child_process');
        execFileSync(
          process.execPath,
          ['.cache/test/modules/auth/bootstrap-admin.js', 'admin@example.test'],
          { stdio: 'pipe' },
        );
        assert.equal(
          (await call('/admin/users', 'GET', undefined, admin)).status,
          401,
        );
        admin = await ok<Session>('/auth/login', 'POST', {
          email: 'admin@example.test',
          password: 'correct-long-password',
          transport: 'bearer',
        });
        assert.equal(
          (await call('/admin/users', 'GET', undefined, admin)).status,
          200,
        );
        assert.equal(
          (await call('/admin/users', 'GET', undefined, owner)).status,
          403,
        );
      },
    );
    await t.test(
      'password login by public ID shares the email attempt limit',
      async () => {
        const email = 'id-login@example.test';
        const password = 'correct-long-password';
        const initial = await account('id-login', 'buyer');
        const login = await ok<Session>('/auth/login', 'POST', {
          publicId: initial.user.public_id,
          password,
          transport: 'bearer',
        });
        assert.equal(login.user.id, initial.user.id);
        await pool.query('UPDATE rate_limits SET count=15 WHERE key=$1', [
          'login:' + hash(email),
        ]);
        for (const identifier of [
          { email },
          { publicId: initial.user.public_id },
        ]) {
          const refused = await call('/auth/login', 'POST', {
            ...identifier,
            password,
          });
          assert.equal(refused.status, 401);
        }
        const invalid = await call('/auth/login', 'POST', {
          publicId: '9223372036854775808',
          password,
        });
        assert.equal(invalid.status, 400);
      },
    );
    await t.test(
      'Production markers always secure HTTP session cookies',
      async () => {
        // Connections and the delivery adapter were constructed against the isolated
        // local database above; these synthetic production URLs are never contacted.
        const production = {
          WEB_ORIGIN: 'https://raui.ru',
          PROXY_IDENTITY_SECRET: 'synthetic-forwarding-key-'.repeat(2),
          TRUSTED_PROXY_PEERS: '192.168.99.99',
          TRUSTED_INGRESS_IP_HEADER: 'x-real-ip',
          SITE_URL: 'https://raui.ru',
          DATABASE_URL:
            'postgresql://service@db.internal/raui?sslmode=verify-full',
          REDIS_URL: 'rediss://redis.internal:6380',
          OPENSEARCH_URL: 'https://search.internal:9200',
          OPENSEARCH_TOKEN: 'test-only-search-token',
          STORAGE_DRIVER: 's3',
          S3_BUCKET: 'raui-private',
          S3_ENDPOINT: 'https://storage.internal',
          VERIFICATION_GATEWAY_URL: 'https://verification.example/generate',
          VERIFICATION_GATEWAY_TOKEN: 'test-only-verification-token',
          NODE_ENV: 'development',
          DEPLOYMENT_ENV: 'production',
          STAFF_TOTP_REQUIRED: 'true',
          STAFF_TOTP_ENCRYPTION_KEY: '07'.repeat(32),
        };
        const saved = Object.fromEntries(
          Object.keys(production).map((key) => [key, process.env[key]]),
        );
        try {
          Object.assign(process.env, production);
          for (const markers of [
            { NODE_ENV: 'development', DEPLOYMENT_ENV: 'production' },
            { NODE_ENV: 'production', DEPLOYMENT_ENV: 'local' },
          ]) {
            Object.assign(process.env, markers);
            const response = await call('/auth/login', 'POST', {
              email: 'owner@example.test',
              password: 'correct-long-password',
              transport: 'cookie',
            });
            assert.equal(response.status, 201);
            const cookie = response.headers.get('set-cookie') ?? '';
            assert.ok(
              cookie.includes('; Secure'),
              'Production cookie requires Secure',
            );
            assert.ok(cookie.includes('; HttpOnly'));
            assert.ok(cookie.includes('; SameSite=Lax'));
          }
        } finally {
          for (const [key, value] of Object.entries(saved)) {
            if (value === undefined) delete process.env[key];
            else process.env[key] = value;
          }
        }
      },
    );
    await t.test(
      'Signed proxy identities isolate real HTTP rate counters and reject spoofing',
      async () => {
        const previousSecret = process.env.PROXY_IDENTITY_SECRET;
        const previousPeers = process.env.TRUSTED_PROXY_PEERS;
        const secret = 'synthetic-forwarding-key-'.repeat(2);
        process.env.PROXY_IDENTITY_SECRET = secret;
        process.env.TRUSTED_PROXY_PEERS = '127.0.0.1';
        try {
          for (let n = 0; n < 160; n++) {
            for (const ip of ['8.8.8.8', '8.8.4.4']) {
              const response = await call(
                '/categories',
                'GET',
                undefined,
                undefined,
                undefined,
                signIdentity('GET', '/v1/categories', ip, secret),
              );
              assert.equal(response.status, 200);
            }
          }
          assert.deepEqual(
            (
              await pool.query(
                "SELECT key,count FROM rate_limits WHERE key IN ('api:8.8.8.8','api:8.8.4.4') ORDER BY key",
              )
            ).rows,
            [
              { key: 'api:8.8.4.4', count: 160 },
              { key: 'api:8.8.8.8', count: 160 },
            ],
          );
          const bad = signIdentity('GET', '/v1/categories', '8.8.8.8', secret);
          bad['x-raui-forwarded-signature'] = '0'.repeat(64);
          assert.equal(
            (
              await call(
                '/categories',
                'GET',
                undefined,
                undefined,
                undefined,
                bad,
              )
            ).status,
            403,
          );
          assert.equal(
            (
              await call(
                '/categories',
                'GET',
                undefined,
                undefined,
                undefined,
                { 'x-forwarded-for': '8.8.4.4' },
              )
            ).status,
            200,
          );
          assert.equal(
            (
              await pool.query(
                "SELECT count FROM rate_limits WHERE key='api:8.8.4.4'",
              )
            ).rows[0].count,
            160,
          );
        } finally {
          if (previousSecret === undefined)
            delete process.env.PROXY_IDENTITY_SECRET;
          else process.env.PROXY_IDENTITY_SECRET = previousSecret;
          if (previousPeers === undefined)
            delete process.env.TRUSTED_PROXY_PEERS;
          else process.env.TRUSTED_PROXY_PEERS = previousPeers;
        }
      },
    );
    await t.test(
      'Operations and metrics require admin authorization and expose aggregates without payloads',
      async () => {
        assert.equal((await call('/admin/operations')).status, 401);
        assert.equal(
          (await call('/admin/operations/metrics', 'GET', undefined, owner))
            .status,
          403,
        );
        await pool.query(
          "INSERT INTO ai_usage(capability,mode,reason,attempts,latency_ms,cost_micros,input_tokens,output_tokens,prompt_version,model_version,rule_version) SELECT 'search','fallback','disabled',0,0,0,0,0,'fixture','fixture','fixture' FROM generate_series(1,6)",
        );
        const response = await call(
          '/admin/operations',
          'GET',
          undefined,
          admin,
        );
        assert.equal(response.status, 200);
        const snapshot = response.data as {
          queues: unknown[];
          flags: unknown[];
          dependencies: string;
        };
        assert.ok(
          Array.isArray(snapshot.queues) && Array.isArray(snapshot.flags),
        );
        assert.equal(snapshot.dependencies, 'ok');
        assert.ok(!JSON.stringify(snapshot).includes('example.test'));
        const metrics = await call(
          '/admin/operations/metrics',
          'GET',
          undefined,
          admin,
        );
        assert.equal(metrics.status, 200);
        const text = String(metrics.data);
        assert.ok(text.includes('raui_http_duration_seconds_bucket'));
        assert.ok(text.includes('raui_queue_jobs'));
        assert.ok(text.includes('raui_ai_fallbacks_hour 6'));
        assert.ok(
          text.includes('raui_provider_failures_hour{provider="ai"} 0'),
        );

        assert.ok(
          !text.includes('sessionToken') && !text.includes('example.test'),
        );
        assert.match(
          response.headers.get('traceparent') ?? '',
          /^00-[a-f0-9]{32}-[a-f0-9]{16}-00$/,
        );
      },
    );
    await t.test(
      'Search backlog metrics reflect owned tombstones and recover after cleanup',
      async () => {
        const metric = async () => {
          const response = await call(
            '/admin/operations/metrics',
            'GET',
            undefined,
            admin,
          );
          assert.equal(response.status, 200);
          return String(response.data);
        };
        const value = (text: string, name: string) => {
          const line = text
            .split('\n')
            .find((line) =>
              line.startsWith(name + '{queue="search",state="pending"} '),
            );
          assert.ok(line);
          return Number(line.slice(line.lastIndexOf(' ') + 1));
        };
        const before = await metric(),
          count = value(before, 'raui_queue_jobs');
        const id = randomUUID();
        try {
          await pool.query(
            "INSERT INTO search_jobs(listing_id,enqueued_at,updated_at) VALUES($1,now()-interval '10 minutes',now())",
            [id],
          );
          const pending = await metric();
          assert.equal(value(pending, 'raui_queue_jobs'), count + 1);
          assert.ok(value(pending, 'raui_queue_oldest_seconds') >= 600);
          assert.ok(!pending.includes(id));
        } finally {
          await pool.query('DELETE FROM search_jobs WHERE listing_id=$1', [id]);
        }
        const recovered = await metric();
        assert.equal(value(recovered, 'raui_queue_jobs'), count);
        if (count === 0)
          assert.equal(value(recovered, 'raui_queue_oldest_seconds'), 0);
      },
    );
    await t.test('buyer role and global rate limits are enforced', async () => {
      buyer = await account('buyer', 'buyer');
      assert.equal(
        (
          await call(
            '/properties',
            'POST',
            { category: 'apartment', address },
            buyer,
            'buyer-property',
          )
        ).status,
        403,
      );
      await db.pool.query(
        "UPDATE rate_limits SET count=500 WHERE key LIKE 'api:%'",
      );
      assert.equal((await call('/categories')).status, 429);
    });
    await t.test(
      'physical objects persist true PostGIS coordinates and protected editable attributes',
      async () => {
        physical = await property(owner, 'physical-object', undefined, {
          attributes: {
            area: 55,
            kitchen_area: 10,
            rooms: 2,
            floor: 3,
            floors: 9,
          },
        });
        const row = (
          await pool.query(
            'SELECT ST_SRID(point) AS srid,ST_X(point) AS lon,ST_Y(point) AS lat FROM addresses a JOIN properties p ON p.address_id=a.id WHERE p.id=$1',
            [physical.id],
          )
        ).rows[0];
        assert.equal(row.srid, 4326);
        assert.equal(row.lon, address.longitude);
        assert.equal(row.lat, address.latitude);
        assert.equal(
          (await call(`/properties/${physical.id}`, 'GET', undefined, other))
            .status,
          403,
        );
        assert.equal(
          (
            await call(
              '/properties',
              'POST',
              { category: 'apartment', address, attributes: { unknown: 3 } },
              owner,
              'unknown-field',
            )
          ).status,
          400,
        );
        assert.equal(
          (
            await pool.query(
              'SELECT a.region_code FROM addresses a JOIN properties p ON p.address_id=a.id WHERE p.id=$1',
              [physical.id],
            )
          ).rows[0].region_code,
          null,
        );
        physical = await ok<Entity>(
          `/properties/${physical.id}`,
          'PATCH',
          {
            version: physical.version,
            address: {
              ...address,
              longitude: 37.6,
              latitude: 55.7,
              regionCode: 'moscow',
            },
          },
          owner,
        );
        assert.equal(
          (
            await ok<{ address: { regionCode: string } }>(
              `/properties/${physical.id}`,
              'GET',
              undefined,
              owner,
            )
          ).address.regionCode,
          'moscow',
        );
        assert.equal(
          (
            await pool.query(
              'SELECT region_code FROM addresses a JOIN properties p ON p.address_id=a.id WHERE p.id=$1',
              [physical.id],
            )
          ).rows[0].region_code,
          'moscow',
        );
        assert.equal(
          (
            await call(
              '/properties',
              'POST',
              {
                category: 'apartment',
                address: { ...address, regionCode: 'unknown' },
              },
              owner,
              'unknown-region',
            )
          ).status,
          400,
        );
        physical = await ok<Entity>(
          `/properties/${physical.id}`,
          'PATCH',
          {
            version: physical.version,
            address: {
              ...address,
              longitude: 37.6,
              latitude: 55.7,
              regionCode: 'moscow_oblast',
            },
          },
          owner,
        );
        assert.equal(
          (
            await ok<{ address: { regionCode: string } }>(
              `/properties/${physical.id}`,
              'GET',
              undefined,
              owner,
            )
          ).address.regionCode,
          'moscow_oblast',
        );
        assert.equal(
          (
            await ok<{ address: { longitude: number } }>(
              `/properties/${physical.id}`,
              'GET',
              undefined,
              owner,
            )
          ).address.longitude,
          37.6,
        );
      },
    );
    await t.test(
      'an incomplete manual form is private, versioned and consumed once by listing creation',
      async () => {
        const author = await account('form-author', 'agent');
        const id = randomUUID(),
          collection = '/account/listing-drafts',
          path = collection + '/' + id;
        const form = { ...incompleteForm, deal: 'short_rent' };
        type Saved = {
          id: string;
          version: number;
          form: typeof form;
          updated_at: string;
        };
        const utcTimestamp = /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{6}Z$/;
        const list = (session: Session) =>
          ok<Saved[]>(collection, 'GET', undefined, session);
        const save = (
          version: number,
          data: typeof form = form,
          session: Session = author,
        ) => call(path, 'PUT', { version, form: data }, session);
        assert.equal((await call(collection)).status, 401);
        assert.equal((await call('/listings/summary')).status, 401);
        assert.deepEqual(await summary(author), {
          total: 0,
          sale: 0,
          rent: 0,
          active: 0,
          drafts: 0,
          removed: 0,
          archived: 0,
          needsAction: 0,
        });
        assert.equal(
          (await call(collection, 'GET', undefined, buyer)).status,
          403,
        );
        assert.equal((await save(0, form, buyer)).status, 403);
        const first = await save(0);
        assert.equal(first.status, 200);
        const { updated_at: firstUpdatedAt, ...firstDraft } =
          first.data as Saved;
        assert.match(firstUpdatedAt, utcTimestamp);
        assert.deepEqual(firstDraft, { id, version: 1, form });
        assert.deepEqual((await save(0)).data, first.data);
        assert.deepEqual(await summary(author), {
          total: 1,
          sale: 0,
          rent: 1,
          active: 0,
          drafts: 1,
          removed: 0,
          archived: 0,
          needsAction: 0,
        });
        assert.deepEqual(await list(author), [first.data]);
        assert.deepEqual(await list(other), []);
        assert.equal((await save(1, form, other)).status, 404);
        assert.equal((await save(0, form, other)).status, 404);
        assert.equal(
          (await save(1, { ...form, title: 'x'.repeat(2001) })).status,
          400,
        );
        assert.equal(
          (
            await pool.query(
              'SELECT count(*)::int AS n FROM properties WHERE created_by=$1',
              [author.user.id],
            )
          ).rows[0].n,
          0,
        );
        assert.equal(
          (
            await pool.query(
              'SELECT count(*)::int AS n FROM listings WHERE seller_id=$1',
              [author.user.id],
            )
          ).rows[0].n,
          0,
        );
        const edits = await Promise.all(
          ['А', 'Б'].map((title) => save(1, { ...form, title })),
        );
        assert.deepEqual(edits.map(({ status }) => status).sort(), [200, 409]);
        const latest = edits.find(({ status }) => status === 200)!
          .data as Saved;
        assert.equal(latest.version, 2);
        assert.match(latest.updated_at, utcTimestamp);
        assert.ok(latest.updated_at >= firstUpdatedAt);
        assert.deepEqual((await save(1, latest.form)).data, latest);
        assert.deepEqual((await save(2, latest.form)).data, latest);
        const firstAddress = 'Проверка черновика, старая улица';
        const finalAddress = 'Проверка черновика, новый адрес';
        const firstAttempt = {
          property: {
            category: 'apartment',
            address: { ...address, formatted: firstAddress },
            attributes: { area: 55, kitchen_area: 10 },
          },
          dealType: 'sale',
          title: 'Квартира у парка',
          price: 1000000,
          formDraft: { id, version: 2 },
        };
        assert.equal(
          (
            await call(
              '/listings',
              'POST',
              { ...firstAttempt, formDraft: { id, version: 1 } },
              author,
              'old-form-completion',
            )
          ).status,
          409,
        );
        assert.equal(
          (
            await call(
              '/listings',
              'POST',
              firstAttempt,
              other,
              'wrong-form-owner',
            )
          ).status,
          404,
        );
        assert.deepEqual(await list(author), [latest]);
        // Fail the listing insert after the new address and property have been written.
        await pool.query(
          "ALTER TABLE listings ADD CONSTRAINT form_draft_late_failure CHECK (title <> 'Квартира у парка') NOT VALID",
        );
        try {
          assert.ok(
            (
              await call(
                '/listings',
                'POST',
                firstAttempt,
                author,
                'late-form-failure',
              )
            ).status >= 400,
          );
          assert.deepEqual(await list(author), [latest]);
          assert.equal(
            (
              await pool.query(
                'SELECT count(*)::int AS n FROM properties WHERE created_by=$1',
                [author.user.id],
              )
            ).rows[0].n,
            0,
          );
          assert.equal(
            (
              await pool.query(
                'SELECT count(*)::int AS n FROM addresses WHERE formatted=$1',
                [firstAddress],
              )
            ).rows[0].n,
            0,
          );
        } finally {
          await pool.query(
            'ALTER TABLE listings DROP CONSTRAINT form_draft_late_failure',
          );
        }
        const revision = await save(2, {
          ...latest.form,
          deal: 'sale',
          price: '1250000',
          address: finalAddress,
          coordinatesFromSuggestion: true,
        });
        assert.equal(revision.status, 200);
        assert.deepEqual(await summary(author), {
          total: 1,
          sale: 1,
          rent: 0,
          active: 0,
          drafts: 1,
          removed: 0,
          archived: 0,
          needsAction: 0,
        });
        const revised = revision.data as Saved;
        assert.equal(revised.version, 3);
        assert.match(revised.updated_at, utcTimestamp);
        assert.ok(revised.updated_at >= latest.updated_at);
        assert.equal(
          (await list(author))[0]!.form.coordinatesFromSuggestion,
          true,
        );
        const completeBody = {
          ...firstAttempt,
          property: {
            ...firstAttempt.property,
            address: { ...address, formatted: finalAddress },
          },
          price: 1250000,
          formDraft: { id, version: 3 },
        };
        const keys = ['finish-form-intent-a', 'finish-form-intent-b'];
        const done = await Promise.all(
          keys.map((key) =>
            call('/listings', 'POST', completeBody, author, key),
          ),
        );
        assert.deepEqual(done.map(({ status }) => status).sort(), [201, 409]);
        const winner = done.findIndex(({ status }) => status === 201);
        const saved = done[winner]!.data as Entity;
        assert.equal(saved.status, 'draft');
        assert.deepEqual(
          (
            await pool.query(
              'SELECT p.id,a.formatted FROM properties p JOIN addresses a ON a.id=p.address_id WHERE p.created_by=$1',
              [author.user.id],
            )
          ).rows,
          [{ id: saved.property_id, formatted: finalAddress }],
        );
        assert.deepEqual(
          (await call('/listings', 'POST', completeBody, author, keys[winner]))
            .data,
          saved,
        );
        assert.equal(
          (await call('/listings/' + saved.id + '/public')).status,
          404,
        );
        assert.deepEqual(await list(author), []);
        assert.deepEqual(await summary(author), {
          total: 1,
          sale: 1,
          rent: 0,
          active: 0,
          drafts: 1,
          removed: 0,
          archived: 0,
          needsAction: 0,
        });
        assert.equal((await save(2, latest.form)).status, 409);
        assert.deepEqual(
          (
            await pool.query(
              'SELECT form,listing_id FROM listing_form_drafts WHERE id=$1',
              [id],
            )
          ).rows,
          [{ form: null, listing_id: saved.id }],
        );
        assert.equal(
          (
            await pool.query(
              'SELECT count(*)::int AS n FROM listings WHERE seller_id=$1',
              [author.user.id],
            )
          ).rows[0].n,
          1,
        );
      },
    );
    await t.test(
      'listing counters include every status and page within current personal and agency access',
      async (counters) => {
        const manager = await account('counter-manager', 'agency');
        const agent = await account('counter-agent', 'agent');
        const agency = await ok<{ id: string }>(
          '/organizations',
          'POST',
          { name: 'Агентство для проверки счётчиков', kind: 'agency' },
          manager,
          'counter-agency',
        );
        const membership = (active: boolean) =>
          ok(
            `/organizations/${agency.id}/members`,
            'PATCH',
            {
              userId: agent.user.id,
              role: 'member',
              active,
            },
            manager,
          );
        async function offer(
          actor: Session,
          key: string,
          dealType: string,
          organizationId?: string,
        ) {
          const p = await property(actor, key + '-property', organizationId);
          return ok<Entity>(
            '/listings',
            'POST',
            { propertyId: p.id, dealType },
            actor,
            key,
          );
        }
        const personal = await offer(agent, 'counter-personal', 'sale');
        const accessibleIds = [personal.id];
        // Move listings out of draft before creating the next one so this
        // fixture covers all statuses within the per-seller draft limit.
        const nonDraftStatuses = [
          'archived',
          'moderation',
          'published',
          'paused',
          'rejected',
          'processing',
          'sold',
          'published',
          'rented',
          'paused',
        ];
        for (let i = 0; i < 20; i++) {
          const deal = i < 8 ? 'sale' : i < 15 ? 'long_rent' : 'short_rent';
          const row = await offer(manager, 'counter-org-' + i, deal, agency.id);
          accessibleIds.push(row.id);
          const status = nonDraftStatuses[i];
          if (status) {
            await pool.query('UPDATE listings SET status=$1 WHERE id=$2', [
              status,
              row.id,
            ]);
          }
        }
        assert.deepEqual(await summary(agent), {
          total: 1,
          sale: 1,
          rent: 0,
          active: 0,
          drafts: 1,
          removed: 0,
          archived: 0,
          needsAction: 0,
        });
        await joinOrganization(agency.id, manager, agent);
        const memberOffer = await offer(
          agent,
          'counter-org-member',
          'short_rent',
          agency.id,
        );
        accessibleIds.push(memberOffer.id);
        // Include values from older imports and leave an empty middle slot.
        await pool.query(
          'UPDATE properties SET attributes=attributes || $2::jsonb WHERE id=$1',
          [
            memberOffer.property_id,
            JSON.stringify({
              metro: ' Тверская ',
              metro_walk_minutes: 5,
              additional_metro: ' \t ',
              additional_metro_walk_minutes: 7,
              metro_3: 'Чеховская',
              metro_3_transit_minutes: '12',
              metro_4: 'Маяковская',
              metro_4_walk_minutes: true,
            }),
          ],
        );
        await ok(
          '/account/listing-drafts/' + randomUUID(),
          'PUT',
          {
            version: 0,
            form: {
              ...incompleteForm,
              organizationId: agency.id,
              deal: 'long_rent',
            },
          },
          agent,
        );
        type CabinetRow = Entity & {
          cabinet_locality: string | null;
          cabinet_latitude: number | null;
          cabinet_longitude: number | null;
          cabinet_metro: unknown[];
        };
        const firstPage = await ok<CabinetRow[]>(
          '/listings',
          'GET',
          undefined,
          agent,
        );
        assert.equal(firstPage.length, 20);
        const nextPage = await ok<CabinetRow[]>(
          '/listings?after=' + firstPage.at(-1)!.id,
          'GET',
          undefined,
          agent,
        );
        const allRows = [...firstPage, ...nextPage];
        assert.deepEqual(
          allRows.map(({ id }) => id),
          accessibleIds.sort(),
        );
        const row = allRows.find(({ id }) => id === memberOffer.id)!;
        assert.equal(row.cabinet_locality, address.locality);
        assert.equal(row.cabinet_latitude, address.latitude);
        assert.equal(row.cabinet_longitude, address.longitude);
        assert.deepEqual(row.cabinet_metro, [
          { name: 'Тверская', walk_minutes: 5, transit_minutes: null },
          { name: 'Чеховская', walk_minutes: null, transit_minutes: '12' },
          { name: 'Маяковская', walk_minutes: null, transit_minutes: null },
        ]);
        assert.deepEqual(
          allRows.find(({ id }) => id === personal.id)?.cabinet_metro,
          [],
        );
        const agencyCounts = {
          total: 21,
          sale: 8,
          rent: 13,
          active: 2,
          drafts: 11,
          removed: 2,
          archived: 1,
          needsAction: 1,
        };
        assert.deepEqual(await summary(manager), agencyCounts);
        assert.deepEqual(await summary(agent), {
          total: 23,
          sale: 9,
          rent: 14,
          active: 2,
          drafts: 13,
          removed: 2,
          archived: 1,
          needsAction: 1,
        });
        await counters.test(
          'personal stats count only the agent’s own inventory and leads in 14 UTC dates',
          async () => {
            const route = '/listings/personal-stats';
            const deleted = await offer(agent, 'counter-deleted', 'sale');
            await pool.query(
              "UPDATE listings SET deleted_at=now(),status='archived' WHERE id=$1",
              [deleted.id],
            );

            const now = new Date();
            const dateAtOffset = (offset: number) =>
              new Date(
                Date.UTC(
                  now.getUTCFullYear(),
                  now.getUTCMonth(),
                  now.getUTCDate() + offset,
                ),
              )
                .toISOString()
                .slice(0, 10);
            const first = dateAtOffset(-13);
            const today = dateAtOffset(0);
            await pool.query(
              `INSERT INTO analytics_events(schema_version,event_key,listing_id,day,kind)
             SELECT 1,gen_random_uuid(),listing_id,day,kind FROM (VALUES
               ($1::uuid,$4::date,'view'), ($1,$5::date,'view'), ($1,$5,'view'),
               ($1,$5,'contact_reveal'), ($1,$4-1,'view'), ($1,$5+1,'contact_reveal'),
               ($2::uuid,$5,'view'), ($3::uuid,$5,'contact_reveal')
             ) AS fixtures(listing_id,day,kind)`,
              [personal.id, memberOffer.id, deleted.id, first, today],
            );
            await pool.query(
              `WITH threads AS (
               INSERT INTO inquiry_threads(listing_id,buyer_id,seller_id,created_at)
               VALUES
                 ($1,$4,$8,$10::timestamptz), ($1,$5,$8,$11::timestamptz),
                 ($1,$6,$8,$10-interval '1 microsecond'), ($1,$7,$8,$11+interval '24 hours'),
                 ($1,$9,$7,$11), ($2,$4,$8,$11), ($3,$4,$8,$11)
               RETURNING id,buyer_id
             )
             INSERT INTO inquiry_messages(thread_id,sender_id,body)
             SELECT id,buyer_id,'A reply in an existing thread' FROM threads
             CROSS JOIN generate_series(1,2)`,
              [
                personal.id,
                memberOffer.id,
                deleted.id,
                buyer.user.id,
                owner.user.id,
                other.user.id,
                manager.user.id,
                agent.user.id,
                admin.user.id,
                `${first}T00:00:00Z`,
                `${today}T00:00:00Z`,
              ],
            );
            const daily = Array.from({ length: 14 }, (_, index) => ({
              date: dateAtOffset(index - 13),
              views: index === 0 ? 1 : index === 13 ? 2 : 0,
              reveals: Number(index === 13),
              leads: Number(index === 0 || index === 13),
              publishedListings: 0,
            }));
            assert.deepEqual(await ok(route, 'GET', undefined, agent), {
              windowDays: 14,
              listings: 1,
              views: 3,
              reveals: 1,
              leads: 2,
              statuses: {
                draft: 1,
                processing: 0,
                moderation: 0,
                published: 0,
                paused: 0,
                archived: 0,
                sold: 0,
                rented: 0,
                rejected: 0,
              },
              daily,
            });
            assert.equal(
              (await call(route, 'GET', undefined, manager)).status,
              403,
            );
            assert.equal((await call(route)).status, 401);
          },
        );
        await membership(false);
        assert.deepEqual(await summary(agent), {
          total: 2,
          sale: 1,
          rent: 1,
          active: 0,
          drafts: 2,
          removed: 0,
          archived: 0,
          needsAction: 0,
        });
        assert.deepEqual(await summary(manager), agencyCounts);
        await counters.test(
          'published history follows pauses, renewal, expiry and deletion and exposes incomplete days',
          async () => {
            const now = new Date();
            const utcAt = (offset: number) =>
              new Date(
                Date.UTC(
                  now.getUTCFullYear(),
                  now.getUTCMonth(),
                  now.getUTCDate() + offset,
                ),
              ).toISOString();
            const renewed = await offer(agent, 'stats-renewed', 'sale');
            const expired = await offer(agent, 'stats-expired', 'sale');
            const removed = await offer(agent, 'stats-removed', 'sale');
            for (const [id, publicationDay] of [
              [renewed.id, -4],
              [expired.id, -34],
              [removed.id, -11],
              [memberOffer.id, -12],
            ] as const) {
              await pool.query(
                "UPDATE listings SET created_at=$2,published_at=$3,status='published' WHERE id=$1",
                [id, utcAt(-40), utcAt(publicationDay)],
              );
            }
            await pool.query(
              "UPDATE listings SET deleted_at=$2,status='archived' WHERE id=$1",
              [removed.id, utcAt(-8)],
            );
            const history = [
              [
                renewed.id,
                -38,
                'moderation.decided',
                'moderation',
                'published',
              ],
              [
                renewed.id,
                -10,
                'listing.publication.renewed',
                'published',
                'published',
              ],
              [renewed.id, -7, 'listing.status.changed', 'published', 'paused'],
              [renewed.id, -4, 'moderation.decided', 'moderation', 'published'],
              [
                expired.id,
                -34,
                'moderation.decided',
                'moderation',
                'published',
              ],
              [
                removed.id,
                -11,
                'moderation.decided',
                'moderation',
                'published',
              ],
              [
                memberOffer.id,
                -12,
                'moderation.decided',
                'moderation',
                'published',
              ],
            ] as const;
            for (const [id, day, event, before, after] of history) {
              await pool.query(
                `INSERT INTO listing_history(listing_id,actor_id,event,created_at,before_data,after_data)
                 VALUES($1,$2,$3,$4,jsonb_build_object('status',$5::text),
                   jsonb_build_object('status',$6::text,'published_at',$4::timestamptz))`,
                [id, agent.user.id, event, utcAt(day), before, after],
              );
            }
            async function publishedCounts() {
              const { daily } = await ok<{
                daily: { publishedListings: number | null }[];
              }>('/listings/personal-stats', 'GET', undefined, agent);
              return daily.map((day) => day.publishedListings);
            }
            assert.deepEqual(
              await publishedCounts(),
              [2, 2, 3, 3, 3, 2, 1, 1, 1, 1, 1, 1, 1, 1],
            );

            const legacy = await offer(agent, 'stats-legacy', 'sale');
            await pool.query(
              "UPDATE listings SET created_at=$2,published_at=$2,status='published' WHERE id=$1",
              [legacy.id, utcAt(-3)],
            );
            assert.deepEqual(await publishedCounts(), [
              2,
              2,
              3,
              3,
              3,
              2,
              1,
              1,
              1,
              1,
              null,
              null,
              null,
              2,
            ]);
          },
        );
      },
    );
    await t.test(
      'Property, Listing and ListingSource remain distinct; drafts autosave with optimistic concurrency and idempotency',
      async () => {
        listing = await ok<Entity>(
          '/listings',
          'POST',
          { propertyId: physical.id, dealType: 'sale' },
          owner,
          'draft-listing',
        );
        assert.notEqual(listing.id, listing.property_id);
        assert.notEqual(listing.id, listing.source_id);
        const repeated = await ok<Entity>(
          '/listings',
          'POST',
          { propertyId: physical.id, dealType: 'sale' },
          owner,
          'draft-listing',
        );
        assert.equal(repeated.id, listing.id);
        assert.equal(
          (
            await call(
              '/listings',
              'POST',
              { propertyId: physical.id, dealType: 'long_rent' },
              owner,
              'draft-listing',
            )
          ).status,
          409,
        );
        const before = listing.version;
        listing = await ok<Entity>(
          `/listings/${listing.id}`,
          'PATCH',
          {
            version: before,
            title: 'Квартира в Москве',
            price: 15000000,
            description: 'Светлая квартира в Москве.',
            terms: { saleType: 'direct' },
          },
          owner,
        );
        assert.equal(
          (
            await call(
              `/listings/${listing.id}`,
              'PATCH',
              { version: before, price: 1 },
              owner,
            )
          ).status,
          409,
        );
        assert.equal(
          (await call(`/listings/${listing.id}`, 'GET', undefined, other))
            .status,
          403,
        );
        assert.equal(
          (
            await call(
              `/listings/${listing.id}/transitions`,
              'POST',
              { version: listing.version, status: 'published' },
              owner,
              'bypass-publish',
            )
          ).status,
          400,
        );
        assert.equal(
          (await call(`/listings/${listing.id}/public`)).status,
          404,
        );
      },
    );
    await t.test(
      'draft autosave distinguishes an omitted price from an explicit removal',
      async () => {
        const path = `/listings/${listing.id}`;
        type Priced = Entity & { price: string | null };
        const retained = await ok<Priced>(
          path,
          'PATCH',
          { version: listing.version, title: 'Квартира в Москве' },
          owner,
        );
        assert.equal(Number(retained.price), 15000000);
        const cleared = await ok<Priced>(
          path,
          'PATCH',
          { version: retained.version, price: null },
          owner,
        );
        assert.equal(cleared.status, 'draft');
        assert.equal(cleared.price, null);
        const reopened = await ok<Priced>(path, 'GET', undefined, owner);
        assert.equal(reopened.price, null);
        assert.equal(reopened.id, listing.id);
        assert.equal(reopened.version, cleared.version);
        listing = await ok<Priced>(
          path,
          'PATCH',
          { version: reopened.version, price: 15000000 },
          owner,
        );
      },
    );
    await t.test(
      'HEIC is checked for access and stored as a normal listing photo',
      async () => {
        const bytes = await readFile('src/test-helpers/listing-photo.heic');
        const body = {
          listingId: listing.id,
          filename: 'iPhone.heic',
          mime: 'image/heic',
          base64: bytes.toString('base64'),
        };
        const damaged = {
          ...body,
          base64: bytes.subarray(0, 200).toString('base64'),
        };
        assert.equal(
          (await call('/media', 'POST', damaged, other, randomUUID())).status,
          403,
        );
        const invalid = await call(
          '/media',
          'POST',
          damaged,
          owner,
          randomUUID(),
        );
        assert.equal(invalid.status, 400);
        assert.equal(
          (invalid.data as { code: string }).code,
          'HEIC_CONVERSION_FAILED',
        );
        const photo = await ok<{ id: string; state: string }>(
          '/media',
          'POST',
          body,
          owner,
          randomUUID(),
        );
        assert.equal(photo.state, 'queued');
        const stored = (
          await pool.query<{
            original_key: string;
            mime: string;
            content_sha256: string;
          }>(
            'SELECT original_key,mime,content_sha256 FROM media WHERE id=$1 AND listing_id=$2',
            [photo.id, listing.id],
          )
        ).rows[0]!;
        assert.match(stored.mime, /^image\/(?:jpeg|webp)$/);
        assert.equal(stored.content_sha256, hash(bytes));
        const metadata = await sharp(
          await storage.get(stored.original_key),
        ).metadata();
        assert.deepEqual(
          [metadata.width, metadata.height, metadata.format],
          [480, 320, stored.mime.split('/')[1]],
        );
        assert.deepEqual(
          await ok('/media/' + photo.id, 'DELETE', undefined, owner),
          { ok: true },
        );
      },
    );
    await t.test(
      'deleting a ready photo survives a storage outage and retires the source, thumbnail and both display sizes',
      async (ctx) => {
        const image = await sharp({
          create: {
            width: 1680,
            height: 945,
            channels: 3,
            background: '#747881',
          },
        })
          .jpeg()
          .toBuffer();
        const { id } = await ok<{ id: string }>(
          '/media',
          'POST',
          {
            listingId: listing.id,
            filename: 'retry-delete.jpg',
            mime: 'image/jpeg',
            base64: image.toString('base64'),
          },
          owner,
          randomUUID(),
        );
        assert.ok(await worker.once());
        const {
          rows: [asset],
        } = await pool.query<{
          original_key: string;
          variants: Record<string, { key: string }>;
        }>(
          "SELECT original_key, variants FROM media WHERE id=$1 AND state='ready'",
          [id],
        );
        assert.ok(asset);
        const keys = new Set([
          asset.original_key,
          ...Object.values(asset.variants).map((v) => v.key),
        ]);
        assert.equal(keys.size, 4);
        assert.equal(
          (asset.variants.thumb as { key: string; width?: number }).width,
          240,
        );
        for (const key of keys) assert.ok(await storage.exists(key));
        const originalDelete = storage.delete.bind(storage);
        let failed = false;
        const interruption = ctx.mock.method(
          storage,
          'delete',
          async (key: string) => {
            if (key === asset.original_key && !failed) {
              failed = true;
              throw new Error('test storage interruption');
            }
            await originalDelete(key);
          },
        );
        try {
          assert.deepEqual(
            await ok('/media/' + id, 'DELETE', undefined, owner),
            { ok: true },
          );
          assert.ok(failed);
        } finally {
          interruption.mock.restore();
        }
        assert.equal(
          (await pool.query('SELECT 1 FROM media WHERE id=$1', [id])).rowCount,
          0,
        );
        assert.ok(await storage.exists(asset.original_key));
        const pending = await pool.query<{ object_keys: string[] }>(
          'UPDATE professional_photo_cleanup SET available_at=clock_timestamp() WHERE media_id=$1 AND cleaning RETURNING object_keys',
          [id],
        );
        assert.deepEqual(new Set(pending.rows[0]?.object_keys), keys);
        await app.get(FeedPhotos).cleanup();
        assert.equal(
          (
            await pool.query(
              'SELECT 1 FROM professional_photo_cleanup WHERE media_id=$1',
              [id],
            )
          ).rowCount,
          0,
        );
        for (const key of keys) assert.equal(await storage.exists(key), false);
      },
    );
    for (const state of ['queued', 'processing'] as const) {
      await t.test(
        `deleting a ${state} photo cancels its job and cleans up late writes`,
        async (ctx) => {
          const image = await sharp({
            create: {
              width: 300,
              height: 150,
              channels: 3,
              background: '#778899',
            },
          })
            .jpeg()
            .toBuffer();
          const { id } = await ok<{ id: string }>(
            '/media',
            'POST',
            {
              listingId: listing.id,
              filename: 'cancel.jpg',
              mime: 'image/jpeg',
              base64: image.toString('base64'),
            },
            owner,
            `cancel-photo-${state}`,
          );
          const path = `/media/${id}`;
          const original = (
            await pool.query<{ original_key: string }>(
              'SELECT original_key FROM media WHERE id=$1',
              [id],
            )
          ).rows[0]!.original_key;
          const remove = async () => {
            const current = await pool.query(
              'SELECT m.state,j.state AS job FROM media m JOIN media_jobs j ON j.media_id=m.id WHERE m.id=$1',
              [id],
            );
            assert.deepEqual(current.rows, [
              { state, job: state === 'queued' ? 'pending' : 'running' },
            ]);
            assert.deepEqual(await ok(path, 'DELETE', undefined, owner), {
              ok: true,
            });
          };
          let lateKey: string | undefined;
          if (state === 'processing') {
            // Interleave a real DELETE between the last heartbeat and the first object write.
            const put = storage.put.bind(storage);
            let deletion: Promise<void> | undefined;
            ctx.mock.method(
              storage,
              'put',
              async (...args: Parameters<ObjectStorage['put']>) => {
                lateKey = args[0];
                deletion = remove();
                await deletion;
                await put(...args);
              },
              { times: 1 },
            );
            assert.ok(await worker.once());
            assert.ok(deletion);
            await deletion;
            assert.ok(lateKey && (await storage.exists(lateKey)));
          } else {
            assert.equal(
              (await call(path, 'DELETE', undefined, other)).status,
              403,
            );
            await remove();
          }
          assert.equal(await worker.once(), false);
          assert.equal(
            (await call(path, 'DELETE', undefined, owner)).status,
            404,
          );
          assert.deepEqual(
            (
              await pool.query(
                'SELECT id FROM media WHERE id=$1 UNION ALL SELECT media_id FROM media_jobs WHERE media_id=$1',
                [id],
              )
            ).rows,
            [],
          );
          const cleanup = app.get(FeedPhotos);
          await cleanup.cleanup();
          const queue = await pool.query<{ object_keys: string[] }>(
            'SELECT object_keys FROM professional_photo_cleanup WHERE media_id=$1 AND NOT cleaning AND available_at>clock_timestamp()',
            [id],
          );
          assert.equal(queue.rowCount, 1);
          const keys = queue.rows[0]!.object_keys;
          assert.deepEqual(
            new Set(keys),
            new Set([
              original,
              ...variantKeys(id, true),
              ...variantKeys(id, false),
            ]),
          );
          assert.ok(await storage.exists(original));
          if (lateKey) assert.ok(keys.includes(lateKey));
          await pool.query(
            'UPDATE professional_photo_cleanup SET available_at=now() WHERE media_id=$1',
            [id],
          );
          await cleanup.cleanup();
          assert.equal(
            (
              await pool.query(
                'SELECT 1 FROM professional_photo_cleanup WHERE media_id=$1',
                [id],
              )
            ).rowCount,
            0,
          );
          for (const key of keys)
            assert.equal(await storage.exists(key), false);
        },
      );
    }
    let mediaId: string;
    await t.test(
      'async object-storage pipeline preserves queued and processing rotations after EXIF normalization',
      async (ctx) => {
        const image = await sharp({
          create: {
            width: 300,
            height: 150,
            channels: 3,
            background: '#336699',
          },
        })
          .jpeg()
          .withMetadata({ orientation: 6 })
          .toBuffer();
        assert.equal(
          (
            await call(
              '/media',
              'POST',
              {
                listingId: listing.id,
                filename: 'fake.jpg',
                mime: 'image/jpeg',
                base64: Buffer.from('<script/>').toString('base64'),
              },
              owner,
              'fake-image',
            )
          ).status,
          400,
        );
        const upload = {
          listingId: listing.id,
          filename: 'photo.jpg',
          mime: 'image/jpeg',
          base64: image.toString('base64'),
        };
        const [uploaded, duplicate] = await Promise.all([
          ok<{ id: string }>('/media', 'POST', upload, owner, 'upload-photo'),
          ok<{ id: string }>(
            '/media',
            'POST',
            { ...upload, filename: 'same-photo.jpg' },
            owner,
            'upload-photo-duplicate',
          ),
        ]);
        assert.equal(duplicate.id, uploaded.id);
        mediaId = uploaded.id;
        assert.equal((await call(`/media/${mediaId}/thumb`)).status, 404);
        const current = await ok<Entity>(
          `/listings/${listing.id}`,
          'GET',
          undefined,
          owner,
        );
        const rotate = async (
          version: number,
          rotation: number,
          state: string,
        ) => {
          const result = await ok<{ version: number }>(
            `/media/listing/${listing.id}/photo/${mediaId}/rotation`,
            'PUT',
            { version, rotation },
            owner,
          );
          assert.equal(result.version, version + 1);
          const photos = await ok<
            { id: string; state: string; rotation: number }[]
          >(`/media/listing/${listing.id}`, 'GET', undefined, owner);
          const photo = photos.find((entry) => entry.id === mediaId);
          assert.ok(photo);
          assert.equal(photo.state, state);
          assert.equal(photo.rotation, rotation);
          return result.version;
        };
        const queuedVersion = await rotate(current.version, 180, 'queued');
        const put = storage.put.bind(storage);
        let duringProcessing: Promise<number> | undefined;
        ctx.mock.method(
          storage,
          'put',
          async (...args: Parameters<ObjectStorage['put']>) => {
            duringProcessing = rotate(queuedVersion, 90, 'processing');
            await duringProcessing;
            await put(...args);
          },
          { times: 1 },
        );
        const claims = await Promise.all([worker.once(), worker.once()]);
        assert.ok(duringProcessing);
        const processedVersion = await duringProcessing;
        assert.equal(claims.filter(Boolean).length, 1);
        const row = (
          await pool.query('SELECT * FROM media WHERE id=$1', [mediaId])
        ).rows[0];
        assert.equal(row.state, 'ready');
        assert.equal(row.rotation, 90);
        assert.equal(row.content_sha256, hash(image));
        assert.deepEqual(Object.keys(row.variants).sort(), [
          'large',
          'small',
          'thumb',
        ]);
        assert.deepEqual(row.variants.thumb, row.variants.small);
        assert.equal(row.variants.large.key, row.variants.small.key);
        const processed = await storage.get(row.variants.large.key);
        const metadata = await sharp(processed).metadata();
        assert.equal(metadata.format, 'webp');
        assert.equal(metadata.exif, undefined);
        assert.equal(metadata.orientation, undefined);
        assert.equal(metadata.width, 150);
        assert.equal(metadata.height, 300);
        const response = await fetch(`${base}/v1/media/${mediaId}/large`, {
          headers: { Authorization: `Bearer ${owner.sessionToken}` },
        });
        assert.equal(response.status, 200);
        const delivered = await sharp(
          Buffer.from(await response.arrayBuffer()),
        ).metadata();
        assert.equal(delivered.width, 300);
        assert.equal(delivered.height, 150);
        assert.equal(delivered.orientation, undefined);
        await rotate(processedVersion, 0, 'ready');
        assert.deepEqual(await storage.get(row.variants.large.key), processed);
        assert.equal(
          (await call(`/media/${mediaId}/thumb`, 'GET', undefined, other))
            .status,
          403,
        );
        for (const [index, background] of [
          '#663399',
          '#33aa66',
          '#bb6633',
          '#3366bb',
        ].entries()) {
          const next = await sharp({
            create: { width: 300, height: 150, channels: 3, background },
          })
            .jpeg()
            .toBuffer();
          await ok(
            '/media',
            'POST',
            {
              listingId: listing.id,
              filename: `photo-${index}.jpg`,
              mime: 'image/jpeg',
              base64: next.toString('base64'),
            },
            owner,
            `upload-photo-more-${index}`,
          );
          assert.ok(await worker.once());
        }
        listing = await ok<Entity>(
          `/listings/${listing.id}`,
          'GET',
          undefined,
          owner,
        );
      },
    );
    await t.test(
      'moderation gate allows only authorized publication and records immutable history/audit',
      async () => {
        await pool.query(
          `INSERT INTO listing_history(listing_id,actor_id,event,after_data)
           SELECT $1,$2,'listing.fields.changed',jsonb_build_object('fixtureEdit', edit)
           FROM generate_series(1,250) AS edits(edit)`,
          [listing.id, owner.user.id],
        );
        listing = await ok<Entity>(
          `/listings/${listing.id}/transitions`,
          'POST',
          { version: listing.version, status: 'processing' },
          owner,
          'submit-processing',
        );
        assert.equal(
          (
            await call(
              `/listings/${listing.id}`,
              'PATCH',
              { version: listing.version, price: 1 },
              owner,
            )
          ).status,
          409,
        );
        listing = await ok<Entity>(
          `/listings/${listing.id}/transitions`,
          'POST',
          { version: listing.version, status: 'moderation' },
          owner,
          'submit-moderation',
        );
        const cases = await ok<Array<{ id: string }>>(
          '/admin/moderation',
          'GET',
          undefined,
          admin,
        );
        const id = cases[0]!.id;
        assert.equal(
          (
            await call(
              `/admin/moderation/${id}/decision`,
              'POST',
              { decision: 'approve', reason: 'valid listing' },
              owner,
              'owner-moderate',
            )
          ).status,
          403,
        );
        const originalDescription = (
          await pool.query<{ description: string }>(
            'SELECT description FROM listings WHERE id=$1',
            [listing.id],
          )
        ).rows[0]!.description;
        await pool.query('UPDATE listings SET description=$2 WHERE id=$1', [
          listing.id,
          'Кратко',
        ]);
        assert.equal(
          (
            await call(
              `/admin/moderation/${id}/decision`,
              'POST',
              { decision: 'approve', reason: 'Legacy case review' },
              admin,
              'approve-invalid-legacy-case',
            )
          ).status,
          400,
        );
        assert.equal(
          (
            await pool.query<{ state: string }>(
              'SELECT state FROM moderation_cases WHERE id=$1',
              [id],
            )
          ).rows[0]?.state,
          'pending',
        );
        await pool.query('UPDATE listings SET description=$2 WHERE id=$1', [
          listing.id,
          originalDescription,
        ]);
        const decision = await ok<{ status: string }>(
          `/admin/moderation/${id}/decision`,
          'POST',
          { decision: 'approve', reason: 'valid listing' },
          admin,
          'approve-listing',
        );
        assert.equal(decision.status, 'published');
        assert.equal(
          (await call(`/listings/${listing.id}/public`)).status,
          200,
        );
        assert.equal(
          (await fetch(`${base}/v1/media/${mediaId}/thumb`)).status,
          200,
        );
        const history = await ok<Array<{ id: string; event: string }>>(
          `/listings/${listing.id}/history`,
          'GET',
          undefined,
          owner,
        );
        assert.ok(history.some((h) => h.event === 'listing.fields.changed'));
        assert.ok(history.some((h) => h.event === 'moderation.decided'));
        assert.equal(history.length, 200);
        assert.ok(
          history.every(
            (event, index) =>
              index === 0 || BigInt(event.id) > BigInt(history[index - 1]!.id),
          ),
        );
        assert.ok(
          (await ok<unknown[]>('/admin/audit', 'GET', undefined, admin))
            .length > 0,
        );
        await assert.rejects(
          pool.query(
            "UPDATE listing_history SET event='tampered' WHERE listing_id=$1",
            [listing.id],
          ),
          /append-only/,
        );
      },
    );
    await t.test(
      'changes withdraw publication; sold/rented are deal-specific terminal states',
      async () => {
        listing = await ok<Entity>(
          `/listings/${listing.id}`,
          'GET',
          undefined,
          owner,
        );
        const clearPrice = () =>
          call(
            `/listings/${listing.id}`,
            'PATCH',
            { version: listing.version, price: null },
            owner,
          );
        assert.equal((await clearPrice()).status, 409);
        assert.equal(
          (
            await call(
              `/properties/${physical.id}`,
              'PATCH',
              { version: physical.version, attributes: { area: 60 } },
              owner,
            )
          ).status,
          409,
        );
        listing = await ok<Entity>(
          `/listings/${listing.id}/transitions`,
          'POST',
          { version: listing.version, status: 'paused' },
          owner,
          'pause-listing',
        );
        assert.equal((await clearPrice()).status, 400);
        assert.equal(
          (
            await call(
              `/properties/${physical.id}`,
              'PATCH',
              { version: physical.version, address },
              owner,
            )
          ).status,
          403,
        );
        assert.equal(
          (await call(`/listings/${listing.id}/public`)).status,
          404,
        );
        assert.equal(
          (
            await call(
              `/listings/${listing.id}/transitions`,
              'POST',
              { version: listing.version, status: 'rented' },
              owner,
              'wrong-deal',
            )
          ).status,
          400,
        );
        listing = await ok<Entity>(
          `/listings/${listing.id}`,
          'PATCH',
          { version: listing.version, price: 14000000 },
          owner,
        );
        assert.equal(listing.status, 'draft');
      },
    );
    await t.test(
      'resubmission requires moderation and terminal offers survive later physical corrections',
      async () => {
        listing = await ok<Entity>(
          `/listings/${listing.id}/transitions`,
          'POST',
          { version: listing.version, status: 'processing' },
          owner,
          'resubmit-process',
        );
        listing = await ok<Entity>(
          `/listings/${listing.id}/transitions`,
          'POST',
          { version: listing.version, status: 'moderation' },
          owner,
          'resubmit-review',
        );
        const cases = await ok<Array<{ id: string; listing_id: string }>>(
          '/admin/moderation',
          'GET',
          undefined,
          admin,
        );
        const pending = cases.find((c) => c.listing_id === listing.id)!;
        await ok(
          `/admin/moderation/${pending.id}/decision`,
          'POST',
          { decision: 'approve', reason: 'Updated price reviewed' },
          admin,
          'resubmit-approve',
        );
        listing = await ok<Entity>(
          `/listings/${listing.id}`,
          'GET',
          undefined,
          owner,
        );
        listing = await ok<Entity>(
          `/listings/${listing.id}/transitions`,
          'POST',
          { version: listing.version, status: 'sold' },
          owner,
          'finalize-sold',
        );
        assert.equal(
          (
            await call(
              `/listings/${listing.id}/transitions`,
              'POST',
              { version: listing.version, status: 'draft' },
              owner,
              'reopen-sold',
            )
          ).status,
          409,
        );
        physical = await ok<Entity>(
          `/properties/${physical.id}`,
          'PATCH',
          {
            version: physical.version,
            attributes: { area: 60, kitchen_area: 10 },
          },
          owner,
        );
        assert.equal(
          (await ok<Entity>(`/listings/${listing.id}`, 'GET', undefined, owner))
            .status,
          'sold',
        );
      },
    );
    await t.test(
      'professional membership and complex/building/section/floor/unit hierarchy enforce organization boundaries',
      async () => {
        const developer = await account('developer', 'developer');
        const organization = await ok<{ id: string }>(
          '/organizations',
          'POST',
          { name: 'Застройщик', kind: 'developer' },
          developer,
          'developer-org',
        );
        assert.equal(
          (
            await call(
              '/properties',
              'POST',
              {
                organizationId: organization.id,
                category: 'new_build',
                address,
              },
              other,
              'foreign-org',
            )
          ).status,
          403,
        );
        await joinOrganization(organization.id, developer, other);
        const complex = await ok<{ id: string }>(
          '/structures/complexes',
          'POST',
          { organizationId: organization.id, name: 'ЖК', address },
          other,
          'new-complex',
        );
        const building = await ok<{ id: string }>(
          '/structures/buildings',
          'POST',
          {
            organizationId: organization.id,
            complexId: complex.id,
            name: 'Корпус 1',
            address,
          },
          other,
          'new-building',
        );
        const section = await ok<{ id: string }>(
          '/structures/sections',
          'POST',
          { buildingId: building.id, name: 'Секция 1' },
          other,
          'new-section',
        );
        const floor = await ok<{ id: string }>(
          '/structures/floors',
          'POST',
          { sectionId: section.id, number: 2 },
          other,
          'new-floor',
        );
        const unit = await property(other, 'new-unit', organization.id, {
          category: 'new_build',
          buildingId: building.id,
          floorId: floor.id,
          unitNumber: '23',
        });
        const offer = await ok<Entity>(
          '/listings',
          'POST',
          {
            propertyId: unit.id,
            dealType: 'sale',
            title: 'Квартира',
            price: 100,
          },
          other,
          'developer-offer',
        );
        assert.equal(
          (
            await pool.query('SELECT kind FROM listing_sources WHERE id=$1', [
              offer.source_id,
            ])
          ).rows[0].kind,
          'developer',
        );
        assert.equal(
          (
            await call(
              `/organizations/${organization.id}/members`,
              'PATCH',
              { userId: owner.user.id, role: 'admin', active: true },
              other,
            )
          ).status,
          403,
        );
        for (const ineligible of [
          {
            sql: 'UPDATE users SET active=false WHERE id=$1',
            reactivate: true,
          },
          {
            sql: 'UPDATE users SET email_verified_at=NULL WHERE id=$1',
            reactivate: true,
          },
          {
            sql: 'UPDATE users SET phone_verified_at=NULL WHERE id=$1',
            reactivate: false,
          },
        ]) {
          await pool.query(ineligible.sql, [other.user.id]);
          await ok(
            `/organizations/${organization.id}/members`,
            'PATCH',
            { userId: other.user.id, role: 'member', active: false },
            developer,
          );
          assert.equal(
            (
              await pool.query(
                'SELECT active FROM memberships WHERE organization_id=$1 AND user_id=$2',
                [organization.id, other.user.id],
              )
            ).rows[0].active,
            false,
          );
          assert.equal(
            (
              await call(
                `/organizations/${organization.id}/members`,
                'PATCH',
                { userId: other.user.id, role: 'member', active: true },
                developer,
              )
            ).status,
            404,
          );
          await pool.query(
            'UPDATE users SET active=true,email_verified_at=now(),phone_verified_at=now() WHERE id=$1',
            [other.user.id],
          );
          if (ineligible.reactivate)
            await joinOrganization(organization.id, developer, other);
        }
        assert.equal(
          (await call(`/listings/${offer.id}`, 'GET', undefined, other)).status,
          403,
        );
        assert.equal(
          (
            await call(
              '/listings',
              'POST',
              {
                propertyId: unit.id,
                dealType: 'sale',
                title: 'Квартира',
                price: 100,
              },
              other,
              'developer-offer',
            )
          ).status,
          403,
        );
        await ok(
          `/admin/organizations/${organization.id}`,
          'PATCH',
          { active: false },
          admin,
        );
        assert.equal(
          (
            await call(
              `/structures/${organization.id}`,
              'GET',
              undefined,
              developer,
            )
          ).status,
          403,
        );
      },
    );
    await t.test(
      'agency email invitations require the matching verified recipient and phone',
      async () => {
        const suffix = randomUUID();
        const name = `email-invite-target-${suffix}`;
        const email = `${name}@example.test`;
        const manager = await account(
          `email-invite-manager-${suffix}`,
          'agency',
        );
        const { id } = await ok<{ id: string }>(
          '/organizations',
          'POST',
          { name: `Agency ${suffix}`, kind: 'agency' },
          manager,
          `org-${suffix}`,
        );
        const outbox = `/organizations/${id}/email-invitations`;
        const inbox = '/me/organization-email-invitations';
        const validationPath = '/auth/organization-email-invitations/validate';
        async function validate(link: string, valid: boolean) {
          const response = await call(validationPath, 'POST', { token: link });
          assert.equal(response.status, 200);
          assert.equal(
            response.headers.get('cache-control'),
            'private, no-store',
          );
          assert.deepEqual(response.data, { valid });
        }
        const send = async () => {
          const result = await ok<{ id: string; status: string }>(
            outbox,
            'POST',
            { email: email.toUpperCase(), role: 'member' },
            manager,
          );
          assert.deepEqual(Object.keys(result).sort(), ['id', 'status']);
          const mail = [...invitations]
            .reverse()
            .find((entry) => entry.destination === email);
          assert.ok(mail);
          assert.match(mail.token, /^[\w-]{43}$/);
          const stored = await pool.query(
            'SELECT token_hash, extract(epoch FROM expires_at-created_at)::int AS lifetime FROM organization_email_invitations WHERE id=$1',
            [result.id],
          );
          assert.equal(stored.rows[0].token_hash, hash(mail.token));
          assert.equal(stored.rows[0].lifetime, 48 * 60 * 60);
          return { id: result.id, token: mail.token as string };
        };
        const first = await send();
        await validate(first.token, true);
        await validate('z'.repeat(43), false);
        assert.equal(
          (await call(outbox, 'POST', { email, role: 'member' }, manager))
            .status,
          409,
        );
        await ok(`${outbox}/${first.id}/revoke`, 'POST', undefined, manager);
        await validate(first.token, false);
        const expired = await send();
        await pool.query(
          `UPDATE organization_email_invitations
          SET created_at=now()-interval '48 hours 1 second', expires_at=now()-interval '1 second' WHERE id=$1`,
          [expired.id],
        );
        await validate(expired.token, false);
        const invitation = await send();
        const request = { token: invitation.token };
        assert.equal(
          (await call(`${inbox}/preview`, 'POST', request)).status,
          401,
        );
        assert.equal(
          (await call(`${inbox}/preview`, 'POST', request, manager)).status,
          404,
        );
        const invited = await account(name, 'agent');
        assert.equal(
          (
            await call(
              `${inbox}/preview`,
              'POST',
              { token: expired.token },
              invited,
            )
          ).status,
          404,
        );
        await pool.query(
          'UPDATE users SET phone_verified_at=NULL WHERE id=$1',
          [invited.user.id],
        );
        assert.equal(
          (
            await call(
              `${inbox}/preview`,
              'POST',
              { token: first.token },
              invited,
            )
          ).status,
          404,
        );
        assert.match(
          JSON.stringify(
            await ok(`${inbox}/preview`, 'POST', request, invited),
          ),
          /"needsPhone":true/,
        );
        assert.equal(
          (await call(`${inbox}/accept`, 'POST', request, invited)).status,
          403,
        );
        assert.equal(
          (
            await call(
              `/organizations/${id}/members`,
              'GET',
              undefined,
              invited,
            )
          ).status,
          403,
        );
        await pool.query(
          'UPDATE users SET phone_verified_at=now() WHERE id=$1',
          [invited.user.id],
        );
        const accepted = await Promise.all([
          ok(`${inbox}/accept`, 'POST', request, invited),
          ok(`${inbox}/accept`, 'POST', request, invited),
        ]);
        assert.deepEqual(accepted, [
          { id: invitation.id, status: 'accepted' },
          { id: invitation.id, status: 'accepted' },
        ]);
        await validate(invitation.token, false);
        assert.equal(
          (
            await call(
              `/organizations/${id}/members`,
              'GET',
              undefined,
              invited,
            )
          ).status,
          200,
        );
        const { rows } = await pool.query(
          'SELECT role,active FROM memberships WHERE organization_id=$1 AND user_id=$2',
          [id, invited.user.id],
        );
        assert.deepEqual(rows, [{ role: 'member', active: true }]);

        const freshEmail = `new-employee-${suffix}@example.test`;
        assert.equal(
          (
            await call(
              outbox,
              'POST',
              { email: freshEmail, role: 'admin' },
              invited,
            )
          ).status,
          403,
        );
        const issued = await ok<{ id: string }>(
          outbox,
          'POST',
          { email: freshEmail, role: 'admin' },
          manager,
        );
        const freshToken = invitations.find(
          (message) => message.destination === freshEmail,
        )!.token;
        const registration = '/auth/organization-email-invitations/register';
        const payload = {
          token: freshToken,
          displayName: 'Новый сотрудник',
          password: 'staff-invite-test-password',
          acceptance,
        };
        assert.equal(
          (await call(registration, 'POST', { ...payload, role: 'admin' }))
            .status,
          400,
        );
        assert.equal(
          (
            await call(registration, 'POST', {
              ...payload,
              token: expired.token,
            })
          ).status,
          404,
        );
        const attempts = await Promise.all([
          call(registration, 'POST', payload),
          call(registration, 'POST', payload),
        ]);
        assert.deepEqual(
          attempts.map(({ status }) => status).sort(),
          [201, 409],
        );
        const created = attempts.find(({ status }) => status === 201)!;
        const sessionToken = /raui_session=([A-Za-z0-9_-]{43})/.exec(
          created.headers.get('set-cookie') ?? '',
        )?.[1];
        assert.ok(sessionToken);
        const onboarding = {
          ...(created.data as Omit<Session, 'sessionToken'>),
          sessionToken,
        };
        assert.match(
          JSON.stringify(onboarding.user),
          /"registration_approval_state":"pending"/,
        );
        const pending = await ok<{
          items: { id: string; awaitingPhone: boolean }[];
        }>(outbox, 'GET', undefined, manager);
        assert.equal(
          pending.items.find(({ id }) => id === issued.id)?.awaitingPhone,
          true,
        );
        assert.equal(
          (
            await call(
              `/organizations/${id}/members`,
              'GET',
              undefined,
              onboarding,
            )
          ).status,
          403,
        );
        assert.equal(
          (
            await call(
              `${inbox}/accept`,
              'POST',
              { token: freshToken },
              onboarding,
            )
          ).status,
          403,
        );
        const phone = '+79000000828';
        await pool.query(
          'UPDATE users SET phone=$2,phone_verified_at=clock_timestamp() WHERE id=$1',
          [onboarding.user.id, phone],
        );
        assert.equal(
          (
            await call(
              `${inbox}/accept`,
              'POST',
              { token: freshToken },
              onboarding,
            )
          ).status,
          403,
        );
        // The end-to-end browser check uses a real OTP transaction. Here isolate the membership contract.
        await pool.query(
          `INSERT INTO phone_otp_challenges(id,user_id,destination,code_digest,expires_at,used_at,dispatch_state)
           VALUES($1,$2,$3,$4,clock_timestamp()+interval '15 minutes',clock_timestamp(),'accepted')`,
          [randomUUID(), onboarding.user.id, phone, hash('local-fixture')],
        );
        assert.equal(
          (
            await call(
              `/organizations/${id}/members`,
              'GET',
              undefined,
              onboarding,
            )
          ).status,
          403,
        );
        assert.deepEqual(
          await ok(
            `${inbox}/accept`,
            'POST',
            { token: freshToken },
            onboarding,
          ),
          { id: issued.id, status: 'accepted' },
        );
        await validate(freshToken, false);
        assert.equal(
          (
            await call(
              `/organizations/${id}/members`,
              'GET',
              undefined,
              onboarding,
            )
          ).status,
          200,
        );
        const activated = (
          await pool.query(
            'SELECT role,active FROM memberships WHERE organization_id=$1 AND user_id=$2',
            [id, onboarding.user.id],
          )
        ).rows;
        assert.deepEqual(activated, [{ role: 'admin', active: true }]);
      },
    );
    await t.test(
      'media retries, dead-letter recovery and storage path protection',
      async () => {
        const offer = await ok<Entity>(
          '/listings',
          'POST',
          { propertyId: physical.id, dealType: 'sale' },
          owner,
          'fault-offer',
        );
        const image = await sharp({
          create: { width: 20, height: 20, channels: 3, background: '#fff' },
        })
          .png()
          .toBuffer();
        const asset = await ok<{ id: string }>(
          '/media',
          'POST',
          {
            listingId: offer.id,
            filename: 'fault.png',
            mime: 'image/png',
            base64: image.toString('base64'),
          },
          owner,
          'fault-upload',
        );
        const row = (
          await pool.query('SELECT original_key FROM media WHERE id=$1', [
            asset.id,
          ])
        ).rows[0];
        await storage.delete(row.original_key);
        for (let i = 0; i < 3; i++) {
          assert.ok(await worker.once());
          await pool.query(
            'UPDATE media_jobs SET available_at=now() WHERE media_id=$1',
            [asset.id],
          );
        }
        const dead = (
          await pool.query(
            'SELECT id,state,attempts FROM media_jobs WHERE media_id=$1',
            [asset.id],
          )
        ).rows[0];
        assert.equal(dead.state, 'dead');
        assert.equal(dead.attempts, 3);
        await storage.put(row.original_key, image, 'image/png');
        await ok(
          `/admin/media-jobs/${dead.id}/retry`,
          'POST',
          {},
          admin,
          'retry-dead-media',
        );
        assert.ok(await worker.once());
        assert.equal(
          (await pool.query('SELECT state FROM media WHERE id=$1', [asset.id]))
            .rows[0].state,
          'ready',
        );
        await assert.rejects(storage.get('../outside.png'));
        await assert.rejects(storage.get('/tmp/outside.png'));
      },
    );
    await t.test(
      'admin deactivation revokes sessions and remains audited',
      async () => {
        const response = await ok<{ id: string }>(
          `/admin/users/${buyer.user.id}`,
          'PATCH',
          { active: false },
          admin,
        );
        assert.equal(response.id, buyer.user.id);
        assert.equal(
          (await call('/auth/me', 'GET', undefined, buyer)).status,
          401,
        );
        const rows = await ok<Array<{ action: string }>>(
          `/admin/audit?entityId=${buyer.user.id}`,
          'GET',
          undefined,
          admin,
        );
        assert.ok(rows.some((row) => row.action === 'admin.user.changed'));
      },
    );
    await t.test(
      'reset outage has identical acceptance and masks the provider timeout for known and unknown accounts',
      async () => {
        delivery.resetUnavailable = true;
        try {
          const results = await Promise.all(
            ['owner@example.test', 'unknown-outage@example.test'].map(
              async (email) => {
                const started = performance.now();
                const result = await call('/auth/password-reset', 'POST', {
                  email,
                });
                return {
                  result: { status: result.status, data: result.data },
                  elapsed: performance.now() - started,
                };
              },
            ),
          );
          assert.deepEqual(results[0]!.result, results[1]!.result);
          assert.deepEqual(results[0]!.result, {
            status: 201,
            data: { accepted: true },
          });
          for (const result of results)
            assert.ok(
              result.elapsed >= 5000,
              `response returned early: ${result.elapsed}ms`,
            );
          assert.ok(
            Math.abs(results[0]!.elapsed - results[1]!.elapsed) < 1000,
            'timeout creates a multi-second timing distinction',
          );
          const failedToken = delivery.latest('owner@example.test', 'reset');
          await pool.query(
            "UPDATE auth_challenges SET expires_at=now()-interval '1 second' WHERE token_hash=$1",
            [hash(failedToken)],
          );
          assert.equal(
            (
              await call('/auth/password-reset/confirm', 'POST', {
                token: failedToken,
                password: 'expired-reset-password',
              })
            ).status,
            400,
          );
        } finally {
          delivery.resetUnavailable = false;
        }
      },
    );
    await t.test(
      'cookie auth has CSRF protection; logout and password reset revoke sessions; tokens are single-use',
      async () => {
        const email = 'owner@example.test';
        const login = await call('/auth/login', 'POST', {
          email,
          password: 'correct-long-password',
        });
        assert.equal(login.status, 201);
        const cookie = login.headers.get('set-cookie')!.split(';')[0]!;
        assert.match(login.headers.get('set-cookie')!, /HttpOnly/);
        assert.equal(
          (login.data as { sessionToken?: string }).sessionToken,
          undefined,
        );
        assert.equal(
          (
            await call('/auth/logout', 'POST', {}, undefined, undefined, {
              Cookie: cookie,
            })
          ).status,
          403,
        );
        const recover = () =>
          call('/auth/csrf', 'GET', undefined, undefined, undefined, {
            Cookie: cookie,
          });
        const recovered = await Promise.all([recover(), recover()]);
        for (const response of recovered) {
          assert.equal(response.status, 200);
          assert.equal(response.headers.get('cache-control'), 'no-store');
        }
        const recoveredToken = (recovered[0]!.data as { csrfToken: string })
          .csrfToken;
        assert.match(recoveredToken, /^[A-Za-z0-9_-]{43}$/);
        assert.equal(
          (recovered[1]!.data as { csrfToken: string }).csrfToken,
          recoveredToken,
        );
        const secondLogin = await call('/auth/login', 'POST', {
          email,
          password: 'correct-long-password',
        });
        const secondCookie = secondLogin.headers
          .get('set-cookie')!
          .split(';')[0]!;
        const secondRecovery = await call(
          '/auth/csrf',
          'GET',
          undefined,
          undefined,
          undefined,
          { Cookie: secondCookie },
        );
        const secondToken = (secondRecovery.data as { csrfToken: string })
          .csrfToken;
        assert.notEqual(secondToken, recoveredToken);
        assert.equal((await call('/auth/csrf', 'GET')).status, 401);
        assert.equal(
          (
            await call('/auth/csrf', 'GET', undefined, undefined, undefined, {
              Authorization: 'Bearer ' + secondCookie.split('=')[1]!,
            })
          ).status,
          401,
        );
        assert.equal(
          (
            await call('/auth/csrf', 'GET', undefined, undefined, undefined, {
              Cookie: secondCookie,
              Origin: 'https://attacker.test',
            })
          ).status,
          403,
        );
        const secondHash = hash(secondCookie.split('=')[1]!);
        await db.rows(
          "UPDATE sessions SET expires_at=now()-interval '1 minute' WHERE token_hash=$1",
          [secondHash],
        );
        assert.equal(
          (
            await call('/auth/csrf', 'GET', undefined, undefined, undefined, {
              Cookie: secondCookie,
            })
          ).status,
          401,
        );
        await db.rows(
          "UPDATE sessions SET expires_at=now()+interval '1 day' WHERE token_hash=$1",
          [secondHash],
        );
        assert.equal(
          (
            await call('/auth/logout', 'POST', {}, undefined, undefined, {
              Cookie: secondCookie,
              Origin: process.env.WEB_ORIGIN!,
              'X-CSRF-Token': recoveredToken,
            })
          ).status,
          403,
        );
        assert.equal(
          (
            await call('/auth/logout', 'POST', {}, undefined, undefined, {
              Cookie: secondCookie,
              Origin: 'https://attacker.test',
              'X-CSRF-Token': secondToken,
            })
          ).status,
          403,
        );
        assert.equal(
          (
            await call('/auth/logout', 'POST', {}, undefined, undefined, {
              Cookie: secondCookie,
              Origin: process.env.WEB_ORIGIN!,
              'X-CSRF-Token': secondToken,
            })
          ).status,
          201,
        );
        assert.equal(
          (
            await call('/auth/csrf', 'GET', undefined, undefined, undefined, {
              Cookie: secondCookie,
            })
          ).status,
          401,
        );
        const csrf = (login.data as { csrfToken: string }).csrfToken;
        assert.equal(
          (
            await call('/auth/logout', 'POST', {}, undefined, undefined, {
              Cookie: cookie,
              Origin: process.env.WEB_ORIGIN!,
              'X-CSRF-Token': csrf,
            })
          ).status,
          201,
        );
        assert.equal(
          (
            await call('/auth/me', 'GET', undefined, undefined, undefined, {
              Cookie: cookie,
            })
          ).status,
          401,
        );
        const unknown = await ok('/auth/password-reset', 'POST', {
          email: 'unknown@example.test',
        });
        assert.deepEqual(unknown, { accepted: true });
        await ok('/auth/password-reset', 'POST', { email });
        const reset = delivery.latest(email, 'reset');
        await ok('/auth/password-reset/confirm', 'POST', {
          token: reset,
          password: 'new-long-password',
        });
        assert.equal(
          (await call('/auth/me', 'GET', undefined, owner)).status,
          401,
        );
        assert.equal(
          (
            await call('/auth/password-reset/confirm', 'POST', {
              token: reset,
              password: 'new-long-password',
            })
          ).status,
          400,
        );
        assert.equal(
          (
            await call('/auth/login', 'POST', {
              email,
              password: 'correct-long-password',
            })
          ).status,
          401,
        );
        const next = await ok<Session>('/auth/login', 'POST', {
          email,
          password: 'new-long-password',
          transport: 'bearer',
        });
        await ok('/auth/logout-all', 'POST', {}, next);
        assert.equal(
          (await call('/auth/me', 'GET', undefined, next)).status,
          401,
        );
      },
    );
    await t.test('retired guide routes return 404', async () => {
      for (const [method, path] of [
        ['GET', '/prism/config'],
        ['POST', '/prism/events'],
        ['POST', '/prism/feedback'],
        ['GET', '/admin/prism'],
        ['PUT', '/admin/prism'],
      ] as const) {
        const body = method === 'GET' ? undefined : {};
        const response = await call(path, method, body);
        assert.equal(response.status, 404, `${method} ${path}`);
      }
    });
    await t.test('OpenAPI exposes versioned core operations', async () => {
      const response = await fetch(`${base}/v1/openapi.json`);
      assert.equal(response.status, 200);
      const schema = (await response.json()) as {
        paths: Record<string, unknown>;
      };
      assert.ok(schema.paths['/v1/auth/register']);
      assert.ok(schema.paths['/v1/properties']);
      assert.ok(schema.paths['/v1/support/tickets']);
      assert.ok(schema.paths['/v1/account/feedback']);
      for (const path of Object.keys(schema.paths)) {
        assert.doesNotMatch(path, /^\/v1\/(?:admin\/)?prism(?:\/|$)/i);
      }
      for (const collection of ['users', 'listings']) {
        const search = schema.paths['/v1/admin/search/' + collection] as {
          post: {
            security: unknown[];
            requestBody: {
              content: Record<string, { schema: { required: string[] } }>;
            };
            responses: Record<
              string,
              { content?: Record<string, { schema: { required: string[] } }> }
            >;
          };
        };
        assert.ok(search.post.security.length > 0);
        assert.deepEqual(
          search.post.requestBody.content['application/json']!.schema.required,
          ['query'],
        );
        assert.deepEqual(
          search.post.responses['200']?.content?.[
            'application/json'
          ]?.schema.required
            ?.slice()
            .sort(),
          ['items', 'nextCursor'],
        );
        assert.equal(search.post.responses['201'], undefined);
      }
      const { post: adminReset } = schema.paths[
        '/v1/admin/users/{id}/password-reset'
      ] as {
        post: {
          requestBody: {
            content: {
              'application/json': {
                schema: { required: string[]; additionalProperties: boolean };
              };
            };
          };
          responses: Record<
            string,
            {
              content?: {
                'application/json': {
                  schema: { required: string[]; additionalProperties: boolean };
                };
              };
              headers?: Record<string, unknown>;
            }
          >;
        };
      };
      const resetInput =
        adminReset.requestBody.content['application/json'].schema;
      assert.deepEqual(resetInput.required.sort(), [
        'expectedActorId',
        'expectedEmail',
      ]);
      assert.equal(resetInput.additionalProperties, false);
      assert.equal(adminReset.responses['201'], undefined);
      const receipt =
        adminReset.responses['200']?.content?.['application/json'].schema;
      assert.deepEqual(receipt?.required, ['accepted']);
      assert.equal(receipt?.additionalProperties, false);
      assert.ok(adminReset.responses['429']?.headers?.['Retry-After']);
      for (const status of [400, 401, 403, 404, 409, 503])
        assert.ok(adminReset.responses[status]);
      const summaryContract = schema.paths['/v1/listings/summary'] as {
        get: {
          responses: {
            '200': {
              content: {
                'application/json': {
                  schema: {
                    required: string[];
                    properties: Record<
                      string,
                      { type: string; minimum: number }
                    >;
                    additionalProperties: boolean;
                  };
                };
              };
            };
          };
        };
      };
      const counts =
        summaryContract.get.responses['200'].content['application/json'].schema;
      assert.deepEqual(counts.required.sort(), [
        'active',
        'archived',
        'drafts',
        'needsAction',
        'removed',
        'rent',
        'sale',
        'total',
      ]);
      assert.equal(counts.additionalProperties, false);
      for (const key of counts.required) {
        assert.equal(counts.properties[key]?.type, 'integer');
        assert.equal(counts.properties[key]?.minimum, 0);
      }
      assert.ok(schema.paths['/v1/auth/verification/phone/capabilities']);
      const publicContact = schema.paths[
        '/v1/listings/{id}/public/contact'
      ] as {
        get: {
          responses: {
            '200': {
              content: {
                'application/json': {
                  schema: {
                    required: string[];
                    properties: { phones: { maxItems: number } };
                    additionalProperties: boolean;
                  };
                };
              };
            };
          };
        };
      };
      const contactResponse =
        publicContact.get.responses['200'].content['application/json'].schema;
      assert.deepEqual(contactResponse.required.sort(), [
        'messagesAllowed',
        'phones',
      ]);
      assert.equal(contactResponse.additionalProperties, false);
      assert.equal(contactResponse.properties.phones.maxItems, 2);
      assert.ok(schema.paths['/v1/auth/verification/phone/otp']);
      assert.ok(schema.paths['/v1/auth/verification/email/capabilities']);
      assert.ok(schema.paths['/v1/auth/verification/email/otp']);
      assert.ok(schema.paths['/v1/auth/verification/email/otp/confirm']);
      assert.ok(schema.paths['/v1/auth/verification/phone/otp/confirm']);
      const propertyContract = schema.paths['/v1/properties'] as {
        post: {
          requestBody: {
            content: { 'application/json': { schema: { required: string[] } } };
          };
        };
      };
      assert.ok(
        propertyContract.post.requestBody.content[
          'application/json'
        ].schema.required.includes('address'),
      );
      assert.ok(schema.paths['/v1/admin/moderation/{id}/decision']);
      assert.ok(schema.paths['/v1/admin/registration-approvals']);
      assert.ok(schema.paths['/v1/admin/registration-approvals/{id}']);
      const approvalContract = schema.paths[
        '/v1/admin/registration-approvals/{id}/decision'
      ] as {
        post: {
          description: string;
          requestBody: {
            content: {
              'application/json': {
                schema: {
                  required: string[];
                  additionalProperties: boolean;
                  properties: {
                    decision: { enum: string[] };
                    reason: { minLength: number; maxLength: number };
                  };
                };
              };
            };
          };
        };
      };
      const approvalBody =
        approvalContract.post.requestBody.content['application/json'].schema;
      assert.deepEqual(approvalBody.required.sort(), ['decision', 'reason']);
      assert.equal(approvalBody.additionalProperties, false);
      assert.deepEqual(approvalBody.properties.decision.enum, [
        'approve',
        'reject',
      ]);
      assert.equal(approvalBody.properties.reason.minLength, 3);
      assert.equal(approvalBody.properties.reason.maxLength, 2000);
      assert.match(approvalContract.post.description, /registration\.decide/);
      const anonymous = new Set(
        `get /health
get /health/ready
get /v1/categories
get /v1/categories/{code}/attributes
get /v1/listings/{id}/public
get /v1/listings/{id}/public/contact
get /v1/commerce/bonus-tariffs
get /v1/media/{id}/{variant}
post /v1/launch-interest
post /v1/support/tickets/status
get /v1/search/sitemap
get /v1/search/sitemap/partitions
get /v1/search/locations
get /v1/search/projects
get /v1/search/recent
post /v1/analytics/public-events
post /v1/analytics/first-visit
post /v1/analytics/apartment-prices
get /v1/search/professionals/{id}/reviews
get /v1/search/region-counts
get /v1/search/countryside
get /v1/search/countryside/inventory
get /v1/search/professional-agency-options
get /v1/search/professionals
get /v1/search/professionals/{id}
get /v1/search/professionals/{id}/team
get /v1/search/professionals/{id}/image/{imageId}
get /v1/search/professionals/{id}/certificates/{cert}
post /v1/search
post /v1/search/selection
post /v1/search/map
post /v1/geo/layers
get /v1/geo/catalogue-addresses
post /v1/geo/travel-time
post /v1/commerce/webhook
post /v1/auth/register
post /v1/auth/social/register
get /v1/auth/social/capabilities
get /v1/auth/social/profile
get /v1/auth/social/profile-avatar
post /v1/auth/social/{provider}/start
get /v1/auth/social/{provider}/callback
post /v1/auth/login
post /v1/auth/staff-sign-in/password
post /v1/auth/staff-sign-in/sms
post /v1/auth/staff-sign-in/sms/confirm
post /v1/auth/staff-sign-in/confirm
get /v1/auth/phone-sign-in/capabilities
get /v1/auth/community-count
get /v1/auth/email-sign-in/capabilities
get /v1/auth/password-reset/capabilities
post /v1/auth/email-sign-in
post /v1/auth/email-sign-in/confirm
post /v1/auth/organization-email-invitations/validate
post /v1/auth/organization-email-invitations/register
post /v1/auth/phone-sign-in
post /v1/auth/phone-sign-in/confirm
post /v1/auth/phone-sign-in/delivery
post /v1/auth/phone-sign-in/register
post /v1/auth/verification/email/confirm
post /v1/auth/password-reset
post /v1/auth/password-reset/code
post /v1/auth/password-reset/code/verify
post /v1/auth/password-reset/code/confirm
post /v1/auth/password-reset/confirm`.split('\n'),
      );
      const partner = new Set(
        `get /v1/partner/listings
post /v1/partner/feeds/{id}/apply
post /v1/partner/listings/bulk-pause`.split('\n'),
      );
      const keys = new Set(
        `post /v1/auth/verification/phone/otp
post /v1/auth/verification/email/otp
post /v1/auth/staff-sign-in/sms
post /v1/auth/phone-sign-in
post /v1/auth/email-sign-in
post /v1/auth/password-reset/code
post /v1/organizations
post /v1/properties
post /v1/listings
post /v1/listings/{id}/renew
post /v1/listings/{id}/confirm-availability
patch /v1/listings/{id}/price
patch /v1/listings/{id}/active-edit
delete /v1/listings/{id}
post /v1/listings/{id}/transitions
post /v1/media
post /v1/media/active-edit/{id}
post /v1/structures/complexes
post /v1/structures/buildings
patch /v1/structures/buildings/{id}
post /v1/structures/sections
post /v1/structures/floors
post /v1/admin/media-jobs/{id}/retry
post /v1/admin/moderation/{id}/decision
post /v1/admin/registration-approvals/{id}/decision
post /v1/trust/listings/{id}/scan
post /v1/admin/trust/listings/{id}/decision
post /v1/admin/trust/candidates/{id}/decision
post /v1/organizations/{organizationId}/feeds
post /v1/organizations/{organizationId}/feeds/link
post /v1/account/feeds/link
post /v1/organizations/{organizationId}/feeds/{feedId}/dry-run
post /v1/organizations/{organizationId}/feeds/{feedId}/apply
post /v1/organizations/{organizationId}/professional/portfolios
post /v1/organizations/{organizationId}/professional/portfolios/{portfolioId}/listings
post /v1/organizations/{organizationId}/professional/listings/bulk-pause
post /v1/organizations/{organizationId}/professional/partner-clients
post /v1/partner/feeds/{id}/apply
post /v1/partner/listings/bulk-pause
post /v1/commerce/orders
post /v1/account/promotion-credits/activate
post /v1/commerce/ads/campaigns/{id}/events
post /v1/commerce/reconciliation/{id}/retry
post /v1/commerce/promotions/activate
post /v1/commerce/ads/placements
post /v1/commerce/ads/campaigns
post /v1/commerce/promotions
patch /v1/commerce/promotions/{code}/{version}`.split('\n'),
      );
      const optionalSession = 'post /v1/support/tickets';
      const optionalKeys = new Set([
        'post /v1/account/inquiries/{id}',
        'post /v1/account/threads/{id}/messages',
      ]);
      const seen = new Set<string>();
      for (const [path, methods] of Object.entries(schema.paths)) {
        for (const [method, raw] of Object.entries(
          methods as Record<string, unknown>,
        )) {
          if (!['get', 'post', 'patch', 'delete', 'put'].includes(method))
            continue;
          const id = `${method} ${path}`;
          seen.add(id);
          const operation = raw as {
            security: unknown;
            parameters?: {
              in?: string;
              name?: string;
              required?: boolean;
              schema?: {
                minLength?: number;
                maxLength?: number;
                pattern?: string;
              };
            }[];
          };
          assert.deepEqual(
            operation.security,
            id === optionalSession
              ? [{}, { bearer: [] }, { cookie: [] }]
              : anonymous.has(id)
                ? []
                : partner.has(id)
                  ? [{ partner: [] }]
                  : id === 'get /v1/auth/csrf'
                    ? [{ cookie: [] }]
                    : [{ bearer: [] }, { cookie: [] }],
            id,
          );
          const headers = (operation.parameters ?? []).filter(
            (p) =>
              p.in === 'header' && p.name?.toLowerCase() === 'idempotency-key',
          );
          const hasKey = keys.has(id) || optionalKeys.has(id);
          assert.equal(headers.length, hasKey ? 1 : 0, id);
          if (hasKey) {
            assert.equal(headers[0]!.required, !optionalKeys.has(id), id);
            assert.equal(headers[0]!.schema?.minLength, 8, id);
            const commerce =
              path.startsWith('/v1/commerce/') ||
              id === 'post /v1/account/promotion-credits/activate';
            assert.equal(
              headers[0]!.schema?.maxLength,
              commerce ? 128 : 100,
              id,
            );
            assert.equal(
              headers[0]!.schema?.pattern,
              commerce ? '^[A-Za-z0-9._:-]{8,128}$' : '^[A-Za-z0-9_-]{8,100}$',
              id,
            );
          }
        }
      }
      for (const id of new Set([
        ...anonymous,
        ...partner,
        ...keys,
        optionalSession,
        ...optionalKeys,
      ]))
        assert.ok(seen.has(id), `Missing operation ${id}`);
      const geo = await fetch(`${base}/v1/geo/layers`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ bounds: [37.5, 55.6, 37.7, 55.8] }),
      });
      assert.equal(geo.status, 201);
    });
  } finally {
    await app.close();
    await pool.end();
  }
});
