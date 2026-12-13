import 'reflect-metadata';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Test } from '@nestjs/testing';
import { Pool } from 'pg';
import { AppModule } from './app.module';
import { configure } from './bootstrap';
import { migrate } from './modules/database/migrate';

test('public launch interest records consent and canonical contacts once without creating an account', async (t) => {
  assert.ok(process.env.TEST_DATABASE_URL?.includes('/raui_test_'));
  const pool = new Pool({ connectionString: process.env.TEST_DATABASE_URL });
  t.after(() => pool.end());
  await migrate(pool);
  const module = await Test.createTestingModule({
    imports: [AppModule],
  }).compile();
  const app = module.createNestApplication({
    bodyParser: false,
    logger: false,
  });
  t.after(() => app.close());
  configure(app);
  await app.listen(0, '127.0.0.1');
  const url = (await app.getUrl()) + '/v1/launch-interest';
  const send = (body: unknown, headers?: Record<string, string>) =>
    fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...headers },
      body: JSON.stringify(body),
    });
  const first = {
    email: '  Early@Example.TEST ',
    phone: '8 (999) 123-45-67',
    consent: true,
  };
  const canonical = {
    email: 'early@example.test',
    phone: '+79991234567',
    consent: true,
  };
  const accepted = async (response: Response) => {
    assert.equal(response.status, 201);
    assert.deepEqual(await response.json(), { accepted: true });
    assert.match(response.headers.get('cache-control') ?? '', /no-store/);
  };
  await accepted(await send(first));
  const rows = async () =>
    (
      await pool.query(
        'SELECT email,phone,consent_version,consented_at,created_at FROM launch_interest ORDER BY email,phone',
      )
    ).rows;
  const [original] = await rows();
  assert.equal(original.email, canonical.email);
  assert.equal(original.phone, canonical.phone);
  assert.equal(original.consent_version, 'launch-notice-v1');
  assert.ok(
    original.consented_at instanceof Date &&
      original.created_at instanceof Date,
  );
  await Promise.all(
    [send(canonical), send(first)].map(async (pending) =>
      accepted(await pending),
    ),
  );
  assert.deepEqual(await rows(), [original]);
  for (const invalid of [
    { ...canonical, email: 'missing-domain' },
    { ...canonical, phone: '+7123' },
    { ...canonical, phone: 'letters9991234567' },
    { ...canonical, consent: false },
    { email: canonical.email, phone: canonical.phone },
    { ...canonical, verified: true },
  ])
    assert.equal((await send(invalid)).status, 400);
  assert.deepEqual(await rows(), [original]);
  await accepted(await send({ ...canonical, email: 'other@example.test' }));
  await accepted(await send({ ...canonical, phone: '+79997654321' }));
  assert.ok(
    (await rows()).some(
      (row) => row.email === original.email && row.phone === original.phone,
    ),
  );
  assert.equal(
    (await pool.query('SELECT count(*)::int AS total FROM users')).rows[0]
      .total,
    0,
  );
  assert.equal((await rows()).length, 3);
  await accepted(
    await send(canonical, { cookie: 'raui_session=' + 'x'.repeat(43) }),
  );
  await accepted(await send({ ...canonical, phone: '+44 (20) 7946-0958' }));
  assert.ok((await rows()).some((row) => row.phone === '+442079460958'));
  assert.equal(
    (await send({ ...canonical, email: 'a'.repeat(5000) })).status,
    413,
  );
  assert.equal(
    (await send(canonical, { origin: 'https://different.example' })).status,
    403,
  );
  assert.equal((await fetch(url)).status, 404);
  const doc = (await (
    await fetch((await app.getUrl()) + '/v1/openapi.json')
  ).json()) as {
    paths: Record<
      string,
      {
        post: {
          security: unknown[];
          requestBody: {
            content: { 'application/json': { schema: { required: string[] } } };
          };
          responses: Record<string, unknown>;
        };
      }
    >;
  };
  const route = doc.paths['/v1/launch-interest']!;
  assert.deepEqual(Object.keys(route), ['post']);
  assert.deepEqual(route.post.security, []);
  assert.deepEqual(
    route.post.requestBody.content['application/json'].schema.required.sort(),
    ['consent', 'email', 'phone'],
  );
  assert.ok(route.post.responses['201'] && route.post.responses['429']);
  await pool.query(
    "UPDATE rate_limits SET count=30,reset_at=now()+interval '1 minute' WHERE key LIKE 'launch-interest:%'",
  );
  assert.equal((await send(canonical)).status, 429);
});
