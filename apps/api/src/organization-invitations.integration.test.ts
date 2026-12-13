import 'reflect-metadata';
import { acceptFixtureDocuments } from './test-helpers/registration-acceptance';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { Test } from '@nestjs/testing';
import { Pool } from 'pg';
import { z } from 'zod';
import { AppModule } from './app.module';
import { configure } from './bootstrap';
import { hash, token } from './common/security';
import { migrate } from './modules/database/migrate';

test('membership needs targeted, current and revocable consent, including reactivation', async (t) => {
  assert.ok(process.env.TEST_DATABASE_URL?.includes('/raui_test_'));
  const pool = new Pool({ connectionString: process.env.TEST_DATABASE_URL });
  t.after(() => pool.end());
  await migrate(pool);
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
  const base = (await app.getUrl()) + '/v1';
  async function person(role: string) {
    const id = randomUUID(),
      bearer = token();
    await pool.query(
      "INSERT INTO users(id,email,display_name,role,password_hash,email_verified_at,phone_verified_at,registration_approval_state) VALUES($1,$2,$3,$3,'test',now(),now(),'approved')",
      [id, id + '@example.test', role],
    );
    await acceptFixtureDocuments(pool, id);
    await pool.query(
      "INSERT INTO sessions(user_id,token_hash,csrf_hash,expires_at) VALUES($1,$2,$3,now()+interval '1 hour')",
      [id, hash(bearer), hash(token())],
    );
    return { id, bearer };
  }
  const owner = await person('agency'),
    manager = await person('agent'),
    agent = await person('agent'),
    outsider = await person('buyer');
  const org = randomUUID();
  await pool.query(
    "INSERT INTO organizations(id,name,kind,created_by) VALUES($1,'Север','agency',$2)",
    [org, owner.id],
  );
  await pool.query(
    "INSERT INTO memberships(organization_id,user_id,role) VALUES($1,$2,'owner')",
    [org, owner.id],
  );
  const people = '/organizations/' + org + '/members',
    invites = '/organizations/' + org + '/invitations',
    inbox = '/me/organization-invitations';
  const call = (
    user: typeof owner,
    path: string,
    method = 'GET',
    body?: unknown,
  ) =>
    fetch(base + path, {
      method,
      headers: {
        Authorization: 'Bearer ' + user.bearer,
        ...(body ? { 'Content-Type': 'application/json' } : {}),
      },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
  const grant = (user: typeof owner, role = 'member', active = true) => ({
    userId: user.id,
    role,
    active,
  });
  const invite = async (
    sender: typeof owner,
    user: typeof owner,
    role = 'member',
  ) => {
    const response = await call(sender, invites, 'POST', {
      userId: user.id,
      role,
    });
    assert.equal(response.status, 201);
    return z
      .object({ id: z.uuid(), status: z.literal('pending') })
      .parse(await response.json()).id;
  };
  const decide = (
    user: typeof owner,
    id: string,
    action: 'accept' | 'decline',
  ) => call(user, inbox + '/' + id + '/' + action, 'POST');
  assert.equal((await call(owner, people, 'PATCH', grant(agent))).status, 409);
  const id = await invite(owner, agent);
  assert.equal(await invite(owner, agent), id);
  assert.equal((await call(agent, people)).status, 403);
  assert.equal((await call(agent, invites)).status, 403);
  assert.equal((await decide(outsider, id, 'accept')).status, 404);
  const visible = z.object({
    items: z.array(z.object({ id: z.uuid(), organizationName: z.string() })),
    nextCursor: z.uuid().nullable(),
  });
  assert.deepEqual(visible.parse(await (await call(agent, inbox)).json()), {
    items: [{ id, organizationName: 'Север' }],
    nextCursor: null,
  });
  assert.equal((await decide(agent, id, 'decline')).status, 201);
  assert.equal((await decide(agent, id, 'accept')).status, 409);
  const second = await invite(owner, agent);
  assert.notEqual(second, id);
  assert.equal(
    (await call(owner, invites + '/' + second + '/revoke', 'POST')).status,
    201,
  );
  assert.equal((await decide(agent, second, 'accept')).status, 409);
  const adminInvite = await invite(owner, manager, 'admin');
  assert.equal((await decide(manager, adminInvite, 'accept')).status, 201);
  assert.equal((await decide(manager, adminInvite, 'accept')).status, 201);
  assert.equal(
    (await call(manager, invites, 'POST', { userId: agent.id, role: 'admin' }))
      .status,
    403,
  );
  const formerManagerInvite = await invite(manager, agent);
  assert.equal(
    (await call(owner, people, 'PATCH', grant(manager, 'member'))).status,
    200,
  );
  assert.equal(
    (await decide(agent, formerManagerInvite, 'accept')).status,
    409,
  );
  const third = await invite(owner, agent);
  await pool.query('UPDATE users SET phone_verified_at=NULL WHERE id=$1', [
    agent.id,
  ]);
  assert.equal((await decide(agent, third, 'accept')).status, 404);
  await pool.query('UPDATE users SET phone_verified_at=now() WHERE id=$1', [
    agent.id,
  ]);
  assert.equal((await decide(agent, third, 'accept')).status, 201);
  assert.equal((await call(agent, people)).status, 200);
  assert.equal(
    (await call(owner, people, 'PATCH', grant(agent, 'member', false))).status,
    200,
  );
  assert.equal((await decide(agent, third, 'accept')).status, 201);
  assert.equal((await call(agent, people)).status, 403);
  assert.equal((await call(owner, people, 'PATCH', grant(agent))).status, 409);
  const rejoin = await invite(owner, agent);
  assert.equal((await decide(agent, rejoin, 'accept')).status, 201);
  assert.equal((await call(agent, people)).status, 200);
  const officePath = '/organizations/' + org + '/offices';
  const office = { name: 'Центральный', address: 'Тестовая улица, 5' };
  const firstOffice = await call(owner, officePath, 'PATCH', office);
  assert.equal(firstOffice.status, 200);
  const officeId = z
    .object({ id: z.uuid() })
    .parse(await firstOffice.json()).id;
  assert.equal(
    z
      .object({ id: z.uuid() })
      .parse(await (await call(owner, officePath, 'PATCH', office)).json()).id,
    officeId,
  );
  const profile = people + '/' + agent.id + '/profile';
  const card = {
    firstName: 'Ирина',
    lastName: 'Тестова',
    phone: '+7 999 000 00 00',
    email: 'work@example.test',
    officeId,
  };
  assert.equal((await call(outsider, profile, 'PATCH', card)).status, 403);
  assert.equal(
    (await call(agent, profile, 'PATCH', { ...card, lastName: '' })).status,
    400,
  );
  assert.equal(
    (await call(agent, profile, 'PATCH', { ...card, officeId: randomUUID() }))
      .status,
    404,
  );
  assert.equal((await call(agent, profile, 'PATCH', card)).status, 200);
  const updated = (await (await call(owner, people)).json()) as {
    user_id: string;
    work_email: string;
    office_id: string;
  }[];
  assert.equal(
    updated.find((m) => m.user_id === agent.id)?.work_email,
    card.email,
  );
  assert.equal(
    updated.find((m) => m.user_id === agent.id)?.office_id,
    officeId,
  );
  const desk = '/organizations/' + org + '/workspace';
  assert.equal((await call(outsider, desk)).status, 403);
  const activity = '/organizations/' + org + '/activity';
  assert.equal((await call(outsider, activity)).status, 403);
  assert.equal((await call(owner, activity + '?period=invalid')).status, 400);
  const week = await call(owner, activity);
  assert.equal(week.status, 200);
  const activityData = z
    .object({
      daily: z.array(
        z.object({
          date: z.iso.date(),
          views: z.number(),
          reveals: z.number(),
          placements: z.number(),
        }),
      ),
    })
    .parse(await week.json());
  assert.equal(activityData.daily.length, 7);
  assert.ok(
    activityData.daily.every(
      ({ views, reveals, placements }) =>
        views === 0 && reveals === 0 && placements === 0,
    ),
  );
  const stats = z
    .object({
      offices: z.array(z.object({ id: z.uuid() })),
      stats: z.object({ agents: z.number() }),
    })
    .parse(await (await call(owner, desk)).json());
  assert.equal(stats.offices.length, 1);
  assert.equal(
    stats.stats.agents,
    updated.filter(
      (m) =>
        (m.user_id === agent.id || m.user_id === manager.id) &&
        'active' in m &&
        m.active,
    ).length,
  );
  // Identical timestamps exercise the UUID tiebreaker; resolving a page anchor must not skip its successor.
  const many = await pool.query<{ id: string }>(
    `INSERT INTO organizations(name,kind,created_by) SELECT 'Отдел '||n,'agency',$1 FROM generate_series(1,28) n RETURNING id`,
    [owner.id],
  );
  await pool.query(
    "INSERT INTO memberships(organization_id,user_id,role) SELECT unnest($1::uuid[]),$2,'owner'",
    [many.rows.map((r) => r.id), owner.id],
  );
  await pool.query(
    "INSERT INTO organization_invitations(organization_id,user_id,invited_by,role) SELECT unnest($1::uuid[]),$2,$3,'member'",
    [many.rows.map((r) => r.id), agent.id, owner.id],
  );
  const first = visible.parse(await (await call(agent, inbox)).json());
  assert.equal(first.items.length, 25);
  assert.ok(first.nextCursor);
  assert.equal((await decide(agent, first.nextCursor, 'decline')).status, 201);
  const last = visible.parse(
    await (await call(agent, inbox + '?before=' + first.nextCursor)).json(),
  );
  assert.equal(last.items.length, 3);
  assert.equal(last.nextCursor, null);
  assert.equal(
    new Set([...first.items, ...last.items].map((row) => row.id)).size,
    28,
  );
  assert.deepEqual(
    visible.parse(
      await (
        await call(outsider, inbox + '?before=' + first.nextCursor)
      ).json(),
    ),
    { items: [], nextCursor: null },
  );
});
