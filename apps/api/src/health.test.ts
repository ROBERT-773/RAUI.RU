import 'reflect-metadata';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { readdir } from 'node:fs/promises';
import { Pool } from 'pg';
import { Test } from '@nestjs/testing';
import { ServiceUnavailableException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { HealthController } from './health.controller';
import {
  Dependencies,
  checkPostgres,
  initialSchemaReady,
} from './dependencies';
import { envSchema } from './config';
import { SessionGuard } from './common/security';
import { ApplicationPool } from './modules/database/application-pool';
import { Database } from './modules/database/database';
test('HTTP boot shares the initial schema probe, retries a failure and caches only success', async () => {
  let checks = 0;
  const ready = initialSchemaReady(async () => {
    if (++checks === 1) throw new Error('schema missing');
  });
  assert.deepEqual(await Promise.all([ready(), ready()]), [false, false]);
  assert.equal(checks, 1);
  assert.deepEqual(await Promise.all([ready(), ready()]), [true, true]);
  assert.equal(await ready(), true);
  assert.equal(checks, 2);
});

const validEnv = {
  WEB_ORIGIN: 'http://localhost:3000',
  DATABASE_URL: 'postgresql://localhost/raui',
  REDIS_URL: 'redis://localhost:6379',
};
test('config supplies defaults for valid local connections', () => {
  const result = envSchema.parse(validEnv);
  assert.equal(result.API_PORT, 3001);
  assert.equal(result.NODE_ENV, 'development');
});
test('config rejects invalid fields independently', () => {
  for (const patch of [
    { API_PORT: 0 },
    { API_PORT: 65536 },
    { API_PORT: 'invalid' },
    { WEB_ORIGIN: 'invalid' },
    { NODE_ENV: 'unknown' },
    { DATABASE_URL: 'https://example.com' },
    { REDIS_URL: 'http://example.com' },
  ]) {
    assert.equal(envSchema.safeParse({ ...validEnv, ...patch }).success, false);
  }
  assert.equal(envSchema.safeParse({}).success, false);
});
test('Nest HTTP routes expose liveness, readiness and 503 failure', async () => {
  let fails = false;
  const module = await Test.createTestingModule({
    controllers: [HealthController],
    providers: [
      {
        provide: Dependencies,
        useValue: {
          check: async () => {
            if (fails) throw new Error('offline');
          },
        },
      },
    ],
  }).compile();
  const app = module.createNestApplication();
  app.useGlobalGuards(new SessionGuard({} as Database, new Reflector()));
  await app.listen(0, '127.0.0.1');
  try {
    const url = await app.getUrl();
    const live = await fetch(`${url}/health`);
    assert.equal(live.status, 200);
    assert.deepEqual(await live.json(), { status: 'ok', service: 'api' });
    assert.equal((await fetch(`${url}/health/ready`)).status, 200);
    fails = true;
    const headers = { cookie: 'raui_session=' + 'x'.repeat(43) };
    assert.equal((await fetch(`${url}/health`, { headers })).status, 200);
    const failure = await fetch(`${url}/health/ready`, { headers });
    assert.equal(failure.status, 503);
    assert.match(await failure.text(), /Dependencies unavailable/);
  } finally {
    await app.close();
  }
});
test('readiness propagates service unavailable without leaking details', async () => {
  const controller = new HealthController({
    check: async () => {
      throw new Error('secret');
    },
  } as unknown as Dependencies);
  await assert.rejects(controller.ready(), ServiceUnavailableException);
});

test('readiness requires PostGIS and every local migration even if the total appears current', async () => {
  const names = (await readdir('migrations')).filter((name) =>
    /^\d+_.+\.sql$/.test(name),
  );
  assert.ok(names.length > 1);
  const state = { version: '3', applied: [...names] };
  const db = { rows: async () => [state] } as unknown as Database;
  await checkPostgres(db);
  state.applied.push('999_future.sql');
  await checkPostgres(db);
  state.applied.shift();
  await assert.rejects(checkPostgres(db), /Database not ready/);
  state.applied = names;
  state.version = '';
  await assert.rejects(checkPostgres(db), /Database not ready/);
});

function fixtureDatabase() {
  return Object.assign(Object.create(Database.prototype), {
    pool: new ApplicationPool(),
  }) as Database;
}

test('boot warms only two clients and releases the successful one even if its peer is unavailable', async (t) => {
  const { pool } = fixtureDatabase();
  let acquired = 0;
  let released = 0;
  t.mock.method(Pool.prototype, 'connect', async () => {
    if (++acquired > 1)
      throw new Error('Connection terminated due to connection timeout');
    return {
      release() {
        released++;
      },
    };
  });
  assert.equal(acquired, 0);
  assert.equal(await pool.warmUp(), false);
  assert.equal(pool.options.min, 2);
  assert.equal(acquired, 3);
  assert.equal(released, 1);
});

test('a temporary connection failure retries acquisition, never a transaction callback', async (t) => {
  const db = fixtureDatabase();
  const calls: string[] = [];
  let attempts = 0;
  let writes = 0;
  t.mock.method(Pool.prototype, 'connect', async () => {
    if (++attempts === 1)
      throw Object.assign(new Error('offline'), { code: 'ECONNREFUSED' });
    return {
      query: async (sql: string) => {
        calls.push(sql);
      },
      release: () => calls.push('release'),
    };
  });
  const failedWrite = Object.assign(new Error('failed after BEGIN'), {
    code: 'ECONNRESET',
  });
  await assert.rejects(
    db.transaction(async () => {
      writes++;
      throw failedWrite;
    }),
    (error) => error === failedWrite,
  );
  assert.equal(attempts, 2);
  assert.equal(writes, 1);
  assert.deepEqual(calls, [
    'BEGIN',
    "SET LOCAL lock_timeout='5s'",
    'ROLLBACK',
    'release',
  ]);
});

test('pool.query may retry a cold connection but cannot replay a statement after dispatch', async (t) => {
  const db = fixtureDatabase();
  const failure = new Error('Connection terminated due to connection timeout');
  let attempts = 0,
    writes = 0,
    released = 0;
  t.mock.method(Pool.prototype, 'connect', async () => {
    if (++attempts === 1) throw failure;
    return Object.assign(new EventEmitter(), {
      query(_text: string, _values: unknown[], done: (err: Error) => void) {
        writes++;
        done(failure);
      },
      release() {
        released++;
      },
    });
  });
  await assert.rejects(
    db.rows('INSERT INTO fixture DEFAULT VALUES'),
    (error) => error === failure,
  );
  assert.deepEqual([attempts, writes, released], [2, 1, 1]);
});

test('exhausted connection attempts produce a sanitized 503 and do not start a transaction', async (t) => {
  const db = fixtureDatabase();
  let attempts = 0;
  t.mock.method(Pool.prototype, 'connect', async () => {
    attempts++;
    throw Object.assign(new Error('private connection details'), {
      code: '57P03',
    });
  });
  const unavailable = (error: unknown) =>
    error instanceof ServiceUnavailableException &&
    error.getStatus() === 503 &&
    error.message === 'Database temporarily unavailable' &&
    !JSON.stringify(error.getResponse()).includes('private');
  await assert.rejects(
    db.transaction(async () => assert.fail('unexpected write')),
    unavailable,
  );
  assert.equal(attempts, 2);
  await assert.rejects(db.rows('SELECT 1'), unavailable);
  assert.equal(attempts, 4);
});

test('unclassified errors are not converted to transient connection failures', async (t) => {
  const db = fixtureDatabase();
  const failure = new Error('unexpected driver failure');
  let attempts = 0;
  t.mock.method(Pool.prototype, 'connect', async () => {
    attempts++;
    throw failure;
  });
  await assert.rejects(db.pool.connect(), (error) => error === failure);
  assert.equal(attempts, 1);
});
