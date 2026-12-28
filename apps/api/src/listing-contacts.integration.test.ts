import 'reflect-metadata';
import { acceptFixtureDocuments } from './test-helpers/registration-acceptance';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { Pool } from 'pg';
import { Test } from '@nestjs/testing';
import { AppModule } from './app.module';
import { configure } from './bootstrap';
import { hash, token } from './common/security';
import { staffBearerHash } from './test-helpers/staff-session';
import { migrate } from './modules/database/migrate';
type Settings = {
  canEdit: boolean;
  publicationContactReady?: boolean;
  mode: string;
  phones: { id: string; phone: string }[];
  selectedPhoneIds: string[];
};

test('listing selection, visibility, and inquiries follow the seller contact preferences', async (t) => {
  assert.ok(process.env.TEST_DATABASE_URL?.includes('/raui_test_'));
  const pool = new Pool({ connectionString: process.env.TEST_DATABASE_URL });
  await migrate(pool);
  const module = await Test.createTestingModule({
    imports: [AppModule],
  }).compile();
  const app = module.createNestApplication({
    bodyParser: false,
    logger: false,
  });
  configure(app);
  try {
    await app.listen(0, '127.0.0.1');
    const base = (await app.getUrl()) + '/v1';
    async function account(role: string, phone: string) {
      const id = randomUUID(),
        secret = token();
      await pool.query(
        "INSERT INTO users(id,email,password_hash,display_name,role,phone,email_verified_at,phone_verified_at,contact_mode,registration_approval_state) VALUES($1,$2,'fixture','Test',$3,$4,now(),now(),'messages','approved')",
        [id, id + '@example.test', role, phone],
      );
      await acceptFixtureDocuments(pool, id);
      await pool.query(
        "INSERT INTO sessions(user_id,token_hash,csrf_hash,expires_at) VALUES($1,$2,$3,now()+interval '1 day')",
        [
          id,
          role === 'admin' ? staffBearerHash(secret) : hash(secret),
          hash(token()),
        ],
      );
      return { id, secret };
    }
    const seller = await account('agent', '+79990000001'),
      coworker = await account('agent', '+79990000002'),
      buyer = await account('buyer', '+79990000003');
    const call = (
      path: string,
      secret?: string,
      method = 'GET',
      body?: unknown,
      key: string | null = randomUUID(),
    ) =>
      fetch(base + path, {
        method,
        headers: {
          'Content-Type': 'application/json',
          ...(key === null ? {} : { 'Idempotency-Key': key }),
          ...(secret ? { Authorization: 'Bearer ' + secret } : {}),
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      });
    const listing = randomUUID(),
      org = randomUUID(),
      prop = randomUUID(),
      addr = randomUUID(),
      src = randomUUID();
    await pool.query(
      "INSERT INTO organizations(id,name,kind,created_by) VALUES($1,'Test','agency',$2)",
      [org, seller.id],
    );
    await pool.query(
      "INSERT INTO memberships(organization_id,user_id,role) VALUES($1,$2,'owner'),($1,$3,'admin')",
      [org, seller.id, coworker.id],
    );
    await pool.query(
      "INSERT INTO addresses(id,formatted,locality,point) VALUES($1,'Test','Москва',ST_SetSRID(ST_MakePoint(37.6,55.7),4326))",
      [addr],
    );
    await pool.query(
      `INSERT INTO properties(id,created_by,organization_id,category_code,address_id,attributes) VALUES($1,$2,$3,'apartment',$4,'{"area":55,"kitchen_area":10}')`,
      [prop, seller.id, org, addr],
    );
    await pool.query(
      "INSERT INTO listing_sources(id,kind,organization_id) VALUES($1,'agency',$2)",
      [src, org],
    );
    await pool.query(
      "INSERT INTO listings(id,property_id,source_id,seller_id,organization_id,deal_type,title,price,status,description) VALUES($1,$2,$3,$4,$5,'sale','Test property',100000,'published','Valid listing description')",
      [listing, prop, src, seller.id, org],
    );
    const path = '/listings/' + listing,
      settings = path + '/contact-settings';
    const asPublic = async () => {
      const r = await call(path + '/public/contact');
      assert.equal(r.status, 200);
      assert.match(r.headers.get('cache-control') ?? '', /no-store/);
      return r.json();
    };
    assert.deepEqual(await asPublic(), { messagesAllowed: true, phones: [] });
    const get = async (secret: string) => {
      const r = await call(settings, secret);
      assert.equal(r.status, 200);
      return (await r.json()) as Settings;
    };
    const ownLogin = (await get(seller.secret)).phones[0]!;
    const newContact = await call(
      '/account/contact-phones',
      seller.secret,
      'POST',
      { phone: '+79990000004' },
    );
    assert.equal(newContact.status, 201);
    const saved = (await newContact.json()) as {
      phones: { id: string; phone: string; verified: boolean }[];
    };
    const extra = saved.phones.find((item) => item.phone === '+79990000004')!;
    assert.equal(extra.verified, false);
    const addon = { id: extra.id, phone: extra.phone };
    const {
      rows: [foreign],
    } = await pool.query(
      'SELECT id FROM seller_contact_phones WHERE user_id=$1',
      [coworker.id],
    );
    const put = (secret: string, phoneIds: string[]) =>
      call(settings, secret, 'PUT', { phoneIds });
    assert.deepEqual(await get(coworker.secret), {
      canEdit: false,
      mode: 'messages',
      phones: [],
      selectedPhoneIds: [],
    });
    assert.equal((await call(settings, buyer.secret)).status, 403);
    assert.equal((await put(coworker.secret, [addon.id])).status, 403);
    assert.equal((await put(seller.secret, [foreign.id])).status, 400);
    assert.equal((await put(seller.secret, [addon.id, addon.id])).status, 400);
    const selected = [addon.id, ownLogin.id];
    assert.deepEqual(
      ((await (await put(seller.secret, selected)).json()) as Settings)
        .selectedPhoneIds,
      selected,
    );
    assert.deepEqual(await asPublic(), { messagesAllowed: true, phones: [] });
    await pool.query("UPDATE users SET contact_mode='calls' WHERE id=$1", [
      seller.id,
    ]);
    assert.deepEqual(await asPublic(), {
      messagesAllowed: false,
      phones: [addon.phone, ownLogin.phone],
    });
    const response = await call(path + '/public');
    assert.equal(response.status, 200);
    assert.match(response.headers.get('cache-control') ?? '', /no-store/);
    assert.deepEqual(
      ((await response.json()) as { contact: unknown }).contact,
      await asPublic(),
    );
    assert.deepEqual(await get(coworker.secret), {
      canEdit: false,
      mode: 'calls',
      phones: [addon, ownLogin],
      selectedPhoneIds: selected,
    });
    assert.equal(
      (
        await call('/account/inquiries/' + listing, buyer.secret, 'POST', {
          body: 'Интересует квартира',
        })
      ).status,
      403,
    );
    assert.equal(
      (
        await pool.query('SELECT id FROM inquiry_threads WHERE listing_id=$1', [
          listing,
        ])
      ).rowCount,
      0,
    );
    assert.equal((await put(seller.secret, [])).status, 400);
    assert.equal((await put(seller.secret, [addon.id])).status, 200);
    const lostReply = await call(settings, seller.secret, 'PUT', {
      phoneIds: [addon.id],
      expectedPhoneIds: selected,
    });
    assert.equal(lostReply.status, 200);
    const stale = await call(settings, seller.secret, 'PUT', {
      phoneIds: [ownLogin.id],
      expectedPhoneIds: selected,
    });
    assert.equal(stale.status, 409);
    assert.equal(
      ((await stale.json()) as { code: string }).code,
      'LISTING_CONTACT_SELECTION_CHANGED',
    );
    assert.deepEqual(await asPublic(), {
      messagesAllowed: false,
      phones: [addon.phone],
    });
    assert.equal((await get(seller.secret)).phones.length, 2);
    await pool.query("UPDATE users SET contact_mode='both' WHERE id=$1", [
      seller.id,
    ]);
    const key = randomUUID();
    const inquire = (
      body = 'Интересует квартира',
      attempt: string | null = key,
    ) =>
      call(
        '/account/inquiries/' + listing,
        buyer.secret,
        'POST',
        { body },
        attempt,
      );
    const [opened, replay] = await Promise.all([inquire(), inquire()]);
    assert.equal(opened.status, 201);
    assert.equal(replay.status, 201);
    const first = (await opened.json()) as {
      threadId: string;
      message: { id: string };
    };
    const { threadId } = first;
    assert.deepEqual(await replay.json(), first);
    await t.test(
      'incoming threads isolate each seller and paginate only their inquiries',
      async () => {
        const threads = '/account/threads';
        const incoming = threads + '?direction=incoming';
        async function page(path: string, secret: string) {
          const response = await call(path, secret);
          assert.equal(response.status, 200);
          return (await response.json()) as {
            items: {
              id: string;
              listing_id: string;
              listing_title?: string | null;
              counterpart_name: string;
              counterpart_role: 'buyer' | 'seller';
              last_message_at: string;
              last_message_preview: string | null;
            }[];
            cursor: string | null;
          };
        }
        const second = await call(
          '/account/inquiries/' + listing,
          coworker.secret,
          'POST',
          { body: 'Когда можно посмотреть квартиру?' },
        );
        assert.equal(second.status, 201);
        const secondId = ((await second.json()) as { threadId: string })
          .threadId;
        await pool.query(
          "UPDATE inquiry_threads SET created_at=now()+interval '1 minute' WHERE id=$1",
          [secondId],
        );
        const theirListing = randomUUID();
        await pool.query(
          `INSERT INTO listings(id,property_id,source_id,seller_id,organization_id,deal_type,title,price,status,description)
         VALUES($1,$2,$3,$4,$5,'long_rent','Другое объявление',25000,'published','An additional rental listing')`,
          [theirListing, prop, src, coworker.id, org],
        );
        const outbound = await call(
          '/account/inquiries/' + theirListing,
          seller.secret,
          'POST',
          { body: 'Уточните условия аренды.' },
        );
        assert.equal(outbound.status, 201);
        const outboundId = ((await outbound.json()) as { threadId: string })
          .threadId;
        const all = await page(threads, seller.secret);
        assert.deepEqual(
          all.items.map(({ id }) => id).sort(),
          [threadId, secondId, outboundId].sort(),
        );
        assert.equal(
          all.items.find(({ id }) => id === threadId)?.listing_title,
          'Test property',
        );
        assert.equal(
          all.items.find(({ id }) => id === outboundId)?.counterpart_role,
          'seller',
        );
        assert.equal(
          all.items.find(({ id }) => id === outboundId)?.last_message_preview,
          'Уточните условия аренды.',
        );
        const firstPage = await page(incoming + '&limit=1', seller.secret);
        assert.equal(firstPage.items.length, 1);
        assert.equal(firstPage.cursor, firstPage.items[0]!.id);
        const secondPage = await page(
          incoming + '&limit=2&after=' + firstPage.cursor,
          seller.secret,
        );
        assert.equal(secondPage.cursor, null);
        const inquiries = [...firstPage.items, ...secondPage.items];
        assert.deepEqual(
          inquiries.map(({ id }) => id),
          [secondId, threadId],
        );
        for (const row of inquiries) {
          assert.equal(row.listing_id, listing);
          assert.equal(row.listing_title, 'Test property');
          assert.equal(row.counterpart_name, 'Test');
          assert.equal(row.counterpart_role, 'buyer');
          assert.ok(!Number.isNaN(Date.parse(row.last_message_at)));
        }
        assert.deepEqual(await page(incoming, buyer.secret), {
          items: [],
          cursor: null,
        });
        assert.deepEqual(
          (await page(incoming, coworker.secret)).items.map(({ id }) => id),
          [outboundId],
        );
        assert.deepEqual(
          await page(incoming + '&after=' + outboundId, seller.secret),
          { items: [], cursor: null },
        );
        assert.equal((await call(incoming)).status, 401);
        assert.equal(
          (await call(threads + '?direction=other', seller.secret)).status,
          400,
        );
        await pool.query(
          'UPDATE memberships SET active=false WHERE organization_id=$1 AND user_id=$2',
          [org, seller.id],
        );
        try {
          const hidden = await page(incoming, seller.secret);
          assert.deepEqual(
            hidden.items.map(({ listing_title }) => listing_title),
            [null, null],
          );
        } finally {
          await pool.query(
            'UPDATE memberships SET active=true WHERE organization_id=$1 AND user_id=$2',
            [org, seller.id],
          );
        }
      },
    );
    assert.equal(
      (
        await pool.query('SELECT id FROM inquiry_messages WHERE thread_id=$1', [
          threadId,
        ])
      ).rowCount,
      1,
    );
    assert.equal(
      (
        await pool.query('SELECT id FROM notifications WHERE thread_id=$1', [
          threadId,
        ])
      ).rowCount,
      1,
    );
    const stored = (
      await pool.query(
        'SELECT response FROM idempotency_records WHERE actor_id=$1 AND key=$2',
        [buyer.id, key],
      )
    ).rows[0]!;
    assert.deepEqual(Object.keys(stored.response).sort(), [
      'createdAt',
      'messageId',
      'threadId',
    ]);
    assert.equal((await inquire('Другой текст')).status, 409);
    const legacy = await inquire('Новое сообщение без ключа', null);
    assert.equal(legacy.status, 201);
    assert.notEqual(
      ((await legacy.json()) as typeof first).message.id,
      first.message.id,
    );
    await pool.query("UPDATE users SET contact_mode='calls' WHERE id=$1", [
      seller.id,
    ]);
    assert.equal((await inquire()).status, 403);
    await t.test(
      'replies can replay once without a second message or notification',
      async () => {
        const path = '/account/threads/' + threadId + '/messages';
        const replyKey = 'stable-reply-attempt';
        const reply = (body: string, secret = buyer.secret) =>
          call(path, secret, 'POST', { body }, replyKey);
        const body = 'Хочу договориться о просмотре';
        const before = await pool.query(
          'SELECT count(*)::int AS count FROM notifications WHERE thread_id=$1',
          [threadId],
        );
        const [sent, replay] = await Promise.all([reply(body), reply(body)]);
        assert.equal(sent.status, 201);
        assert.equal(replay.status, 201);
        assert.deepEqual(await sent.json(), await replay.json());
        assert.equal((await reply('Другой ответ')).status, 409);
        assert.equal((await reply(body, coworker.secret)).status, 404);
        const after = await pool.query(
          `SELECT (SELECT count(*)::int FROM inquiry_messages WHERE thread_id=$1 AND body=$2) AS messages,
                (SELECT count(*)::int FROM notifications WHERE thread_id=$1) AS notifications`,
          [threadId, body],
        );
        assert.equal(after.rows[0]!.messages, 1);
        assert.equal(after.rows[0]!.notifications, before.rows[0]!.count + 1);
      },
    );
    assert.equal(
      (
        await call(
          '/account/threads/' + threadId + '/messages',
          buyer.secret,
          'POST',
          {
            body: 'Спасибо за ответ',
          },
        )
      ).status,
      201,
    );
    assert.equal(
      (await put(seller.secret, [ownLogin.id, addon.id])).status,
      200,
    );
    await pool.query(
      "UPDATE users SET phone='+79990000009',phone_verified_at=now(),contact_mode='both' WHERE id=$1",
      [seller.id],
    );
    assert.deepEqual(await asPublic(), {
      messagesAllowed: true,
      phones: [addon.phone],
    });
    assert.equal((await put(seller.secret, [ownLogin.id])).status, 400);
    await pool.query("UPDATE listings SET status='processing' WHERE id=$1", [
      listing,
    ]);
    assert.equal((await call(path + '/public/contact')).status, 404);
    assert.equal((await call(path + '/public')).status, 404);
    assert.deepEqual(await get(coworker.secret), {
      canEdit: false,
      mode: 'both',
      publicationContactReady: true,
      phones: [],
      selectedPhoneIds: [],
    });
    assert.equal((await put(seller.secret, [])).status, 200);
    assert.deepEqual(await get(coworker.secret), {
      canEdit: false,
      mode: 'both',
      publicationContactReady: false,
      phones: [],
      selectedPhoneIds: [],
    });
    const {
      rows: [cur],
    } = await pool.query('SELECT version FROM listings WHERE id=$1', [listing]);
    const blocked = await call(path + '/transitions', seller.secret, 'POST', {
      version: cur.version,
      status: 'moderation',
    });
    assert.equal(blocked.status, 400);
    assert.match(
      ((await blocked.json()) as { message: string }).message,
      /номер/,
    );
    const admin = await account('admin', '+79990000005');
    const caseId = randomUUID();
    await pool.query("UPDATE listings SET status='moderation' WHERE id=$1", [
      listing,
    ]);
    await pool.query(
      'INSERT INTO moderation_cases(id,listing_id,listing_version) VALUES($1,$2,$3)',
      [caseId, listing, cur.version],
    );
    const decision = await call(
      '/admin/moderation/' + caseId + '/decision',
      admin.secret,
      'POST',
      { decision: 'approve', reason: 'Contact selection check' },
    );
    assert.equal(decision.status, 400);
    assert.equal(
      ((await decision.json()) as { code: string }).code,
      'LISTING_CONTACT_PHONE_REQUIRED',
    );
    const withdraw = await call(path + '/transitions', seller.secret, 'POST', {
      version: cur.version,
      status: 'draft',
    });
    assert.equal(withdraw.status, 201);
    const processing = await call(
      path + '/transitions',
      seller.secret,
      'POST',
      {
        version: ((await withdraw.json()) as { version: number }).version,
        status: 'processing',
      },
    );
    assert.equal(processing.status, 201);
    await pool.query(
      'INSERT INTO media(listing_id,uploaded_by,kind,original_key,mime,state,variants) SELECT $1,$2,\'photo\',\'contact-test-\' || n || \'.jpg\',\'image/jpeg\',\'ready\',\'{"small":{"key":"fixture","mime":"image/jpeg","width":800,"height":600}}\'::jsonb FROM generate_series(1,5) AS n',
      [listing, seller.id],
    );
    assert.equal((await put(seller.secret, [addon.id])).status, 200);
    const current = await call(path, seller.secret);
    assert.equal(current.status, 200);
    const submitted = await call(path + '/transitions', seller.secret, 'POST', {
      version: ((await current.json()) as { version: number }).version,
      status: 'moderation',
    });
    assert.equal(submitted.status, 201, await submitted.clone().text());
    assert.equal(
      ((await submitted.json()) as { status: string }).status,
      'moderation',
    );
    const log = await pool.query(
      "SELECT data FROM audit_events WHERE entity_id=$1 AND action='listing.contacts.changed'",
      [listing],
    );
    assert.ok(log.rowCount);
    for (const row of log.rows)
      assert.deepEqual(Object.keys(row.data), ['phoneCount']);
  } finally {
    await app.close();
    await pool.end();
  }
});
