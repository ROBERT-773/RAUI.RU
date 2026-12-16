import 'reflect-metadata';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { Test } from '@nestjs/testing';
import { Pool } from 'pg';
import { AppModule } from './app.module';
import { configure } from './bootstrap';
import { hash, token } from './common/security';
import { Analytics } from './modules/analytics/analytics';
import { migrate } from './modules/database/migrate';
import { prismFeedback, prismSummary } from './modules/prism/contracts';
import { acceptFixtureDocuments } from './test-helpers/registration-acceptance';
import { freshStaffBearer } from './test-helpers/staff-session';

test(
  'Prism collection, staff access and retention',
  { timeout: 90000 },
  async (t) => {
    const url = new URL(process.env.TEST_DATABASE_URL!);
    assert.match(url.pathname, /^\/raui_test_[a-f0-9]+$/);
    assert.ok(['127.0.0.1', 'localhost'].includes(url.hostname));
    assert.equal(process.env.DATABASE_URL, process.env.TEST_DATABASE_URL);
    const pool = new Pool({ connectionString: url.href });
    t.after(() => pool.end());
    await migrate(pool);
    const container = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    const app = container.createNestApplication({
      logger: false,
      bodyParser: false,
    });
    configure(app);
    await app.listen(0, '127.0.0.1');
    t.after(() => app.close());
    const base = (await app.getUrl()) + '/v1/';
    const settings = 'admin/prism',
      events = 'prism/events',
      feedback = 'prism/feedback',
      config = 'prism/config';
    const auth = (secret: string) => ({ authorization: 'Bearer ' + secret });
    const call = async (
      path: string,
      body?: unknown,
      headers: Record<string, string> = {},
    ) => {
      const response = await fetch(base + path, {
        method: body === undefined ? 'GET' : path === settings ? 'PUT' : 'POST',
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        headers: { 'content-type': 'application/json', ...headers },
        signal: AbortSignal.timeout(10000),
      });
      assert.match(response.headers.get('cache-control') ?? '', /no-store/);
      return response;
    };
    const submit = async (
      path: string,
      body: unknown,
      accepted = true,
      headers?: Record<string, string>,
    ) => {
      const response = await call(path, body, headers);
      assert.equal(response.status, 202);
      assert.deepEqual(await response.json(), { accepted });
    };
    const sessionId = randomUUID();
    const ask = (kind: string, topic?: string) => ({
      kind,
      topic,
      sessionId,
      eventId: randomUUID(),
    });
    const initial = ask('open');
    const vote = { answerId: randomUUID(), helpful: true, topic: 'account' };
    const comment = 'Подсказка работает';
    await t.test(
      'public requests ignore cookies and store only scoped digests, no IP rate keys',
      async () => {
        const cookies = {
          cookie: 'raui_session=' + token(),
          referer: 'https://example.test/guest',
        };
        assert.deepEqual(
          await (await call(config, undefined, cookies)).json(),
          { enabled: true },
        );
        const before = await pool.query('SELECT count(*) FROM rate_limits');
        await Promise.all([
          submit(events, initial, true, cookies),
          submit(
            events,
            { ...initial, eventId: initial.eventId.toUpperCase() },
            true,
            auth(token()),
          ),
        ]);
        await submit(feedback, vote, true, cookies);
        assert.deepEqual(
          (await pool.query('SELECT count(*) FROM rate_limits')).rows,
          before.rows,
        );
        const getRow = async (table: string) => {
          const rows = await pool.query('SELECT * FROM ' + table);
          assert.equal(rows.rowCount, 1);
          return rows.rows[0];
        };
        const event = await getRow('prism_events'),
          rating = await getRow('prism_feedback');
        assert.deepEqual(Object.keys(event).sort(), [
          'event_digest',
          'kind',
          'occurred_at',
          'session_digest',
          'topic',
        ]);
        assert.deepEqual(Object.keys(rating).sort(), [
          'answer_digest',
          'comment',
          'helpful',
          'received_at',
          'topic',
        ]);
        assert.equal(event.event_digest.length, 32);
        assert.equal(event.session_digest.length, 32);
        assert.equal(rating.answer_digest.length, 32);
        assert.equal(rating.comment, null);
      },
    );
    async function createUser(role: 'buyer' | 'admin') {
      const id = randomUUID();
      await pool.query(
        "INSERT INTO users(id,email,password_hash,display_name,role,email_verified_at,phone_verified_at,contact_mode) VALUES($1,$2,'fixture','Test',$3,now(),now(),'messages')",
        [id, id + '@example.test', role],
      );
      await acceptFixtureDocuments(pool, id);
      return id;
    }
    const adminId = await createUser('admin'),
      moderatorId = await createUser('buyer');
    await pool.query(
      "INSERT INTO staff_permission_grants(user_id,permission,granted_by) VALUES($1,'moderation.read',$2)",
      [moderatorId, adminId],
    );
    const admin = auth(await freshStaffBearer(pool, adminId));
    const moderator = auth(await freshStaffBearer(pool, moderatorId));
    const regular = token();
    await pool.query(
      "INSERT INTO sessions(user_id,token_hash,csrf_hash,expires_at) VALUES($1,$2,$3,now()+interval '1 hour')",
      [adminId, hash(regular), hash(token())],
    );
    const summary = async () =>
      prismSummary.parse(await (await call(settings, undefined, admin)).json());
    await t.test(
      'server rollout lock overrides a persisted on switch and ignores votes and events',
      async () => {
        const previous = process.env.PRISM_ROLLOUT_ENABLED;
        process.env.PRISM_ROLLOUT_ENABLED = 'false';
        const locked = await Test.createTestingModule({
          imports: [AppModule],
        }).compile();
        const other = locked.createNestApplication({
          logger: false,
          bodyParser: false,
        });
        try {
          configure(other);
          await other.listen(0, '127.0.0.1');
          const lockedUrl = (await other.getUrl()) + '/v1/';
          const request = (path: string, method: string, body?: unknown) =>
            fetch(lockedUrl + path, {
              method,
              headers: {
                'content-type': 'application/json',
                ...(path === settings ? admin : {}),
              },
              ...(body === undefined ? {} : { body: JSON.stringify(body) }),
            });
          assert.deepEqual(await (await request(config, 'GET')).json(), {
            enabled: false,
          });
          const previousSummary = await summary();
          assert.equal(previousSummary.enabled, true);
          const disabled = prismSummary.parse(
            await (await request(settings, 'GET')).json(),
          );
          assert.deepEqual(disabled, {
            ...previousSummary,
            enabled: false,
            rolloutLocked: true,
          });
          assert.equal(
            (await request(settings, 'PUT', { enabled: true })).status,
            409,
          );
          for (const [path, body] of [
            [events, ask('open')],
            [feedback, { ...vote, answerId: randomUUID() }],
          ] as const) {
            const response = await request(path, 'POST', body);
            assert.equal(response.status, 202);
            assert.deepEqual(await response.json(), { accepted: false });
          }
          assert.deepEqual(await summary(), previousSummary);
        } finally {
          if (previous === undefined) delete process.env.PRISM_ROLLOUT_ENABLED;
          else process.env.PRISM_ROLLOUT_ENABLED = previous;
          await other.close();
        }
      },
    );
    await t.test(
      'only staff administrator can read or change, same-site CSRF required for cookie writes',
      async () => {
        for (const body of [undefined, { enabled: false }]) {
          assert.equal((await call(settings, body)).status, 401);
          assert.equal((await call(settings, body, moderator)).status, 403);
          assert.equal((await call(settings, body, auth(regular))).status, 403);
        }
        const cookie = token(),
          csrf = token();
        await pool.query(
          "INSERT INTO sessions(user_id,token_hash,csrf_hash,expires_at) VALUES($1,$2,$3,now()+interval '1 hour')",
          [adminId, 'staff:v1:' + hash(cookie), hash(csrf)],
        );
        const headers = {
          cookie: 'raui_session=' + cookie,
          origin: process.env.WEB_ORIGIN!,
        };
        assert.equal(
          (await call(settings, { enabled: false }, headers)).status,
          403,
        );
        assert.equal(
          (
            await call(
              settings,
              { enabled: true },
              { ...headers, 'x-csrf-token': csrf },
            )
          ).status,
          200,
        );
        for (const body of [
          { enabled: 'false' },
          { enabled: true, actorId: adminId },
          {},
        ])
          assert.equal((await call(settings, body, admin)).status, 400);
      },
    );
    await t.test(
      'strict events, UUID v4, body size, origin and private fields',
      async () => {
        for (const body of [
          { ...initial, sessionId: 'invalid' },
          { ...initial, eventId: '11111111-1234-1212-8124-111111111111' },
          { ...initial, kind: 'email' },
          { ...initial, topic: 'search' },
          { ...initial, question: 'private' },
          { ...initial, userId: adminId },
          ask('quick', 'other'),
        ])
          assert.equal((await call(events, body)).status, 400);
        assert.equal(
          (await call(events, ask('quick'), { origin: 'https://example.test' }))
            .status,
          403,
        );
        assert.equal(
          (await call(events, { text: 'a'.repeat(3000) })).status,
          413,
        );
        for (const body of [
          { ...vote, sessionId },
          { ...vote, helpful: 1 },
          { ...vote, topic: 'bad' },
          { ...vote, comment: ' ' },
          { ...vote, comment: 'code: ABCDEF' },
          { ...vote, comment: 'Мой ПарОль abc' },
          { ...vote, comment: 'SMS abc' },
          { ...vote, comment: 'a@example.test' },
        ])
          assert.equal((await call(feedback, body)).status, 400);
        for (const text of [
          'https://example.test',
          'www.example.ru',
          'ссылка пример.рф',
          'контакт @name',
          'номер +7 (000) 000-00-00',
          'код 123 456',
          'код １２３４',
          'Код доступа ab',
          'смс abc',
          'ПИН abc',
          'паролем abc',
          'password abc',
          'passcode abc',
          'ＯＴＰ abc',
          'PIN abc',
          'token abc',
          'токен abc',
          'номер 12 34',
          'номер １２３４',
          'текст\u0000',
          'x'.repeat(201),
        ])
          assert.equal(
            prismFeedback.safeParse({ ...vote, comment: text }).success,
            false,
          );
        assert.ok(
          prismFeedback.safeParse({ ...vote, comment: 'я'.repeat(200) })
            .success,
        );
        assert.ok(
          prismFeedback.safeParse({
            ...vote,
            comment: 'Объяснение на 100 баллов',
          }).success,
        );
      },
    );
    await t.test(
      'a retry counts once, one optional comment cannot replace a vote or another comment',
      async () => {
        await submit(feedback, vote);
        const extra = { ...vote, comment: ' ' + comment + ' ' };
        await Promise.all([submit(feedback, extra), submit(feedback, extra)]);
        await submit(feedback, vote);
        for (const body of [
          { ...vote, topic: 'search' },
          { ...vote, helpful: false },
          { ...vote, comment: 'Другое мнение' },
        ])
          assert.equal((await call(feedback, body)).status, 409);
        await submit(feedback, {
          answerId: randomUUID(),
          helpful: false,
          topic: 'support',
        });
        assert.deepEqual((await summary()).comments, [
          { comment, helpful: true, topic: 'account' },
        ]);
      },
    );
    await t.test(
      'statistics use unique sessions and topics only for questions and quick actions',
      async () => {
        for (const event of [
          ask('quick', 'search'),
          ask('question', 'search'),
          ask('question'),
          ask('close'),
          ask('reopen'),
          ask('support'),
          ask('support'),
          { ...ask('open'), sessionId: randomUUID() },
        ])
          await submit(events, event);
        assert.deepEqual(await summary(), {
          enabled: true,
          sessions: 2,
          helpful: 1,
          unhelpful: 1,
          supportSessions: 1,
          topics: [
            { topic: 'search', count: 2 },
            { topic: 'unknown', count: 1 },
          ],
          events: {
            open: 2,
            reopen: 1,
            close: 1,
            question: 2,
            quick: 1,
            support: 2,
          },
          comments: [{ comment, topic: 'account', helpful: true }],
        });
      },
    );
    const change = async (enabled: boolean) => {
      const response = await call(settings, { enabled }, admin);
      assert.equal(response.status, 200);
      assert.deepEqual(await response.json(), { enabled });
      assert.deepEqual(await (await call(config)).json(), { enabled });
    };
    await t.test(
      'disabled flag persists, suppresses new events and comments and audits only changes',
      async () => {
        const before = await summary();
        await change(false);
        await change(false);
        await submit(events, ask('question', 'account'), false);
        await submit(
          feedback,
          { ...vote, answerId: randomUUID(), comment },
          false,
        );
        assert.deepEqual(await summary(), { ...before, enabled: false });
        await change(true);
        assert.deepEqual(await summary(), before);
        const audit = await pool.query(
          "SELECT actor_id,data FROM audit_events WHERE action='prism.enabled.changed' ORDER BY id",
        );
        assert.deepEqual(
          audit.rows,
          [false, true].map((enabled) => ({
            actor_id: adminId,
            data: { previous: !enabled, enabled },
          })),
        );
      },
    );
    await t.test(
      'limit recent comments, exclude expired facts and prune even while disabled',
      async () => {
        await pool.query(
          "INSERT INTO prism_feedback(answer_digest,topic,helpful,comment) SELECT sha256(i::text::bytea),'browse',true,'Отзыв' FROM generate_series(1,21) i",
        );
        assert.equal((await summary()).comments.length, 20);
        await pool.query(
          "UPDATE prism_events SET occurred_at=now()-interval '31 days'",
        );
        await pool.query(
          "UPDATE prism_feedback SET received_at=now()-interval '31 days'",
        );
        const empty = await summary();
        assert.equal(empty.sessions, 0);
        assert.equal(empty.helpful + empty.unhelpful, 0);
        assert.deepEqual(empty.topics, []);
        assert.deepEqual(empty.comments, []);
        await change(false);
        await app.get(Analytics).prune();
        for (const table of ['prism_events', 'prism_feedback'])
          assert.equal(
            (await pool.query('SELECT 1 FROM ' + table)).rowCount,
            0,
          );
        await change(true);
      },
    );
    await t.test(
      'anonymous feedback is throttled independently and does not create IP keys',
      async () => {
        const before = await pool.query('SELECT count(*) FROM rate_limits');
        // Check the per-minute limit independently of the size of the SQL pool.
        let throttled = false;
        for (let i = 0; i < 31; i++) {
          const response = await call(feedback, vote);
          await response.body?.cancel();
          if (response.status === 429) {
            assert.ok(Number(response.headers.get('retry-after')) > 0);
            throttled = true;
          } else assert.equal(response.status, 202);
        }
        assert.ok(throttled);
        assert.deepEqual(
          (await pool.query('SELECT count(*) FROM rate_limits')).rows,
          before.rows,
        );
        await submit(events, ask('open'));
      },
    );
  },
);
