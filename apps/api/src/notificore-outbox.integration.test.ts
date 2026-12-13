import 'reflect-metadata';
import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { Test } from '@nestjs/testing';
import { Pool } from 'pg';
import { AppModule } from './app.module';
import { configure } from './bootstrap';
import { NotificoreSmsWorker } from './modules/auth/notificore-outbox';
import { migrate } from './modules/database/migrate';

const origin = 'https://raui.example';
const providerOrigin = 'https://api.notificore.ru';
const route = '/v1/auth/phone-sign-in';
const mockKey = 'test_isolated_notificore_fixture';
const browser = () => randomBytes(32).toString('base64url');

type Challenge = {
  challengeId: string;
  expiresAt: string;
  resendAfter: string;
  delivery: string;
  deliveryStatus: true;
};
type LoginProof = { phone: string; browserKey: string };
type Sms = { msisdn: string; body: string; reference: string };
type MockProvider = {
  submit: (sms: Sms) => Response | Promise<Response>;
  lookup?: (reference: string) => Response;
};
type Job = {
  id: string;
  sealed: Buffer | null;
  state: string;
  delivery_error: string | null;
  attempts: number;
};

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((settle) => {
    resolve = settle;
  });
  return { promise, resolve };
}

test(
  'Notificore queue handles real portal HTTP without waiting for provider delivery',
  { timeout: 30_000 },
  async (t) => {
    assert.equal(process.env.NODE_ENV, 'test');
    const database = new URL(process.env.TEST_DATABASE_URL!);
    assert(['localhost', '127.0.0.1'].includes(database.hostname));
    assert.match(database.pathname, /^\/raui_test_[a-f0-9]+$/);
    assert.equal(process.env.DATABASE_URL, database.href);

    const pool = new Pool({ connectionString: database.href });
    t.after(() => pool.end());
    await migrate(pool);
    Object.assign(process.env, {
      WEB_ORIGIN: origin,
      DEPLOYMENT_ENV: 'local',
      PHONE_OTP_ENABLED: 'true',
      PHONE_SIGN_IN_ENABLED: 'true',
      PHONE_OTP_PEPPER: randomBytes(32).toString('base64url'),
      NOTIFICORE_API_KEY: mockKey,
      NOTIFICORE_SENDER: 'RAUI',
    });

    // Drive the real worker explicitly to make the lease and retry checks repeatable.
    t.mock.method(NotificoreSmsWorker.prototype, 'onModuleInit', () => {});
    const module = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    const app = module.createNestApplication({
      logger: false,
      bodyParser: false,
    });
    t.after(() => app.close());
    configure(app);
    await app.listen(0, '127.0.0.1');
    const server = await app.getUrl();
    const worker = app.get(NotificoreSmsWorker);

    const mocks = new Map<string, MockProvider>();
    const requests: { method: string; reference: string }[] = [];
    const localFetch = globalThis.fetch;
    const fakeFetch: typeof fetch = async (target, options) => {
      const url = new URL(target instanceof Request ? target.url : target);
      assert.equal(url.origin, providerOrigin, 'Unexpected outbound request');
      assert.equal(new Headers(options?.headers).get('X-API-KEY'), mockKey);
      if (url.pathname === '/rest/sms/create') {
        assert.equal(options?.method, 'POST');
        const sms = JSON.parse(String(options.body)) as Sms;
        const provider = mocks.get(sms.reference);
        assert(provider, 'Unknown test challenge');
        requests.push({ method: 'POST', reference: sms.reference });
        return provider.submit(sms);
      }
      const match = url.pathname.match(
        /^\/rest\/sms\/reference\/([0-9a-f]{32})$/,
      );
      assert(match, 'Unexpected provider lookup route');
      assert.equal(options?.method, 'GET');
      const reference = match[1]!;
      const lookup = mocks.get(reference)?.lookup;
      assert(lookup, 'Unexpected provider lookup');
      requests.push({ method: 'GET', reference });
      return lookup(reference);
    };
    t.mock.method(globalThis, 'fetch', fakeFetch);

    const post = (path: string, data: unknown, key?: string) =>
      localFetch(server + path, {
        method: 'POST',
        headers: {
          Origin: origin,
          'Content-Type': 'application/json',
          ...(key && { 'Idempotency-Key': key }),
        },
        body: JSON.stringify(data),
        signal: AbortSignal.timeout(3500),
      });

    async function allocate(proof: LoginProof, key = randomUUID()) {
      const start = performance.now();
      const response = await post(route, proof, key);
      assert.equal(response.status, 201);
      const challenge = (await response.json()) as Challenge;
      assert.equal(challenge.deliveryStatus, true);
      assert.equal(challenge.delivery, 'unknown');
      return { challenge, elapsed: Math.round(performance.now() - start) };
    }

    const poll = (proof: LoginProof, challengeId: string) =>
      post(route + '/delivery', { ...proof, challengeId });

    async function status(proof: LoginProof, challengeId: string) {
      const response = await poll(proof, challengeId);
      assert.equal(response.status, 200);
      assert.equal(response.headers.get('Cache-Control'), 'no-store');
      return response.json();
    }

    async function job(id: string) {
      const row = (
        await pool.query<Job>(
          'SELECT * FROM sms_notificore_outbox WHERE id=$1',
          [id],
        )
      ).rows[0];
      assert(row);
      return row;
    }

    const sentFor = (reference: string) =>
      requests
        .filter((request) => request.reference === reference)
        .map(({ method }) => method);

    await t.test(
      'binds polling to the requesting browser and hides plaintext while delivery is held',
      async (step) => {
        const proof = { phone: '+79990000701', browserKey: browser() };
        const key = randomUUID();
        const [client, contender] = await Promise.all([
          allocate(proof, key),
          allocate(proof, key),
        ]);
        assert.deepEqual(contender.challenge, client.challenge);
        const id = client.challenge.challengeId;
        const reference = id.replaceAll('-', '');
        const sending = deferred<Sms>();
        const release = deferred<Response>();
        mocks.set(reference, {
          submit(sms) {
            sending.resolve(sms);
            return release.promise;
          },
        });
        assert.deepEqual(sentFor(reference), []);
        const draining = worker.drainOnce();
        try {
          const sms = await Promise.race([
            sending.promise,
            draining.then(() => {
              throw new Error('Worker did not contact the fake provider');
            }),
          ]);
          const code = sms.body.match(/\b\d{6}\b/)?.[0];
          assert(code, 'Fake provider received no numeric OTP');
          assert.equal(sms.msisdn, proof.phone.slice(1));
          const pending = await job(id);
          assert.equal(pending.state, 'sending');
          assert(pending.sealed && pending.sealed.length > 28);
          assert(
            !pending.sealed.includes(proof.phone),
            'Plaintext phone found in outbox',
          );
          assert(
            !pending.sealed.includes(sms.msisdn),
            'Plaintext provider destination found in outbox',
          );
          assert(
            !pending.sealed.includes(code),
            'Plaintext code found in outbox',
          );
          assert.deepEqual(await status(proof, id), { delivery: 'unknown' });
          assert.equal(
            (await poll({ ...proof, browserKey: browser() }, id)).status,
            404,
          );
          assert.equal(
            (await poll({ ...proof, phone: '+79990000999' }, id)).status,
            404,
          );

          const replays = await Promise.all(
            Array.from({ length: 4 }, () => allocate(proof, key)),
          );
          for (const replay of replays)
            assert.deepEqual(replay.challenge, client.challenge);
          assert.equal(
            await worker.drainOnce(),
            0,
            'The same lease was claimed twice',
          );
          assert.equal(
            (await pool.query('SELECT id FROM sms_notificore_outbox')).rowCount,
            1,
          );
          assert.deepEqual(sentFor(reference), ['POST']);
          const independentProof = {
            phone: '+79990000705',
            browserKey: browser(),
          };
          const independent = await allocate(independentProof);
          const nextId = independent.challenge.challengeId;
          const nextReference = nextId.replaceAll('-', '');
          assert.equal((await job(nextId)).state, 'queued');
          mocks.set(nextReference, {
            submit: () =>
              Response.json({ error: 0, id: '439', reference: nextReference }),
          });
          assert.equal(await worker.drainOnce(), 1);
          assert.deepEqual(await status(independentProof, nextId), {
            delivery: 'accepted',
          });
          assert.equal((await job(id)).state, 'sending');
          step.diagnostic(
            JSON.stringify({
              localHttpMs: {
                concurrentAllocation: [client.elapsed, contender.elapsed],
                independentWhileProviderHeld: independent.elapsed,
                replaysWhileProviderHeld: replays.map(({ elapsed }) => elapsed),
              },
              provider: 'mock',
            }),
          );

          release.resolve(Response.json({ error: 0, id: '431', reference }));
          assert.equal(await draining, 1);
          assert.deepEqual(await status(proof, id), { delivery: 'accepted' });
          assert.equal((await job(id)).sealed, null);
          const confirmed = await post(route + '/confirm', {
            ...proof,
            challengeId: id,
            code,
          });
          assert.equal(confirmed.status, 201);
          assert.equal(
            ((await confirmed.json()) as { kind: string }).kind,
            'signup',
          );
        } finally {
          release.resolve(Response.json({ error: 21 }, { status: 400 }));
          await draining;
        }
      },
    );

    await t.test(
      'returns safe error reasons without exposing raw provider responses',
      async () => {
        for (const [ordinal, providerError, reason] of [
          [2, 21, 'invalid_number'],
          [3, 8, 'insufficient_balance'],
        ] as const) {
          const proof = {
            phone: '+7999000070' + ordinal,
            browserKey: browser(),
          };
          const { challenge } = await allocate(proof);
          const id = challenge.challengeId;
          const reference = id.replaceAll('-', '');
          mocks.set(reference, {
            submit: () =>
              Response.json(
                { error: providerError, detail: 'isolated provider detail' },
                { status: 400 },
              ),
          });
          assert.equal(await worker.drainOnce(), 1);
          assert.deepEqual(await status(proof, id), {
            delivery: 'unavailable',
            deliveryError: reason,
          });
          assert.equal((await job(id)).sealed, null);
          assert.deepEqual(sentFor(reference), ['POST']);
        }
      },
    );

    await t.test(
      'resolves ambiguous submission by reference without posting the SMS twice',
      async () => {
        const proof = { phone: '+79990000704', browserKey: browser() };
        const { challenge } = await allocate(proof);
        const id = challenge.challengeId;
        const reference = id.replaceAll('-', '');
        mocks.set(reference, {
          submit: () => new Response(null, { status: 503 }),
          lookup: (seen) =>
            Response.json({ error: 0, id: '436', reference: seen }),
        });
        assert.equal(await worker.drainOnce(), 1);
        const scheduled = await job(id);
        assert.equal(scheduled.state, 'queued');
        assert.equal(scheduled.attempts, 1);
        assert(scheduled.sealed);
        assert.deepEqual(await status(proof, id), { delivery: 'unknown' });
        assert.deepEqual(sentFor(reference), ['POST']);

        await pool.query(
          `UPDATE sms_notificore_outbox SET next_at=clock_timestamp() WHERE id=$1 AND state='queued'`,
          [id],
        );
        assert.equal(await worker.drainOnce(), 1);
        assert.deepEqual(sentFor(reference), ['POST', 'GET']);
        assert.deepEqual(await status(proof, id), { delivery: 'accepted' });
        const completed = await job(id);
        assert.equal(completed.attempts, 2);
        assert.equal(completed.sealed, null);
      },
    );
  },
);
