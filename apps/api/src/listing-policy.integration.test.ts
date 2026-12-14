import 'reflect-metadata';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { Test } from '@nestjs/testing';
import { Pool } from 'pg';
import sharp from 'sharp';
import { AppModule } from './app.module';
import { configure } from './bootstrap';
import { hash, token } from './common/security';
import { migrate } from './modules/database/migrate';
import { acceptFixtureDocuments } from './test-helpers/registration-acceptance';

type Refusal = {
  code: string;
  status: string;
  message: string;
  accountBlocked: boolean;
  version: number;
};

test('publication policy commits a refusal exactly once and revokes sessions on a ban', async (t) => {
  const url = new URL(process.env.TEST_DATABASE_URL ?? '');
  assert.ok(['127.0.0.1', 'localhost'].includes(url.hostname));
  assert.match(url.pathname, /^\/raui_test_[a-z0-9_]+$/);
  assert.equal(process.env.DATABASE_URL, process.env.TEST_DATABASE_URL);
  assert.notEqual(process.env.NODE_ENV, 'production');
  const pool = new Pool({ connectionString: url.href });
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
  const base = (await app.getUrl()) + '/v1';

  async function fixture(description: string, published = false) {
    const actor = randomUUID();
    const first = token(),
      other = token();
    await pool.query(
      `INSERT INTO users(id,email,password_hash,display_name,role,email_verified_at,phone_verified_at)
       VALUES($1,$2,'fixture','Тестовый владелец','owner',now(),now())`,
      [actor, actor + '@e2e.test'],
    );
    await acceptFixtureDocuments(pool, actor);
    for (const secret of [first, other]) {
      await pool.query(
        `INSERT INTO sessions(user_id,token_hash,csrf_hash,expires_at)
         VALUES($1,$2,$3,now()+interval '1 day')`,
        [actor, hash(secret), hash(token())],
      );
    }
    const {
      rows: [listing],
    } = await pool.query<{ id: string; version: number }>(
      `WITH address AS (
         INSERT INTO addresses(formatted,locality,point)
         VALUES('Москва, Лесная улица, 4','Москва',ST_SetSRID(ST_MakePoint(37.6,55.7),4326)) RETURNING id
       ), property AS (
         INSERT INTO properties(created_by,category_code,address_id,attributes)
         SELECT $1,'apartment',id,'{"rooms":2,"area":48}'::jsonb FROM address RETURNING id
       ), source AS (
         INSERT INTO listing_sources(kind) VALUES ('direct') RETURNING id
       )
       INSERT INTO listings(property_id,source_id,seller_id,deal_type,title,price,description,terms,status,published_at)
       SELECT property.id,source.id,$1,'sale','Квартира у парка',1000000,$2,
         '{"contactMode":"messages"}',$3,$4 FROM property,source RETURNING id,version`,
      [
        actor,
        description,
        published ? 'published' : 'draft',
        published ? new Date() : null,
      ],
    );
    assert.ok(listing);
    return { actor, first, other, ...listing };
  }

  function write(
    method: 'POST' | 'PUT' | 'PATCH',
    path: string,
    secret: string,
    body: object,
    key: string = randomUUID(),
  ) {
    return fetch(base + path, {
      method,
      signal: AbortSignal.timeout(30000),
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer ' + secret,
        'Idempotency-Key': key,
        'X-Forwarded-For': '192.0.2.52',
      },
      body: JSON.stringify(body),
    });
  }

  function post(path: string, secret: string, body: object, key?: string) {
    return write('POST', path, secret, body, key);
  }

  async function refusal(response: Response) {
    assert.equal(response.status, 422, await response.clone().text());
    const decision = (await response.json()) as Refusal;
    assert.equal(decision.status, 'rejected');
    return decision;
  }

  async function events(actor: string) {
    return (
      await pool.query(
        `SELECT listing_id,category,operation,host(client_ip) AS ip,account_blocked
       FROM listing_policy_events WHERE actor_id=$1 ORDER BY id`,
        [actor],
      )
    ).rows;
  }

  async function assertAccess(actor: string, active: boolean) {
    const { rows } = await pool.query(
      `SELECT u.active,count(s.id)::int AS sessions,
       count(s.id) FILTER (WHERE s.revoked_at IS NOT NULL)::int AS revoked
       FROM users u JOIN sessions s ON s.user_id=u.id WHERE u.id=$1 GROUP BY u.id`,
      [actor],
    );
    assert.deepEqual(rows, [{ active, sessions: 2, revoked: active ? 0 : 2 }]);
  }

  await t.test(
    'preview, form autosave, draft edits and submission refuse ordinary errors without a strike',
    async () => {
      const description = 'Подробности на сайте https://example.test/flat';
      const message = 'Уберите ссылки на другие сайты.';
      const { actor, id, version, first } = await fixture(description);
      const preview = await post('/listings/content-check', first, {
        description,
      });
      assert.equal(preview.status, 200, await preview.clone().text());
      assert.deepEqual(await preview.json(), { blocked: true, message });
      async function invalid(response: Response) {
        assert.equal(response.status, 422, await response.clone().text());
        assert.deepEqual(await response.json(), {
          code: 'LISTING_TEXT_INVALID',
          message,
          accountBlocked: false,
        });
      }
      const formId = randomUUID();
      await invalid(
        await write('PUT', '/account/listing-drafts/' + formId, first, {
          version: 0,
          form: {
            step: 1,
            category: 'apartment',
            deal: 'sale',
            region: '',
            organizationId: '',
            locality: '',
            address: '',
            longitude: '',
            latitude: '',
            attributes: {},
            title: description,
            price: '',
            terms: {},
          },
        }),
      );
      assert.equal(
        (
          await pool.query('SELECT id FROM listing_form_drafts WHERE id=$1', [
            formId,
          ])
        ).rowCount,
        0,
      );
      const path = '/listings/' + id;
      await invalid(
        await write('PATCH', path, first, { version, description }),
      );
      const processing = await post(path + '/transitions', first, {
        status: 'processing',
        version,
      });
      assert.equal(processing.status, 201, await processing.clone().text());
      await invalid(
        await post(path + '/transitions', first, {
          status: 'moderation',
          version: version + 1,
        }),
      );
      assert.deepEqual(await events(actor), []);
      await assertAccess(actor, true);
    },
  );

  await t.test(
    'active edits refuse ordinary errors before saving a revision or changing a visible listing',
    async () => {
      const original = 'Большая двухкомнатная квартира у метро.';
      const { actor, id, version, first } = await fixture(original, true);
      for (const mode of ['draft', 'submit']) {
        const response = await write(
          'PATCH',
          '/listings/' + id + '/active-edit',
          first,
          {
            version,
            propertyVersion: 1,
            mode,
            description: 'Смотрите квартиру, звоните +7 (999) 123-45-67.',
          },
        );
        assert.equal(response.status, 422, await response.clone().text());
        assert.deepEqual(await response.json(), {
          code: 'LISTING_TEXT_INVALID',
          message: 'Укажите телефон только в разделе контактов.',
          accountBlocked: false,
        });
      }
      assert.deepEqual(
        (
          await pool.query(
            'SELECT status,description,version FROM listings WHERE id=$1',
            [id],
          )
        ).rows,
        [{ status: 'published', description: original, version }],
      );
      assert.equal(
        (
          await pool.query(
            'SELECT id FROM listing_active_edits WHERE listing_id=$1',
            [id],
          )
        ).rowCount,
        0,
      );
      assert.deepEqual(await events(actor), []);
      await assertAccess(actor, true);
    },
  );

  await t.test(
    'a replay cannot turn a first refusal into a second strike',
    async () => {
      const { actor, id, version, first, other } = await fixture(
        'Продаётся квартира, реклама онлайн-казино.',
      );
      const path = '/listings/' + id + '/transitions';
      async function processing(current: number) {
        const response = await post(path, first, {
          status: 'processing',
          version: current,
        });
        assert.equal(response.status, 201, await response.clone().text());
        return ((await response.json()) as { version: number }).version;
      }
      const key = randomUUID();
      const body = { status: 'moderation', version: await processing(version) };
      assert.deepEqual(await events(actor), []);
      const [one, replay] = await Promise.all([
        post(path, first, body, key).then(refusal),
        post(path, first, body, key).then(refusal),
      ]);
      assert.deepEqual(replay, one);
      assert.equal(one.code, 'PROHIBITED_CONTENT');
      assert.match(one.message, /азартные игры/i);
      assert.equal(one.accountBlocked, false);
      assert.equal(one.version, body.version + 1);
      const firstEvent = {
        listing_id: id,
        category: 'gambling',
        operation: 'submission',
        ip: '127.0.0.1',
        account_blocked: false,
      };
      assert.deepEqual(await events(actor), [firstEvent]);
      await assertAccess(actor, true);
      assert.equal((await post(path, first, body)).status, 409);
      assert.deepEqual(await events(actor), [firstEvent]);
      const second = await refusal(
        await post(path, other, {
          status: 'moderation',
          version: await processing(one.version),
        }),
      );
      assert.equal(second.accountBlocked, true);
      await assertAccess(actor, false);
      assert.deepEqual(await events(actor), [
        firstEvent,
        { ...firstEvent, account_blocked: true },
      ]);
      const { rows } = await pool.query(
        `SELECT status,version, (SELECT count(*)::int FROM moderation_cases WHERE listing_id=$1 AND state='rejected') AS refusals
        FROM listings WHERE id=$1`,
        [id],
      );
      assert.deepEqual(rows, [
        { status: 'rejected', version: second.version, refusals: 2 },
      ]);
      for (const secret of [first, other]) {
        assert.equal(
          (
            await post(path, secret, {
              version: second.version,
              status: 'processing',
            })
          ).status,
          401,
        );
      }
      assert.equal(
        (await fetch(base + '/listings/' + id + '/public')).status,
        404,
      );
    },
  );

  await t.test(
    'a confirmed signature rejects a safe test image without storing it',
    async () => {
      const { actor, id, first } = await fixture(
        'Продаётся квартира с балконом и видом на парк.',
      );
      const image = await sharp({
        create: { width: 640, height: 480, channels: 3, background: '#367aaf' },
      })
        .png()
        .toBuffer();
      await pool.query(
        `INSERT INTO prohibited_listing_images(content_sha256,category) VALUES($1,'drugs')`,
        [hash(image)],
      );
      const body = {
        listingId: id,
        filename: 'fixture.png',
        mime: 'image/png',
        base64: image.toString('base64'),
      };
      const key = randomUUID();
      const rejected = await refusal(await post('/media', first, body, key));
      assert.equal(rejected.code, 'PROHIBITED_IMAGE');
      assert.equal(rejected.accountBlocked, false);
      assert.deepEqual(
        await refusal(await post('/media', first, body, key)),
        rejected,
      );
      const firstEvent = {
        listing_id: id,
        category: 'drugs',
        operation: 'upload',
        ip: '127.0.0.1',
        account_blocked: false,
      };
      assert.deepEqual(await events(actor), [firstEvent]);
      await assertAccess(actor, true);
      const second = await refusal(await post('/media', first, body));
      assert.equal(second.code, 'PROHIBITED_IMAGE');
      assert.equal(second.accountBlocked, true);
      assert.equal(second.version, rejected.version + 1);
      await assertAccess(actor, false);
      assert.deepEqual(await events(actor), [
        firstEvent,
        { ...firstEvent, account_blocked: true },
      ]);
      assert.equal(
        (await pool.query('SELECT id FROM media WHERE listing_id=$1', [id]))
          .rowCount,
        0,
      );
    },
  );
});
