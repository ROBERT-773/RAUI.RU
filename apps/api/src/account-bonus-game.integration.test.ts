import 'reflect-metadata';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { Test } from '@nestjs/testing';
import { Pool } from 'pg';
import { AppModule } from './app.module';
import { configure } from './bootstrap';
import { hash, token } from './common/security';
import { loadConfig } from './config';
import { bonusGameResponse } from './modules/commerce/account-bonus-game-rules';
import { migrate } from './modules/database/migrate';
import { acceptFixtureDocuments } from './test-helpers/registration-acceptance';

test('bonus game is session-scoped, resistant to replays, and isolated from real promotion', async (t) => {
  const connectionString = process.env.TEST_DATABASE_URL;
  assert.ok(connectionString?.includes('/raui_test_'));
  assert.equal(connectionString, process.env.DATABASE_URL);
  assert.equal(process.env.NODE_ENV, 'test');
  const pool = new Pool({ connectionString });
  t.after(() => pool.end());
  await migrate(pool);

  async function actor() {
    const user = randomUUID();
    const session = token();
    const csrf = token();
    await pool.query(
      `INSERT INTO users(id,email,password_hash,display_name,role,email_verified_at,registration_approval_state)
       VALUES($1,$2,'test-only','Профиль для игры','agent',now(),'approved')`,
      [user, `${user}@example.test`],
    );
    await acceptFixtureDocuments(pool, user);
    await pool.query(
      `INSERT INTO sessions(user_id,token_hash,csrf_hash,expires_at)
       VALUES($1,$2,$3,now()+interval '1 hour')`,
      [user, hash(session), hash(csrf)],
    );
    return { user, session, csrf };
  }

  const first = await actor();
  const second = await actor();
  await pool.query(
    'INSERT INTO bonus_promotion_balances(user_id,balance) VALUES($1,1234)',
    [first.user],
  );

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
  const url = `${await app.getUrl()}/v1/account/bonus-game`;
  type Session = { session: string; csrf?: string };

  function request(identity?: Session, data?: unknown) {
    return fetch(url, {
      method: data === undefined ? 'GET' : 'POST',
      headers: {
        ...(identity && { cookie: `raui_session=${identity.session}` }),
        ...(identity?.csrf && { 'x-csrf-token': identity.csrf }),
        ...(data !== undefined && { 'content-type': 'application/json' }),
        ...(data !== undefined && { origin: loadConfig().WEB_ORIGIN }),
      },
      ...(data !== undefined && { body: JSON.stringify(data) }),
    });
  }

  async function play(identity: Session, data?: unknown) {
    const response = await request(identity, data);
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('cache-control'), 'private, no-store');
    return bonusGameResponse.parse(await response.json());
  }

  const checkIn = { action: 'check-in', mood: 'deal' };
  assert.equal((await request()).status, 401);
  assert.equal(
    (await request({ session: first.session }, checkIn)).status,
    403,
  );
  assert.equal(
    (await request(first, { ...checkIn, bonuses: 50000, userId: second.user }))
      .status,
    400,
  );
  assert.equal((await play(first)).bonuses, 700);
  assert.equal(
    (await pool.query('SELECT count(*)::int AS count FROM bonus_game_profiles'))
      .rows[0].count,
    0,
  );

  const elapsed: number[] = [];
  const claims = await Promise.all(
    Array.from({ length: 32 }, async () => {
      const start = performance.now();
      const result = await play(first, checkIn);
      elapsed.push(performance.now() - start);
      return result;
    }),
  );
  elapsed.sort((a, b) => a - b);
  assert.ok(
    claims.every(
      ({ bonuses, checkInDay, today }) =>
        bonuses === 750 && checkInDay === today,
    ),
  );
  t.diagnostic(
    `32 simultaneous authenticated daily requests, p95 ${Math.round(elapsed[30]!)} ms, one +50 credit`,
  );

  const spin = { action: 'spin', expectedSpinCount: 0 };
  const spins = await Promise.all(
    Array.from({ length: 8 }, () => play(first, spin)),
  );
  const settled = spins[0]!;
  assert.equal(settled.spinCount, 1);
  assert.ok(settled.lastSpin);
  assert.equal(settled.bonuses, 750 + settled.lastSpin.reward.bonuses);
  assert.equal(settled.tokens, settled.lastSpin.reward.tokens);
  assert.ok(
    spins.every(
      ({ spinCount, lastSpin }) =>
        spinCount === 1 &&
        lastSpin?.segmentIndex === settled.lastSpin?.segmentIndex,
    ),
  );

  const caseAction = {
    action: 'scenario',
    scenarioId: 'tourist',
    choiceId: 'brief',
  };
  const scenario = await play(first, caseAction);
  assert.equal(scenario.bonuses, settled.bonuses + 120);
  assert.deepEqual(await play(first, caseAction), scenario);
  const promoted = await play(first, { action: 'promote', channel: 'raui' });
  assert.equal(promoted.bonuses, scenario.bonuses - 300);
  assert.equal(promoted.promotions.raui?.requests, 6);
  assert.equal((await play(second)).bonuses, 700);
  assert.equal(
    (
      await pool.query(
        'SELECT balance FROM bonus_promotion_balances WHERE user_id=$1',
        [first.user],
      )
    ).rows[0].balance,
    1234,
  );
});
