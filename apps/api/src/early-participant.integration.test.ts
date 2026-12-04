import 'reflect-metadata';
import { acceptFixtureDocuments } from './test-helpers/registration-acceptance';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { randomBytes, randomUUID } from 'node:crypto';
import { execFile } from 'node:child_process';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { Test } from '@nestjs/testing';
import { Pool } from 'pg';
import { AppModule } from './app.module';
import { configure } from './bootstrap';
import { hash, token } from './common/security';
import { migrate } from './modules/database/migrate';
import { importParticipants } from './modules/product/import-early-participants';

test('private prelaunch export grants both rights once to the account that verified the same contact pair', async (t) => {
  assert.match(
    new URL(process.env.TEST_DATABASE_URL!).pathname,
    /^\/raui_test_[a-f0-9]{16}$/,
  );
  const pool = new Pool({ connectionString: process.env.TEST_DATABASE_URL });
  t.after(() => pool.end());
  const before = '2026-01-11T00:00:00Z',
    registered = '2026-01-10T00:00:00Z';
  const first = {
    email: 'first@example.test',
    phone: '+79990000001',
    consented_at: registered,
    created_at: registered,
    consent_version: 'launch-notice-v1',
  };
  const later = {
    ...first,
    email: 'later@example.test',
    created_at: before,
    consented_at: before,
  };
  const source = (...rows: unknown[]) => rows.map((row) => JSON.stringify(row));
  const old = process.env.EARLY_PARTICIPANT_HMAC_KEY_V1;
  const key = randomBytes(32).toString('hex');
  process.env.EARLY_PARTICIPANT_HMAC_KEY_V1 = key;
  t.after(() => {
    if (old === undefined) delete process.env.EARLY_PARTICIPANT_HMAC_KEY_V1;
    else process.env.EARLY_PARTICIPANT_HMAC_KEY_V1 = old;
  });
  await migrate(pool);
  await assert.rejects(
    importParticipants(
      pool,
      source(first, { ...first, email: 'invalid' }),
      before,
    ),
    /строке 2/,
  );
  assert.equal(
    (await pool.query('SELECT count(*)::int AS n FROM early_participants'))
      .rows[0].n,
    0,
  );
  assert.deepEqual(
    await importParticipants(pool, source(first, first, later), before),
    { inserted: 1, duplicates: 1, afterCutoff: 1 },
  );
  assert.deepEqual(await importParticipants(pool, source(first), before), {
    inserted: 0,
    duplicates: 1,
    afterCutoff: 0,
  });
  const syntheticDir = await mkdtemp(join(tmpdir(), 'raui-benefit-test-'));
  t.after(() => rm(syntheticDir, { recursive: true, force: true }));
  const syntheticFile = join(syntheticDir, 'fixture.jsonl');
  await writeFile(syntheticFile, JSON.stringify(first) + '\n');
  const cli = await promisify(execFile)(
    process.execPath,
    [
      join(__dirname, 'modules/product/import-early-participants.js'),
      syntheticFile,
      '--before',
      before,
    ],
    { timeout: 10000 },
  );
  assert.deepEqual(JSON.parse(cli.stdout), {
    inserted: 0,
    duplicates: 1,
    afterCutoff: 0,
  });
  assert.equal(cli.stderr, '');
  const app = (
    await Test.createTestingModule({ imports: [AppModule] }).compile()
  ).createNestApplication({ bodyParser: false, logger: false });
  configure(app);
  await app.listen(0, '127.0.0.1');
  t.after(() => app.close());
  const base = (await app.getUrl()) + '/v1',
    secret = token(),
    id = randomUUID();
  await pool.query(
    "INSERT INTO users(id,email,phone,password_hash,display_name,role,email_verified_at,registration_approval_state) VALUES($1,$2,$3,'fixture','Fixture','agent',now(),'approved')",
    [id, first.email, first.phone],
  );
  await acceptFixtureDocuments(pool, id);
  await pool.query(
    "INSERT INTO sessions(user_id,token_hash,csrf_hash,expires_at) VALUES($1,$2,$3,now()+interval '1 day')",
    [id, hash(secret), hash(token())],
  );
  const endpoint = base + '/account/early-participant';
  const access = (method = 'GET', body?: unknown) =>
    fetch(endpoint, {
      method,
      headers: {
        Authorization: 'Bearer ' + secret,
        ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
  const status = async (method = 'GET') => {
    const res = await access(method);
    assert.equal(res.status, 200);
    return ((await res.json()) as { status: string }).status;
  };
  assert.equal((await fetch(endpoint)).status, 401);
  assert.equal(await status('POST'), 'none');
  await pool.query(
    "UPDATE users SET phone_verified_at=now(),phone='+79990000002' WHERE id=$1",
    [id],
  );
  const publicOnly = await fetch(base + '/launch-interest', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      email: first.email,
      phone: '+79990000002',
      consent: true,
    }),
  });
  assert.equal(publicOnly.status, 201);
  assert.equal(await status(), 'none');
  await pool.query('UPDATE users SET phone=$2 WHERE id=$1', [id, first.phone]);
  assert.equal(await status(), 'available');
  assert.equal((await access('POST', { userId: randomUUID() })).status, 400);
  assert.deepEqual(await Promise.all([status('POST'), status('POST')]), [
    'confirmed',
    'confirmed',
  ]);
  await pool.query(
    "UPDATE users SET phone='+79990000003',phone_verified_at=NULL WHERE id=$1",
    [id],
  );
  assert.equal(await status(), 'confirmed');
  assert.equal(
    (
      await pool.query(
        "SELECT count(*)::int AS n FROM audit_events WHERE action='launch.benefits.claimed' AND entity_id=$1",
        [id],
      )
    ).rows[0].n,
    1,
  );
  const [row] = (await pool.query('SELECT * FROM early_participants')).rows;
  assert.equal(row.claimed_user_id, id);
  assert.ok(row.claimed_at);
  assert.ok(
    !JSON.stringify(row).includes(first.email) &&
      !JSON.stringify(row).includes(first.phone),
  );
  // Changing contacts preserves the original grant. A new account cannot inherit it by acquiring the old pair.
  await pool.query("UPDATE users SET email='former@example.test' WHERE id=$1", [
    id,
  ]);
  const nextId = randomUUID(),
    nextSecret = token();
  await pool.query(
    "INSERT INTO users(id,email,phone,password_hash,display_name,role,email_verified_at,phone_verified_at,registration_approval_state) VALUES($1,$2,$3,'fixture','Next','buyer',now(),now(),'approved')",
    [nextId, first.email, first.phone],
  );
  await acceptFixtureDocuments(pool, nextId);
  await pool.query(
    "INSERT INTO sessions(user_id,token_hash,csrf_hash,expires_at) VALUES($1,$2,$3,now()+interval '1 day')",
    [nextId, hash(nextSecret), hash(token())],
  );
  const nextClaim = await fetch(endpoint, {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + nextSecret },
  });
  assert.equal(nextClaim.status, 200);
  assert.deepEqual(await nextClaim.json(), { status: 'none' });
  process.env.EARLY_PARTICIPANT_HMAC_KEY_V1 = randomBytes(32).toString('hex');
  await assert.rejects(importParticipants(pool, source(first), before), /Ключ/);
  assert.equal(await status(), 'confirmed');
});
